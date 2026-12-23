from datetime import UTC, datetime
from pathlib import Path
from secrets import token_urlsafe
from uuid import uuid4

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest
from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

from app import provision_clinician
from app.clinical_auth import PASSWORD_HASHER, SESSION_COOKIE, session_hash
from app.main import create_app
from app.models.clinical import ClinicalAudit, Clinician, ClinicianSession, ConsentEvent, Patient, StandingCapture
from app.schemas.clinical import ClinicianProfileInput, PatientInput

ORIGIN = "https://clinic.example"
EMAIL = "synthetic@example.test"
OTHER = "other@example.test"
PATIENT = {"full_name": "Synthetic Patient", "date_of_birth": "1995-01-01"}
POLICY = "synthetic-v1"
API = "/api/clinician"
ACCESS = "/api/assessments/standing/access"


@pytest.fixture
def clinical(postgres, monkeypatch):
    monkeypatch.setenv("PHYSIO_CONSENT_POLICY_VERSION", POLICY)
    password = token_urlsafe(20)
    with Session(postgres) as database, database.begin():
        for email in (EMAIL, OTHER):
            database.add(Clinician(email=email, password_hash=PASSWORD_HASHER.hash(password)))
    with TestClient(create_app(engine=postgres), base_url=ORIGIN) as client:
        yield client, password


def sign_in(client, password, email=EMAIL):
    response = client.post(API + "/login", json={"email": email, "password": password}, headers={"Origin": ORIGIN})
    assert response.status_code == 200, response.text
    assert response.json()["email"] == email
    assert "display_name" in response.json()
    return {"Origin": ORIGIN, "X-CSRF-Token": response.json()["csrf_token"]}


def create_patient(client, tokens):
    response = client.post(API + "/patients", json=PATIENT, headers=tokens)
    assert response.status_code == 201, response.text
    return response.json()["id"]


@pytest.mark.parametrize(("field", "value"), [
    ("full_name", "  "), ("date_of_birth", "9999-01-01"), ("gender", "unknown"),
    ("contact_number", "123"), ("height_cm", 0), ("height_cm", float("inf")),
    ("weight_kg", -2), ("weight_kg", True), ("medical_history", "x" * 2001),
    ("health_issues", "x" * 2001), ("pain_level", "x" * 201),
])
def test_patient_input_rejects_invalid_fields(field, value):
    with pytest.raises(ValidationError):
        PatientInput.model_validate({**PATIENT, field: value})


@pytest.mark.parametrize("display_name", ["", "  ", "x" * 121, 42])
def test_clinician_profile_rejects_invalid_display_names(display_name):
    with pytest.raises(ValidationError):
        ClinicianProfileInput.model_validate({"display_name": display_name})


def test_patient_registration_edits_search_and_persistence(postgres, clinical):
    client, password = clinical
    tokens = sign_in(client, password)
    baseline_id = create_patient(client, tokens)
    profile_fields = {
        "full_name": "Detailed Example", "date_of_birth": "1990-04-15", "gender": "Other",
        "contact_number": "+1 (202) 555-0100", "height_cm": 172.4, "weight_kg": 68.2,
        "medical_history": "Prior surgery", "health_issues": "Shoulder stiffness", "pain_level": "0/10 today",
    }
    created = client.post(API + "/patients", json=profile_fields, headers=tokens)
    assert created.status_code == 201, created.text
    patient_id = created.json()["id"]
    endpoint = f"{API}/patients/{patient_id}"
    assert created.json() == {**profile_fields, "id": patient_id}
    assert client.get(endpoint + "?include_assessments=true").json() == {**created.json(), "assessments": []}

    legacy_edit = {"full_name": "Edited Example", "date_of_birth": profile_fields["date_of_birth"]}
    assert client.put(endpoint, json=legacy_edit, headers=tokens).json()["height_cm"] == 172.4
    updated = {**profile_fields, **legacy_edit, "pain_level": None, "weight_kg": 69.5}
    assert client.put(endpoint, json=updated, headers=tokens).status_code == 200
    assert client.put(endpoint, json={**updated, "height_cm": -1}, headers=tokens).status_code == 422

    assert client.post(API + "/logout", headers=tokens).status_code == 204
    assert client.get(endpoint).status_code == 401
    postgres.dispose()
    with TestClient(create_app(engine=postgres), base_url=ORIGIN) as fresh_client:
        fresh_tokens = sign_in(fresh_client, password)
        assert fresh_client.get(endpoint).json() == {**updated, "id": patient_id, "assessments": []}
        search_path = API + "/patients/search"
        for search in ({"query": "edited"}, {"query": patient_id[:10].upper()},
                       {"gender": "Other", "assessments": "without"}):
            response = fresh_client.post(search_path, json=search, headers=fresh_tokens)
            assert response.json() == [{"id": patient_id, **legacy_edit, "gender": "Other"}]
        assert fresh_client.post(search_path, json={"assessments": "with"}, headers=fresh_tokens).json() == []
        assert fresh_client.post(search_path, json={"query": "%"}, headers=fresh_tokens).json() == []
        first_page = fresh_client.post(search_path, json={"limit": 1}, headers=fresh_tokens).json()
        second_page = fresh_client.post(search_path, json={"limit": 1, "offset": 1}, headers=fresh_tokens).json()
        assert [row["id"] for row in first_page + second_page] == [patient_id, baseline_id]

    with TestClient(create_app(engine=postgres), base_url=ORIGIN) as other_client:
        other_tokens = sign_in(other_client, password, email=OTHER)
        assert other_client.get(endpoint + "?include_assessments=true").status_code == 404
        assert other_client.post(API + "/patients/search", json={"query": patient_id}, headers=other_tokens).json() == []
        assert other_client.put(endpoint, json=updated, headers=other_tokens).status_code == 404


