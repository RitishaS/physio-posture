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
from app.models.clinical import AssessmentExecution, Clinician, ClinicianSession, Patient, PatientSelfAssessment
from app.schemas.assessment_executions import AssessmentExecutionUpdate, AssessmentStepResult
from app.schemas.self_assessments import CATALOG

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


def test_bridge_snapshot_and_pdf_preserve_side_signed_angles_and_missing_channels():
    from app.assessment_reports import build_assessment_report
    from app.report_pdf import render_report_pdf
    from app.schemas.assessment_executions import AssessmentExecutionDetails

    step = dict(PLAN[0], assessment_id="bridge")
    snapshot = {"side": "right", "medians": {"trunk": -12.5, "trunk_thigh": 0, "knee": 85, "shank": None}}
    completed = result(step, status="completed", elapsed_seconds=12, detected_samples=8,
                       unavailable_reason="protocol-unapproved", bridge_measurements=snapshot)
    now = datetime.now(UTC)
    patient = Patient(id=uuid4(), full_name="Synthetic Patient", date_of_birth=date(2000, 1, 1))
    execution = AssessmentExecutionDetails(
        id=uuid4(), patient_id=patient.id, category="static-posture", config_revision=1, revision=2,
        steps=[step], results=[completed], status="completed", created_at=now, updated_at=now,
        finalized=False, reviewed_by=None,
    )
    restored = AssessmentExecutionDetails.model_validate_json(execution.model_dump_json())
    assert restored.results[0].model_dump()["bridge_measurements"] == snapshot
    assert "bridge_measurements" not in AssessmentStepResult.model_validate(result(step)).model_dump()
    report = build_assessment_report(patient, restored, None)
    group = next(section.groups[0] for section in report.sections if section.title == "Assessment results")
    readings = group.fields[-4:]
    assert [item.label for item in readings] == [
        "Trunk inclination", "Trunk–thigh alignment deviation", "Knee flexion", "Tibial inclination",
    ]
    details = "right side · Rolling median · Unvalidated 2D measurement"
    assert [item.value for item in readings] == [
        f"{value} · {details}" for value in ("-12.5°", "0.0°", "85.0°", "Not Recorded")
    ]
    pages = PdfReader(BytesIO(render_report_pdf(report))).pages
    content = " ".join(" ".join(page.extract_text() for page in pages).split())
    assert "Bridge Pose" in content and "Ankle" not in content
    assert content.count("right side · Rolling median · Unvalidated 2D measurement") == 4
    assert all(item.value in content for item in readings)


def test_bridge_snapshot_requires_completed_bridge_hold_and_four_finite_or_null_angles():
    step = dict(PLAN[0], assessment_id="bridge")
    medians = {"trunk": 30, "trunk_thigh": 5, "knee": 90, "shank": -10}
    snapshot = {"side": "left", "medians": medians}
    completed = result(step, status="completed", elapsed_seconds=12, detected_samples=8,
                       unavailable_reason="protocol-unapproved", bridge_measurements=snapshot)
    assert AssessmentStepResult.model_validate(completed).model_dump()["bridge_measurements"] == snapshot
    for invalid in (
        result(step, bridge_measurements=snapshot),
        dict(completed, assessment_id="cobra"),
        dict(completed, detected_samples=0),
        dict(completed, bridge_measurements=dict(snapshot, side="front")),
        dict(completed, bridge_measurements=dict(snapshot, medians={"trunk": 0})),
        *(dict(completed, bridge_measurements=dict(snapshot, medians={**medians, key: value}))
          for key, value in (("trunk", -91), ("trunk_thigh", -1), ("knee", 181), ("shank", float("nan")),
                             ("ankle", 90), ("score", 1))),
    ):
        with pytest.raises(ValidationError):
            AssessmentStepResult.model_validate(invalid)


