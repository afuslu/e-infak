"""Side effects of a confirmed donation on the Orta-package modules.

Called once per donation, inside the same transaction that confirms it (online
checkout finalisation and staff-entered receipts), so a donation and its kurban
shares / installment payments / well funding are committed together.
"""
import re
from datetime import date, datetime, timezone
from typing import Any, Iterable, Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.campaign import Campaign
from app.models.donation import Donation, Donor
from app.models.kurban import KURBAN_TYPES, KurbanCampaign, KurbanShare
from app.models.membership import Member, MemberDue
from app.services.ledger import post_donation, remove_source
from app.models.sponsorship import Pledge, PledgeInstallment, WellShare
from app.models.water_well import WaterWell
from app.utils.content import sanitize_public_text

MAX_SHARES_PER_DONATION = 700


def _known_kurban_type(value: Any) -> Optional[str]:
    """"Adak", "adak", "ADAK KURBANI" → "adak"; None when it is not one of KURBAN_TYPES."""
    def fold(text: str) -> str:
        return text.translate(str.maketrans("İIıŞşÜü", "iiissuu")).lower()

    text = re.sub(r"\s*kurban[iı]?$", "", fold(" ".join(str(value or "").split())))
    return next((key for key, label in KURBAN_TYPES.items() if text in {key, fold(label)}), None)


def normalize_kurban_type(value: Any) -> str:
    return _known_kurban_type(value) or "vacip"


def intent_value(metadata: dict) -> Any:
    """Chosen intention: kurban forms send "kurban_type", the site's donation cards send "niyet"."""
    return metadata.get("kurban_type") or metadata.get("niyet")


def intent_label(value: Any) -> Optional[str]:
    """Printable intention; the organisation's own wording is kept when it is not a known type."""
    if not isinstance(value, str) or not value.strip():
        return None
    known = _known_kurban_type(value)
    return KURBAN_TYPES[known] if known else (sanitize_public_text(value) or "")[:60] or None


async def campaign_kurban_types(db: AsyncSession, campaign_ids: Iterable[UUID]) -> dict[UUID, str]:
    """Kurban type set on the campaign itself; campaigns without one are left out."""
    rows = (await db.execute(
        select(Campaign.id, Campaign.type_details["kurban_type"].astext).where(Campaign.id.in_(set(campaign_ids)))
    )).all()
    return {campaign_id: kind for campaign_id, kind in rows if kind in KURBAN_TYPES}


def _names(value: Any) -> list[str]:
    if isinstance(value, str):
        value = value.splitlines()
    if not isinstance(value, list):
        return []
    return [str(v).strip()[:200] for v in value if str(v).strip()]


async def create_kurban_shares(db: AsyncSession, donation: Donation, donor: Donor, quantity: int,
                               metadata: dict) -> list[KurbanShare]:
    campaign = (await db.execute(
        select(KurbanCampaign).where(
            KurbanCampaign.organization_id == donation.organization_id,
            KurbanCampaign.donation_campaign_id == donation.campaign_id,
        )
    )).scalar_one_or_none()
    if not campaign:
        return []
    from app.models.kurban import KurbanCampaignStatus

    completed = campaign.status == KurbanCampaignStatus.COMPLETED
    if donation.currency == "TRY" and campaign.price_per_share_cents:
        count = donation.amount_cents // campaign.price_per_share_cents
    else:
        count = max(1, quantity)
    count = min(count, MAX_SHARES_PER_DONATION)
    if count <= 0:
        # Amount below one share: keep the donation, record why no share was created.
        donation.payment_details = {**(donation.payment_details or {}), "kurban_note": "Tutar bir hisse bedelinin altında"}
        return []
    names = _names(metadata.get("kurban_names"))
    kurban_type = normalize_kurban_type(intent_value(metadata))
    fallback_name = donation.on_behalf_of or donor.full_name
    on_behalf_phone = (
        metadata.get("on_behalf_of_phone")
        or (donation.payment_details or {}).get("on_behalf_of_phone")
    )
    share_phone = (on_behalf_phone if donation.on_behalf_of and on_behalf_phone else donor.phone) or ""
    shares = []
    for i in range(count):
        share = KurbanShare(
            organization_id=donation.organization_id,
            campaign_id=campaign.id,
            donation_id=donation.id,
            donor_id=donor.id,
            donor_name=donor.full_name or "Bağışçı",
            donor_phone=share_phone,
            on_behalf_of=names[i] if i < len(names) else fallback_name,
            kurban_type=kurban_type,
        )
        db.add(share)
        shares.append(share)
    if completed:
        # Sezon kapandıktan sonra gelen ödeme (ör. geç düşen havale): hisse kaydı tutulur ama
        # hayvana kendiliğinden yerleşmez; personel ya iade eder ya da elle dağıtır.
        donation.payment_details = {**(donation.payment_details or {}),
                                    "kurban_note": "Kurban kampanyası tamamlanmış; hisse hayvana yerleştirilmedi"}
    elif campaign.auto_assign:
        # Kurban numarası kayıt anında belli olsun: hisseler hemen bir hayvana yerleşir.
        from app.services.kurban_placement import place_shares

        await db.flush()
        await place_shares(db, campaign, shares)
    return shares


