from datetime import UTC, datetime
from uuid import uuid4

import pytest

from app.assessment_comparisons import compare_readings, standing_readings
from app.schemas.assessments import StandingRevision


def standing(*, unit="deg", source="browser", method="fixture", version="v1", protocol="fixture-v1", value=0.0):
    provenance = {"source": source, "method": method, "method_version": version}
    return StandingRevision.model_validate({
        "assessment_id": uuid4(), "recorded_at": datetime.now(UTC), "revision": 1, "finalized": True,
        "reviewed_by": uuid4(), "view": "anterior", "protocol_version": protocol,
        "protocol_definition": {"observations": [{"observation_id": "A01", "unit": unit, "provenance": provenance}]},
        "observations": [{"observation_id": "A01", "unit": unit, "provenance": provenance, "value": value,
                          "quality": "available"}],
    })


@pytest.mark.parametrize("changes", [
    {"unit": "mm"}, {"source": "clinician"}, {"method": "fixture-other"}, {"version": "v2"}, {"protocol": "fixture-v2"},
])
def test_standing_difference_requires_matching_protocol_method_and_unit(changes):
    before = standing_readings(standing())
    after = standing_readings(standing(**changes, value=2.0))
    row, = compare_readings(before, after)
    assert row.previous == "0 deg"
    assert row.current.startswith("2 ")
    assert not row.comparable
    assert row.difference == "Different measurement methods or units"


def test_standing_comparison_preserves_real_zero_and_direction_of_change():
    before = standing_readings(standing(value=1.25))
    after = standing_readings(standing(value=0.0))
    row, = compare_readings(before, after)
    assert row.comparable
    assert (row.previous, row.current, row.difference) == ("1.25 deg", "0 deg", "-1.25 deg")
