from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.assessment_executions import execution_details
from app.api.assessments import to_result
from app.assessment_comparisons import Assessment, AssessmentComparison, build_comparison
from app.assessment_reports import AssessmentKind
from app.clinical_access import owned_patient
from app.clinical_auth import ActiveClinician, current_clinician
from app.clinical_patients import latest_standing_revision
from app.db import database_session
from app.models.assessment import StandingAssessment
from app.models.clinical import AssessmentExecution
from app.report_pdf import UnsupportedReportText, render_comparison_pdf

router = APIRouter(prefix="/api/clinician/patients/{patient_id}/assessment-comparison", tags=["Assessment comparison"])
Identity = Annotated[ActiveClinician, Depends(current_clinician)]
Database = Annotated[Session, Depends(database_session)]


class ComparisonSelection(BaseModel):
    first_id: UUID
    first_kind: AssessmentKind
    second_id: UUID
    second_kind: AssessmentKind


class ComparisonDownload(ComparisonSelection):
    previous_revision: Annotated[int, Field(ge=0)]
    current_revision: Annotated[int, Field(ge=0)]


def completed_assessment(
    database: Session, clinician_id: UUID, patient_id: UUID, assessment_id: UUID, kind: AssessmentKind,
) -> Assessment:
    if kind == "full":
        execution = database.scalar(select(AssessmentExecution).where(
            AssessmentExecution.id == assessment_id, AssessmentExecution.patient_id == patient_id,
            AssessmentExecution.clinician_id == clinician_id,
        ))
        if execution is None:
            raise HTTPException(status_code=404, detail="Assessment not found.")
        if execution.status != "completed" or execution.reviewed_by is None:
            raise HTTPException(status_code=409, detail="Only completed assessments can be compared.")
        return execution_details(execution)

    standing = database.scalar(select(StandingAssessment).where(
        StandingAssessment.id == assessment_id, StandingAssessment.patient_id == patient_id,
        StandingAssessment.clinician_id == clinician_id,
    ))
    if standing is None:
        raise HTTPException(status_code=404, detail="Assessment not found.")
    revision = latest_standing_revision(database, assessment_id)
    if revision is None:
        raise HTTPException(status_code=404, detail="Assessment not found.")
    if revision.reviewed_by is None:
        raise HTTPException(status_code=409, detail="Only completed assessments can be compared.")
    return to_result(standing, revision)


def comparison_data(
    patient_id: UUID, selection: ComparisonSelection, identity: ActiveClinician, database: Session,
) -> AssessmentComparison:
    patient = owned_patient(database, patient_id, identity.id)
    if (selection.first_id, selection.first_kind) == (selection.second_id, selection.second_kind):
        raise HTTPException(status_code=422, detail="Select two different assessments.")
    first = completed_assessment(database, identity.id, patient_id, selection.first_id, selection.first_kind)
    second = completed_assessment(database, identity.id, patient_id, selection.second_id, selection.second_kind)
    return build_comparison(patient, first, second)


@router.get("")
def preview_comparison(
    patient_id: UUID, selection: Annotated[ComparisonSelection, Query()], identity: Identity, database: Database,
) -> AssessmentComparison:
    return comparison_data(patient_id, selection, identity, database)


@router.get("/pdf", response_class=Response, responses={200: {"content": {"application/pdf": {}}}})
def download_comparison(
    patient_id: UUID, selection: Annotated[ComparisonDownload, Query()], identity: Identity, database: Database,
) -> Response:
    report = comparison_data(patient_id, selection, identity, database)
    if (report.previous.revision, report.current.revision) != (selection.previous_revision, selection.current_revision):
        raise HTTPException(status_code=409, detail="An assessment changed. Open a new comparison before downloading.")
    try:
        content = render_comparison_pdf(report)
    except UnsupportedReportText:
        raise HTTPException(status_code=422, detail="The PDF font cannot display some saved text.") from None
    filename = f"assessment-comparison-{report.previous.id}-{report.current.id}.pdf"
    return Response(content=content, media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="{filename}"',
        "X-Content-Type-Options": "nosniff",
    })
