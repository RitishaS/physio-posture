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
from app.schemas.standing_measurements import channel_label

Assessment = AssessmentExecutionDetails | StandingRevision
FOCUS_NAMES = {item["id"]: item["name"] for item in CATALOG["flexibilityTypes"]}
NO_IMAGE = "No posture image was saved for this assessment."
NO_DIFFERENCE = "Unavailable"
# Match the angular ambiguity guard in the saved Standing comparison.
AMBIGUOUS_ANGULAR_SPAN = 180 - 4 * 2**-45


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
    standing_median: bool = False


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
        hold = ("full", assessment.category, *pose, occurrences[pose])
        label = f"{title}, hold {occurrences[pose]}"
        for angle in supported_preview_angles(result.assessment_id):
            value = result.preview_angles.get(angle)
            readings[(*hold, angle)] = Reading(
                f"{label} - {ANGLE_LABELS[angle]} (unverified image-plane preview)",
                "°", ("image-plane preview",), Decimal(str(value)) if value is not None else None,
            )
        saved = result.standing_measurements
        if saved is None or saved.execution_id != str(assessment.id):
            continue
        for row in saved.measurements:
            key = (*hold, "standing", saved.view, row.observation_id, row.side)
            method = (str(saved.schema_version), saved.definition_version, saved.capture_policy_version,
                      saved.projection, saved.aggregation.method, row.method, row.proxy)
            readings[key] = Reading(
                f"{label} - {channel_label(saved.view, row)} (unvalidated Standing median, research only)",
                "°", method, Decimal(str(row.value)) if row.value is not None else None, standing_median=True,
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


def display_reading(reading: Reading | None, side: str, *, standing_median: bool = False) -> str:
    if reading is None:
        missing = "Not recorded" if standing_median else "Not performed"
        return f"{missing} in {side} assessment"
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
            if (before.unit, before.method) != (after.unit, after.method):
                difference = "Different measurement methods or units"
            elif reading.standing_median and abs(float(current_value) - float(previous_value)) >= AMBIGUOUS_ANGULAR_SPAN:
                difference = "Ambiguous angular difference"
            else:
                comparable = True
                difference = format_value(current_value - previous_value, after.unit, signed=True)
        rows.append(ComparisonRow(
            parameter=reading.label,
            previous=display_reading(before, "previous", standing_median=reading.standing_median),
            current=display_reading(after, "current", standing_median=reading.standing_median),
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
