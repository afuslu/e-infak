"""Kurban firmaları ve süreli paylaşım bağlantıları.

Bir bağlantı, giriş istemeyen tek bir sayfa açar: özet, alınan ürünler, ödeme (IBAN) bilgisi,
hissedar başına sertifika ve kesim videoları. Üç kullanım:

- reseller (bayi / aracı): o bayinin getirdiği hisseler; IBAN = derneğin hesabı (bayi derneğe öder)
- slaughterer (kesimci firma): kesimi o firmaya verilen kampanyaların hisseleri; IBAN = firmanın hesabı
- donor (bağışçı): yalnız kendi hisseleri; IBAN gösterilmez

Bağlantı süresi dolunca ya da iptal edilince 410 döner; sertifika yalnız bağlantının kapsadığı
hisse için üretilir.
"""
from __future__ import annotations

import secrets
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, List, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_capability, require_feature, require_module
from app.core.db import get_db
from app.core.plans import Feature
from app.models.audit_log import AuditLog
from app.models.channels import DonationVideo
from app.models.donation import Donor
from app.models.kurban import (
    KURBAN_TYPES, LINK_AUDIENCES, PARTNER_KINDS, KurbanAnimal, KurbanCampaign, KurbanPartner, KurbanShare,
    KurbanShareLink,
)
from app.models.organization import Organization
from app.models.user import User
from app.utils.content import sanitize_public_text

router = APIRouter(prefix="/kurban", tags=["kurban-links"], dependencies=[Depends(require_feature(Feature.KURBAN))])
public_router = APIRouter(prefix="/public/kurban-link", tags=["kurban-links-public"])

READ = Depends(require_module("kurban", write=False))
WRITE = Depends(require_module("kurban"))
MANAGE = [Depends(require_capability("kurban.manage"))]
MAX_SHARES = 3000
PUBLIC_HEADERS = {"Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow"}


