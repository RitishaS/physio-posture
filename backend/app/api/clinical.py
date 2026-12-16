from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from typing import Annotated
from uuid import UUID

from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.api.assessments import to_result
from app.clinical_access import authorized_capture, consent_status, latest_consent, owned_patient, require_camera_consent
from app.clinical_auth import (
    PASSWORD_HASHER, SESSION_COOKIE, ActiveClinician, csrf_token, current_clinician, require_origin, secure_transport,
    session_hash,
)
from app.clinical_patients import patient_assessments, patient_directory
from app.db import database_session
from app.models.assessment import StandingAssessment, StandingRevisionRecord
from app.models.clinical import (
    ClinicalAudit, Clinician, ClinicianSession, ConsentEvent, Patient, PatientSelfAssessment, StandingCapture,
)
from app.schemas.clinical import (
    CaptureDetails, CaptureInput, ClinicianProfileInput, ConsentChange, ConsentScope, Credentials,
    PatientConsent, PatientDetails, PatientInput, PatientRecord, PatientSearch, PatientSummary, SessionDetails,
)
from app.schemas.assessments import StandingRevision
from app.schemas.self_assessments import Category, SelfAssessmentConfig

router = APIRouter(prefix="/api/clinician", tags=["Clinician"])
Database = Annotated[Session, Depends(database_session)]
Identity = Annotated[ActiveClinician, Depends(current_clinician)]
DUMMY_HASH = PASSWORD_HASHER.hash(token_urlsafe(32))
SESSION_DURATION = timedelta(hours=8)


@router.post("/login", dependencies=[Depends(require_origin)])
def login(body: Credentials, request: Request, response: Response, database: Database) -> SessionDetails:
    request.app.state.login_throttle.check(request.client.host if request.client else "unknown")
    with database.begin():
        clinician = database.scalar(select(Clinician).where(Clinician.email == body.email))
        try:
            verified = PASSWORD_HASHER.verify(clinician.password_hash if clinician else DUMMY_HASH, body.password)
        except (VerifyMismatchError, InvalidHashError):
            verified = False
        if not verified or clinician is None or not clinician.active:
            database.add(ClinicalAudit(action="login_failed", clinician_id=clinician.id if clinician else None))
            token = None
        else:
            now = datetime.now(UTC)
            previous = session_hash(request.cookies.get(SESSION_COOKIE))
            if previous:
                database.execute(update(ClinicianSession).where(ClinicianSession.token_hash == previous)
                                 .values(revoked_at=now))
            token = token_urlsafe(32)
            expires = now + SESSION_DURATION
            database.add(ClinicianSession(token_hash=session_hash(token), clinician_id=clinician.id, expires_at=expires))
            database.add(ClinicalAudit(action="login", clinician_id=clinician.id))
    if token is None:
        raise HTTPException(status_code=401, detail="Email or password is incorrect.")
    response.set_cookie(
        SESSION_COOKIE, token, httponly=True, secure=secure_transport(request), samesite="strict",
        max_age=int(SESSION_DURATION.total_seconds()),
    )
    return SessionDetails(
        csrf_token=csrf_token(token), expires_at=expires, email=clinician.email,
        display_name=clinician.display_name,
    )


@router.get("/session")
def get_session(identity: Identity, database: Database) -> SessionDetails:
    clinician = database.get(Clinician, identity.id)
    if clinician is None:
        raise HTTPException(status_code=401, detail="Clinician sign-in required.")
    return SessionDetails(
        csrf_token=identity.csrf_token, expires_at=identity.expires_at, email=clinician.email,
        display_name=clinician.display_name,
    )


@router.put("/profile")
def update_clinician_profile(
    body: ClinicianProfileInput, identity: Identity, database: Database,
) -> SessionDetails:
    with database.begin():
        clinician = database.scalar(select(Clinician).where(Clinician.id == identity.id).with_for_update())
        if clinician is None:
            raise HTTPException(status_code=401, detail="Clinician sign-in required.")
        if clinician.display_name != body.display_name:
            clinician.display_name = body.display_name
            database.add(ClinicalAudit(action="clinician_profile_updated", clinician_id=identity.id))
    return SessionDetails(
        csrf_token=identity.csrf_token, expires_at=identity.expires_at, email=clinician.email,
        display_name=clinician.display_name,
    )


@router.post("/logout", status_code=204)
def logout(identity: Identity, request: Request, database: Database) -> Response:
    with database.begin():
        database.execute(update(ClinicianSession).where(ClinicianSession.token_hash == identity.session_hash)
                         .values(revoked_at=datetime.now(UTC)))
        database.add(ClinicalAudit(action="logout", clinician_id=identity.id))
    response = Response(status_code=204)
    response.delete_cookie(SESSION_COOKIE, secure=secure_transport(request), httponly=True, samesite="strict")
    return response


