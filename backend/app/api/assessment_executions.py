from os import getenv
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.clinical_access import authorized_capture, owned_patient
from app.clinical_auth import ActiveClinician, current_clinician
from app.db import database_session
from app.models.clinical import AssessmentExecution, ClinicalAudit, PatientSelfAssessment
from app.schemas.assessment_executions import (
    AssessmentExecutionDetails,
    AssessmentExecutionStart,
    AssessmentExecutionUpdate,
    AssessmentStepResult,
    PreviousPoseResult,
)
from app.schemas.self_assessments import ASSESSMENT_IDS, AssessmentStep, Category, SelfAssessmentConfig

router = APIRouter(prefix="/api/clinician/assessment-executions", tags=["Assessment execution"])
Identity = Annotated[ActiveClinician, Depends(current_clinician)]
Database = Annotated[Session, Depends(database_session)]


def execution_details(record: AssessmentExecution) -> AssessmentExecutionDetails:
    return AssessmentExecutionDetails(
        id=record.id,
        patient_id=record.patient_id,
        category=record.category,
        config_revision=record.config_revision,
        steps=record.steps,
        results=record.results,
        status=record.status,
        revision=record.revision,
        created_at=record.created_at,
        updated_at=record.updated_at,
        finalized=record.reviewed_by is not None,
        reviewed_by=record.reviewed_by,
    )


def check_results(record: AssessmentExecution, payload: AssessmentExecutionUpdate) -> None:
    if len(record.steps) != len(payload.results):
        raise HTTPException(status_code=422, detail="Every configured assessment step requires a result.")
    for configured, result in zip(record.steps, payload.results, strict=True):
        expected = AssessmentStep.model_validate(configured)
        if result.model_dump(include={"assessment_id", "sequence", "duration_seconds", "flexibility_type"}) != (
            expected.model_dump()
        ):
            raise HTTPException(status_code=422, detail="Assessment results must match the saved sequence.")
    pairs = list(zip(record.results, payload.results, strict=True))
    resets = [result.sequence for previous, result in pairs if result.attempts != previous["attempts"]]
    if len(resets) > 1:
        raise HTTPException(status_code=409, detail="Retake one step at a time.")

    for previous, result in pairs:
        old = previous.get("standing_measurements")
        snapshot = result.standing_measurements
        if result.sequence in resets:
            if (payload.status != "in_progress" or result.status != "pending"
                    or result.attempts != previous["attempts"] + 1
                    or result.elapsed_seconds or result.detected_samples or result.missing_samples
                    or result.landmark_count or result.preview_angles):
                raise HTTPException(status_code=409, detail="Retakes require a fresh next attempt.")
            if old is not None:
                if getenv("PHYSIO_STANDING_SYNTHETIC_PATIENT_ID") != str(record.patient_id):
                    raise HTTPException(status_code=403, detail="Standing retakes require experimental writes.")
                if result.retake_standing_schema_version != old["schema_version"]:
                    raise HTTPException(status_code=409, detail="Standing retakes require a compatible client.")
            elif result.retake_standing_schema_version is not None:
                raise HTTPException(status_code=409, detail="No saved Standing snapshot to retake.")
            continue

        if result.retake_standing_schema_version is not None:
            raise HTTPException(status_code=409, detail="Unexpected retake acknowledgement.")
        if old != (snapshot.model_dump() if snapshot else None):
            if old is not None or previous["status"] != "pending" or resets:
                raise HTTPException(status_code=409, detail="Saved Standing measurements cannot be changed.")
            if record.status != "in_progress" or snapshot.execution_id != str(record.id):
                raise HTTPException(status_code=409, detail="Standing measurements require a new hold.")
            if getenv("PHYSIO_STANDING_SYNTHETIC_PATIENT_ID") != str(record.patient_id):
                raise HTTPException(status_code=403, detail="Experimental Standing writes are disabled.")

        # Reopening one step never reopens its siblings. Normalize missing legacy defaults.
        if resets or previous["status"] != "pending":
            stored = AssessmentStepResult.model_validate(previous).model_dump(exclude={"observation"})
            if result.model_dump(exclude={"observation"}) != stored:
                raise HTTPException(status_code=422, detail="Only observations may change on protected steps.")


@router.post("", response_model=AssessmentExecutionDetails, status_code=201)
def start_execution(payload: AssessmentExecutionStart, request: Request, identity: Identity, database: Database):
    with database.begin():
        capture = authorized_capture(
            database, payload.capture_id, identity, request.app.state.consent_version,
            lock=True, allow_full_assessment=True,
        )
        if capture.patient_id != payload.patient_id:
            raise HTTPException(status_code=404, detail="Assessment capture not found.")
        existing = database.get(AssessmentExecution, payload.execution_id)
        if existing is not None:
            if (existing.patient_id, existing.clinician_id, existing.capture_id, existing.category) != (
                capture.patient_id, identity.id, capture.id, payload.category,
            ):
                raise HTTPException(status_code=404, detail="Assessment execution not found.")
            return execution_details(existing)
        configured = database.get(PatientSelfAssessment, (capture.patient_id, payload.category))
        if configured is None:
            raise HTTPException(status_code=409, detail="Save an assessment sequence before starting.")
        configuration = SelfAssessmentConfig.model_validate({
            "revision": configured.revision, "steps": configured.steps,
        })
        if not configuration.steps:
            raise HTTPException(status_code=409, detail="Save an assessment sequence before starting.")
        results = [
            AssessmentStepResult(
                **step.model_dump(),
                status="pending",
                elapsed_seconds=0,
                detected_samples=0,
                missing_samples=0,
                landmark_count=0,
                unavailable_reason="not-assessed",
                attempts=0,
            ).model_dump()
            for step in configuration.steps
        ]
        record = AssessmentExecution(
            id=payload.execution_id,
            clinician_id=identity.id,
            patient_id=capture.patient_id,
            capture_id=capture.id,
            category=payload.category,
            config_revision=configuration.revision,
            steps=[step.model_dump() for step in configuration.steps],
            results=results,
            status="in_progress",
            revision=0,
        )
        database.add(record)
        database.add(ClinicalAudit(
            action="assessment_execution_started", clinician_id=identity.id, patient_id=capture.patient_id,
        ))
        database.flush()
        return execution_details(record)


