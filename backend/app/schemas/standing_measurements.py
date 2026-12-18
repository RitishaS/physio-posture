"""Immutable v1 image-plane summaries. Structural checks cannot attest camera origin."""
import json
from math import nextafter, ulp
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

_V1 = json.loads(Path(__file__).with_name("standing_measurements_v1.json").read_text(encoding="utf8"))
# Labels are presentation metadata, never supplied by the client or stored in JSONB.
MANIFEST = {view: [{key: value for key, value in row.items() if key != "label"} for row in rows]
            for view, rows in _V1.items()}


def channel_label(view: str, row: "Measurement") -> str:
    definition = next(item for item in _V1[view] if item["observation_id"] == row.observation_id
                      and item["side"] == row.side)
    return f"{definition['label']} ({row.side}) · {'/'.join(row.shared_observation_ids)}"



VIEWS = {"posture-anterior": "anterior", "posture-posterior": "posterior",
         "posture-left": "left-lateral", "posture-right": "right-lateral"}
Number = Annotated[float, Field(allow_inf_nan=False, ge=-180, le=180)]
# Quality.exceeds checks the combined nonnegative interval, including roundoff.
Time = Annotated[float, Field(allow_inf_nan=False, ge=0)]
Count = Annotated[int, Field(ge=0, le=120)]
Reason = Literal["no-samples", "no-valid-samples", "insufficient-valid-samples",
                 "ambiguous-angular-span", "channel-withdrawn", "pose-lost", "invalidated"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True)


class Aggregation(Strict):
    method: Literal["median"]
    window_ms: Annotated[int, Field(ge=2000, le=2000)]
    max_frames: Annotated[int, Field(ge=120, le=120)]
    min_valid_samples: Annotated[int, Field(ge=5, le=5)]


class Quality(Strict):
    valid_samples: Count
    total_samples: Count
    sample_span_ms: Time
    last_sample_age_ms: Time | None
    minimum: Number | None
    maximum: Number | None
    median_absolute_deviation: Number | None

    @model_validator(mode="after")
    def timing(self):
        if self.valid_samples > self.total_samples:
            raise ValueError("Excess valid samples")
        if (self.total_samples == 0) != (self.last_sample_age_ms is None):
            raise ValueError("Age requires samples")
        if (self.total_samples > 1) != (self.sample_span_ms > 0):
            raise ValueError("Invalid acquisition span")
        if self.exceeds(2000):
            raise ValueError("Outside hold window")
        return self

    def exceeds(self, limit_ms: int) -> bool:
        # Two binary64 differences and their sum can round upward. Two units
        # of last-place spacing at the bound cover reconstruction only.
        return self.coverage > limit_ms + 2 * ulp(limit_ms)

    @property
    def coverage(self):
        return self.sample_span_ms + (self.last_sample_age_ms or 0)


class Measurement(Strict):
    observation_id: Annotated[str, Field(max_length=64)]
    shared_observation_ids: list[Annotated[str, Field(max_length=64)]] = Field(min_length=1, max_length=4)
    side: Literal["left", "right", "bilateral"]
    proxy: Annotated[str, Field(max_length=40)]
    method: Annotated[str, Field(max_length=40)]
    unit: Literal["deg"]
    availability: Literal["available", "unavailable"]
    value: Number | None
    unavailable_reason: Reason | None
    quality: Quality

    @model_validator(mode="after")
    def statistics(self):
        q = self.quality
        directed = self.method in ("signed-joint-deviation", "signed-vertical-inclination")
        lo, hi, mad = q.minimum, q.maximum, q.median_absolute_deviation
        if self.availability == "unavailable":
            if any(n is not None for n in (self.value, lo, hi, mad)):
                raise ValueError("Unavailable measurements cannot carry values")
            if not q.total_samples:
                reasons = {"no-samples", "pose-lost", "invalidated"}
            elif not q.valid_samples:
                reasons = {"no-valid-samples"}
            elif q.valid_samples < 5:
                reasons = {"insufficient-valid-samples"}
            else:
                reasons = {"channel-withdrawn"}
                if directed:
                    reasons.add("ambiguous-angular-span")
            if self.unavailable_reason not in reasons:
                raise ValueError("Inconsistent reason")
            return self
        if q.valid_samples < 5 or self.unavailable_reason is not None or None in (self.value, lo, hi, mad):
            raise ValueError("Missing qualified statistics")
        center = self.value
        if not lo <= center <= hi or mad < 0:
            raise ValueError("Inconsistent median or deviation")
        # For 2k+1 samples, at least k+1 lie between the median and each
        # endpoint. For 2k, include the opposite middle sample too: the two
        # middle values are equidistant from their exact midpoint. Thus MAD
        # cannot exceed the shorter radius. The even midpoint can round by
        # half an ulp, shifting the two radii apart by at most one ulp.
        radius = min(center - lo, hi - center)
        tolerance = 0.0 if q.valid_samples % 2 else ulp(center) + ulp(radius)
        if radius == 0 and mad:
            # At an endpoint at least half the deviations are zero. The only
            # nonzero even MAD comes from a middle pair one float apart whose
            # midpoint rounds back to the endpoint (as in the JS aggregator).
            neighbor = nextafter(center, hi if center == lo else lo)
            if (q.valid_samples % 2 or (center + neighbor) / 2 != center
                    or mad != abs(neighbor - center) / 2):
                raise ValueError("Impossible deviation at a median endpoint")
        if mad > radius + tolerance:
            raise ValueError("Dispersion is impossible for this median and range")
        if directed and hi - lo >= 180 - 4 * 2**-45:
            raise ValueError("Ambiguous directed span")
        if self.method == "signed-joint-deviation" and (lo == -180 or hi == 180):
            raise ValueError("Ambiguous reversal")
        if self.method == "signed-vertical-inclination" and lo == -180:
            raise ValueError("Noncanonical vertical endpoint")
        if self.method == "signed-horizontal-inclination" and (lo < -90 or hi > 90):
            raise ValueError("Horizontal domain")
        if self.method == "included-image-angle" and lo < 0:
            raise ValueError("Included angle domain")
        return self


class StandingMeasurements(Strict):
    schema_version: Annotated[int, Field(ge=1, le=1)]
    definition_version: Literal["standing-image-plane-v1"]
    capture_policy_version: Literal["hold-end-window-v1"]
    execution_id: Annotated[str, Field(pattern=r"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")]
    sequence: Annotated[int, Field(ge=1, le=2147483647)]
    view: Literal["anterior", "posterior", "left-lateral", "right-lateral"]
    attempt: Annotated[int, Field(ge=0, le=2147483647)]
    aggregation: Aggregation
    projection: Literal["image-plane"]
    interpretation: Literal["geometric-proxy"]
    validation_status: Literal["unvalidated"]
    measurements: list[Measurement] = Field(min_length=5, max_length=8)

    @model_validator(mode="after")
    def channels(self):
        expected = MANIFEST[self.view]
        if len(expected) != len(self.measurements):
            raise ValueError("Incomplete view")
        for row, identity in zip(self.measurements, expected, strict=True):
            if row.model_dump(include=set(identity)) != identity:
                raise ValueError("Unexpected channel or order")
        if len({(q.total_samples, q.sample_span_ms, q.last_sample_age_ms)
                for q in (row.quality for row in self.measurements)}) != 1:
            raise ValueError("Channels must share one acquisition window")
        return self
