"""Currency conversion for campaign progress (TRY / USD / EUR) using stored TCMB rates."""

from datetime import datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Optional

from sqlalchemy import inspect, select
from sqlalchemy.ext.asyncio import AsyncSession

from zoneinfo import ZoneInfo
from app.models.fx import FxRate, FxHistory

TZ = ZoneInfo("Europe/Istanbul")

MAX_RATE_AGE = timedelta(days=7)
SUPPORTED = {"TRY", "USD", "EUR", "GBP", "SAR", "CHF"}


async def current_rates(db: AsyncSession) -> dict[str, tuple[Decimal, datetime]]:
    rows = (await db.execute(select(FxRate))).scalars().all()
    return {r.currency: (Decimal(r.rate_try), r.fetched_at) for r in rows}


async def convert(
    db: AsyncSession, amount_cents: int, source: str, target: str, *, paid_at=None
) -> tuple[Optional[int], Optional[str]]:
    """Return (converted cents, rate note). (None, reason) when no fresh rate is available."""
    if source == target:
        return amount_cents, None
    if source not in SUPPORTED or target not in SUPPORTED:
        return None, f"desteklenmeyen para birimi {source}->{target}"
    rates = await current_rates(db)
    now = datetime.now(timezone.utc)
    day = (paid_at or now).astimezone(TZ).date()
    effective = {key: (rate, at.astimezone(TZ).date()) for key, (rate, at) in rates.items()}
    if paid_at:
        rows = await db.scalars(
            select(FxHistory)
            .where(
                FxHistory.currency.in_([source, target]),
                FxHistory.published_on.between(day - MAX_RATE_AGE, day),
            )
            .order_by(FxHistory.published_on)
        )
        for row in rows:
            effective[row.currency] = (row.rate_try, row.published_on)

    def to_try(currency: str) -> Optional[Decimal]:
        if currency == "TRY":
            return Decimal(1)
        entry = effective.get(currency)
        if not entry or entry[0] <= 0 or not timedelta(0) <= day - entry[1] <= MAX_RATE_AGE:
            return None
        return entry[0]

    src, dst = to_try(source), to_try(target)
    if src is None or dst is None:
        return None, f"{source}->{target} için güncel TCMB kuru yok"
    converted = (Decimal(amount_cents) * src / dst).quantize(Decimal(1), rounding=ROUND_HALF_UP)
    dates = ", ".join(f"{c} {effective[c][1]}" for c in (source, target) if c != "TRY")
    return int(converted), f"TCMB {dates} · 1 {source} = {(src / dst).quantize(Decimal('0.000001'))} {target}"


async def lock_totals(db, obj, *columns):
    # An order lock alone cannot protect totals shared by different orders.
    if inspect(obj, raiseerr=False) is not None and inspect(obj).persistent:
        await db.flush()
        await db.refresh(obj, attribute_names=list(columns), with_for_update=True)


async def reverse_totals(db, donation, campaign, donor):
    if campaign:
        await lock_totals(db, campaign, "collected_cents")
        remove_from_campaign(donation, campaign)
    if donor:
        await lock_totals(db, donor, "total_donations", "total_donated_cents")
        remove_from_donor(donor, donation)


async def add_to_campaign(db: AsyncSession, donation, campaign) -> None:
    """Add the donation to campaign progress in the campaign's currency and remember what was added."""
    await lock_totals(db, campaign, "collected_cents")
    target = getattr(campaign, "currency", None) or "TRY"
    converted, note = await convert(
        db,
        donation.amount_cents,
        donation.currency or "TRY",
        target,
        paid_at=getattr(donation, "paid_at", None),
    )
    details = dict(donation.payment_details or {})
    if converted is None:
        details["campaign_progress"] = {"added_cents": 0, "currency": target, "note": note, "pending": True}
    else:
        campaign.collected_cents = (campaign.collected_cents or 0) + converted
        details["campaign_progress"] = {"added_cents": converted, "currency": target, "rate": note}
    donation.payment_details = details


