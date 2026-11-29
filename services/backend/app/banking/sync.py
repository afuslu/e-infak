"""Pulling bank movements and running them through the matcher."""
import logging
from datetime import datetime, timedelta, timezone
from typing import Callable, Iterable, Optional
from uuid import UUID

import httpx

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.banking import CONNECTORS, BankConnectorError, credential_key
from app.banking.base import BankUnreachable
from app.banking.matching import Matcher, analyse, approve
from app.models.automation import BankAccount, BankTransaction, ReconciliationStatus
from app.models.campaign import Campaign
from app.models.donation import Donor

log = logging.getLogger(__name__)
OVERLAP = timedelta(days=2)  # banks book late (FAST at night, weekends): always re-read the last two days
FIRST_SYNC = timedelta(days=7)
# a bank that only times out is alerted once it has been unreachable this long (short outages heal themselves)
ALERT_AFTER_UNREACHABLE = timedelta(hours=2)


async def process_transactions(db: AsyncSession, transactions: Iterable[BankTransaction], *,
                               account: Optional[BankAccount] = None, user_id: Optional[UUID] = None,
                               matcher: Optional[Matcher] = None) -> dict:
    """Checkout-order match first (transfer reference), then donor/campaign suggestion and optional auto approval."""
    from app.api.v1.reconciliation import _auto_match

    matcher = matcher or Matcher(db, account.organization_id if account else None)
    stats = {"orders": 0, "suggested": 0, "auto_approved": 0, "ignored": 0}
    for transaction in transactions:
        if matcher.org_id is None:
            matcher.org_id = transaction.organization_id
        if transaction.amount_cents > 0:
            await _auto_match(db, transaction, user_id)
        if transaction.status == ReconciliationStatus.MATCHED:
            stats["orders"] += 1
            continue
        suggestion = await analyse(db, transaction, matcher, account)
        if transaction.status == ReconciliationStatus.IGNORED:
            stats["ignored"] += 1
            continue
        stats["suggested"] += 1
        if account and account.auto_approve and suggestion.get("auto"):
            donor = await db.get(Donor, UUID(suggestion["donor"]["id"]))
            campaign = await db.get(Campaign, UUID(suggestion["campaign"]["id"]))
            if donor and campaign and donor.organization_id == campaign.organization_id == transaction.organization_id:
                await approve(db, transaction, donor=donor, campaign=campaign, user_id=user_id,
                              kurban_type=suggestion.get("kurban_type"), matcher=matcher, automatic=True)
                stats["auto_approved"] += 1
    return stats


def too_soon(account: BankAccount, now: Optional[datetime] = None) -> Optional[timedelta]:
    """Time left before the bank allows the next query for this account (None: may query now)."""
    connector_cls = CONNECTORS.get(account.bank_key)
    interval = getattr(connector_cls, "min_interval", None)
    if not interval or not account.last_synced_at:
        return None
    left = account.last_synced_at + interval - (now or datetime.now(timezone.utc))
    return left if left > timedelta(0) else None


def should_alert(account: BankAccount, *, transient: bool, now: datetime) -> bool:
    """Tell staff about a sync failure? A refused login or bad answer: yes. A bank that is merely unreachable
    (timeouts, often its night maintenance window): only once it has stayed so for ALERT_AFTER_UNREACHABLE."""
    if not transient or not account.last_synced_at:
        return True
    return now - account.last_synced_at >= ALERT_AFTER_UNREACHABLE


async def _failed(db: AsyncSession, account: BankAccount, error: str, *, transient: bool, now: datetime) -> dict:
    account.last_error = error[:1000]
    await db.commit()
    if should_alert(account, transient=transient, now=now):
        try:
            from app.services import staff_notify

            await staff_notify.notify_bank_sync_error(db, account, account.last_error)
            await db.commit()
        except Exception:  # noqa: BLE001
            await db.rollback()
    return {"error": account.last_error}


