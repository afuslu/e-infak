"""Bağışçı CRM ve makbuz işlemleri.

- Bağışçı arama, tek ekranda bağışçı kartı (bağışlar, notlar, özet)
- Bağışçıya personel / temsilci atama
- Bağışçıya tekli SMS (SMS istemeyenlere gönderilmez)
- Elle makbuz kesme (nakit / havale) ve elle kesilen makbuzu iptal
- Gelişmiş bağış filtreleme
"""
import re
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, List, Literal, Optional
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator
from sqlalchemy import and_, func, not_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import ensure_capability, get_current_user, has_capability, mask_phone, require_admin_route_feature, require_admin_route_permission, ensure_receipt_visible, masked
from app.core.db import get_db
from app.models.audit_log import AuditLog
from app.models.campaign import Campaign
from app.models.donation import Donation, DonationStatus, Donor, DonorType, PaymentMethod
from app.models.donor_note import DonorNote
from app.models.user import User
from app.utils.content import sanitize_public_text
from app.services.donation_hooks import DonationEffectsLocked, on_donation_cancelled
from app.services.offline_donation import record_offline_donation
from app.services.fx import reverse_totals, remove_from_donor
from app.services.receipt_books import take_number
from app.services.receipt_lines import donation_intents

router = APIRouter(
    prefix="/admin-features",
    tags=["crm"],
    dependencies=[Depends(require_admin_route_permission), Depends(require_admin_route_feature)],
)

TZ = ZoneInfo("Europe/Istanbul")
HOME_COUNTRIES = {"türkiye", "turkiye", "turkey", "tr"}
# Donor fields from the STK PRO donor form, settable on create, update and bulk update.
PROFILE_FIELDS = ("membership_type", "blood_group", "gender", "occupation", "rating", "referral_source", "birth_date",
                  "district", "neighbourhood", "phone_code", "phone2", "phone2_code", "staff_user_id")
MANUAL_PROVIDER = "manual"
# Staff-entered sources that may be cancelled (online payments go through refunds)
OFFLINE_PROVIDERS = {MANUAL_PROVIDER, "money_box", "import"}


def is_staff_receipt(donation: Donation) -> bool:
    """Not paid online: entered by staff, imported (STK PRO / Excel) or made from a bank transfer."""
    provider = donation.payment_provider or ""
    return provider in OFFLINE_PROVIDERS or provider == "stkpro" or provider.startswith("bank:")


METHOD_LABELS = {
    PaymentMethod.CREDIT_CARD: "Kredi Kartı",
    PaymentMethod.BANK_TRANSFER: "Havale / EFT",
    PaymentMethod.CASH: "Nakit",
}


def _org_id(request: Request) -> UUID:
    org_id = getattr(request.state, "organization_id", None)
    if not org_id:
        raise HTTPException(status_code=400, detail="Kurum bilgisi bulunamadı")
    return UUID(org_id)


def _audit(db: AsyncSession, org_id: UUID, user: User, action: str, details: dict) -> None:
    db.add(AuditLog(organization_id=org_id, user_id=user.id, action=action, details=details))


MASKED_PHONE = "__masked__"


def _normalize_phone(value: Optional[str], allow_masked: bool = False) -> Optional[str]:
    if value is None or not str(value).strip():
        return None
    if "*" in str(value):
        # The staff member saw the number masked ("0532 *** ** 12") and sent it back unchanged.
        if allow_masked:
            return MASKED_PHONE
        raise ValueError("Telefon numarasını tam yazın")
    digits = re.sub(r"\D", "", str(value))
    if len(digits) < 10 or len(digits) > 15:
        raise ValueError("Telefon numarası 10-15 rakam olmalıdır")
    return digits


def _ensure_can_see(user: User, donor: Donor) -> None:
    """Staff without donors.view_all reach only the donors they represent (others look like they don't exist)."""
    if donor.assigned_user_id != user.id and not has_capability(user, "donors.view_all"):
        raise HTTPException(status_code=404, detail="Bağışçı bulunamadı")


async def _get_donor(db: AsyncSession, org_id: UUID, donor_id: UUID) -> Donor:
    donor = (await db.execute(
        select(Donor).where(Donor.id == donor_id, Donor.organization_id == org_id)
    )).scalar_one_or_none()
    if not donor:
        raise HTTPException(status_code=404, detail="Bağışçı bulunamadı")
    return donor


async def _ensure_staff(db: AsyncSession, org_id: UUID, user_id: UUID) -> User:
    user = (await db.execute(
        select(User).where(User.id == user_id, User.organization_id == org_id, User.is_active.is_(True))
    )).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Personel bulunamadı veya pasif")
    return user


def _local_date_bounds(start: Optional[date], end: Optional[date]):
    """Convert local (Istanbul) calendar dates into UTC instants."""
    lower = datetime.combine(start, time.min, TZ) if start else None
    upper = datetime.combine(end + timedelta(days=1), time.min, TZ) if end else None
    return lower, upper


def _donor_summary(donor: Donor, staff_names: dict, viewer: Optional[User] = None) -> dict:
    return {
        "id": str(donor.id),
        "donor_type": donor.donor_type.value if hasattr(donor.donor_type, "value") else donor.donor_type,
        "first_name": donor.first_name,
        "last_name": donor.last_name,
        "company_name": donor.company_name,
        "full_name": donor.full_name,
        "email": donor.email,
        "phone": mask_phone(donor.phone, viewer) if viewer else donor.phone,
        "city": donor.city,
        "country": donor.country,
        "total_donations": donor.total_donations or 0,
        "total_donated_cents": donor.total_donated_cents or 0,
        "last_donation_at": donor.last_donation_at,
        "assigned_user_id": str(donor.assigned_user_id) if donor.assigned_user_id else None,
        "assigned_user_name": staff_names.get(donor.assigned_user_id),
        "allow_sms": bool(donor.allow_sms),
        "allow_email": bool(donor.allow_email),
        "sms_opt_out": bool(donor.sms_opt_out),
        "email_opt_out": bool(donor.email_opt_out),
        "tags": donor.tags or [],
        "created_at": donor.created_at,
        "external_ref": donor.external_ref,
        "membership_type": donor.membership_type,
        "referral_source": donor.referral_source,
        "rating": donor.rating,
        "district": donor.district,
        "staff_user_id": str(donor.staff_user_id) if donor.staff_user_id else None,
        "staff_user_name": staff_names.get(donor.staff_user_id),
        "has_tc": bool(donor.tc_no),
    }


async def _staff_names(db: AsyncSession, org_id: UUID) -> dict:
    rows = (await db.execute(
        select(User.id, User.first_name, User.last_name).where(User.organization_id == org_id)
    )).all()
    return {r[0]: f"{r[1]} {r[2]}".strip() for r in rows}


# --- Donors -----------------------------------------------------------------

class DonorFilter(BaseModel):
    """Donor list filters: the search box, the advanced panel and STK PRO style per-column filters."""
    q: Optional[str] = Field(default=None, max_length=100)
    assigned: Optional[str] = None  # 'me', 'none' or a staff id
    staff: Optional[str] = None  # 'none' or a staff id ("Personel")
    region: Optional[Literal["yurtici", "yurtdisi"]] = None
    donor_type: Optional[Literal["individual", "corporate"]] = None
    has_donation: Optional[bool] = None
    allow_sms: Optional[bool] = None
    allow_email: Optional[bool] = None
    sms_opt_out: Optional[bool] = None
    email_opt_out: Optional[bool] = None
    min_total_cents: Optional[int] = Field(default=None, ge=0)
    max_total_cents: Optional[int] = Field(default=None, ge=0)
    last_donation_start: Optional[date] = None
    last_donation_end: Optional[date] = None
    created_start: Optional[date] = None
    created_end: Optional[date] = None
    tag: Optional[str] = Field(default=None, max_length=40)
    no: Optional[str] = Field(default=None, max_length=64)
    name: Optional[str] = Field(default=None, max_length=100)
    phone: Optional[str] = Field(default=None, max_length=30)
    email: Optional[str] = Field(default=None, max_length=100)
    tc: Optional[str] = Field(default=None, max_length=11)
    city: Optional[str] = Field(default=None, max_length=100)
    membership_type: Optional[str] = Field(default=None, max_length=60)
    referral_source: Optional[str] = Field(default=None, max_length=100)


def donor_filter_query(
    q: Annotated[Optional[str], Query(max_length=100)] = None,
    assigned: Annotated[Optional[str], Query(description="'me', 'none' veya personel id")] = None,
    staff: Annotated[Optional[str], Query(description="'none' veya personel id")] = None,
    region: Optional[Literal["yurtici", "yurtdisi"]] = None,
    donor_type: Optional[Literal["individual", "corporate"]] = None,
    has_donation: Optional[bool] = None,
    allow_sms: Optional[bool] = None,
    allow_email: Optional[bool] = None,
    sms_opt_out: Optional[bool] = None,
    email_opt_out: Optional[bool] = None,
    min_total_cents: Annotated[Optional[int], Query(ge=0)] = None,
    max_total_cents: Annotated[Optional[int], Query(ge=0)] = None,
    last_donation_start: Optional[date] = None,
    last_donation_end: Optional[date] = None,
    created_start: Optional[date] = None,
    created_end: Optional[date] = None,
    tag: Annotated[Optional[str], Query(max_length=40)] = None,
    no: Annotated[Optional[str], Query(max_length=64)] = None,
    name: Annotated[Optional[str], Query(max_length=100)] = None,
    phone: Annotated[Optional[str], Query(max_length=30)] = None,
    email: Annotated[Optional[str], Query(max_length=100)] = None,
    tc: Annotated[Optional[str], Query(max_length=11)] = None,
    city: Annotated[Optional[str], Query(max_length=100)] = None,
    membership_type: Annotated[Optional[str], Query(max_length=60)] = None,
    referral_source: Annotated[Optional[str], Query(max_length=100)] = None,
) -> DonorFilter:
    return DonorFilter(**{k: v for k, v in locals().items()})


def _staff_condition(column, value: str, current_user: User):
    if value == "me":
        return column == current_user.id
    if value == "none":
        return column.is_(None)
    try:
        return column == UUID(value)
    except ValueError:
        raise HTTPException(status_code=422, detail="Geçersiz personel filtresi")


def _donor_conditions(org_id: UUID, current_user: User, f: DonorFilter) -> list:
    conditions = [Donor.organization_id == org_id]
    if f.q:
        like = f"%{f.q.strip()}%"
        digits = re.sub(r"\D", "", f.q)
        search = [
            Donor.first_name.ilike(like), Donor.last_name.ilike(like), Donor.company_name.ilike(like),
            Donor.email.ilike(like), Donor.city.ilike(like), Donor.external_ref.ilike(like),
            (Donor.first_name + " " + func.coalesce(Donor.last_name, "")).ilike(like),
        ]
        if len(digits) >= 4:
            search.append(Donor.phone.ilike(f"%{digits}%"))
        conditions.append(or_(*search))
    if f.name and f.name.strip():
        like = f"%{f.name.strip()}%"
        conditions.append(or_(
            (Donor.first_name + " " + func.coalesce(Donor.last_name, "")).ilike(like), Donor.company_name.ilike(like),
        ))
    if f.no and f.no.strip():
        conditions.append(Donor.external_ref.ilike(f"{f.no.strip()}%"))
    if f.phone:
        digits = re.sub(r"\D", "", f.phone)
        if digits:
            conditions.append(or_(Donor.phone.ilike(f"%{digits}%"), Donor.phone2.ilike(f"%{digits}%")))
    if f.email and f.email.strip():
        conditions.append(Donor.email.ilike(f"%{f.email.strip()}%"))
    if f.tc and f.tc.strip():
        conditions.append(Donor.tc_no.ilike(f"{f.tc.strip()}%"))
    if f.city and f.city.strip():
        conditions.append(Donor.city.ilike(f"%{f.city.strip()}%"))
    if f.membership_type:
        conditions.append(Donor.membership_type.is_(None) if f.membership_type == "none" else Donor.membership_type == f.membership_type)
    if f.referral_source:
        conditions.append(Donor.referral_source.is_(None) if f.referral_source == "none" else Donor.referral_source == f.referral_source)
    if f.tag and f.tag.strip():
        conditions.append(Donor.tags.contains([f.tag.strip()]))
    if not has_capability(current_user, "donors.view_all"):
        conditions.append(Donor.assigned_user_id == current_user.id)  # only donors this staff member represents
    if f.assigned:
        conditions.append(_staff_condition(Donor.assigned_user_id, f.assigned, current_user))
    if f.staff:
        conditions.append(_staff_condition(Donor.staff_user_id, f.staff, current_user))
    country = func.lower(func.coalesce(Donor.country, "türkiye"))
    if f.region == "yurtici":
        conditions.append(country.in_(HOME_COUNTRIES))
    elif f.region == "yurtdisi":
        conditions.append(country.notin_(HOME_COUNTRIES))
    if f.donor_type:
        conditions.append(Donor.donor_type == DonorType(f.donor_type))
    if f.has_donation is True:
        conditions.append(Donor.total_donations > 0)
    elif f.has_donation is False:
        conditions.append(func.coalesce(Donor.total_donations, 0) == 0)
    if f.allow_sms is not None:
        conditions.append(Donor.allow_sms.is_(f.allow_sms))
    if f.allow_email is not None:
        conditions.append(Donor.allow_email.is_(f.allow_email))
    if f.sms_opt_out is not None:
        conditions.append(Donor.sms_opt_out.is_(f.sms_opt_out))
    if f.email_opt_out is not None:
        conditions.append(Donor.email_opt_out.is_(f.email_opt_out))
    if f.min_total_cents is not None:
        conditions.append(func.coalesce(Donor.total_donated_cents, 0) >= f.min_total_cents)
    if f.max_total_cents is not None:
        conditions.append(func.coalesce(Donor.total_donated_cents, 0) <= f.max_total_cents)
    d_lower, d_upper = _local_date_bounds(f.last_donation_start, f.last_donation_end)
    if d_lower:
        conditions.append(Donor.last_donation_at >= d_lower)
    if d_upper:
        conditions.append(Donor.last_donation_at < d_upper)
    c_lower, c_upper = _local_date_bounds(f.created_start, f.created_end)
    if c_lower:
        conditions.append(Donor.created_at >= c_lower)
    if c_upper:
        conditions.append(Donor.created_at < c_upper)
    return conditions