def _org_id(request: Request) -> UUID:
    return UUID(request.state.organization_id)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _clean_iban(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    raw = "".join(value.split()).upper()
    return " ".join(raw[i:i + 4] for i in range(0, len(raw), 4))


# --- Firmalar -------------------------------------------------------------------------------

class PartnerIn(BaseModel):
    kind: Literal["reseller", "slaughterer"] = "reseller"
    name: str = Field(min_length=2, max_length=200)
    logo_url: Optional[str] = Field(default=None, max_length=500)
    phone: Optional[str] = Field(default=None, max_length=30)
    website: Optional[str] = Field(default=None, max_length=200)
    bank_name: Optional[str] = Field(default=None, max_length=120)
    iban: Optional[str] = Field(default=None, max_length=40)
    account_holder: Optional[str] = Field(default=None, max_length=200)
    notes: Optional[str] = Field(default=None, max_length=1000)
    is_active: bool = True

    @field_validator("name", "phone", "website", "bank_name", "account_holder", "notes", mode="before")
    @classmethod
    def clean(cls, value):
        return sanitize_public_text(value).strip() if value else None

    @field_validator("logo_url", mode="before")
    @classmethod
    def clean_logo(cls, value):
        value = (value or "").strip()
        if value and not (value.startswith("/") or value.startswith("https://") or value.startswith("http://")):
            raise ValueError("Logo adresi / ya da http(s):// ile başlamalı")
        return value or None

    @field_validator("iban", mode="before")
    @classmethod
    def check_iban(cls, value):
        value = _clean_iban(value)
        if value and not (15 <= len(value.replace(" ", "")) <= 34 and value.replace(" ", "").isalnum()):
            raise ValueError("IBAN geçersiz görünüyor")
        return value


def _partner_out(p: KurbanPartner, share_count: int = 0) -> dict:
    return {
        "id": str(p.id), "kind": p.kind, "kind_label": PARTNER_KINDS.get(p.kind, p.kind), "name": p.name,
        "logo_url": p.logo_url, "phone": p.phone, "website": p.website, "bank_name": p.bank_name, "iban": p.iban,
        "account_holder": p.account_holder, "notes": p.notes, "is_active": p.is_active, "share_count": share_count,
        "created_at": p.created_at,
    }


async def _partner(db: AsyncSession, org_id: UUID, partner_id: UUID) -> KurbanPartner:
    row = (await db.execute(select(KurbanPartner).where(
        KurbanPartner.id == partner_id, KurbanPartner.organization_id == org_id))).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Firma bulunamadı")
    return row


@router.get("/partners")
async def list_partners(request: Request, kind: Optional[Literal["reseller", "slaughterer"]] = None,
                        db: AsyncSession = Depends(get_db), _: User = READ):
    org_id = _org_id(request)
    query = select(KurbanPartner).where(KurbanPartner.organization_id == org_id)
    if kind:
        query = query.where(KurbanPartner.kind == kind)
    partners = (await db.execute(query.order_by(KurbanPartner.is_active.desc(), KurbanPartner.name))).scalars().all()
    counts = dict((await db.execute(
        select(KurbanShare.partner_id, func.count(KurbanShare.id))
        .where(KurbanShare.organization_id == org_id, KurbanShare.partner_id.is_not(None))
        .group_by(KurbanShare.partner_id))).all())
    return {"items": [_partner_out(p, counts.get(p.id, 0)) for p in partners], "kinds": PARTNER_KINDS}


@router.post("/partners", status_code=status.HTTP_201_CREATED, dependencies=MANAGE)
async def create_partner(request: Request, payload: PartnerIn, db: AsyncSession = Depends(get_db),
                         current_user: User = WRITE):
    org_id = _org_id(request)
    partner = KurbanPartner(organization_id=org_id, **payload.model_dump())
    db.add(partner)
    await db.flush()
    db.add(AuditLog(organization_id=org_id, user_id=current_user.id, action="kurban_firma_olustur",
                    details={"partner_id": str(partner.id), "name": partner.name}))
    await db.commit()
    return _partner_out(partner)


@router.put("/partners/{partner_id}", dependencies=MANAGE)
async def update_partner(request: Request, partner_id: UUID, payload: PartnerIn, db: AsyncSession = Depends(get_db),
                         current_user: User = WRITE):
    org_id = _org_id(request)
    partner = await _partner(db, org_id, partner_id)
    for key, value in payload.model_dump().items():
        setattr(partner, key, value)
    db.add(AuditLog(organization_id=org_id, user_id=current_user.id, action="kurban_firma_guncelle",
                    details={"partner_id": str(partner.id)}))
    await db.commit()
    return _partner_out(partner)


@router.delete("/partners/{partner_id}", status_code=status.HTTP_204_NO_CONTENT,
               dependencies=[Depends(require_capability("kurban.delete"))])
async def delete_partner(request: Request, partner_id: UUID, db: AsyncSession = Depends(get_db),
                         current_user: User = WRITE):
    """Firma silinir; hisselerdeki ve kampanyalardaki bağı boşalır, firmanın bağlantıları kapanır."""
    org_id = _org_id(request)
    partner = await _partner(db, org_id, partner_id)
    for share in (await db.execute(select(KurbanShare).where(KurbanShare.partner_id == partner.id))).scalars():
        share.partner_id = None
    for kc in (await db.execute(select(KurbanCampaign).where(KurbanCampaign.slaughter_partner_id == partner.id))).scalars():
        kc.slaughter_partner_id = None
    for link in (await db.execute(select(KurbanShareLink).where(KurbanShareLink.partner_id == partner.id))).scalars():
        await db.delete(link)
    db.add(AuditLog(organization_id=org_id, user_id=current_user.id, action="kurban_firma_sil",
                    details={"partner_id": str(partner.id), "name": partner.name}))
    await db.delete(partner)
    await db.commit()


class SharePartnerIn(BaseModel):
    share_ids: List[UUID] = Field(min_length=1, max_length=1000)
    partner_id: Optional[UUID] = None  # boş: bayi bağı kaldırılır


@router.post("/shares/partner", dependencies=MANAGE)
async def set_share_partner(request: Request, payload: SharePartnerIn, db: AsyncSession = Depends(get_db),
                            current_user: User = WRITE):
    """Seçilen hisselerin getiren bayisini toplu ayarlar (kesilmiş hisseler dahil)."""
    org_id = _org_id(request)
    if payload.partner_id:
        partner = await _partner(db, org_id, payload.partner_id)
        if partner.kind != "reseller":
            raise HTTPException(status_code=409, detail="Hisseye yalnız bayi / aracı firma bağlanabilir")
    shares = (await db.execute(select(KurbanShare).where(
        KurbanShare.organization_id == org_id, KurbanShare.id.in_(payload.share_ids)))).scalars().all()
    if len(shares) != len(set(payload.share_ids)):
        raise HTTPException(status_code=404, detail="Hisselerden bazıları bulunamadı")
    for share in shares:
        share.partner_id = payload.partner_id
    db.add(AuditLog(organization_id=org_id, user_id=current_user.id, action="kurban_hisse_bayi",
                    details={"shares": len(shares), "partner_id": str(payload.partner_id) if payload.partner_id else None}))
    await db.commit()
    return {"updated": len(shares)}


class CampaignPartnerIn(BaseModel):
    slaughter_partner_id: Optional[UUID] = None


@router.put("/campaigns/{campaign_id}/slaughter-partner", dependencies=MANAGE)
async def set_campaign_partner(request: Request, campaign_id: UUID, payload: CampaignPartnerIn,
                               db: AsyncSession = Depends(get_db), current_user: User = WRITE):
    org_id = _org_id(request)
    kc = (await db.execute(select(KurbanCampaign).where(
        KurbanCampaign.id == campaign_id, KurbanCampaign.organization_id == org_id))).scalar_one_or_none()
    if not kc:
        raise HTTPException(status_code=404, detail="Kurban kampanyası bulunamadı")
    if payload.slaughter_partner_id:
        partner = await _partner(db, org_id, payload.slaughter_partner_id)
        if partner.kind != "slaughterer":
            raise HTTPException(status_code=409, detail="Kampanyaya yalnız kesimci firma bağlanabilir")
    kc.slaughter_partner_id = payload.slaughter_partner_id
    db.add(AuditLog(organization_id=org_id, user_id=current_user.id, action="kurban_kampanya_kesimci",
                    details={"kurban_campaign_id": str(kc.id),
                             "partner_id": str(payload.slaughter_partner_id) if payload.slaughter_partner_id else None}))
    await db.commit()
    return {"id": str(kc.id), "slaughter_partner_id": str(kc.slaughter_partner_id) if kc.slaughter_partner_id else None}


# --- Bağlantılar ----------------------------------------------------------------------------

class LinkIn(BaseModel):
    audience: Literal["reseller", "slaughterer", "donor"]
    partner_id: Optional[UUID] = None
    donor_id: Optional[UUID] = None
    campaign_ids: List[UUID] = Field(default_factory=list, max_length=50)
    date_from: Optional[date] = None
    date_to: Optional[date] = None
    # Geçerlilik süresi (saat). 24 saat / 7 gün / 30 gün; en çok 180 gün.
    hours: int = Field(default=24, ge=1, le=24 * 180)

    @model_validator(mode="after")
    def check(self):
        if self.audience == "donor" and not self.donor_id:
            raise ValueError("Bağışçı seçin")
        if self.audience != "donor" and not self.partner_id:
            raise ValueError("Firma seçin")
        if self.date_from and self.date_to and self.date_from > self.date_to:
            raise ValueError("Başlangıç tarihi bitişten sonra olamaz")
        return self


def _link_out(link: KurbanShareLink, partner: Optional[KurbanPartner], donor_name: Optional[str]) -> dict:
    now = _now()
    state = "revoked" if link.revoked_at else ("expired" if link.expires_at <= now else "active")
    return {
        "id": str(link.id), "token": link.token, "path": f"/kurban-baglanti/{link.token}",
        "audience": link.audience, "audience_label": LINK_AUDIENCES.get(link.audience, link.audience),
        "partner_id": str(link.partner_id) if link.partner_id else None,
        "partner_name": partner.name if partner else None,
        "donor_id": str(link.donor_id) if link.donor_id else None, "donor_name": donor_name,
        "campaign_ids": link.campaign_ids or [],
        "date_from": link.date_from, "date_to": link.date_to, "expires_at": link.expires_at,
        "revoked_at": link.revoked_at, "state": state, "view_count": link.view_count,
        "last_viewed_at": link.last_viewed_at, "created_at": link.created_at,
    }


def _donor_name(donor: Optional[Donor]) -> Optional[str]:
    if donor is None:
        return None
    return donor.company_name or " ".join(x for x in (donor.first_name, donor.last_name) if x)


@router.get("/links")
async def list_links(request: Request, partner_id: Optional[UUID] = None, donor_id: Optional[UUID] = None,
                     limit: Annotated[int, Query(ge=1, le=500)] = 200,
                     db: AsyncSession = Depends(get_db), _: User = READ):
    org_id = _org_id(request)
    query = (select(KurbanShareLink, KurbanPartner, Donor)
             .outerjoin(KurbanPartner, KurbanPartner.id == KurbanShareLink.partner_id)
             .outerjoin(Donor, Donor.id == KurbanShareLink.donor_id)
             .where(KurbanShareLink.organization_id == org_id))
    if partner_id:
        query = query.where(KurbanShareLink.partner_id == partner_id)
    if donor_id:
        query = query.where(KurbanShareLink.donor_id == donor_id)
    rows = (await db.execute(query.order_by(KurbanShareLink.created_at.desc()).limit(limit))).all()
    return {"items": [_link_out(link, partner, _donor_name(donor)) for link, partner, donor in rows]}


@router.post("/links", status_code=status.HTTP_201_CREATED, dependencies=MANAGE)
async def create_link(request: Request, payload: LinkIn, db: AsyncSession = Depends(get_db),
                      current_user: User = WRITE):
    org_id = _org_id(request)
    partner, donor = None, None
    if payload.audience == "donor":
        donor = (await db.execute(select(Donor).where(
            Donor.id == payload.donor_id, Donor.organization_id == org_id))).scalar_one_or_none()
        if not donor:
            raise HTTPException(status_code=404, detail="Bağışçı bulunamadı")
    else:
        partner = await _partner(db, org_id, payload.partner_id)
        if partner.kind != payload.audience:
            raise HTTPException(status_code=409, detail=(
                "Seçilen firma bir bayi değil" if payload.audience == "reseller" else "Seçilen firma bir kesimci değil"))
    if payload.campaign_ids:
        found = set((await db.execute(select(KurbanCampaign.id).where(
            KurbanCampaign.organization_id == org_id, KurbanCampaign.id.in_(payload.campaign_ids)))).scalars().all())
        if len(found) != len(set(payload.campaign_ids)):
            raise HTTPException(status_code=404, detail="Kampanyalardan bazıları bulunamadı")
    link = KurbanShareLink(
        organization_id=org_id, token=secrets.token_urlsafe(24), audience=payload.audience,
        partner_id=partner.id if partner else None, donor_id=donor.id if donor else None,
        campaign_ids=[str(c) for c in dict.fromkeys(payload.campaign_ids)],
        date_from=datetime.combine(payload.date_from, time.min, tzinfo=timezone.utc) if payload.date_from else None,
        date_to=datetime.combine(payload.date_to, time.max, tzinfo=timezone.utc) if payload.date_to else None,
        expires_at=_now() + timedelta(hours=payload.hours), created_by=current_user.id,
    )
    db.add(link)
    await db.flush()
    db.add(AuditLog(organization_id=org_id, user_id=current_user.id, action="kurban_baglanti_olustur",
                    details={"link_id": str(link.id), "audience": link.audience, "hours": payload.hours}))
    await db.commit()
    await db.refresh(link)
    return _link_out(link, partner, _donor_name(donor))


@router.post("/links/{link_id}/revoke", dependencies=MANAGE)
async def revoke_link(request: Request, link_id: UUID, db: AsyncSession = Depends(get_db), current_user: User = WRITE):
    org_id = _org_id(request)
    link = (await db.execute(select(KurbanShareLink).where(
        KurbanShareLink.id == link_id, KurbanShareLink.organization_id == org_id))).scalar_one_or_none()
    if not link:
        raise HTTPException(status_code=404, detail="Bağlantı bulunamadı")
    if not link.revoked_at:
        link.revoked_at = _now()
        db.add(AuditLog(organization_id=org_id, user_id=current_user.id, action="kurban_baglanti_iptal",
                        details={"link_id": str(link.id)}))
        await db.commit()
    return {"id": str(link.id), "revoked_at": link.revoked_at}


# --- Herkese açık sayfa --------------------------------------------------------------------

async def _live_link(db: AsyncSession, token: str) -> KurbanShareLink:
    if not token or len(token) > 64:
        raise HTTPException(status_code=404, detail="Bağlantı bulunamadı")
    link = (await db.execute(select(KurbanShareLink).where(KurbanShareLink.token == token))).scalar_one_or_none()
    if not link:
        raise HTTPException(status_code=404, detail="Bağlantı bulunamadı")
    if link.revoked_at or link.expires_at <= _now():
        raise HTTPException(status_code=410, detail="Bu bağlantının süresi dolmuş")
    return link


def _share_conditions(link: KurbanShareLink) -> list:
    conditions = [KurbanShare.organization_id == link.organization_id]
    if link.audience == "reseller":
        conditions.append(KurbanShare.partner_id == link.partner_id)
    elif link.audience == "slaughterer":
        conditions.append(KurbanShare.campaign_id.in_(
            select(KurbanCampaign.id).where(KurbanCampaign.slaughter_partner_id == link.partner_id)))
    else:
        conditions.append(KurbanShare.donor_id == link.donor_id)
    if link.campaign_ids:
        conditions.append(KurbanShare.campaign_id.in_([UUID(c) for c in link.campaign_ids]))
    if link.date_from:
        conditions.append(KurbanShare.created_at >= link.date_from)
    if link.date_to:
        conditions.append(KurbanShare.created_at <= link.date_to)
    return conditions


def _org_bank(org: Organization, org_settings) -> Optional[dict]:
    iban = org.iban or (getattr(org_settings, "bank1_iban", None) if org_settings else None)
    if not iban:
        return None
    bank = org.bank_name if org.iban else getattr(org_settings, "bank1_name", None)
    return {"iban": _clean_iban(iban), "account_holder": org.account_holder or org.name, "bank_name": bank}


def _partner_bank(partner: Optional[KurbanPartner]) -> Optional[dict]:
    if not partner or not partner.iban:
        return None
    return {"iban": partner.iban, "account_holder": partner.account_holder or partner.name, "bank_name": partner.bank_name}


@public_router.get("/{token}")
async def public_link(token: str, db: AsyncSession = Depends(get_db)):
    from app.api.v1.kurban import _card_data
    from app.models.organization_settings import OrganizationSettings
    from app.services.sms_service import site_url

    link = await _live_link(db, token)
    org = await db.get(Organization, link.organization_id)
    org_settings = (await db.execute(select(OrganizationSettings).where(
        OrganizationSettings.organization_id == org.id))).scalar_one_or_none()
    partner = await db.get(KurbanPartner, link.partner_id) if link.partner_id else None
    donor = await db.get(Donor, link.donor_id) if link.donor_id else None

    shares = list((await db.execute(select(KurbanShare).where(*_share_conditions(link))
                                    .order_by(KurbanShare.created_at).limit(MAX_SHARES))).scalars().all())
    cards = {c["share_id"]: c for c in await _card_data(db, shares)}
    campaigns = {c.id: c for c in (await db.execute(select(KurbanCampaign).where(
        KurbanCampaign.id.in_({s.campaign_id for s in shares if s.campaign_id})))).scalars().all()} if shares else {}
    animal_ids = {s.animal_id for s in shares if s.animal_id}
    videos: dict = {}
    if animal_ids:
        rows = (await db.execute(
            select(DonationVideo.kurban_animal_id, DonationVideo.id)
            .where(DonationVideo.kurban_animal_id.in_(animal_ids), DonationVideo.status == "ready")
            .order_by(DonationVideo.created_at))).all()
        for animal_id, video_id in rows:
            videos.setdefault(animal_id, []).append(video_id)
    external = {a.id: a.video_url for a in (await db.execute(select(KurbanAnimal).where(
        KurbanAnimal.id.in_(animal_ids), KurbanAnimal.video_url.is_not(None)))).scalars().all()} if animal_ids else {}

    from app.services.videos import watch_path

    # Ürünler: kampanya başına sipariş (makbuz) ve adet (hisse); açılınca kurban türü kırılımı.
    products: dict = {}
    certificates = []
    for s in shares:
        kc = campaigns.get(s.campaign_id)
        key = str(s.campaign_id) if s.campaign_id else "-"
        product = products.setdefault(key, {
            "id": key, "title": kc.title if kc else "Kurban", "orders": set(), "quantity": 0, "types": {}})
        product["orders"].add(str(s.donation_id or s.id))
        product["quantity"] += 1
        label = KURBAN_TYPES.get(s.kurban_type, s.kurban_type)
        product["types"][label] = product["types"].get(label, 0) + 1
        card = cards.get(str(s.id)) or {}
        video_ids = videos.get(s.animal_id, [])
        video_url = (watch_path(video_ids[0], s.donor_id) if video_ids else external.get(s.animal_id)) or None
        when = card.get("date")
        certificates.append({
            "id": str(s.id), "product_id": key, "name": card.get("name") or s.donor_name,
            "kurban_type": label, "animal_label": card.get("animal_label"), "number": card.get("number") or None,
            "date": when.date().isoformat() if isinstance(when, datetime) else None,
            "slaughtered": s.status.value == "slaughtered",
            "video_count": len(video_ids) or (1 if external.get(s.animal_id) else 0), "video_url": video_url,
            "image": f"/api/v1/public/kurban-link/{link.token}/cert/{s.id}.png",
        })

    orders = len({str(s.donation_id or s.id) for s in shares})
    link.view_count = (link.view_count or 0) + 1
    link.last_viewed_at = _now()
    await db.commit()

    counterpart = partner.name if partner else _donor_name(donor)
    dates = [s.created_at for s in shares if s.created_at]
    bank = None
    if link.audience == "reseller":
        bank = _org_bank(org, org_settings)
    elif link.audience == "slaughterer":
        bank = _partner_bank(partner)
    return Response(
        content=_json({
            "audience": link.audience, "audience_label": LINK_AUDIENCES.get(link.audience),
            "organization": {
                "name": org.name, "logo_url": org.logo_url, "phone": org.phone or getattr(org_settings, "contact_phone", None),
                "website": site_url(org), "primary_color": org.theme_primary_color or "#065f46",
            },
            "partner": {"name": partner.name, "logo_url": partner.logo_url, "phone": partner.phone,
                        "website": partner.website, "kind_label": PARTNER_KINDS.get(partner.kind)} if partner else None,
            "counterpart": counterpart,
            "expires_at": link.expires_at.isoformat(),
            "date_from": (link.date_from or (min(dates) if dates else None)),
            "date_to": (link.date_to or (max(dates) if dates else None)),
            "summary": {"orders": orders, "quantity": len(shares), "truncated": len(shares) >= MAX_SHARES},
            "products": [
                {"id": p["id"], "title": p["title"], "orders": len(p["orders"]), "quantity": p["quantity"],
                 "types": [{"label": k, "quantity": v} for k, v in sorted(p["types"].items())]}
                for p in products.values()
            ],
            "bank": bank,
            "certificates": certificates,
        }),
        media_type="application/json", headers=PUBLIC_HEADERS,
    )


def _json(payload: dict) -> str:
    import json

    def default(value):
        if isinstance(value, (datetime, date)):
            return value.date().isoformat() if isinstance(value, datetime) else value.isoformat()
        if isinstance(value, UUID):
            return str(value)
        raise TypeError(type(value))

    return json.dumps(payload, default=default, ensure_ascii=False)


@public_router.get("/{token}/cert/{share_id}.png")
async def public_certificate(token: str, share_id: UUID, download: bool = False, db: AsyncSession = Depends(get_db)):
    from app.api.v1.kurban import _card_data
    from app.utils.kurban_certificate_image import render_share_certificate

    link = await _live_link(db, token)
    share = (await db.execute(select(KurbanShare).where(KurbanShare.id == share_id, *_share_conditions(link)))
             ).scalar_one_or_none()
    if not share:
        raise HTTPException(status_code=404, detail="Sertifika bulunamadı")
    org = await db.get(Organization, link.organization_id)
    card = (await _card_data(db, [share]))[0]
    headers = {"Cache-Control": "private, max-age=300", "X-Robots-Tag": "noindex, nofollow"}
    if download:
        headers["Content-Disposition"] = f'attachment; filename="kurban-sertifika-{str(share.id)[:8]}.png"'
    return Response(content=render_share_certificate(card, org.name, organization=org),
                    media_type="image/png", headers=headers)
