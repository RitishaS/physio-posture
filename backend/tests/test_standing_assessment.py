from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from datetime import date
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest
from sqlalchemy import inspect, update
from sqlalchemy.orm import Session

from app.api.assessments import StandingAccess, authorize_standing
from app.clinical_auth import current_clinician
from app.db import database_url
from app.main import create_app
from app.models.assessment import StandingProtocol
from app.models.clinical import Clinician, Patient
from app.schemas.assessments import ProtocolDefinition, StandingRevisionInput

ROOT = "/api/assessments/standing"
PROVENANCE = {"source": "browser", "method": "fixture-method", "method_version": "v1"}
PROTOCOL = ProtocolDefinition.model_validate({
    "observations": [
        {"observation_id": "A03", "unit": "deg", "provenance": PROVENANCE},
        {"observation_id": "A05", "unit": "deg", "provenance": PROVENANCE},
        {"observation_id": "A06", "labels": ["visible"], "provenance": PROVENANCE},
    ]
})


def capture():
    return {
        "protocol_version": "synthetic-v1",
        "view": "anterior",
        "observations": [
            {"observation_id": "A05", "provenance": PROVENANCE, "quality": "available", "value": 0, "unit": "deg"},
            {
                "observation_id": "A03", "provenance": PROVENANCE,
                "quality": "unavailable", "unavailable_reason": "occluded",
            },
            {"observation_id": "A06", "provenance": PROVENANCE, "quality": "available", "label": "visible"},
        ],
    }


@pytest.fixture
def authorized(postgres):
    with Session(postgres) as database, database.begin():
        database.add(StandingProtocol(version="synthetic-v1", definition=PROTOCOL.model_dump(mode="json")))
    application = create_app(engine=postgres)
    access = StandingAccess(clinician_id=uuid4(), patient_id=uuid4())
    application.dependency_overrides[authorize_standing] = lambda: access
    with TestClient(application) as client:
        yield client, application, access


