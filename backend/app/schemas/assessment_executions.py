from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, model_validator

from app.schemas.assessments import Payload
from app.schemas.self_assessments import AssessmentStep, Category, PostgresInteger

PreviewAngle = Annotated[float, Field(strict=True, allow_inf_nan=False, ge=0, le=90)]
AngleName = Literal["shoulder", "hip", "trunk"]


def supported_preview_angles(assessment_id: str) -> tuple[AngleName, ...]:
    if assessment_id in ("posture-left", "posture-right"):
        return ("trunk",)
    if assessment_id in ("posture-anterior", "posture-posterior"):
        return ("shoulder", "hip", "trunk")
    return ()


class AssessmentExecutionStart(Payload):
    execution_id: UUID
    patient_id: UUID
    capture_id: UUID
    category: Category = "static-posture"


class AssessmentStepResult(AssessmentStep):
    status: Literal["pending", "completed", "skipped"]
    elapsed_seconds: Annotated[PostgresInteger, Field(ge=0)]
    detected_samples: Annotated[PostgresInteger, Field(ge=0)]
    missing_samples: Annotated[PostgresInteger, Field(ge=0)]
    landmark_count: Annotated[PostgresInteger, Field(ge=0)]
    quality_status: Literal["unverified"] = "unverified"
    result_valid: Literal[False] = False
    unavailable_reason: Literal[
        "not-assessed", "protocol-unapproved", "no-person-detected", "skipped",
    ]
    attempts: Annotated[PostgresInteger, Field(ge=0)]
    observation: Annotated[str, Field(strict=True, max_length=2000)] = ""
    preview_angles: dict[AngleName, PreviewAngle] = Field(default_factory=dict)

    @model_validator(mode="after")
    def check_result_status(self):
        if self.elapsed_seconds > self.duration_seconds:
            raise ValueError("Elapsed time cannot exceed the configured duration.")
        if self.status == "completed" and self.elapsed_seconds != self.duration_seconds:
            raise ValueError("Completed steps must use their configured duration.")
        if self.status == "pending" and self.unavailable_reason != "not-assessed":
            raise ValueError("Pending steps must remain unavailable.")
        if self.status == "skipped" and self.unavailable_reason != "skipped":
            raise ValueError("Skipped steps require the skipped reason.")
        if self.status == "completed" and self.unavailable_reason not in (
            "protocol-unapproved", "no-person-detected",
        ):
            raise ValueError("Completed steps require an unavailable result reason.")
        if self.preview_angles:
            supported = set(supported_preview_angles(self.assessment_id))
            if self.status != "completed" or not self.detected_samples or not self.preview_angles.keys() <= supported:
                raise ValueError("Preview angles require a completed hold and supported geometry for this view.")
        return self


class AssessmentExecutionUpdate(Payload):
    revision: Annotated[PostgresInteger, Field(ge=0)]
    status: Literal["in_progress", "completed", "stopped"]
    results: Annotated[list[AssessmentStepResult], Field(min_length=1)]
    finalized: Annotated[bool, Field(strict=True)] = False

    @model_validator(mode="after")
    def check_lifecycle(self):
        if self.finalized and self.status == "in_progress":
            raise ValueError("An in-progress execution cannot be finalized.")
        if self.status == "completed" and any(result.status == "pending" for result in self.results):
            raise ValueError("Every step must be completed or skipped before session completion.")
        return self


class AssessmentExecutionDetails(Payload):
    id: UUID
    patient_id: UUID
    category: Category
    config_revision: Annotated[PostgresInteger, Field(ge=0)]
    steps: list[AssessmentStep]
    results: list[AssessmentStepResult]
    status: Literal["in_progress", "completed", "stopped"]
    revision: Annotated[PostgresInteger, Field(ge=0)]
    created_at: datetime
    updated_at: datetime
    finalized: bool
    reviewed_by: UUID | None


class PreviousPoseResult(Payload):
    recorded_at: datetime
    result: AssessmentStepResult
