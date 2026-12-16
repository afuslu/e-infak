"""Turning incoming bank transfers into donations.

For every incoming movement that is not the payment of a checkout order, the
matcher proposes a campaign with a confidence:

campaign  a word rule of the organisation    -> high  (BankMatchRule kind=keyword)
          the campaign title in the text     -> high
          a category word (kurban, zekat…)   -> medium
          the account's default campaign     -> low
          What is popular lately only ranks campaigns the note already points at;
          on its own it never picks a campaign.

No donor is proposed: guessing the donor from the sender name, a close spelling or
an earlier match put transfers on the wrong people (İsmailağa, 2026-12), so staff
always pick the donor themselves and nothing is approved automatically.
Approving records a confirmed bank-transfer donation.
"""
from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import UUID

from collections import Counter

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.banking.parsers import categories_in, fold, is_pos_settlement, kurban_intent, parse_description
from app.models.automation import BankAccount, BankMatchRule, BankTransaction, ReconciliationStatus
from app.models.campaign import Campaign, CampaignStatus
from app.models.donation import Donation, DonationStatus, Donor, PaymentMethod

STOP_WORDS = {"bagis", "bagisi", "yardim", "yardimi", "genel", "kampanya", "proje", "projesi", "kisilik", "adet",
              "tam", "hisseli", "hissesi", "acil", "icin", "ye", "ya", "ve", "de", "da", "bir", "ile", "bin", "s", "a", "v"}


NO_DONOR = {"confidence": 0, "candidates": []}


class Matcher:
    """Holds the organisation's donors, campaigns and rules for a batch of transactions."""

    def __init__(self, db: AsyncSession, organization_id: UUID):
        self.db, self.org_id = db, organization_id
        self._loaded = False

    async def load(self) -> "Matcher":
        if self._loaded:
            return self
        self.campaigns = (await self.db.execute(select(Campaign).where(
            Campaign.organization_id == self.org_id, Campaign.status == CampaignStatus.ACTIVE))).scalars().all()
        self.campaign_by_id = {c.id: c for c in self.campaigns}
        rules = (await self.db.execute(select(BankMatchRule).where(BankMatchRule.organization_id == self.org_id))).scalars().all()
        self.keyword_rules = sorted((r for r in rules if r.kind == "keyword" and r.campaign_id),
                                    key=lambda r: -len(r.pattern))
        self._campaign_words()
        since = datetime.now(timezone.utc) - timedelta(days=45)
        recent = dict((await self.db.execute(
            select(Donation.campaign_id, func.count(Donation.id))
            .where(Donation.organization_id == self.org_id, Donation.status == DonationStatus.CONFIRMED,
                   Donation.paid_at >= since).group_by(Donation.campaign_id))).all())
        top = max(recent.values(), default=0) or 1
        self.popularity = {k: v / top for k, v in recent.items()}
        self._loaded = True
        return self

    # --- campaign ---------------------------------------------------------------------------

    def _campaign_words(self) -> None:
        self.words: dict[UUID, list[str]] = {}
        df: Counter = Counter()
        for campaign in self.campaigns:
            words = [w for w in dict.fromkeys(fold(campaign.title).split())
                     if w not in STOP_WORDS and not w.isdigit() and len(w) >= 2]
            self.words[campaign.id] = words
            df.update({_stem(w) for w in words})
        self.df = df

    def campaign_for(self, note: str, default_campaign_id: Optional[UUID]) -> Optional[dict]:
        """Score campaigns by the distinctive title words in the text and the category words."""
        text = fold(note)
        padded = f" {text} "
        for rule in self.keyword_rules:
            campaign = self.campaign_by_id.get(rule.campaign_id)
            if campaign and f" {rule.pattern} " in padded:
                return _campaign_hit(campaign, "high", f"'{rule.pattern}' kuralı")
        tokens = text.split()
        categories = set(categories_in(note))
        scored = []
        for campaign in self.campaigns:
            words = self.words.get(campaign.id, [])
            matched = [w for w in words if _present(w, tokens)]
            score = sum(0.5 + 0.5 / self.df[_stem(w)] for w in matched)  # written words weigh most
            reasons = []
            if matched:
                reasons.append("açıklamada: " + ", ".join(matched))
            category_hit = _category(campaign) in categories
            if category_hit:
                score += 0.3
                reasons.append(f"'{_category(campaign)}' kelimesi")
            if not matched and not category_hit:
                continue  # popularity only ranks what the note supports; alone they guessed wrong (Gazze yemek -> keçi)
            full = bool(words) and len(matched) == len(words)
            recent = self.popularity.get(campaign.id, 0)
            if recent:
                score += 0.2 * recent  # what the organisation is collecting for these days
            scored.append((score, full and len(words) >= 2, campaign, reasons, bool(matched)))
        scored.sort(key=lambda t: -t[0])
        if scored and scored[0][0] >= 0.3:
            score, full, campaign, reasons, written = scored[0]
            margin = score - (scored[1][0] if len(scored) > 1 else 0)
            confidence = ("high" if full and margin >= 0.5
                          else "medium" if written and score >= 0.8 and margin >= 0.3 else "low")
            return _campaign_hit(campaign, confidence, "; ".join(reasons))
        default = self.campaign_by_id.get(default_campaign_id) if default_campaign_id else None
        if default:
            return _campaign_hit(default, "low", "Hesabın varsayılan kampanyası")
        return None

    # --- whole suggestion -------------------------------------------------------------------

    def suggest(self, transaction: BankTransaction, account: Optional[BankAccount] = None) -> dict:
        parsed = parse_description(transaction.description, transaction.sender_name)
        text = f"{transaction.description or ''}"
        campaign = self.campaign_for(parsed.note if parsed.sender else text,
                                     account.default_campaign_id if account else None)
        return {
            "sender": parsed.sender, "note": parsed.note, "donor": NO_DONOR, "campaign": campaign,
            "kurban_type": kurban_intent(parsed.note) if campaign and _category_key(campaign) == "kurban" else None,
            "auto": False,
        }