def remove_from_campaign(donation, campaign) -> None:
    progress = (donation.payment_details or {}).get("campaign_progress")
    if progress is not None:
        added = int(progress.get("added_cents") or 0)
    else:
        # Donations confirmed before conversion existed were added as-is when in TRY.
        added = donation.amount_cents if (donation.currency or "TRY") == "TRY" else 0
    campaign.collected_cents = max(0, (campaign.collected_cents or 0) - added)


async def add_to_donor(db: AsyncSession, donor, donation) -> None:
    """Count the donation in the donor's totals; totals are kept in TRY (€/$ converted at TCMB rate)."""
    await lock_totals(
        db, donor, "total_donations", "total_donated_cents", "first_donation_at", "last_donation_at"
    )
    converted, note = await convert(
        db,
        donation.amount_cents,
        donation.currency or "TRY",
        "TRY",
        paid_at=getattr(donation, "paid_at", None),
    )
    added = converted or 0
    donation.payment_details = {
        **(donation.payment_details or {}),
        "donor_total_cents": added,
        "donor_rate": note,
        "donor_fx_pending": converted is None,
    }
    donor.total_donations = (donor.total_donations or 0) + 1
    donor.total_donated_cents = (donor.total_donated_cents or 0) + added


def remove_from_donor(donor, donation) -> None:
    details = donation.payment_details or {}
    # Older donations were added as-is in their own currency.
    added = int(details["donor_total_cents"]) if "donor_total_cents" in details else donation.amount_cents
    donor.total_donations = max(0, (donor.total_donations or 0) - 1)
    donor.total_donated_cents = max(0, (donor.total_donated_cents or 0) - added)


async def retry_pending_fx(db: AsyncSession, limit: int = 200) -> int:
    """Apply only previously missing contributions. Never replay receipt effects or counts."""
    from sqlalchemy import or_
    from app.models.donation import Donation, DonationStatus, Donor
    from app.models.campaign import Campaign
    from app.services.donation_hooks import fund_water_well

    details = Donation.payment_details
    rows = (
        await db.scalars(
            select(Donation)
            .where(
                Donation.status == DonationStatus.CONFIRMED,
                or_(
                    details["donor_fx_pending"].as_boolean().is_(True),
                    details["campaign_progress"]["pending"].as_boolean().is_(True),
                ),
            )
            .order_by(details["fx_checked_at"].astext.asc().nulls_first(), Donation.id)
            .with_for_update(skip_locked=True)
            .limit(limit)
            .execution_options(populate_existing=True)
        )
    ).all()
    applied = 0
    for donation in rows:
        info = donation.payment_details
        progress = info.get("campaign_progress") or {}
        changed = False
        if progress.get("pending"):
            campaign = await db.get(Campaign, donation.campaign_id)
            if campaign and (campaign.currency or "TRY") == progress["currency"]:
                await add_to_campaign(db, donation, campaign)
                changed = not donation.payment_details["campaign_progress"].get("pending")
        if info.get("donor_fx_pending") and donation.donor_id:
            cents, rate = await convert(
                db, donation.amount_cents, donation.currency, "TRY", paid_at=donation.paid_at
            )
            donor = await db.get(Donor, donation.donor_id)
            if cents is not None and donor:
                await lock_totals(db, donor, "total_donated_cents")
                donor.total_donated_cents += cents
                donation.payment_details = {
                    **donation.payment_details,
                    "donor_total_cents": cents,
                    "donor_rate": rate,
                    "donor_fx_pending": False,
                }
                if "well_cents" in info and not info["well_cents"]:
                    await fund_water_well(db, donation, donor)
                changed = True
        donation.payment_details = {
            **donation.payment_details,
            "fx_checked_at": datetime.now(timezone.utc).isoformat(),
        }
        applied += int(changed)
    await db.flush()
    return applied
