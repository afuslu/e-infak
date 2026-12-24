"""Idempotent baseline defaults for newly created and existing organisations.

Only applies safe platform defaults, the neutral "Hayır Kapısı" site layout
and generic template records. Never copies tenant-specific secrets, credentials,
IBANs, contact details, fake statistics/testimonials, or branded texts.
"""
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.cms import SitePage, SitePageRevision
from app.models.organization import Organization
from app.models.organization_settings import OrganizationSettings
from app.models.sms_template import SmsTemplate
from app.services.blocks import validate_blocks
from app.services.site import DEFAULT_DESIGN, DEFAULT_SECTIONS, TEMPLATES, THEME_KITS, design_of
from app.services.sms_service import ensure_default_templates
from app.services.template_hakder import hayir_kapisi, text_page
from app.services.templates import PAGE_BY_KEY, fresh_ids

DEFAULT_PUBLISHED_BY = "platform-default"


DEFAULT_TEMPLATE = "hayir-kapisi"


def _design_for_template(template: str) -> dict:
    if template == DEFAULT_TEMPLATE:
        kit = next(k for k in THEME_KITS if k["key"] == "hakder")
        return design_of({"design": kit["design"]})
    return design_of({"design": DEFAULT_DESIGN})


def default_site_config(template: str, tagline: Optional[str] = None) -> dict:
    tpl = template if template in TEMPLATES else DEFAULT_TEMPLATE
    cfg: dict = {
        "home_sections": list(DEFAULT_SECTIONS[tpl]),
        "show_in_directory": True,
        "design": _design_for_template(tpl),
    }
    if tagline and tagline.strip():
        cfg["tagline"] = tagline.strip()
    return cfg


def _normalize_site_config(org: Organization) -> bool:
    tpl = org.template if org.template in TEMPLATES else DEFAULT_TEMPLATE
    current = org.site if isinstance(org.site, dict) else {}
    has_valid_sections = isinstance(current.get("home_sections"), list)
    # Earlier self-serve trial signup accidentally persisted DEFAULT_SECTIONS verbatim.
    has_template_map_keys = any(k in TEMPLATES for k in current.keys())
    has_design = isinstance(current.get("design"), dict) and bool(current.get("design"))
    if has_valid_sections and not has_template_map_keys and "show_in_directory" in current and has_design:
        return False
    cleaned = {k: v for k, v in current.items() if k not in TEMPLATES}
    if not isinstance(cleaned.get("home_sections"), list):
        cleaned["home_sections"] = list(DEFAULT_SECTIONS[tpl])
    cleaned.setdefault("show_in_directory", True)
    if not (isinstance(cleaned.get("design"), dict) and cleaned.get("design")):
        cleaned["design"] = _design_for_template(tpl)
    org.site = cleaned
    return True


def _clean_default_home(blocks: list[dict]) -> list[dict]:
    """Keep the Hayır Kapısı layout while replacing sample figures/quotes with safe defaults."""
    out: list[dict] = []
    for block in blocks:
        btype = block.get("type")
        if btype == "section":
            children = block.get("children") or []
            if any(child.get("type") == "testimonials" for child in children):
                # Do not publish fabricated donor testimonials on a real organisation's site.
                continue
            new_children = []
            for child in children:
                if child.get("type") == "stats":
                    child = {**child, "props": {"mode": "auto", "variant": "card"}}
                new_children.append(child)
            out.append({**block, "children": new_children})
        elif btype == "contact_form":
            props = {k: v for k, v in (block.get("props") or {}).items() if k not in ("badge_value", "badge_text")}
            out.append({**block, "props": props})
        else:
            out.append(block)
    return out


def _starter_pages(org: Organization) -> tuple[dict[str, tuple[str, str, list[dict]]], dict[str, tuple[str, list[dict]]]]:
    name = org.name or "Dernek"
    legal_name = org.legal_name or name
    org_info = {
        "name": name,
        "legal_name": legal_name,
        "address": org.address,
        "phone": org.phone,
        "email": org.email,
        "site": org.primary_domain,
    }
    content = {
        "announcement": {"text": f"{name} — Online bağış ve faaliyetlerimizi inceleyin", "url": "/bagis"},
        "copyright": f"© {{yıl}} {legal_name}. Tüm hakları saklıdır.",
        "news": {
            "kicker": "Faaliyetler",
            "title": "Faaliyetlerimiz",
            "all_label": "Tüm Faaliyetler",
            "all_url": "/haberler",
            "links": "haberler",
        },
        "support_form": {
            "kicker": "Mesaj Gönderin",
            "title": "Bize ulaşın, sorularınızı yanıtlayalım",
            "image_url": "/demo/orphan.webp",
            "button_label": "Gönder",
        },
    }
    built = hayir_kapisi(content=content, org=org_info)
    special = {
        "home": ("__home__", "Ana sayfa", _clean_default_home(built["home"])),
        "header": ("__header__", "Üst bölüm (header)", built["header"]),
        "footer": ("__footer__", "Alt bölüm (footer)", built["footer"]),
    }
    pages: dict[str, tuple[str, list[dict]]] = {
        slug: (title, blocks) for slug, (title, blocks) in built["pages"].items()
    }
    for key in ("privacy-policy", "faq"):
        template = PAGE_BY_KEY.get(key)
        if template and template["slug"] not in pages:
            pages[template["slug"]] = (template["label"], template["blocks"])
    pages.setdefault(
        "hesap-numaralarimiz",
        (
            "Hesap Numaralarımız",
            text_page(
                "Hesap Numaralarımız",
                "Banka hesap ve IBAN bilgilerimiz yakında burada yayınlanacaktır. "
                "Yönetim panelindeki **Site Ayarları** veya **Site Yapıcı** ekranından hesaplarınızı ekleyebilirsiniz.",
                content,
            ),
        ),
    )
    return special, pages


