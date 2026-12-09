"""videolar: Reyloo'da saklama (storage + remote_id)

Revision ID: vr0reyloo0001
Revises: kp0partner0001
"""
import sqlalchemy as sa
from alembic import op

revision = "vr0reyloo0001"
down_revision = "kp0partner0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("donation_videos", sa.Column("storage", sa.String(10), nullable=False, server_default="local"))
    op.add_column("donation_videos", sa.Column("remote_id", sa.String(40), nullable=True))


def downgrade() -> None:
    op.drop_column("donation_videos", "remote_id")
    op.drop_column("donation_videos", "storage")
