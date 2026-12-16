"""Store patient self-assessment configurations."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "0003_patient_self_assessments"
down_revision = "0002_clinical_access"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "patient_self_assessments",
        sa.Column("patient_id", sa.Uuid(), nullable=False),
        sa.Column("category", sa.String(40), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("steps", JSONB(), nullable=False),
        sa.PrimaryKeyConstraint("patient_id", "category"),
        sa.ForeignKeyConstraint(["patient_id"], ["clinical_patients.id"], ondelete="CASCADE"),
        sa.CheckConstraint("revision > 0", name="patient_self_assessment_revision"),
    )


def downgrade():
    op.drop_table("patient_self_assessments")
