"""votes of the mobile app's poll block

Revision ID: apppoll000001
Revises: vr0reyloo0001
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "apppoll000001"
down_revision = "vr0reyloo0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "mobile_app_poll_votes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("block_id", sa.String(40), nullable=False),
        sa.Column("voter", sa.String(64), nullable=False),
        sa.Column("option", sa.String(40), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("organization_id", "block_id", "voter", name="uq_app_poll_vote"),
    )


def downgrade() -> None:
    op.drop_table("mobile_app_poll_votes")
