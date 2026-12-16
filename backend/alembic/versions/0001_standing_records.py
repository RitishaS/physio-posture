"""Create the versioned Standing assessment tables."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0001_standing_records"
down_revision = None
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "standing_protocols",
        sa.Column("version", sa.String(64), nullable=False),
        sa.Column("definition", postgresql.JSONB(), nullable=False),
        sa.PrimaryKeyConstraint("version"),
    )
    op.create_table(
        "standing_assessments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("clinician_id", sa.Uuid(), nullable=False),
        sa.Column("patient_id", sa.Uuid(), nullable=False),
        sa.Column("view", sa.String(9), nullable=False),
        sa.Column("side", sa.String(5), nullable=False),
        sa.Column("protocol_version", sa.String(64), nullable=False),
        sa.Column("protocol_definition", postgresql.JSONB(), nullable=False),
        sa.CheckConstraint(
            "(view IN ('anterior', 'posterior') AND side = 'none') "
            "OR (view = 'lateral' AND side IN ('left', 'right'))",
            name="standing_assessment_view_side",
        ),
        sa.ForeignKeyConstraint(["protocol_version"], ["standing_protocols.version"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "standing_revisions",
        sa.Column("assessment_id", sa.Uuid(), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("reviewed_by", sa.Uuid(), nullable=True),
        sa.CheckConstraint("number > 0", name="standing_revision_number"),
        sa.ForeignKeyConstraint(["assessment_id"], ["standing_assessments.id"]),
        sa.PrimaryKeyConstraint("assessment_id", "number"),
    )
    op.create_table(
        "standing_observations",
        sa.Column("assessment_id", sa.Uuid(), nullable=False),
        sa.Column("revision_number", sa.Integer(), nullable=False),
        sa.Column("observation_id", sa.String(3), nullable=False),
        sa.Column("side", sa.String(5), nullable=False),
        sa.Column("source", sa.String(10), nullable=False),
        sa.Column("method", sa.String(64), nullable=False),
        sa.Column("method_version", sa.String(64), nullable=False),
        sa.Column("quality", sa.String(11), nullable=False),
        sa.Column("value", sa.Double(), nullable=True),
        sa.Column("unit", sa.String(64), nullable=True),
        sa.Column("label", sa.String(64), nullable=True),
        sa.Column("unavailable_reason", sa.String(64), nullable=True),
        sa.CheckConstraint(
            "(quality = 'available' AND unavailable_reason IS NULL AND "
            "((value IS NOT NULL AND unit IS NOT NULL AND label IS NULL) OR "
            "(value IS NULL AND unit IS NULL AND label IS NOT NULL))) OR "
            "(quality = 'unavailable' AND unavailable_reason IS NOT NULL "
            "AND value IS NULL AND unit IS NULL AND label IS NULL)",
            name="standing_observation_result",
        ),
        sa.CheckConstraint("side IN ('none', 'left', 'right')", name="standing_observation_side"),
        sa.CheckConstraint("source IN ('browser', 'clinician')", name="standing_observation_source"),
        sa.CheckConstraint(
            "value NOT IN ('Infinity'::double precision, '-Infinity'::double precision, 'NaN'::double precision)",
            name="standing_observation_finite_value",
        ),
        sa.ForeignKeyConstraint(
            ["assessment_id", "revision_number"],
            ["standing_revisions.assessment_id", "standing_revisions.number"],
        ),
        sa.PrimaryKeyConstraint("assessment_id", "revision_number", "observation_id", "side"),
    )


def downgrade():
    op.drop_table("standing_observations")
    op.drop_table("standing_revisions")
    op.drop_table("standing_assessments")
    op.drop_table("standing_protocols")
