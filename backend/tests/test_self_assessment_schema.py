import pytest
from pydantic import ValidationError

from app.schemas.self_assessments import SelfAssessmentConfig


def step(assessment_id="cobra", sequence=1, duration_seconds=30, flexibility_type="back-strength"):
    return dict(assessment_id=assessment_id, sequence=sequence, duration_seconds=duration_seconds,
                flexibility_type=flexibility_type)


def test_static_posture_steps_are_returned_in_sequence_order():
    steps = [step(sequence=2), step("posture-left", flexibility_type=None)]
    config = SelfAssessmentConfig.model_validate({"revision": 0, "steps": steps})
    assert config.model_dump()["steps"] == list(reversed(steps))


@pytest.mark.parametrize("steps", [
    [step("unknown-assessment")],
    [step(flexibility_type="unknown-type")],
    [step(duration_seconds="30")],
    [step(duration_seconds=0)],
    [step(duration_seconds=1.5)],
    [step(duration_seconds=2_147_483_648)],
    [step(sequence=2)],
    [step(), step("chair")],
    [{**step(), "snapshot": "unexpected"}],
])
def test_static_posture_rejects_invalid_steps(steps):
    with pytest.raises(ValidationError):
        SelfAssessmentConfig.model_validate({"revision": 0, "steps": steps})