def test_bridge_review_preserves_the_saved_camera_side_and_measurements():
    from fastapi import HTTPException

    step = dict(PLAN[0], assessment_id="bridge")
    snapshot = {"side": "left", "medians": {"trunk": 20, "trunk_thigh": 3, "knee": 92, "shank": -2}}
    completed = result(step, status="completed", elapsed_seconds=12, detected_samples=8,
                       unavailable_reason="protocol-unapproved", bridge_measurements=snapshot)
    record = SimpleNamespace(steps=[step], results=[result(step)], status="in_progress")
    update = AssessmentExecutionUpdate(revision=0, status="completed", results=[completed])
    check_results(record, update)
    record.results = update.model_dump()["results"]
    record.status = "completed"
    reviewed = dict(completed, observation="Observed during the hold.")
    check_results(record, AssessmentExecutionUpdate(revision=1, status="completed", results=[reviewed]))
    for changed in (dict(snapshot, side="right"), dict(snapshot, medians=dict(snapshot["medians"], knee=90))):
        with pytest.raises(HTTPException) as error:
            check_results(record, AssessmentExecutionUpdate(
                revision=1, status="completed", results=[dict(reviewed, bridge_measurements=changed)],
            ))
        assert error.value.status_code == 422


def test_cobra_snapshot_is_scoped_to_a_completed_hold_and_keeps_unavailable_channels():
    snapshot = {"side": "right", "medians": {
        "elbow": 0, "shoulder": 60, "hip": 140, "knee": 180, "ankle": None, "trunk": 30,
    }}
    completed = result(PLAN[0], status="completed", elapsed_seconds=12, detected_samples=8,
                       unavailable_reason="protocol-unapproved", cobra_measurements=snapshot)
    assert AssessmentStepResult.model_validate(completed).model_dump()["cobra_measurements"] == snapshot
    assert "cobra_measurements" not in AssessmentStepResult.model_validate(result(PLAN[0])).model_dump()
    for invalid in (
        result(PLAN[0], cobra_measurements=snapshot),
        dict(completed, assessment_id="bridge"),
        dict(completed, detected_samples=0),
        dict(completed, cobra_measurements=dict(snapshot, medians=dict(snapshot["medians"], knee=181))),
        dict(completed, cobra_measurements=dict(snapshot, medians={"elbow": 0})),
    ):
        with pytest.raises(ValidationError):
            AssessmentStepResult.model_validate(invalid)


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


CERVICAL = [
    "sitting-cervical-" + suffix for suffix in (
        "flexion", "extension", "rotation-right", "rotation-left", "lateral-flexion-right", "lateral-flexion-left",
    )
]


def test_sitting_catalog_and_unsupported_angles():
    groups = CATALOG["groups"]
    ids = [item["id"] for group in groups for item in group["assessments"]]
    assert len(ids) == len(set(ids))
    sitting, = [group for group in groups if group["name"] == "Sitting Posture"]
    assert [item["id"] for item in sitting["assessments"]] == CERVICAL
    for key in CERVICAL:
        completed = result(dict(PLAN[0], assessment_id=key), status="completed", elapsed_seconds=12,
                           detected_samples=1, unavailable_reason="protocol-unapproved")
        AssessmentStepResult.model_validate(completed)
        for angle in ("shoulder", "hip", "trunk"):
            with pytest.raises(ValidationError, match="supported geometry"):
                AssessmentStepResult.model_validate(dict(completed, preview_angles={angle: 1}))