@router.get("/donors")
async def list_donors(
    request: Request,
    filters: DonorFilter = Depends(donor_filter_query),
    sort: Literal["name", "recent", "total", "created", "no"] = "recent",
    direction: Literal["asc", "desc"] = "desc",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    org_id = _org_id(request)
    conditions = _donor_conditions(org_id, current_user, filters)
    total = (await db.execute(select(func.count(Donor.id)).where(*conditions))).scalar_one()
    desc = direction == "desc"
    order = {
        "name": (Donor.first_name.desc(), Donor.last_name.desc()) if desc else (Donor.first_name.asc(), Donor.last_name.asc()),
        "recent": (Donor.last_donation_at.desc().nullslast(), Donor.created_at.desc()) if desc
        else (Donor.last_donation_at.asc().nullslast(), Donor.created_at.asc()),
        "total": (Donor.total_donated_cents.desc().nullslast(),) if desc else (Donor.total_donated_cents.asc().nullsfirst(),),
        "created": (Donor.created_at.desc(),) if desc else (Donor.created_at.asc(),),
        # STK PRO numbers are digits: order by length first so 9 < 10.
        "no": (func.length(Donor.external_ref).desc().nullslast(), Donor.external_ref.desc(), Donor.created_at.desc()) if desc
        else (func.length(Donor.external_ref).asc().nullslast(), Donor.external_ref.asc(), Donor.created_at.asc()),
    }[sort]
    rows = (await db.execute(
        select(Donor).where(*conditions).order_by(*order).offset((page - 1) * page_size).limit(page_size)
    )).scalars().all()
    names = await _staff_names(db, org_id)
    return {"total": total, "page": page, "page_size": page_size, "items": [_donor_summary(d, names, current_user) for d in rows]}


class DonorIn(BaseModel):
    donor_type: Literal["individual", "corporate"] = "individual"
    first_name: str = Field(min_length=1, max_length=100)
    last_name: Optional[str] = Field(default=None, max_length=100)
    company_name: Optional[str] = Field(default=None, max_length=200)
    email: Optional[EmailStr] = None
    phone: Optional[str] = None
    address: Optional[str] = Field(default=None, max_length=1000)
    city: Optional[str] = Field(default=None, max_length=100)
    country: Optional[str] = Field(default="Türkiye", max_length=100)
    tc_no: Optional[str] = Field(default=None, pattern=r"^\d{11}$")
    tax_number: Optional[str] = Field(default=None, max_length=20)
    tags: List[str] = Field(default_factory=list, max_length=20)
    allow_sms: bool = False
    allow_email: bool = False
    sms_opt_out: bool = False
    email_opt_out: bool = False
    assigned_user_id: Optional[UUID] = None
    # STK PRO donor form
    membership_type: Optional[str] = Field(default=None, max_length=60)
    blood_group: Optional[Literal["0+", "0-", "A+", "A-", "B+", "B-", "AB+", "AB-"]] = None
    gender: Optional[Literal["erkek", "kadin"]] = None
    occupation: Optional[str] = Field(default=None, max_length=100)
    rating: Optional[str] = Field(default=None, max_length=60)
    referral_source: Optional[str] = Field(default=None, max_length=100)
    birth_date: Optional[date] = None
    district: Optional[str] = Field(default=None, max_length=100)
    neighbourhood: Optional[str] = Field(default=None, max_length=150)
    phone_code: Optional[str] = Field(default=None, pattern=r"^\d{1,4}$")
    phone2: Optional[str] = None
    phone2_code: Optional[str] = Field(default=None, pattern=r"^\d{1,4}$")
    staff_user_id: Optional[UUID] = None

    @field_validator("phone", mode="before")
    @classmethod
    def check_phone(cls, value):
        return _normalize_phone(value, allow_masked=True)

    @field_validator("phone2", mode="before")
    @classmethod
    def check_phone2(cls, value):
        return _normalize_phone(value, allow_masked=True)

    @field_validator("membership_type", "occupation", "rating", "referral_source", "district", "neighbourhood",
                     "blood_group", "gender", "phone_code", "phone2_code", "birth_date", mode="before")
    @classmethod
    def blank_to_none(cls, value):
        if isinstance(value, str):
            value = sanitize_public_text(value.strip()) if value.strip() else None
        return value or None

    @field_validator("first_name", "last_name", "company_name", "address", "city", "country", mode="before")
    @classmethod
    def clean(cls, value):
        return sanitize_public_text(value) if value else value

    @field_validator("tc_no", "tax_number", mode="before")
    @classmethod
    def empty_ids(cls, value):
        return value or None

    @model_validator(mode="after")
    def corporate_name(self):
        if self.donor_type == "corporate" and not self.company_name:
            raise ValueError("Kurumsal bağışçı için kurum adı zorunludur")
        return self


class DonorUpdate(DonorIn):
    assigned_user_id: Optional[UUID] = None
    clear_assignment: bool = False


async def _ensure_no_duplicate(db: AsyncSession, org_id: UUID, email: Optional[str], phone: Optional[str],
                               exclude_id: Optional[UUID] = None) -> None:
    checks = []
    if email:
        checks.append(func.lower(Donor.email) == email.lower())
    if phone:
        checks.append(Donor.phone == phone)
    if not checks:
        return
    query = select(Donor.id, Donor.first_name, Donor.last_name).where(Donor.organization_id == org_id, or_(*checks))
    if exclude_id:
        query = query.where(Donor.id != exclude_id)
    existing = (await db.execute(query)).first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail={"code": "duplicate_donor", "donor_id": str(existing[0]),
                    "message": f"Bu e-posta veya telefon {existing[1]} {existing[2] or ''} kaydında kullanılıyor"},
        )


@router.post("/donors", status_code=status.HTTP_201_CREATED)
async def create_donor(request: Request, payload: DonorIn, db: AsyncSession = Depends(get_db),
                       current_user: User = Depends(get_current_user)):
    org_id = _org_id(request)
    ensure_capability(current_user, "donors.create", "Bağışçı ekleme yetkiniz yok")
    if MASKED_PHONE in (payload.phone, payload.phone2):
        raise HTTPException(status_code=422, detail="Telefon numarasını tam yazın")
    await _ensure_no_duplicate(db, org_id, payload.email, payload.phone)
    if payload.assigned_user_id:
        await _ensure_staff(db, org_id, payload.assigned_user_id)
    if payload.staff_user_id:
        await _ensure_staff(db, org_id, payload.staff_user_id)
    data = payload.model_dump()
    data["staff_user_id"] = payload.staff_user_id or current_user.id  # "Personel": who registered the donor
    data["donor_type"] = DonorType(data["donor_type"])
    data["email"] = str(payload.email) if payload.email else None
    donor = Donor(organization_id=org_id, total_donations=0, total_donated_cents=0, **data)
    db.add(donor)
    await db.flush()
    if not has_capability(current_user, "donors.view_all") and not donor.assigned_user_id:
        donor.assigned_user_id = current_user.id  # otherwise its creator could not open the new card
    _audit(db, org_id, current_user, "bagisci_olustur", {"donor_id": str(donor.id)})
    from app.services.webhooks import queue_webhook

    await queue_webhook(db, org_id, "donor.created", "donor", donor.id, {"donor_id": str(donor.id)})
    await db.commit()
    return _donor_summary(donor, {}, current_user)


@router.get("/donors/{donor_id}")
async def get_donor_card(request: Request, donor_id: UUID, db: AsyncSession = Depends(get_db),
                         current_user: User = Depends(get_current_user)):
    """Bağışçı kartı: kimlik, iletişim, temsilci, tüm bağışlar, notlar ve yıllık özet."""
    org_id = _org_id(request)
    donor = await _get_donor(db, org_id, donor_id)
    _ensure_can_see(current_user, donor)
    names = await _staff_names(db, org_id)
    donations = (await db.execute(
        select(Donation).options(selectinload(Donation.campaign))
        .where(Donation.organization_id == org_id, Donation.donor_id == donor.id)
        .order_by(func.coalesce(Donation.paid_at, Donation.created_at).desc())
        .limit(1000)
    )).scalars().all()
    notes = (await db.execute(
        select(DonorNote).options(selectinload(DonorNote.author))
        .where(DonorNote.donor_id == donor.id).order_by(DonorNote.created_at.desc()).limit(200)
    )).scalars().all() if has_capability(current_user, "donors.notes_view") else []

    by_year: dict[int, dict] = {}
    for d in donations:
        if d.status != DonationStatus.CONFIRMED:
            continue
        year = (d.paid_at or d.created_at).astimezone(TZ).year
        bucket = by_year.setdefault(year, {"year": year, "count": 0, "totals": {}})
        bucket["count"] += 1
        bucket["totals"][d.currency or "TRY"] = bucket["totals"].get(d.currency or "TRY", 0) + d.amount_cents

    intents = await donation_intents(db, donations)
    card = _donor_summary(donor, names, current_user)
    card.update({
        "address": donor.address,
        "tc_no_masked": f"{donor.tc_no[:3]}*****{donor.tc_no[-2:]}" if donor.tc_no else None,
        "tax_number": donor.tax_number,
        "occupation": donor.occupation,
        "blood_group": donor.blood_group,
        "gender": donor.gender,
        "birth_date": donor.birth_date,
        "neighbourhood": donor.neighbourhood,
        "phone_code": donor.phone_code,
        "phone2": mask_phone(donor.phone2, current_user) if donor.phone2 else None,
        "phone2_code": donor.phone2_code,
        "donations": [{**_donation_row(d, names), "intent": intents.get(d.id)} for d in donations],
        "notes": [
            {"id": str(n.id), "content": n.content, "created_at": n.created_at,
             "author": f"{n.author.first_name} {n.author.last_name}" if n.author else None}
            for n in notes
        ],
        "yearly": sorted(by_year.values(), key=lambda b: b["year"], reverse=True),
    })
    card.update(await _donor_card_extras(db, org_id, donor, names))
    return card


ACTION_LABELS = {
    "bagisci_olustur": "Bağışçı oluşturuldu",
    "bagisci_guncelle": "Bağışçı güncellendi",
    "bagisci_toplu_guncelle": "Toplu güncelleme",
    "bagisci_not_ekle": "Görüşme notu eklendi",
    "bagisci_birlestir": "Mükerrer kayıt birleştirildi",
    "bagisci_sms": "SMS gönderildi",
    "makbuz_iptal": "Makbuz iptal edildi",
    "makbuz_eslesme_sil": "Makbuz ve eşleştirme silindi",
    "makbuz_kalici_sil": "İptal edilmiş makbuz kalıcı silindi",
    "makbuz_tasi": "Makbuz başka karta taşındı",
    "makbuz_tasindi": "Makbuz bu karta taşındı",
}
FIELD_LABELS = {
    "first_name": "Ad", "last_name": "Soyad", "company_name": "Kurum adı", "phone": "Cep telefonu", "phone2": "Telefon",
    "email": "E-posta", "address": "Adres", "city": "İl", "district": "İlçe", "neighbourhood": "Mahalle",
    "country": "Ülke", "tax_number": "Vergi no", "tc_no": "T.C. kimlik", "tags": "Etiketler", "allow_sms": "SMS izni",
    "allow_email": "E-posta izni", "sms_opt_out": "SMS istemiyor", "email_opt_out": "E-posta istemiyor", "donor_type": "Üyelik türü", "assigned_user_id": "Temsilci",
    "staff_user_id": "Personel", "membership_type": "Üyelik tipi", "referral_source": "Referans", "rating": "Değerlendirme",
    "occupation": "Meslek", "gender": "Cinsiyet", "blood_group": "Kan grubu", "birth_date": "Doğum tarihi",
    "phone_code": "Cep kodu", "phone2_code": "Telefon kodu",
}


async def _donor_card_extras(db: AsyncSession, org_id: UUID, donor: Donor, names: dict) -> dict:
    """STK PRO card tabs: Kurban, Sponsorluk and Su Kuyusu donations, plus the record's change history."""
    from app.models.kurban import KurbanShare
    from app.models.sponsorship import Pledge, WellShare
    from app.models.water_well import WaterWell

    shares = (await db.execute(
        select(KurbanShare).options(selectinload(KurbanShare.animal), selectinload(KurbanShare.campaign),
                                    selectinload(KurbanShare.donation))
        .where(KurbanShare.organization_id == org_id, KurbanShare.donor_id == donor.id)
        .order_by(KurbanShare.created_at.desc()).limit(500)
    )).scalars().all()
    pledges = (await db.execute(
        select(Pledge).options(selectinload(Pledge.installments), selectinload(Pledge.beneficiary))
        .where(Pledge.organization_id == org_id, Pledge.donor_id == donor.id).order_by(Pledge.created_at.desc())
    )).scalars().all()
    well_shares = (await db.execute(
        select(WellShare, WaterWell.name).join(WaterWell, WaterWell.id == WellShare.water_well_id)
        .where(WellShare.organization_id == org_id, WellShare.donor_id == donor.id).order_by(WellShare.created_at.desc())
    )).all()
    own_wells = (await db.execute(
        select(WaterWell).where(WaterWell.organization_id == org_id, WaterWell.donor_id == donor.id)
    )).scalars().all()
    logs = (await db.execute(
        select(AuditLog).where(AuditLog.organization_id == org_id, AuditLog.details["donor_id"].as_string() == str(donor.id))
        .order_by(AuditLog.created_at.desc()).limit(100)
    )).scalars().all()

    def pledge_row(p):
        paid = [i for i in p.installments if i.status == "paid"]
        return {
            "id": str(p.id), "kind": p.kind, "title": p.title or (f"{p.beneficiary.first_name} {p.beneficiary.last_name or ''}".strip() if p.beneficiary else None),
            "installment_amount_cents": p.installment_amount_cents, "currency": p.currency,
            "installment_count": p.installment_count, "paid_count": len(paid), "status": p.status,
            "start_date": p.start_date,
        }

    def history_row(log):
        changed = (log.details or {}).get("changed") or {}
        return {
            "id": str(log.id), "action": ACTION_LABELS.get(log.action, log.action),
            "fields": [FIELD_LABELS.get(k, k) for k in changed] if isinstance(changed, dict) else [],
            "user": names.get(log.user_id), "created_at": log.created_at,
        }

    return {
        "kurban_shares": [{
            "id": str(sh.id), "campaign": sh.campaign.title if sh.campaign else None,
            "animal_number": sh.animal.animal_number if sh.animal else None, "share_number": sh.share_number,
            "kurban_type": sh.kurban_type, "status": sh.status.value if hasattr(sh.status, "value") else sh.status,
            "on_behalf_of": sh.on_behalf_of, "receipt_number": sh.donation.receipt_number if sh.donation else None,
            "created_at": sh.created_at,
        } for sh in shares],
        "sponsorships": [pledge_row(p) for p in pledges if p.kind != "water_well"],
        "water_wells": [pledge_row(p) for p in pledges if p.kind == "water_well"] + [{
            "id": str(ws.id), "kind": "well_share", "title": name, "share_count": ws.share_count,
            "on_behalf_of": ws.on_behalf_of, "created_at": ws.created_at,
        } for ws, name in well_shares] + [{
            "id": str(w.id), "kind": "well", "title": w.name, "created_at": w.created_at,
        } for w in own_wells],
        "history": [history_row(log) for log in logs],
    }


