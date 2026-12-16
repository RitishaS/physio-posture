"""Persist ordered assessment execution and review results."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0004_assessment_executions"
down_revision = "0003_patient_self_assessments"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "assessment_executions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("clinician_id", sa.Uuid(), nullable=False),
        sa.Column("patient_id", sa.Uuid(), nullable=False),
        sa.Column("capture_id", sa.Uuid(), nullable=False),
        sa.Column("category", sa.String(length=40), nullable=False),
        sa.Column("config_revision", sa.Integer(), nullable=False),
        sa.Column("steps", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("results", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("status", sa.String(length=11), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("reviewed_by", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("config_revision >= 0", name="assessment_execution_config_revision"),
        sa.CheckConstraint("revision >= 0", name="assessment_execution_revision"),
        sa.CheckConstraint("status IN ('in_progress', 'completed', 'stopped')", name="assessment_execution_status"),
        sa.ForeignKeyConstraint(["capture_id"], ["standing_captures.id"]),
        sa.ForeignKeyConstraint(["clinician_id"], ["clinicians.id"]),
        sa.ForeignKeyConstraint(["patient_id"], ["clinical_patients.id"]),
        sa.ForeignKeyConstraint(["reviewed_by"], ["clinicians.id"]),
        sa.PrimaryKeyConstraint("id"),
    )


def downgrade():
    op.drop_table("assessment_executions")
