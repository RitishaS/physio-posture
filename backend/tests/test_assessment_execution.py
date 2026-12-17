from copy import deepcopy
from datetime import UTC, date, datetime, timedelta
from io import BytesIO
from types import SimpleNamespace
from uuid import uuid4

from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest
from pypdf import PdfReader
from sqlalchemy.orm import Session

from app.clinical_auth import ActiveClinician, current_clinician
from app.api.assessment_executions import check_results
from app.main import create_app
from app.models.assessment import StandingAssessment, StandingProtocol, StandingRevisionRecord
from app.models.clinical import Clinician, ClinicianSession, Patient, PatientSelfAssessment
from app.schemas.assessment_executions import AssessmentExecutionUpdate, AssessmentStepResult

ROOT = "/api/clinician/assessment-executions"
PLAN = [
    {"assessment_id": "cobra", "sequence": 1, "duration_seconds": 12, "flexibility_type": "back-strength"},
    {"assessment_id": "posture-left", "sequence": 2, "duration_seconds": 8, "flexibility_type": None},
]


def result(step, **changes):
    return {
        **step,
        "status": "pending",
        "elapsed_seconds": 0,
        "detected_samples": 0,
        "missing_samples": 0,
        "landmark_count": 0,
        "quality_status": "unverified",
        "result_valid": False,
        "unavailable_reason": "not-assessed",
        "attempts": 0,
        "observation": "",
        "preview_angles": {},
        **changes,
    }


def test_execution_result_rejects_valid_claims_and_unapproved_measurement_fields():
    with pytest.raises(ValidationError):
        AssessmentStepResult.model_validate({**result(PLAN[0]), "result_valid": True})
    with pytest.raises(ValidationError):
        AssessmentStepResult.model_validate({**result(PLAN[0]), "angle_degrees": 90})
    with pytest.raises(ValidationError):
        AssessmentStepResult.model_validate(result(
            PLAN[0], status="completed", elapsed_seconds=12, detected_samples=1,
            unavailable_reason="protocol-unapproved", preview_angles={"trunk": 12.5},
        ))
    with pytest.raises(ValidationError):
        AssessmentStepResult.model_validate(result(
            PLAN[1], status="completed", elapsed_seconds=8, detected_samples=1,
            unavailable_reason="protocol-unapproved", preview_angles={"shoulder": 12.5},
        ))
    with pytest.raises(ValidationError):
        AssessmentExecutionUpdate.model_validate({
            "revision": 0,
            "status": "completed",
            "results": [result(PLAN[0])],
            "finalized": False,
        })


def test_result_sequence_validation_accepts_later_configured_step_numbers():
    record = SimpleNamespace(steps=PLAN, results=[result(step) for step in PLAN])
    payload = AssessmentExecutionUpdate.model_validate({
        "revision": 0,
        "status": "in_progress",
        "results": [result(step) for step in PLAN],
    })
    check_results(record, payload)


@pytest.fixture
def execution_client(postgres, monkeypatch):
    clinician_id, patient_id, capture_id = uuid4(), uuid4(), uuid4()
    session_hash = "a" * 64
    identity = ActiveClinician(
        id=clinician_id,
        session_hash=session_hash,
        csrf_token="csrf",
        expires_at=datetime.now(UTC) + timedelta(hours=1),
    )
    with Session(postgres) as database, database.begin():
        database.add(Clinician(id=clinician_id, email=f"{clinician_id}@example.test",
                               password_hash="fixture", active=True))
        database.flush()
        database.add(Patient(
            id=patient_id, clinician_id=clinician_id, full_name="Synthetic Patient", date_of_birth=date(2000, 1, 1),
        ))
        database.add(ClinicianSession(
            token_hash=session_hash, clinician_id=clinician_id, expires_at=identity.expires_at,
        ))
        database.add(PatientSelfAssessment(
            patient_id=patient_id, category="static-posture", revision=3, steps=PLAN,
        ))
    monkeypatch.delenv("PHYSIO_CONSENT_POLICY_VERSION", raising=False)
    application = create_app(engine=postgres)
    application.dependency_overrides[current_clinician] = lambda: identity
    with TestClient(application) as client:
        opened = client.put(f"/api/clinician/standing/captures/{capture_id}", json={
            "patient_id": str(patient_id), "purpose": "full-assessment",
        })
        assert opened.status_code == 200, opened.text
        assert opened.json()["image_permitted"] is False
        yield client, clinician_id, patient_id, capture_id


