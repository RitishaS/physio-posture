"""Add optional clinical patient details and assessment history indexes."""

from alembic import op
import sqlalchemy as sa

revision = "0005_patient_details"
down_revision = "0004_assessment_executions"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("clinical_patients", sa.Column("gender", sa.String(20), nullable=True))
    op.add_column("clinical_patients", sa.Column("contact_number", sa.String(40), nullable=True))
    op.add_column("clinical_patients", sa.Column("height_cm", sa.Double(), nullable=True))
    op.add_column("clinical_patients", sa.Column("weight_kg", sa.Double(), nullable=True))
    op.add_column("clinical_patients", sa.Column("medical_history", sa.String(2000), nullable=True))
    op.add_column("clinical_patients", sa.Column("health_issues", sa.String(2000), nullable=True))
    op.add_column("clinical_patients", sa.Column("pain_level", sa.String(200), nullable=True))
    op.create_index("assessment_executions_patient_history", "assessment_executions", ["clinician_id", "patient_id"])
    op.create_index("standing_assessments_patient_history", "standing_assessments", ["clinician_id", "patient_id"])


def downgrade():
    op.drop_index("standing_assessments_patient_history", table_name="standing_assessments")
    op.drop_index("assessment_executions_patient_history", table_name="assessment_executions")
    for field in ("pain_level", "health_issues", "medical_history", "weight_kg", "height_cm", "contact_number", "gender"):
        op.drop_column("clinical_patients", field)
