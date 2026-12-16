import json
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

CATALOG = json.loads(Path(__file__).with_name("static_posture_catalog.json").read_text(encoding="utf-8"))
Category = Literal["static-posture"]
ASSESSMENT_IDS = {assessment["id"] for group in CATALOG["groups"] for assessment in group["assessments"]}
FLEXIBILITY_IDS = {option["id"] for option in CATALOG["flexibilityTypes"]}
PostgresInteger = Annotated[int, Field(strict=True, le=2_147_483_647)]


class AssessmentStep(BaseModel):
    model_config = ConfigDict(extra="forbid")

    assessment_id: str
    sequence: Annotated[PostgresInteger, Field(ge=1)]
    duration_seconds: Annotated[PostgresInteger, Field(ge=1)]
    flexibility_type: str | None

    @field_validator("assessment_id")
    @classmethod
    def known_assessment(cls, value: str) -> str:
        if value not in ASSESSMENT_IDS:
            raise ValueError("Unknown assessment.")
        return value

    @field_validator("flexibility_type")
    @classmethod
    def known_flexibility_type(cls, value: str | None) -> str | None:
        if value is not None and value not in FLEXIBILITY_IDS:
            raise ValueError("Unknown flexibility type.")
        return value


class SelfAssessmentConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: Annotated[PostgresInteger, Field(ge=0)]
    steps: list[AssessmentStep]

    @field_validator("steps")
    @classmethod
    def order_steps(cls, steps: list[AssessmentStep]) -> list[AssessmentStep]:
        ordered = sorted(steps, key=lambda step: step.sequence)
        if any(step.sequence != position for position, step in enumerate(ordered, start=1)):
            raise ValueError("Sequence must start at 1 and contain consecutive positions.")
        return ordered
