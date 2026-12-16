from uuid import UUID

from sqlalchemy import String, cast, or_, select
from sqlalchemy.orm import Session

from app.models.assessment import StandingAssessment, StandingRevisionRecord
from app.models.clinical import AssessmentExecution, Patient
from app.schemas.clinical import PatientAssessment, PatientSearch


def patient_executions(clinician_id, patient_id, *, include_incomplete: bool = False):
    scope = (
        AssessmentExecution.clinician_id == clinician_id,
        AssessmentExecution.patient_id == patient_id,
    )
    return scope if include_incomplete else (*scope, AssessmentExecution.status.in_(("completed", "stopped")))


def standing_revisions(clinician_id, patient_id):
    return (
        select(StandingRevisionRecord.assessment_id, StandingRevisionRecord.recorded_at,
               StandingRevisionRecord.reviewed_by, StandingAssessment.view, StandingAssessment.side)
        .join(StandingAssessment, StandingAssessment.id == StandingRevisionRecord.assessment_id)
        .where(StandingAssessment.clinician_id == clinician_id, StandingAssessment.patient_id == patient_id)
    )


def latest_standing_revision(database: Session, assessment_id: UUID) -> StandingRevisionRecord | None:
    return database.scalar(select(StandingRevisionRecord).where(
        StandingRevisionRecord.assessment_id == assessment_id,
    ).order_by(StandingRevisionRecord.number.desc()).limit(1))


def patient_directory(database: Session, clinician_id: UUID, search: PatientSearch):
    directory = select(Patient).where(Patient.clinician_id == clinician_id)
    if search.query:
        directory = directory.where(or_(
            Patient.full_name.icontains(search.query, autoescape=True),
            cast(Patient.id, String).icontains(search.query, autoescape=True),
        ))
    if search.gender is not None:
        gender = None if search.gender == "not_recorded" else search.gender
        directory = directory.where(Patient.gender == gender)
    if search.assessments is not None:
        has_execution = select(AssessmentExecution.id).where(
            *patient_executions(clinician_id, Patient.id),
        ).exists()
        has_standing = standing_revisions(clinician_id, Patient.id).exists()
        has_assessment = or_(has_execution, has_standing)
        directory = directory.where(has_assessment if search.assessments == "with" else ~has_assessment)
    return database.scalars(directory.order_by(Patient.full_name, Patient.id).offset(search.offset).limit(search.limit))


def patient_assessments(database: Session, clinician_id: UUID, patient_id: UUID, *,
                        include_incomplete: bool = False) -> list[PatientAssessment]:
    executions = database.execute(select(
        AssessmentExecution.id, AssessmentExecution.created_at, AssessmentExecution.status, AssessmentExecution.reviewed_by,
    ).where(*patient_executions(clinician_id, patient_id, include_incomplete=include_incomplete)))
    history = [PatientAssessment(
        id=execution.id, kind="full", recorded_at=execution.created_at, status=execution.status,
        finalized=execution.reviewed_by is not None,
    ) for execution in executions]

    standing = database.execute(standing_revisions(clinician_id, patient_id)
                                .distinct(StandingRevisionRecord.assessment_id)
                                .order_by(StandingRevisionRecord.assessment_id, StandingRevisionRecord.number.desc()))
    history.extend(PatientAssessment(
        id=assessment.assessment_id, kind="standing", recorded_at=assessment.recorded_at, status="recorded",
        finalized=assessment.reviewed_by is not None, view=assessment.view, side=assessment.side,
    ) for assessment in standing)
    return sorted(history, key=lambda assessment: (assessment.recorded_at, assessment.id), reverse=True)
