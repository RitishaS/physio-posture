from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal
from uuid import UUID

from pydantic import BaseModel

from app.models.clinical import Clinician, Patient
from app.schemas.assessment_executions import AssessmentExecutionDetails, AssessmentStepResult, supported_preview_angles
from app.schemas.assessments import OBSERVATION_PREFIX, StandingRevision
from app.schemas.self_assessments import CATALOG
from app.schemas.standing_measurements import channel_label

AssessmentKind = Literal["full", "standing"]
UNAVAILABLE = "Unavailable"
NOT_RECORDED = "Not recorded"
ANGLE_LABELS = {"shoulder": "Shoulder alignment", "hip": "Hip alignment", "trunk": "Trunk inclination"}
POSE_NAMES = {pose["id"]: pose["name"] for group in CATALOG["groups"] for pose in group["assessments"]}
STEP_STATUS = {"pending": "Incomplete", "completed": "Completed", "skipped": "Skipped"}
STEP_REASONS = {
    "not-assessed": "Assessment incomplete.",
    "protocol-unapproved": "Approved measurement and quality criteria are pending.",
    "no-person-detected": "Tracking was interrupted or missing during the timed hold.",
    "skipped": "The assessment was skipped.",
}


class ReportField(BaseModel):
    label: str
    value: str


class ReportSection(BaseModel):
    title: str
    fields: list[ReportField] = []
    message: str | None = None
    groups: list["ReportSection"] = []


class AssessmentReport(BaseModel):
    assessment_id: UUID
    kind: AssessmentKind
    revision: int
    sections: list[ReportSection]


def field(label: str, value: str | None) -> ReportField:
    return ReportField(label=label, value=value or NOT_RECORDED)


def age_at(birth: date, reference: date) -> str:
    if birth > reference:
        return UNAVAILABLE
    years = reference.year - birth.year - ((reference.month, reference.day) < (birth.month, birth.day))
    return f"{years} years"


def timestamp(value: datetime) -> str:
    return value.isoformat(sep=" ", timespec="seconds")


def pose_title(result: AssessmentStepResult) -> str:
    return f"{result.sequence}. {POSE_NAMES.get(result.assessment_id, result.assessment_id)}"


def decimal(value: float) -> str:
    rounded = Decimal.from_float(value).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    return str(rounded) if rounded else "0.0"


def experimental_fields(result: AssessmentStepResult) -> list[ReportField]:
    saved = result.standing_measurements
    if saved is None:
        return [field("Experimental Standing measurements", NOT_RECORDED)]
    fields = [field("Experimental Standing measurements",
                    f"Clinically unvalidated image-plane geometric proxies, {saved.view}, attempt {saved.attempt}. "
                    "Median over the final eligible hold window (up to 2000 ms, 120 frames, minimum 5 valid). "
                    f"{saved.definition_version} / {saved.capture_policy_version}. "
                    "Synthetic research use only. Patient distribution requires physiotherapist approval.")]
    for row in saved.measurements:
        q = row.quality
        label = channel_label(saved.view, row)
        reading = (f"{decimal(row.value)}°" if row.value is not None
                   else f"Unavailable — {row.unavailable_reason.replace('-', ' ')}")
        details = f"{q.valid_samples}/{q.total_samples} valid samples, span {decimal(q.sample_span_ms)} ms"
        if q.last_sample_age_ms is not None:
            details += f", last sample {decimal(q.last_sample_age_ms)} ms before end"
        if q.median_absolute_deviation is not None:
            details += f", MAD {decimal(q.median_absolute_deviation)}°"
        fields.append(field(label, f"{reading} · {details} · {row.proxy} / {row.method}"))
    return fields


def execution_results(assessment: AssessmentExecutionDetails) -> ReportSection:
    groups = []
    for result in assessment.results:
        angles = supported_preview_angles(result.assessment_id)
        fields = [
            field("Step status", STEP_STATUS[result.status]),
            field("Elapsed / configured duration", f"{result.elapsed_seconds} / {result.duration_seconds} sec"),
            field("Detected / missing samples", f"{result.detected_samples} / {result.missing_samples}"),
            field("Maximum detected landmarks", str(result.landmark_count)),
            field("Measurement availability", STEP_REASONS[result.unavailable_reason]),
        ]
        if result.assessment_id.startswith("sitting-cervical-"):
            fields.append(field("Cervical ROM", "Unavailable until cervical ROM measurement is implemented."))
        elif angles:
            for name in angles:
                angle = result.preview_angles.get(name)
                fields.append(field(f"{ANGLE_LABELS[name]} (image-plane preview)",
                                    f"{angle:g}° (unverified)" if angle is not None else UNAVAILABLE))
        elif result.assessment_id == "bridge":
            bridge = result.bridge_measurements
            medians = bridge.medians.model_dump() if bridge else {}
            for key, label in (
                ("trunk", "Trunk inclination"), ("trunk_thigh", "Trunk–thigh alignment deviation"),
                ("knee", "Knee flexion"), ("shank", "Tibial inclination"),
            ):
                value = medians.get(key)
                reading = f"{decimal(value)}°" if value is not None else "Not Recorded"
                if bridge:
                    reading += f" · {bridge.side} side · Rolling median · Unvalidated 2D measurement"
                fields.append(field(label, reading))
        elif result.assessment_id == "cobra":
            cobra = result.cobra_measurements
            medians = cobra.medians.model_dump() if cobra else {}
            if cobra:
                fields.append(field("Cobra measurements", f"{cobra.side} side · Rolling median · Unverified"))
            for key, label in (("elbow", "Elbow angle"), ("shoulder", "Shoulder angle"), ("hip", "Hip angle"),
                               ("knee", "Knee angle"), ("ankle", "Ankle angle"), ("trunk", "Trunk inclination")):
                value = medians.get(key)
                fields.append(field(label, f"{decimal(value)}°" if value is not None else "Not Recorded"))
        else:
            fields.append(field("Supported measurements", UNAVAILABLE))
        if angles:
            fields.extend(experimental_fields(result))
        groups.append(ReportSection(title=pose_title(result), fields=fields))
    message = "No saved step results." if not groups else None
    if any(result.standing_measurements for result in assessment.results):
        message = ("Experimental Standing results are clinically unvalidated. Synthetic research use only. "
                   "Physiotherapist approval is required before patient distribution. "
                   "Preview angles are separate from the saved hold medians.")
    return ReportSection(title="Assessment results", groups=groups, message=message)


