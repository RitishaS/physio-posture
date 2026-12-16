from collections import OrderedDict
from dataclasses import dataclass
from datetime import UTC, datetime
from hashlib import sha256
from hmac import compare_digest
from re import fullmatch
from threading import Lock
from time import monotonic
from uuid import UUID

from argon2 import PasswordHasher
from fastapi import HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.clinical import Clinician, ClinicianSession

SESSION_COOKIE = "physio_session"
PASSWORD_HASHER = PasswordHasher()


class LoginThrottle:
    def __init__(self):
        self.attempts: OrderedDict[str, tuple[float, int]] = OrderedDict()
        self.lock = Lock()

    def check(self, key: str) -> None:
        with self.lock:
            now = monotonic()
            start, count = self.attempts.pop(key, (now, 0))
            if now - start >= 60:
                start, count = now, 0
            self.attempts[key] = (start, count + 1)
            if len(self.attempts) > 1024:
                self.attempts.popitem(last=False)
            if count >= 10:
                raise HTTPException(status_code=429, detail="Try signing in again shortly.")


@dataclass(frozen=True)
class ActiveClinician:
    id: UUID
    session_hash: str
    csrf_token: str
    expires_at: datetime


def session_hash(token: str | None) -> str | None:
    if token is not None and fullmatch(r"[A-Za-z0-9_-]{43}", token):
        return sha256(token.encode("ascii")).hexdigest()
    return None


def csrf_token(token: str) -> str:
    return sha256(("physio-csrf:" + token).encode("ascii")).hexdigest()


def secure_transport(request: Request) -> bool:
    if request.url.scheme == "https":
        return True
    if (
        request.app.state.allow_http_loopback and request.url.scheme == "http"
        and request.url.hostname in ("localhost", "127.0.0.1", "::1")
        and request.client and request.client.host in ("127.0.0.1", "::1")
    ):
        return False
    raise HTTPException(status_code=403, detail="Use HTTPS for clinician access.")


def require_origin(request: Request) -> None:
    secure_transport(request)
    if request.headers.get("origin") != f"{request.url.scheme}://{request.url.netloc}":
        raise HTTPException(status_code=403, detail="Same-origin request required.")


def current_clinician(request: Request) -> ActiveClinician:
    token = request.cookies.get(SESSION_COOKIE, "")
    digest = session_hash(token)
    if digest is None:
        raise HTTPException(status_code=401, detail="Clinician sign-in required.")
    secure_transport(request)
    engine = request.app.state.engine
    if engine is None:
        raise HTTPException(status_code=503, detail="Database unavailable.")
    with Session(engine) as database:
        stored = database.scalar(
            select(ClinicianSession).join(Clinician).where(
                ClinicianSession.token_hash == digest,
                ClinicianSession.revoked_at.is_(None),
                ClinicianSession.expires_at > datetime.now(UTC),
                Clinician.active.is_(True),
            )
        )
        if stored is None:
            raise HTTPException(status_code=401, detail="Clinician sign-in required.")
        active = ActiveClinician(stored.clinician_id, digest, csrf_token(token), stored.expires_at)

    if request.method not in ("GET", "HEAD", "OPTIONS"):
        require_origin(request)
        supplied = request.headers.get("x-csrf-token", "")
        if not supplied.isascii() or not compare_digest(supplied, active.csrf_token):
            raise HTTPException(status_code=403, detail="Invalid CSRF token.")
    return active
