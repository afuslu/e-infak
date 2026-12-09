"""kurban: firmalar (bayi/kesimci) ve süreli paylaşım bağlantıları

Revision ID: kp0partner0001
Revises: wa0biz000001
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "kp0partner0001"
down_revision = "wa0biz000001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "kurban_partners",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False, server_default="reseller"),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("logo_url", sa.String(500)),
        sa.Column("phone", sa.String(30)),
        sa.Column("website", sa.String(200)),
        sa.Column("bank_name", sa.String(120)),
        sa.Column("iban", sa.String(40)),
        sa.Column("account_holder", sa.String(200)),
        sa.Column("notes", sa.String(1000)),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_kurban_partners_organization_id", "kurban_partners", ["organization_id"])

    op.add_column("kurban_campaigns", sa.Column(
        "slaughter_partner_id", postgresql.UUID(as_uuid=True),
        sa.ForeignKey("kurban_partners.id", ondelete="SET NULL"), nullable=True))
    op.create_index("ix_kurban_campaigns_slaughter_partner_id", "kurban_campaigns", ["slaughter_partner_id"])
    op.add_column("kurban_shares", sa.Column(
        "partner_id", postgresql.UUID(as_uuid=True),
        sa.ForeignKey("kurban_partners.id", ondelete="SET NULL"), nullable=True))
    op.create_index("ix_kurban_shares_partner_id", "kurban_shares", ["partner_id"])

    op.create_table(
        "kurban_share_links",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("organization_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("organizations.id"), nullable=False),
        sa.Column("token", sa.String(64), nullable=False),
        sa.Column("audience", sa.String(16), nullable=False),
        sa.Column("partner_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("kurban_partners.id", ondelete="CASCADE")),
        sa.Column("donor_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("donors.id", ondelete="CASCADE")),
        sa.Column("campaign_ids", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("date_from", sa.DateTime(timezone=True)),
        sa.Column("date_to", sa.DateTime(timezone=True)),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.Column("view_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_viewed_at", sa.DateTime(timezone=True)),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_kurban_share_links_organization_id", "kurban_share_links", ["organization_id"])
    op.create_index("ix_kurban_share_links_token", "kurban_share_links", ["token"], unique=True)
    op.create_index("ix_kurban_share_links_partner_id", "kurban_share_links", ["partner_id"])
    op.create_index("ix_kurban_share_links_donor_id", "kurban_share_links", ["donor_id"])


def downgrade() -> None:
    op.drop_table("kurban_share_links")
    op.drop_index("ix_kurban_shares_partner_id", table_name="kurban_shares")
    op.drop_column("kurban_shares", "partner_id")
    op.drop_index("ix_kurban_campaigns_slaughter_partner_id", table_name="kurban_campaigns")
    op.drop_column("kurban_campaigns", "slaughter_partner_id")
    op.drop_table("kurban_partners")
