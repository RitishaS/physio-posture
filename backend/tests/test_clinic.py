import pytest
from fastapi.testclient import TestClient

from app.clinic import create_clinic_app


@pytest.fixture
def clinic_client(tmp_path, monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("PHYSIO_ALLOW_HTTP_LOOPBACK", raising=False)
    (tmp_path / "index.html").write_text("<!doctype html><div id='root'></div>", encoding="utf-8")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "clinic.js").write_text("export {};", encoding="utf-8")
    with TestClient(create_clinic_app(frontend_dir=tmp_path), base_url="https://localhost") as client:
        yield client


def test_clinic_serves_the_build_and_supports_direct_browser_navigation(clinic_client):
    for path in ("/", "/login", "/patients", "/history", "/reports"):
        page = clinic_client.get(path, headers={"Accept": "text/html"})
        assert page.status_code == 200
        assert "<div id='root'></div>" in page.text
        assert page.headers["Content-Security-Policy"] == "connect-src 'self'"
        assert page.headers["Cache-Control"] == "no-store"
    script = clinic_client.get("/assets/clinic.js")
    assert script.status_code == 200
    assert script.text == "export {};"
    for path in ("/assets/missing.js", "/mediapipe/missing", "/references/missing"):
        assert clinic_client.get(path, headers={"Accept": "text/html"}).status_code == 404


def test_clinic_keeps_api_routing_and_https_requirement(clinic_client):
    assert clinic_client.get("/api/health").json() == {"status": "ok"}
    assert clinic_client.get("/api/ready").status_code == 503
    assert clinic_client.get("/api/unknown", headers={"Accept": "text/html"}).status_code == 404
    assert clinic_client.get("/api/clinician/session").status_code == 401
    assert clinic_client.post(
        "/api/clinician/login", json={}, headers={"Origin": "https://localhost"},
    ).status_code == 503
    assert clinic_client.post(
        "http://localhost/api/clinician/login", json={}, headers={"Origin": "http://localhost"},
    ).status_code == 403


def test_clinic_requires_a_frontend_build(tmp_path):
    with pytest.raises(RuntimeError, match="Build the clinic frontend"):
        create_clinic_app(frontend_dir=tmp_path)
