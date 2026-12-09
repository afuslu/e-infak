"""Notifications to organisation staff: an in-app inbox plus a push to their phones.

Every money-in path queues an outbox event (`push.*`) in the same transaction as the money, so a
notification is never sent for a payment that rolled back and never lost for one that committed.
The event is handed to a worker right after commit (seconds); the minute-by-minute outbox runner is
the safety net.

Event types (payload keys):
  push.donation.paid      offline / bank / kumbara / dues / SMS donation   {donation_id}
  push.payment.paid       online order (virtual POS, online transfer)      {order_id}
  push.payment.failed     card payment declined or held for review         {order_id, attempt_id}
  push.payment.refunded   online refund                                    {order_id, refund_id, amount_cents}
  push.transfer.waiting   incoming transfers the bank sync could not match {transaction_ids}
"""
from __future__ import annotations

import asyncio
import logging
import threading
from datetime import datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Iterable, Optional
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import event as sa_event, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.automation import OutboxEvent
from app.models.campaign import Campaign
from app.models.device_token import DeviceToken
from app.models.donation import Donation, DonationStatus, Donor, PaymentMethod
from app.models.staff_notification import StaffNotification, StaffNotificationSetting
from app.models.user import User

logger = logging.getLogger(__name__)
TZ = ZoneInfo("Europe/Istanbul")

# --- Settings ------------------------------------------------------------------------------------

DEFAULTS: dict[str, Any] = {
    "online": True,              # online bağış / sanal POS
    "transfer": True,            # havale / EFT girişi (otomatik ya da elle eşleşen)
    "transfer_waiting": True,    # eşleşmeyi bekleyen havaleler
    "offline": True,             # elden nakit, POS cihazı, kumbara, aidat, SMS bağışı
    "payment_failed": True,      # reddedilen / incelemeye düşen kart ödemesi
    "refund": True,              # iade
    "digest": True,              # gün sonu özeti (21:00)
    "weekly_digest": True,       # haftalık yönetici özeti
    "tasks": True,               # görev atamaları ve son teslim tarihleri
    "donor_reminders": True,     # bağışçı arama / takip hatırlatmaları
    "money_box_due": True,       # kumbara toplama / değişim zamanı
    "large_donation": True,      # yüksek tutarlı bağış özel alarmı
    "large_donation_cents": 1_000_000,  # 10.000 TL üstü büyük bağış alarmı
    "recurring_failed": True,    # düzenli bağış / aidat tahsilat uyarısı
    "campaign_milestone": True,  # kampanya hedefi %50 / %80 / %100 bildirimi
    "system_alert": True,        # SMS kredisi azaldı / banka senkron koptu
    "whatsapp_inbox": True,      # WhatsApp'tan gelen bağışçı mesajı ve araması
    "min_amount_cents": 0,       # bunun altındaki girişler yalnız kutuya düşer, telefona gelmez
    "quiet_hours": False,        # sessiz saatler (kutuya düşer, telefona gelmez)
    "quiet_start": 22,           # sessiz saat başlangıcı (0-23, İstanbul saati)
    "quiet_end": 8,              # sessiz saat bitişi (0-23, İstanbul saati)
    "mute_until": None,          # geçici susturma bitiş zamanı (ISO 8601)
}
BOOL_KEYS = [k for k, v in DEFAULTS.items() if isinstance(v, bool)]
INT_KEYS = ("min_amount_cents", "large_donation_cents")
HOUR_KEYS = ("quiet_start", "quiet_end")


def merged(settings: Optional[dict]) -> dict:
    out = dict(DEFAULTS)
    for key, value in (settings or {}).items():
        if key in BOOL_KEYS and isinstance(value, bool):
            out[key] = value
        elif key in INT_KEYS and isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 10_000_000_000:
            out[key] = value
        elif key in HOUR_KEYS and isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= 23:
            out[key] = value
        elif key == "mute_until":
            if value is None or value == "":
                out["mute_until"] = None
            elif isinstance(value, str) and len(value) <= 64:
                cleaned = value.strip()
                try:
                    datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
                    out["mute_until"] = cleaned
                except ValueError:
                    pass
    return out


async def settings_for(db: AsyncSession, user_ids: Iterable[UUID]) -> dict[UUID, dict]:
    ids = list(user_ids)
    rows = (await db.execute(select(StaffNotificationSetting).where(StaffNotificationSetting.user_id.in_(ids)))).scalars().all() if ids else []
    stored = {r.user_id: r.settings for r in rows}
    return {uid: merged(stored.get(uid)) for uid in ids}


# --- Channels ------------------------------------------------------------------------------------

CARD_PROVIDERS = {"ziraatpay", "iyzico", "nestpay", "paytr", "vakifkatilim"}
SILENT_PROVIDERS = {"import", "stkpro"}  # bulk imports never notify

CHANNEL_LABELS = {
    "online": "Online bağış (sanal POS)",
    "online_transfer": "Online havale bildirimi",
    "transfer": "Havale / EFT",
    "cash": "Elden nakit",
    "pos": "Kartla (POS cihazı)",
    "money_box": "Kumbara",
    "dues": "Üye aidatı",
    "sms": "SMS bağışı",
    "import": "Aktarım",
}
# Which on/off setting a channel falls under.
CHANNEL_SETTING = {"online": "online", "online_transfer": "transfer", "transfer": "transfer"}


def channel_of(donation: Donation) -> str:
    return channel_for(donation.payment_provider, donation.payment_details, donation.payment_method)


def channel_for(provider: Optional[str], details: Optional[dict], method: Any) -> str:
    provider = provider or ""
    details = details or {}
    if isinstance(method, str):
        method = PaymentMethod(method) if method in {m.value for m in PaymentMethod} else None
    if provider in SILENT_PROVIDERS:
        return "import"
    if provider == "money_box":
        return "money_box"
    if provider == "sms_donation":
        return "sms"
    if provider.startswith("bank:"):
        return "transfer"
    if provider == "manual":
        if "member_no" in details or "periods" in details:
            return "dues"
        if method == PaymentMethod.CASH:
            return "cash"
        if method == PaymentMethod.CREDIT_CARD:
            return "pos"
        return "transfer"
    if provider in CARD_PROVIDERS or method == PaymentMethod.CREDIT_CARD:
        return "online"
    if method == PaymentMethod.BANK_TRANSFER:
        return "online_transfer"
    return "cash" if method == PaymentMethod.CASH else "online"


# --- Formatting ----------------------------------------------------------------------------------

SYMBOLS = {"TRY": "₺", "USD": "$", "EUR": "€", "GBP": "£"}


def money(cents: int, currency: str = "TRY") -> str:
    value = (cents or 0) / 100
    whole = f"{int(abs(value)):,}".replace(",", ".")
    fraction = round(abs(value) * 100) % 100
    text = whole if fraction == 0 else f"{whole},{fraction:02d}"
    sign = "-" if value < 0 else ""
    symbol = SYMBOLS.get((currency or "TRY").upper())
    return f"{sign}{symbol}{text}" if symbol else f"{sign}{text} {currency}"


PROVIDER_NAMES = {"vakifkatilim": "Vakıf Katılım", "ziraatpay": "Ziraat", "paytr": "PayTR", "iyzico": "iyzico",
                  "nestpay": "Banka sanal POS"}


