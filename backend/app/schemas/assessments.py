from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Token = Annotated[str, StringConstraints(strict=True, max_length=64, pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]*$")]
ObservationId = Annotated[
    str,
    StringConstraints(strict=True, pattern=r"^(A(0[1-9]|1[0-7])|[LP](0[1-9]|1[0-2]))$"),
]
View = Literal["anterior", "lateral", "posterior"]
Side = Literal["none", "left", "right"]
Source = Literal["browser", "clinician"]

OBSERVATION_PREFIX: dict[View, str] = {"anterior": "A", "lateral": "L", "posterior": "P"}


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ObservationKey(Payload):
    observation_id: ObservationId
    side: Side = "none"

    @property
    def key(self) -> tuple[str, Side]:
        return self.observation_id, self.side


class Provenance(Payload):
    method: Token
    method_version: Token
    source: Source


class ObservationRule(ObservationKey):
    provenance: Provenance
    unit: Token | None = None
    labels: Annotated[list[Token], Field(min_length=1, max_length=32)] | None = None

    @model_validator(mode="after")
    def check_output_kind(self):
        if (self.unit is None) == (self.labels is None):
            raise ValueError("Specify a unit or a list of descriptive labels.")
        return self


class ProtocolDefinition(Payload):
    observations: Annotated[list[ObservationRule], Field(min_length=1, max_length=123)]

    @model_validator(mode="after")
    def check_unique_observations(self):
        if len({item.key for item in self.observations}) != len(self.observations):
            raise ValueError("An observation and side may be defined only once.")
        return self


class StandingObservation(ObservationKey):
    provenance: Provenance
    quality: Literal["available", "unavailable"]
    value: Annotated[float, Field(strict=True, allow_inf_nan=False)] | None = None
    unit: Token | None = None
    label: Token | None = None
    unavailable_reason: Token | None = None

    @model_validator(mode="after")
    def check_result(self):
        has_numeric = self.value is not None and self.unit is not None and self.label is None
        has_label = self.value is None and self.unit is None and self.label is not None
        if self.quality == "available":
            if self.unavailable_reason is not None or not (has_numeric or has_label):
                raise ValueError("Available observations require a value and unit or a descriptive label.")
        elif self.unavailable_reason is None or any(item is not None for item in (self.value, self.unit, self.label)):
            raise ValueError("Unavailable observations require a reason and empty result fields.")
        return self


class StandingRevisionInput(Payload):
    protocol_version: Token
    view: View
    side: Side = "none"
    finalized: Annotated[bool, Field(strict=True)] = False
    observations: Annotated[list[StandingObservation], Field(min_length=1, max_length=123)]

    @model_validator(mode="after")
    def check_capture(self):
        if (self.view == "lateral") != (self.side in ("left", "right")):
            raise ValueError("Lateral captures require a side. Anterior and posterior captures use none.")
        if len({item.key for item in self.observations}) != len(self.observations):
            raise ValueError("An observation and side may be submitted only once.")
        for item in self.observations:
            if not item.observation_id.startswith(OBSERVATION_PREFIX[self.view]):
                raise ValueError("The observation does not belong to this camera view.")
            if self.view == "lateral" and item.side not in ("none", self.side):
                raise ValueError("The observation side does not match the lateral capture.")
        return self


class StandingRevision(StandingRevisionInput):
    assessment_id: UUID
    revision: int
    recorded_at: datetime
    reviewed_by: UUID | None
    protocol_definition: ProtocolDefinition
