"""Allow measurement-only Full Assessment captures without a consent event."""

from alembic import op
import sqlalchemy as sa

revision = "0006_assessment_capture"
down_revision = "0005_patient_details"
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column("standing_captures", "camera_consent_id", existing_type=sa.Integer(), nullable=True)


def downgrade():
    # PostgreSQL refuses to restore the constraint while unaffiliated captures exist.
    op.alter_column("standing_captures", "camera_consent_id", existing_type=sa.Integer(), nullable=False)