KURBAN_CATEGORIES = {"kurban", "adak", "akika"}
ON_BEHALF_REQUIRED = "Kimin adına alanı zorunludur (kurban, adak ve akika bağışlarında)"


async def kurban_campaign_ids(db: AsyncSession, campaigns: Iterable[Campaign]) -> set[UUID]:
    """Campaigns whose donations are sacrificed in someone's name: a kurban/adak/akika category,
    the kurban campaign type, or a link from a kurban organisation."""
    campaigns = list(campaigns)
    found = {c.id for c in campaigns
             if (c.category.value if hasattr(c.category, "value") else str(c.category or "")) in KURBAN_CATEGORIES
             or c.campaign_type == "kurban"}
    rest = [c.id for c in campaigns if c.id not in found]
    if rest:
        found |= set((await db.execute(select(KurbanCampaign.donation_campaign_id).where(
            KurbanCampaign.donation_campaign_id.in_(rest)))).scalars())
    return found


def names_given(on_behalf_of: Optional[str], metadata: Optional[dict]) -> bool:
    """A name to sacrifice for: "kimin adına", or the shareholders' names a kurban form sends."""
    metadata = metadata or {}
    return bool((on_behalf_of or "").strip() or _names(metadata.get("kurban_names"))
                or str(metadata.get("hissedarlar") or "").strip() or str(metadata.get("ad_soyad_adina") or "").strip())


async def require_on_behalf(db: AsyncSession, lines: Iterable[tuple[Campaign, Optional[str], Optional[dict]]]) -> None:
    """ValueError naming the first kurban/adak/akika line that has no "kimin adına" (İsmailağa/HAKDER, 2026-12)."""
    lines = list(lines)
    required = await kurban_campaign_ids(db, {c.id: c for c, _, _ in lines}.values())
    for campaign, on_behalf_of, metadata in lines:
        if campaign.id in required and not names_given(on_behalf_of, metadata):
            raise ValueError(f"{campaign.title}: {ON_BEHALF_REQUIRED}")


async def ensure_kurban_open(db: AsyncSession, organization_id: UUID, campaign_ids) -> None:
    """Personelin kestiği makbuz tamamlanmış bir kurban kampanyasına yazılamaz (ValueError)."""
    from app.models.kurban import KurbanCampaignStatus

    closed = (await db.execute(select(KurbanCampaign.title).where(
        KurbanCampaign.organization_id == organization_id,
        KurbanCampaign.donation_campaign_id.in_(list(campaign_ids)),
        KurbanCampaign.status == KurbanCampaignStatus.COMPLETED,
    ))).scalars().first()
    if closed:
        raise ValueError(f"“{closed}” kurban kampanyası tamamlanmış; yeni hisse kaydı alınamaz")