def test_latest_migrations_preserve_existing_patient_and_clinician(postgres):
    configuration = Config(Path(__file__).resolve().parents[1] / "alembic.ini")
    clinician_id, patient_id = uuid4(), uuid4()
    with postgres.connect() as connection:
        configuration.attributes["connection"] = connection
        command.downgrade(configuration, "0004_assessment_executions")

    with postgres.begin() as connection:
        connection.execute(text(
            "INSERT INTO clinicians (id, email, password_hash, active) VALUES (:id, :email, :hash, true)"
        ), {"id": clinician_id, "email": "migration@example.test", "hash": "fixture"})
        connection.execute(text(
            "INSERT INTO clinical_patients (id, clinician_id, full_name, date_of_birth) "
            "VALUES (:id, :clinician_id, 'Existing Patient', DATE '1980-01-02')"
        ), {"id": patient_id, "clinician_id": clinician_id})

    with postgres.connect() as connection:
        configuration.attributes["connection"] = connection
        command.upgrade(configuration, "head")

    with Session(postgres) as database:
        saved = database.get(Patient, patient_id)
        assert saved.full_name == "Existing Patient"
        assert saved.date_of_birth.isoformat() == "1980-01-02"
        assert saved.clinician_id == clinician_id
        assert saved.contact_number is None and saved.height_cm is None and saved.health_issues is None
        assert database.get(Clinician, clinician_id).display_name is None


def test_only_admin_provisioning_creates_a_clinician_with_a_saved_username(postgres, clinical, monkeypatch):
    client, password = clinical
    email = "admin-provisioned@example.test"
    credentials = {"email": email, "password": password}
    origin = {"Origin": ORIGIN}
    for path in ("/signup", "/sign-up", "/register", "/registration"):
        assert client.post(API + path, json=credentials, headers=origin).status_code == 404
    assert client.post(API + "/login", json=credentials, headers=origin).status_code == 401

    entries = iter([email, " Avery Taylor "])
    monkeypatch.setattr("builtins.input", lambda _: next(entries))
    monkeypatch.setattr(provision_clinician, "getpass", lambda _: password)
    monkeypatch.setattr(provision_clinician, "make_engine", lambda: postgres)
    provision_clinician.main()

    signed_in = client.post(API + "/login", json=credentials, headers=origin)
    assert signed_in.status_code == 200
    assert signed_in.json()["display_name"] == "Avery Taylor"
    headers = {**origin, "X-CSRF-Token": signed_in.json()["csrf_token"]}
    assert client.put(API + "/profile", json={"display_name": "Changed"}, headers=headers).status_code == 404
    session = client.get(API + "/session").json()
    assert session["display_name"] == "Avery Taylor"
    assert session["email"] == email


