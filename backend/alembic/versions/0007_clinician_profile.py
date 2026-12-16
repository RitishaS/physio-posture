"""Store clinician display names."""

from alembic import op
import sqlalchemy as sa

revision = "0007_clinician_profile"
down_revision = "0006_assessment_capture"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("clinicians", sa.Column("display_name", sa.String(length=120), nullable=True))


def downgrade():
    op.drop_column("clinicians", "display_name")
