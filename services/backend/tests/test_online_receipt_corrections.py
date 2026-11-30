"""Online Bağış corrections: move a card receipt to the donor it was paid for, change its staff, auto-staff switch."""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.api.v1 import crm
from app.api.v1.checkout import _finalize_paid_order
from app.models.campaign import Campaign
from app.models.donation import Donation, Donor
from app.models.payment import PaymentAttempt, PaymentOrder, PaymentOrderItem, PaymentOrderStatus
from app.models.subscription import Subscription
from app.models.user import User, UserRole
from tests.test_orta_modules import _request, _setup


async def _card_payment(db, org, campaign, donor, cents=9_000_000):
    order = PaymentOrder(organization_id=org.id, donor_id=donor.id, merchant_payment_id=f"T-{uuid.uuid4().hex}",
                         idempotency_key=uuid.uuid4().hex, payment_method="credit_card",
                         status=PaymentOrderStatus.PENDING, total_cents=cents, currency="TRY")
    db.add(order)
    await db.flush()
    db.add(PaymentOrderItem(order_id=order.id, campaign_id=campaign.id, quantity=1, unit_amount_cents=cents,
                            total_amount_cents=cents, metadata_json={}))
    attempt = PaymentAttempt(order_id=order.id, provider="vakifkatilim", pg_tran_id=uuid.uuid4().hex[:10], response_code="00")
    db.add(attempt)
    await db.flush()
    order = (await db.execute(select(PaymentOrder).options(
        selectinload(PaymentOrder.items).selectinload(PaymentOrderItem.campaign), selectinload(PaymentOrder.donor),
    ).where(PaymentOrder.id == order.id))).scalar_one()
    ids = await _finalize_paid_order(db, order, attempt, commit=False)
    return order, await db.get(Donation, uuid.UUID(ids[0]))


async def _base(db):
    org, admin = await _setup(db)
    rep = User(organization_id=org.id, email=f"{uuid.uuid4().hex}@example.com", hashed_password="x",
               first_name="Temsilci", last_name="T", role=UserRole.EDITOR)
    campaign = Campaign(organization_id=org.id, slug="g", title="Genel", summary="s", target_cents=0)
    db.add_all([rep, campaign])
    await db.flush()
    payer = Donor(organization_id=org.id, first_name="Personel", last_name="Ödeyen", assigned_user_id=rep.id,
                  total_donations=0, total_donated_cents=0)
    real = Donor(organization_id=org.id, first_name="Asıl", last_name="Bağışçı", total_donations=0, total_donated_cents=0)
    db.add_all([payer, real])
    await db.flush()
    return org, admin, rep, campaign, payer, real


async def test_card_receipt_moves_to_the_real_donor_and_staff_can_change(db_session):
    org, admin, rep, campaign, payer, real = await _base(db_session)
    order, donation = await _card_payment(db_session, org, campaign, payer)
    assert donation.issued_by_id == rep.id  # default: the donor's representative

    row = await crm.move_receipt(_request(org), donation.id, crm.MoveReceiptIn(donor_id=real.id), db_session, admin)
    assert row["paid_by_name"] == payer.full_name
    for item in (order, payer, real, donation):
        await db_session.refresh(item)
    assert donation.donor_id == real.id and order.donor_id == real.id
    assert (payer.total_donations, payer.total_donated_cents) == (0, 0)
    assert (real.total_donations, real.total_donated_cents) == (1, 9_000_000)

    row = await crm.set_receipt_staff(_request(org), donation.id, crm.ReceiptStaffIn(user_id=admin.id), db_session, admin)
    assert row["issued_by_id"] == str(admin.id)
    row = await crm.set_receipt_staff(_request(org), donation.id, crm.ReceiptStaffIn(user_id=None), db_session, admin)
    assert row["issued_by_id"] is None and not (donation.payment_details or {}).get("auto_assigned_staff")
    with pytest.raises(HTTPException) as exc:
        await crm.set_receipt_staff(_request(org), donation.id, crm.ReceiptStaffIn(user_id=uuid.uuid4()), db_session, admin)
    assert exc.value.status_code == 404


async def test_auto_staff_switch_and_recurring_card_order_stays(db_session):
    org, admin, rep, campaign, payer, real = await _base(db_session)
    assert (await crm.get_online_receipt_settings(_request(org), db_session, admin))["auto_staff"] is True
    await crm.set_online_receipt_settings(_request(org, "PUT"), crm.OnlineReceiptSettingsIn(auto_staff=False), db_session, admin)
    order, donation = await _card_payment(db_session, org, campaign, payer)
    assert donation.issued_by_id is None

    db_session.add(Subscription(organization_id=org.id, donor_id=payer.id, campaign_id=campaign.id, amount_cents=100,
                                currency="TRY", status="active", mode="card", day_of_month=1, card_ref="x", next_charge_date=datetime.now(timezone.utc),
                                source_order_id=order.id, manage_token=uuid.uuid4().hex))
    await db_session.flush()
    with pytest.raises(HTTPException) as exc:
        await crm.move_receipt(_request(org), donation.id, crm.MoveReceiptIn(donor_id=real.id), db_session, admin)
    assert exc.value.status_code == 409
