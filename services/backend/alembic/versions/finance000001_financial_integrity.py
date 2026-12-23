"""Kurum bazlı işlem anahtarları, kalemli iadeler ve geniş toplam alanları."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "finance000001"
down_revision = "apppoll000001"
branch_labels = None
depends_on = None

TOTALS = {
    "campaigns": ("target_cents", "collected_cents"),
    "donors": ("total_donated_cents",),
    "water_wells": ("target_cents", "collected_cents"),
    "staff_notifications": ("amount_cents",),
}


def upgrade():
    op.execute("ALTER TYPE outboxstatus ADD VALUE IF NOT EXISTS 'CANCELLED'")
    op.create_table(
        "fx_history",
        sa.Column("currency", sa.String(3), primary_key=True),
        sa.Column("published_on", sa.Date(), primary_key=True),
        sa.Column("rate_try", sa.Numeric(14, 6), nullable=False),
    )
    for table, columns in TOTALS.items():
        for name in columns:
            op.alter_column(table, name, type_=sa.BigInteger())
    op.add_column(
        "staff_notifications", sa.Column("sequence_no", sa.BigInteger(), sa.Identity(), nullable=False)
    )
    op.add_column("payment_refunds", sa.Column("donation_ids", postgresql.JSONB()))
    op.alter_column("donations", "idempotency_key", type_=sa.String(160))
    op.create_unique_constraint("uq_donation_org_key", "donations", ["organization_id", "idempotency_key"])
    op.drop_index("ix_donations_idempotency_key", table_name="donations")


def downgrade():
    # A downgrade must not discard reconciliation evidence, rates or suppressed events.
    op.execute("""
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM fx_history)
             OR EXISTS (SELECT 1 FROM payment_refunds WHERE donation_ids IS NOT NULL)
             OR EXISTS (SELECT 1 FROM outbox_events WHERE status::text = 'CANCELLED')
          THEN RAISE EXCEPTION 'finance000001 contains data that cannot be downgraded safely';
          END IF;
        END $$;
    """)
    op.drop_table("fx_history")
    # PostgreSQL rejects unsafe narrowing, duplicates or oversized keys without truncating data.
    op.create_index("ix_donations_idempotency_key", "donations", ["idempotency_key"], unique=True)
    op.drop_constraint("uq_donation_org_key", "donations", type_="unique")
    op.alter_column("donations", "idempotency_key", type_=sa.String(100))
    op.drop_column("payment_refunds", "donation_ids")
    op.drop_column("staff_notifications", "sequence_no")
    for table, columns in TOTALS.items():
        for name in columns:
            op.alter_column(table, name, type_=sa.Integer())
