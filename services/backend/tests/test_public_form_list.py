"""Donor app: the list of active site forms (Formlar screen)."""
from app.api.v1 import site_forms
from app.models.site_form import SiteForm
from tests.test_orta_modules import _request, _setup


async def test_lists_only_this_organisations_active_forms(db_session):
    org, _ = await _setup(db_session)
    other, _ = await _setup(db_session)
    db_session.add_all([
        SiteForm(organization_id=org.id, title="Gönüllü Ol", slug="gonullu", description="Bize katılın", fields=[]),
        SiteForm(organization_id=org.id, title="Eski Burs", slug="burs", fields=[], is_active=False),
        SiteForm(organization_id=other.id, title="Başka", slug="baska", fields=[]),
    ])
    await db_session.flush()
    rows = await site_forms.public_forms(_request(org), db_session)
    assert rows == [{"title": "Gönüllü Ol", "slug": "gonullu", "description": "Bize katılın"}]
