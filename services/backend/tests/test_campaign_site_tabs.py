"""Staff place a campaign in the site's donation tabs (Kurban, Eğitim…) through its tags."""
import uuid

import pytest
from pydantic import ValidationError
from starlette.requests import Request

from app.api.deps import can_reach
from app.api.v1.campaign_tabs import site_donation_tabs
from app.api.v1.campaigns import update_campaign
from app.models.campaign import HIDDEN_CAMPAIGN_TAG, Campaign
from app.models.cms import SitePage
from app.models.organization import Organization
from app.models.user import User, UserRole
from app.schemas.campaign import CampaignUpdate


def _request(org, method="GET", path="/api/v1/admin-features/site-donation-tabs"):
    request = Request({"type": "http", "method": method, "path": path, "headers": [], "query_string": b"", "client": ("1.2.3.4", 1)})
    request.state.organization_id = str(org.id)
    request.state.organization = org
    return request


async def _org(db):
    slug = f"sekme-{uuid.uuid4().hex[:8]}"
    org = Organization(slug=slug, name=slug, legal_name=slug, email=f"{slug}@example.com",
                       primary_domain=f"{slug}.example.com", plan="baslangic", enabled_addons=[], extra_user_seats=0)
    db.add(org)
    await db.flush()
    admin = User(organization_id=org.id, email=f"{slug}@example.com", hashed_password="x",
                 first_name="Ayşe", last_name="Admin", role=UserRole.STK_ADMIN)
    db.add(admin)
    await db.flush()
    return org, admin


def _cards(tabs):
    return {"id": uuid.uuid4().hex[:8], "type": "donation_cards", "props": {"source": "tabs", "tabs": tabs}}


@pytest.mark.asyncio
async def test_lists_tabs_from_site_pages(db_session):
    org, admin = await _org(db_session)
    nested = {"id": "s1", "type": "section", "props": {}, "children": [_cards([
        {"tag": "kurban", "label": "Kurban"}, {"tag": "egitim", "label": "Eğitim"}])]}
    db_session.add_all([
        SitePage(organization_id=org.id, slug="bagis", title="Bağış", kind="page", is_published=True,
                 blocks=[nested, {"id": "x", "type": "donation_cards", "props": {"source": "manual"}}]),
        SitePage(organization_id=org.id, slug="kurban", title="Kurban", kind="page", is_published=True,
                 blocks=[_cards([{"tag": "kurban", "label": "Kurban 2"}, {"tag": "", "label": "boş"}, {"tag": "yemen"}])]),
    ])
    await db_session.flush()

    tabs = await site_donation_tabs(_request(org), db_session, admin)

    assert tabs == [{"tag": "kurban", "label": "Kurban"}, {"tag": "egitim", "label": "Eğitim"}, {"tag": "yemen", "label": "yemen"}]


@pytest.mark.asyncio
async def test_no_tabs_without_tab_blocks(db_session):
    org, admin = await _org(db_session)
    assert await site_donation_tabs(_request(org), db_session, admin) == []


@pytest.mark.asyncio
async def test_update_writes_tags_and_keeps_them_clean(db_session):
    org, admin = await _org(db_session)
    campaign = Campaign(organization_id=org.id, slug="yurtici", title="Yurtiçi Küçükbaş", summary="s",
                        target_cents=0, collected_cents=0, tags=[HIDDEN_CAMPAIGN_TAG])
    db_session.add(campaign)
    await db_session.flush()

    body = CampaignUpdate(tags=[HIDDEN_CAMPAIGN_TAG, " kurban ", "kurban", ""])
    updated = await update_campaign(_request(org, "PATCH", f"/api/v1/campaigns/{campaign.id}"), campaign.id, body, db_session, admin)

    assert updated.tags == [HIDDEN_CAMPAIGN_TAG, "kurban"]
    # Leaving tags out of a save does not wipe them.
    updated = await update_campaign(_request(org, "PATCH"), campaign.id, CampaignUpdate(title="Yurtiçi Koyun"), db_session, admin)
    assert updated.tags == [HIDDEN_CAMPAIGN_TAG, "kurban"]


def test_tag_limits():
    with pytest.raises(ValidationError):
        CampaignUpdate(tags=[f"t{i}" for i in range(31)])
    assert CampaignUpdate(tags=["x" * 80]).tags == ["x" * 60]


def test_route_is_listed_for_site_staff():
    # Unlisted admin paths need the settings module; this one follows campaign-tabs.
    assert can_reach(User(role=UserRole.STK_ADMIN), "/api/v1/admin-features/site-donation-tabs", False)
