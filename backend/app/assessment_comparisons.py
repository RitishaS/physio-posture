from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel

from app.assessment_reports import ANGLE_LABELS, POSE_NAMES, AssessmentKind, ReportSection, field, timestamp
from app.models.clinical import Patient
from app.schemas.assessment_executions import AssessmentExecutionDetails, supported_preview_angles
from app.schemas.assessments import StandingRevision
from app.schemas.self_assessments import CATALOG

Assessment = AssessmentExecutionDetails | StandingRevision
FOCUS_NAMES = {item["id"]: item["name"] for item in CATALOG["flexibilityTypes"]}
NO_IMAGE = "No posture image was saved for this assessment."
NO_DIFFERENCE = "Unavailable"


class ComparisonAssessment(BaseModel):
    id: UUID
    kind: AssessmentKind
    revision: int
    recorded_at: datetime
    title: str


class ComparisonRow(BaseModel):
    parameter: str
    previous: str
    current: str
    difference: str
    comparable: bool


class AssessmentComparison(BaseModel):
    patient_id: UUID
    patient_name: str
    previous: ComparisonAssessment
    current: ComparisonAssessment
    rows: list[ComparisonRow]


@dataclass(frozen=True)
class Reading:
    label: str
    unit: str
    method: tuple[str, ...]
    value: Decimal | None


def assessment_identity(assessment: Assessment) -> ComparisonAssessment:
    if isinstance(assessment, AssessmentExecutionDetails):
        return ComparisonAssessment(id=assessment.id, kind="full", revision=assessment.revision,
                                    recorded_at=assessment.created_at, title="Full assessment")
    title = f"Standing assessment - {assessment.view}"
    if assessment.side != "none":
        title += f" ({assessment.side})"
    return ComparisonAssessment(id=assessment.assessment_id, kind="standing", revision=assessment.revision,
                                recorded_at=assessment.recorded_at, title=title)


def execution_readings(assessment: AssessmentExecutionDetails) -> dict[tuple, Reading]:
    occurrences: Counter[tuple[str, str | None]] = Counter()
    readings = {}
    for result in sorted(assessment.results, key=lambda result: result.sequence):
        pose = result.assessment_id, result.flexibility_type
        occurrences[pose] += 1
        if result.status != "completed":
            continue
        title = POSE_NAMES[result.assessment_id]
        if result.flexibility_type:
            title += f" ({FOCUS_NAMES[result.flexibility_type]})"
        for angle in supported_preview_angles(result.assessment_id):
            value = result.preview_angles.get(angle)
            key = ("full", assessment.category, *pose, occurrences[pose], angle)
            readings[key] = Reading(
                f"{title}, hold {occurrences[pose]} - {ANGLE_LABELS[angle]} (unverified image-plane preview)",
                "°", ("image-plane preview",), Decimal(str(value)) if value is not None else None,
            )
    return readings


def standing_readings(assessment: StandingRevision) -> dict[tuple, Reading]:
    rules = {rule.key: rule for rule in assessment.protocol_definition.observations}
    readings = {}
    for observation in assessment.observations:
        rule = rules.get(observation.key)
        # Units for a saved unavailable reading are supplied by its protocol.
        unit = observation.unit or (rule.unit if rule and observation.quality == "unavailable" else None)
        if unit is None:
            continue
        provenance = observation.provenance
        key = ("standing", assessment.view, assessment.side, *observation.key)
        label = observation.observation_id if observation.side == "none" else f"{observation.observation_id} ({observation.side})"
        if assessment.side != "none":
            label = f"{label} - {assessment.side} lateral view"
        readings[key] = Reading(
            label, unit, (assessment.protocol_version, provenance.source, provenance.method, provenance.method_version),
            Decimal(str(observation.value)) if observation.value is not None else None,
        )
    return readings


def measurements(assessment: Assessment) -> dict[tuple, Reading]:
    return (execution_readings(assessment) if isinstance(assessment, AssessmentExecutionDetails)
            else standing_readings(assessment))


def format_value(value: Decimal, unit: str, *, signed: bool = False) -> str:
    number = format(value.normalize() if value else Decimal(0), "f")
    if signed and value > 0:
        number = "+" + number
    return number + unit if unit == "°" else f"{number} {unit}"


def display_reading(reading: Reading | None, side: str) -> str:
    if reading is None:
        return f"Not performed in {side} assessment"
    if reading.value is None:
        return f"Unavailable in {side} assessment"
    return format_value(reading.value, reading.unit)


def compare_readings(previous: dict[tuple, Reading], current: dict[tuple, Reading]) -> list[ComparisonRow]:
    rows = []
    for key, reading in (previous | current).items():
        before, after = previous.get(key), current.get(key)
        previous_value = before.value if before else None
        current_value = after.value if after else None
        if previous_value is None and current_value is None:
            continue
        comparable = False
        difference = NO_DIFFERENCE
        if before and after and previous_value is not None and current_value is not None:
            if (before.unit, before.method) == (after.unit, after.method):
                comparable = True
                difference = format_value(current_value - previous_value, after.unit, signed=True)
            else:
                difference = "Different measurement methods or units"
        rows.append(ComparisonRow(
            parameter=reading.label, previous=display_reading(before, "previous"), current=display_reading(after, "current"),
            difference=difference, comparable=comparable,
        ))
    return rows


def build_comparison(patient: Patient, first: Assessment, second: Assessment) -> AssessmentComparison:
    previous, current = sorted((first, second), key=lambda assessment: assessment_identity(assessment).recorded_at)
    return AssessmentComparison(
        patient_id=patient.id, patient_name=patient.full_name, previous=assessment_identity(previous),
        current=assessment_identity(current), rows=compare_readings(measurements(previous), measurements(current)),
    )


def comparison_sections(report: AssessmentComparison) -> list[ReportSection]:
    def assessment_section(label: str, assessment: ComparisonAssessment) -> ReportSection:
        return ReportSection(title=label, fields=[
            field("Assessment", assessment.title),
            field("Assessment ID", str(assessment.id)),
            field("Recorded date and time", timestamp(assessment.recorded_at)),
            field("Saved revision", str(assessment.revision)),
            field("Posture image", NO_IMAGE),
        ])

    return [
        ReportSection(title="Patient information", fields=[
            field("Patient name", report.patient_name), field("Patient ID", str(report.patient_id)),
        ]),
        assessment_section("Previous assessment", report.previous),
        assessment_section("Current assessment", report.current),
        ReportSection(
            title="Measurement comparison",
            message=("Difference is current minus previous." if any(row.comparable for row in report.rows)
                     else "No comparable saved numeric measurements."),
        ),
    ]
