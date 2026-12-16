from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.assessment_executions import execution_details
from app.api.assessments import to_result
from app.assessment_reports import AssessmentKind, AssessmentReport, build_assessment_report
from app.clinical_access import owned_patient
from app.clinical_auth import ActiveClinician, current_clinician
from app.clinical_patients import latest_standing_revision
from app.db import database_session
from app.models.assessment import StandingAssessment
from app.models.clinical import AssessmentExecution, Clinician
from app.report_pdf import UnsupportedReportText, render_report_pdf

router = APIRouter(prefix="/api/clinician/assessment-reports", tags=["Assessment reports"])
Identity = Annotated[ActiveClinician, Depends(current_clinician)]
Database = Annotated[Session, Depends(database_session)]


def report_data(
    assessment_id: UUID, kind: AssessmentKind | None, identity: ActiveClinician, database: Session,
) -> AssessmentReport:
    execution = None
    if kind != "standing":
        execution = database.scalar(select(AssessmentExecution).where(
            AssessmentExecution.id == assessment_id, AssessmentExecution.clinician_id == identity.id,
        ))
    standing = None
    if kind != "full":
        standing = database.scalar(select(StandingAssessment).where(
            StandingAssessment.id == assessment_id, StandingAssessment.clinician_id == identity.id,
        ))
    if execution is not None and standing is not None:
        raise HTTPException(status_code=409, detail="Choose the assessment from the Reports list.")
    if execution is not None:
        patient = owned_patient(database, execution.patient_id, identity.id)
        assessment = execution_details(execution)
    elif standing is not None:
        patient = owned_patient(database, standing.patient_id, identity.id)
        revision = latest_standing_revision(database, assessment_id)
        if revision is None:
            raise HTTPException(status_code=404, detail="Assessment not found.")
        assessment = to_result(standing, revision)
    else:
        raise HTTPException(status_code=404, detail="Assessment not found.")
    reviewer = database.get(Clinician, identity.id) if assessment.reviewed_by == identity.id else None
    return build_assessment_report(patient, assessment, reviewer)


@router.get("/{assessment_id}")
def preview_report(
    assessment_id: UUID, identity: Identity, database: Database, kind: AssessmentKind | None = None,
) -> AssessmentReport:
    return report_data(assessment_id, kind, identity, database)


@router.get("/{assessment_id}/pdf", response_class=Response, responses={200: {"content": {"application/pdf": {}}}})
def download_report(
    assessment_id: UUID, identity: Identity, database: Database, kind: AssessmentKind,
    revision: Annotated[int, Query(ge=0)],
) -> Response:
    report = report_data(assessment_id, kind, identity, database)
    if report.revision != revision:
        raise HTTPException(status_code=409, detail="The assessment changed. Reload the preview to download it.")
    try:
        content = render_report_pdf(report)
    except UnsupportedReportText:
        raise HTTPException(status_code=422, detail="Use Print Report for text outside the PDF font coverage.") from None
    return Response(
        content=content, media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="assessment-{assessment_id}.pdf"',
            "X-Content-Type-Options": "nosniff",
        },
    )
