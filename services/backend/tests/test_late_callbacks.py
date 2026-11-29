"""Geç gelen banka yanıtları ve public form bildirimleri için gerilemeler."""
import pytest
from sqlalchemy import select, update

from app.api.v1 import checkout, public_forms
from app.models.automation import OutboxEvent
from app.models.payment import PaymentAttempt, PaymentOrder, PaymentOrderStatus
from app.payments.base import PaymentResult
from app.schemas.contact import ContactMessageCreate
from app.services import staff_notify
from tests.test_failed_payments import _order
from tests.test_staff_notify import _request, _setup


@pytest.mark.asyncio
async def test_late_decline_does_not_overwrite_a_paid_order(db_session, monkeypatch):
    org, _, _, campaign, donor = await _setup(db_session)
    order = await _order(db_session, org, donor, campaign, PaymentOrderStatus.PENDING)
    attempt = (await db_session.execute(select(PaymentAttempt).where(PaymentAttempt.order_id == order.id))).scalar_one()
    # Başka bir istek (başarılı callback / mutabakat) siparişi bu arada PAID yaptı; bellekteki nesne eski.
    await db_session.execute(update(PaymentOrder).where(PaymentOrder.id == order.id)
                             .values(status=PaymentOrderStatus.PAID).execution_options(synchronize_session=False))
    assert order.status == PaymentOrderStatus.PENDING

    class Provider:
        async def parse_callback(self, *_):
            return PaymentResult(approved=False, merchant_payment_id=order.merchant_payment_id, code="05",
                                 message="Red")

    async def order_for_callback(*_):
        return order, attempt

    async def provider(*_):
        return Provider()

    monkeypatch.setattr(checkout, "_order_for_callback", order_for_callback)
    monkeypatch.setattr(checkout, "attempt_provider", provider)
    settled, paid = await checkout._settle(db_session, "vakifkatilim", {})
    assert paid is True and settled.status == PaymentOrderStatus.PAID
    status = (await db_session.execute(select(PaymentOrder.status).where(PaymentOrder.id == order.id))).scalar_one()
    assert status == PaymentOrderStatus.PAID


@pytest.mark.asyncio
async def test_contact_form_queues_the_staff_alert_with_the_message(db_session, monkeypatch):
    org, *_ = await _setup(db_session)
    monkeypatch.setattr(staff_notify, "_kick", lambda _event: None)
    payload = ContactMessageCreate(name="Ali Veli", phone="05551112233", message="Bilgi almak istiyorum")
    message = await public_forms.create_contact_message(_request(org), payload, db=db_session, _=None)
    assert message.id and message.name == "Ali Veli"
    events = (await db_session.execute(select(OutboxEvent).where(
        OutboxEvent.organization_id == org.id, OutboxEvent.event_type == "push.system.alert"))).scalars().all()
    assert len(events) == 1
    assert events[0].payload["data"] == {"contact_message_id": str(message.id)}
    assert events[0].payload["title"].startswith("Yeni iletişim mesajı")


@pytest.mark.asyncio
async def test_revoked_phone_can_forget_its_push_token_without_a_session(db_session):
    from app.api.v1 import mobile
    from app.models.device_token import DeviceToken
    from app.services.push_service import bind_device_token

    org, admin, *_ = await _setup(db_session)
    await bind_device_token(db_session, token="ExponentPushToken[revoked-phone]", organization_id=org.id,
                            user_id=admin.id)
    await db_session.flush()
    await mobile.forget_device_token(mobile.DeviceTokenForgetIn(token="ExponentPushToken[revoked-phone]"),
                                     db=db_session, _=None)
    left = (await db_session.execute(select(DeviceToken).where(
        DeviceToken.token == "ExponentPushToken[revoked-phone]"))).scalars().all()
    assert left == []