@router.get("/representatives")
async def representatives(request: Request, db: AsyncSession = Depends(get_db),
                          current_user: User = Depends(get_current_user)):
    """STK PRO "Temsilciler": staff who represent donors, with how many donors and how much they gave."""
    org_id = _org_id(request)
    stats = {r[0]: (r[1], int(r[2] or 0)) for r in (await db.execute(
        select(Donor.assigned_user_id, func.count(Donor.id), func.sum(Donor.total_donated_cents))
        .where(Donor.organization_id == org_id, Donor.assigned_user_id.isnot(None)).group_by(Donor.assigned_user_id)
    )).all()}
    users = (await db.execute(select(User).where(User.organization_id == org_id).order_by(User.first_name))).scalars().all()
    return [{
        "id": str(u.id), "name": f"{u.first_name} {u.last_name}".strip(), "email": u.email, "is_active": bool(u.is_active),
        "donor_count": stats.get(u.id, (0, 0))[0], "total_donated_cents": stats.get(u.id, (0, 0))[1],
    } for u in users if u.is_active or u.id in stats]


@router.get("/donors-options")
async def donor_options(request: Request, db: AsyncSession = Depends(get_db),
                        current_user: User = Depends(get_current_user)):
    """Values already in use for the free-choice donor fields, for the form suggestions and column filters."""
    org_id = _org_id(request)
    out = {}
    for key, column in (("membership_type", Donor.membership_type), ("referral_source", Donor.referral_source),
                        ("rating", Donor.rating), ("occupation", Donor.occupation)):
        rows = (await db.execute(
            select(column, func.count()).where(Donor.organization_id == org_id, column.isnot(None))
            .group_by(column).order_by(func.count().desc()).limit(60)
        )).all()
        out[key] = [r[0] for r in rows]
    return out


@router.put("/donors/{donor_id}")
async def update_donor(request: Request, donor_id: UUID, payload: DonorUpdate, db: AsyncSession = Depends(get_db),
                       current_user: User = Depends(get_current_user)):
    org_id = _org_id(request)
    donor = await _get_donor(db, org_id, donor_id)
    ensure_capability(current_user, "donors.update", "Bağışçı güncelleme yetkiniz yok")
    if donor.assigned_user_id != current_user.id:
        ensure_capability(current_user, "donors.update_all", "Yalnız temsilcisi olduğunuz bağışçıları güncelleyebilirsiniz")
    phone_given = "phone" in payload.model_fields_set and payload.phone != MASKED_PHONE
    await _ensure_no_duplicate(db, org_id, payload.email, payload.phone if phone_given else None, exclude_id=donor.id)
    changes = {}
    if "staff_user_id" in payload.model_fields_set and payload.staff_user_id and payload.staff_user_id != donor.staff_user_id:
        await _ensure_staff(db, org_id, payload.staff_user_id)
    for key in ("first_name", "last_name", "company_name", "phone", "address", "city", "country", "tax_number", "tags",
                "allow_sms", "allow_email", "sms_opt_out", "email_opt_out", *PROFILE_FIELDS):
        if key not in payload.model_fields_set or (key == "phone" and not phone_given):
            continue  # not sent (or sent back masked): keep the stored value
        if key == "phone2" and payload.phone2 == MASKED_PHONE:
            continue
        value = getattr(payload, key)
        if getattr(donor, key) != value:
            changes[key] = True
            setattr(donor, key, value)
    email = str(payload.email) if payload.email else None
    if "email" in payload.model_fields_set and donor.email != email:
        changes["email"] = True
        donor.email = email
    if payload.tc_no and payload.tc_no != donor.tc_no:
        changes["tc_no"] = True
        donor.tc_no = payload.tc_no
    donor_type = DonorType(payload.donor_type)
    if donor.donor_type != donor_type:
        changes["donor_type"] = True
        donor.donor_type = donor_type
    if payload.clear_assignment:
        if donor.assigned_user_id:
            changes["assigned_user_id"] = {"old": str(donor.assigned_user_id), "new": None}
        donor.assigned_user_id = None
    elif payload.assigned_user_id and payload.assigned_user_id != donor.assigned_user_id:
        await _ensure_staff(db, org_id, payload.assigned_user_id)
        changes["assigned_user_id"] = {
            "old": str(donor.assigned_user_id) if donor.assigned_user_id else None,
            "new": str(payload.assigned_user_id),
        }
        donor.assigned_user_id = payload.assigned_user_id
    _audit(db, org_id, current_user, "bagisci_guncelle", {"donor_id": str(donor.id), "changed": changes})
    await db.commit()
    return _donor_summary(donor, await _staff_names(db, org_id), current_user)


@router.delete("/donors/{donor_id}")
async def delete_donor(request: Request, donor_id: UUID, db: AsyncSession = Depends(get_db),
                       current_user: User = Depends(get_current_user), with_cancelled_receipts: bool = False):
    """Bağışı ve üyeliği bulunmayan hatalı/test bağışçı kaydını KVKK kapsamında siler.

    Kartı yalnız iptal edilmiş makbuz tutuyorsa 409 ``cancelled_receipts`` döner; makbuz iptal yetkilisi onaylayınca
    ``with_cancelled_receipts`` ile makbuzlar da kalıcı silinir.
    """
    org_id = _org_id(request)
    donor = await _get_donor(db, org_id, donor_id)
    ensure_capability(current_user, "donors.delete", "Bağışçı silme yetkiniz yok")
    if donor.assigned_user_id != current_user.id:
        ensure_capability(current_user, "donors.update_all", "Yalnız temsilcisi olduğunuz bağışçıları silebilirsiniz")
    cancelled: list = []
    for model, what, counts in _donor_delete_blockers():
        if what == CANCELLED_RECEIPT:
            cancelled = list((await db.execute(select(model.id).where(model.donor_id == donor.id, *counts))).scalars())
        elif (await db.execute(select(model.id).where(model.donor_id == donor.id, *counts).limit(1))).first():
            raise HTTPException(status_code=409, detail=f"Bu bağışçının {what} var; kart silinemez. "
                                                        "Mükerrer kartsa “Birleştir” ile asıl karta taşıyın")
    can_purge = has_capability(current_user, "receipts.cancel")
    if cancelled and not (with_cancelled_receipts and can_purge):
        raise HTTPException(status_code=409, detail={
            "code": "cancelled_receipts", "count": len(cancelled), "can_purge": can_purge,
            "message": f"Bu kartta {len(cancelled)} iptal edilmiş makbuz var; " + (
                "silmek için onay verin" if can_purge else "silmek için makbuz iptal yetkiniz yok")})
    if cancelled:
        try:
            gone: set = set()
            for donation_id in cancelled:
                if donation_id not in gone:
                    gone.update(await _purge_receipt(db, org_id, donation_id, current_user, only_donor_id=donor_id))
        except HTTPException:
            await db.rollback()  # all or nothing: receipts already removed in this loop come back
            raise
    _audit(db, org_id, current_user, "bagisci_sil", {"donor_id": str(donor.id), "full_name": donor.full_name})
    await _purge_donor_rows(db, [donor.id])
    await db.delete(donor)
    await db.commit()
    return {"deleted": True}


CANCELLED_RECEIPT = "iptal edilmiş makbuz kaydı"
# Bulk delete offers to remove cancelled receipts too, but never for a mass selection.
CONFIRMABLE_CARDS = 50


# A bank may still confirm a payment that looked failed; only older attempts may go with the card.
DEAD_ORDER_AGE = timedelta(days=7)


def _dead_order():
    """A failed online payment that never became money: it may be deleted together with its donor."""
    from app.models.automation import BankTransaction, PaymentRefund
    from app.models.payment import PaymentOrder, PaymentOrderItem, PaymentOrderStatus
    from app.models.subscription import Subscription

    return and_(
        PaymentOrder.status.in_([PaymentOrderStatus.FAILED, PaymentOrderStatus.CANCELLED]),
        func.coalesce(PaymentOrder.updated_at, PaymentOrder.created_at) < datetime.now(timezone.utc) - DEAD_ORDER_AGE,
        ~select(Donation.id).join(PaymentOrderItem, PaymentOrderItem.id == Donation.payment_order_item_id)
        .where(PaymentOrderItem.order_id == PaymentOrder.id).exists(),
        ~select(BankTransaction.id).where(BankTransaction.payment_order_id == PaymentOrder.id).exists(),
        ~select(PaymentRefund.id).where(PaymentRefund.payment_order_id == PaymentOrder.id).exists(),
        ~select(Subscription.id).where(Subscription.source_order_id == PaymentOrder.id).exists(),
    )


def _donor_delete_blockers() -> list:
    """Records that keep a donor card: money, membership or a commitment. Their rows must stay.

    Each entry: model, how to call it, extra conditions a row must meet to count.
    """
    from app.models.kurban import KurbanShare
    from app.models.membership import Member
    from app.models.payment import PaymentOrder
    from app.models.sponsorship import Pledge, WellShare
    from app.models.student_sponsorship import StudentSponsorship
    from app.models.subscription import Subscription
    from app.models.water_well import WaterWell

    return [
        (Donation, "makbuz kaydı", (Donation.status != DonationStatus.CANCELLED,)),
        (Donation, CANCELLED_RECEIPT, (Donation.status == DonationStatus.CANCELLED,)), (Member, "üyelik kaydı", ()),
        (PaymentOrder, "online ödeme denemesi", (not_(_dead_order()),)),
        (Subscription, "düzenli bağış talimatı", ()), (Pledge, "taahhüt kaydı", ()),
        (KurbanShare, "kurban hissesi", ()), (WellShare, "su kuyusu hissesi", ()), (WaterWell, "su kuyusu kaydı", ()),
        (StudentSponsorship, "öğrenci sponsorluğu", ()),
    ]


async def _purge_donor_rows(db: AsyncSession, donor_ids: list) -> None:
    """The card's own notes, consents and failed payment attempts go with it (KVKK erasure); the database clears other links."""
    from sqlalchemy import delete as sql_delete

    from app.models.automation import ConsentRecord
    from app.models.payment import PaymentAttempt, PaymentOrder, PaymentOrderItem

    for model in (DonorNote, ConsentRecord):
        await db.execute(sql_delete(model).where(model.donor_id.in_(donor_ids)))
    # Locked, so a late bank answer cannot turn one into a payment while it is being deleted.
    order_ids = (await db.execute(select(PaymentOrder.id).where(
        PaymentOrder.donor_id.in_(donor_ids), _dead_order()).with_for_update())).scalars().all()
    if order_ids:
        for model in (PaymentAttempt, PaymentOrderItem):
            await db.execute(sql_delete(model).where(model.order_id.in_(order_ids)))
        await db.execute(sql_delete(PaymentOrder).where(PaymentOrder.id.in_(order_ids)))


class DonorBulkUpdate(BaseModel):
    """Fields "Toplu Güncelle" may set; unset fields are left alone."""
    membership_type: Optional[str] = Field(default=None, max_length=60)
    referral_source: Optional[str] = Field(default=None, max_length=100)
    rating: Optional[str] = Field(default=None, max_length=60)
    city: Optional[str] = Field(default=None, max_length=100)
    assigned_user_id: Optional[UUID] = None
    staff_user_id: Optional[UUID] = None
    allow_sms: Optional[bool] = None
    allow_email: Optional[bool] = None
    sms_opt_out: Optional[bool] = None
    email_opt_out: Optional[bool] = None
    add_tag: Optional[str] = Field(default=None, max_length=40)
    remove_tag: Optional[str] = Field(default=None, max_length=40)


class DonorBulkIn(BaseModel):
    """STK PRO "Toplu İşlemler": either picked rows (ids) or every row matching the filters (select_all)."""
    action: Literal["update", "delete", "export", "phones"]
    ids: List[UUID] = Field(default_factory=list, max_length=5000)
    select_all: bool = False
    filters: DonorFilter = Field(default_factory=DonorFilter)
    update: Optional[DonorBulkUpdate] = None
    columns: List[str] = Field(default_factory=list, max_length=40)


EXPORT_COLUMNS = {
    "no": ("No", lambda d, n, u: d.external_ref or ""),
    "donor_type": ("Üyelik Türü", lambda d, n, u: "Kurumsal" if d.donor_type == DonorType.CORPORATE else "Bireysel"),
    "full_name": ("Ad Soyad", lambda d, n, u: d.full_name or ""),
    "company_name": ("Kurum Adı", lambda d, n, u: d.company_name or ""),
    "phone_code": ("Kod", lambda d, n, u: d.phone_code or "90"),
    "phone": ("Cep Telefon", lambda d, n, u: mask_phone(d.phone, u) or ""),
    "phone2": ("Diğer Telefon", lambda d, n, u: mask_phone(d.phone2, u) or ""),
    "email": ("E-posta", lambda d, n, u: d.email or ""),
    "tc_no": ("T.C. Kimlik", lambda d, n, u: (d.tc_no or "") if has_capability(u, "donors.phone") else ("*" * 11 if d.tc_no else "")),
    "created_at": ("Üyelik Tarihi", lambda d, n, u: d.created_at.astimezone(TZ).strftime("%d.%m.%Y %H:%M") if d.created_at else ""),
    "total": ("Toplam Bağış", lambda d, n, u: round((d.total_donated_cents or 0) / 100, 2)),
    "total_donations": ("Bağış Sayısı", lambda d, n, u: d.total_donations or 0),
    "last_donation_at": ("Son Bağış", lambda d, n, u: d.last_donation_at.astimezone(TZ).strftime("%d.%m.%Y") if d.last_donation_at else ""),
    "membership_type": ("Üyelik Tipi", lambda d, n, u: d.membership_type or ""),
    "referral_source": ("Referans", lambda d, n, u: d.referral_source or ""),
    "assigned": ("Temsilci", lambda d, n, u: n.get(d.assigned_user_id, "")),
    "staff": ("Personel", lambda d, n, u: n.get(d.staff_user_id, "")),
    "rating": ("Değerlendirme", lambda d, n, u: d.rating or ""),
    "occupation": ("Meslek", lambda d, n, u: d.occupation or ""),
    "gender": ("Cinsiyet", lambda d, n, u: {"erkek": "Erkek", "kadin": "Kadın"}.get(d.gender or "", "")),
    "blood_group": ("Kan Grubu", lambda d, n, u: d.blood_group or ""),
    "birth_date": ("Doğum Tarihi", lambda d, n, u: d.birth_date.strftime("%d.%m.%Y") if d.birth_date else ""),
    "country": ("Ülke", lambda d, n, u: d.country or ""),
    "city": ("İl", lambda d, n, u: d.city or ""),
    "district": ("İlçe", lambda d, n, u: d.district or ""),
    "neighbourhood": ("Mahalle", lambda d, n, u: d.neighbourhood or ""),
    "address": ("Adres", lambda d, n, u: d.address or ""),
    "tags": ("Etiketler", lambda d, n, u: ", ".join(d.tags or [])),
    "allow_sms": ("SMS İzni", lambda d, n, u: "Evet" if d.allow_sms else "Hayır"),
    "allow_email": ("E-posta İzni", lambda d, n, u: "Evet" if d.allow_email else "Hayır"),
    "sms_opt_out": ("SMS İstemiyor", lambda d, n, u: "Evet" if d.sms_opt_out else "Hayır"),
    "email_opt_out": ("E-posta İstemiyor", lambda d, n, u: "Evet" if d.email_opt_out else "Hayır"),
    "notes": ("Açıklama", lambda d, n, u: d.notes or ""),
    "call_notes": ("Görüşme Notları", lambda d, n, u: n.get(("notes", d.id), "")),
}
DEFAULT_EXPORT = ["no", "donor_type", "full_name", "phone_code", "phone", "email", "tc_no", "created_at", "total",
                  "membership_type", "referral_source", "assigned", "staff"]
