"""Read-only operational counters. No personal data, automatic fixes or provider calls."""

import argparse
import asyncio
import json

from sqlalchemy import text
from app.core.db import AsyncSessionLocal

# Each query reports a single unit of account. Never sum source currencies together.
DIFFERENCES = {
    "ledger_mismatch": """WITH receipts AS (
        SELECT organization_id, coalesce(currency, 'TRY') AS currency, id AS source_id,
               amount_cents AS expected FROM donations WHERE status='CONFIRMED'
    ), entries AS (
        SELECT e.organization_id, a.currency, e.source_id, count(*) AS n,
               sum(CASE WHEN e.direction='in' THEN e.amount_cents ELSE -e.amount_cents END) AS actual
        FROM ledger_entries e JOIN finance_accounts a ON a.id=e.account_id
        WHERE e.source_type='donation' GROUP BY e.organization_id, a.currency, e.source_id
    )
    SELECT organization_id, currency, coalesce(expected,0) AS expected, coalesce(actual,0) AS actual
    FROM receipts FULL JOIN entries USING (organization_id,currency,source_id)
    WHERE expected IS DISTINCT FROM actual OR n <> 1""",
    "refund_mismatch": """SELECT o.organization_id, o.currency,
        coalesce(r.refunded, 0) AS expected, o.refunded_cents AS actual FROM payment_orders o LEFT JOIN
        (SELECT organization_id, payment_order_id, sum(amount_cents) AS refunded FROM payment_refunds
         WHERE status = 'completed' GROUP BY organization_id, payment_order_id) r
        ON o.id = r.payment_order_id AND o.organization_id=r.organization_id
        WHERE o.refunded_cents <> coalesce(r.refunded, 0)""",
    "donor_mismatch": """SELECT d.organization_id, 'TRY' AS currency,
        coalesce(a.cents,0) AS expected, d.total_donated_cents AS actual FROM donors d LEFT JOIN
        (SELECT organization_id, donor_id, count(*) AS n,
            sum(coalesce((payment_details->>'donor_total_cents')::bigint,amount_cents)) AS cents
         FROM donations WHERE status='CONFIRMED' GROUP BY organization_id, donor_id) a
        ON a.donor_id=d.id AND a.organization_id=d.organization_id
        WHERE d.total_donations <> coalesce(a.n,0) OR d.total_donated_cents <> coalesce(a.cents,0)""",
    "campaign_mismatch": """SELECT c.organization_id, c.currency,
        coalesce(a.cents,0) AS expected, c.collected_cents AS actual FROM campaigns c LEFT JOIN
        (SELECT organization_id, campaign_id,
            sum(coalesce((payment_details->'campaign_progress'->>'added_cents')::bigint,
            CASE WHEN coalesce(currency,'TRY')='TRY' THEN amount_cents ELSE 0 END)) AS cents
         FROM donations WHERE status='CONFIRMED' GROUP BY organization_id, campaign_id) a
        ON a.campaign_id=c.id AND a.organization_id=c.organization_id
        WHERE c.collected_cents <> coalesce(a.cents,0)""",
}


async def differences(db):
    result = []
    for kind, query in DIFFERENCES.items():
        rows = await db.execute(text(f"""
            SELECT organization_id, currency, count(*) AS records,
                   sum(expected) AS expected, sum(actual) AS actual,
                   sum(abs(expected - actual)) AS absolute_difference
            FROM ({query}) AS mismatches GROUP BY organization_id, currency ORDER BY 1,2
        """))
        for row in rows:
            result.append(
                dict(
                    kind=kind,
                    organization_id=str(row.organization_id),
                    currency=row.currency,
                    records=row.records,
                    expected_cents=int(row.expected),
                    actual_cents=int(row.actual),
                    absolute_difference_cents=int(row.absolute_difference),
                )
            )
    return result


QUERIES = {
    "overdue_outbox": """SELECT count(*) FROM outbox_events
        WHERE (status IN ('PENDING', 'FAILED') AND next_attempt_at < now() - interval '15 minutes')
        OR (status = 'PROCESSING' AND processing_started_at < now() - interval '15 minutes')""",
    "refund_review": """SELECT count(*) FROM payment_refunds WHERE status = 'review'
        OR (status = 'pending' AND created_at < now() - interval '15 minutes')""",
    "fx_pending": """SELECT count(*) FROM donations WHERE status = 'CONFIRMED' AND
        (payment_details->>'donor_fx_pending' = 'true'
         OR payment_details->'campaign_progress'->>'pending' = 'true'
         OR payment_details->'campaign_progress'->>'note' IS NOT NULL)""",
    "shared_phones": """SELECT count(*) FROM (SELECT organization_id, phone FROM donors
        WHERE phone IS NOT NULL AND phone <> '' GROUP BY organization_id, phone
        HAVING count(DISTINCT lower(trim(first_name || ' ' || coalesce(last_name,'')))) > 1) shared""",
    **{
        key: f"SELECT count(*) FROM ({query}) AS mismatches"
        for key, query in DIFFERENCES.items()
    },
}


async def counters(db):
    return {key: await db.scalar(text(sql)) for key, sql in QUERIES.items()}


async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--differences",
        action="store_true",
        help="Group financial discrepancies by organization and currency",
    )
    args = parser.parse_args()
    async with AsyncSessionLocal() as db:
        await db.execute(
            text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        )
        if args.differences:
            rows = await differences(db)
            print(json.dumps(rows))
            return int(bool(rows))
        values = await counters(db)
        print(json.dumps(values))
        return int(
            any(value for key, value in values.items() if key != "shared_phones")
        )


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
