from copy import deepcopy
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.schemas.standing_measurements import MANIFEST, StandingMeasurements


def snapshot(view="anterior", execution=None, sequence=1):
    quality = dict(valid_samples=5, total_samples=6, sample_span_ms=500, last_sample_age_ms=10,
                   minimum=0, maximum=0, median_absolute_deviation=0)
    return dict(schema_version=1, definition_version="standing-image-plane-v1",
                capture_policy_version="hold-end-window-v1", execution_id=str(execution or uuid4()),
                sequence=sequence, view=view, attempt=0, projection="image-plane",
                interpretation="geometric-proxy", validation_status="unvalidated",
                aggregation=dict(method="median", window_ms=2000, max_frames=120, min_valid_samples=5),
                measurements=[dict(deepcopy(row), availability="available", value=0, unavailable_reason=None,
                                   quality=quality.copy()) for row in MANIFEST[view]])


@pytest.mark.parametrize("view,count", list(zip(MANIFEST, [8, 8, 5, 5])))
def test_complete(view, count):
    data = snapshot(view)
    assert len(data["measurements"]) == count
    assert StandingMeasurements.model_validate(data).model_dump() == data


@pytest.mark.parametrize("changes", [
    dict(schema_version=True), dict(schema_version=2), dict(definition_version="future"),
    dict(capture_policy_version="future"), dict(video=""), dict(view="posterior"), dict(attempt=-1),
])
def test_contract(changes):
    with pytest.raises(ValidationError):
        StandingMeasurements.model_validate(snapshot() | changes)


@pytest.mark.parametrize("changes", [
    dict(value=True), dict(value=float("nan")), dict(value=float("inf")), dict(value="0"),
    dict(side="left"), dict(method="unknown"), dict(shared_observation_ids=[]), dict(landmarks=[]),
    dict(availability="unavailable"), dict(value=None), dict(value=1), dict(unavailable_reason="pose-lost"),
])
def test_channel(changes):
    data = snapshot()
    data["measurements"][0].update(changes)
    with pytest.raises(ValidationError):
        StandingMeasurements.model_validate(data)


@pytest.mark.parametrize("changes", [
    dict(minimum=1), dict(maximum=-1), dict(maximum=91), dict(minimum=-91),
    dict(median_absolute_deviation=1), dict(valid_samples=4), dict(valid_samples=7),
    dict(total_samples=121), dict(sample_span_ms=0), dict(last_sample_age_ms=1501),
    dict(sample_span_ms=501), dict(last_sample_age_ms=None), dict(timestamp=123),
])
def test_quality(changes):
    data = snapshot()
    data["measurements"][0]["quality"].update(changes)
    with pytest.raises(ValidationError):
        StandingMeasurements.model_validate(data)


def test_duplicate():
    data = snapshot()
    data["measurements"][1] = data["measurements"][0]
    with pytest.raises(ValidationError):
        StandingMeasurements.model_validate(data)


@pytest.mark.parametrize("value,expected", [(0., "0.0"), (-0., "0.0"), (-.01, "0.0"),
                                            (1.25, "1.3"), (-3.25, "-3.3"), (2.55, "2.5")])
def test_decimal(value, expected):
    from app.assessment_reports import decimal
    assert decimal(value) == expected


@pytest.mark.parametrize("method,lo,hi,valid", [
    ("signed-joint-deviation", -180, -180, False),
    ("signed-joint-deviation", -90, 90, False),
    ("signed-vertical-inclination", -180, -180, False),
    ("signed-vertical-inclination", 180, 180, True),
    ("included-image-angle", -1, 0, False),
    ("included-image-angle", 0, 180, True),
])
def test_method_endpoints(method, lo, hi, valid):
    data = snapshot("left-lateral")
    row = next(item for item in data["measurements"] if item["method"] == method)
    row["quality"].update(minimum=lo, maximum=hi)
    row["value"] = lo
    if valid:
        StandingMeasurements.model_validate(data)
    else:
        with pytest.raises(ValidationError):
            StandingMeasurements.model_validate(data)


