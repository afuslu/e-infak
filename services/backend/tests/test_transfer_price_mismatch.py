"""A transfer receipted against a campaign whose price it does not fit: mark the receipt, tell the managers."""
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from app.api.v1 import bank_sync
from app.models.donation import Donation
from app.models.staff_notification import StaffNotification
from app.models.user import User, UserRole
from app.services.donation_options import price_mismatch
from app.services.staff_notify import money
from tests.test_stkpro_bank_sync import _bank_setup, _request, _tx


def _camp(mode=None, unit=0, fixed=False, **options):
    return SimpleNamespace(donation_options={"mode": mode, **options} if mode else {},
                           reference_amounts={"TRY": unit} if unit else {}, fixed_amount=fixed)


@pytest.mark.parametrize("campaign, cents, expected", [
    (_camp("fixed", 150_000), 50_000, ("fixed", 150_000)),
    (_camp("fixed", 150_000), 150_000, None),
    (_camp(unit=150_000, fixed=True), 50_000, ("fixed", 150_000)),
    (_camp("share", 850_000), 1_700_000, None),
    (_camp("share", 850_000), 1_000_000, ("share", 850_000)),
    (_camp("quantity", 10_000), 5_000, ("quantity", 10_000)),
    (_camp("duration", 30_000, durations=[3, 6]), 90_000, None),
    (_camp("duration", 30_000, durations=[3, 6]), 100_000, ("duration", 30_000)),
    (_camp("packages", packages=[{"id": "a", "label": "Koli", "amount_cents": 120_000}]), 120_000, None),
    (_camp("packages", packages=[{"id": "a", "label": "Koli", "amount_cents": 120_000}]), 50_000, ("packages", 0)),
    (_camp("free", 150_000), 50_000, None),
    (_camp(), 50_000, None),
])
def test_price_mismatch_rules(campaign, cents, expected):
    assert price_mismatch(campaign, cents, "TRY") == expected


def test_foreign_currency_is_not_checked():
    assert price_mismatch(_camp("fixed", 150_000), 50_000, "USD") is None


async def _manager(db, org):
    user = User(organization_id=org.id, email=f"mgr-{org.slug}@example.com", hashed_password="x",
                first_name="Ahmet", last_name="Yönetici", role=UserRole.STK_ADMIN)
    db.add(user)
    await db.flush()
    return user


async def test_mismatched_transfer_is_marked_and_managers_are_told(db_session):
    org, admin, _, _, genel, ali, _ = await _bank_setup(db_session)
    manager = await _manager(db_session, org)
    genel.donation_options = {"mode": "fixed"}
    genel.reference_amounts = {"TRY": 150_000}
    tx = _tx(org, "Amir- ŞAKİR KILIÇ Aciklama- su kuyusu", amount=50_000)
    db_session.add(tx)
    await db_session.flush()

    res = await bank_sync.approve_transfer(tx.id, bank_sync.ApproveIn(donor_id=ali.id, campaign_id=genel.id),
                                           _request(org), db=db_session, current_user=admin)

    donation = await db_session.get(Donation, res["donation_id"])
    assert donation.payment_details["price_mismatch"] == {"mode": "fixed", "unit_cents": 150_000}
    notes = (await db_session.execute(select(StaffNotification).where(
        StaffNotification.organization_id == org.id))).scalars().all()
    assert [n.user_id for n in notes] == [manager.id]  # the one who saved it already saw the warning
    note = notes[0]
    assert note.title.startswith("Tutar uyuşmuyor")
    assert f'Bağış tutarı {money(150_000)} olan "Genel Bağış" kampanyasına kaydedildi.' in note.body
    assert "Kaydeden: Seçkin Bozkurt" in note.body and "Makbuz:" in note.body
    assert note.data["route"] == "donation" and note.data["donation_id"] == str(donation.id)


async def test_matching_transfer_sends_nothing(db_session):
    org, admin, _, _, genel, ali, _ = await _bank_setup(db_session)
    await _manager(db_session, org)
    genel.donation_options = {"mode": "fixed"}
    genel.reference_amounts = {"TRY": 150_000}
    tx = _tx(org, "Amir- ŞAKİR KILIÇ", amount=150_000)
    db_session.add(tx)
    await db_session.flush()

    res = await bank_sync.approve_transfer(tx.id, bank_sync.ApproveIn(donor_id=ali.id, campaign_id=genel.id),
                                           _request(org), db=db_session, current_user=admin)

    donation = await db_session.get(Donation, res["donation_id"])
    assert "price_mismatch" not in (donation.payment_details or {})
    notes = (await db_session.execute(select(StaffNotification).where(
        StaffNotification.organization_id == org.id))).scalars().all()
    assert notes == []