def test_public_status_and_default_authentication(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with TestClient(create_app()) as client:
        assert client.get("/api/health").json() == {"status": "ok"}
        assert client.get("/api/ready").status_code == 503
        response = client.get(f"{ROOT}/access", headers={"Authorization": "Bearer sample"})
        assert response.status_code == 401
        assert response.headers["cache-control"] == "no-store"
        path = f"{ROOT}/{uuid4()}/revisions/1"
        assert client.get(path).status_code == 401
        assert client.put(path, json=capture()).status_code == 401


def test_database_url_requires_postgresql():
    with pytest.raises(ValueError, match="PostgreSQL"):
        database_url("sqlite://")
    with pytest.raises(ValueError, match="PostgreSQL"):
        database_url("postgresql://localhost:bad-port/standing_test")
    assert database_url("postgresql://example/standing_test").drivername == "postgresql+psycopg"


@pytest.mark.parametrize("value", [float("nan"), float("inf"), float("-inf"), True, "0"])
def test_rejects_nonfinite_and_nonnumeric_values(value):
    body = capture()
    body["observations"][0]["value"] = value
    with pytest.raises(ValidationError):
        StandingRevisionInput.model_validate(body)


@pytest.mark.parametrize("invalid", [
    {"view": "lateral"},
    {"side": "left"},
    {"view": "posterior"},
    {"video": "sample"},
    {"snapshot": "sample"},
    {"world_landmarks": []},
    {"patient_id": "sample"},
    {"reviewed_by": "sample"},
])
def test_rejects_wrong_capture_and_unexpected_fields(invalid):
    with pytest.raises(ValidationError):
        StandingRevisionInput.model_validate({**capture(), **invalid})


def test_rejects_duplicate_observations_and_unavailable_zero():
    body = capture()
    body["observations"].append(body["observations"][0])
    with pytest.raises(ValidationError):
        StandingRevisionInput.model_validate(body)
    body = capture()
    body["observations"][1]["value"] = 0
    with pytest.raises(ValidationError):
        StandingRevisionInput.model_validate(body)


def test_migration_round_trip(postgres):
    config = Config(Path(__file__).resolve().parents[1] / "alembic.ini")
    with postgres.connect() as connection:
        config.attributes["connection"] = connection
        expected = {
            "standing_protocols", "standing_assessments", "standing_revisions", "standing_observations",
        }
        assert expected <= set(inspect(connection).get_table_names())
        connection.rollback()
        command.check(config)
        connection.rollback()
        command.downgrade(config, "base")
        assert expected.isdisjoint(inspect(connection).get_table_names())
        connection.rollback()
        command.upgrade(config, "head")
        assert expected <= set(inspect(connection).get_table_names())


def test_reads_latest_saved_standing_revision_without_a_live_capture(postgres, authorized):
    client, application, access = authorized
    with Session(postgres) as database, database.begin():
        database.add(Clinician(id=access.clinician_id, email="standing-history@example.test", password_hash="fixture"))
        database.flush()
        database.add(Patient(id=access.patient_id, clinician_id=access.clinician_id,
                             full_name="Fixture Patient", date_of_birth=date(2000, 1, 1)))
    assessment_id = uuid4()
    revisions = f"{ROOT}/{assessment_id}/revisions"
    assert client.put(f"{revisions}/1", json=capture()).status_code == 200
    saved = client.put(f"{revisions}/2", json={**capture(), "finalized": True})
    assert saved.status_code == 200
    path = f"/api/clinician/patients/{access.patient_id}/standing-assessments/{assessment_id}"
    assert client.get(path).status_code == 401
    application.dependency_overrides[current_clinician] = lambda: SimpleNamespace(id=access.clinician_id)
    assert client.get(path).json() == saved.json()
    assert client.get(path.replace(str(access.patient_id), str(uuid4()))).status_code == 404
    assert client.get(path.replace(str(assessment_id), str(uuid4()))).status_code == 404
    report_path = f"/api/clinician/assessment-reports/{assessment_id}"
    report = client.get(report_path)
    assert report.status_code == 200
    assert report.json()["revision"] == 2
    sections = {section["title"]: section for section in report.json()["sections"]}
    assert sections["Patient information"]["fields"][0]["value"] == "Fixture Patient"
    assert [item["value"] for item in sections["Assessment results"]["groups"][0]["fields"]] == [
        "Unavailable - occluded", "0 deg", "visible",
    ]
    assert client.get(report_path + "/pdf", params={"kind": "standing", "revision": 2}).content.startswith(b"%PDF-")
    application.dependency_overrides[current_clinician] = lambda: SimpleNamespace(id=uuid4())
    assert client.get(path).status_code == 404
    assert client.get(report_path).status_code == 404
    assert client.get(report_path + "/pdf", params={"kind": "standing", "revision": 2}).status_code == 404
    del application.dependency_overrides[current_clinician]
    assert client.get(report_path).status_code == 401


def test_completed_standing_assessments_can_be_compared_without_live_camera(postgres, authorized):
    client, application, access = authorized
    with Session(postgres) as database, database.begin():
        database.add(Clinician(id=access.clinician_id, email="standing-compare@example.test", password_hash="fixture"))
        database.flush()
        database.add(Patient(id=access.patient_id, clinician_id=access.clinician_id,
                             full_name="Fixture Patient", date_of_birth=date(2000, 1, 1)))
    first, second = uuid4(), uuid4()
    assert client.put(f"{ROOT}/{first}/revisions/1", json={**capture(), "finalized": True}).status_code == 200
    later = capture()
    later["observations"][0]["value"] = 2.5
    assert client.put(f"{ROOT}/{second}/revisions/1", json={**later, "finalized": True}).status_code == 200
    application.dependency_overrides.pop(authorize_standing)
    application.dependency_overrides[current_clinician] = lambda: SimpleNamespace(id=access.clinician_id)
    path = f"/api/clinician/patients/{access.patient_id}/assessment-comparison"
    query = {"first_id": first, "first_kind": "standing", "second_id": second, "second_kind": "standing"}
    response = client.get(path, params=query)
    assert response.status_code == 200
    assert response.json()["rows"] == [
        {"parameter": "A05", "previous": "0 deg", "current": "2.5 deg", "difference": "+2.5 deg", "comparable": True},
    ]
    assert client.get(path + "/pdf", params={**query, "previous_revision": 1, "current_revision": 1}).status_code == 200


def test_round_trip_and_finalized_revision_history(postgres, authorized):
    client, _, access = authorized
    assert client.get("/api/ready").json() == {"status": "ready"}
    probe = client.get(f"{ROOT}/access")
    assert probe.status_code == 204 and probe.content == b""
    path = f"{ROOT}/{uuid4()}/revisions"
    body = capture()
    first = client.put(f"{path}/1", json=body)
    assert first.status_code == 200, first.text
    result = first.json()
    unavailable, measured, descriptive = result["observations"]
    assert unavailable["value"] is None and unavailable["unavailable_reason"] == "occluded"
    assert measured["value"] == 0 and measured["unit"] == "deg"
    assert descriptive["label"] == "visible"

    changed = deepcopy(PROTOCOL.model_dump(mode="json"))
    changed["observations"][1]["unit"] = "mm"
    with postgres.begin() as connection:
        connection.execute(update(StandingProtocol).values(definition=changed))
    body["observations"].reverse()
    assert client.put(f"{path}/1", json=body).json() == result

    body["finalized"] = True
    second = client.put(f"{path}/2", json=body)
    assert second.status_code == 200, second.text
    assert second.json()["reviewed_by"] == str(access.clinician_id)
    assert second.json()["protocol_definition"] == result["protocol_definition"]
    assert client.get(f"{path}/1").json() == result
    assert client.get(f"{path}/2").json() == second.json()
    assert client.put(f"{path}/3", json=body).status_code == 409


def test_protocol_and_patient_scope_enforcement(authorized):
    client, application, access = authorized
    path = f"{ROOT}/{uuid4()}/revisions/1"
    bad_unit = capture()
    bad_unit["observations"][0]["unit"] = "mm"
    assert client.put(path, json=bad_unit).status_code == 422
    bad_method = capture()
    bad_method["observations"][0]["provenance"] = {**PROVENANCE, "method_version": "v2"}
    assert client.put(path, json=bad_method).status_code == 422
    bad_media = capture()
    bad_media["observations"][0]["raw_landmarks"] = "redaction-marker"
    rejected = client.put(path, json=bad_media)
    assert rejected.status_code == 422 and "redaction-marker" not in rejected.text
    assert client.get(path).status_code == 404
    assert client.put(path, json=capture()).status_code == 200

    for other in (StandingAccess(access.clinician_id, uuid4()), StandingAccess(uuid4(), access.patient_id)):
        application.dependency_overrides[authorize_standing] = lambda: other
        assert client.get(path).status_code == 404
        assert client.put(path, json=capture()).status_code == 404
    application.dependency_overrides[authorize_standing] = lambda: StandingAccess(access.clinician_id)
    assert client.get(path).status_code == 403


def test_concurrent_revision_writes(authorized):
    client, _, _ = authorized
    path = f"{ROOT}/{uuid4()}/revisions/1"
    alternative = capture()
    alternative["observations"][0]["value"] = 1.25
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda body: client.put(path, json=body), [capture(), alternative]))
    assert sorted(result.status_code for result in responses) == [200, 409]
    saved = next(result.json() for result in responses if result.status_code == 200)
    assert client.get(path).json() == saved