async def pay_installments(db: AsyncSession, donation: Donation, metadata: dict) -> list[PledgeInstallment]:
    """Mark pledge installments paid: the one named in metadata, else oldest pending ones it fully covers."""
    now = datetime.now(timezone.utc)
    paid: list[PledgeInstallment] = []
    explicit = metadata.get("pledge_installment_id")
    if explicit:
        try:
            installment_id = UUID(str(explicit))
        except ValueError:
            installment_id = None
        if installment_id:
            row = (await db.execute(
                select(PledgeInstallment).join(Pledge)
                .where(
                    PledgeInstallment.id == installment_id,
                    PledgeInstallment.status == "pending",
                    Pledge.organization_id == donation.organization_id,
                    Pledge.donor_id == donation.donor_id,
                )
            )).scalar_one_or_none()
            if row and donation.amount_cents >= row.amount_cents:
                row.status, row.donation_id, row.paid_at = "paid", donation.id, now
                paid.append(row)
                await db.flush()
                pledge = (await db.execute(
                    select(Pledge).options(selectinload(Pledge.installments)).where(Pledge.id == row.pledge_id)
                )).scalar_one()
                if all(i.status != "pending" for i in pledge.installments):
                    pledge.status = "completed"
        return paid

    pledges = (await db.execute(
        select(Pledge).options(selectinload(Pledge.installments))
        .where(
            Pledge.organization_id == donation.organization_id,
            Pledge.donor_id == donation.donor_id,
            Pledge.campaign_id == donation.campaign_id,
            Pledge.currency == donation.currency,
            Pledge.status == "active",
        )
        .order_by(Pledge.created_at)
    )).scalars().all()
    remaining = donation.amount_cents
    for pledge in pledges:
        for installment in pledge.installments:
            if installment.status != "pending":
                continue
            if remaining < installment.amount_cents:
                break
            installment.status, installment.donation_id, installment.paid_at = "paid", donation.id, now
            remaining -= installment.amount_cents
            paid.append(installment)
        if all(i.status != "pending" for i in pledge.installments):
            pledge.status = "completed"
        if remaining <= 0:
            break
    return paid


async def fund_water_well(db: AsyncSession, donation: Donation, donor: Donor) -> Optional[WaterWell]:
    from app.services import fx

    well = (await db.execute(
        select(WaterWell).where(
            WaterWell.organization_id == donation.organization_id,
            WaterWell.donation_campaign_id == donation.campaign_id,
        ).with_for_update()
    )).scalar_one_or_none()
    if not well:
        return None
    try_cents, _ = await fx.convert(db, donation.amount_cents, donation.currency or "TRY", "TRY", paid_at=donation.paid_at)
    donation.payment_details = {**(donation.payment_details or {}), "well_cents": try_cents or 0}
    if try_cents and try_cents > 0:
        well.collected_cents = (well.collected_cents or 0) + try_cents
        if well.funding_model == "hisseli" and well.share_price_cents:
            count = try_cents // well.share_price_cents
            if count > 0:
                db.add(WellShare(
                    organization_id=donation.organization_id, water_well_id=well.id, donor_id=donor.id,
                    donation_id=donation.id, share_count=count, on_behalf_of=donation.on_behalf_of,
                ))
    if well.status in {"planned", "funding"} and well.target_cents and well.collected_cents >= well.target_cents:
        well.status = "drilling"
    return well


async def pay_member_dues(db: AsyncSession, donation: Donation, metadata: dict) -> list[MemberDue]:
    """Ödemede adı geçen açık aidatları kapatır; tutar hepsini karşılamıyorsa hiçbirini kapatmaz."""
    raw = metadata.get("member_due_ids") or []
    ids = []
    for value in raw if isinstance(raw, list) else [raw]:
        try:
            ids.append(UUID(str(value)))
        except ValueError:
            continue
    if not ids:
        return []
    dues = (await db.execute(
        select(MemberDue).join(Member, Member.id == MemberDue.member_id)
        .where(MemberDue.id.in_(ids), MemberDue.organization_id == donation.organization_id, MemberDue.status == "open")
        .order_by(MemberDue.due_date).with_for_update(of=MemberDue)
    )).scalars().all()
    if not dues or donation.currency != "TRY" or donation.amount_cents < sum(d.amount_cents for d in dues):
        donation.payment_details = {**(donation.payment_details or {}), "member_dues_note": "Aidat kapatılamadı (tutar / durum)"}
        return []
    now = datetime.now(timezone.utc)
    for due in dues:
        due.status, due.donation_id, due.paid_at = "paid", donation.id, now
    from app.services.webhooks import queue_webhook

    await queue_webhook(db, donation.organization_id, "member.dues_paid", "donation", donation.id, {
        "donation_id": str(donation.id), "due_ids": [str(d.id) for d in dues], "periods": [d.period for d in dues],
        "amount_cents": donation.amount_cents,
    })
    return list(dues)