def test_execution_persists_configured_order_results_and_final_review(execution_client, postgres):
    client, clinician_id, patient_id, capture_id = execution_client
    execution_id = uuid4()
    started = client.post(ROOT, json={
        "execution_id": str(execution_id),
        "patient_id": str(patient_id),
        "capture_id": str(capture_id),
        "category": "static-posture",
    })
    assert started.status_code == 201, started.text
    initial = started.json()
    profile_path = f"/api/clinician/patients/{patient_id}"
    assert client.get(profile_path, params={"include_assessments": True}).json()["assessments"] == []
    in_progress = client.get(profile_path, params={"include_assessments": True, "include_incomplete": True})
    assert [(item["id"], item["status"]) for item in in_progress.json()["assessments"]] == [
        (str(execution_id), "in_progress"),
    ]
    assert initial["config_revision"] == 3
    assert [step["assessment_id"] for step in initial["steps"]] == ["cobra", "posture-left"]
    assert all(not result["result_valid"] and result["quality_status"] == "unverified"
               for result in initial["results"])

    completed_first = result(PLAN[0], status="completed", elapsed_seconds=12,
                             detected_samples=4, landmark_count=33, unavailable_reason="protocol-unapproved")
    partial = client.put(f"{ROOT}/{execution_id}", json={
        "revision": 0,
        "status": "in_progress",
        "results": [completed_first, result(PLAN[1])],
    })
    assert partial.status_code == 200, partial.text
    assert partial.json()["revision"] == 1

    completed_second = result(PLAN[1], status="completed", elapsed_seconds=8,
                              detected_samples=2, missing_samples=1, landmark_count=31,
                              unavailable_reason="no-person-detected", observation="Visibility was interrupted.",
                              preview_angles={"trunk": 8.25})
    finalized = client.put(f"{ROOT}/{execution_id}", json={
        "revision": 1,
        "status": "completed",
        "results": [completed_first, completed_second],
        "finalized": True,
    })
    assert finalized.status_code == 200, finalized.text
    assert finalized.json()["reviewed_by"] == str(clinician_id)
    assert finalized.json()["results"][1]["observation"] == "Visibility was interrupted."
    assert finalized.json()["results"][1]["preview_angles"] == {"trunk": 8.25}
    assert client.get(f"{ROOT}/{execution_id}").json() == finalized.json()
    previous = client.get(f"{ROOT}/previous", params={
        "patient_id": str(patient_id), "assessment_id": "posture-left", "category": "static-posture",
    })
    assert previous.status_code == 200, previous.text
    assert previous.json()["result"]["preview_angles"] == {"trunk": 8.25}
    assert client.put(f"{ROOT}/{execution_id}", json={
        "revision": finalized.json()["revision"],
        "status": "completed",
        "results": [completed_first, completed_second],
        "finalized": True,
    }).json() == finalized.json()
    assert client.put(f"{ROOT}/{execution_id}", json={
        "revision": finalized.json()["revision"],
        "status": "completed",
        "results": [completed_first, completed_second],
    }).status_code == 409
    assert client.delete(f"/api/clinician/standing/captures/{capture_id}").status_code == 204
    assert client.get(f"{ROOT}/{execution_id}").json() == finalized.json()

    report_path = f"/api/clinician/assessment-reports/{execution_id}"
    report = client.get(report_path, params={"kind": "full"})
    assert report.status_code == 200, report.text
    sections = {section["title"]: section for section in report.json()["sections"]}
    assert {item["label"]: item["value"] for item in sections["Patient information"]["fields"]} == {
        "Patient name": "Synthetic Patient", "Patient ID": str(patient_id),
        "Age at assessment": f"{datetime.now(UTC).year - 2000} years", "Gender": "Not recorded",
        "Height": "Not recorded", "Weight": "Not recorded",
    }
    assert "no posture images" in sections["Posture images"]["message"]
    notes = sections["Clinical review"]["groups"][0]["fields"]
    assert [item["value"] for item in notes] == ["Visibility was interrupted."]
    assert client.get(report_path + "/pdf", params={"kind": "full", "revision": 1}).status_code == 409
    pdf = client.get(report_path + "/pdf", params={"kind": "full", "revision": finalized.json()["revision"]})
    assert pdf.status_code == 200, pdf.text if pdf.status_code != 200 else ""
    assert pdf.headers["Content-Type"] == "application/pdf"
    assert pdf.headers["Content-Disposition"] == f'attachment; filename="assessment-{execution_id}.pdf"'
    assert pdf.headers["Cache-Control"] == "no-store"
    content = "\n".join(page.extract_text() for page in PdfReader(BytesIO(pdf.content)).pages)
    for expected in ("Synthetic Patient", str(patient_id), "8.25° (unverified)", "Visibility was interrupted.",
                     "Final approval date and time", "Maximum detected landmarks", "31", "Unavailable"):
        assert expected in content
    assert client.get(report_path, params={"kind": "standing"}).status_code == 404

    standing_id = uuid4()
    with Session(postgres) as database, database.begin():
        database.add(StandingProtocol(version="profile-fixture", definition={}))
        database.flush()
        database.add(StandingAssessment(id=standing_id, patient_id=patient_id, clinician_id=clinician_id,
                                        view="lateral", side="left", protocol_version="profile-fixture",
                                        protocol_definition={}))
        database.flush()
        database.add_all([
            StandingRevisionRecord(assessment_id=standing_id, number=1),
            StandingRevisionRecord(assessment_id=standing_id, number=2, reviewed_by=clinician_id),
        ])

    profile = client.get(f"/api/clinician/patients/{patient_id}", params={"include_assessments": True})
    assert profile.status_code == 200
    latest, previous = profile.json()["assessments"]
    assert latest == {"id": str(standing_id), "kind": "standing", "recorded_at": latest["recorded_at"],
                      "status": "recorded", "finalized": True, "view": "lateral", "side": "left"}
    assert previous["id"] == str(execution_id) and previous["kind"] == "full" and previous["finalized"]
    matches = client.post("/api/clinician/patients/search", json={"assessments": "with"}).json()
    assert [row["id"] for row in matches] == [str(patient_id)]