@pytest.mark.parametrize("total,valid,reason", [
    (0, 0, "pose-lost"), (0, 0, "invalidated"), (0, 0, "no-samples"),
    (1, 0, "no-valid-samples"), (3, 3, "insufficient-valid-samples"), (6, 5, "channel-withdrawn"),
])
def test_unavailable_reasons(total, valid, reason):
    data = snapshot()
    for row in data["measurements"]:
        row.update(availability="unavailable", unavailable_reason=reason, value=None)
        row["quality"].update(total_samples=total, valid_samples=valid, sample_span_ms=0 if total < 2 else 200,
                              last_sample_age_ms=1 if total else None, minimum=None, maximum=None,
                              median_absolute_deviation=None)
    StandingMeasurements.model_validate(data)
    data["measurements"][0]["unavailable_reason"] = "ambiguous-angular-span"
    with pytest.raises(ValidationError):
        StandingMeasurements.model_validate(data)


@pytest.mark.parametrize("count", [5, 6, 119, 120])
@pytest.mark.parametrize("center,mad,valid", [
    (0, 4, False), (10, 4, False), (0, 0, True), (10, 0, True),
    (1, 2, False), (9, 2, False), (5, 5, True), (1, 1, True),
])
def test_mad_respects_both_radii(count, center, mad, valid):
    from app.schemas.standing_measurements import Measurement
    row = snapshot()["measurements"][0]
    row["value"] = center
    row["quality"].update(valid_samples=count, total_samples=count, minimum=0, maximum=10,
                          median_absolute_deviation=mad)
    if valid:
        Measurement.model_validate(row)
    else:
        with pytest.raises(ValidationError):
            Measurement.model_validate(row)


def test_even_rounded_midpoint_preserves_adjacent_binary64_values():
    from math import nextafter, ulp
    data = snapshot()
    row = data["measurements"][0]
    # Three readings at 1, three at its successor. The midpoint rounds to 1.
    row["value"] = 1
    row["quality"].update(valid_samples=6, minimum=1, maximum=nextafter(1., 2.),
                          median_absolute_deviation=ulp(1.) / 2)
    StandingMeasurements.model_validate(data)
    row["quality"].update(median_absolute_deviation=ulp(1.))
    with pytest.raises(ValidationError):
        StandingMeasurements.model_validate(data)
    row["quality"].update(median_absolute_deviation=ulp(1.) / 2)
    row["quality"].update(maximum=1)
    with pytest.raises(ValidationError):
        StandingMeasurements.model_validate(data)


@pytest.mark.parametrize("duration,span,age,valid", [
    (3, 35.3, 1964.7000000000003, True),
    (3, 2000.0000000000002, 0., True),
    (3, 2000.000000001, 0., False),
    (2, 1900., 100., True),
    (2, 1900., 100.000000001, False),
    (1, 999.5, .5, True),
    (1, 35.3, 964.7000000000002, True),
    (1, 999.5, .500000001, False),
    (1, 1000., 1., False),
])
def test_relative_time_reconstruction(duration, span, age, valid):
    from app.schemas.assessment_executions import AssessmentStepResult
    data = snapshot()
    for row in data["measurements"]:
        row["quality"].update(sample_span_ms=span, last_sample_age_ms=age)
    payload = dict(assessment_id="posture-anterior", sequence=1, duration_seconds=duration,
                   flexibility_type=None, status="completed", elapsed_seconds=duration, detected_samples=6,
                   missing_samples=0, landmark_count=33, unavailable_reason="protocol-unapproved",
                   attempts=0, standing_measurements=data)
    if valid:
        AssessmentStepResult.model_validate(payload)
    else:
        with pytest.raises(ValidationError):
            AssessmentStepResult.model_validate(payload)
