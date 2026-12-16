from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.clinical_auth import ActiveClinician
from app.models.clinical import ConsentEvent, Patient, StandingCapture
from app.schemas.clinical import ConsentScope, ConsentStatus


def owned_patient(database: Session, patient_id: UUID, clinician_id: UUID, *, lock: bool = False) -> Patient:
    query = select(Patient).where(Patient.id == patient_id, Patient.clinician_id == clinician_id)
    patient = database.scalar(query.with_for_update() if lock else query)
    if patient is None:
        raise HTTPException(status_code=404, detail="Patient not found.")
    return patient


def latest_consent(database: Session, patient_id: UUID, scope: ConsentScope) -> ConsentEvent | None:
    return database.scalar(select(ConsentEvent).where(ConsentEvent.patient_id == patient_id, ConsentEvent.scope == scope)
                           .order_by(ConsentEvent.id.desc()).limit(1))


def consent_status(event: ConsentEvent | None, version: str | None) -> ConsentStatus:
    if event is None:
        return ConsentStatus(state="not_recorded")
    state = "withdrawn"
    if event.granted:
        state = "granted" if event.policy_version == version else "renewal_required"
    return ConsentStatus(state=state, recorded_at=event.recorded_at, version=event.policy_version)


def require_camera_consent(database: Session, patient_id: UUID, version: str | None) -> ConsentEvent:
    camera = latest_consent(database, patient_id, "camera")
    if camera is None or consent_status(camera, version).state != "granted":
        raise HTTPException(status_code=403, detail="Current camera consent is required.")
    return camera


def authorized_capture(
    database: Session, capture_id: UUID, identity: ActiveClinician, version: str | None, *,
    lock: bool = False, allow_full_assessment: bool = False,
) -> StandingCapture:
    capture = database.get(StandingCapture, capture_id)
    if capture is None or capture.session_token_hash != identity.session_hash or capture.closed_at is not None:
        raise HTTPException(status_code=404, detail="Standing capture not found.")
    owned_patient(database, capture.patient_id, identity.id, lock=lock)
    if lock:
        database.refresh(capture)
        if capture.closed_at is not None:
            raise HTTPException(status_code=404, detail="Standing capture not found.")
    # Full Assessment captures have no consent event and cannot authorize Standing revisions.
    if capture.camera_consent_id is None:
        if not allow_full_assessment:
            raise HTTPException(status_code=404, detail="Standing capture not found.")
        return capture
    camera = require_camera_consent(database, capture.patient_id, version)
    if camera.id != capture.camera_consent_id:
        raise HTTPException(status_code=403, detail="Open a new capture for the current consent.")
    return capture