def test_completed_execution_can_retake_a_step_before_final_approval(execution_client):
    client, _, patient_id, capture_id = execution_client
    execution_id = uuid4()
    started = client.post(ROOT, json={
        "execution_id": str(execution_id),
        "patient_id": str(patient_id),
        "capture_id": str(capture_id),
        "category": "static-posture",
    })
    assert started.status_code == 201
    finished = [
        result(step, status="completed", elapsed_seconds=step["duration_seconds"],
               detected_samples=1, landmark_count=33, unavailable_reason="protocol-unapproved")
        for step in PLAN
    ]
    completed = client.put(f"{ROOT}/{execution_id}", json={
        "revision": 0, "status": "completed", "results": finished,
    })
    assert completed.status_code == 200
    retaken = deepcopy(completed.json()["results"])
    retaken[0].update({
        "status": "pending", "elapsed_seconds": 0, "detected_samples": 0, "missing_samples": 0,
        "landmark_count": 0, "unavailable_reason": "not-assessed", "attempts": 1,
    })
    reopened = client.put(f"{ROOT}/{execution_id}", json={
        "revision": 1, "status": "in_progress", "results": retaken,
    })
    assert reopened.status_code == 200, reopened.text
    assert reopened.json()["results"][0]["attempts"] == 1


def test_execution_rejects_result_steps_outside_saved_configuration(execution_client):
    client, _, patient_id, capture_id = execution_client
    execution_id = uuid4()
    started = client.post(ROOT, json={
        "execution_id": str(execution_id),
        "patient_id": str(patient_id),
        "capture_id": str(capture_id),
        "category": "static-posture",
    })
    assert started.status_code == 201
    changed = deepcopy(started.json()["results"])
    changed[0]["assessment_id"] = "chair"
    response = client.put(f"{ROOT}/{execution_id}", json={
        "revision": 0, "status": "in_progress", "results": changed,
    })
    assert response.status_code == 422