@router.get("/previous", response_model=PreviousPoseResult | None)
def previous_pose_result(
    patient_id: UUID, assessment_id: str, category: Category, identity: Identity, database: Database,
    exclude: UUID | None = None,
):
    owned_patient(database, patient_id, identity.id)
    if assessment_id not in ASSESSMENT_IDS:
        raise HTTPException(status_code=422, detail="Unknown assessment.")
    filters = [
        AssessmentExecution.patient_id == patient_id,
        AssessmentExecution.clinician_id == identity.id,
        AssessmentExecution.category == category,
        AssessmentExecution.reviewed_by.is_not(None),
        AssessmentExecution.results.contains([{"assessment_id": assessment_id, "status": "completed"}]),
    ]
    if exclude:
        filters.append(AssessmentExecution.id != exclude)
    record = database.scalar(select(AssessmentExecution).where(*filters)
                             .order_by(AssessmentExecution.updated_at.desc(), AssessmentExecution.id.desc()).limit(1))
    if record is None:
        return None
    result = next(item for item in reversed(record.results)
                  if item["assessment_id"] == assessment_id and item["status"] == "completed")
    return PreviousPoseResult(recorded_at=record.updated_at, result=AssessmentStepResult.model_validate(result))


@router.get("/{execution_id}", response_model=AssessmentExecutionDetails)
def get_execution(execution_id: UUID, identity: Identity, database: Database):
    record = database.scalar(select(AssessmentExecution).where(
        AssessmentExecution.id == execution_id,
        AssessmentExecution.clinician_id == identity.id,
    ))
    if record is None:
        raise HTTPException(status_code=404, detail="Assessment execution not found.")
    owned_patient(database, record.patient_id, identity.id)
    return execution_details(record)


@router.put("/{execution_id}", response_model=AssessmentExecutionDetails)
def update_execution(
    execution_id: UUID, payload: AssessmentExecutionUpdate, request: Request, identity: Identity, database: Database,
):
    with database.begin():
        record = database.scalar(
            select(AssessmentExecution).where(
                AssessmentExecution.id == execution_id,
                AssessmentExecution.clinician_id == identity.id,
            ).with_for_update()
        )
        if record is None:
            raise HTTPException(status_code=404, detail="Assessment execution not found.")
        owned_patient(database, record.patient_id, identity.id)
        results = [item.model_dump() for item in payload.results]
        stored = [AssessmentStepResult.model_validate(item).model_dump() for item in record.results]
        same = (payload.status == record.status and results == stored
                and payload.finalized == (record.reviewed_by is not None))
        if same and payload.revision in (record.revision, record.revision - 1):
            return execution_details(record)
        if record.reviewed_by is not None:
            raise HTTPException(status_code=409, detail="Assessment execution is finalized.")
        if payload.revision != record.revision:
            raise HTTPException(status_code=409, detail="Assessment execution changed. Reload before saving.")
        check_results(record, payload)
        retake = record.status == "completed" and payload.status == "in_progress" and any(
            previous["status"] in ("completed", "skipped")
            and result.status == "pending" and result.attempts > previous["attempts"]
            for previous, result in zip(record.results, payload.results, strict=True)
        )
        if record.status != "in_progress" and payload.status != record.status and not retake:
            raise HTTPException(status_code=409, detail="A stopped or completed execution cannot be reopened.")
        if record.status == "in_progress" or retake:
            # Ending with the last saved results is safe even after capture access ends.
            if payload.status != "stopped" or results != stored:
                authorized_capture(database, record.capture_id, identity, request.app.state.consent_version,
                                   lock=True, allow_full_assessment=True)
        elif any({key: value for key, value in previous.items() if key != "observation"}
                 != incoming.model_dump(exclude={"observation"})
                 for previous, incoming in zip(stored, payload.results, strict=True)):
            raise HTTPException(status_code=422, detail="Review can only edit physiotherapist observations.")
        record.results = results
        record.status = payload.status
        record.revision += 1
        if payload.finalized:
            record.reviewed_by = identity.id
        database.add(ClinicalAudit(
            action="assessment_execution_reviewed" if payload.finalized else "assessment_execution_updated",
            clinician_id=identity.id,
            patient_id=record.patient_id,
        ))
        database.flush()
        return execution_details(record)
