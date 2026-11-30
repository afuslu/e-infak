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


async def _basket_payment(db, org, donor, lines):
    """A paid card order with several items: [(campaign, cents, on_behalf_of, message)]."""
    total = sum(cents for _, cents, _, _ in lines)
    order = PaymentOrder(organization_id=org.id, donor_id=donor.id, merchant_payment_id=f"T-{uuid.uuid4().hex}",
                         idempotency_key=uuid.uuid4().hex, payment_method="credit_card",
                         status=PaymentOrderStatus.PENDING, total_cents=total, currency="TRY")
    db.add(order)
    await db.flush()
    for campaign, cents, behalf, message in lines:
        db.add(PaymentOrderItem(order_id=order.id, campaign_id=campaign.id, quantity=1, unit_amount_cents=cents,
                                total_amount_cents=cents, donor_message=message,
                                metadata_json={"on_behalf_of": behalf} if behalf else {}))
    attempt = PaymentAttempt(order_id=order.id, provider="vakifkatilim", pg_tran_id=uuid.uuid4().hex[:10], response_code="00")
    db.add(attempt)
    await db.flush()
    order = (await db.execute(select(PaymentOrder).options(
        selectinload(PaymentOrder.items).selectinload(PaymentOrderItem.campaign), selectinload(PaymentOrder.donor),
    ).where(PaymentOrder.id == order.id))).scalar_one()
    ids = await _finalize_paid_order(db, order, attempt, commit=False)
    return order, attempt, [await db.get(Donation, uuid.UUID(i)) for i in ids]


def _online_list(**overrides):
    params = dict(start=None, end=None, campaign_id=None, status_filter=None, payment_method=None, currency=None,
                  min_amount_cents=None, max_amount_cents=None, issued_by="pos", assigned=None, on_behalf=None,
                  q=None, group=True, page=1, page_size=10)
    params.update(overrides)
    return params


async def test_online_list_shows_a_basket_as_one_row_and_moves_it_whole(db_session):
    """STK PRO "Online Bağış": the order is one row; Bağış Kalemi opens its basket, Bağış Notu is what the donor wrote."""
    org, admin, rep, campaign, payer, real = await _base(db_session)
    insaat = Campaign(organization_id=org.id, slug="insaat", title="Medrese İnşaatı", summary="s", target_cents=0)
    db_session.add(insaat)
    await db_session.flush()
    order, attempt, items = await _basket_payment(db_session, org, payer, [
        (insaat, 1_000, "Hüseyin Aydın", "Hayırlı olsun"),
        (insaat, 1_000, "Mehmet Aydın", None),
        (campaign, 500, None, "Hayırlı olsun"),
    ])
    _, _, single = await _basket_payment(db_session, org, payer, [(campaign, 700, None, None)])

    listed = await crm.search_donations(_request(org), db=db_session, current_user=admin, **_online_list())
    assert listed["total"] == 2 and listed["totals"][0]["total_cents"] == 3_200
    rows = {row["transaction_id"]: row for row in listed["items"]}
    basket = rows[attempt.pg_tran_id]
    assert basket["amount_cents"] == 2_500 and len(basket["lines"]) == 3
    assert basket["campaign_title"] is None and basket["donor_message"] == "Hayırlı olsun"
    assert [line["on_behalf_of"] for line in basket["lines"]] == [None, "Hüseyin Aydın", "Mehmet Aydın"]
    lone = rows[single[0].transaction_id]
    assert lone["campaign_title"] == "Genel" and len(lone["lines"]) == 1

    # The total filter looks at the whole basket; the Sipariş ID finds it.
    big = await crm.search_donations(_request(org), db=db_session, current_user=admin,
                                     **_online_list(min_amount_cents=2_000))
    assert [row["transaction_id"] for row in big["items"]] == [attempt.pg_tran_id]
    found = await crm.search_donations(_request(org), db=db_session, current_user=admin,
                                       **_online_list(q=attempt.pg_tran_id))
    assert found["total"] == 1 and len(found["items"][0]["lines"]) == 3

    # Moving or re-assigning the receipt takes the whole basket along.
    await crm.move_receipt(_request(org), items[0].id, crm.MoveReceiptIn(donor_id=real.id), db_session, admin)
    await crm.set_receipt_staff(_request(org), items[0].id, crm.ReceiptStaffIn(user_id=admin.id), db_session, admin)
    for item in (*items, order, real):
        await db_session.refresh(item)
    assert {item.donor_id for item in items} == {real.id} and order.donor_id == real.id
    assert {item.issued_by_id for item in items} == {admin.id}
    assert (real.total_donations, real.total_donated_cents) == (3, 2_500)


async def test_card_receipt_is_cancelled_without_refund_basket_whole(db_session):
    """STK PRO "Makbuz Sil": the card receipt (whole basket) is cancelled; the money stays at the bank, no refund."""
    from app.models.audit_log import AuditLog
    from app.models.donation import DonationStatus

    org, admin, rep, campaign, payer, real = await _base(db_session)
    order, attempt, items = await _basket_payment(db_session, org, payer, [
        (campaign, 1_000, None, None), (campaign, 500, "Ali", None),
    ])
    await db_session.refresh(payer)
    assert (payer.total_donations, payer.total_donated_cents) == (2, 1_500)

    row = await crm.remove_receipt(_request(org), items[0].id, crm.CancelIn(reason="Banka panelinden iade edildi"),
                                   db_session, admin)
    assert row["transfer_id"] is None
    for item in (*items, payer, order, campaign):
        await db_session.refresh(item)
    assert {item.status for item in items} == {DonationStatus.CANCELLED}
    assert (payer.total_donations, payer.total_donated_cents) == (0, 0)
    assert order.status == PaymentOrderStatus.PAID  # para iade edilmedi; sipariş ödenmiş kalır
    log = (await db_session.execute(select(AuditLog).where(
        AuditLog.organization_id == org.id, AuditLog.action == "makbuz_iptal"))).scalars().one()
    assert log.details["online"] is True and log.details["lines"] == 2

    with pytest.raises(HTTPException) as exc:  # ikinci kez iptal edilmez
        await crm.remove_receipt(_request(org), items[1].id, crm.CancelIn(reason="Tekrar"), db_session, admin)
    assert exc.value.status_code == 409


async def test_card_receipt_cancel_is_refused_with_open_card_instruction_or_without_right(db_session):
    org, admin, rep, campaign, payer, real = await _base(db_session)
    order, donation = await _card_payment(db_session, org, campaign, payer)
    assert crm._donation_row(donation, {})["removable"] is True

    with pytest.raises(HTTPException) as exc:  # temsilcinin makbuz iptal yetkisi yok
        await crm.remove_receipt(_request(org), donation.id, crm.CancelIn(reason="Deneme ödemesi"), db_session, rep)
    assert exc.value.status_code == 403

    db_session.add(Subscription(organization_id=org.id, donor_id=payer.id, campaign_id=campaign.id, amount_cents=100,
                                currency="TRY", status="active", mode="card", day_of_month=1, card_ref="x",
                                next_charge_date=datetime.now(timezone.utc), source_order_id=order.id,
                                manage_token=uuid.uuid4().hex))
    await db_session.flush()
    with pytest.raises(HTTPException) as exc:
        await crm.remove_receipt(_request(org), donation.id, crm.CancelIn(reason="Deneme ödemesi"), db_session, admin)
    assert exc.value.status_code == 409
