from pathlib import Path

from starlette.datastructures import Headers
from starlette.exceptions import HTTPException
from starlette.staticfiles import StaticFiles
from starlette.types import Scope

from app.main import create_app

FRONTEND_BUILD = Path(__file__).resolve().parents[2] / "frontend" / "dist"


class ClinicFrontend(StaticFiles):
    async def get_response(self, path: str, scope: Scope):
        # Preserve the API boundary even for an unknown route requested by a browser.
        route = scope["path"].lstrip("/").split("/", 1)[0]
        if route == "api":
            raise HTTPException(status_code=404)
        try:
            response = await super().get_response(path, scope)
        except HTTPException as error:
            accepts_html = "text/html" in Headers(scope=scope).get("accept", "").lower()
            if error.status_code != 404 or not accepts_html or Path(path).suffix or route in (
                "assets", "mediapipe", "references",
            ):
                raise
            response = await super().get_response("index.html", scope)
        response.headers["Content-Security-Policy"] = "connect-src 'self'"
        return response


def create_clinic_app(*, frontend_dir: Path = FRONTEND_BUILD):
    if not (frontend_dir / "index.html").is_file():
        raise RuntimeError("Build the clinic frontend with npm.cmd run build before starting the HTTPS app.")
    application = create_app()
    application.mount("/", ClinicFrontend(directory=frontend_dir, html=True), name="clinic-frontend")
    return application