def test_sitting_execution_history_and_report(execution_client):
    client, _, patient_id, capture_id = execution_client
    patient = f"/api/clinician/patients/{patient_id}"
    config = patient + "/self-assessment/static-posture"
    steps = PLAN + [dict(PLAN[0], assessment_id=key, sequence=i, duration_seconds=i,
                         flexibility_type="cervical-flexibility") for i, key in enumerate(CERVICAL, 3)]
    saved = client.put(config, json={"revision": 3, "steps": steps})
    assert saved.status_code == 200, saved.text
    assert client.get(config).json()["steps"] == steps
    execution_id = str(uuid4())
    started = client.post(ROOT, json={"execution_id": execution_id, "patient_id": str(patient_id),
                                     "capture_id": str(capture_id)})
    assert started.status_code == 201, started.text
    assert started.json()["steps"] == steps
    results = [result(step, status="completed", elapsed_seconds=step["duration_seconds"], detected_samples=2,
                      landmark_count=33, unavailable_reason="protocol-unapproved") for step in steps]
    results[1]["preview_angles"] = {"trunk": 8.25}
    final = client.put(f"{ROOT}/{execution_id}", json={
        "revision": 0, "status": "completed", "results": results, "finalized": True,
    })
    assert final.status_code == 200, final.text
    assert client.get(f"{ROOT}/{execution_id}").json()["results"] == results
    history = client.get(patient, params={"include_assessments": True}).json()["assessments"]
    assert history[0]["id"] == execution_id
    path = f"/api/clinician/assessment-reports/{execution_id}"
    sections = client.get(path, params={"kind": "full"}).json()["sections"]
    groups = next(section["groups"] for section in sections if section["title"] == "Assessment results")
    assert len(groups) == len(steps)
    for group in groups[2:]:
        assert "Cervical" in group["title"]
        fields = {field["label"]: field["value"] for field in group["fields"]}
        assert fields["Cervical ROM"].startswith("Unavailable")
        assert not any("image-plane" in label for label in fields)
    pdf = client.get(path + "/pdf", params={"kind": "full", "revision": final.json()["revision"]})
    assert pdf.status_code == 200
    content = " ".join(page.extract_text() for page in PdfReader(BytesIO(pdf.content)).pages)
    assert content.count("Cervical ROM") >= 6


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

    cobra = {"side": "left", "medians": {
        "elbow": 0, "shoulder": 46.5, "hip": 143.2, "knee": 174.3, "ankle": 102.4, "trunk": 34.6,
    }}
    completed_first = result(PLAN[0], status="completed", elapsed_seconds=12, cobra_measurements=cobra,
                             detected_samples=8, landmark_count=33, unavailable_reason="protocol-unapproved")
    partial = client.put(f"{ROOT}/{execution_id}", json={
        "revision": 0,
        "status": "in_progress",
        "results": [completed_first, result(PLAN[1])],
    })
    assert partial.status_code == 200, partial.text
    assert partial.json()["revision"] == 1
    assert partial.json()["results"][0]["cobra_measurements"] == cobra
    with Session(postgres) as database:
        assert database.get(AssessmentExecution, execution_id).results[0]["cobra_measurements"] == cobra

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
    cobra_fields = sections["Assessment results"]["groups"][0]["fields"]
    readings = {item["label"]: item["value"] for item in cobra_fields if item["label"].endswith(("angle", "inclination"))}
    assert readings == {"Elbow angle": "0.0°", "Shoulder angle": "46.5°", "Hip angle": "143.2°",
                        "Knee angle": "174.3°", "Ankle angle": "102.4°", "Trunk inclination": "34.6°"}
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
    assert all(value in content for value in readings.values())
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
    report_path = f"/api/clinician/assessment-reports/{execution_id}"
    pending_report = client.get(report_path, params={"kind": "full"})
    assert pending_report.status_code == 200, pending_report.text
    review = next(section for section in pending_report.json()["sections"] if section["title"] == "Clinical review")
    assert {"label": "Final approval by", "value": "Not recorded"} in review["fields"]
    pending_pdf = client.get(report_path + "/pdf", params={"kind": "full", "revision": ended.json()["revision"]})
    assert pending_pdf.status_code == 200
    assert pending_pdf.content.startswith(b"%PDF-")
    assert client.delete(f"/api/clinician/standing/captures/{capture_id}").status_code == 204
    assert client.get(f"/api/clinician/standing/captures/{capture_id}").status_code == 404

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