async def _seed_site_pages(db: AsyncSession, org: Organization) -> bool:
    special, pages = _starter_pages(org)
    now = datetime.now(timezone.utc)
    created_any = False

    existing_kinds = set((await db.execute(
        select(SitePage.kind).where(SitePage.organization_id == org.id, SitePage.kind.in_(("home", "header", "footer")))
    )).scalars().all())
    existing_slugs = set((await db.execute(
        select(SitePage.slug).where(SitePage.organization_id == org.id)
    )).scalars().all())

    to_revise: list[tuple[SitePage, list[dict]]] = []
    # Only organisations on the default Hayır Kapısı template receive its header/footer/home blocks.
    # Choosing "sade" (or another template) preserves that template's own layout.
    if org.template == DEFAULT_TEMPLATE:
        for kind, (slug, title, raw_blocks) in special.items():
            if kind in existing_kinds or slug in existing_slugs:
                continue
            blocks = validate_blocks(fresh_ids(raw_blocks), kind)
            page = SitePage(
                organization_id=org.id,
                kind=kind,
                slug=slug,
                title=title,
                body="",
                blocks=blocks,
                draft_blocks=None,
                is_published=True,
                published_at=now,
                published_by=DEFAULT_PUBLISHED_BY,
                draft_updated_at=now,
                draft_updated_by=DEFAULT_PUBLISHED_BY,
                version=1,
                translations={},
            )
            db.add(page)
            to_revise.append((page, blocks))
            existing_slugs.add(slug)
            created_any = True

    for slug, (title, raw_blocks) in pages.items():
        if slug in existing_slugs:
            continue
        blocks = validate_blocks(fresh_ids(raw_blocks), "page")
        page = SitePage(
            organization_id=org.id,
            kind="page",
            slug=slug,
            title=title,
            body="",
            blocks=blocks,
            draft_blocks=None,
            is_published=True,
            published_at=now,
            published_by=DEFAULT_PUBLISHED_BY,
            draft_updated_at=now,
            draft_updated_by=DEFAULT_PUBLISHED_BY,
            version=1,
            translations={},
        )
        db.add(page)
        to_revise.append((page, blocks))
        existing_slugs.add(slug)
        created_any = True

    if to_revise:
        await db.flush()
        for page, blocks in to_revise:
            db.add(SitePageRevision(
                page_id=page.id,
                organization_id=org.id,
                blocks=blocks,
                created_by=DEFAULT_PUBLISHED_BY,
            ))

    return created_any


async def initialize_organization_defaults(db: AsyncSession, org: Organization) -> dict[str, bool]:
    """Fill only missing baseline defaults so existing organisations keep their setup."""
    changed = {
        "site": False,
        "settings": False,
        "org_settings": False,
        "sms_templates": False,
        "site_pages": False,
    }

    changed["site"] = _normalize_site_config(org)

    org_settings_json = dict(org.settings) if isinstance(org.settings, dict) else {}
    if "online_auto_staff" not in org_settings_json:
        org_settings_json["online_auto_staff"] = True
        changed["settings"] = True
    currencies = org_settings_json.get("enabled_payment_currencies")
    if not isinstance(currencies, list) or not currencies:
        org_settings_json["enabled_payment_currencies"] = ["TRY"]
        changed["settings"] = True
    if changed["settings"]:
        org.settings = org_settings_json

    existing_settings = (await db.execute(
        select(OrganizationSettings).where(OrganizationSettings.organization_id == org.id)
    )).scalar_one_or_none()
    if existing_settings is None:
        db.add(OrganizationSettings(
            organization_id=org.id,
            contact_phone=org.phone,
            contact_email=org.email,
            contact_address=org.address,
            languages=["tr"],
        ))
        changed["org_settings"] = True

    before_count = int((await db.execute(
        select(func.count(SmsTemplate.id)).where(SmsTemplate.organization_id == org.id)
    )).scalar() or 0)
    await ensure_default_templates(db, org.id)
    after_count = int((await db.execute(
        select(func.count(SmsTemplate.id)).where(SmsTemplate.organization_id == org.id)
    )).scalar() or 0)
    changed["sms_templates"] = after_count > before_count

    changed["site_pages"] = await _seed_site_pages(db, org)

    await db.flush()
    return changed