def test_execution_is_scoped_to_its_clinician(execution_client):
    client, _, patient_id, capture_id = execution_client
    started = client.post(ROOT, json={
        "execution_id": str(uuid4()),
        "patient_id": str(patient_id),
        "capture_id": str(capture_id),
        "category": "static-posture",
    })
    assert started.status_code == 201
    execution_id = started.json()["id"]
    alternate = ActiveClinician(
        id=uuid4(), session_hash="b" * 64, csrf_token="csrf", expires_at=datetime.now(UTC) + timedelta(hours=1),
    )
    client.app.dependency_overrides[current_clinician] = lambda: alternate
    assert client.get(f"{ROOT}/{execution_id}").status_code == 404


def test_review_after_camera_close_and_previous_pose_result(execution_client):
    client, _, patient_id, capture_id = execution_client
    execution_id = uuid4()
    path = f"{ROOT}/{execution_id}"
    previous = f"{ROOT}/previous"
    params = {"patient_id": str(patient_id), "assessment_id": "cobra", "category": "static-posture"}
    assert client.post(ROOT, json={
        "execution_id": str(execution_id), "patient_id": str(patient_id), "capture_id": str(capture_id),
    }).status_code == 201
    outcomes = [result(PLAN[0], status="completed", elapsed_seconds=12, detected_samples=6, landmark_count=33,
                       unavailable_reason="protocol-unapproved"),
                result(PLAN[1], status="skipped", unavailable_reason="skipped")]
    payload = {"revision": 0, "status": "completed", "results": outcomes}
    ended = client.put(path, json=payload)
    assert ended.status_code == 200, ended.text
    assert client.put(path, json=payload).json() == ended.json()
    assert client.get(previous, params=params).json() is None
    assert client.delete(f"/api/clinician/standing/captures/{capture_id}").status_code == 204

    edited = deepcopy(outcomes)
    edited[0]["detected_samples"] = 7
    assert client.put(path, json={"revision": 1, "status": "completed", "results": edited}).status_code == 422
    outcomes[0]["observation"] = "Clinician observation"
    payload = {"revision": 1, "status": "completed", "results": outcomes, "finalized": True}
    reviewed = client.put(path, json=payload)
    assert reviewed.status_code == 200, reviewed.text
    assert client.put(path, json=payload).json() == reviewed.json()
    assert client.get(previous, params=params).json()["result"] == outcomes[0]
    assert client.get(previous, params={**params, "assessment_id": "posture-left"}).json() is None
    assert client.get(previous, params={**params, "patient_id": str(uuid4())}).status_code == 404


def test_session_can_end_with_already_saved_results_after_capture_closes(execution_client):
    client, _, patient_id, capture_id = execution_client
    execution_id = uuid4()
    started = client.post(ROOT, json={
        "execution_id": str(execution_id), "patient_id": str(patient_id), "capture_id": str(capture_id),
    })
    assert started.status_code == 201, started.text
    assert client.delete(f"/api/clinician/standing/captures/{capture_id}").status_code == 204
    stopped = client.put(f"{ROOT}/{execution_id}", json={
        "revision": 0, "status": "stopped", "results": started.json()["results"],
    })
    assert stopped.status_code == 200, stopped.text
    assert stopped.json()["status"] == "stopped"