def test_pending_review_can_be_reopened_in_new_application(execution_client, postgres):
    client, _, patient_id, capture_id = execution_client
    execution_id = str(uuid4())
    path = f"{ROOT}/{execution_id}"
    started = client.post(ROOT, json={"execution_id": execution_id, "patient_id": str(patient_id),
                                     "capture_id": str(capture_id)})
    outcomes = started.json()["results"]
    outcomes[0]["observation"] = "Draft observation"
    stopped = client.put(path, json={"revision": 0, "status": "stopped", "results": outcomes})
    assert stopped.status_code == 200, stopped.text
    assert client.delete(f"/api/clinician/standing/captures/{capture_id}").status_code == 204

    postgres.dispose()
    application = create_app(engine=postgres)
    application.dependency_overrides[current_clinician] = client.app.dependency_overrides[current_clinician]
    with TestClient(application) as reopened:
        record = reopened.get(path).json()
        assert record == stopped.json()
        record["results"][0]["observation"] = "Reopened observation"
        finalized = reopened.put(path, json={
            "revision": record["revision"], "status": "stopped", "results": record["results"], "finalized": True,
        })
        assert finalized.status_code == 200, finalized.text
        assert reopened.get(path).json() == finalized.json()
        assert finalized.json()["results"][0]["observation"] == "Reopened observation"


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


def test_standing_synthetic_workflow(execution_client, postgres, monkeypatch):
    from sqlalchemy import text
    from app.models.clinical import AssessmentExecution
    from test_standing_measurements import snapshot

    client, _, patient, capture = execution_client
    execution = uuid4()
    path = f"{ROOT}/{execution}"
    views = ["anterior", "posterior", "left-lateral", "right-lateral", "anterior"]
    steps = [dict(PLAN[1], sequence=i, assessment_id="posture-" + view.split("-")[0])
             for i, view in enumerate(views, 1)]
    with Session(postgres) as database, database.begin():
        assert database.scalar(text("select current_schema()")).startswith("standing_test_")
        database.get(PatientSelfAssessment, (patient, "static-posture")).steps = steps
    started = client.post(ROOT, json=dict(patient_id=str(patient), capture_id=str(capture), execution_id=str(execution)))
    assert started.status_code == 201
    rows = started.json()["results"]
    for step, view, row in zip(steps, views, rows, strict=True):
        saved = snapshot(view, execution, step["sequence"])
        measured = saved["measurements"][0]
        measured.update(value=-3.25)
        measured["quality"].update(minimum=-4.123456789, maximum=-2, median_absolute_deviation=.25)
        lost = saved["measurements"][-1]
        lost.update(availability="unavailable", value=None, unavailable_reason="insufficient-valid-samples")
        lost["quality"].update(valid_samples=3, minimum=None, maximum=None, median_absolute_deviation=None)
        row.update(status="completed", elapsed_seconds=8, detected_samples=6, landmark_count=33,
                   preview_angles={"trunk": 8.25}, unavailable_reason="protocol-unapproved", standing_measurements=saved)
    payload = dict(revision=0, status="completed", results=rows)
    assert client.put(path, json=payload).status_code == 403
    gate = "PHYSIO_STANDING_SYNTHETIC_PATIENT_ID"
    monkeypatch.setenv(gate, str(patient))
    bad = deepcopy(payload)
    bad["results"][0]["standing_measurements"]["execution_id"] = str(uuid4())
    assert client.put(path, json=bad).status_code == 409
    bad = deepcopy(payload)
    bad["results"][0]["standing_measurements"] = rows[-1]["standing_measurements"]
    assert client.put(path, json=bad).status_code == 422
    response = client.put(path, json=payload)
    assert response.status_code == 200, response.text
    assert client.put(path, json=payload).json() == response.json()
    assert client.get(path).json()["results"] == rows
    with Session(postgres) as database:
        assert database.get(AssessmentExecution, execution).results == rows
        size = database.scalar(text("select octet_length(results::text) from assessment_executions"))
        assert size < 5 * 8192
    monkeypatch.delenv(gate)
    payload["revision"] = 1
    stripped = deepcopy(payload)
    stripped["results"][0].pop("standing_measurements")
    assert client.put(path, json=stripped).status_code == 409
    replaced = deepcopy(payload)
    replaced["results"][0]["standing_measurements"]["measurements"][0]["value"] = -3
    assert client.put(path, json=replaced).status_code == 409
    rows[0]["observation"] = "Révision — café " * 90
    payload["finalized"] = True
    review = client.put(path, json=payload)
    assert review.status_code == 200, review.text
    assert review.json()["results"] == rows
    params = dict(patient_id=str(patient), assessment_id="posture-anterior", category="static-posture")
    assert client.get(ROOT + "/previous", params=params).json()["result"] == rows[-1]
    report = f"/api/clinician/assessment-reports/{execution}"
    preview = client.get(report, params={"kind": "full"}).json()
    section = next(section for section in preview["sections"] if section["title"] == "Assessment results")
    assert "Synthetic research use only" in section["message"]
    groups = section["groups"]
    assert len(groups) == 5
    assert "Shoulder-line inclination (bilateral) · A05" in {item["label"] for item in groups[0]["fields"]}
    assert "Knee deviation (left) · L10/L11" in {item["label"] for item in groups[2]["fields"]}
    for group in groups:
        values = " ".join(item["value"] for item in group["fields"])
        assert all(term in values for term in ("-3.3°", "0.0°", "8.25°", "insufficient valid samples", "5/6 valid"))
    pdf = client.get(report + "/pdf", params=dict(kind="full", revision=2))
    assert pdf.status_code == 200
    pages = PdfReader(BytesIO(pdf.content)).pages
    content = " ".join(" ".join(page.extract_text() for page in pages).split())
    print("Synthetic JSONB bytes", size, "PDF pages", len(pages), "extracted characters", len(content))
    assert len(pages) > 1 and content.count("-3.3°") == 5
    assert "Experimental Standing results" in pages[0].extract_text()
    assert "Knee deviation (left) · L10/L11" in content
    for term in ("Révision", "café", "insufficient valid samples", "unvalidated", "5/6 valid", "0.0°"):
        assert term in content
    assert client.put(path, json=dict(payload, revision=2, finalized=False)).status_code == 409