def _stem(word: str) -> str:
    return word[:5]


def _present(word: str, tokens: list[str]) -> bool:
    """Turkish suffixes: 'medrese' matches 'medresesi', 'kuyu' matches 'kuyusuna'."""
    stem = _stem(word)
    return any(t.startswith(stem) if len(word) >= 4 else t == word for t in tokens)


def _category(campaign: Campaign) -> str:
    value = campaign.category.value if hasattr(campaign.category, "value") else str(campaign.category or "")
    return {"adak": "kurban", "akika": "kurban"}.get(value, value)


def _category_key(hit: dict) -> str:
    return hit.get("category", "")


def _campaign_hit(campaign: Campaign, confidence: str, reason: str) -> dict:
    return {"id": str(campaign.id), "title": campaign.title, "category": _category(campaign),
            "confidence": confidence, "reason": reason}


async def learn_sender(db: AsyncSession, organization_id: UUID, sender: Optional[str], donor_id: UUID,
                       source: str = "approval", matcher: Optional[Matcher] = None) -> None:
    pattern = fold(sender)[:255]
    if len(pattern) < 5:
        return
    rule = (await db.execute(select(BankMatchRule).where(
        BankMatchRule.organization_id == organization_id, BankMatchRule.kind == "sender",
        BankMatchRule.pattern == pattern))).scalar_one_or_none()
    if rule:
        rule.donor_id, rule.hits = donor_id, (rule.hits or 0) + 1
    else:
        rule = BankMatchRule(organization_id=organization_id, kind="sender", pattern=pattern, donor_id=donor_id,
                             hits=1, source=source)
        db.add(rule)


async def analyse(db: AsyncSession, transaction: BankTransaction, matcher: Matcher,
                  account: Optional[BankAccount] = None) -> dict:
    """Store a suggestion on an unmatched transaction; outgoing and card settlements are set aside."""
    if transaction.status not in (None, ReconciliationStatus.UNMATCHED):
        return transaction.suggestion or {}
    transaction.status = ReconciliationStatus.UNMATCHED
    if transaction.amount_cents <= 0 or is_pos_settlement(transaction.description):
        transaction.status = ReconciliationStatus.IGNORED
        transaction.suggestion = {"ignored": "Giden ödeme" if transaction.amount_cents <= 0 else "Kart gün sonu (POS)"}
        return transaction.suggestion
    await matcher.load()
    transaction.suggestion = matcher.suggest(transaction, account)
    return transaction.suggestion


