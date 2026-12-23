from contextlib import asynccontextmanager
from os import environ

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import TypeAdapter
from sqlalchemy import text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import SQLAlchemyError

from app.api.assessments import router
from app.api.assessment_comparisons import router as assessment_comparisons_router
from app.api.assessment_executions import router as assessment_executions_router
from app.api.assessment_reports import router as assessment_reports_router
from app.api.clinical import router as clinical_router
from app.clinical_auth import LoginThrottle
from app.db import make_engine
from app.schemas.assessments import Token


def create_app(*, engine: Engine | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(application: FastAPI):
        database = engine
        if database is None and environ.get("DATABASE_URL"):
            database = make_engine()
        application.state.engine = database
        version = environ.get("PHYSIO_CONSENT_POLICY_VERSION")
        application.state.consent_version = TypeAdapter(Token).validate_python(version) if version else None
        application.state.allow_http_loopback = environ.get("PHYSIO_ALLOW_HTTP_LOOPBACK") == "1"
        application.state.login_throttle = LoginThrottle()
        try:
            yield
        finally:
            if database is not None and engine is None:
                database.dispose()

    application = FastAPI(title="Physio AI API", version="0.1.0", lifespan=lifespan)

    @application.middleware("http")
    async def disable_response_caching(request: Request, call_next):
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    @application.exception_handler(RequestValidationError)
    async def invalid_payload(_request: Request, _error: RequestValidationError):
        return JSONResponse(status_code=422, content={"detail": "Invalid request."})

    @application.exception_handler(SQLAlchemyError)
    async def database_unavailable(_request: Request, _error: SQLAlchemyError):
        return JSONResponse(status_code=503, content={"detail": "Database unavailable."})

    @application.get("/api/health")
    def health():
        return {"status": "ok"}

    @application.get("/api/ready")
    def ready(request: Request):
        if request.app.state.engine is None:
            raise HTTPException(status_code=503, detail="Database unavailable.")
        with request.app.state.engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return {"status": "ready"}

    application.include_router(router)
    application.include_router(assessment_executions_router)
    application.include_router(assessment_reports_router)
    application.include_router(assessment_comparisons_router)
    application.include_router(clinical_router)
    return application


app = create_app()