def test_standing_retake_and_historical_guard(execution_client, monkeypatch):
    from test_standing_measurements import snapshot

    client, _, patient, capture = execution_client
    monkeypatch.setenv("PHYSIO_STANDING_SYNTHETIC_PATIENT_ID", str(patient))
    execution = uuid4()
    path = f"{ROOT}/{execution}"
    assert client.post(ROOT, json=dict(patient_id=str(patient), capture_id=str(capture),
                                       execution_id=str(execution))).status_code == 201
    rows = [result(PLAN[0]), result(PLAN[1], status="completed", elapsed_seconds=8, detected_samples=6,
                                    unavailable_reason="protocol-unapproved")]
    def save(revision):
        return client.put(path, json=dict(revision=revision, results=rows, status="in_progress")).status_code

    assert save(0) == 200
    rows[1]["standing_measurements"] = snapshot("left-lateral", execution, 2)
    assert save(1) == 409
    rows[1] = result(PLAN[1], attempts=1)
    assert save(1) == 200
    rows[1].update(status="completed", elapsed_seconds=8, detected_samples=6, unavailable_reason="protocol-unapproved",
                   standing_measurements=dict(snapshot("left-lateral", execution, 2), attempt=1))
    assert save(2) == 200
    rows[0].update(status="skipped", unavailable_reason="skipped")
    assert save(3) == 200
    rows[1] = result(PLAN[1], attempts=3)
    assert save(4) == 409
    rows[1]["attempts"] = 2
    assert save(4) == 409  # Legacy client, even with the allowlist enabled.
    rows[1]["retake_standing_schema_version"] = 1
    monkeypatch.delenv("PHYSIO_STANDING_SYNTHETIC_PATIENT_ID")
    assert save(4) == 403
    assert client.get(path).json()["results"][1]["standing_measurements"]["attempt"] == 1
    monkeypatch.setenv("PHYSIO_STANDING_SYNTHETIC_PATIENT_ID", str(patient))
    assert save(4) == 200
    assert save(4) == 200  # Identical retry after a lost response.
    assert client.get(path).json()["results"][1] == result(PLAN[1], attempts=2)
    rows[1] = result(PLAN[1], attempts=2, status="completed", elapsed_seconds=8, detected_samples=6,
                     unavailable_reason="protocol-unapproved",
                     standing_measurements=dict(snapshot("left-lateral", execution, 2), attempt=2))
    assert save(5) == 200
    assert client.get(path).json()["results"][1] == rows[1]