def _lines(head: str, details: list[str], *more: Optional[str]) -> str:
    """Notification text: who and what, then the details, one readable line each."""
    out = [head]
    if details:
        out.append(" · ".join(details))
    out.extend(m for m in more if m)
    return "\n".join(out)


def _donor_name(donor: Optional[Donor], anonymous: bool = False) -> str:
    name = (donor.full_name if donor else None) or "İsimsiz bağışçı"
    return f"{name} (gizli)" if anonymous else name


def _quiet(now: Optional[datetime] = None, start: int = 22, end: int = 8) -> bool:
    hour = (now or datetime.now(TZ)).astimezone(TZ).hour
    if start == end:
        return False
    return (start <= hour < end) if start < end else (hour >= start or hour < end)


def _user_in_quiet_hours(pref: dict, now: Optional[datetime] = None) -> bool:
    if not pref.get("quiet_hours", False):
        return False
    start = int(pref.get("quiet_start", 22))
    end = int(pref.get("quiet_end", 8))
    if start == 22 and end == 8:
        return _quiet(now)
    try:
        return _quiet(now, start, end)
    except TypeError:
        return _quiet(now)


def _is_muted(mute_until: Optional[str], now: Optional[datetime] = None) -> bool:
    if not mute_until or not isinstance(mute_until, str):
        return False
    try:
        until = datetime.fromisoformat(mute_until.strip().replace("Z", "+00:00"))
    except ValueError:
        return False
    if until.tzinfo is None:
        until = until.replace(tzinfo=TZ)
    ref = now or datetime.now(timezone.utc)
    if ref.tzinfo is None:
        ref = ref.replace(tzinfo=TZ)
    return until > ref


FALLBACK_FX_RATES: dict[str, Decimal] = {
    "TRY": Decimal("1"),
    "USD": Decimal("38.0"),
    "EUR": Decimal("41.0"),
    "GBP": Decimal("48.0"),
    "CHF": Decimal("43.0"),
    "SAR": Decimal("10.0"),
}