BULK_LIMIT = 50_000


@router.post("/donors/bulk")
async def bulk_donors(request: Request, payload: DonorBulkIn, db: AsyncSession = Depends(get_db),
                      current_user: User = Depends(get_current_user)):
    """Toplu Güncelle / Sil / Dışa Aktar / telefon listesi, on picked rows or on every row matching the filters."""
    from app.models.membership import Member

    org_id = _org_id(request)
    if payload.select_all:
        conditions = _donor_conditions(org_id, current_user, payload.filters)
    else:
        if not payload.ids:
            raise HTTPException(status_code=422, detail="Kayıt seçin")
        conditions = _donor_conditions(org_id, current_user, DonorFilter()) + [Donor.id.in_(payload.ids)]
    count = (await db.execute(select(func.count(Donor.id)).where(*conditions))).scalar_one()
    if count > BULK_LIMIT:
        raise HTTPException(status_code=422, detail=f"Tek seferde en çok {BULK_LIMIT:,} kayıt işlenebilir; filtreyi daraltın")

    if payload.action == "export":
        ensure_capability(current_user, "donors.export", "Bağışçıları dışa aktarma yetkiniz yok")
        keys = [c for c in (payload.columns or DEFAULT_EXPORT) if c in EXPORT_COLUMNS] or DEFAULT_EXPORT
        names = await _staff_names(db, org_id)
        if "call_notes" in keys:
            ensure_capability(current_user, "donors.notes_view", "Görüşme notlarını görme yetkiniz yok")
            names = {**names}
            for donor_id, created, content in (await db.execute(
                select(DonorNote.donor_id, DonorNote.created_at, DonorNote.content)
                .where(DonorNote.donor_id.in_(select(Donor.id).where(*conditions)))
                .order_by(DonorNote.created_at))).all():
                line = f"{created.astimezone(TZ):%d.%m.%Y %H:%M} - {content}"
                key = ("notes", donor_id)
                names[key] = f"{names[key]}\n{line}" if key in names else line
        donors = (await db.execute(select(Donor).where(*conditions).order_by(Donor.created_at.desc()))).scalars().all()
        _audit(db, org_id, current_user, "bagisci_disa_aktar", {"count": len(donors), "columns": keys})
        await db.commit()
        return {
            "columns": [{"key": k, "label": EXPORT_COLUMNS[k][0]} for k in keys],
            "rows": [[EXPORT_COLUMNS[k][1](d, names, current_user) for k in keys] for d in donors],
        }

    if payload.action == "phones":
        # "SMS Listesi Oluştur" / quick SMS: numbers of donors who have not opted out.
        rows = (await db.execute(
            select(Donor.id, Donor.phone).where(*conditions, Donor.phone.isnot(None), Donor.sms_opt_out.is_(False))
        )).all()
        return {"total": count, "with_phone": len(rows), "donor_ids": [str(r[0]) for r in rows]}

    if payload.action == "delete":
        ensure_capability(current_user, "donors.delete", "Bağışçı silme yetkiniz yok")
        if not has_capability(current_user, "donors.update_all"):
            conditions.append(Donor.assigned_user_id == current_user.id)
        blocked = [(what, select(model.id).where(model.donor_id == Donor.id, *counts).exists())
                   for model, what, counts in _donor_delete_blockers()]
        ids = (await db.execute(select(Donor.id).where(*conditions, *(~has for _, has in blocked)))).scalars().all()
        reasons, cancelled_only = [], []
        if len(ids) < count:
            can_purge = has_capability(current_user, "receipts.cancel")
            # Why the rest stays; a card may be held by more than one kind of record.
            allowed = (await db.execute(select(func.count(Donor.id)).where(*conditions))).scalar_one()
            if allowed < count:
                reasons.append({"label": "temsilcisi olmadığınız bağışçı", "count": count - allowed})
            for what, has in blocked:
                held = (await db.execute(select(func.count(Donor.id)).where(*conditions, has))).scalar_one()
                if held:
                    if what == CANCELLED_RECEIPT and not can_purge:
                        what = f"{what} (silmek için “Makbuz iptal edebilsin” yetkisi gerekir)"
                    reasons.append({"label": what, "count": held})
            if can_purge and count <= CONFIRMABLE_CARDS:
                # Only cancelled receipts hold these; the client asks, then deletes them one by one.
                cancelled_only = [str(i) for i in (await db.execute(select(Donor.id).where(*conditions, *(
                    has if what == CANCELLED_RECEIPT else ~has for what, has in blocked)))).scalars()]
        if ids:
            from sqlalchemy import delete as sql_delete

            await _purge_donor_rows(db, ids)
            await db.execute(sql_delete(Donor).where(Donor.id.in_(ids)))
        _audit(db, org_id, current_user, "bagisci_toplu_sil", {"deleted": len(ids), "selected": count})
        await db.commit()
        return {"selected": count, "deleted": len(ids), "skipped": count - len(ids), "reasons": reasons,
                "cancelled_only": cancelled_only}

    # update
    ensure_capability(current_user, "donors.update", "Bağışçı güncelleme yetkiniz yok")
    if not has_capability(current_user, "donors.update_all"):
        conditions.append(Donor.assigned_user_id == current_user.id)
    upd = payload.update
    if not upd or not upd.model_fields_set:
        raise HTTPException(status_code=422, detail="Güncellenecek alan seçin")
    values = {}
    for key in ("membership_type", "referral_source", "rating", "city", "allow_sms", "allow_email", "sms_opt_out", "email_opt_out"):
        if key in upd.model_fields_set:
            value = getattr(upd, key)
            values[key] = value.strip() or None if isinstance(value, str) else value
    for key in ("assigned_user_id", "staff_user_id"):
        if key in upd.model_fields_set:
            if getattr(upd, key):
                await _ensure_staff(db, org_id, getattr(upd, key))
            values[key] = getattr(upd, key)
    from sqlalchemy import update as sql_update

    updated = 0
    if values:
        result = await db.execute(sql_update(Donor).where(*conditions).values(**values).execution_options(synchronize_session=False))
        updated = result.rowcount or 0
    if upd.add_tag or upd.remove_tag:
        donors = (await db.execute(select(Donor).where(*conditions))).scalars().all()
        for donor in donors:
            tags = list(donor.tags or [])
            if upd.add_tag and upd.add_tag.strip() and upd.add_tag.strip() not in tags:
                tags.append(upd.add_tag.strip())
            if upd.remove_tag and upd.remove_tag.strip() in tags:
                tags.remove(upd.remove_tag.strip())
            donor.tags = tags
        updated = max(updated, len(donors))
    _audit(db, org_id, current_user, "bagisci_toplu_guncelle",
           {"selected": count, "fields": sorted(upd.model_fields_set)})
    await db.commit()
    return {"selected": count, "updated": updated}


class DonorSms(BaseModel):
    message: str = Field(min_length=2, max_length=612)


@router.post("/donors/{donor_id}/sms")
async def send_donor_sms(request: Request, donor_id: UUID, payload: DonorSms, db: AsyncSession = Depends(get_db),
                         current_user: User = Depends(get_current_user)):
    org_id = _org_id(request)
    ensure_capability(current_user, "sms.send", "SMS gönderme yetkiniz yok")
    donor = await _get_donor(db, org_id, donor_id)
    _ensure_can_see(current_user, donor)
    if not donor.phone:
        raise HTTPException(status_code=409, detail="Bağışçının kayıtlı telefonu yok")
    from app.services.sms_audience import opted_out_phones
    from app.utils.phone import phone_key

    if phone_key(donor.phone) in await opted_out_phones(db, org_id):
        raise HTTPException(status_code=409, detail="Bu kişi SMS almak istemiyor.")
    from app.services.sms_service import enqueue_sms
    from app.sms import SmsError
    try:
        queued = await enqueue_sms(db, org_id, donor.phone, sanitize_public_text(payload.message) or "",
                                   donor_id=donor.id, created_by=current_user.id)
    except SmsError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    _audit(db, org_id, current_user, "bagisci_sms", {"donor_id": str(donor.id), "sms_no": queued.seq_no})
    await db.commit()
    return {"status": "queued", "seq_no": queued.seq_no}


# --- Donations --------------------------------------------------------------

def _purgeable(d: Donation) -> bool:
    return d.status == DonationStatus.CANCELLED and is_staff_receipt(d) and d.payment_order_item_id is None


def _donation_row(d: Donation, names: dict) -> dict:
    return {
        "id": str(d.id),
        "receipt_number": d.receipt_number,
        "official_receipt_no": d.official_receipt_no,
        "receipt_seq": d.receipt_seq,
        "created_type": created_type(d),
        "campaign_id": str(d.campaign_id),
        "campaign_title": d.campaign.title if d.campaign else None,
        "amount_cents": d.amount_cents,
        "currency": d.currency,
        "status": d.status.value,
        "payment_method": d.payment_method.value,
        "payment_method_label": (d.payment_details or {}).get("bank_account_label")
        or METHOD_LABELS.get(d.payment_method, d.payment_method.value),
        "receipt_group": (d.payment_details or {}).get("receipt_group"),
        "is_manual": d.payment_provider in OFFLINE_PROVIDERS,
        # May be cancelled with POST /donations/{id}/remove; staff receipts can also move to another card.
        # Paid by card on the site: cancelling it does not refund the money (see remove_receipt).
        "online": not is_staff_receipt(d),
        "removable": d.status == DonationStatus.CONFIRMED or (
            is_staff_receipt(d) and d.status == DonationStatus.PENDING),
        # POST /donations/{id}/purge (needs receipts.cancel): a cancelled staff receipt may be deleted for good.
        "purgeable": _purgeable(d),
        "movable": is_staff_receipt(d) or d.status == DonationStatus.CONFIRMED,
        "bank_matched": bool((d.payment_details or {}).get("bank_transaction_id")),
        # POST /donations/{id}/edit: campaign always, amount only on receipts no bank/card payment stands behind.
        "editable": d.status == DonationStatus.CONFIRMED or (
            is_staff_receipt(d) and d.status == DonationStatus.PENDING),
        "amount_editable": amount_editable(d),
        "source": d.payment_provider,
        "paid_at": d.paid_at or d.created_at,
        "quantity": (d.payment_details or {}).get("adet") or 1,
        "on_behalf_of": d.on_behalf_of,
        "paid_by_name": (d.payment_details or {}).get("paid_by_name"),
        "intent": None,  # filled by list views, see receipt_lines.donation_intents
        "on_behalf_of_phone": (d.payment_details or {}).get("on_behalf_of_phone"),
        "donor_message": d.donor_message,
        "transaction_id": d.transaction_id,
        "issued_by_id": str(d.issued_by_id) if d.issued_by_id else None,
        "issued_by_name": names.get(d.issued_by_id) if d.issued_by_id else None,
    }