async def on_donation_confirmed(db: AsyncSession, donation: Donation, donor: Donor, *,
                                quantity: int = 1, metadata: Optional[dict] = None) -> dict:
    metadata = metadata or {}
    if not intent_value(metadata):
        # Nothing chosen: a kurban campaign's own type ("Kurban Türü") is the intention.
        kind = (await campaign_kurban_types(db, [donation.campaign_id])).get(donation.campaign_id)
        if kind:
            metadata = {**metadata, "kurban_type": kind}
    label = intent_label(intent_value(metadata))
    if label:
        donation.payment_details = {**(donation.payment_details or {}), "niyet": label}
    shares = await create_kurban_shares(db, donation, donor, quantity, metadata)
    installments = await pay_installments(db, donation, metadata)
    well = await fund_water_well(db, donation, donor)
    dues = await pay_member_dues(db, donation, metadata)
    entry = await post_donation(db, donation)
    await db.flush()
    return {
        "kurban_shares": len(shares),
        "installments_paid": len(installments),
        "member_dues_paid": len(dues),
        "ledger_account_id": str(entry.account_id) if entry else None,
        "water_well_id": str(well.id) if well else None,
    }


def schedule_installments(pledge: Pledge) -> list[PledgeInstallment]:
    """Monthly installments starting at pledge.start_date (day clamped to month length)."""
    import calendar

    rows = []
    start: date = pledge.start_date
    for seq in range(pledge.installment_count):
        month_index = start.month - 1 + seq
        year, month = start.year + month_index // 12, month_index % 12 + 1
        day = min(start.day, calendar.monthrange(year, month)[1])
        rows.append(PledgeInstallment(seq=seq + 1, due_date=date(year, month, day), amount_cents=pledge.installment_amount_cents))
    return rows


class DonationEffectsLocked(Exception):
    """The donation already produced an irreversible effect (e.g. a slaughtered kurban)."""


async def on_donation_cancelled(db: AsyncSession, donation: Donation) -> dict:
    """Undo on_donation_confirmed for a cancelled/refunded donation."""
    from app.models.kurban import KurbanStatus

    shares = (await db.execute(select(KurbanShare).where(KurbanShare.donation_id == donation.id))).scalars().all()
    if any(s.status == KurbanStatus.SLAUGHTERED for s in shares):
        raise DonationEffectsLocked("Bu bağışa ait kurban kesilmiş; makbuz iptal edilemez")
    for share in shares:
        await db.delete(share)

    installments = (await db.execute(
        select(PledgeInstallment).options(selectinload(PledgeInstallment.pledge))
        .where(PledgeInstallment.donation_id == donation.id)
    )).scalars().all()
    for installment in installments:
        installment.status, installment.donation_id, installment.paid_at = "pending", None, None
        if installment.pledge.status == "completed":
            installment.pledge.status = "active"

    well = (await db.execute(
        select(WaterWell).where(
            WaterWell.organization_id == donation.organization_id,
            WaterWell.donation_campaign_id == donation.campaign_id,
        ).with_for_update()
    )).scalar_one_or_none()
    if well:
        details = donation.payment_details or {}
        added = details.get("well_cents", details.get("donor_total_cents", donation.amount_cents if donation.currency == "TRY" else 0))
        well.collected_cents = max(0, (well.collected_cents or 0) - added)
    well_shares = (await db.execute(select(WellShare).where(WellShare.donation_id == donation.id))).scalars().all()
    for ws in well_shares:
        await db.delete(ws)
    dues = (await db.execute(select(MemberDue).where(MemberDue.donation_id == donation.id))).scalars().all()
    for due in dues:
        due.status, due.donation_id, due.paid_at = "open", None, None
    await remove_source(db, donation.organization_id, "donation", donation.id)
    await db.flush()
    return {"kurban_shares_removed": len(shares), "installments_reopened": len(installments), "member_dues_reopened": len(dues)}