def standing_results(assessment: StandingRevision) -> ReportSection:
    observations = {item.key: item for item in assessment.observations}
    keys = {rule.key for rule in assessment.protocol_definition.observations
            if rule.observation_id.startswith(OBSERVATION_PREFIX[assessment.view]) and
            (assessment.view != "lateral" or rule.side in ("none", assessment.side))}
    keys.update(observations)
    readings = []
    for key in sorted(keys):
        observation = observations.get(key)
        name, side = key
        label = f"{name} ({side})" if side != "none" else name
        if observation is None:
            value = f"{UNAVAILABLE} - {NOT_RECORDED.lower()}"
        elif observation.quality == "unavailable":
            value = f"{UNAVAILABLE} - {observation.unavailable_reason}"
        elif observation.value is not None:
            value = f"{observation.value:g} {observation.unit}"
        else:
            value = observation.label
        readings.append(field(label, value))
    return ReportSection(title="Assessment results", fields=[
        field("Protocol version", assessment.protocol_version),
        field("Detected landmarks", f"{UNAVAILABLE} - no landmark summary was saved."),
    ], groups=[ReportSection(title="Saved observations", fields=readings)])


def build_assessment_report(
    patient: Patient, assessment: AssessmentExecutionDetails | StandingRevision, reviewer: Clinician | None,
) -> AssessmentReport:
    if isinstance(assessment, AssessmentExecutionDetails):
        kind, assessment_id, recorded_at = "full", assessment.id, assessment.created_at
        assessment_type = "Full assessment"
        status = ("Incomplete" if assessment.status != "completed" else
                  "Completed" if assessment.finalized else "Pending review")
        approval_date = assessment.updated_at
        results = execution_results(assessment)
        notes = [field(pose_title(result), result.observation) for result in assessment.results if result.observation.strip()]
    else:
        kind, assessment_id, recorded_at = "standing", assessment.assessment_id, assessment.recorded_at
        assessment_type = f"Standing assessment - {assessment.view}"
        if assessment.side != "none":
            assessment_type += f" ({assessment.side})"
        status = "Completed" if assessment.finalized else "Pending review"
        approval_date = assessment.recorded_at
        results = standing_results(assessment)
        notes = []

    reviewer_name = str(assessment.reviewed_by) if assessment.reviewed_by else NOT_RECORDED
    if reviewer is not None:
        reviewer_name = f"{reviewer.display_name} ({reviewer.email})" if reviewer.display_name else reviewer.email
    return AssessmentReport(assessment_id=assessment_id, kind=kind, revision=assessment.revision, sections=[
        ReportSection(title="Patient information", fields=[
            field("Patient name", patient.full_name),
            field("Patient ID", str(patient.id)),
            field("Age at assessment", age_at(patient.date_of_birth, recorded_at.date())),
            field("Gender", patient.gender),
            field("Height", f"{patient.height_cm:g} cm" if patient.height_cm is not None else None),
            field("Weight", f"{patient.weight_kg:g} kg" if patient.weight_kg is not None else None),
        ]),
        ReportSection(title="Assessment information", fields=[
            field("Assessment date and time", timestamp(recorded_at)),
            field("Assessment type", assessment_type),
            field("Assessment ID", str(assessment_id)),
            field("Assessment status", status),
            field("Saved revision", str(assessment.revision)),
        ]),
        ReportSection(title="Posture images", message="Unavailable - no posture images were saved."),
        results,
        ReportSection(title="Clinical review", fields=[
            field("Review status", "Finalized" if assessment.finalized else "Pending review"),
            field("Final approval by", reviewer_name),
            field("Final approval date and time", timestamp(approval_date) if assessment.finalized else None),
        ], groups=[ReportSection(title="Physiotherapist observations", fields=notes,
                                 message=NOT_RECORDED if not notes else None)]),
        ReportSection(title="Report limitations", message=(
            "Image-plane preview angles and detection summaries are unverified. Individual landmark positions "
            "were not saved. The report provides no diagnosis or clinical interpretation."
        )),
    ])
