"""Kurban, adak, akika: "kimin adına" is required online and in staff entries (HAKDER, 2026-12)."""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi import HTTPException

from app.api.v1 import bank_sync, checkout, crm
from app.models.automation import BankTransaction
from app.models.campaign import Campaign, CampaignCategory, CampaignStatus
from app.schemas.checkout import CheckoutSessionCreate
from tests.test_orta_modules import _manual, _request, _setup
from tests.test_receipt_intent import _kurban


async def _campaign(db, org, category, slug):
    campaign = Campaign(organization_id=org.id, slug=slug, title=slug.title(), summary="s", target_cents=0,
                        status=CampaignStatus.ACTIVE, category=category)
    db.add(campaign)
    await db.flush()
    return campaign.id


async def _checkout(db, org, campaign_id, **item):
    payload = CheckoutSessionCreate(
        items=[{"campaign_id": str(campaign_id), "unit_amount_cents": 500_000, **item}],
        donor={"first_name": "Uğur", "last_name": "Yavaş", "phone": "05321112233"},
        payment_method="bank_transfer", idempotency_key=uuid.uuid4().hex, kvkk_accepted=True, terms_accepted=True)
    return await checkout.create_checkout_session(_request(org, "POST"), payload, db, None)


async def test_online_kurban_needs_a_name_other_campaigns_do_not(db_session):
    org, admin = await _setup(db_session)
    adak = await _campaign(db_session, org, CampaignCategory.ADAK, "koc-adak")
    sadaka = await _campaign(db_session, org, CampaignCategory.SADAKA, "sadaka")
    linked = await _kurban(db_session, org, admin)  # linked from a kurban organisation

    vacip = {"kurban_type": "Vacip"}
    for campaign_id, metadata in ((adak, {}), (linked, vacip)):
        with pytest.raises(HTTPException) as err:
            await _checkout(db_session, org, campaign_id, metadata=metadata)
        assert err.value.status_code == 400 and "Kimin adına" in err.value.detail
    assert (await _checkout(db_session, org, adak, on_behalf_of="Rahmetli Ahmet Yavaş")).checkout_id
    assert (await _checkout(db_session, org, linked, metadata={**vacip, "ad_soyad_adina": "Fatma Hanım"})).checkout_id
    assert (await _checkout(db_session, org, linked, metadata={**vacip, "hissedarlar": "Ali, Veli"})).checkout_id
    assert (await _checkout(db_session, org, sadaka)).checkout_id

    found = await checkout.on_behalf_required(
        _request(org, "POST"), checkout.OnBehalfQuery(campaign_ids=[adak, sadaka, linked, uuid.uuid4()]), db_session)
    assert set(found["campaign_ids"]) == {str(adak), str(linked)}


async def test_manual_receipt_and_transfer_approval_need_a_name(db_session):
    org, admin = await _setup(db_session)
    adak = await _campaign(db_session, org, CampaignCategory.ADAK, "koc-adak")
    with pytest.raises(HTTPException) as err:
        await crm.create_manual_donation(_request(org, "POST"), _manual(adak, 500_000), db_session, admin)
    assert err.value.status_code == 422
    row = await crm.create_manual_donation(
        _request(org, "POST"), _manual(adak, 500_000, on_behalf_of="Annem"), db_session, admin)
    assert row["id"]

    tx = BankTransaction(organization_id=org.id, external_id=uuid.uuid4().hex, amount_cents=500_000,
                         booked_at=datetime.now(timezone.utc), currency="TRY", description="adak", raw_data={},
                         suggestion={})
    db_session.add(tx)
    await db_session.commit()
    donor = {"new_donor": bank_sync.NewDonorIn(full_name="Uğur Yavaş", phone="05321112233")}
    with pytest.raises(HTTPException) as err:
        await bank_sync.approve_transfer(tx.id, bank_sync.ApproveIn(campaign_id=adak, **donor),
                                         _request(org, "POST"), db=db_session, current_user=admin)
    assert err.value.status_code == 422
    result = await bank_sync.approve_transfer(
        tx.id, bank_sync.ApproveIn(lines=[bank_sync.ApproveLine(campaign_id=adak, amount_cents=500_000,
                                                                kurban_names=["Ali", "Veli"])], **donor),
        _request(org, "POST"), db=db_session, current_user=admin)
    assert result["donation_id"]