async def _try_equiv_cents(db: AsyncSession, amount_cents: Optional[int], currency: Optional[str]) -> Optional[int]:
    if amount_cents is None:
        return None
    cur = (currency or "TRY").upper()
    if cur == "TRY":
        return int(amount_cents)
    rate: Optional[Decimal] = None
    try:
        from app.models.fx import FxRate

        row = await db.get(FxRate, cur)
        if row and row.rate_try and Decimal(row.rate_try) > 0:
            rate = Decimal(row.rate_try)
    except Exception:  # noqa: BLE001 - safe fallback when fx_rates is unavailable
        rate = None
    if rate is None:
        rate = FALLBACK_FX_RATES.get(cur, Decimal("1"))
    return int((Decimal(amount_cents) * rate).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


# --- Recipients ----------------------------------------------------------------------------------

async def _staff(db: AsyncSession, organization_id: UUID) -> list[User]:
    from app.models.user import UserRole

    return list((await db.execute(
        select(User).options(selectinload(User.staff_role))
        .where(User.organization_id == organization_id, User.is_active.is_(True),
               User.role != UserRole.PLATFORM_ADMIN)
    )).scalars().all())


def _can(user: User, capability: str) -> bool:
    from app.api.deps import has_capability

    return has_capability(user, capability)


# --- Delivery ------------------------------------------------------------------------------------

async def _tokens(db: AsyncSession, organization_id: UUID, user_ids: list[UUID]) -> dict[UUID, list[str]]:
    if not user_ids:
        return {}
    rows = (await db.execute(select(DeviceToken.user_id, DeviceToken.token).where(
        DeviceToken.user_id.in_(user_ids),
        (DeviceToken.organization_id == organization_id) | DeviceToken.organization_id.is_(None),
    ))).all()
    out: dict[UUID, list[str]] = {}
    for user_id, token in rows:
        out.setdefault(user_id, []).append(token)
    return out


async def _unread(db: AsyncSession, user_id: UUID) -> int:
    return int((await db.execute(select(func.count()).select_from(StaffNotification).where(
        StaffNotification.user_id == user_id, StaffNotification.read_at.is_(None)))).scalar() or 0)


async def deliver(db: AsyncSession, organization_id: UUID, recipients: list[User], *, kind: str, title: str,
                  body: str, setting: str, amount_cents: Optional[int] = None, currency: Optional[str] = None,
                  channel: Optional[str] = None, data: Optional[dict] = None, push_body: Optional[str] = None,
                  urgent: Optional[bool] = None) -> int:
    """Write an inbox line for every recipient; push to those whose settings allow it. Returns pushes.

    `push_body` is the text sent to the phone when it differs from the inbox `body`. `urgent` overrides the
    channel the setting would pick: False sends an alert the staff cannot act on at once as an ordinary one.
    """
    from app.services.push_service import forget_tokens, push_messages

    if not recipients:
        return 0
    prefs = await settings_for(db, [u.id for u in recipients])
    tokens = await _tokens(db, organization_id, [u.id for u in recipients])
    # Döviz girişleri TL karşılığıyla değerlendirilir: 5.000 USD de büyük bağış alarmı verir.
    try_cents = await _try_equiv_cents(db, amount_cents, currency)
    money_settings = {"online", "transfer", "offline"}
    pushed_total = 0
    for user in recipients:
        note = StaffNotification(organization_id=organization_id, user_id=user.id, kind=kind, channel=channel,
                                 title=title[:200], body=body, amount_cents=amount_cents, currency=currency,
                                 data=dict(data or {}))
        db.add(note)
        await db.flush()
        from app.api.deps import has_capability
        pref = prefs[user.id]
        threshold = pref.get("large_donation_cents", 1_000_000)
        is_large = (
            try_cents is not None
            and has_capability(user, "receipts.view_all")
            and pref.get("large_donation", True)
            and threshold > 0
            and try_cents >= threshold
            and setting in money_settings
        )
        silenced = _user_in_quiet_hours(pref) or _is_muted(pref.get("mute_until"))
        wanted = (pref.get(setting, True) or is_large) and not (silenced and not is_large)
        # Alt tutar eşiği yalnız para girişlerine uygulanır; hata, iade, özet bildirimlerini bastırmaz.
        if (wanted and not is_large and setting in money_settings and try_cents is not None
                and try_cents < pref["min_amount_cents"]):
            wanted = False
        if not wanted or not tokens.get(user.id):
            continue
        if urgent is False and not is_large:
            push_channel = "default"
        elif is_large or kind == "whatsapp_call" or setting in {"payment_failed", "system_alert", "recurring_failed"}:
            push_channel = "urgent"
        elif setting in {"online", "transfer", "transfer_waiting", "offline", "refund", "campaign_milestone"}:
            push_channel = "money_in"
        elif setting in {"tasks", "donor_reminders", "money_box_due"}:
            push_channel = "tasks"
        elif setting in {"digest", "weekly_digest"}:
            push_channel = "summary"
        else:
            push_channel = "default"

        category_id: Optional[str] = None
        if setting == "transfer_waiting":
            # "Makbuz Kes" düğmesi yalnız bankaya düşmüş havalede; bağışçının "havale yapacağım"
            # bildiriminde para henüz yok, makbuz kesilmesin.
            category_id = "transfer_waiting" if (data or {}).get("transaction_ids") else None
        elif setting in {"online", "transfer", "offline"}:
            category_id = "donation"
        elif setting == "tasks":
            category_id = "task_assigned"

        push_title = f"Büyük Bağış · {title}" if is_large and not title.startswith("Büyük Bağış") else title
        payload = {**(data or {}), "type": kind, "notification_id": str(note.id)}
        accepted, dead = await push_messages(
            tokens[user.id],
            push_title,
            push_body or body,
            payload,
            badge=await _unread(db, user.id),
            channel_id=push_channel,
            category_id=category_id,
        )
        await forget_tokens(db, dead)
        note.pushed = accepted
        pushed_total += accepted
    return pushed_total


# --- Event handlers ------------------------------------------------------------------------------

async def _donation_paid(db: AsyncSession, organization_id: UUID, payload: dict) -> None:
    donation = (await db.execute(select(Donation).options(selectinload(Donation.donor), selectinload(Donation.campaign))
                                 .where(Donation.id == UUID(payload["donation_id"])))).scalar_one_or_none()
    if not donation or donation.status != DonationStatus.CONFIRMED:
        return
    channel = channel_of(donation)
    if channel == "import":
        return
    details = donation.payment_details or {}
    lines = [donation]
    group = details.get("receipt_group")
    if group:
        # A receipt with several lines is one notification, sent for its first line only.
        lines = list((await db.execute(select(Donation).options(selectinload(Donation.campaign)).where(
            Donation.organization_id == organization_id, Donation.payment_details["receipt_group"].astext == group,
            Donation.status == DonationStatus.CONFIRMED).order_by(Donation.receipt_number))).scalars().all()) or [donation]
        if lines[0].id != donation.id:
            return
    total = sum(d.amount_cents for d in lines if d.currency == donation.currency)
    campaigns = [d.campaign.title for d in lines if d.campaign]
    what = campaigns[0] if campaigns else "Bağış"
    if len(lines) > 1:
        what += f" (+{len(lines) - 1} kalem)"

    extra: list[str] = []
    if channel == "transfer":
        from app.banking.parsers import fold

        extra.append("Bağışçıyla otomatik eşleşti" if details.get("automatic") else "Bağışçıyla eşleştirildi")
        if details.get("bank_account_label"):
            extra.append(f"Hesap: {details['bank_account_label']}")
        if details.get("sender") and fold(details["sender"]) != fold(donation.donor.full_name if donation.donor else ""):
            extra.append(f"Gönderen: {_title_tr(str(details['sender']))}")
    elif channel == "money_box" and details.get("money_box_code"):
        extra.append(f"Kumbara: {details['money_box_code']}")
    elif channel == "dues" and details.get("member_no"):
        extra.append(f"Üye no: {details['member_no']}")
    elif channel == "sms" and details.get("operator"):
        extra.append(f"Operatör: {details['operator']}")
    if donation.on_behalf_of:
        extra.append(f"{donation.on_behalf_of} adına")

    staff = await _staff(db, organization_id)
    issuer = donation.issued_by_id if not (details.get("automatic") or details.get("auto_assigned_staff")) else None
    recipients = [
        u for u in staff
        if u.id != issuer and (_can(u, "receipts.view_all") or donation.issued_by_id == u.id
                               or (donation.donor and donation.donor.assigned_user_id == u.id))
    ]
    issuer_name = None
    if donation.issued_by_id and channel not in ("transfer",) and issuer:
        issuer_user = next((u for u in staff if u.id == donation.issued_by_id), None)
        issuer_name = f"{issuer_user.first_name} {issuer_user.last_name}".strip() if issuer_user else None
    if issuer_name:
        extra.append(f"Makbuzu kesen: {issuer_name}")

    label = CHANNEL_LABELS.get(channel, "Bağış")
    await deliver(
        db, organization_id, recipients, kind="donation", channel=channel,
        setting=CHANNEL_SETTING.get(channel, "offline"),
        title=f"{money(total, donation.currency)} · {label}",
        body=_lines(f"{_donor_name(donation.donor, donation.is_anonymous)} · {what}", extra,
                    f"Makbuz no: {donation.receipt_number}"),
        # Telefonda tam ayrıntı; yalnız uzun makbuz numarası gelen kutusunda kalır.
        push_body=_lines(f"{_donor_name(donation.donor, donation.is_anonymous)} · {what}", extra),
        amount_cents=total, currency=donation.currency,
        data={"donation_id": str(donation.id), "receipt_number": donation.receipt_number,
              "donor_id": str(donation.donor_id), "route": "donation"},
    )
    for camp in {d.campaign_id: d.campaign for d in lines if d.campaign}.values():
        await notify_campaign_milestone(db, camp)
    if donation.donor_id:
        from app.services.push_service import notify_donor_push

        await notify_donor_push(
            db,
            donation.donor_id,
            organization_id,
            title=f"Bağışınız kaydedildi · {money(total, donation.currency)}",
            body=f"{what} · Makbuz #{donation.receipt_number}. Allah kabul etsin.",
            data={"route": "donor_donations", "donation_id": str(donation.id), "receipt_number": donation.receipt_number},
            channel_id="money_in",
        )


async def _payment_paid(db: AsyncSession, organization_id: UUID, payload: dict) -> None:
    from app.models.payment import PaymentAttempt, PaymentOrder

    order = (await db.execute(select(PaymentOrder).options(selectinload(PaymentOrder.donor), selectinload(PaymentOrder.items))
                              .where(PaymentOrder.id == UUID(payload["order_id"])))).scalar_one_or_none()
    if not order:
        return
    donations: list[Donation] = []
    if order.items:
        result = await db.execute(select(Donation).options(selectinload(Donation.campaign)).where(
            Donation.organization_id == organization_id,
            Donation.payment_order_item_id.in_([i.id for i in order.items])).order_by(Donation.receipt_number))
        donations = list(result.scalars().all())
    if not donations:
        return
    first = donations[0]
    channel = "online" if order.payment_method == "credit_card" else "online_transfer"
    attempt = (await db.execute(select(PaymentAttempt).where(PaymentAttempt.order_id == order.id)
                                .order_by(PaymentAttempt.created_at.desc()).limit(1))).scalar_one_or_none()
    what = first.campaign.title if first.campaign else "Bağış"
    if len(donations) > 1:
        what += f" (+{len(donations) - 1} kalem)"
    extra = []
    if attempt and attempt.card_last_4:
        card = f"{attempt.card_brand or 'Kart'} ••{attempt.card_last_4}"
        bank = PROVIDER_NAMES.get(attempt.provider or "", attempt.provider)
        extra.append(f"{card} ({bank})" if bank else card)
    if first.on_behalf_of:
        extra.append(f"{first.on_behalf_of} adına")
    note = f"Notu: “{first.donor_message[:160]}”" if first.donor_message else None
    staff = await _staff(db, organization_id)
    recipients = [u for u in staff if _can(u, "receipts.view_all") or (order.donor and order.donor.assigned_user_id == u.id)]
    await deliver(
        db, organization_id, recipients, kind="online", channel=channel, setting=CHANNEL_SETTING[channel],
        title=f"{money(order.total_cents, order.currency)} · {CHANNEL_LABELS[channel]}",
        body=_lines(f"{_donor_name(order.donor, first.is_anonymous)} · {what}", extra, note,
                    f"Makbuz no: {first.receipt_number}"),
        push_body=_lines(f"{_donor_name(order.donor, first.is_anonymous)} · {what}", extra, note),
        amount_cents=order.total_cents, currency=order.currency,
        data={"donation_id": str(first.id), "receipt_number": first.receipt_number, "donor_id": str(order.donor_id),
              "order_id": str(order.id), "route": "donation"},
    )
    for camp in {d.campaign_id: d.campaign for d in donations if d.campaign}.values():
        await notify_campaign_milestone(db, camp)
    if order.donor_id:
        from app.services.push_service import notify_donor_push

        await notify_donor_push(
            db,
            order.donor_id,
            organization_id,
            title=f"Bağışınız ulaştı · {money(order.total_cents, order.currency)}",
            body=f"{what} · Makbuz #{first.receipt_number}. Allah kabul etsin.",
            data={"route": "donor_donations", "donation_id": str(first.id), "receipt_number": first.receipt_number},
            channel_id="money_in",
        )


# Bankaların kart reddi kodları (ISO 8583) bağışçının anlayacağı dille; bilinmeyende bankanın kendi mesajı.
DECLINE_REASONS = {
    "05": "banka işlemi onaylamadı",
    "12": "banka işlemi geçersiz saydı",
    "14": "kart numarası geçersiz",
    "33": "kartın süresi dolmuş",
    "51": "kartta yeterli bakiye ya da limit yok",
    "54": "kartın süresi dolmuş",
    "55": "kart şifresi yanlış girildi",
    "57": "kart internetten ödemeye kapalı",
    "58": "kart bu işleme kapalı",
    "61": "kartın harcama limiti aşıldı",
    "62": "kart kısıtlanmış",
    "65": "kartın günlük işlem sayısı doldu",
    "91": "kartın bankasına ulaşılamadı",
}


def card_declined(code: Optional[str]) -> bool:
    """A bank's own refusal of the donor's card (ISO 8583 two-digit answer: 05, 51, 57…), not a setup error."""
    code = (code or "").strip()
    return len(code) == 2 and code.isdigit() and code != "00"


def checkout_abandoned(order: Any) -> bool:
    """The bank has no try at all for the order: the donor left its page before entering a card."""
    return getattr(order.status, "value", order.status) == "failed" and order.failure_code == "NonResult"


async def _payment_failed(db: AsyncSession, organization_id: UUID, payload: dict) -> None:
    from app.models.payment import PaymentOrder, PaymentOrderStatus

    order = (await db.execute(select(PaymentOrder).options(selectinload(PaymentOrder.donor))
                              .where(PaymentOrder.id == UUID(payload["order_id"])))).scalar_one_or_none()
    if not order or order.status == PaymentOrderStatus.PAID:
        return
    review = order.status == PaymentOrderStatus.REVIEW
    abandoned = not review and checkout_abandoned(order)
    declined = not review and not abandoned and card_declined(order.failure_code)
    who = _donor_name(order.donor)
    amount = money(order.total_cents, order.currency)
    reason = (order.failure_message or "").strip().rstrip(".")
    phone = f"\nTelefon: {order.donor.phone}" if order.donor and order.donor.phone else ""
    if review:
        # Para çekilmiş olabilir: kurum bakmadan bağışçıdan yeniden ödeme istenmemeli.
        title, urgent = "İncelenecek ödeme", None
        body = (f"{who}, {amount} bağış yaptı ama sonucu kesinleşmedi.\n{reason or 'Banka sonucu bildirmedi'}.\n"
                "Bağışçıdan tekrar ödeme istemeden önce Başarısız ödemeler ekranından kontrol edin.")
    elif abandoned:
        title, urgent = "Yarıda kalan bağış", False
        body = (f"{who}, {amount} bağış için ödeme sayfasını açtı ama kart bilgisi girmeden ayrıldı. "
                f"Karttan para çekilmedi.\nİsterseniz arayıp bağışını tamamlamasına yardımcı olabilirsiniz.{phone}")
    elif declined:
        title, urgent = "Kart reddedildi", False
        why = DECLINE_REASONS.get(order.failure_code.strip()) or (
            f"banka kartı reddetti (bankanın mesajı: {reason})" if reason else "banka kartı reddetti")
        body = (f"{who}, {amount} bağış yapmak istedi ama {why}. Karttan para çekilmedi.\n"
                f"İsterseniz arayıp başka bir kartla ya da havaleyle bağış yapmasına yardımcı olabilirsiniz.{phone}")
    else:
        # Bağışçıdan değil, kurumun sanal POS ayarından gelen hata: ödemeler durmuş olabilir, acil.
        title, urgent = "Ödeme alınamadı", None
        body = (f"{who}, {amount} bağış yapmak istedi ama ödeme başlamadı. Karttan para çekilmedi.\n"
                f"Bankanın mesajı: {reason or 'yok'}.\n"
                "Bu hata genelde sanal POS ayarlarından kaynaklanır; ayarları kontrol edin, sürerse bankayı arayın.")
    staff = await _staff(db, organization_id)
    recipients = [u for u in staff if _can(u, "receipts.view_all")]
    await deliver(
        db, organization_id, recipients, kind="payment_failed", channel="online", setting="payment_failed",
        title=f"{title} · {amount}", body=body, urgent=urgent,
        amount_cents=order.total_cents, currency=order.currency,
        data={"order_id": str(order.id), "donor_id": str(order.donor_id), "route": "failed_payments"},
    )


async def _payment_refunded(db: AsyncSession, organization_id: UUID, payload: dict) -> None:
    from app.models.payment import PaymentOrder

    order = (await db.execute(select(PaymentOrder).options(selectinload(PaymentOrder.donor))
                              .where(PaymentOrder.id == UUID(payload["order_id"])))).scalar_one_or_none()
    if not order:
        return
    cents = int(payload.get("amount_cents") or 0)
    staff = await _staff(db, organization_id)
    recipients = [u for u in staff if _can(u, "receipts.view_all")]
    await deliver(
        db, organization_id, recipients, kind="refund", channel="online", setting="refund",
        title=f"İade · {money(cents, order.currency)}",
        body=f"{_donor_name(order.donor)} · online bağış iade edildi (sipariş toplamı {money(order.total_cents, order.currency)})",
        amount_cents=cents, currency=order.currency,
        data={"order_id": str(order.id), "donor_id": str(order.donor_id), "route": "donor"},
    )
    if order.donor_id:
        from app.services.push_service import notify_donor_push

        try:
            await notify_donor_push(
                db, order.donor_id, organization_id,
                title=f"Bağışınız iade edildi · {money(cents, order.currency)}",
                body="İade tutarı, bankanıza bağlı olarak birkaç iş günü içinde kartınıza yansır.",
                data={"route": "donor_donations", "order_id": str(order.id)},
                channel_id="money_in",
            )
        except Exception as exc:  # noqa: BLE001 - bağışçı push'u personel bildirimini bozmasın
            logger.warning("Donor refund push failed for %s: %s", order.id, exc)


def _lower_tr(value: str) -> str:
    return value.replace("İ", "i").replace("I", "ı").lower()


def _upper_tr(value: str) -> str:
    return value.replace("i", "İ").replace("ı", "I").upper()


def _title_tr(value: str) -> str:
    """Turn ALL-CAPS bank sender names ('HALİL ŞANLI', 'İSMAİL IŞIK') into readable Turkish title case."""
    text = " ".join(value.split())
    if not text or (text != _upper_tr(text) and text != _lower_tr(text)):
        return text

    def _cap(part: str) -> str:
        if not part:
            return part
        return _upper_tr(part[0]) + _lower_tr(part[1:])

    return " ".join(
        "-".join(".".join(_cap(p) for p in sub.split(".")) for sub in word.split("-"))
        for word in text.split(" ")
    )


async def _transfers_waiting(db: AsyncSession, organization_id: UUID, payload: dict) -> None:
    from app.banking.parsers import fold, parse_description
    from app.models.automation import BankAccount, BankTransaction, ReconciliationStatus

    ids = [UUID(i) for i in payload.get("transaction_ids") or []]
    if not ids:
        return
    rows = list((await db.execute(select(BankTransaction).where(
        BankTransaction.id.in_(ids), BankTransaction.organization_id == organization_id,
        BankTransaction.status.in_([ReconciliationStatus.UNMATCHED, ReconciliationStatus.AMBIGUOUS]),
        BankTransaction.amount_cents > 0).order_by(BankTransaction.amount_cents.desc()))).scalars().all())
    if not rows:
        return
    currency = rows[0].currency
    total = sum(r.amount_cents for r in rows if r.currency == currency)
    account = await db.get(BankAccount, rows[0].bank_account_id) if rows[0].bank_account_id else None
    biggest = rows[0]
    parsed = parse_description(biggest.description, biggest.sender_name)
    sender_raw = (parsed.sender or biggest.sender_name or "").strip()
    sender = _title_tr(sender_raw) if sender_raw else ""
    if len(rows) == 1:
        title = f"{money(biggest.amount_cents, biggest.currency)} havale eşleşme bekliyor"
        note = (parsed.note or "").strip()
        if sender_raw and note and fold(note) == fold(sender_raw):
            note = ""
        if sender:
            body = f"{sender} · {note[:90]}" if note else sender
        else:
            fallback = (note or biggest.description or "").strip()[:90]
            body = f"Gönderen bilinmiyor · {fallback}" if fallback else "Gönderen bilinmiyor"
    else:
        title = f"{len(rows)} havale eşleşme bekliyor · {money(total, currency)}"
        body = f"En büyüğü: {sender or 'Gönderen bilinmiyor'} {money(biggest.amount_cents, biggest.currency)}"
    if account:
        body += f"\n{account.label}"
    staff = await _staff(db, organization_id)
    recipients = [u for u in staff if _can(u, "bank.approve")]
    await deliver(
        db, organization_id, recipients, kind="transfer_waiting", channel="transfer", setting="transfer_waiting",
        title=title, body=body, amount_cents=total, currency=currency,
        data={"transaction_ids": [str(r.id) for r in rows], "route": "transfers"},
    )


async def _recurring_failed(db: AsyncSession, organization_id: UUID, payload: dict) -> None:
    donor_id_raw = payload.get("donor_id")
    donor_name = payload.get("donor_name") or "Bağışçı"
    amount_cents = int(payload.get("amount_cents") or 0)
    currency = payload.get("currency") or "TRY"
    reason = payload.get("reason") or "Otomatik kart çekimi başarısız oldu"
    sub_id = UUID(payload["subscription_id"]) if payload.get("subscription_id") else UUID(int=0)
    await notify_recurring_failed(
        db,
        organization_id,
        donor_name,
        amount_cents,
        currency,
        reason,
        sub_id,
        donor_id=UUID(donor_id_raw) if donor_id_raw else None,
        label=payload.get("label"),
    )


async def _transfer_intent(db: AsyncSession, organization_id: UUID, payload: dict) -> None:
    from app.models.payment import PaymentOrder

    order = (await db.execute(select(PaymentOrder).options(selectinload(PaymentOrder.donor)).where(
        PaymentOrder.id == UUID(payload["order_id"]), PaymentOrder.organization_id == organization_id,
    ))).scalar_one_or_none()
    if order:
        await notify_transfer_intent(db, organization_id, order, order.donor)


async def _system_alert(db: AsyncSession, organization_id: UUID, payload: dict) -> None:
    await notify_system_alert(db, organization_id, str(payload.get("title") or "Bildirim"),
                              str(payload.get("body") or ""), payload.get("data") or {})


HANDLERS = {
    "push.donation.paid": _donation_paid,
    "push.payment.paid": _payment_paid,
    "push.payment.failed": _payment_failed,
    "push.payment.refunded": _payment_refunded,
    "push.transfer.waiting": _transfers_waiting,
    "push.recurring.failed": _recurring_failed,
    # Public uç noktalar (havale bildirimi, site formları) push'u beklemesin diye kuyruğa yazar.
    "push.transfer.intent": _transfer_intent,
    "push.system.alert": _system_alert,
}


async def handle_event(db: AsyncSession, event: OutboxEvent) -> None:
    handler = HANDLERS.get(event.event_type)
    if handler:
        await handler(db, event.organization_id, event.payload or {})


# --- Queueing ------------------------------------------------------------------------------------

def queue(db: AsyncSession, organization_id: UUID, event_type: str, aggregate_type: str, aggregate_id: UUID,
          payload: dict) -> None:
    """Add a push event to the current transaction; it is handed to a worker as soon as it commits."""
    event = OutboxEvent(organization_id=organization_id, aggregate_type=aggregate_type, aggregate_id=aggregate_id,
                        event_type=event_type, payload=payload)
    db.add(event)
    sa_event.listen(db.sync_session, "after_commit", lambda _session: _kick(event), once=True)


def _kick(event: OutboxEvent) -> None:
    event_id = getattr(event, "id", None)
    if event_id:
        threading.Thread(target=_hand_over, args=(str(event_id),), daemon=True, name="push-kick").start()


def _hand_over(event_id: str) -> None:
    try:
        from app.tasks import deliver_outbox_event_task
        deliver_outbox_event_task.apply_async((event_id,), retry=False, ignore_result=True)
    except Exception as exc:  # noqa: BLE001 - no broker: send from this process; the outbox runner retries later
        logger.info("Bildirim işçisine ulaşılamadı (%s); bu süreçten gönderiliyor", exc)
        try:
            from app.tasks import deliver_outbox_event
            asyncio.run(deliver_outbox_event(event_id, own_engine=True))
        except Exception:  # noqa: BLE001
            logger.exception("Bildirim gönderilemedi; kuyrukta bekliyor")


# --- Daily digest --------------------------------------------------------------------------------

def day_bounds(day: datetime) -> tuple[datetime, datetime]:
    start = datetime.combine(day.astimezone(TZ).date(), time.min, TZ)
    return start.astimezone(timezone.utc), (start + timedelta(days=1)).astimezone(timezone.utc)


async def inflow_by_channel(db: AsyncSession, organization_id: UUID, start: datetime, end: datetime,
                            issued_by_id: Optional[UUID] = None) -> dict:
    """Confirmed money in [start, end) grouped by channel. TRY totals; other currencies listed apart."""
    query = select(Donation.amount_cents, Donation.currency, Donation.payment_provider, Donation.payment_details,
                   Donation.payment_method).where(
        Donation.organization_id == organization_id, Donation.status == DonationStatus.CONFIRMED,
        Donation.paid_at >= start, Donation.paid_at < end)
    if issued_by_id:
        query = query.where(Donation.issued_by_id == issued_by_id)
    channels: dict[str, dict] = {}
    others: dict[str, dict] = {}
    total = count = 0
    for amount, currency, provider, details, method in (await db.execute(query)).all():
        channel = channel_for(provider, details, method)
        if channel == "import":
            continue
        if (currency or "TRY") != "TRY":
            bucket = others.setdefault(currency, {"currency": currency, "count": 0, "total_cents": 0})
            bucket["count"] += 1
            bucket["total_cents"] += amount
            continue
        bucket = channels.setdefault(channel, {"key": channel, "label": CHANNEL_LABELS.get(channel, channel), "count": 0, "total_cents": 0})
        bucket["count"] += 1
        bucket["total_cents"] += amount
        total += amount
        count += 1
    ordered = sorted(channels.values(), key=lambda c: -c["total_cents"])
    return {"total_cents": total, "count": count, "channels": ordered, "other_currencies": list(others.values())}


def _fx_line(summary: dict) -> str:
    """Döviz girişleri TL toplamına katılmaz; özetin sonunda ayrı satırda gösterilir."""
    others = summary.get("other_currencies") or []
    if not others:
        return ""
    return "\nDöviz: " + " · ".join(f"{money(o['total_cents'], o['currency'])} ({o['count']})" for o in others[:4])


def _digest_title(prefix: str, summary: dict) -> str:
    """Yalnız döviz gelen dönemde başlık '0,00 TL · 0 bağış' yerine döviz girişlerini gösterir."""
    if summary["count"]:
        return f"{prefix}: {money(summary['total_cents'])} · {summary['count']} bağış"
    others = summary.get("other_currencies") or []
    count = sum(o["count"] for o in others)
    return f"{prefix}: " + " · ".join(money(o["total_cents"], o["currency"]) for o in others[:2]) + f" · {count} bağış"


async def send_daily_digest(db: AsyncSession, organization_id: UUID, now: Optional[datetime] = None) -> int:
    now = now or datetime.now(TZ)
    start, end = day_bounds(now)
    today = await inflow_by_channel(db, organization_id, start, end)
    if not today["count"] and not today["other_currencies"]:
        return 0
    yesterday = await inflow_by_channel(db, organization_id, start - timedelta(days=1), start)
    date_key = now.astimezone(TZ).date().isoformat()
    staff = [u for u in await _staff(db, organization_id) if _can(u, "receipts.view_all")]
    already = set((await db.execute(select(StaffNotification.user_id).where(
        StaffNotification.organization_id == organization_id, StaffNotification.kind == "digest",
        StaffNotification.data["date"].astext == date_key))).scalars().all())
    recipients = [u for u in staff if u.id not in already]
    parts = [f"{c['label'].split(' (')[0]} {money(c['total_cents'])}" for c in today["channels"][:4]]
    change = ""
    if yesterday["total_cents"]:
        pct = round((today["total_cents"] - yesterday["total_cents"]) * 100 / yesterday["total_cents"])
        change = f"\nDüne göre {'+' if pct >= 0 else ''}{pct}%"
    return await deliver(
        db, organization_id, recipients, kind="digest", setting="digest",
        title=_digest_title("Gün sonu", today),
        body=(" · ".join(parts) + change + _fx_line(today)).strip(),
        amount_cents=today["total_cents"], currency="TRY",
        data={"date": date_key, "route": "inflow"},
    )


async def send_weekly_digest(db: AsyncSession, organization_id: UUID, now: Optional[datetime] = None) -> int:
    """7-day inflow summary pushed on Sunday evenings to staff who see every receipt."""
    now = now or datetime.now(TZ)
    _, end = day_bounds(now)
    start = end - timedelta(days=7)
    week = await inflow_by_channel(db, organization_id, start, end)
    if not week["count"] and not week["other_currencies"]:
        return 0
    prev = await inflow_by_channel(db, organization_id, start - timedelta(days=7), start)
    week_key = now.astimezone(TZ).strftime("%G-W%V")
    staff = [u for u in await _staff(db, organization_id) if _can(u, "receipts.view_all")]
    already = set((await db.execute(select(StaffNotification.user_id).where(
        StaffNotification.organization_id == organization_id, StaffNotification.kind == "weekly_digest",
        StaffNotification.data["week"].astext == week_key))).scalars().all())
    recipients = [u for u in staff if u.id not in already]
    parts = [f"{c['label'].split(' (')[0]} {money(c['total_cents'])}" for c in week["channels"][:4]]
    change = ""
    if prev["total_cents"]:
        pct = round((week["total_cents"] - prev["total_cents"]) * 100 / prev["total_cents"])
        change = f"\nGeçen haftaya göre {'+' if pct >= 0 else ''}{pct}%"
    return await deliver(
        db, organization_id, recipients, kind="weekly_digest", setting="weekly_digest",
        title=_digest_title("Haftalık özet", week),
        body=(" · ".join(parts) + change + _fx_line(week)).strip(),
        amount_cents=week["total_cents"], currency="TRY",
        data={"week": week_key, "route": "inflow", "period": "week"},
    )


async def send_money_box_due_alerts(db: AsyncSession, organization_id: UUID, now: Optional[datetime] = None) -> int:
    """Notify operations staff about active money boxes overdue for collection (> 30 days)."""
    from app.models.field_ops import MoneyBox
    now = now or datetime.now(TZ)
    cutoff = now - timedelta(days=30)
    date_key = now.astimezone(TZ).date().isoformat()
    due_boxes = (await db.execute(select(MoneyBox).where(
        MoneyBox.organization_id == organization_id,
        MoneyBox.status == "active",
        func.coalesce(MoneyBox.last_collected_at, MoneyBox.created_at) <= cutoff,
    ).limit(50))).scalars().all()
    if not due_boxes:
        return 0
    staff = [u for u in await _staff(db, organization_id) if _can(u, "operations.manage") or _can(u, "receipts.view_all")]
    already = set((await db.execute(select(StaffNotification.user_id).where(
        StaffNotification.organization_id == organization_id, StaffNotification.kind == "money_box_due",
        StaffNotification.data["date"].astext == date_key))).scalars().all())
    recipients = [u for u in staff if u.id not in already]
    sample = ", ".join(b.code for b in due_boxes[:4])
    return await deliver(
        db, organization_id, recipients, kind="money_box_due", setting="money_box_due",
        title=f"{len(due_boxes)} kumbara tahsilat bekliyor",
        body=f"30+ gündür toplanmayan kumbaralar: {sample}{'…' if len(due_boxes) > 4 else ''}",
        data={"route": "money_box", "date": date_key, "count": len(due_boxes)},
    )


async def notify_recurring_failed(db: AsyncSession, organization_id: UUID, donor_name: str, amount_cents: int,
                                  currency: str, reason: str, subscription_id: UUID,
                                  *, donor_id: Optional[UUID] = None, label: Optional[str] = None) -> int:
    staff = [u for u in await _staff(db, organization_id) if _can(u, "receipts.view_all")]
    what = label or "Düzenli bağış"
    pushed = await deliver(
        db, organization_id, staff, kind="recurring_failed", setting="recurring_failed",
        title=f"{what} çekilemedi · {money(amount_cents, currency)}",
        body=f"{donor_name} · {reason[:120]}",
        amount_cents=amount_cents, currency=currency,
        data={"route": "recurring", "subscription_id": str(subscription_id),
              **({"donor_id": str(donor_id)} if donor_id else {})},
    )
    if donor_id:
        from app.services.push_service import notify_donor_push

        is_pledge = what.startswith("Taahhüt")
        await notify_donor_push(
            db,
            donor_id,
            organization_id,
            title=f"{what} karttan çekilemedi · {money(amount_cents, currency)}",
            body=("Üstlendiklerim ekranından taksit ve kart durumunu kontrol edebilirsiniz." if is_pledge
                  else "Talimatlarım ekranından kart bilginizi veya ödeme durumunu kontrol edebilirsiniz."),
            data={"route": "donor_sponsorships" if is_pledge else "donor_subscriptions",
                  "subscription_id": str(subscription_id)},
            channel_id="urgent",
        )
    return pushed


async def notify_campaign_milestone(db: AsyncSession, campaign: Campaign) -> int:
    """Emit a milestone notification when a campaign crosses 50%, 80%, or 100% of its target."""
    if not campaign.target_cents or campaign.target_cents <= 0:
        return 0
    pct = int((campaign.collected_cents or 0) * 100 / campaign.target_cents)
    milestone = 100 if pct >= 100 else 80 if pct >= 80 else 50 if pct >= 50 else 0
    if not milestone:
        return 0
    already = (await db.execute(select(StaffNotification.id).where(
        StaffNotification.organization_id == campaign.organization_id,
        StaffNotification.kind == "campaign_milestone",
        StaffNotification.data["campaign_id"].astext == str(campaign.id),
        StaffNotification.data["milestone"].astext == str(milestone),
    ).limit(1))).first()
    if already:
        return 0
    cur = campaign.currency or "TRY"
    staff = [u for u in await _staff(db, campaign.organization_id) if _can(u, "receipts.view_all")]
    return await deliver(
        db, campaign.organization_id, staff, kind="campaign_milestone", setting="campaign_milestone",
        title=f"Kampanya %{milestone} hedefine ulaştı!",
        body=f"{campaign.title} · {money(campaign.collected_cents or 0, cur)} / {money(campaign.target_cents, cur)}",
        amount_cents=campaign.collected_cents or 0, currency=cur,
        data={"route": "campaign", "campaign_id": str(campaign.id), "milestone": str(milestone)},
    )


async def notify_system_alert(db: AsyncSession, organization_id: UUID, title: str, body: str,
                              data: Optional[dict[str, Any]] = None, push_body: Optional[str] = None) -> int:
    staff = [u for u in await _staff(db, organization_id) if _can(u, "settings.manage") or _can(u, "receipts.view_all")]
    return await deliver(
        db, organization_id, staff, kind="system_alert", setting="system_alert",
        title=title, body=body, data=data or {}, push_body=push_body,
    )


async def notify_transfer_intent(db: AsyncSession, organization_id: UUID, order: Any, donor: Optional[Donor]) -> int:
    """Bağışçı siteden 'havale ile bağış' formunu doldurdu; para henüz bankaya düşmedi."""
    staff = [u for u in await _staff(db, organization_id) if _can(u, "bank.approve") or _can(u, "receipts.view_all")]
    reference = getattr(order, "transfer_reference", None)
    return await deliver(
        db, organization_id, staff, kind="transfer_waiting", setting="transfer_waiting",
        title=f"Online havale bildirimi · {money(order.total_cents, order.currency)}",
        body=f"{_donor_name(donor)} havale yapacağını bildirdi" + (f" · referans {reference}" if reference else ""),
        amount_cents=order.total_cents, currency=order.currency,
        data={"route": "transfers", "order_id": str(order.id),
              **({"donor_id": str(donor.id)} if donor else {})},
    )


async def notify_receipt_cancelled(db: AsyncSession, organization_id: UUID, donation: Donation,
                                   cancelled_by: Optional[User], reason: Optional[str]) -> int:
    """Denetim: onaylı bir makbuz iptal edildiğinde tüm makbuzları gören yöneticilere haber verilir."""
    staff = [u for u in await _staff(db, organization_id)
             if _can(u, "receipts.view_all") and (cancelled_by is None or u.id != cancelled_by.id)]
    who = (getattr(cancelled_by, "full_name", None) or getattr(cancelled_by, "email", None) or "bir personel") if cancelled_by else "bir personel"
    lines = [f"{_donor_name(donation.donor, donation.is_anonymous)} · makbuz {donation.receipt_number}"]
    lines.append(f"iptal eden: {who}" + (f" · sebep: {reason[:120]}" if reason else ""))
    return await deliver(
        db, organization_id, staff, kind="system_alert", setting="system_alert",
        title=f"Makbuz iptal edildi · {money(donation.amount_cents, donation.currency or 'TRY')}",
        body="\n".join(lines),
        data={"route": "donation", "donation_id": str(donation.id), "receipt_number": donation.receipt_number},
    )


PRICE_WORDS = {
    "fixed": ("bağış tutarı", None),
    "share": ("hisse fiyatı", "tutar hisse fiyatının tam katı değil"),
    "quantity": ("birim fiyatı", "tutar birim fiyatın tam katı değil"),
    "duration": ("aylık tutarı", "tutar seçilebilir sürelerden birine uymuyor"),
    "packages": (None, "tutar paketlerden hiçbirine uymuyor"),
}


def price_mismatch_line(title: str, mode: str, unit_cents: int, amount_cents: int, split: bool) -> str:
    """'Bağış tutarı 1.500,00 ₺ olan "Su Kuyusu" kampanyasına kaydedildi.' (with the part amount when split)."""
    label, tail = PRICE_WORDS.get(mode, (None, "tutar kampanyanın fiyatıyla uyuşmuyor"))
    part = f"{money(amount_cents)} tutarındaki kalem, " if split else ""
    head = f'{label} {money(unit_cents)} olan "{title}" kampanyasına' if label else f'"{title}" kampanyasına'
    text = f"{part}{head} kaydedildi" + (f"; {tail}" if tail else "") + "."
    return text[0].upper() + text[1:]


async def notify_price_mismatch(db: AsyncSession, organization_id: UUID, transfer: Any, donor: Optional[Donor],
                                donation: Donation, parts: list[tuple[str, str, int, int]],
                                saved_by: Optional[User], bank_label: Optional[str] = None) -> int:
    """Denetim: havale, fiyatına uymayan bir kampanyaya makbuzlandı (ör. 500 TL havale, 1.500 TL'lik kampanya).

    `parts`: (kampanya adı, mod, birim fiyat, kalem tutarı). Kaydeden hariç havale onaylayan / tüm makbuzları
    gören yöneticilere sakin bir bildirim; acil sesi çalmaz.
    """
    if not parts:
        return 0
    staff = [u for u in await _staff(db, organization_id)
             if (_can(u, "bank.approve") or _can(u, "receipts.view_all"))
             and (saved_by is None or u.id != saved_by.id)]
    amount = money(transfer.amount_cents, transfer.currency or "TRY")
    split = len(parts) > 1 or parts[0][3] != transfer.amount_cents
    head = f"{_donor_name(donor)} · {amount} havale"
    what = [price_mismatch_line(title, mode, unit, cents, split) for title, mode, unit, cents in parts]
    who = (getattr(saved_by, "full_name", None) or getattr(saved_by, "email", None)) if saved_by else None
    saver = f"Kaydeden: {who}" if who else None
    booked = transfer.booked_at.astimezone(TZ).strftime("%d.%m.%Y") if getattr(transfer, "booked_at", None) else None
    facts = " · ".join(x for x in (
        f"Makbuz: {donation.official_receipt_no or donation.receipt_number}",
        f"Havale tarihi: {booked}" if booked else None, bank_label) if x)
    return await deliver(
        db, organization_id, staff, kind="system_alert", setting="system_alert", urgent=False,
        title=f"Tutar uyuşmuyor · {amount}",
        body="\n".join(x for x in (head, *what, saver, facts,
                                    "Yanlışsa makbuzu iptal edip havaleyi yeniden eşleştirebilirsiniz.") if x),
        push_body="\n".join(x for x in (head, *what, saver) if x),
        data={"route": "donation", "donation_id": str(donation.id), "receipt_number": donation.receipt_number,
              "transaction_id": str(transfer.id)},
    )


def bank_error_text(raw: Optional[str]) -> str:
    """What staff should do about a bank sync failure, in plain words; the bank's own text stays in the inbox."""
    text = (raw or "").strip()
    low = text.lower()
    if any(k in low for k in ("şifre hatalı", "(401)", "access_token", "kullanici tanimi", "unauthorized")):
        return "Banka giriş bilgilerini kabul etmedi. Banka hesabı ayarlarından kullanıcı adı ve şifreyi kontrol edin."
    if "(403)" in low or "ip'si" in low or "ip izni" in low:
        return "Banka bu sunucudan bağlanmaya izin vermedi. Sunucu IP adresinin bankada tanımlı olduğunu bankaya sorun."
    if any(k in low for k in ("ulaşılamadı", "bağlantı hatası", "timeout", "zaman aşımı")):
        return "Bankaya bir süredir ulaşılamıyor; banka bakımda olabilir. Sürerse banka hesabı ayarlarını kontrol edin."
    if any(k in low for k in ("exception", "fatal", "internal server", "(500)", "(502)", "(503)", "servis şu an")):
        return ("Banka kendi tarafında geçici bir sorun yaşıyor. Genellikle kendiliğinden düzelir; "
                "sizin bir şey yapmanız gerekmiyor.")
    if "okunamadı" in low or "http " in low or "json" in low:
        return "Bankanın cevabı okunamadı. Çoğu zaman kendiliğinden düzelir; yarın da sürerse teknik desteğe bildirin."
    if "hata döndürdü" in low:
        # Tanınmayan banka hatası: ham metin yalnızca bildirim kutusunda kalır.
        return "Banka beklenmeyen bir hata döndürdü. Yarın da sürerse teknik desteğe bildirin."
    # Eksik/yanlış ayar mesajları zaten ne yapılacağını söylüyor.
    return text or "Banka hareketleri çekilemedi."


async def notify_bank_sync_error(db: AsyncSession, account: Any, error_text: str,
                                 now: Optional[datetime] = None) -> int:
    """Alert staff at most once per day per bank account when automatic bank sync fails."""
    now = now or datetime.now(TZ)
    date_key = now.astimezone(TZ).date().isoformat()
    alert_key = f"bank_sync:{account.id}:{date_key}"
    already = (await db.execute(select(StaffNotification.id).where(
        StaffNotification.organization_id == account.organization_id,
        StaffNotification.kind == "system_alert",
        StaffNotification.data["alert_key"].astext == alert_key,
    ).limit(1))).first()
    if already:
        return 0
    raw = (error_text or "").strip()
    plain = bank_error_text(raw)
    return await notify_system_alert(
        db,
        account.organization_id,
        title=f"Banka hareketleri alınamadı · {account.label}",
        body=plain + (f"\nBankanın mesajı: {raw[:200]}" if raw and raw != plain else ""),
        push_body=plain,
        data={"route": "transfers", "bank_account_id": str(account.id), "alert_key": alert_key},
    )


async def send_low_sms_balance_alerts(db: AsyncSession, organization_id: UUID,
                                      now: Optional[datetime] = None) -> int:
    """Alert staff once per day if the organisation's own SMS balance drops below safety threshold."""
    from app.services.sms_service import provider_balance

    now = now or datetime.now(TZ)
    info = await provider_balance(db, organization_id)
    bal = info.get("balance") if info.get("own_account") else None
    if not bal or bal.get("amount") is None:
        return 0
    unit = bal.get("unit") or "TL"
    amount = float(bal["amount"])
    low = (unit == "SMS" and amount < 250) or (unit != "SMS" and amount < 100)
    if not low:
        return 0
    date_key = now.astimezone(TZ).date().isoformat()
    alert_key = f"sms_low:{date_key}"
    already = (await db.execute(select(StaffNotification.id).where(
        StaffNotification.organization_id == organization_id,
        StaffNotification.kind == "system_alert",
        StaffNotification.data["alert_key"].astext == alert_key,
    ).limit(1))).first()
    if already:
        return 0
    provider_name = info.get("provider") or "SMS sağlayıcısı"
    return await notify_system_alert(
        db,
        organization_id,
        title=f"SMS bakiyesi azaldı · {bal.get('text')}",
        body=f"{provider_name} hesabınızda kalan kredi kritik seviyenin altında. Kesintisiz bildirim için bakiye yükleyin.",
        data={"alert_key": alert_key},
    )


async def send_task_due_alerts(db: AsyncSession, organization_id: UUID,
                               now: Optional[datetime] = None) -> int:
    """Daily morning reminder to staff for open tasks due today, due tomorrow, or overdue."""
    from app.models.field_ops import Task

    now = now or datetime.now(TZ)
    today_local = now.astimezone(TZ).date()
    horizon = today_local + timedelta(days=1)
    date_key = today_local.isoformat()
    due_tasks = (await db.execute(select(Task).where(
        Task.organization_id == organization_id,
        Task.status.in_(["todo", "in_progress"]),
        Task.assigned_to_id.is_not(None),
        Task.due_date.is_not(None),
        Task.due_date <= horizon,
    ).order_by(Task.due_date.asc()))).scalars().all()
    if not due_tasks:
        return 0
    already = set((await db.execute(select(StaffNotification.user_id).where(
        StaffNotification.organization_id == organization_id,
        StaffNotification.kind == "task",
        StaffNotification.data["due_alert_date"].astext == date_key,
    ))).scalars().all())
    staff_by_id = {u.id: u for u in await _staff(db, organization_id)}
    by_user: dict[UUID, list[Any]] = {}
    for t in due_tasks:
        if t.assigned_to_id not in already and t.assigned_to_id in staff_by_id:
            by_user.setdefault(t.assigned_to_id, []).append(t)
    pushed = 0
    for uid, tasks_list in by_user.items():
        user = staff_by_id[uid]
        if len(tasks_list) == 1:
            t = tasks_list[0]
            when = "gecikti" if t.due_date < today_local else ("bugün son gün" if t.due_date == today_local else "yarın son gün")
            title = f"Görev hatırlatması ({when})"
            body = t.title
            data: dict[str, Any] = {"type": "task", "task_id": str(t.id), "due_alert_date": date_key}
        else:
            overdue = sum(1 for t in tasks_list if t.due_date < today_local)
            title = f"{len(tasks_list)} görevin teslim zamanı geldi" + (f" ({overdue} gecikmiş)" if overdue else "")
            body = " · ".join(t.title for t in tasks_list[:3]) + ("…" if len(tasks_list) > 3 else "")
            data = {"type": "task", "due_alert_date": date_key}
        pushed += await deliver(
            db, organization_id, [user], kind="task", setting="tasks", title=title, body=body, data=data,
        )
    return pushed