def test_clinician_cookie_csrf_and_revocation(postgres, clinical):
    client, password = clinical
    assert client.get(ACCESS).status_code == 401
    assert client.post(API + "/login", json={"email": EMAIL, "password": password}).status_code == 403
    invalid = client.post(API + "/login", json={"email": EMAIL, "password": "incorrect"}, headers={"Origin": ORIGIN})
    unknown = client.post(API + "/login", json={"email": "unknown@example.test", "password": "incorrect"},
                          headers={"Origin": ORIGIN})
    assert invalid.status_code == unknown.status_code == 401
    assert invalid.json() == unknown.json()

    headers = sign_in(client, password)
    assert client.get(API + "/session").json()["email"] == EMAIL
    raw_token = client.cookies.get(SESSION_COOKIE)
    assert token_is_hashed(postgres, raw_token)
    assert client.get(ACCESS).status_code == 204
    assert client.post(API + "/patients", json=PATIENT, headers={"Origin": ORIGIN}).status_code == 403
    assert client.post(API + "/patients", json=PATIENT, headers={**headers, "Origin": "https://other.test"}).status_code == 403
    assert client.post(API + "/logout", headers=headers).status_code == 204
    client.cookies.set(SESSION_COOKIE, raw_token)
    assert client.get(ACCESS).status_code == 401

    sign_in(client, password)
    with postgres.begin() as database:
        database.execute(update(ClinicianSession).values(expires_at=datetime.now(UTC)))
        assert "logout" in set(database.scalars(select(ClinicalAudit.action)))
    assert client.get(ACCESS).status_code == 401


def token_is_hashed(postgres, raw_token):
    with Session(postgres) as database:
        stored = database.get(ClinicianSession, session_hash(raw_token))
        return stored is not None and stored.token_hash != raw_token


def test_cookie_attributes(clinical):
    client, password = clinical
    response = client.post(API + "/login", json={"email": EMAIL, "password": password}, headers={"Origin": ORIGIN})
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie and "secure" in cookie and "samesite=strict" in cookie
    assert response.headers["cache-control"] == "no-store"


def test_static_self_assessment_configuration_is_patient_scoped_and_revisioned(clinical):
    client, password = clinical
    tokens = sign_in(client, password)
    patient_id = create_patient(client, tokens)
    second_id = create_patient(client, tokens)
    profile = f"{API}/patients/{patient_id}"
    endpoint = profile + "/self-assessment/static-posture"
    empty = {"revision": 0, "steps": []}
    record = client.get(profile).json()
    assert {key: record[key] for key in ("id", *PATIENT)} == {"id": patient_id, **PATIENT}
    assert record["medical_history"] is None
    assert client.get(endpoint).json() == empty

    first = {"assessment_id": "cobra", "sequence": 1, "duration_seconds": 30, "flexibility_type": "back-strength"}
    second = {"assessment_id": "posture-posterior", "sequence": 2, "duration_seconds": 12, "flexibility_type": None}
    submitted = {"revision": 0, "steps": [second, first]}
    saved = {"revision": 1, "steps": [first, second]}
    assert client.put(endpoint, json=submitted, headers={"Origin": ORIGIN}).status_code == 403
    assert client.put(endpoint, json=submitted, headers=tokens).json() == saved
    assert client.get(endpoint).json() == saved
    assert client.get(f"{API}/patients/{second_id}/self-assessment/static-posture").json() == empty
    assert client.put(endpoint, json=submitted, headers=tokens).json() == saved

    reordered = [{**second, "sequence": 1}, {**first, "sequence": 2, "duration_seconds": 45}]
    assert client.put(endpoint, json={"revision": 0, "steps": reordered}, headers=tokens).status_code == 409
    assert client.put(endpoint, json={"revision": 1, "steps": reordered}, headers=tokens).json() == {
        "revision": 2, "steps": reordered,
    }
    assert client.put(endpoint, json={"revision": 2, "steps": []}, headers=tokens).status_code == 200
    assert client.get(endpoint).json() == {"revision": 3, "steps": []}

    with TestClient(client.app, base_url=ORIGIN) as other:
        assert other.get(endpoint).status_code == 401
        other_tokens = sign_in(other, password, OTHER)
        assert other.get(profile).status_code == 404
        assert other.get(endpoint).status_code == 404
        assert other.put(endpoint, json=submitted, headers=other_tokens).status_code == 404