@router.get("/patients")
def list_patients(identity: Identity, database: Database) -> list[PatientSummary]:
    return find_patients(identity, database, PatientSearch())


@router.post("/patients/search")
def search_patients(body: PatientSearch, identity: Identity, database: Database) -> list[PatientSummary]:
    return find_patients(identity, database, body)


def find_patients(identity: ActiveClinician, database: Session, search: PatientSearch) -> list[PatientSummary]:
    with database.begin():
        patients = patient_directory(database, identity.id, search)
        database.add(ClinicalAudit(action="patient_directory_read", clinician_id=identity.id))
        return [PatientSummary.model_validate(patient, from_attributes=True) for patient in patients]


@router.post("/patients", status_code=201)
def add_patient(body: PatientInput, identity: Identity, database: Database) -> PatientRecord:
    with database.begin():
        patient = Patient(clinician_id=identity.id, **body.model_dump())
        database.add(patient)
        database.flush()
        database.add(ClinicalAudit(action="patient_created", clinician_id=identity.id, patient_id=patient.id))
        return PatientRecord.model_validate(patient, from_attributes=True)


@router.put("/patients/{patient_id}")
def edit_patient(patient_id: UUID, body: PatientInput, identity: Identity, database: Database) -> PatientRecord:
    with database.begin():
        patient = owned_patient(database, patient_id, identity.id, lock=True)
        for field, value in body.model_dump(exclude_unset=True).items():
            setattr(patient, field, value)
        database.add(ClinicalAudit(action="patient_updated", clinician_id=identity.id, patient_id=patient.id))
        return PatientRecord.model_validate(patient, from_attributes=True)


@router.get("/patients/{patient_id}")
def get_patient(
    patient_id: UUID, identity: Identity, database: Database, include_assessments: bool = False,
    include_incomplete: bool = False,
) -> PatientDetails:
    patient = owned_patient(database, patient_id, identity.id)
    record = PatientRecord.model_validate(patient, from_attributes=True)
    history = patient_assessments(database, identity.id, patient.id, include_incomplete=include_incomplete) if include_assessments else []
    return PatientDetails(**record.model_dump(), assessments=history)


@router.get("/patients/{patient_id}/standing-assessments/{assessment_id}")
def get_saved_standing_assessment(
    patient_id: UUID, assessment_id: UUID, identity: Identity, database: Database,
) -> StandingRevision:
    owned_patient(database, patient_id, identity.id)
    assessment = database.scalar(select(StandingAssessment).where(
        StandingAssessment.id == assessment_id,
        StandingAssessment.patient_id == patient_id,
        StandingAssessment.clinician_id == identity.id,
    ))
    if assessment is None:
        raise HTTPException(status_code=404, detail="Standing assessment not found.")
    revision = database.scalar(select(StandingRevisionRecord).where(
        StandingRevisionRecord.assessment_id == assessment_id,
    ).order_by(StandingRevisionRecord.number.desc()).limit(1))
    if revision is None:
        raise HTTPException(status_code=404, detail="Standing assessment not found.")
    return to_result(assessment, revision)


@router.get("/patients/{patient_id}/self-assessment/{category}")
def get_self_assessment(
    patient_id: UUID, category: Category, identity: Identity, database: Database,
) -> SelfAssessmentConfig:
    owned_patient(database, patient_id, identity.id)
    record = database.get(PatientSelfAssessment, (patient_id, category))
    return SelfAssessmentConfig(revision=record.revision, steps=record.steps) if record else SelfAssessmentConfig(
        revision=0, steps=[],
    )


@router.put("/patients/{patient_id}/self-assessment/{category}")
def save_self_assessment(
    patient_id: UUID, category: Category, body: SelfAssessmentConfig, identity: Identity, database: Database,
) -> SelfAssessmentConfig:
    with database.begin():
        # Lock the patient so first-time writes serialize even before a configuration exists.
        owned_patient(database, patient_id, identity.id, lock=True)
        record = database.get(PatientSelfAssessment, (patient_id, category))
        revision = record.revision if record else 0
        steps = body.model_dump()["steps"]
        if steps == (record.steps if record else []):
            return SelfAssessmentConfig(revision=revision, steps=body.steps)
        if body.revision != revision:
            raise HTTPException(status_code=409, detail="The self-assessment configuration has changed.")
        if record:
            record.revision, record.steps = revision + 1, steps
        else:
            database.add(PatientSelfAssessment(patient_id=patient_id, category=category, revision=1, steps=steps))
        database.add(ClinicalAudit(action="self_assessment_saved", clinician_id=identity.id, patient_id=patient_id))
        return SelfAssessmentConfig(revision=revision + 1, steps=body.steps)