async def approve(
    db: AsyncSession,
    transaction: BankTransaction,
    *,
    donor: Donor,
    campaign: Campaign,
    user_id: UUID,
    on_behalf_of: Optional[str] = None,
    kurban_type: Optional[str] = None,
    kurban_names: Optional[list[str]] = None,
    note: Optional[str] = None,
    receipt_book_id: Optional[UUID] = None,
    send_receipt: bool = True,
    matcher: Optional[Matcher] = None,
    automatic: bool = False,
    amount_cents: Optional[int] = None,
    line: int = 0,
    official_receipt_no: Optional[str] = None,
    issued_by_id: Optional[UUID] = None,
) -> Donation:
    """Record the transfer as a confirmed donation; the caller commits.

    A transfer split over several campaigns is approved once per part: `line` 0 first, then
    1, 2… each with its own `amount_cents` (the caller checks that the parts add up).
    """
    from app.services.offline_donation import record_offline_donation

    if line == 0 and transaction.status == ReconciliationStatus.MATCHED:
        raise ValueError("Bu hareket zaten bağışa dönüştürüldü")
    if transaction.amount_cents <= 0:
        raise ValueError("Yalnız gelen havaleler bağışa dönüştürülebilir")
    suggestion = transaction.suggestion or {}
    bank_key = (transaction.raw_data or {}).get("_bank") or "ekstre"
    donation, _ = await record_offline_donation(
        db, organization_id=transaction.organization_id, campaign=campaign, donor=donor,
        amount_cents=amount_cents or transaction.amount_cents, currency=transaction.currency or "TRY",
        method=PaymentMethod.BANK_TRANSFER, paid_at=transaction.booked_at, issued_by_id=issued_by_id or user_id,
        provider=f"bank:{bank_key}", transaction_id=transaction.external_id,
        idempotency_key=f"bank:{transaction.id}" + (f":{line}" if line else ""),
        details={"bank_transaction_id": str(transaction.id),
                 "bank_account_id": str(transaction.bank_account_id) if transaction.bank_account_id else None,
                 "sender": suggestion.get("sender"),
                 "description": transaction.description, "automatic": automatic, "line": line,
                 **({"written_by": str(user_id)} if issued_by_id and issued_by_id != user_id else {})},
        note=(note if note is not None else suggestion.get("note")) or None,
        on_behalf_of=on_behalf_of, send_receipt=send_receipt,
        # Hissedar adları: hisse başına bir ad; verilmezse hepsi "kimin adına"/bağışçı adını alır.
        metadata={**({"kurban_type": kurban_type} if kurban_type else {}),
                  **({"kurban_names": [n for n in kurban_names if n.strip()]} if kurban_names else {})},
    )
    if official_receipt_no:
        # Parts of a split transfer share the first part's paper receipt number.
        donation.official_receipt_no = official_receipt_no
    elif receipt_book_id:
        from app.services.receipt_books import take_number
        _, label = await take_number(db, transaction.organization_id, receipt_book_id)
        donation.official_receipt_no = label
    if line:
        return donation
    transaction.status = ReconciliationStatus.MATCHED
    transaction.donation_id = donation.id
    transaction.matched_by_id = user_id
    transaction.matched_at = datetime.now(timezone.utc)
    if suggestion.get("sender"):
        await learn_sender(db, transaction.organization_id, suggestion["sender"], donor.id,
                           source="auto" if automatic else "approval", matcher=matcher)
    return donation


async def transfer_donations(db: AsyncSession, transactions: list[BankTransaction]) -> dict:
    """Confirmed donations made from each transfer (several when it was split), by transfer id."""
    from sqlalchemy.orm import selectinload

    ids = {str(t.id): t for t in transactions if t.donation_id}
    if not ids:
        return {}
    marker = Donation.payment_details["bank_transaction_id"].astext
    rows = (await db.execute(
        select(Donation).options(selectinload(Donation.campaign), selectinload(Donation.donor))
        .where(Donation.organization_id == transactions[0].organization_id, Donation.status == DonationStatus.CONFIRMED,
               (marker.in_(list(ids))) | Donation.id.in_([t.donation_id for t in ids.values()]))
        .order_by(Donation.created_at)
    )).scalars().all()
    by_first = {str(t.donation_id): key for key, t in ids.items()}
    out: dict = {}
    for donation in rows:
        key = (donation.payment_details or {}).get("bank_transaction_id") or by_first.get(str(donation.id))
        if key in ids:
            out.setdefault(key, []).append(donation)
    return out


async def unmatch(db: AsyncSession, transaction: BankTransaction, *, user_id: UUID, reason: str) -> list[Donation]:
    """Undo a match: its receipts are cancelled and the transfer waits for a match again; the caller commits.

    Raises ValueError when there is nothing to undo, DonationEffectsLocked when a receipt cannot be cancelled.
    """
    from sqlalchemy import update

    from app.models.sms_message import SMS_OPEN_STATUSES, SmsMessage
    from app.services.donation_hooks import on_donation_cancelled
    from app.services.fx import remove_from_campaign, remove_from_donor

    if transaction.status != ReconciliationStatus.MATCHED or not transaction.donation_id:
        raise ValueError("Bu hareketin kaldırılacak bir bağış eşleşmesi yok")
    donations = (await transfer_donations(db, [transaction])).get(str(transaction.id), [])
    for donation in donations:
        await on_donation_cancelled(db, donation)
        donation.status = DonationStatus.CANCELLED
        donation.payment_details = {**(donation.payment_details or {}), "cancel_reason": reason,
                                    "cancelled_by": str(user_id)}
        # The transfer can be matched again; its key must be free for the new receipt.
        donation.idempotency_key = f"{donation.idempotency_key}:iptal:{donation.id.hex[:8]}"[:100]
        if donation.campaign:
            remove_from_campaign(donation, donation.campaign)
        if donation.donor:
            remove_from_donor(donation.donor, donation)
    if donations:  # an SMS about a cancelled receipt must not go out
        await db.execute(update(SmsMessage).where(
            SmsMessage.organization_id == transaction.organization_id, SmsMessage.related_type == "donation",
            SmsMessage.related_id.in_([d.id for d in donations]), SmsMessage.status.in_(SMS_OPEN_STATUSES),
        ).values(status="cancelled"))
    transaction.status = ReconciliationStatus.UNMATCHED
    transaction.donation_id = transaction.matched_by_id = transaction.matched_at = None
    return donations