def test_browser_standing_replay(execution_client, postgres, monkeypatch):
    """Replay the browser's PUT bodies in memory when invoked by the Chromium test."""
    import json
    import os
    import sys
    from uuid import UUID
    from app.models.clinical import AssessmentExecution
    from app.assessment_reports import decimal
    from test_standing_measurements import snapshot

    client, _, patient, capture = execution_client
    monkeypatch.setenv("PHYSIO_STANDING_SYNTHETIC_PATIENT_ID", str(patient))
    if os.getenv("PHYSIO_REPLAY_STDIN") == "1":
        data = json.load(sys.stdin)
        steps, requests, execution = data["steps"], data["requests"], data["id"]
    else:
        execution = str(uuid4())
        steps = [PLAN[1] | dict(sequence=1)]
        rows = [result(steps[0], status="completed", elapsed_seconds=8, detected_samples=6,
                       unavailable_reason="protocol-unapproved", standing_measurements=snapshot("left-lateral", execution))]
        requests = [dict(revision=0, status="completed", results=rows, finalized=True)]
    with Session(postgres) as database, database.begin():
        database.get(PatientSelfAssessment, (patient, "static-posture")).steps = steps
    records = []
    for session in range(2):
        identifier = str(uuid4()) if session == 0 else execution
        path = f"{ROOT}/{identifier}"
        start = client.post(ROOT, json=dict(patient_id=str(patient), capture_id=str(capture), execution_id=identifier))
        assert start.status_code == 201, start.text
        for payload in deepcopy(requests):
            if not session:
                for row in payload["results"]:
                    if "standing_measurements" in row:
                        row["standing_measurements"]["execution_id"] = identifier
            response = client.put(path, json=payload)
            assert response.status_code == 200, response.text
        saved = client.get(path).json()
        assert saved["finalized"] and saved["results"] == payload["results"]
        with Session(postgres) as database:
            assert database.get(AssessmentExecution, UUID(identifier)).results == payload["results"]
        records.append(saved)
    profile = client.get(f"/api/clinician/patients/{patient}", params=dict(include_assessments=True)).json()
    assert {item["id"] for item in profile["assessments"]} == {record["id"] for record in records}
    path = f"/api/clinician/assessment-reports/{execution}"
    preview = client.get(path, params=dict(kind="full")).json()
    pdf = client.get(path + "/pdf", params=dict(kind="full", revision=saved["revision"]))
    pages = PdfReader(BytesIO(pdf.content)).pages
    content = " ".join(" ".join(page.extract_text() for page in pages).split())
    for step in saved["results"]:
        for row in step["standing_measurements"]["measurements"]:
            term = decimal(row["value"]) + "°" if row["value"] is not None else row["unavailable_reason"].replace("-", " ")
            assert term in content and term in str(preview)
    if os.getenv("PHYSIO_REPLAY_STDIN") == "1":
        print("REPLAY=" + json.dumps(dict(records=records, preview=preview, pages=len(pages))))


@pytest.mark.parametrize("other_status", ["completed", "skipped"])
def test_retake_only_resets_one_step(execution_client, monkeypatch, other_status):
    from test_standing_measurements import snapshot

    client, _, patient, capture = execution_client
    execution = str(uuid4())
    path = f"{ROOT}/{execution}"
    monkeypatch.setenv("PHYSIO_STANDING_SYNTHETIC_PATIENT_ID", str(patient))
    assert client.post(ROOT, json=dict(patient_id=str(patient), capture_id=str(capture),
                                       execution_id=execution)).status_code == 201
    yoga = result(PLAN[0], status=other_status, elapsed_seconds=12 if other_status == "completed" else 0,
                  unavailable_reason="protocol-unapproved" if other_status == "completed" else "skipped")
    standing = result(PLAN[1], status="completed", elapsed_seconds=8, detected_samples=6,
                      unavailable_reason="protocol-unapproved", preview_angles={"trunk": 8.25},
                      standing_measurements=snapshot("left-lateral", execution, 2))
    original = [yoga, standing]
    assert client.put(path, json=dict(revision=0, results=original, status="completed")).status_code == 200

    def retake(first, second):
        return client.put(path, json=dict(revision=1, results=[first, second], status="in_progress"))

    reset_yoga = result(PLAN[0], attempts=1)
    reset_standing = result(PLAN[1], attempts=1, retake_standing_schema_version=1)
    assert retake(reset_yoga, reset_standing).status_code == 409
    assert retake(reset_yoga | dict(detected_samples=1), standing).status_code == 409
    assert retake(reset_yoga, standing | dict(preview_angles={"trunk": 79}, detected_samples=9999)).status_code == 422
    assert retake(yoga | dict(detected_samples=9999), reset_standing).status_code == 422
    assert client.get(path).json()["results"] == original
    monkeypatch.delenv("PHYSIO_STANDING_SYNTHETIC_PATIENT_ID")
    edited = standing | dict(observation="Synthetic observation")
    assert retake(reset_yoga, edited).status_code == 200
    assert client.get(path).json()["results"] == [reset_yoga, edited]
    assert client.put(path, json=dict(revision=2, results=[reset_yoga, edited | dict(detected_samples=9999)],
                                      status="in_progress")).status_code == 422