def test_patient_ownership_and_measurement_only_session(postgres, clinical):
    client, password = clinical
    tokens = sign_in(client, password)
    patient_id = create_patient(client, tokens)
    patient = f"{API}/patients/{patient_id}"
    capture = f"{API}/standing/captures/{uuid4()}"
    assert client.get(patient + "/consent").json()["camera"]["state"] == "not_recorded"
    assert client.put(capture, json={"patient_id": patient_id}, headers=tokens).status_code == 403
    bad_version = {"granted": True, "policy_version": "unknown-v1"}
    assert client.put(patient + "/consent/camera", json=bad_version, headers=tokens).status_code == 409

    grant = {"granted": True, "policy_version": POLICY}
    assert client.put(patient + "/consent/camera", json=grant, headers=tokens).status_code == 200
    assert client.put(patient + "/consent/camera", json=grant, headers=tokens).status_code == 200
    opened = client.put(capture, json={"patient_id": patient_id}, headers=tokens)
    assert opened.status_code == 200 and opened.json()["image_permitted"] is False
    assert client.put(capture, json={"patient_id": patient_id}, headers=tokens).json() == opened.json()
    assert client.put(patient + "/consent/image", json=grant, headers=tokens).status_code == 200
    assert client.get(capture).json()["image_permitted"] is True

    with TestClient(client.app, base_url=ORIGIN) as other:
        other_tokens = sign_in(other, password, OTHER)
        assert other.get(API + "/patients").json() == []
        assert other.get(patient + "/consent").status_code == 404
        assert other.put(patient, json=PATIENT, headers=other_tokens).status_code == 404
        assert other.get(capture).status_code == 404
    revision = f"/api/assessments/standing/{uuid4()}/revisions/1"
    assert client.get(revision).status_code == 403
    assert client.get(revision, headers={"X-Standing-Capture": opened.json()["id"]}).status_code == 404

    assert client.put(patient + "/consent/camera", json={"granted": False}, headers=tokens).status_code == 200
    assert client.get(capture).status_code == 403
    assert client.get(revision, headers={"X-Standing-Capture": opened.json()["id"]}).status_code == 403
    assert client.put(patient + "/consent/camera", json=grant, headers=tokens).status_code == 200
    assert client.get(capture).status_code == 403
    assert client.delete(capture, headers=tokens).status_code == 204
    assert client.get(capture).status_code == 404
    with Session(postgres) as database:
        events = database.scalars(select(ConsentEvent).order_by(ConsentEvent.id)).all()
        assert [(event.scope, event.granted) for event in events] == [
            ("camera", True), ("image", True), ("camera", False), ("camera", True),
        ]
        assert list(database.scalars(select(ClinicalAudit.action)
                    .where(ClinicalAudit.action == "standing_capture_opened"))) == ["standing_capture_opened"]


def test_unconfigured_consent_policy_blocks_grants(postgres, monkeypatch):
    monkeypatch.delenv("PHYSIO_CONSENT_POLICY_VERSION", raising=False)
    password = token_urlsafe(20)
    with Session(postgres) as database, database.begin():
        database.add(Clinician(email=EMAIL, password_hash=PASSWORD_HASHER.hash(password)))
    with TestClient(create_app(engine=postgres), base_url=ORIGIN) as client:
        tokens = sign_in(client, password)
        patient = create_patient(client, tokens)
        consent = client.put(f"{API}/patients/{patient}/consent/camera", headers=tokens,
                             json={"granted": True, "policy_version": POLICY})
        assert consent.status_code == 409


def test_full_assessment_capture_is_measurement_only_and_patient_scoped(postgres, clinical):
    client, password = clinical
    tokens = sign_in(client, password)
    first_patient = create_patient(client, tokens)
    second_patient = create_patient(client, tokens)
    capture_id = uuid4()
    endpoint = f"{API}/standing/captures/{capture_id}"
    payload = {"patient_id": first_patient, "purpose": "full-assessment"}
    assert client.put(endpoint, json=payload).status_code == 403
    expected = {"id": str(capture_id), "patient_id": first_patient, "image_permitted": False}
    assert client.put(endpoint, json=payload, headers=tokens).json() == expected
    assert client.put(endpoint, json=payload, headers=tokens).json() == expected
    assert client.put(endpoint, json={**payload, "patient_id": second_patient}, headers=tokens).status_code == 409
    assert client.get(endpoint).json() == expected
    assert client.get(ACCESS, headers={"X-Standing-Capture": str(capture_id)}).status_code == 404

    with TestClient(client.app, base_url=ORIGIN) as other:
        other_tokens = sign_in(other, password, OTHER)
        assert other.get(endpoint).status_code == 404
        assert other.put(endpoint, headers=other_tokens, json=payload).status_code == 404

    with Session(postgres) as database:
        assert database.get(StandingCapture, capture_id).camera_consent_id is None
        assert database.scalars(select(ConsentEvent)).all() == []

    assert client.delete(endpoint, headers=tokens).status_code == 204
    assert client.get(endpoint).status_code == 404
