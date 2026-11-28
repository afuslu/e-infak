from pydantic import BaseModel, Field, field_validator
from typing import Literal, Any, Optional, List, Dict
from datetime import datetime
from uuid import UUID
from pydantic import model_validator
from app.models.campaign import CampaignStatus, CampaignCategory
from app.utils.content import sanitize_long_text
from app.utils.i18n import clean_translations

CAMPAIGN_I18N = ("title", "summary", "story")

CampaignType = Literal["standard", "sponsorship", "kurban", "water_well", "project", "food_package"]
RefCurrency = Literal["TRY", "USD", "EUR", "GBP", "RUB", "SAR", "CHF"]


def _clean_reference_amounts(value):
    if value is None:
        return value
    if not isinstance(value, dict):
        raise ValueError("Referans tutarlar para birimi → kuruş olmalı")
    out = {}
    for currency, cents in value.items():
        if cents in (None, "", 0):
            continue
        cents = int(cents)
        if cents < 0 or cents > 10_000_000_000:
            raise ValueError("Referans tutar geçersiz")
        out[str(currency).upper()] = cents
    return out


class DonationPackage(BaseModel):
    id: str = Field(..., min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    label: str = Field(..., min_length=1, max_length=80)
    amount_cents: int = Field(..., ge=100, le=1_000_000_000)


class DonationOptions(BaseModel):
    """What the donor may choose on the site (see services/donation_options.py)."""
    mode: Literal["free", "fixed", "quantity", "share", "duration", "packages"]
    min_qty: Optional[int] = Field(None, ge=1, le=100)
    max_qty: Optional[int] = Field(None, ge=1, le=100)
    unit_label: Optional[str] = Field(None, max_length=20)
    durations: List[int] = Field(default_factory=list, max_length=12)
    duration_payment: Literal["prepaid", "monthly", "donor_choice"] = "prepaid"
    packages: List[DonationPackage] = Field(default_factory=list, max_length=20)
    intents: List[str] = Field(default_factory=list, max_length=20)
    allow_recurring: bool = False
    allow_on_behalf: bool = False
    allow_note: bool = False

    @field_validator("durations")
    @classmethod
    def clean_durations(cls, value):
        if any(m < 1 or m > 120 for m in value):
            raise ValueError("Süre 1 ile 120 ay arasında olmalı")
        return sorted(set(value))

    @field_validator("intents")
    @classmethod
    def clean_intents(cls, value):
        return list(dict.fromkeys(v.strip()[:60] for v in value if v.strip()))

    @model_validator(mode="after")
    def check_mode(self):
        if self.mode == "duration" and not self.durations:
            raise ValueError("En az bir süre seçeneği girin")
        if self.mode == "packages":
            if not self.packages:
                raise ValueError("En az bir paket girin")
            if len({p.id for p in self.packages}) != len(self.packages):
                raise ValueError("Paket kimlikleri farklı olmalı")
        if (self.min_qty or 1) > (self.max_qty or 100):
            raise ValueError("En az adet, en çok adetten büyük olamaz")
        return self


def _check_donation_options(value):
    """{} clears the options; anything else must be a valid DonationOptions."""
    if not value:
        return value
    return DonationOptions.model_validate(value).model_dump(exclude_none=True)


class CampaignStkFields(BaseModel):
    """STK PRO campaign form: type tabs, reference amounts, web site settings."""
    campaign_type: Optional[CampaignType] = None
    display_name: Optional[str] = Field(None, max_length=300)
    country: Optional[str] = Field(None, max_length=100)
    reference_amounts: Optional[Dict[RefCurrency, int]] = None
    fixed_amount: Optional[bool] = None
    quantity_multiplier: Optional[int] = Field(None, ge=1, le=1000)
    declaration_item: Optional[str] = Field(None, max_length=120)
    groups: Optional[List[str]] = Field(None, max_length=20)
    is_zakat: Optional[bool] = None
    show_on_site: Optional[bool] = None
    tab_id: Optional[UUID] = None
    redirect_mode: Optional[Literal["own", "url", "page"]] = None
    redirect_target: Optional[str] = Field(None, max_length=500)
    seo_title: Optional[str] = Field(None, max_length=200)
    seo_description: Optional[str] = Field(None, max_length=400)
    type_details: Optional[Dict[str, Any]] = None
    donation_options: Optional[Dict[str, Any]] = None

    @field_validator("donation_options", mode="before")
    @classmethod
    def check_donation_options(cls, value):
        return _check_donation_options(value)

    @field_validator("reference_amounts", mode="before")
    @classmethod
    def ref_amounts(cls, value):
        return _clean_reference_amounts(value)

    @field_validator("groups", mode="before")
    @classmethod
    def clean_groups(cls, value):
        if value is None:
            return value
        return [g.strip()[:60] for g in value if isinstance(g, str) and g.strip()]

    @field_validator("display_name", "country", "declaration_item", "redirect_target", "seo_title", "seo_description", mode="before")
    @classmethod
    def blank(cls, value):
        return value.strip() or None if isinstance(value, str) else value

    @model_validator(mode="after")
    def check_redirect(self):
        if self.redirect_mode in ("url", "page") and not self.redirect_target:
            raise ValueError("Yönlendirme adresini yazın")
        if self.redirect_mode == "url" and self.redirect_target and not self.redirect_target.startswith(("https://", "http://", "/")):
            raise ValueError("Yönlendirme adresi http(s):// veya / ile başlamalı")
        if self.fixed_amount and self.reference_amounts is not None and not self.reference_amounts.get("TRY"):
            raise ValueError("Sabit tutar için TL referans tutarını girin")
        return self



class CampaignBase(CampaignStkFields):
    title: str = Field(..., max_length=300)
    summary: str
    story: Optional[str] = None
    category: CampaignCategory = CampaignCategory.GENEL
    target_cents: int = Field(..., ge=0)
    currency: Literal["TRY", "USD", "EUR", "GBP", "SAR", "CHF"] = "TRY"
    cover_image_url: Optional[str] = None
    gallery_urls: List[str] = []
    video_url: Optional[str] = None
    suggested_amounts_cents: List[int] = []
    allow_custom_amount: bool = True
    min_donation_cents: int = Field(default=1000, ge=100)
    is_featured: bool = False
    display_order: int = 0
    show_collected: bool = True
    show_donor_list: bool = True
    start_date: Optional[datetime] = None
    end_date: Optional[datetime] = None
    tags: List[str] = []
    translations: Dict[str, Dict[str, str]] = {}
    checkout_fields_schema: List[Dict[str, Any]] = []

    @field_validator("tags", mode="before")
    @classmethod
    def clean_tags(cls, value):
        return _clean_tags(value) or []

    @field_validator("story", mode="before")
    @classmethod
    def sanitize_story(cls, value: str | None) -> str | None:
        return sanitize_long_text(value)

    @field_validator("translations", mode="before")
    @classmethod
    def clean_i18n(cls, value):
        if value is None:
            return None
        return clean_translations(value, CAMPAIGN_I18N, long_fields=("story",), max_lengths={"title": 300})


def _clean_tags(value):
    """Trimmed, de-duplicated campaign tags (they place a campaign in the site's donation tabs)."""
    if value is None:
        return None
    if not isinstance(value, list):
        raise ValueError("Etiketler liste olmalı")
    out = list(dict.fromkeys(str(v).strip()[:60] for v in value if str(v).strip()))
    if len(out) > 30:
        raise ValueError("En fazla 30 etiket girilebilir")
    return out


class CampaignCreate(CampaignBase):
    slug: Optional[str] = None  # Will be auto-generated from title if not provided
    status: CampaignStatus = CampaignStatus.DRAFT


class CampaignUpdate(CampaignStkFields):
    slug: Optional[str] = Field(None, max_length=200)
    title: Optional[str] = Field(None, max_length=300)
    summary: Optional[str] = None
    story: Optional[str] = None
    category: Optional[CampaignCategory] = None
    status: Optional[CampaignStatus] = None
    target_cents: Optional[int] = Field(None, ge=0)
    currency: Optional[Literal["TRY", "USD", "EUR", "GBP", "SAR", "CHF"]] = None
    cover_image_url: Optional[str] = None
    gallery_urls: Optional[List[str]] = None
    video_url: Optional[str] = None
    suggested_amounts_cents: Optional[List[int]] = None
    allow_custom_amount: Optional[bool] = None
    min_donation_cents: Optional[int] = Field(None, ge=100)
    is_featured: Optional[bool] = None
    display_order: Optional[int] = None
    show_collected: Optional[bool] = None
    show_donor_list: Optional[bool] = None
    start_date: Optional[datetime] = None
    end_date: Optional[datetime] = None
    translations: Optional[Dict[str, Dict[str, str]]] = None
    checkout_fields_schema: Optional[List[Dict[str, Any]]] = None
    tags: Optional[List[str]] = None

    @field_validator("tags", mode="before")
    @classmethod
    def clean_tags(cls, value):
        return _clean_tags(value)

    @field_validator("story", mode="before")
    @classmethod
    def sanitize_story(cls, value: str | None) -> str | None:
        return sanitize_long_text(value)

    @field_validator("translations", mode="before")
    @classmethod
    def clean_i18n(cls, value):
        if value is None:
            return None
        return clean_translations(value, CAMPAIGN_I18N, long_fields=("story",), max_lengths={"title": 300})


class CampaignResponse(CampaignBase):
    campaign_type: str = "standard"
    reference_amounts: Dict[str, int] = {}
    fixed_amount: bool = False
    groups: List[str] = []
    is_zakat: bool = False
    show_on_site: bool = True
    redirect_mode: str = "own"
    type_details: Dict[str, Any] = {}
    donation_options: Dict[str, Any] = {}
    id: UUID
    organization_id: UUID
    slug: str
    status: CampaignStatus
    collected_cents: int
    created_at: datetime
    updated_at: Optional[datetime] = None
    
    # Computed fields
    target_lira: float
    collected_lira: float
    progress_percentage: float

    class Config:
        from_attributes = True


class CampaignStats(BaseModel):
    total_campaigns: int = 0
    active_count: int = 0
    featured_count: int = 0
    completed_count: int = 0
    draft_count: int = 0
    paused_count: int = 0
    total_collected_cents: int = 0


class CampaignListResponse(BaseModel):
    items: List[CampaignResponse]
    total: int
    page: int
    page_size: int
    total_pages: int
    stats: Optional[CampaignStats] = None
