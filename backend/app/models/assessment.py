from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, Double, ForeignKey, ForeignKeyConstraint, Index, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


class StandingProtocol(Base):
    __tablename__ = "standing_protocols"

    version: Mapped[str] = mapped_column(String(64), primary_key=True)
    definition: Mapped[dict] = mapped_column(JSONB)


class StandingAssessment(Base):
    __tablename__ = "standing_assessments"
    __table_args__ = (
        Index("standing_assessments_patient_history", "clinician_id", "patient_id"),
        CheckConstraint(
            "(view IN ('anterior', 'posterior') AND side = 'none') "
            "OR (view = 'lateral' AND side IN ('left', 'right'))",
            name="standing_assessment_view_side",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)
    clinician_id: Mapped[UUID]
    patient_id: Mapped[UUID]
    view: Mapped[str] = mapped_column(String(9))
    side: Mapped[str] = mapped_column(String(5))
    protocol_version: Mapped[str] = mapped_column(ForeignKey("standing_protocols.version"))
    protocol_definition: Mapped[dict] = mapped_column(JSONB)


class StandingRevisionRecord(Base):
    __tablename__ = "standing_revisions"
    __table_args__ = (CheckConstraint("number > 0", name="standing_revision_number"),)

    assessment_id: Mapped[UUID] = mapped_column(ForeignKey("standing_assessments.id"), primary_key=True)
    number: Mapped[int] = mapped_column(primary_key=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    reviewed_by: Mapped[UUID | None]
    observations: Mapped[list["StandingObservationRecord"]] = relationship(
        lazy="selectin",
        order_by=lambda: (StandingObservationRecord.observation_id, StandingObservationRecord.side),
    )


class StandingObservationRecord(Base):
    __tablename__ = "standing_observations"
    __table_args__ = (
        ForeignKeyConstraint(
            ["assessment_id", "revision_number"],
            ["standing_revisions.assessment_id", "standing_revisions.number"],
        ),
        CheckConstraint("side IN ('none', 'left', 'right')", name="standing_observation_side"),
        CheckConstraint("source IN ('browser', 'clinician')", name="standing_observation_source"),
        CheckConstraint(
            "(quality = 'available' AND unavailable_reason IS NULL AND "
            "((value IS NOT NULL AND unit IS NOT NULL AND label IS NULL) OR "
            "(value IS NULL AND unit IS NULL AND label IS NOT NULL))) OR "
            "(quality = 'unavailable' AND unavailable_reason IS NOT NULL "
            "AND value IS NULL AND unit IS NULL AND label IS NULL)",
            name="standing_observation_result",
        ),
        CheckConstraint(
            "value NOT IN ('Infinity'::double precision, '-Infinity'::double precision, 'NaN'::double precision)",
            name="standing_observation_finite_value",
        ),
    )

    assessment_id: Mapped[UUID] = mapped_column(primary_key=True)
    revision_number: Mapped[int] = mapped_column(primary_key=True)
    observation_id: Mapped[str] = mapped_column(String(3), primary_key=True)
    side: Mapped[str] = mapped_column(String(5), primary_key=True)
    source: Mapped[str] = mapped_column(String(10))
    method: Mapped[str] = mapped_column(String(64))
    method_version: Mapped[str] = mapped_column(String(64))
    quality: Mapped[str] = mapped_column(String(11))
    value: Mapped[float | None] = mapped_column(Double)
    unit: Mapped[str | None] = mapped_column(String(64))
    label: Mapped[str | None] = mapped_column(String(64))
    unavailable_reason: Mapped[str | None] = mapped_column(String(64))