async def sync_account(db: AsyncSession, account: BankAccount, *, until: Optional[datetime] = None) -> dict:
    """Fetch the account's movements since the last sync (with overlap), store new ones, match them. Commits."""
    from app.services.tenant_credentials import get_credentials

    connector_cls = CONNECTORS.get(account.bank_key)
    if not connector_cls:
        account.last_error = f"Bilinmeyen banka: {account.bank_key}"
        await db.commit()
        return {"error": account.last_error}
    until = until or datetime.now(timezone.utc)
    since = (account.last_synced_at - OVERLAP) if account.last_synced_at else until - FIRST_SYNC
    try:
        credentials = await get_credentials(db, account.organization_id, credential_key(account.bank_key)) or {}
        movements = await connector_cls(credentials).fetch(account, since, until)
    except BankConnectorError as exc:
        return await _failed(db, account, str(exc), transient=isinstance(exc, BankUnreachable), now=until)
    except httpx.TransportError as exc:  # a connector that let a network error through
        log.warning("bank sync network error for account %s: %r", account.id, exc)
        return await _failed(db, account, f"Bankaya ulaşılamadı: {type(exc).__name__}", transient=True, now=until)
    except Exception as exc:  # unexpected bank responses
        log.exception("bank sync failed for account %s", account.id)
        return await _failed(db, account, f"Bankaya ulaşılamadı: {type(exc).__name__}", transient=False, now=until)

    external_ids = [f"{account.bank_key}:{m.external_id}" for m in movements]
    known = set((await db.execute(select(BankTransaction.external_id).where(
        BankTransaction.organization_id == account.organization_id,
        BankTransaction.external_id.in_(external_ids)))).scalars().all()) if external_ids else set()
    new = []
    for movement, external_id in zip(movements, external_ids):
        if external_id in known or movement.currency != account.currency and account.currency != "*":
            continue
        known.add(external_id)
        transaction = BankTransaction(
            organization_id=account.organization_id, bank_account_id=account.id, source="api",
            external_id=external_id, booked_at=movement.booked_at, amount_cents=movement.amount_cents,
            currency=movement.currency, sender_name=movement.sender_name, description=movement.description,
            raw_data={**{str(k): str(v) for k, v in (movement.raw or {}).items()}, "_bank": account.bank_key,
                      "sender_iban": movement.sender_iban or ""},
        )
        db.add(transaction)
        new.append(transaction)
    await db.flush()
    stats = await process_transactions(db, new, account=account)
    waiting = [t for t in new if t.amount_cents > 0
               and t.status in (ReconciliationStatus.UNMATCHED, ReconciliationStatus.AMBIGUOUS)]
    if waiting:
        from app.services import staff_notify

        staff_notify.queue(db, account.organization_id, "push.transfer.waiting", "bank_transaction", waiting[0].id,
                           {"transaction_ids": [str(t.id) for t in waiting]})
    account.last_synced_at, account.last_error = until, None
    await db.commit()
    return {"fetched": len(movements), "new": len(new), **stats}


def due(account: BankAccount, now: Optional[datetime] = None) -> bool:
    """Is it time for the background job to query this account again?"""
    now = now or datetime.now(timezone.utc)
    if too_soon(account, now):
        return False  # the bank asks for a minimum gap between queries (Vakıf Katılım: 15 minutes)
    if not account.last_synced_at:
        return True
    # the job ticks every minute: a tick a few seconds early must not cost another minute
    return now >= account.last_synced_at + CONNECTORS[account.bank_key].poll_interval - timedelta(seconds=10)


async def sync_all(db: AsyncSession, *, paused: Optional[Callable] = None, pause: Optional[Callable] = None) -> list[dict]:
    """Query the accounts that are due. ``pause(account_id)`` is told about failures and ``paused(account_id)`` asked
    before a query, so a bank that answers with errors (wrong password, blocked IP) is not asked every minute."""
    accounts = (await db.execute(select(BankAccount).where(BankAccount.enabled.is_(True)))).scalars().all()
    results = []
    for account in accounts:
        if not CONNECTORS.get(account.bank_key) or not CONNECTORS[account.bank_key].ready:
            continue  # bank web service not connected yet: statements come as uploads
        if not due(account):
            continue
        account_id = str(account.id)
        if paused and await paused(account_id):
            continue
        result = await sync_account(db, account)
        if pause and result.get("error"):
            await pause(account_id)
        results.append({"account_id": account_id, **result})
    return results
