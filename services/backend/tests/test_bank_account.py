"""Havale hesabı, zekât bilgisi ve dövizde en az tutar."""
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from fastapi import HTTPException
from sqlalchemy import delete

from app.api.v1 import checkout, public_forms
from app.models.cms import SitePage
from app.models.fx import FxRate
from app.models.organization_settings import OrganizationSettings
from app.models.zakat_setting import ZakatSetting
from app.services.bank_account import transfer_account, valid_tr_iban
from tests.test_donation_options import _campaign, _order
from tests.test_orta_modules import _request, _setup

REAL, OTHER = "TR330006100519786457841326", "TR36 0020 9000 0246 9017 0000 01"


def test_sample_ibans_are_not_accounts():
    assert valid_tr_iban(REAL) and valid_tr_iban(OTHER)
    assert not valid_tr_iban("TR00 0000 0000 0000 0000 0000 00") and not valid_tr_iban(None)


async def _page(db, org, items):
    db.add(SitePage(organization_id=org.id, slug="hesap-numaralari", title="Hesaplar", body="", is_published=True, kind="page",
                    blocks=[{"type": "section", "children": [{"type": "bank_accounts", "props": {"items": items}}]}]))
    await db.flush()


async def test_transfer_is_refused_until_the_organisation_has_an_account(db_session):
    org, _ = await _setup(db_session)
    org.iban = None
    camp = await _campaign(db_session, org, {"mode": "free"}, price=None)
    await _page(db_session, org, [{"bank": "Örnek Bank", "iban": "TR00 0000 0000 0000 0000 0000 00"}])
    with pytest.raises(HTTPException) as err:
        await _order(db_session, org, camp, 10_000)
    assert err.value.status_code == 400 and "banka hesabı" in err.value.detail

    db_session.add(OrganizationSettings(organization_id=org.id, bank1_name="Ziraat", bank1_iban=OTHER))
    await db_session.flush()
    assert (await transfer_account(db_session, org))["iban"] == OTHER
    assert (await _order(db_session, org, camp, 10_000)).transfer_reference


async def test_currency_account_comes_from_the_page(db_session):
    org, _ = await _setup(db_session)
    await _page(db_session, org, [{"bank": "Vakıf", "iban": OTHER, "currency": "USD", "holder": "Dernek"}])
    assert (await transfer_account(db_session, org))["iban"] == REAL
    assert (await transfer_account(db_session, org, "USD"))["iban"] == OTHER
    assert (await transfer_account(db_session, org, "EUR"))["iban"] == REAL


async def _rates(db):
    await db.execute(delete(FxRate))
    now = datetime.now(timezone.utc)
    db.add_all([FxRate(currency=c, rate_try=Decimal(v), fetched_at=now) for c, v in (("USD", "50"), ("EUR", "55"))])
    await db.flush()


async def test_zakat_info_uses_stored_prices_only(db_session, monkeypatch):
    from app.utils import tcmb
    monkeypatch.setattr(tcmb.requests, "get", lambda *a, **k: pytest.fail("dış istek yapılmamalı"))
    await _rates(db_session)
    await db_session.execute(delete(ZakatSetting))
    mine, _ = await _setup(db_session)
    other, _ = await _setup(db_session)
    empty = await public_forms.get_public_zakat_info(_request(mine), db_session)
    assert empty["gold_price_per_gram"] is None and empty["stale"] and empty["usd_rate"] == 50

    db_session.add(ZakatSetting(organization_id=other.id, gold_price_per_gram=6200, nisap_amount_lira=527_000))
    await db_session.flush()
    info = await public_forms.get_public_zakat_info(_request(mine), db_session)
    assert (info["gold_price_per_gram"], info["nisap_amount_lira"], info["stale"]) == (6200, 527_000, False)

    db_session.add(ZakatSetting(organization_id=mine.id, gold_price_per_gram=5000, nisap_amount_lira=400_000, is_auto_sync=False,
                                updated_at=datetime.now(timezone.utc) - timedelta(days=30)))
    await db_session.flush()
    info = await public_forms.get_public_zakat_info(_request(mine), db_session)
    assert info["gold_price_per_gram"] == 5000 and not info["stale"]


async def test_minimum_is_converted(db_session):
    await _rates(db_session)
    org, _ = await _setup(db_session)
    camp = await _campaign(db_session, org, {"mode": "free"}, price=None, min_donation_cents=100_000)
    assert await checkout._minimum_cents(db_session, camp, "TRY") == 100_000
    assert await checkout._minimum_cents(db_session, camp, "USD") == 2_000
