from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Path, Request, Response
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.clinical_access import authorized_capture
from app.clinical_auth import ActiveClinician, current_clinician
from app.db import database_session
from app.models.assessment import (
    StandingAssessment,
    StandingObservationRecord,
    StandingProtocol,
    StandingRevisionRecord,
)
from app.schemas.assessments import (
    ProtocolDefinition,
    StandingObservation,
    StandingRevision,
    StandingRevisionInput,
)

router = APIRouter(prefix="/api/assessments/standing", tags=["Standing"])


@dataclass(frozen=True)
class StandingAccess:
    clinician_id: UUID
    patient_id: UUID | None = None
    capture_id: UUID | None = None
    identity: ActiveClinician | None = None
    consent_version: str | None = None


def authorize_standing(request: Request, identity: Annotated[ActiveClinician, Depends(current_clinician)]) -> StandingAccess:
    raw = request.headers.get("x-standing-capture")
    if raw is None:
        return StandingAccess(identity.id)
    try:
        capture_id = UUID(raw)
    except ValueError:
        raise HTTPException(status_code=404, detail="Standing capture not found.") from None
    version = request.app.state.consent_version
    with Session(request.app.state.engine) as database:
        capture = authorized_capture(database, capture_id, identity, version)
        return StandingAccess(identity.id, capture.patient_id, capture_id, identity, version)


def authorize_patient(access: Annotated[StandingAccess, Depends(authorize_standing)]) -> StandingAccess:
    if access.patient_id is None:
        raise HTTPException(status_code=403, detail="Patient access required.")
    return access


@router.get("/access", status_code=204)
def check_access(_access: Annotated[StandingAccess, Depends(authorize_standing)]) -> Response:
    return Response(status_code=204)


PatientAccess = Annotated[StandingAccess, Depends(authorize_patient)]
Database = Annotated[Session, Depends(database_session)]
RevisionNumber = Annotated[int, Path(ge=1, le=2_147_483_647)]
REVISION_PATH = "/{assessment_id}/revisions/{number}"


def owned_assessment(session: Session, assessment_id: UUID, access: StandingAccess, *, lock: bool = False):
    query = select(StandingAssessment).where(
        StandingAssessment.id == assessment_id,
        StandingAssessment.clinician_id == access.clinician_id,
        StandingAssessment.patient_id == access.patient_id,
    )
    assessment = session.scalar(query.with_for_update() if lock else query)
    if assessment is None:
        raise HTTPException(status_code=404, detail="Standing assessment not found.")
    return assessment


def to_result(assessment: StandingAssessment, revision: StandingRevisionRecord) -> StandingRevision:
    return StandingRevision(
        assessment_id=assessment.id,
        revision=revision.number,
        recorded_at=revision.recorded_at,
        reviewed_by=revision.reviewed_by,
        finalized=revision.reviewed_by is not None,
        view=assessment.view,
        side=assessment.side,
        protocol_version=assessment.protocol_version,
        protocol_definition=assessment.protocol_definition,
        observations=[
            StandingObservation(
                observation_id=item.observation_id,
                side=item.side,
                provenance={"method": item.method, "method_version": item.method_version, "source": item.source},
                quality=item.quality,
                value=item.value,
                unit=item.unit,
                label=item.label,
                unavailable_reason=item.unavailable_reason,
            )
            for item in revision.observations
        ],
    )


def check_protocol(payload: StandingRevisionInput, protocol: ProtocolDefinition) -> None:
    rules = {rule.key: rule for rule in protocol.observations}
    for item in payload.observations:
        rule = rules.get(item.key)
        if rule is None or item.provenance != rule.provenance:
            raise HTTPException(status_code=422, detail="Observation or method is outside this protocol version.")
        if item.quality == "available" and (
            item.unit != rule.unit or (rule.labels is not None and item.label not in rule.labels)
        ):
            raise HTTPException(status_code=422, detail="Result unit or label is outside this protocol version.")


@router.get(REVISION_PATH)
def get_revision(assessment_id: UUID, number: RevisionNumber, access: PatientAccess, session: Database) -> StandingRevision:
    assessment = owned_assessment(session, assessment_id, access)
    revision = session.get(StandingRevisionRecord, (assessment.id, number))
    if revision is None:
        raise HTTPException(status_code=404, detail="Standing revision not found.")
    return to_result(assessment, revision)


@router.put(REVISION_PATH)
def put_revision(
    assessment_id: UUID, number: RevisionNumber, payload: StandingRevisionInput, access: PatientAccess, session: Database
) -> StandingRevision:
    with session.begin():
        if access.capture_id is not None and access.identity is not None:
            authorized_capture(session, access.capture_id, access.identity, access.consent_version, lock=True)
        protocol = session.get(StandingProtocol, payload.protocol_version)
        if protocol is None:
            raise HTTPException(status_code=422, detail="Standing protocol version is unavailable.")
        session.execute(
            insert(StandingAssessment).values(
                id=assessment_id, clinician_id=access.clinician_id, patient_id=access.patient_id,
                view=payload.view, side=payload.side, protocol_version=protocol.version,
                protocol_definition=ProtocolDefinition.model_validate(protocol.definition).model_dump(mode="json"),
            ).on_conflict_do_nothing(index_elements=[StandingAssessment.id])
        )
        assessment = owned_assessment(session, assessment_id, access, lock=True)
        if (assessment.view, assessment.side, assessment.protocol_version) != (
            payload.view, payload.side, payload.protocol_version
        ):
            raise HTTPException(status_code=409, detail="Capture view, side and protocol version are fixed.")
        check_protocol(payload, ProtocolDefinition.model_validate(assessment.protocol_definition))
        observations = sorted(payload.observations, key=lambda item: item.key)
        revision = session.get(StandingRevisionRecord, (assessment.id, number))
        if revision is not None:
            saved = to_result(assessment, revision)
            if saved.finalized == payload.finalized and saved.observations == observations:
                return saved
            raise HTTPException(status_code=409, detail="Standing revision already exists.")
        previous = session.scalars(
            select(StandingRevisionRecord)
            .where(StandingRevisionRecord.assessment_id == assessment.id)
            .order_by(StandingRevisionRecord.number.desc()).limit(1)
        ).first()
        if previous is not None and previous.reviewed_by is not None:
            raise HTTPException(status_code=409, detail="Standing assessment is finalized.")
        if number != (previous.number + 1 if previous is not None else 1):
            raise HTTPException(status_code=409, detail="Use the next Standing revision number.")
        revision = StandingRevisionRecord(
            assessment_id=assessment.id,
            number=number,
            reviewed_by=access.clinician_id if payload.finalized else None,
            observations=[
                StandingObservationRecord(
                    **item.model_dump(exclude={"provenance"}), **item.provenance.model_dump()
                )
                for item in observations
            ],
        )
        session.add(revision)
        session.flush()
        return to_result(assessment, revision)