def test_full_comparison_includes_saved_standing_medians_separately_from_previews():
    from app.assessment_comparisons import build_comparison
    from app.report_pdf import render_comparison_pdf
    from app.schemas.assessment_executions import AssessmentExecutionDetails
    from test_standing_measurements import snapshot

    patient = Patient(id=uuid4(), full_name="Synthetic Patient")

    def completed(day, preview, knee, trunk, *, ankle_unavailable=False):
        execution_id = uuid4()
        step = dict(PLAN[1], sequence=1)
        saved = snapshot("left-lateral", execution_id)
        for row, value in zip(saved["measurements"][:2], (knee, trunk), strict=True):
            row["value"] = value
            row["quality"].update(minimum=value, maximum=value)
        if ankle_unavailable:
            ankle = saved["measurements"][-1]
            ankle.update(availability="unavailable", value=None, unavailable_reason="insufficient-valid-samples")
            ankle["quality"].update(valid_samples=3, minimum=None, maximum=None, median_absolute_deviation=None)
        hold = result(step, status="completed", elapsed_seconds=8, detected_samples=6, landmark_count=33,
                      unavailable_reason="protocol-unapproved", preview_angles={"trunk": preview},
                      standing_measurements=saved)
        recorded = datetime(2026, 1, day, tzinfo=UTC)
        return AssessmentExecutionDetails(
            id=execution_id, patient_id=patient.id, category="static-posture", config_revision=1,
            steps=[step], results=[hold], status="completed", revision=1, created_at=recorded,
            updated_at=recorded, finalized=True, reviewed_by=uuid4(),
        )

    previous = completed(1, 8, 0, 179)
    current = completed(2, 9, -2.5, -179, ankle_unavailable=True)
    comparison = build_comparison(patient, current, previous)
    rows = comparison.rows
    assert len(rows) == 6
    preview, knee, trunk, *_, ankle = rows
    assert "preview" in preview.parameter and preview.difference == "+1°"
    assert "Knee deviation (left) · L10/L11" in knee.parameter
    assert "unvalidated" in knee.parameter
    assert (knee.previous, knee.current, knee.difference, knee.comparable) == ("0°", "-2.5°", "-2.5°", True)
    assert "Trunk inclination (left)" in trunk.parameter
    assert (trunk.previous, trunk.current) == ("179°", "-179°")
    assert not trunk.comparable and trunk.difference == "Ambiguous angular difference"
    assert not ankle.comparable and ankle.current == "Unavailable in current assessment"

    pdf = PdfReader(BytesIO(render_comparison_pdf(comparison)))
    content = " ".join(" ".join(page.extract_text().split()) for page in pdf.pages)
    assert "Knee deviation (left) · L10/L11" in content
    assert "+1°" in content and "-2.5°" in content

    previous.results[0].standing_measurements = None
    legacy_rows = build_comparison(patient, previous, current).rows
    assert legacy_rows[0] == preview
    assert legacy_rows[1].previous == "Not recorded in previous assessment"
    assert not legacy_rows[1].comparable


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