@router.get("/donations")
async def search_donations(
    request: Request,
    start: Optional[date] = None,
    end: Optional[date] = None,
    campaign_id: Optional[UUID] = None,
    status_filter: Annotated[Optional[DonationStatus], Query(alias="status")] = None,
    payment_method: Optional[PaymentMethod] = None,
    currency: Optional[Literal["TRY", "USD", "EUR", "GBP", "SAR", "CHF"]] = None,
    min_amount_cents: Annotated[Optional[int], Query(ge=0)] = None,
    max_amount_cents: Annotated[Optional[int], Query(ge=0)] = None,
    issued_by: Annotated[Optional[str], Query(description="'online', 'pos', 'manual' veya personel id")] = None,
    assigned: Annotated[Optional[str], Query(description="Bağışçı temsilcisi: 'me' veya personel id")] = None,
    on_behalf: Optional[bool] = None,
    q: Annotated[Optional[str], Query(max_length=100)] = None,
    sort: Literal["date_desc", "date_asc", "amount_desc", "amount_asc"] = "date_desc",
    group: Annotated[bool, Query(description="Makbuz başına tek satır; kalemler 'lines' içinde (STK PRO sepet)")] = False,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=500)] = 50,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Detaylı bağış filtreleme; tarih filtreleri Türkiye saatine göredir."""
    org_id = _org_id(request)
    paid = func.coalesce(Donation.paid_at, Donation.created_at)
    conditions = [Donation.organization_id == org_id]
    if not has_capability(current_user, "receipts.view_all"):
        conditions.append(Donation.issued_by_id == current_user.id)  # only receipts this staff member wrote
    scope = list(conditions)
    lower, upper = _local_date_bounds(start, end)
    if lower:
        conditions.append(paid >= lower)
    if upper:
        conditions.append(paid < upper)
    if campaign_id:
        conditions.append(Donation.campaign_id == campaign_id)
    if status_filter:
        conditions.append(Donation.status == status_filter)
    if payment_method:
        conditions.append(Donation.payment_method == payment_method)
    if currency:
        conditions.append(Donation.currency == currency)
    if min_amount_cents is not None and not group:
        conditions.append(Donation.amount_cents >= min_amount_cents)
    if max_amount_cents is not None and not group:
        conditions.append(Donation.amount_cents <= max_amount_cents)
    if issued_by == "online":
        conditions.append(Donation.issued_by_id.is_(None))
    elif issued_by == "manual":
        conditions.append(Donation.payment_provider.in_(OFFLINE_PROVIDERS))
    elif issued_by == "pos":
        # Sanal POS / ödeme kuruluşu üzerinden gelen kartlı tahsilatlar (manuel, kumbara, aktarım hariç).
        conditions.append(Donation.payment_provider.is_not(None))
        conditions.append(Donation.payment_provider.not_in(OFFLINE_PROVIDERS | {"stkpro"}))
    elif issued_by:
        try:
            conditions.append(Donation.issued_by_id == UUID(issued_by))
        except ValueError:
            raise HTTPException(status_code=422, detail="Geçersiz personel filtresi")
    if on_behalf is True:
        conditions.append(Donation.on_behalf_of.is_not(None))
    elif on_behalf is False:
        conditions.append(Donation.on_behalf_of.is_(None))

    query = select(Donation).join(Donor, Donor.id == Donation.donor_id)
    if assigned == "me":
        conditions.append(Donor.assigned_user_id == current_user.id)
    elif assigned:
        try:
            conditions.append(Donor.assigned_user_id == UUID(assigned))
        except ValueError:
            raise HTTPException(status_code=422, detail="Geçersiz temsilci filtresi")
    if q:
        like = f"%{q.strip()}%"
        conditions.append(or_(
            Donation.receipt_number.ilike(like),
            Donation.official_receipt_no.ilike(like),
            Donation.transaction_id.ilike(like),
            Donation.on_behalf_of.ilike(like),
            Donor.first_name.ilike(like), Donor.last_name.ilike(like), Donor.company_name.ilike(like),
            Donor.email.ilike(like), Donor.phone.ilike(like),
            (Donor.first_name + " " + func.coalesce(Donor.last_name, "")).ilike(like),
        ))

    if group:
        return await _grouped_donations(db, org_id, conditions, scope, sort, page, page_size,
                                        min_amount_cents, max_amount_cents)
    filtered = query.where(*conditions)
    totals = (await db.execute(
        select(Donation.currency, func.count(Donation.id), func.coalesce(func.sum(Donation.amount_cents), 0))
        .join(Donor, Donor.id == Donation.donor_id).where(*conditions).group_by(Donation.currency)
    )).all()
    order_col = {
        "date_desc": paid.desc(),
        "date_asc": paid.asc(),
        "amount_desc": Donation.amount_cents.desc(),
        "amount_asc": Donation.amount_cents.asc(),
    }[sort]
    rows = (await db.execute(
        filtered.options(selectinload(Donation.campaign), selectinload(Donation.donor))
        .order_by(order_col).offset((page - 1) * page_size).limit(page_size)
    )).scalars().all()
    items = await _serialize_donations(db, org_id, rows)
    return {
        "page": page,
        "page_size": page_size,
        "total": sum(int(t[1]) for t in totals),
        "totals": [{"currency": t[0], "count": int(t[1]), "total_cents": int(t[2])} for t in totals],
        "items": items,
    }


def _receipt_key_of(d: Donation) -> str:
    """Python side of `_receipt_key()`."""
    if d.receipt_seq is not None:
        return str(d.receipt_seq)
    return (d.payment_details or {}).get("receipt_group") or str(d.id)


async def _grouped_donations(db: AsyncSession, org_id: UUID, conditions: list, scope: list, sort: str, page: int,
                             page_size: int, min_cents: Optional[int], max_cents: Optional[int]) -> dict:
    """One row per receipt like STK PRO "Online Bağış": an order's items share one Makbuz No and open as its basket.

    A receipt is listed when one of its items matches the filters; the amount filters apply to its total and
    the row then carries every item of the receipt (within what the user may see) in ``lines``.
    """
    paid = func.coalesce(Donation.paid_at, Donation.created_at)
    from sqlalchemy import tuple_
    key = _receipt_key().label("rkey")
    matching = select(key).join(Donor, Donor.id == Donation.donor_id).where(*conditions)
    grouped = (select(key, func.max(paid).label("paid_at"), func.sum(Donation.amount_cents).label("total_cents"),
                      Donation.currency.label("currency"))
               .where(*scope, key.in_(matching)).group_by(key, Donation.currency))
    if min_cents is not None:
        grouped = grouped.having(func.sum(Donation.amount_cents) >= min_cents)
    if max_cents is not None:
        grouped = grouped.having(func.sum(Donation.amount_cents) <= max_cents)
    sub = grouped.subquery()
    totals = (await db.execute(
        select(sub.c.currency, func.count(), func.coalesce(func.sum(sub.c.total_cents), 0)).group_by(sub.c.currency)
    )).all()
    order = {
        "date_desc": sub.c.paid_at.desc(), "date_asc": sub.c.paid_at.asc(),
        "amount_desc": sub.c.total_cents.desc(), "amount_asc": sub.c.total_cents.asc(),
    }[sort]
    page_rows = (await db.execute(
        select(sub.c.rkey, sub.c.currency).order_by(order, sub.c.rkey, sub.c.currency)
        .offset((page - 1) * page_size).limit(page_size))).all()
    members: list[Donation] = []
    if page_rows:
        members = list((await db.execute(
            select(Donation).options(selectinload(Donation.campaign), selectinload(Donation.donor))
            .where(*scope, tuple_(_receipt_key(), Donation.currency).in_(page_rows)).order_by(Donation.created_at, Donation.id)
        )).scalars().all())
    serialized = await _serialize_donations(db, org_id, members)
    by_key: dict[tuple, list[dict]] = {}
    for d, row in zip(members, serialized):
        by_key.setdefault((_receipt_key_of(d), d.currency), []).append(row)
    items = []
    for rkey in page_rows:
        lines = by_key.get(rkey)
        if not lines:
            continue
        # Items of one order are written in the same instant; list them by campaign, then by whose name.
        lines.sort(key=lambda line: (line["campaign_title"] or "", line["on_behalf_of"] or ""))
        first = lines[0]
        messages = list(dict.fromkeys(m for m in (line.get("donor_message") for line in lines) if m))
        items.append({
            **first,
            "amount_cents": sum(line["amount_cents"] for line in lines),
            "paid_at": max(line["paid_at"] for line in lines),
            "campaign_title": first["campaign_title"] if len(lines) == 1 else None,
            "on_behalf_of": first["on_behalf_of"] if len(lines) == 1 else None,
            "donor_message": " · ".join(messages) or None,
            "lines": lines,
        })
    return {
        "page": page,
        "page_size": page_size,
        "total": sum(int(t[1]) for t in totals),
        "totals": [{"currency": t[0], "count": int(t[1]), "total_cents": int(t[2])} for t in totals],
        "items": items,
    }


async def _serialize_donations(db: AsyncSession, org_id: UUID, rows: list[Donation]) -> list[dict]:
    if not rows:
        return []
    names = await _staff_names(db, org_id)
    from app.services.kurban_placement import kurban_numbers

    # Kurban hissesi olan bağışlarda hayvan numaraları (tek sorgu; kurban dışı bağışta boş).
    numbers = await kurban_numbers(db, [d.id for d in rows])
    intents = await donation_intents(db, rows)
    items = []
    for d in rows:
        row = _donation_row(d, names)
        row.update({
            "intent": intents.get(d.id),
            "kurban_numbers": sorted({s["animal_number"] for s in numbers.get(d.id, []) if s["animal_number"]}),
            "kurban_unassigned": sum(1 for s in numbers.get(d.id, []) if not s["animal_number"]),
            "donor_id": str(d.donor_id),
            "donor_name": d.donor.full_name if d.donor else "—",
            "donor_phone": masked(d.donor.phone) if d.donor else None,
            "is_anonymous": bool(d.is_anonymous),
        })
        items.append(row)
    return items


@router.get("/donations/{donation_id}")
async def get_donation_detail(request: Request, donation_id: UUID, db: AsyncSession = Depends(get_db),
                              current_user: User = Depends(get_current_user)):
    """Tekil bağış detayı (push bildirimi ve makbuz derin bağlantıları için)."""
    org_id = _org_id(request)
    donation = (await db.execute(
        select(Donation).options(selectinload(Donation.campaign), selectinload(Donation.donor))
        .where(Donation.id == donation_id, Donation.organization_id == org_id)
    )).scalar_one_or_none()
    if not donation:
        raise HTTPException(status_code=404, detail="Bağış bulunamadı")
    ensure_receipt_visible(current_user, donation)
    return (await _serialize_donations(db, org_id, [donation]))[0]


def created_type(d: Donation) -> str:
    """STK PRO "Oluşturma Tipi": Web (online), Erp - Temsilci (written by staff) or Erp - Otomatik (system)."""
    provider = d.payment_provider or ""
    if provider == "stkpro":
        return (d.payment_details or {}).get("stkpro_type") or "Erp - Temsilci"
    if provider == MANUAL_PROVIDER:
        return "Erp - Temsilci"
    if provider in ("import", "money_box", "sms_donation") or provider.startswith("bank:"):
        return "Erp - Otomatik"
    if d.payment_order_item_id is not None and d.payment_method == PaymentMethod.CREDIT_CARD:
        return "Web"
    return "Web" if d.issued_by_id is None else "Erp - Temsilci"


def _receipt_key():
    """One key per receipt: its Makbuz No, else the manual receipt group, else the donation itself."""
    from sqlalchemy import String, cast

    return func.coalesce(cast(Donation.receipt_seq, String), Donation.payment_details["receipt_group"].astext,
                         cast(Donation.id, String))


@router.get("/receipts")
async def list_receipts(
    request: Request,
    receipt_no: Annotated[Optional[str], Query(max_length=40)] = None,
    name: Annotated[Optional[str], Query(max_length=100)] = None,
    phone: Annotated[Optional[str], Query(max_length=30)] = None,
    start: Optional[date] = None,
    end: Optional[date] = None,
    created_type_filter: Annotated[Optional[Literal["web", "temsilci", "otomatik"]], Query(alias="created_type")] = None,
    min_total_cents: Annotated[Optional[int], Query(ge=0)] = None,
    max_total_cents: Annotated[Optional[int], Query(ge=0)] = None,
    payment_method: Optional[PaymentMethod] = None,
    staff: Annotated[Optional[str], Query(description="'online' veya personel id")] = None,
    referral: Annotated[Optional[str], Query(max_length=100)] = None,
    status_filter: Annotated[Optional[DonationStatus], Query(alias="status")] = None,
    campaign_id: Optional[UUID] = None,
    with_totals: bool = False,
    sort: Literal["date_desc", "date_asc", "no_desc", "no_asc", "total_desc", "total_asc"] = "date_desc",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 25,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """STK PRO "Makbuzlar": one row per receipt (all its lines summed), with per-column filters."""
    from sqlalchemy import String, and_, cast

    org_id = _org_id(request)
    paid = func.coalesce(Donation.paid_at, Donation.created_at)
    conditions = [Donation.organization_id == org_id]
    if not has_capability(current_user, "receipts.view_all"):
        conditions.append(Donation.issued_by_id == current_user.id)
    lower, upper = _local_date_bounds(start, end)
    if lower:
        conditions.append(paid >= lower)
    if upper:
        conditions.append(paid < upper)
    if receipt_no and receipt_no.strip():
        text_no = receipt_no.strip().lstrip("#")
        conditions.append(or_(cast(Donation.receipt_seq, String).like(f"{text_no}%"),
                              Donation.official_receipt_no.ilike(f"{text_no}%"), Donation.receipt_number.ilike(f"%{text_no}%")))
    if name and name.strip():
        like = f"%{name.strip()}%"
        conditions.append(or_((Donor.first_name + " " + func.coalesce(Donor.last_name, "")).ilike(like), Donor.company_name.ilike(like)))
    if phone:
        digits = re.sub(r"\D", "", phone)
        if digits:
            conditions.append(Donor.phone.ilike(f"%{digits}%"))
    if created_type_filter == "web":
        conditions.append(and_(
            or_(Donation.issued_by_id.is_(None),
                and_(Donation.payment_order_item_id.is_not(None), Donation.payment_method == PaymentMethod.CREDIT_CARD)),
            func.coalesce(Donation.payment_provider, "").notin_(
                ["manual", "import", "money_box", "sms_donation", "stkpro"]),
            ~func.coalesce(Donation.payment_provider, "").like("bank:%"),
        ))
    elif created_type_filter == "temsilci":
        conditions.append(Donation.payment_provider.in_(["manual", "stkpro"]))
    elif created_type_filter == "otomatik":
        conditions.append(or_(Donation.payment_provider.in_(["import", "money_box", "sms_donation"]),
                              Donation.payment_provider.like("bank:%")))
    if payment_method:
        conditions.append(Donation.payment_method == payment_method)
    if staff == "online":
        conditions.append(Donation.issued_by_id.is_(None))
    elif staff:
        try:
            conditions.append(Donation.issued_by_id == UUID(staff))
        except ValueError:
            raise HTTPException(status_code=422, detail="Geçersiz personel filtresi")
    if referral:
        conditions.append(Donor.referral_source == referral)
    if status_filter:
        conditions.append(Donation.status == status_filter)
    if campaign_id:
        conditions.append(Donation.campaign_id == campaign_id)

    from sqlalchemy import case
    key = _receipt_key().label("rkey")
    same_currency = func.count(func.distinct(Donation.currency)) == 1
    receipt_total = case((same_currency, func.sum(Donation.amount_cents)))
    grouped = (
        select(
            key,
            func.max(Donation.receipt_seq).label("seq"),
            func.max(Donation.official_receipt_no).label("official"),
            func.min(Donation.receipt_number).label("receipt_number"),
            func.min(cast(Donation.id, String)).label("first_id"),
            func.min(cast(Donation.donor_id, String)).label("donor_id"),
            func.min(paid).label("paid_at"),
            receipt_total.label("total_cents"),
            case((same_currency, func.min(Donation.currency))).label("currency"),
            func.bool_or(or_(Donation.payment_details["donor_fx_pending"].as_boolean(),
                             Donation.payment_details["campaign_progress"]["pending"].as_boolean())).label("fx_pending"),
            func.count(Donation.id).label("lines"),
            func.min(cast(Donation.status, String)).label("status"),
        )
        .join(Donor, Donor.id == Donation.donor_id)
        .where(*conditions)
        .group_by(key)
    )
    if min_total_cents is not None:
        grouped = grouped.having(receipt_total >= min_total_cents)
    if max_total_cents is not None:
        grouped = grouped.having(receipt_total <= max_total_cents)
    sub = grouped.subquery()
    total = (await db.execute(select(func.count()).select_from(sub))).scalar_one()
    order = {
        "date_desc": (sub.c.paid_at.desc(),), "date_asc": (sub.c.paid_at.asc(),),
        "no_desc": (sub.c.seq.desc().nullslast(), sub.c.paid_at.desc()), "no_asc": (sub.c.seq.asc().nullslast(), sub.c.paid_at.asc()),
        "total_desc": (sub.c.total_cents.desc(),), "total_asc": (sub.c.total_cents.asc(),),
    }[sort]
    rows = (await db.execute(select(sub).order_by(*order).offset((page - 1) * page_size).limit(page_size))).all()

    amounts = {}
    if rows:
        for group, cur, cents in (await db.execute(
            select(key, Donation.currency, func.sum(Donation.amount_cents)).join(Donor, Donor.id == Donation.donor_id)
            .where(*conditions, key.in_([r.rkey for r in rows])).group_by(key, Donation.currency)
        )).all():
            amounts.setdefault(group, {})[cur] = int(cents)
    firsts = {}
    if rows:
        firsts = {str(d.id): d for d in (await db.execute(
            select(Donation).options(selectinload(Donation.donor), selectinload(Donation.campaign))
            .where(Donation.id.in_([UUID(r.first_id) for r in rows]))
        )).scalars().all()}
    names = await _staff_names(db, org_id)
    items = []
    for r in rows:
        d = firsts.get(r.first_id)
        donor = d.donor if d else None
        items.append({
            "key": r.rkey, "receipt_seq": r.seq, "official_receipt_no": r.official, "receipt_number": r.receipt_number,
            "donation_id": r.first_id, "donor_id": r.donor_id,
            "donor_name": donor.full_name if donor else "—",
            "phone_code": (donor.phone_code if donor else None) or "90",
            "donor_phone": mask_phone(donor.phone, current_user) if donor else None,
            "referral": donor.referral_source if donor else None,
            "paid_at": r.paid_at, "total_cents": int(r.total_cents) if r.currency else None,
            "totals": amounts.get(r.rkey), "fx_pending": bool(r.fx_pending), "currency": r.currency, "lines": r.lines,
            "status": (d.status.value if d else r.status.lower()),
            "created_type": created_type(d) if d else "—",
            "payment_method_label": ((d.payment_details or {}).get("bank_account_label")
                                     or (d.payment_details or {}).get("payment_channel")
                                     or METHOD_LABELS.get(d.payment_method, d.payment_method.value)) if d else "—",
            "staff_name": names.get(d.issued_by_id) if d and d.issued_by_id else None,
            "campaign_title": d.campaign.title if d and d.campaign else None,
        })
    out = {"total": total, "page": page, "page_size": page_size, "items": items}
    if with_totals:
        if not has_capability(current_user, "bank.totals") and not has_capability(current_user, "receipts.view_all"):
            raise HTTPException(status_code=403, detail="Toplam tutarı görme yetkiniz yok")
        sums = (await db.execute(
            select(Donation.currency, func.coalesce(func.sum(Donation.amount_cents), 0))
            .join(Donor, Donor.id == Donation.donor_id).where(*conditions, key.in_(select(sub.c.rkey))).group_by(Donation.currency)
        )).all()
        out["totals"] = [{"currency": c, "total_cents": int(t)} for c, t in sums]
    return out


class ManualDonor(BaseModel):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: Optional[str] = Field(default=None, max_length=100)
    phone: Optional[str] = None
    email: Optional[EmailStr] = None
    city: Optional[str] = Field(default=None, max_length=100)
    country: Optional[str] = Field(default="Türkiye", max_length=100)

    @field_validator("phone", mode="before")
    @classmethod
    def check_phone(cls, value):
        return _normalize_phone(value)


class ReceiptLine(BaseModel):
    """One donation item on a receipt (the video's "Makbuz Detay" row)."""
    campaign_id: UUID
    amount_cents: int = Field(gt=0, le=1_000_000_000)
    currency: Literal["TRY", "USD", "EUR", "GBP", "SAR", "CHF"] = "TRY"
    quantity: int = Field(default=1, ge=1, le=700)
    on_behalf_of: Optional[str] = Field(default=None, max_length=200)
    on_behalf_of_phone: Optional[str] = Field(default=None, max_length=32)
    metadata: dict = Field(default_factory=dict)

    @field_validator("on_behalf_of", mode="before")
    @classmethod
    def clean(cls, value):
        return sanitize_public_text(value) or None if value else None

    @field_validator("on_behalf_of_phone", mode="before")
    @classmethod
    def clean_phone(cls, value):
        if value is None or not str(value).strip():
            return None
        digits = "".join(ch for ch in str(value) if ch.isdigit() or ch == "+").strip()
        return digits[:32] or None


class ManualDonationIn(BaseModel):
    idempotency_key: str = Field(min_length=16, max_length=100)
    donor_id: Optional[UUID] = None
    donor: Optional[ManualDonor] = None
    # One item: campaign_id + amount_cents (kept for older callers). Several: lines.
    campaign_id: Optional[UUID] = None
    amount_cents: Optional[int] = Field(default=None, gt=0, le=1_000_000_000)
    lines: Optional[list[ReceiptLine]] = Field(default=None, max_length=30)
    currency: Literal["TRY", "USD", "EUR", "GBP", "SAR", "CHF"] = "TRY"
    # cash | bank_transfer | credit_card (POS / card at the office); bank_account_id names the account
    payment_method: Literal["cash", "bank_transfer", "credit_card"] = "cash"
    bank_account_id: Optional[UUID] = None
    paid_on: Optional[date] = None
    paid_time: Optional[str] = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    # paid: money received · pending: written now, paid later ("Beklemede")
    status: Literal["paid", "pending"] = "paid"
    # Staff member the receipt belongs to (defaults to whoever writes it)
    issued_by_id: Optional[UUID] = None
    bank_reference: Optional[str] = Field(default=None, max_length=100)
    on_behalf_of: Optional[str] = Field(default=None, max_length=200)
    on_behalf_of_phone: Optional[str] = Field(default=None, max_length=32)
    note: Optional[str] = Field(default=None, max_length=1000)
    is_anonymous: bool = False
    send_receipt: bool = True
    # SMS text staff wrote on the form; sent instead of the automatic receipt SMS
    sms_body: Optional[str] = Field(default=None, max_length=1500)
    # Matbu koçan: numara boşsa sıradaki yaprak verilir
    receipt_book_id: Optional[UUID] = None
    official_no: Optional[int] = Field(default=None, ge=1, le=99_999_999)
    # Module details, e.g. {"kurban_type": "adak", "kurban_names": [...]} or {"pledge_installment_id": "..."}
    quantity: int = Field(default=1, ge=1, le=700)
    metadata: dict = Field(default_factory=dict)

    @field_validator("on_behalf_of", "note", "bank_reference", mode="before")
    @classmethod
    def clean(cls, value):
        return sanitize_public_text(value) or None if value else None

    @field_validator("on_behalf_of_phone", mode="before")
    @classmethod
    def clean_phone(cls, value):
        if value is None or not str(value).strip():
            return None
        digits = "".join(ch for ch in str(value) if ch.isdigit() or ch == "+").strip()
        return digits[:32] or None

    @model_validator(mode="after")
    def donor_required(self):
        if not self.donor_id and not self.donor:
            raise ValueError("Mevcut bir bağışçı seçin veya yeni bağışçı bilgisi girin")
        if not self.lines and (not self.campaign_id or not self.amount_cents):
            raise ValueError("En az bir bağış kalemi ve tutar girin")
        today = datetime.now(TZ).date()
        if self.paid_on and (self.paid_on > today or self.paid_on < today - timedelta(days=366)):
            raise ValueError("Bağış tarihi bugünden ileri veya bir yıldan eski olamaz")
        return self

    def receipt_lines(self) -> list[ReceiptLine]:
        """The items of the receipt; the single-item fields when no lines were sent."""
        return self.lines or [ReceiptLine(campaign_id=self.campaign_id, amount_cents=self.amount_cents, currency=self.currency,
                                          quantity=self.quantity, on_behalf_of=self.on_behalf_of,
                                          on_behalf_of_phone=self.on_behalf_of_phone, metadata=self.metadata)]


@router.post("/donations/manual", status_code=status.HTTP_201_CREATED)
async def create_manual_donation(request: Request, payload: ManualDonationIn, db: AsyncSession = Depends(get_db),
                                 current_user: User = Depends(get_current_user)):
    """Elden / havaleyle alınan bağış için makbuz keser."""
    org_id = _org_id(request)
    from app.services.receipt_seq import lock_receipts
    ensure_capability(current_user, "receipts.create", "Makbuz kesme yetkiniz yok")
    await lock_receipts(db, org_id)
    import hashlib
    request_digest = hashlib.sha256(payload.model_dump_json().encode()).hexdigest()
    idempotency_key = f"manual:{payload.idempotency_key}"
    existing = (await db.execute(
        select(Donation).options(selectinload(Donation.campaign))
        .where(Donation.organization_id == org_id, Donation.idempotency_key == idempotency_key)
    )).scalar_one_or_none()
    if existing:
        saved = (existing.payment_details or {}).get("request_digest")
        if saved and (saved != request_digest or (existing.payment_details or {}).get("line", 0) != 0):
            raise HTTPException(status_code=409, detail="Aynı işlem anahtarı farklı bir makbuz için kullanılmış")
        return _donation_row(existing, await _staff_names(db, org_id))

    if payload.paid_on and payload.paid_on < datetime.now(TZ).date():
        ensure_capability(current_user, "receipts.backdate", "Makbuz tarihini geriye dönük girme yetkiniz yok")
    receipt_lines = payload.receipt_lines()
    campaigns: dict[UUID, Campaign] = {}
    for line in receipt_lines:
        if line.campaign_id not in campaigns:
            found = (await db.execute(select(Campaign).where(
                Campaign.id == line.campaign_id, Campaign.organization_id == org_id).with_for_update())).scalar_one_or_none()
            if not found:
                raise HTTPException(status_code=404, detail="Kampanya bulunamadı")
            campaigns[line.campaign_id] = found

    from app.services.donation_hooks import ensure_kurban_open, require_on_behalf
    try:
        await ensure_kurban_open(db, org_id, campaigns.keys())
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    try:
        await require_on_behalf(db, [(campaigns[line.campaign_id], line.on_behalf_of, line.metadata)
                                     for line in receipt_lines])
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    issuer_id = current_user.id
    if payload.issued_by_id and payload.issued_by_id != current_user.id:
        ensure_capability(current_user, "receipts.for_others", "Başka personel adına makbuz kesme yetkiniz yok")
        staff = (await db.execute(select(User).where(
            User.id == payload.issued_by_id, User.organization_id == org_id, User.is_active.is_(True)))).scalar_one_or_none()
        if not staff:
            raise HTTPException(status_code=404, detail="Personel bulunamadı")
        issuer_id = staff.id
    bank_account = None
    if payload.bank_account_id:
        from app.models.automation import BankAccount
        bank_account = (await db.execute(select(BankAccount).where(
            BankAccount.id == payload.bank_account_id, BankAccount.organization_id == org_id))).scalar_one_or_none()
        if not bank_account:
            raise HTTPException(status_code=404, detail="Banka hesabı bulunamadı")

    if payload.donor_id:
        donor = await _get_donor(db, org_id, payload.donor_id)
    else:
        info = payload.donor
        email = str(info.email) if info.email else None
        donor = None
        if email or info.phone:
            from app.banking.parsers import fold
            from app.utils.phone import phone_matches
            checks = []
            if email:
                checks.append(func.lower(Donor.email) == email.lower())
            if info.phone:
                checks.append(phone_matches(Donor.phone, info.phone))
            candidates = (await db.scalars(
                select(Donor).where(Donor.organization_id == org_id, *checks).limit(51)
            )).all()
            matches = [d for d in candidates if fold(d.first_name) == fold(info.first_name)
                       and fold(d.last_name) == fold(info.last_name)]
            if len(candidates) <= 50 and len(matches) == 1:
                donor = matches[0]
        if not donor:
            donor = Donor(
                organization_id=org_id, donor_type=DonorType.INDIVIDUAL,
                first_name=sanitize_public_text(info.first_name), last_name=sanitize_public_text(info.last_name) if info.last_name else None,
                phone=info.phone, email=email, city=info.city, country=info.country or "Türkiye",
                total_donations=0, total_donated_cents=0,
            )
            db.add(donor)
            await db.flush()

    book, official_no = None, None
    if payload.receipt_book_id:
        book, official_no = await take_number(db, org_id, payload.receipt_book_id, payload.official_no)
    elif payload.official_no:
        raise HTTPException(status_code=422, detail="Yaprak numarası için koçan seçin")

    now = datetime.now(timezone.utc)
    clock = time(*map(int, payload.paid_time.split(":"))) if payload.paid_time else None
    if payload.paid_on:
        paid_at = datetime.combine(payload.paid_on, clock or time(12, 0), TZ)
    elif clock:
        paid_at = datetime.combine(datetime.now(TZ).date(), clock, TZ)
    else:
        paid_at = now
    method = {"cash": PaymentMethod.CASH, "credit_card": PaymentMethod.CREDIT_CARD}.get(payload.payment_method, PaymentMethod.BANK_TRANSFER)
    if bank_account:
        method = PaymentMethod.BANK_TRANSFER
    details = {"note": payload.note, "bank_reference": payload.bank_reference, "request_digest": request_digest}
    if bank_account:
        details.update(bank_account_id=str(bank_account.id), bank_account_label=bank_account.label)
    if issuer_id != current_user.id:
        details["written_by"] = str(current_user.id)

    donations, effects = [], {}
    for index, line in enumerate(receipt_lines):
        line_phone = line.on_behalf_of_phone or payload.on_behalf_of_phone
        donation, line_effects = await record_offline_donation(
            db,
            organization_id=org_id, campaign=campaigns[line.campaign_id], donor=donor,
            amount_cents=line.amount_cents, currency=line.currency, method=method, paid_at=paid_at,
            issued_by_id=issuer_id, provider=MANUAL_PROVIDER,
            idempotency_key=idempotency_key + (f":{index}" if index else ""),
            details={
                **details,
                **({"on_behalf_of_phone": line_phone} if line_phone else {}),
                **({"receipt_group": str(donations[0].id), "line": index} if donations else {}),
            },
            note=payload.note, on_behalf_of=line.on_behalf_of, is_anonymous=payload.is_anonymous,
            transaction_id=payload.bank_reference,
            # one e-mail/SMS for the whole receipt
            send_receipt=payload.send_receipt and index == 0,
            quantity=line.quantity, metadata=line.metadata, pending=payload.status == "pending",
            receipt_seq=donations[0].receipt_seq if donations else None,  # one "Makbuz No" per receipt
        )
        if not donations and len(receipt_lines) > 1:
            donation.payment_details = {**donation.payment_details, "receipt_group": str(donation.id), "line": 0}
        donations.append(donation)
        for key, value in line_effects.items():
            effects[key] = effects.get(key, 0) + value if isinstance(value, int) else value
    if book:
        for donation in donations:
            donation.receipt_book_id, donation.official_receipt_no = book.id, official_no
    first = donations[0]
    if payload.status == "paid":
        from app.services.sms_service import queue_receipt_sms
        from app.sms import SmsError
        try:
            await queue_receipt_sms(db, first, donor, payload.sms_body, current_user.id)
        except SmsError as exc:
            raise HTTPException(status_code=422, detail=f"SMS: {exc}") from exc
    totals = {}
    for item in donations:
        totals[item.currency] = totals.get(item.currency, 0) + item.amount_cents
    total = totals[first.currency] if len(totals) == 1 else None
    _audit(db, org_id, current_user, "makbuz_elle_kes", {
        "donation_id": str(first.id), "receipt_number": first.receipt_number, "official_receipt_no": official_no,
        "donor_id": str(donor.id), "lines": len(donations), "amount_cents": total, "totals": totals,
        "currency": first.currency if total is not None else None, "method": payload.payment_method, "status": payload.status,
        "bank_account": bank_account.label if bank_account else None, **effects,
    })
    await db.commit()
    first.campaign = campaigns[receipt_lines[0].campaign_id]
    row = _donation_row(first, await _staff_names(db, org_id))
    row["receipt_numbers"] = [d.receipt_number for d in donations]
    row["total_cents"] = total
    row["totals"] = totals
    if effects.get("kurban_shares"):
        # Kurban numarası kayıt anında belli olur (kampanyada otomatik yerleştirme açıksa).
        from app.services.kurban_placement import kurban_numbers

        numbers = await kurban_numbers(db, [d.id for d in donations])
        row["kurban_shares"] = [share for d in donations for share in numbers.get(d.id, [])]
    return row


@router.post("/donations/{donation_id}/mark-paid")
async def mark_manual_donation_paid(request: Request, donation_id: UUID, db: AsyncSession = Depends(get_db),
                                    current_user: User = Depends(get_current_user)):
    """A pending receipt was paid: every line of its receipt becomes confirmed."""
    from app.services.offline_donation import confirm_offline_donation

    org_id = _org_id(request)
    ensure_capability(current_user, "receipts.mark_paid", "Makbuzu ödendi yapma yetkiniz yok")
    donation = (await db.execute(select(Donation).options(selectinload(Donation.donor)).where(
        Donation.id == donation_id, Donation.organization_id == org_id).with_for_update(of=Donation))).scalar_one_or_none()
    if not donation:
        raise HTTPException(status_code=404, detail="Bağış bulunamadı")
    ensure_receipt_visible(current_user, donation)
    group = (donation.payment_details or {}).get("receipt_group")
    rows = [donation]
    if group:
        rows = (await db.execute(select(Donation).options(selectinload(Donation.campaign), selectinload(Donation.donor)).where(
            Donation.organization_id == org_id, Donation.payment_details["receipt_group"].astext == group,
            Donation.status == DonationStatus.PENDING).with_for_update())).scalars().all()
    else:
        await db.refresh(donation, ["campaign", "donor"])
    if not rows or any(r.status != DonationStatus.PENDING for r in rows):
        raise HTTPException(status_code=409, detail="Yalnız bekleyen makbuz ödendi olarak işaretlenebilir")
    now = datetime.now(timezone.utc)
    for row in rows:
        await confirm_offline_donation(db, row, row.campaign, row.donor, paid_at=now)
    _audit(db, org_id, current_user, "makbuz_odendi", {"donation_id": str(rows[0].id), "lines": len(rows),
                                                        "donor_id": str(rows[0].donor_id)})
    await db.commit()
    return {"status": "confirmed", "lines": len(rows)}


class CancelIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


async def _receipt_lines(db: AsyncSession, org_id: UUID, donation: Donation) -> list[Donation]:
    """Every item of the donation's receipt (itself when the receipt has one item), locked.

    A staff receipt's items share ``receipt_group``; an online order's items share its payment order (and its
    Makbuz No), so moving or re-assigning the receipt takes the whole basket along.
    """
    group = (donation.payment_details or {}).get("receipt_group")
    if not group and donation.payment_order_item_id is not None:
        from app.models.payment import PaymentOrderItem

        order_id = select(PaymentOrderItem.order_id).where(
            PaymentOrderItem.id == donation.payment_order_item_id).scalar_subquery()
        return list((await db.execute(
            select(Donation).options(selectinload(Donation.campaign), selectinload(Donation.donor))
            .join(PaymentOrderItem, Donation.payment_order_item_id == PaymentOrderItem.id)
            .where(Donation.organization_id == org_id, PaymentOrderItem.order_id == order_id)
            .order_by(Donation.created_at, Donation.id).with_for_update(of=Donation)
        )).scalars().all()) or [donation]
    if not group:
        return [donation]
    return list((await db.execute(
        select(Donation).options(selectinload(Donation.campaign), selectinload(Donation.donor)).where(
            Donation.organization_id == org_id, Donation.payment_details["receipt_group"].astext == group)
        .order_by(Donation.created_at).with_for_update()
    )).scalars().all())


async def _refresh_donation_dates(db: AsyncSession, donor: Donor) -> None:
    await db.flush()
    when = func.coalesce(Donation.paid_at, Donation.created_at)
    donor.first_donation_at, donor.last_donation_at = (await db.execute(
        select(func.min(when), func.max(when)).where(
            Donation.donor_id == donor.id, Donation.status == DonationStatus.CONFIRMED))).one()


async def _cancel_receipt(db: AsyncSession, org_id: UUID, donation: Donation, reason: str, user: User,
                          *, online: bool = False) -> None:
    """Cancel the whole receipt, undoing its side effects; the caller commits."""
    from app.services.receipt_lines import suppress_receipt

    lines = [line for line in await _receipt_lines(db, org_id, donation)
             if line.status in (DonationStatus.CONFIRMED, DonationStatus.PENDING)]
    undone: dict = {}
    for line in lines:
        if line.status == DonationStatus.CONFIRMED:
            try:
                for key, value in (await on_donation_cancelled(db, line)).items():
                    undone[key] = undone.get(key, 0) + value if isinstance(value, int) else value
            except DonationEffectsLocked as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc
            await reverse_totals(db, line, line.campaign, line.donor)
        line.status = DonationStatus.CANCELLED
        line.payment_details = {**(line.payment_details or {}), "cancel_reason": reason, "cancelled_by": str(user.id)}
    await db.flush()
    from app.models.field_ops import MoneyBox, MoneyBoxCollection
    for box_id in {d.payment_details.get("money_box_id") for d in lines} - {None}:
        box = await db.scalar(select(MoneyBox).where(
            MoneyBox.organization_id == org_id, MoneyBox.id == UUID(box_id)).with_for_update())
        if box:
            box.last_collected_at = await db.scalar(select(func.max(MoneyBoxCollection.collected_at))
                .join(Donation, Donation.id == MoneyBoxCollection.donation_id)
                .where(MoneyBoxCollection.money_box_id == box.id, Donation.status == DonationStatus.CONFIRMED))
    await suppress_receipt(db, org_id, [line.id for line in lines])
    if donation.donor:
        await _refresh_donation_dates(db, donation.donor)
    _audit(db, org_id, user, "makbuz_iptal", {
        "donation_id": str(donation.id), "receipt_number": donation.receipt_number, "reason": reason,
        "donor_id": str(donation.donor_id), "lines": len(lines), **undone,
        **({"online": True, "iade_yapilmadi": True} if online else {}),
    })


@router.post("/donations/{donation_id}/cancel")
async def cancel_manual_donation(request: Request, donation_id: UUID, payload: CancelIn, db: AsyncSession = Depends(get_db),
                                 current_user: User = Depends(get_current_user)):
    """Yalnız elle kesilmiş makbuzlar iptal edilebilir; online ödemeler iade akışından geçer."""
    ensure_capability(current_user, "receipts.cancel", "Makbuz iptal yetkiniz yok")
    org_id = _org_id(request)
    donation = (await db.execute(
        select(Donation).options(selectinload(Donation.campaign), selectinload(Donation.donor))
        .where(Donation.id == donation_id, Donation.organization_id == org_id).with_for_update(of=Donation)
    )).scalar_one_or_none()
    if not donation:
        raise HTTPException(status_code=404, detail="Bağış bulunamadı")
    ensure_receipt_visible(current_user, donation)
    if donation.payment_provider not in OFFLINE_PROVIDERS:
        raise HTTPException(status_code=409, detail="Online ödemeler iptal edilemez; iade işlemi kullanılmalıdır")
    if donation.status not in (DonationStatus.CONFIRMED, DonationStatus.PENDING):
        raise HTTPException(status_code=409, detail="Makbuz zaten iptal edilmiş")
    await _cancel_receipt(db, org_id, donation, sanitize_public_text(payload.reason), current_user)
    await db.commit()
    result = _donation_row(donation, await _staff_names(db, org_id))
    try:
        from app.services import staff_notify

        await staff_notify.notify_receipt_cancelled(db, org_id, donation, current_user,
                                                    sanitize_public_text(payload.reason))
        await db.commit()
    except Exception as exc:  # noqa: BLE001 - denetim bildirimi iptali geri almaz
        await db.rollback()
        import logging

        logging.getLogger(__name__).warning("Receipt cancel notification failed for %s: %s", donation_id, exc)
    return result


async def _staff_receipt(db: AsyncSession, org_id: UUID, donation_id: UUID, user: User) -> Donation:
    donation = (await db.execute(
        select(Donation).options(selectinload(Donation.campaign), selectinload(Donation.donor))
        .where(Donation.id == donation_id, Donation.organization_id == org_id).with_for_update(of=Donation)
    )).scalar_one_or_none()
    if not donation:
        raise HTTPException(status_code=404, detail="Bağış bulunamadı")
    ensure_receipt_visible(user, donation)
    return donation


async def _online_orders(db: AsyncSession, org_id: UUID, lines: list[Donation], *, lock: bool = False) -> list:
    """The paid card orders behind an online receipt's items; 409 when a card standing order was opened from them.

    A card instruction keeps charging the order's card; the receipt cannot leave (move or cancel) while it is open.
    """
    from app.models.payment import PaymentOrder, PaymentOrderItem
    from app.models.subscription import Subscription

    item_ids = [line.payment_order_item_id for line in lines if line.payment_order_item_id]
    order_ids = set((await db.execute(select(PaymentOrderItem.order_id).where(
        PaymentOrderItem.id.in_(item_ids)))).scalars()) if item_ids else set()
    if order_ids and (await db.execute(select(Subscription.id).where(
            Subscription.source_order_id.in_(order_ids), Subscription.card_ref.isnot(None),
            Subscription.status.in_(("active", "paused"))).limit(1))).first():
        raise HTTPException(status_code=409, detail="Bu ödemeden kartlı düzenli bağış talimatı açıldı; önce talimatı iptal edin")
    query = select(PaymentOrder).where(PaymentOrder.id.in_(order_ids), PaymentOrder.organization_id == org_id)
    return list((await db.execute(query.with_for_update() if lock else query)).scalars())


async def _matched_transfer(db: AsyncSession, org_id: UUID, donation: Donation):
    """The bank transfer this receipt was made from, when it is still matched."""
    from app.models.automation import BankTransaction, ReconciliationStatus

    checks = [BankTransaction.donation_id == donation.id]
    marker = (donation.payment_details or {}).get("bank_transaction_id")
    if marker:
        checks.append(BankTransaction.id == UUID(str(marker)))
    return (await db.execute(select(BankTransaction).where(
        BankTransaction.organization_id == org_id, BankTransaction.status == ReconciliationStatus.MATCHED,
        BankTransaction.donation_id.isnot(None), or_(*checks)).limit(1).with_for_update())).scalars().first()


@router.post("/donations/{donation_id}/remove")
async def remove_receipt(request: Request, donation_id: UUID, payload: CancelIn, db: AsyncSession = Depends(get_db),
                         current_user: User = Depends(get_current_user)):
    """"Makbuz ve Eşleştirme Sil": makbuz iptal edilir, bağlı banka hareketi yeniden eşleşme bekler.

    Online (kartla ödenmiş) makbuz da iptal edilir, para iade EDİLMEZ: bankada kalır. İade bankanın panelinden
    yapıldığında, deneme ödemesinde ya da itirazda makbuzu düşürmenin yolu budur; karta geri ödeme İade'dir.
    """
    from app.banking.matching import Matcher, analyse, unmatch
    from app.models.automation import BankAccount

    org_id = _org_id(request)
    ensure_capability(current_user, "receipts.cancel", "Makbuz iptal yetkiniz yok")
    donation = await _staff_receipt(db, org_id, donation_id, current_user)
    online = not is_staff_receipt(donation)
    allowed = (DonationStatus.CONFIRMED,) if online else (DonationStatus.CONFIRMED, DonationStatus.PENDING)
    if donation.status not in allowed:
        raise HTTPException(status_code=409, detail="Makbuz zaten iptal edilmiş" if donation.status in (
            DonationStatus.CANCELLED, DonationStatus.REFUNDED) else "Yalnız başarılı online ödemenin makbuzu iptal edilir")
    reason = sanitize_public_text(payload.reason)
    if online:
        await _online_orders(db, org_id, await _receipt_lines(db, org_id, donation))
    transfer = None if online else await _matched_transfer(db, org_id, donation)
    if transfer is None:
        await _cancel_receipt(db, org_id, donation, reason, current_user, online=online)
    else:
        ensure_capability(current_user, "bank.unmatch", "Banka eşleştirmesini kaldırma yetkiniz yok")
        try:
            cancelled = await unmatch(db, transfer, user_id=current_user.id, reason=reason)
        except (ValueError, DonationEffectsLocked) as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        for donor in {d.donor.id: d.donor for d in cancelled if d.donor}.values():
            await _refresh_donation_dates(db, donor)
        account = await db.get(BankAccount, transfer.bank_account_id) if transfer.bank_account_id else None
        await analyse(db, transfer, Matcher(db, org_id), account)
        _audit(db, org_id, current_user, "makbuz_eslesme_sil", {
            "donation_id": str(donation.id), "donor_id": str(donation.donor_id), "transfer_id": str(transfer.id),
            "receipts": [d.receipt_number for d in cancelled], "reason": reason,
        })
    await db.commit()
    result = {**_donation_row(donation, await _staff_names(db, org_id)), "transfer_id": str(transfer.id) if transfer else None}
    if online:
        # Kartla alınmış paranın makbuzu düştü; yöneticiler haberdar olur. Bildirim hatası iptali geri almaz.
        try:
            from app.services import staff_notify

            await staff_notify.notify_receipt_cancelled(db, org_id, donation, current_user, reason)
            await db.commit()
        except Exception as exc:  # noqa: BLE001
            await db.rollback()
            import logging

            logging.getLogger(__name__).warning("Receipt cancel notification failed for %s: %s", donation_id, exc)
    return result


async def _purge_receipt(db: AsyncSession, org_id: UUID, donation_id: UUID, current_user: User,
                         *, only_donor_id: Optional[UUID] = None) -> list[UUID]:
    """Delete a cancelled staff receipt (all its items) for good; returns the deleted ids, the caller commits."""
    from sqlalchemy import delete as sql_delete

    from app.models.automation import BankTransaction
    from app.models.kurban import KurbanShare
    from app.models.membership import MemberDue
    from app.models.organization import Organization
    from app.models.orphan import OrphanSponsorship
    from app.models.receipt_book import ReceiptBook
    from app.models.sponsorship import PledgeInstallment, WellShare
    from app.services.receipt_books import advance, voided_numbers
    from app.services.receipt_seq import next_receipt_seq

    ensure_capability(current_user, "receipts.cancel", "Makbuz silme yetkiniz yok")
    donation = await _staff_receipt(db, org_id, donation_id, current_user)
    lines = await _receipt_lines(db, org_id, donation)
    if not all(_purgeable(line) for line in lines):
        raise HTTPException(status_code=409, detail="Yalnız iptal edilmiş ve elle girilmiş makbuz kalıcı silinebilir")
    if only_donor_id and any(line.donor_id != only_donor_id for line in lines):
        raise HTTPException(status_code=409, detail="Makbuzun bir kalemi başka bağışçının kartında; kart silinemez")
    ids = [line.id for line in lines]
    for model, what in ((BankTransaction, "banka hareketine"), (KurbanShare, "kurban hissesine"),
                        (WellShare, "su kuyusu hissesine"), (OrphanSponsorship, "yetim sponsorluğuna"),
                        (PledgeInstallment, "taahhüt taksitine"), (MemberDue, "üye aidatına")):
        if (await db.execute(select(model.id).where(model.donation_id.in_(ids)).limit(1))).first():
            raise HTTPException(status_code=409, detail=f"Makbuz bir {what} bağlı; kalıcı silinemez")

    # Numbers are never issued twice: the next "Makbuz No" is kept, a paper sheet is marked as void.
    upcoming = await next_receipt_seq(db, org_id)
    if any(line.receipt_seq == upcoming - 1 for line in lines):
        org = (await db.execute(select(Organization).where(Organization.id == org_id).with_for_update()
                                .execution_options(populate_existing=True))).scalar_one()
        org.settings = {**(org.settings or {}), "receipt_seq_start": upcoming}
    for line in lines:
        if not (line.receipt_book_id and line.official_receipt_no):
            continue
        book = (await db.execute(select(ReceiptBook).where(ReceiptBook.id == line.receipt_book_id).with_for_update()
                                 .execution_options(populate_existing=True))).scalar_one_or_none()
        number = line.official_receipt_no.removeprefix(f"{book.series}-") if book else ""
        if number.isdigit() and int(number) not in voided_numbers(book):
            book.voided = [*(book.voided or []), {
                "no": int(number), "reason": "Makbuz kalıcı silindi", "by": str(current_user.id),
                "at": datetime.now(timezone.utc).isoformat()}]
            advance(book)
    for line in lines:
        _audit(db, org_id, current_user, "makbuz_kalici_sil", {
            "donation_id": str(line.id), "donor_id": str(line.donor_id),
            "donor_name": line.donor.full_name if line.donor else None, "receipt_number": line.receipt_number,
            "official_receipt_no": line.official_receipt_no, "receipt_seq": line.receipt_seq,
            "amount_cents": line.amount_cents, "currency": line.currency, "campaign_id": str(line.campaign_id),
            "campaign": line.campaign.title if line.campaign else None, "source": line.payment_provider,
            "paid_at": line.paid_at.isoformat() if line.paid_at else None,
            "cancel_reason": (line.payment_details or {}).get("cancel_reason"),
        })
    await db.flush()
    await db.execute(sql_delete(Donation).where(Donation.id.in_(ids)))
    return ids


@router.post("/donations/{donation_id}/purge")
async def purge_receipt(request: Request, donation_id: UUID, db: AsyncSession = Depends(get_db),
                        current_user: User = Depends(get_current_user)):
    """"Kalıcı sil": iptal edilmiş, elle girilmiş makbuzu geri dönüşsüz siler; numarası bir daha verilmez."""
    ids = await _purge_receipt(db, _org_id(request), donation_id, current_user)
    await db.commit()
    return {"deleted": len(ids)}


class MoveReceiptIn(BaseModel):
    donor_id: UUID


@router.post("/donations/{donation_id}/move")
async def move_receipt(request: Request, donation_id: UUID, payload: MoveReceiptIn, db: AsyncSession = Depends(get_db),
                       current_user: User = Depends(get_current_user)):
    """Yanlış karta kesilmiş makbuzu doğru bağışçıya taşır; numara, tutar ve banka eşleşmesi korunur."""
    from app.banking.matching import learn_sender
    from app.models.channels import SmsDonationRecord
    from app.models.kurban import KurbanShare
    from app.models.membership import MemberDue
    from app.models.orphan import OrphanSponsorship
    from app.models.payment import PaymentOrderItem
    from app.models.sponsorship import PledgeInstallment, WellShare

    org_id = _org_id(request)
    ensure_capability(current_user, "receipts.cancel", "Makbuz taşıma yetkiniz yok")
    donation = await _staff_receipt(db, org_id, donation_id, current_user)
    online = not is_staff_receipt(donation)
    if online and donation.status != DonationStatus.CONFIRMED:
        raise HTTPException(status_code=409, detail="Yalnız başarılı online ödemeler başka karta taşınabilir")
    if payload.donor_id == donation.donor_id:
        raise HTTPException(status_code=422, detail="Makbuz zaten bu bağışçının kartında")
    locked = {d.id: d for d in (await db.execute(select(Donor).where(
        Donor.organization_id == org_id, Donor.id.in_([payload.donor_id, donation.donor_id]))
        .order_by(Donor.id).with_for_update().execution_options(populate_existing=True))).scalars()}
    target, source = locked.get(payload.donor_id), locked.get(donation.donor_id)
    if not target:
        raise HTTPException(status_code=404, detail="Bağışçı bulunamadı")
    _ensure_can_see(current_user, target)
    lines = [line for line in await _receipt_lines(db, org_id, donation) if line.donor_id == source.id]
    ids = [line.id for line in lines]
    for model in (PledgeInstallment, MemberDue, OrphanSponsorship):
        if (await db.execute(select(model.id).where(model.donation_id.in_(ids)).limit(1))).first():
            raise HTTPException(status_code=409, detail="Makbuz bir taksit veya aidata bağlı; tek başına taşınamaz, kartları birleştirin")

    orders = await _online_orders(db, org_id, lines, lock=True) if online else []

    old_name = source.full_name
    shares = (await db.execute(select(KurbanShare).where(KurbanShare.donation_id.in_(ids)))).scalars().all()
    for share in shares:
        share.donor_id = target.id
        share.donor_name = target.full_name or share.donor_name
        if share.donor_phone == (source.phone or ""):
            share.donor_phone = target.phone or ""
        if share.on_behalf_of == old_name:
            share.on_behalf_of = target.full_name
    for model in (WellShare, SmsDonationRecord):
        for row in (await db.execute(select(model).where(model.donation_id.in_(ids)))).scalars():
            row.donor_id = target.id
    for line in lines:
        if line.status == DonationStatus.CONFIRMED:
            # Same TRY amount the donation added to the old card, whatever its currency.
            added = int((line.payment_details or {}).get("donor_total_cents", line.amount_cents))
            remove_from_donor(source, line)
            target.total_donations = (target.total_donations or 0) + 1
            target.total_donated_cents = (target.total_donated_cents or 0) + added
        if online and not (line.payment_details or {}).get("paid_by_donor_id"):
            # Who actually paid stays on the receipt after it moves to the donor it was paid for.
            line.payment_details = {**(line.payment_details or {}), "paid_by_donor_id": str(source.id),
                                    "paid_by_name": old_name}
        line.donor = target
    await db.flush()
    for order in orders:
        # The order follows its receipts once none of them is left on the payer's card.
        left = (await db.execute(select(Donation.id).join(
            PaymentOrderItem, Donation.payment_order_item_id == PaymentOrderItem.id).where(
            PaymentOrderItem.order_id == order.id, Donation.donor_id != target.id).limit(1))).first()
        if left is None:
            order.donor_id = target.id
    await _refresh_donation_dates(db, source)
    await _refresh_donation_dates(db, target)
    transfer = await _matched_transfer(db, org_id, donation)
    if transfer:
        await learn_sender(db, org_id, (transfer.suggestion or {}).get("sender"), target.id)
    details = {"donation_id": str(donation.id), "receipt_number": donation.receipt_number, "lines": len(lines),
               "from_donor_id": str(source.id), "to_donor_id": str(target.id)}
    _audit(db, org_id, current_user, "makbuz_tasi", {**details, "donor_id": str(source.id)})
    _audit(db, org_id, current_user, "makbuz_tasindi", {**details, "donor_id": str(target.id)})
    await db.commit()
    return _donation_row(donation, await _staff_names(db, org_id))


class ReceiptStaffIn(BaseModel):
    user_id: Optional[UUID] = None  # None: no staff member ("Web")


@router.post("/donations/{donation_id}/staff")
async def set_receipt_staff(request: Request, donation_id: UUID, payload: ReceiptStaffIn, db: AsyncSession = Depends(get_db),
                            current_user: User = Depends(get_current_user)):
    """STK PRO "personel olarak eşle": makbuzu kesen personeli değiştirir (bütün kalemleriyle)."""
    org_id = _org_id(request)
    ensure_capability(current_user, "receipts.for_others", "Makbuzun personelini değiştirme yetkiniz yok")
    donation = await _staff_receipt(db, org_id, donation_id, current_user)
    if payload.user_id is not None:
        active = (await db.execute(select(User.id).where(
            User.id == payload.user_id, User.organization_id == org_id, User.is_active.is_(True)))).scalar_one_or_none()
        if active is None:
            raise HTTPException(status_code=404, detail="Personel bulunamadı")
    lines = await _receipt_lines(db, org_id, donation)
    old = donation.issued_by_id
    for line in lines:
        line.issued_by_id = payload.user_id
        if (line.payment_details or {}).get("auto_assigned_staff"):
            line.payment_details = {k: v for k, v in line.payment_details.items() if k != "auto_assigned_staff"}
    _audit(db, org_id, current_user, "makbuz_personel_degisti", {
        "donation_id": str(donation.id), "receipt_number": donation.receipt_number, "donor_id": str(donation.donor_id),
        "from_user_id": str(old) if old else None, "to_user_id": str(payload.user_id) if payload.user_id else None})
    await db.commit()
    return _donation_row(donation, await _staff_names(db, org_id))


class EditReceiptIn(BaseModel):
    campaign_id: Optional[UUID] = None
    amount_cents: Optional[int] = Field(default=None, gt=0, le=1_000_000_000)
    reason: str = Field(min_length=3, max_length=500)


def amount_editable(donation: Donation) -> bool:
    """A receipt's amount may be corrected only when no bank transfer or card payment stands behind it."""
    provider = donation.payment_provider or ""
    return (is_staff_receipt(donation) and not provider.startswith("bank:")
            and not (donation.payment_details or {}).get("bank_transaction_id"))


@router.post("/donations/{donation_id}/edit")
async def edit_receipt(request: Request, donation_id: UUID, payload: EditReceiptIn, db: AsyncSession = Depends(get_db),
                       current_user: User = Depends(get_current_user)):
    """STK PRO "makbuzu düzenle": bir kalemin kampanyasını ve (elle makbuzda) tutarını düzeltir; makbuz no aynı kalır."""
    from app.models.kurban import KurbanCampaign, KurbanShare
    from app.models.membership import MemberDue
    from app.models.orphan import OrphanSponsorship
    from app.models.sponsorship import PledgeInstallment
    from app.services.donation_hooks import on_donation_confirmed
    from app.services.fx import add_to_campaign, add_to_donor

    org_id = _org_id(request)
    ensure_capability(current_user, "receipts.cancel", "Makbuz düzeltme yetkiniz yok")
    donation = await _staff_receipt(db, org_id, donation_id, current_user)
    staff = is_staff_receipt(donation)
    if not (donation.status == DonationStatus.CONFIRMED or (staff and donation.status == DonationStatus.PENDING)):
        raise HTTPException(status_code=409, detail="İptal edilmiş makbuz düzenlenemez")

    new_campaign = donation.campaign
    if payload.campaign_id and payload.campaign_id != donation.campaign_id:
        new_campaign = (await db.execute(select(Campaign).where(
            Campaign.id == payload.campaign_id, Campaign.organization_id == org_id).with_for_update())).scalar_one_or_none()
        if not new_campaign:
            raise HTTPException(status_code=404, detail="Kampanya bulunamadı")
    new_amount = payload.amount_cents or donation.amount_cents
    if new_amount != donation.amount_cents and not amount_editable(donation):
        raise HTTPException(status_code=409, detail="Tutar banka hareketine veya kart ödemesine bağlı; değiştirilemez. Yalnız kalemi düzeltebilirsiniz")
    campaign_changed = new_campaign.id != donation.campaign_id
    if not campaign_changed and new_amount == donation.amount_cents:
        raise HTTPException(status_code=422, detail="Değişiklik yok")

    if (await db.execute(select(KurbanCampaign.id).where(
            KurbanCampaign.organization_id == org_id,
            KurbanCampaign.donation_campaign_id.in_({donation.campaign_id, new_campaign.id})).limit(1))).first():
        raise HTTPException(status_code=409, detail="Kurban kalemindeki makbuz düzenlenemez; Kurban modülünden düzeltin veya iptal edip yeniden kesin")
    for model in (KurbanShare, PledgeInstallment, MemberDue, OrphanSponsorship):
        if (await db.execute(select(model.id).where(model.donation_id == donation.id).limit(1))).first():
            raise HTTPException(status_code=409, detail="Makbuz bir kurban, taksit, aidat veya yetim kaydına bağlı; iptal edip yeniden kesin")

    old_campaign, old_amount = donation.campaign, donation.amount_cents
    donor = donation.donor
    confirmed = donation.status == DonationStatus.CONFIRMED
    if confirmed:
        try:
            await on_donation_cancelled(db, donation)
        except DonationEffectsLocked as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        await reverse_totals(db, donation, old_campaign, donor)
    donation.campaign = new_campaign
    donation.campaign_id = new_campaign.id
    donation.amount_cents = new_amount
    if confirmed:
        await add_to_campaign(db, donation, new_campaign)
        if donor:
            await add_to_donor(db, donor, donation)
        await on_donation_confirmed(db, donation, donor)
    reason = sanitize_public_text(payload.reason)
    change = {
        "at": datetime.now(timezone.utc).isoformat(), "by": str(current_user.id), "reason": reason,
        "from_campaign_id": str(old_campaign.id) if old_campaign else None, "to_campaign_id": str(new_campaign.id),
        "from_amount_cents": old_amount, "to_amount_cents": new_amount,
    }
    details = dict(donation.payment_details or {})
    details["edits"] = [*(details.get("edits") or []), change]
    donation.payment_details = details
    _audit(db, org_id, current_user, "makbuz_duzenle", {
        **change, "donation_id": str(donation.id), "receipt_number": donation.receipt_number,
        "donor_id": str(donation.donor_id), "currency": donation.currency,
        "from_campaign": old_campaign.title if old_campaign else None, "to_campaign": new_campaign.title})
    await db.commit()
    return _donation_row(donation, await _staff_names(db, org_id))


class OnlineReceiptSettingsIn(BaseModel):
    auto_staff: bool


@router.get("/donations-online-settings")
async def get_online_receipt_settings(request: Request, db: AsyncSession = Depends(get_db),
                                      current_user: User = Depends(get_current_user)):
    from app.models.organization import Organization

    org = await db.get(Organization, _org_id(request))
    return {"auto_staff": online_auto_staff(org)}


@router.put("/donations-online-settings")
async def set_online_receipt_settings(request: Request, payload: OnlineReceiptSettingsIn, db: AsyncSession = Depends(get_db),
                                      current_user: User = Depends(get_current_user)):
    """Online kart makbuzları bağışçının temsilcisine otomatik yazılsın mı."""
    from app.models.organization import Organization

    org_id = _org_id(request)
    ensure_capability(current_user, "settings.manage", "Kurum ayarlarını değiştirme yetkiniz yok")
    org = await db.get(Organization, org_id)
    org.settings = {**(org.settings or {}), "online_auto_staff": payload.auto_staff}
    _audit(db, org_id, current_user, "online_temsilci_atama", {"auto_staff": payload.auto_staff})
    await db.commit()
    return {"auto_staff": payload.auto_staff}


def online_auto_staff(org) -> bool:
    """Off: online card receipts stay without a staff member until someone assigns one."""
    return (getattr(org, "settings", None) or {}).get("online_auto_staff", True) is not False