def test_patient_comparison_preview_and_pdf_use_completed_saved_results(execution_client, postgres):
    client, clinician_id, patient_id, capture_id = execution_client
    config = f"/api/clinician/patients/{patient_id}/self-assessment/static-posture"
    front = {"assessment_id": "posture-anterior", "sequence": 1, "duration_seconds": 8, "flexibility_type": None}
    left = {**front, "assessment_id": "posture-left", "sequence": 2}
    right = {**left, "assessment_id": "posture-right"}

    def save_execution(steps, readings, config_revision, *, finalized=True):
        saved = client.put(config, json={"steps": steps, "revision": config_revision})
        assert saved.status_code == 200, saved.text
        execution_id = str(uuid4())
        started = client.post(ROOT, json={
            "execution_id": execution_id, "patient_id": str(patient_id), "capture_id": str(capture_id),
        })
        assert started.status_code == 201, started.text
        results = [
            result(step, status="completed", elapsed_seconds=8, detected_samples=4, landmark_count=33,
                   unavailable_reason="protocol-unapproved", preview_angles=angles)
            for step, angles in zip(steps, readings, strict=True)
        ]
        completed = client.put(f"{ROOT}/{execution_id}", json={
            "revision": 0, "status": "completed", "results": results, "finalized": finalized,
        })
        assert completed.status_code == 200, completed.text
        return completed.json()

    previous = save_execution([front, left], [{"shoulder": 0, "hip": 8.2}, {"trunk": 2.5}], 3)
    current = save_execution([front, right], [{"shoulder": 4.25, "hip": 7.1, "trunk": 3}, {"trunk": 9}], 4)
    pending = save_execution([front], [{"trunk": 3}], 5, finalized=False)
    path = f"/api/clinician/patients/{patient_id}/assessment-comparison"
    # A newer-first selection still compares in recorded order.
    params = {"first_id": current["id"], "first_kind": "full", "second_id": previous["id"], "second_kind": "full"}
    report = client.get(path, params=params)
    assert report.status_code == 200, report.text
    comparison = report.json()
    assert comparison["previous"]["id"] == previous["id"]
    assert comparison["current"]["id"] == current["id"]
    assert [(row["previous"], row["current"], row["difference"]) for row in comparison["rows"]] == [
        ("0°", "4.25°", "+4.25°"),
        ("8.2°", "7.1°", "-1.1°"),
        ("Unavailable in previous assessment", "3°", "Unavailable"),
        ("2.5°", "Not performed in current assessment", "Unavailable"),
        ("Not performed in previous assessment", "9°", "Unavailable"),
    ]
    revisions = {"previous_revision": previous["revision"], "current_revision": current["revision"]}
    pdf = client.get(path + "/pdf", params={**params, **revisions})
    assert pdf.status_code == 200
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.headers["cache-control"] == "no-store"
    assert pdf.headers["content-disposition"].startswith('attachment; filename="assessment-comparison-')
    content = " ".join(" ".join(page.extract_text().split()) for page in PdfReader(BytesIO(pdf.content)).pages)
    for expected in ("Assessment Comparison Report", "Synthetic Patient", str(patient_id), "+4.25°", "-1.1°",
                     "Not performed in current assessment", "Not performed in previous assessment"):
        assert expected in content
    assert client.get(path + "/pdf", params={**params, **revisions, "current_revision": 0}).status_code == 409
    assert client.get(path, params={**params, "first_id": pending["id"]}).status_code == 409
    assert client.get(path, params={**params, "first_id": previous["id"]}).status_code == 422
    assert client.get(path, params={**params, "first_id": uuid4()}).status_code == 404
    for original in (previous, current):
        assert client.get(f"{ROOT}/{original['id']}").json() == original
        assert client.get(f"/api/clinician/assessment-reports/{original['id']}").status_code == 200

    other_patient_id = uuid4()
    with Session(postgres) as database, database.begin():
        database.add(Patient(id=other_patient_id, clinician_id=clinician_id, full_name="Another Patient",
                             date_of_birth=date(2000, 1, 1)))
    other_path = path.replace(str(patient_id), str(other_patient_id))
    assert client.get(other_path, params=params).status_code == 404
    assert client.get(other_path + "/pdf", params={**params, **revisions}).status_code == 404
    with TestClient(create_app(engine=postgres)) as unauthenticated:
        assert unauthenticated.get(path, params=params).status_code == 401
        assert unauthenticated.get(path + "/pdf", params={**params, **revisions}).status_code == 401
