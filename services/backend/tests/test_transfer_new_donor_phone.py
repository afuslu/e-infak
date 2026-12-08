"""Approving a transfer for a new donor needs a phone number; a known number credits that donor."""
import pytest
from fastapi import HTTPException
from sqlalchemy import func, select

from app.api.v1 import bank_sync
from app.models.donation import Donation, Donor
from tests.test_stkpro_bank_sync import _bank_setup, _request, _tx


async def _approve(db, org, admin, tx, campaign, name, phone):
    return await bank_sync.approve_transfer(
        tx.id, bank_sync.ApproveIn(new_donor=bank_sync.NewDonorIn(full_name=name, phone=phone),
                                   campaign_id=campaign.id, send_receipt=False),
        _request(org), db=db, current_user=admin)


async def _setup(db):
    org, admin, _, _, genel, ali, _ = await _bank_setup(db)
    tx = _tx(org, "Gelen FAST Gönderen:BAHATTİN ÖYÜNÇ QNB BANK A.Ş.", amount=600_000)
    db.add(tx)
    await db.flush()
    return org, admin, genel, ali, tx


@pytest.mark.parametrize("phone, message", [
    (None, "zorunlu"), ("", "zorunlu"), ("  ", "zorunlu"), ("0532 12", "geçersiz"), ("0012 345 67 89", "geçersiz"),
])
async def test_new_donor_without_a_valid_phone_is_refused(db_session, phone, message):
    org, admin, genel, _, tx = await _setup(db_session)
    before = (await db_session.execute(select(func.count()).select_from(Donor))).scalar_one()
    with pytest.raises(HTTPException) as exc:
        await _approve(db_session, org, admin, tx, genel, "BAHATTİN ÖYÜNÇ", phone)
    assert exc.value.status_code == 422 and message in exc.value.detail
    assert (await db_session.execute(select(func.count()).select_from(Donor))).scalar_one() == before


@pytest.mark.parametrize("typed", ["532 444 55 66", "+90 532 444 55 66", "05324445566"])
async def test_new_donor_is_saved_with_the_number(db_session, typed):
    org, admin, genel, _, tx = await _setup(db_session)
    res = await _approve(db_session, org, admin, tx, genel, "BAHATTİN ÖYÜNÇ", typed)
    donation = await db_session.get(Donation, res["donation_id"])
    donor = await db_session.get(Donor, donation.donor_id)
    assert donor.phone == "05324445566" and donor.first_name == "BAHATTİN" and donor.last_name == "ÖYÜNÇ"


async def test_known_number_credits_the_existing_donor(db_session):
    org, admin, genel, ali, tx = await _setup(db_session)
    before = (await db_session.execute(select(func.count()).select_from(Donor))).scalar_one()
    res = await _approve(db_session, org, admin, tx, genel, "Başka Ad", "0532 111 22 33")
    donation = await db_session.get(Donation, res["donation_id"])
    assert donation.donor_id == ali.id
    assert (await db_session.execute(select(func.count()).select_from(Donor))).scalar_one() == before
