from datetime import date, datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, DateTime, Double, ForeignKey, Index, Integer, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class Clinician(Base):
    __tablename__ = "clinicians"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    display_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    active: Mapped[bool] = mapped_column(default=True)


class ClinicianSession(Base):
    __tablename__ = "clinician_sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    clinician_id: Mapped[UUID] = mapped_column(ForeignKey("clinicians.id"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Patient(Base):
    __tablename__ = "clinical_patients"
    __table_args__ = (Index("clinical_patients_directory", "clinician_id", "full_name", "id"),)

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    clinician_id: Mapped[UUID] = mapped_column(ForeignKey("clinicians.id"))
    full_name: Mapped[str] = mapped_column(String(120))
    date_of_birth: Mapped[date]
    gender: Mapped[str | None] = mapped_column(String(20))
    contact_number: Mapped[str | None] = mapped_column(String(40))
    height_cm: Mapped[float | None] = mapped_column(Double)
    weight_kg: Mapped[float | None] = mapped_column(Double)
    medical_history: Mapped[str | None] = mapped_column(String(2000))
    health_issues: Mapped[str | None] = mapped_column(String(2000))
    pain_level: Mapped[str | None] = mapped_column(String(200))


class PatientSelfAssessment(Base):
    __tablename__ = "patient_self_assessments"
    __table_args__ = (CheckConstraint("revision > 0", name="patient_self_assessment_revision"),)

    patient_id: Mapped[UUID] = mapped_column(ForeignKey("clinical_patients.id", ondelete="CASCADE"), primary_key=True)
    category: Mapped[str] = mapped_column(String(40), primary_key=True)
    revision: Mapped[int]
    steps: Mapped[list[dict]] = mapped_column(JSONB)


class AssessmentExecution(Base):
    __tablename__ = "assessment_executions"
    __table_args__ = (
        CheckConstraint("config_revision >= 0", name="assessment_execution_config_revision"),
        CheckConstraint("revision >= 0", name="assessment_execution_revision"),
        CheckConstraint("status IN ('in_progress', 'completed', 'stopped')", name="assessment_execution_status"),
        Index("assessment_executions_patient_history", "clinician_id", "patient_id"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    clinician_id: Mapped[UUID] = mapped_column(ForeignKey("clinicians.id"))
    patient_id: Mapped[UUID] = mapped_column(ForeignKey("clinical_patients.id"))
    capture_id: Mapped[UUID] = mapped_column(ForeignKey("standing_captures.id"))
    category: Mapped[str] = mapped_column(String(40))
    config_revision: Mapped[int] = mapped_column(Integer)
    steps: Mapped[list[dict]] = mapped_column(JSONB)
    results: Mapped[list[dict]] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(String(11))
    revision: Mapped[int] = mapped_column(Integer, default=0)
    reviewed_by: Mapped[UUID | None] = mapped_column(ForeignKey("clinicians.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class ConsentEvent(Base):
    __tablename__ = "consent_events"
    __table_args__ = (
        CheckConstraint("scope IN ('camera', 'image')", name="consent_event_scope"),
        Index("consent_events_patient_scope", "patient_id", "scope", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    patient_id: Mapped[UUID] = mapped_column(ForeignKey("clinical_patients.id"))
    clinician_id: Mapped[UUID] = mapped_column(ForeignKey("clinicians.id"))
    scope: Mapped[str] = mapped_column(String(6))
    granted: Mapped[bool]
    policy_version: Mapped[str] = mapped_column(String(64))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class StandingCapture(Base):
    __tablename__ = "standing_captures"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    session_token_hash: Mapped[str] = mapped_column(ForeignKey("clinician_sessions.token_hash"))
    patient_id: Mapped[UUID] = mapped_column(ForeignKey("clinical_patients.id"))
    camera_consent_id: Mapped[int | None] = mapped_column(ForeignKey("consent_events.id"))
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ClinicalAudit(Base):
    __tablename__ = "clinical_audit"

    id: Mapped[int] = mapped_column(primary_key=True)
    action: Mapped[str] = mapped_column(String(40))
    clinician_id: Mapped[UUID | None] = mapped_column(ForeignKey("clinicians.id"))
    patient_id: Mapped[UUID | None] = mapped_column(ForeignKey("clinical_patients.id"))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
