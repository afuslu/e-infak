"""Organisation baseline defaults: idempotency, safe templates, Hayır Kapısı default, and Sade option."""
import json
import uuid

import httpx
import pytest
from sqlalchemy import select

from app.core.security import get_password_hash
from app.models.campaign import Campaign
from app.models.cms import SitePage
from app.models.organization import Organization
from app.models.organization_settings import OrganizationSettings
from app.models.platform import PlatformUser
from app.models.sms_template import SmsTemplate
from app.services.org_defaults import initialize_organization_defaults
from app.services.site import DEFAULT_SECTIONS, TEMPLATES
from app.services.sms_service import SMS_EVENTS

EXPECTED_HAYIR_KAPISI_SLUGS = {
    "__home__",
    "__header__",
    "__footer__",
    "bagis",
    "mesafeli-bagis-sozlesmesi",
    "iade-ve-iptal-kosullari",
    "cerez-politikasi",
    "gizlilik-politikasi",
    "sss",
    "hesap-numaralarimiz",
}
EXPECTED_LEGAL_AND_UTIL_SLUGS = {
    "bagis",
    "mesafeli-bagis-sozlesmesi",
    "iade-ve-iptal-kosullari",
    "cerez-politikasi",
    "gizlilik-politikasi",
    "sss",
    "hesap-numaralarimiz",
}


@pytest.fixture
async def http(db_session, monkeypatch):
    from app.core.config import settings
    from app.core.db import engine
    from app.services import passwords

    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", False)

    async def _no_email(*args, **kwargs):
        return False

    monkeypatch.setattr(passwords, "send_credentials_email", _no_email)
    from app.main import app

    await engine.dispose()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://e-infak.org") as client:
        yield client


async def _make_org(db, template="hayir-kapisi", **overrides) -> Organization:
    slug = f"org-{uuid.uuid4().hex[:6]}"
    org = Organization(
        slug=slug,
        subdomain=slug,
        name="Örnek Dernek",
        legal_name="Örnek Yardım Derneği",
        email=f"info@{slug}.org",
        phone="+90 212 000 00 00",
        primary_domain=f"{slug}.e-infak.org",
        plan="ileri",
        template=template,
        **overrides,
    )
    db.add(org)
    await db.flush()
    return org


async def test_initialize_defaults_fills_missing_without_hakder_leaks(db_session):
    org = await _make_org(db_session, site=DEFAULT_SECTIONS, settings={})
    changed = await initialize_organization_defaults(db_session, org)
    assert changed == {
        "site": True,
        "settings": True,
        "org_settings": True,
        "sms_templates": True,
        "site_pages": True,
    }

    assert isinstance(org.site.get("home_sections"), list)
    assert org.site["show_in_directory"] is True
    assert isinstance(org.site.get("design"), dict) and org.site["design"]["radius"] == "pill"
    assert not any(key in TEMPLATES for key in org.site)
    assert org.settings == {"online_auto_staff": True, "enabled_payment_currencies": ["TRY"]}

    org_settings = (await db_session.execute(
        select(OrganizationSettings).where(OrganizationSettings.organization_id == org.id)
    )).scalar_one()
    assert org_settings.contact_email == org.email
    assert org_settings.contact_phone == org.phone
    assert org_settings.languages == ["tr"]

    templates = (await db_session.execute(
        select(SmsTemplate).where(SmsTemplate.organization_id == org.id)
    )).scalars().all()
    assert set(SMS_EVENTS.keys()).issubset({t.event_key for t in templates if t.event_key})
    assert all("hakder" not in (t.body or "").lower() for t in templates)

    pages = (await db_session.execute(
        select(SitePage).where(SitePage.organization_id == org.id)
    )).scalars().all()
    by_slug = {p.slug: p for p in pages}
    assert EXPECTED_HAYIR_KAPISI_SLUGS <= set(by_slug.keys())
    assert all(p.is_published and p.blocks for p in pages)

    home_json = json.dumps(by_slug["__home__"].blocks, ensure_ascii=False)
    assert '"mode": "auto"' in home_json
    assert "Murat C." not in home_json and "70k" not in home_json
    assert "Örnek Yardım Derneği" in json.dumps(by_slug["mesafeli-bagis-sozlesmesi"].blocks, ensure_ascii=False)
    assert "TR00" not in json.dumps(by_slug["hesap-numaralarimiz"].blocks, ensure_ascii=False)
    assert "hakder" not in json.dumps([p.blocks for p in pages], ensure_ascii=False).lower()

    # Second run is a no-op.
    second = await initialize_organization_defaults(db_session, org)
    assert second == {
        "site": False,
        "settings": False,
        "org_settings": False,
        "sms_templates": False,
        "site_pages": False,
    }