def patient_consent(database: Session, patient_id: UUID, version: str | None) -> PatientConsent:
    return PatientConsent(
        camera=consent_status(latest_consent(database, patient_id, "camera"), version),
        image=consent_status(latest_consent(database, patient_id, "image"), version),
        policy_version=version,
    )


@router.get("/patients/{patient_id}/consent")
def get_consent(patient_id: UUID, request: Request, identity: Identity, database: Database) -> PatientConsent:
    with database.begin():
        owned_patient(database, patient_id, identity.id)
        database.add(ClinicalAudit(action="consent_read", clinician_id=identity.id, patient_id=patient_id))
        return patient_consent(database, patient_id, request.app.state.consent_version)


@router.put("/patients/{patient_id}/consent/{scope}")
def set_consent(
    patient_id: UUID, scope: ConsentScope, body: ConsentChange, request: Request, identity: Identity, database: Database,
) -> PatientConsent:
    with database.begin():
        owned_patient(database, patient_id, identity.id, lock=True)
        version = request.app.state.consent_version
        previous = latest_consent(database, patient_id, scope)
        if body.granted:
            if version is None or body.policy_version != version:
                raise HTTPException(status_code=409, detail="Current consent policy version is required.")
            event_version = version
        else:
            if previous is None or not previous.granted:
                return patient_consent(database, patient_id, version)
            event_version = previous.policy_version
        if previous is None or previous.granted != body.granted or previous.policy_version != event_version:
            database.add(ConsentEvent(patient_id=patient_id, clinician_id=identity.id, scope=scope,
                                      granted=body.granted, policy_version=event_version))
            database.flush()
        return patient_consent(database, patient_id, version)


def capture_details(database: Session, capture: StandingCapture, version: str | None) -> CaptureDetails:
    image_permitted = capture.camera_consent_id is not None and (
        consent_status(latest_consent(database, capture.patient_id, "image"), version).state == "granted"
    )
    return CaptureDetails(id=capture.id, patient_id=capture.patient_id, image_permitted=image_permitted)


@router.put("/standing/captures/{capture_id}")
def open_capture(
    capture_id: UUID, body: CaptureInput, request: Request, identity: Identity, database: Database,
) -> CaptureDetails:
    version = request.app.state.consent_version
    full_assessment = body.purpose == "full-assessment"
    with database.begin():
        owned_patient(database, body.patient_id, identity.id, lock=True)
        camera = None if full_assessment else require_camera_consent(database, body.patient_id, version)
        created = database.scalar(insert(StandingCapture).values(
            id=capture_id, session_token_hash=identity.session_hash, patient_id=body.patient_id,
            camera_consent_id=camera.id if camera else None,
        ).on_conflict_do_nothing(index_elements=[StandingCapture.id]).returning(StandingCapture.id))
        capture = authorized_capture(database, capture_id, identity, version, allow_full_assessment=full_assessment)
        if capture.patient_id != body.patient_id:
            raise HTTPException(status_code=409, detail="Capture belongs to a different patient.")
        if full_assessment and capture.camera_consent_id is not None:
            raise HTTPException(status_code=409, detail="Capture was opened for Standing revisions.")
        if created:
            database.add(ClinicalAudit(action="standing_capture_opened", clinician_id=identity.id,
                                       patient_id=body.patient_id))
        return capture_details(database, capture, version)


@router.get("/standing/captures/{capture_id}")
def get_capture(
    capture_id: UUID, request: Request, identity: Identity, database: Database,
) -> CaptureDetails:
    version = request.app.state.consent_version
    capture = authorized_capture(database, capture_id, identity, version, allow_full_assessment=True)
    return capture_details(database, capture, version)


@router.delete("/standing/captures/{capture_id}", status_code=204)
def close_capture(capture_id: UUID, identity: Identity, database: Database) -> Response:
    with database.begin():
        capture = database.get(StandingCapture, capture_id)
        if capture is None or capture.session_token_hash != identity.session_hash:
            raise HTTPException(status_code=404, detail="Standing capture not found.")
        owned_patient(database, capture.patient_id, identity.id, lock=True)
        database.refresh(capture)
        if capture.closed_at is None:
            capture.closed_at = datetime.now(UTC)
            database.add(ClinicalAudit(action="standing_capture_closed", clinician_id=identity.id,
                                       patient_id=capture.patient_id))
    return Response(status_code=204)