async def test_initialize_defaults_preserves_existing_values_and_pages(db_session):
    custom_home = [{"id": "custom-1", "type": "heading", "props": {"text": "Özel Ana Sayfa", "level": "h1"}}]
    org = await _make_org(
        db_session,
        template="sade",
        site={
            "home_sections": ["campaigns"],
            "show_in_directory": False,
            "design": {"radius": "large"},
            "redirects": [{"from": "/a", "to": "/b"}],
        },
        settings={"online_auto_staff": False, "enabled_payment_currencies": ["TRY", "USD", "EUR"]},
    )
    db_session.add(OrganizationSettings(
        organization_id=org.id,
        contact_email="custom@example.org",
        languages=["tr", "en"],
    ))
    db_session.add(SitePage(
        organization_id=org.id,
        kind="home",
        slug="__home__",
        title="Ana sayfa",
        blocks=custom_home,
        is_published=True,
    ))
    await db_session.flush()

    changed = await initialize_organization_defaults(db_session, org)
    assert changed["site"] is False
    assert changed["settings"] is False
    assert changed["org_settings"] is False
    assert changed["sms_templates"] is True
    assert changed["site_pages"] is True

    slugs = set((await db_session.execute(
        select(SitePage.slug).where(SitePage.organization_id == org.id)
    )).scalars().all())
    assert "__header__" not in slugs and "__footer__" not in slugs
    assert EXPECTED_LEGAL_AND_UTIL_SLUGS <= slugs

    home = (await db_session.execute(
        select(SitePage).where(SitePage.organization_id == org.id, SitePage.kind == "home")
    )).scalar_one()
    assert home.blocks == custom_home
    assert org.site["design"] == {"radius": "large"}
    assert org.settings == {"online_auto_staff": False, "enabled_payment_currencies": ["TRY", "USD", "EUR"]}


async def test_platform_create_defaults_to_hayir_kapisi_and_allows_sade(db_session, http):
    password = "dogru-sifre-123456"
    op = PlatformUser(
        email=f"op-{uuid.uuid4().hex[:6]}@e-infak.org",
        full_name="Op",
        hashed_password=get_password_hash(password),
    )
    db_session.add(op)
    await db_session.commit()
    token = (await http.post("/api/v1/platform/auth/login", json={"email": op.email, "password": password})).json()["access_token"]
    auth = {"Authorization": f"Bearer {token}"}

    # Default creation omits template -> Hayır Kapısı + green/red palette + full pages.
    sub = f"pl-{uuid.uuid4().hex[:6]}"
    res = await http.post("/api/v1/platform/organizations", headers=auth, json={
        "name": "Yeni Platform Derneği",
        "subdomain": sub,
        "email": f"info@{sub}.org",
        "plan": "ileri",
        "admin_email": f"admin@{sub}.org",
        "admin_first_name": "Ali",
        "seed_demo": True,
    })
    assert res.status_code == 201, res.text
    org_id = uuid.UUID(res.json()["organization"]["id"])
    org = await db_session.get(Organization, org_id)
    assert org.template == "hayir-kapisi"
    assert org.theme_primary_color == "#136938"
    assert org.theme_accent_color == "#DC3545"
    assert org.site["design"]["radius"] == "pill"
    assert org.settings["online_auto_staff"] is True
    assert org.settings["enabled_payment_currencies"] == ["TRY"]
    campaigns = (await db_session.execute(select(Campaign).where(Campaign.organization_id == org_id))).scalars().all()
    assert len(campaigns) == 3
    assert all(c.donation_options.get("mode") == "free" and c.reference_amounts.get("TRY") for c in campaigns)
    slugs = set((await db_session.execute(
        select(SitePage.slug).where(SitePage.organization_id == org_id)
    )).scalars().all())
    assert EXPECTED_HAYIR_KAPISI_SLUGS <= slugs

    # Explicit "sade" choice keeps Sade layout without forcing Hayır Kapısı chrome.
    sade_sub = f"sd-{uuid.uuid4().hex[:6]}"
    sade_res = await http.post("/api/v1/platform/organizations", headers=auth, json={
        "name": "Sade Dernek",
        "subdomain": sade_sub,
        "email": f"info@{sade_sub}.org",
        "template": "sade",
        "admin_email": f"admin@{sade_sub}.org",
        "admin_first_name": "Zeynep",
        "seed_demo": True,
    })
    assert sade_res.status_code == 201, sade_res.text
    sade_id = uuid.UUID(sade_res.json()["organization"]["id"])
    sade_org = await db_session.get(Organization, sade_id)
    assert sade_org.template == "sade"
    sade_slugs = set((await db_session.execute(
        select(SitePage.slug).where(SitePage.organization_id == sade_id)
    )).scalars().all())
    assert "__home__" not in sade_slugs and "__header__" not in sade_slugs and "__footer__" not in sade_slugs
    assert EXPECTED_LEGAL_AND_UTIL_SLUGS <= sade_slugs

    # Self-serve trial signup defaults to Hayır Kapısı too.
    trial_sub = f"tr-{uuid.uuid4().hex[:6]}"
    trial = await http.post("/api/v1/public/trial-signup", json={
        "organization_name": "Deneme Derneği",
        "subdomain": trial_sub,
        "email": f"deneme@{trial_sub}.org",
        "first_name": "Veli",
    })
    assert trial.status_code == 201, trial.text
    trial_org = (await db_session.execute(select(Organization).where(Organization.slug == trial_sub))).scalar_one()
    assert trial_org.template == "hayir-kapisi"
    assert trial_org.theme_primary_color == "#136938"
    assert trial_org.theme_accent_color == "#DC3545"
    assert isinstance(trial_org.site.get("home_sections"), list)
    assert not any(key in TEMPLATES for key in trial_org.site)
    assert trial_org.settings["enabled_payment_currencies"] == ["TRY"]
    assert trial_org.settings["online_auto_staff"] is True
    trial_slugs = set((await db_session.execute(
        select(SitePage.slug).where(SitePage.organization_id == trial_org.id)
    )).scalars().all())
    assert EXPECTED_HAYIR_KAPISI_SLUGS <= trial_slugs
    trial_templates = (await db_session.execute(
        select(SmsTemplate).where(SmsTemplate.organization_id == trial_org.id)
    )).scalars().all()
    assert set(SMS_EVENTS.keys()).issubset({t.event_key for t in trial_templates if t.event_key})
