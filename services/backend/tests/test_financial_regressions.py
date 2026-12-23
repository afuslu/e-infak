import pytest
import uuid, json
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import datetime, timezone, timedelta, date
from tests.test_receipt_books_data_tools import _request, _setup, _upload, _manual
from tests.test_online_receipt_corrections import _base, _basket_payment
from app.api.v1 import checkout, crm, field_ops, data_tools
from app.models.automation import PaymentRefund, OutboxEvent
from app.models.field_ops import MoneyBox
from app.services import staff_notify, sms_service
from app.models.donation import Donation, Donor
from app.api.v1 import reports, receipt_books, admin_features
from app.models.payment import (
    PaymentAttempt,
    PaymentOrder,
    PaymentOrderItem,
    PaymentOrderStatus,
)
from app.payments.base import RefundResult
from app.services.receipt_lines import receipt_print_data
from app import tasks
from app.utils import receipt_pdf
from fastapi import HTTPException


async def test_partial(db_session, monkeypatch):
    db = db_session
    org, admin, rep, c, payer, _ = await _base(db)
    order, attempt, donations = await _basket_payment(
        db, org, payer, [(c, 10000, None, None), (c, 20000, None, None)]
    )
    await db.commit()
    oid = order.id
    calls = []

    class FakeBank:
        async def refund(self, **kw):
            calls.append(kw["amount_cents"])
            return RefundResult(True, "example-" + str(len(calls)))

    async def fake(*args):
        return FakeBank()

    monkeypatch.setattr(checkout, "attempt_provider", fake)
    for donation in donations:
        request = checkout.RefundIn(donation_ids=[donation.id])
        await checkout.refund_payment(_request(org, "POST"), oid, request, db, admin)
        again = await checkout.refund_payment(
            _request(org, "POST"), oid, request, db, admin
        )
        assert again["duplicate"]
    assert calls == [d.amount_cents for d in donations]
    assert order.refunded_cents == 30000
    assert (
        await db.scalar(
            select(func.count())
            .select_from(PaymentRefund)
            .where(PaymentRefund.payment_order_id == oid)
        )
        == 2
    )
    assert (
        await db.scalar(
            select(func.count())
            .select_from(OutboxEvent)
            .where(
                OutboxEvent.organization_id == org.id,
                OutboxEvent.event_type == "payment.refunded",
            )
        )
        == 2
    )


async def test_refund_review_blocks_resend(db_session, monkeypatch):
    db = db_session
    org, admin, rep, c, payer, _ = await _base(db)
    order, attempt, donations = await _basket_payment(
        db, org, payer, [(c, 10000, None, None)]
    )
    await db.commit()
    calls = []

    class Bank:
        async def refund(self, **kwargs):
            calls.append(1)
            raise TimeoutError()

    async def fake(*args):
        return Bank()

    monkeypatch.setattr(checkout, "attempt_provider", fake)
    for code in [502, 409]:
        with pytest.raises(HTTPException) as exc:
            await checkout.refund_payment(
                _request(org, "POST"), order.id, checkout.RefundIn(), db, admin
            )
        assert exc.value.status_code == code
    assert calls == [1] and order.refunded_cents == 0


@pytest.mark.parametrize("same_order", [True, False])
async def test_distinct_orders(db_session, same_order):
    import asyncio

    db = db_session
    org, admin, rep, c, payer, _ = await _base(db)
    ids = []
    for amount in (10000, 20000):
        o = PaymentOrder(
            organization_id=org.id,
            donor_id=payer.id,
            merchant_payment_id=uuid.uuid4().hex,
            idempotency_key=uuid.uuid4().hex,
            payment_method="credit_card",
            status=PaymentOrderStatus.PENDING,
            total_cents=amount,
            currency="TRY",
        )
        db.add(o)
        await db.flush()
        ids.append(o.id)
        db.add_all(
            [
                PaymentOrderItem(
                    order_id=o.id,
                    campaign_id=c.id,
                    quantity=1,
                    unit_amount_cents=amount,
                    total_amount_cents=amount,
                    metadata_json={},
                ),
                PaymentAttempt(
                    order_id=o.id,
                    provider="vakifkatilim",
                    pg_tran_id=uuid.uuid4().hex,
                    response_code="00",
                ),
            ]
        )
    await db.commit()
    async with AsyncSession(
        db.bind, expire_on_commit=False, autoflush=False
    ) as a, AsyncSession(db.bind, expire_on_commit=False, autoflush=False) as b:
        one = await checkout._load_order(a, ids[0])
        two = await checkout._load_order(b, ids[0] if same_order else ids[1])
        await asyncio.gather(
            checkout._finalize_paid_order(a, one, one.attempts[0]),
            checkout._finalize_paid_order(b, two, two.attempts[0]),
        )
    await db.refresh(c)
    await db.refresh(payer)
    rows = (
        (
            await db.execute(
                select(Donation.amount_cents).where(Donation.organization_id == org.id)
            )
        )
        .scalars()
        .all()
    )
    assert (
        sum(rows)
        == c.collected_cents
        == payer.total_donated_cents
        == (10000 if same_order else 30000)
    )
    assert payer.total_donations == (1 if same_order else 2)


async def test_receipts(db_session, monkeypatch):
    db = db_session
    org, admin, c = await _setup(db)
    donor = crm.ManualDonor(first_name="Demo", email="demo@example.org")

    def mk(lines):
        return crm.ManualDonationIn(
            idempotency_key=uuid.uuid4().hex,
            donor=donor,
            lines=[
                dict(campaign_id=c.id, amount_cents=n, currency=cur) for n, cur in lines
            ],
        )

    emails = []
    monkeypatch.setattr(tasks, "send_email_task", lambda *args: emails.append(args))
    monkeypatch.setattr(
        tasks,
        "AsyncSessionLocal",
        lambda: AsyncSession(db.bind, expire_on_commit=False),
    )
    for lines in [
        [(10000, "TRY"), (2000, "USD")],
        [(1000, "EUR"), (2000, "EUR")],
        [(100, "TRY")] * 15,
        [(100, "TRY")] * 30,
        [(5000, "GBP")],
    ]:
        payload = mk(lines)
        result = await crm.create_manual_donation(
            _request(org, "POST"), payload, db, admin
        )
        row = await db.get(Donation, uuid.UUID(result["id"]))
        assert (await receipt_print_data(db, row))[
            "verify_amount_cents"
        ] == row.amount_cents
        labels = []
        orig = receipt_pdf.canvas.Canvas.drawString

        def draw(self, x, y, txt, *a, **kw):
            if txt == "Genel Bağış":
                labels.append(round(y, 1))
            return orig(self, x, y, txt, *a, **kw)

        with monkeypatch.context() as mp:
            mp.setattr(receipt_pdf.canvas.Canvas, "drawString", draw)
            await tasks._fetch_donation_and_send_receipt(str(row.id))
        mail = emails[-1][2]
        assert emails[-1][3]
        if len(lines) > 1:
            assert len(labels) == len(lines)
        totals = {}
        for n, cur in lines:
            totals[cur] = totals.get(cur, 0) + n
        assert result["totals"] == totals
        listing = await crm.list_receipts(
            _request(org), db=db, current_user=admin, with_totals=True
        )
        assert (
            next(r for r in listing["items"] if r["receipt_seq"] == row.receipt_seq)[
                "totals"
            ]
            == totals
        )
        if len(totals) > 1:
            ctx = await sms_service.build_context(db, org.id, donation=row)
            assert (
                "100" in ctx["tutar"]
                and "20" in ctx["tutar"]
                and not ctx["para_birimi"]
            )
        assert result["total_cents"] == (
            sum(totals.values()) if len(totals) == 1 else None
        )
        for cur, n in totals.items():
            assert receipt_pdf._fmt_amount(n, cur) in mail
        before = len(emails)
        assert await tasks._fetch_donation_and_send_receipt(row.id)
        assert len(emails) == before


async def test_import(db_session):
    db = db_session
    for x in range(2):
        org, admin, c = await _setup(db)
        contents = "Bağışçı;Telefon;Tutar;Tarih\nTest Kisi;05551112233;100;05.03.2025\n".encode()
        resp = await data_tools.import_receipts(
            _request(org, "POST"),
            _upload("test.csv", contents),
            json.dumps(dict(full_name=0, phone=1, amount=2, paid_on=3)),
            False,
            c.id,
            db=db,
            current_user=admin,
        )
        assert resp["imported"] == 1
        again = await data_tools.import_receipts(
            _request(org, "POST"),
            _upload("test.csv", contents),
            json.dumps(dict(full_name=0, phone=1, amount=2, paid_on=3)),
            False,
            c.id,
            db=db,
            current_user=admin,
        )
        assert again["already_imported"] == 1 and again["imported"] == 0


async def test_form(db_session):
    db = db_session
    org, a, c = await _setup(db)
    p = _manual(c)
    p.idempotency_key = "a" * 100
    assert (await crm.create_manual_donation(_request(org, "POST"), p, db, a))["id"]
    org, a, c = await _setup(db)
    c.campaign_type = "kurban"
    await db.flush()
    with pytest.raises(HTTPException) as exc:
        await crm.create_manual_donation(_request(org, "POST"), _manual(c), db, a)
    assert exc.value.status_code == 422


async def test_money_box(db_session, monkeypatch):
    db = db_session
    org, a, c = await _setup(db)
    box = MoneyBox(
        organization_id=org.id, location_name="Test", code="001", campaign_id=c.id
    )
    db.add(box)
    await db.flush()
    row = await field_ops.collect_money_box(
        _request(org, "POST"),
        box.id,
        field_ops.CollectionIn(idempotency_key=uuid.uuid4().hex, amount_cents=10000),
        db,
        a,
    )

    async def no_push(*args, **kwargs):
        pass

    monkeypatch.setattr(staff_notify, "notify_receipt_cancelled", no_push)
    await crm.cancel_manual_donation(
        _request(org, "POST"),
        uuid.UUID(row["donation_id"]),
        crm.CancelIn(reason="Test iptal"),
        db,
        a,
    )
    totals = await field_ops._box_totals(db, [box.id])
    report = await field_ops.money_box_report(_request(org), db=db, current_user=a)
    assert (
        not totals.get(box.id)
        and not report["collections"]
        and report["total_cents"] == 0
    )
    assert box.last_collected_at is None


async def test_cancel(db_session, monkeypatch):
    db = db_session
    org, a, c = await _setup(db)
    p = _manual(
        c,
        donor=crm.ManualDonor(
            first_name="Demo", email="test@example.org", phone="05551112233"
        ),
    )
    p.send_receipt = True
    row = await crm.create_manual_donation(_request(org, "POST"), p, db, a)

    async def no_push(*args, **kwargs):
        pass

    monkeypatch.setattr(staff_notify, "notify_receipt_cancelled", no_push)
    await crm.cancel_manual_donation(
        _request(org, "POST"),
        uuid.UUID(row["id"]),
        crm.CancelIn(reason="Test iptal"),
        db,
        a,
    )
    event = (
        await db.execute(
            select(OutboxEvent).where(
                OutboxEvent.aggregate_id == uuid.UUID(row["id"]),
                OutboxEvent.event_type == "receipt.send",
            )
        )
    ).scalar_one()
    emails = []
    sms = []

    async def fake_sms(*args, **kwargs):
        sms.append(args[2])

    monkeypatch.setattr(tasks, "send_email_task", lambda *args: emails.append(args))
    monkeypatch.setattr(sms_service, "send_event_sms", fake_sms)
    monkeypatch.setattr(
        tasks,
        "AsyncSessionLocal",
        lambda: AsyncSession(db.bind, expire_on_commit=False),
    )
    await tasks._fetch_donation_and_send_receipt(row["id"])
    assert event.status.value == "cancelled" and not emails and not sms


async def test_aggregate_limit(db_session):
    db = db_session
    org, a, c = await _setup(db)
    c.collected_cents = 2147483600
    await db.commit()
    await crm.create_manual_donation(
        _request(org, "POST"), _manual(c, amount=10000), db, a
    )
    assert c.collected_cents == 2147493600


async def test_match_and_reporting(db_session):
    db = db_session
    org, user, c = await _setup(db)
    req = _request(org, "POST")
    book = await receipt_books.create_book(
        req, receipt_books.BookIn(series="A", start_no=1, end_no=100), db, user
    )
    common = "05551112233"
    rows = []
    for idx, (name, amt, cur) in enumerate(
        [("Ali", 10000, "TRY"), ("Zeynep", 2000, "USD")]
    ):
        p = _manual(
            c,
            amt,
            donor=crm.ManualDonor(first_name=name, phone=common),
            currency=cur,
            receipt_book_id=uuid.UUID(book["id"]),
            official_no=idx + 3,
        )
        res = await crm.create_manual_donation(req, p, db, user)
        row = await db.get(Donation, uuid.UUID(res["id"]))
        rows.append(row)
        assert (await db.get(Donor, row.donor_id)).first_name == name
    assert rows[0].donor_id != rows[1].donor_id
    y = datetime.now(crm.TZ).year
    data = await reports._compute_derbis(db, org.id, y)
    assert (
        data["total_income_cents"] == 10000
        and data["totals_by_currency"]["USD"]["income"] == 2000
    )
    assert data["used_sheets"] == 2
    assert (await reports.derbis_summary_pdf(req, y, db)).body.startswith(b"%PDF")
    for kind in ["aid", "members", "receipts"]:
        csv = await reports.derbis_csv_export(req, kind, y, db)
        assert csv.status_code == 200 and csv.body.startswith(bytes.fromhex("efbbbf"))
        if kind == "receipts":
            assert b"Zeynep" in csv.body
    from app.models.receipt_book import ReceiptBook

    ledger = await db.get(ReceiptBook, uuid.UUID(book["id"]))
    ledger.voided = [
        {"no": 1, "at": f"{y}-01-02T00:00:00+03:00"},
        {"no": 2, "at": f"{y-1}-01-02T00:00:00+03:00"},
    ]
    await crm.cancel_manual_donation(
        req, rows[0].id, crm.CancelIn(reason="Test iptal"), db, user
    )
    net = await reports._compute_derbis(db, org.id, y)
    assert (net["used_sheets"], net["cancelled_sheets"], net["voided_sheets"]) == (
        1,
        1,
        1,
    )


async def test_year_boundary_exports_and_subscriptions(db_session):
    from app.models.field_ops import Region, AidPackage, AidRecipient, AidDistribution
    from app.models.membership import Member
    from app.models.subscription import Subscription

    db = db_session
    org, user, c = await _setup(db)
    req = _request(org)
    result = await crm.create_manual_donation(req, _manual(c), db, user)
    row = await db.get(Donation, uuid.UUID(result["id"]))
    stamp = datetime(2025, 12, 31, 21, 15, tzinfo=timezone.utc)
    row.paid_at = stamp
    region = Region(organization_id=org.id, name="Merkez")
    recipient = AidRecipient(organization_id=org.id, full_name="Test Kisi")
    pkg = AidPackage(organization_id=org.id, name="Gida", unit_cost_cents=1245)
    db.add_all([region, recipient, pkg])
    await db.flush()
    db.add_all(
        [
            Member(
                organization_id=org.id,
                donor_id=row.donor_id,
                member_no="ABC",
                joined_on=date(2025, 1, 1),
            ),
            Subscription(
                organization_id=org.id,
                donor_id=row.donor_id,
                campaign_id=c.id,
                amount_cents=2500,
                next_charge_date=stamp,
            ),
            AidDistribution(
                organization_id=org.id,
                region_id=region.id,
                recipient_id=recipient.id,
                package_id=pkg.id,
                status="delivered",
                quantity=2,
                delivered_at=stamp,
            ),
        ]
    )
    await db.flush()
    for kind, expected in [
        ("aid", "01.01.2026;Test Kisi;;Merkez;24.90"),
        ("members", "ABC;Ali"),
        ("receipts", "01.01.2026;Ali"),
    ]:
        assert expected in (
            await reports.derbis_csv_export(req, kind, 2026, db)
        ).body.decode("utf-8-sig")
    assert (await reports._compute_derbis(db, org.id, 2025))["total_income_cents"] == 0
    assert (await reports._compute_derbis(db, org.id, 2026))[
        "total_income_cents"
    ] == 10000
    for a, b, n in [
        (date(2026, 1, 1), None, 1),
        (None, date(2025, 12, 31), 0),
        (date(2026, 1, 1), date(2026, 1, 1), 1),
    ]:
        assert (
            await admin_features.list_subscriptions(
                req, next_start=a, next_end=b, db=db, current_user=user
            )
        )["total"] == n


async def test_fx_history_applies_once(db_session):
    from app.models.fx import FxHistory
    from app.services.fx import retry_pending_fx
    from app.operations import counters, differences

    db = db_session
    org, user, c = await _setup(db)
    day = datetime.now(crm.TZ).date() - timedelta(days=30)
    row = await crm.create_manual_donation(
        _request(org), _manual(c, 5000, currency="GBP", paid_on=day), db, user
    )
    donation = await db.get(Donation, uuid.UUID(row["id"]))
    donor = await db.get(Donor, donation.donor_id)
    assert donation.payment_details["donor_fx_pending"]
    db.add(FxHistory(currency="GBP", published_on=day + timedelta(days=1), rate_try=80))
    await db.flush()
    await retry_pending_fx(db)
    assert donor.total_donated_cents == 0
    db.add(FxHistory(currency="GBP", published_on=day, rate_try=52))
    await db.flush()
    await retry_pending_fx(db)
    await retry_pending_fx(db)
    assert (
        donor.total_donations == 1
        and donor.total_donated_cents == c.collected_cents == 260000
    )
    assert day.isoformat() in donation.payment_details["donor_rate"]
    assert not donation.payment_details["donor_fx_pending"]
    before = await counters(db)
    c.collected_cents -= 10
    await db.flush()
    assert (await counters(db))["campaign_mismatch"] == before["campaign_mismatch"] + 1
    from app.models.accounting import LedgerEntry
    from sqlalchemy import select

    entry = (
        await db.execute(
            select(LedgerEntry).filter_by(source_type="donation", source_id=donation.id)
        )
    ).scalar_one()
    entry.amount_cents += 15
    await db.flush()
    rows = {
        r["kind"]: r
        for r in await differences(db)
        if r["organization_id"] == str(org.id)
    }
    assert rows["campaign_mismatch"]["currency"] == "TRY"
    assert rows["campaign_mismatch"]["absolute_difference_cents"] == 10
    assert rows["ledger_mismatch"]["currency"] == "GBP"
    assert rows["ledger_mismatch"]["absolute_difference_cents"] == 15


def test_rate_source_and_units(monkeypatch):
    from app.utils import tcmb

    class Bulletin:
        content = (
            '<Tarih_Date Tarih="15.02.2026">'
            + "".join(
                f'<Currency CurrencyCode="{c}"><Unit>100</Unit><ForexSelling>3550</ForexSelling></Currency>'
                for c in ["USD", "EUR", "CHF", "SAR", "GBP"]
            )
            + "</Tarih_Date>"
        ).encode()

        def raise_for_status(self):
            pass

    monkeypatch.setattr(tcmb.requests, "get", lambda *a, **kw: Bulletin())
    result = tcmb.fetch_tcmb_currency_rates()
    assert (
        len(result) == 5
        and set(result.values()) == {35.5}
        and result.published_on == date(2026, 2, 15)
    )


async def test_jobs_consent_expiry_and_deduplication(db_session, monkeypatch):
    from app.models.automation import ConsentRecord
    from app.models.sms_message import SmsMessage
    from app.core.config import settings
    import asyncio

    db = db_session
    org, user, c = await _setup(db)
    org.enabled_addons = ["sms_donation"]
    org.settings = {"abandoned_sms": True}
    org.subscription_ends_at = datetime.now(timezone.utc) - timedelta(days=2)
    d = Donor(
        organization_id=org.id, first_name="Demo", phone="05321112233", allow_sms=True
    )
    db.add(d)
    await db.flush()
    order = PaymentOrder(
        organization_id=org.id,
        donor_id=d.id,
        merchant_payment_id=uuid.uuid4().hex,
        idempotency_key=uuid.uuid4().hex,
        payment_method="credit_card",
        total_cents=2000,
        created_at=datetime.now(timezone.utc) - timedelta(minutes=90),
    )
    db.add(order)
    await db.commit()
    monkeypatch.setattr(settings, "SENDGRID_API_KEY", "")
    monkeypatch.setattr(
        tasks,
        "AsyncSessionLocal",
        lambda: AsyncSession(db.bind, expire_on_commit=False),
    )
    await asyncio.to_thread(tasks.check_platform_subscriptions_task.run)
    await db.refresh(org)
    assert org.subscription_status == "past_due"

    async def run():
        await asyncio.to_thread(tasks.recover_abandoned_donations_task.run)
        return await db.scalar(
            select(func.count())
            .select_from(SmsMessage)
            .where(SmsMessage.organization_id == org.id)
        )

    assert await run() == 0
    db.add(
        ConsentRecord(
            organization_id=org.id,
            donor_id=d.id,
            consent_type="sms_marketing",
            granted=True,
            document_version="v1",
        )
    )
    await db.commit()
    assert await run() == 1
    assert await run() == 1
    message = await db.scalar(
        select(SmsMessage).where(SmsMessage.organization_id == org.id)
    )
    order.status = PaymentOrderStatus.PAID
    await db.commit()
    assert await sms_service.process_in(db, message.id) == "cancelled"


async def test_readiness(db_session, monkeypatch):
    from app import main
    from redis.asyncio import Redis
    from httpx import AsyncClient, ASGITransport

    async def yes(self):
        return True

    async def no(self):
        raise ConnectionError("fake")

    async with AsyncClient(
        transport=ASGITransport(app=main.app), base_url="http://localhost"
    ) as client:
        monkeypatch.setattr(Redis, "ping", yes)
        assert (await client.get("/ready")).status_code == 200
        monkeypatch.setattr(Redis, "ping", no)
        assert (await client.get("/ready")).status_code == 503
        assert (await client.get("/health")).status_code == 200


def test_connector_and_export_inventory():
    from app.banking import CONNECTORS
    from app.main import app

    methods = app.openapi()["paths"]["/api/v1/payments/{provider_key}/return"]
    assert methods["get"]["operationId"] != methods["post"]["operationId"]
    from app.api.v1 import donor_portal

    assert (
        len(
            [
                r
                for r in donor_portal.router.routes
                if r.path.endswith("/me/export/{fmt}")
            ]
        )
        == 1
    )
    assert {key for key, cls in CONNECTORS.items() if cls.ready} == {
        "vakifkatilim",
        "ziraatkatilim",
        "kuveytturk",
    }
    assert (
        len(
            [key for key, cls in CONNECTORS.items() if not cls.ready and key != "other"]
        )
        == 12
    )


@pytest.mark.parametrize("length", [16, 100, 101])
async def test_receipt_key_boundaries(db_session, length):
    from app.api.v1.membership import DuesPaymentIn, pay_dues
    from app.models.membership import Member, MemberDue
    from pydantic import ValidationError

    db = db_session
    org, user, c = await _setup(db)
    key = "k" * length
    donor = Donor(organization_id=org.id, first_name="Deniz")
    box = MoneyBox(
        organization_id=org.id, location_name="Yer", code="K001", campaign_id=c.id
    )
    db.add_all([donor, box])
    await db.flush()
    member = Member(organization_id=org.id, donor_id=donor.id, member_no="1")
    db.add(member)
    await db.flush()
    due = MemberDue(
        organization_id=org.id,
        member_id=member.id,
        period="2026-08",
        due_date=date.today(),
        amount_cents=5000,
    )
    db.add(due)
    await db.flush()
    constructors = [
        lambda: crm.ManualDonationIn(
            idempotency_key=key,
            donor_id=donor.id,
            lines=[dict(campaign_id=c.id, amount_cents=1000)] * 2,
        ),
        lambda: field_ops.CollectionIn(idempotency_key=key, amount_cents=2000),
        lambda: DuesPaymentIn(
            idempotency_key=key, due_ids=[due.id], send_receipt=False
        ),
    ]
    if length > 100:
        for constructor in constructors:
            with pytest.raises(ValidationError):
                constructor()
        return
    req = _request(org, "POST")
    assert (
        len(
            (await crm.create_manual_donation(req, constructors[0](), db, user))[
                "receipt_numbers"
            ]
        )
        == 2
    )
    assert (
        await field_ops.collect_money_box(req, box.id, constructors[1](), db, user)
    )["donation_id"]
    assert (
        await field_ops.collect_money_box(req, box.id, constructors[1](), db, user)
    )["duplicate"]
    assert (await pay_dues(req, constructors[2](), db, user))["amount_cents"] == 5000


async def test_simultaneous_refunds_and_failed_commit(db_session, monkeypatch):
    import asyncio

    db = db_session
    org, admin, rep, c, payer, _ = await _base(db)
    order, _, rows = await _basket_payment(
        db, org, payer, [(c, 10000, None, None), (c, 20000, None, None)]
    )
    await db.commit()
    calls = []

    class Bank:
        async def refund(self, **kwargs):
            calls.append(kwargs["amount_cents"])
            await asyncio.sleep(0.05)
            return RefundResult(True, "ref")

    async def fake(*args):
        return Bank()

    monkeypatch.setattr(checkout, "attempt_provider", fake)

    async def refund(row, fail=False):
        async with AsyncSession(
            db.bind, expire_on_commit=False, autoflush=False
        ) as session:
            if fail:
                original = session.commit

                async def fail_after_provider():
                    if len(calls) == 2:
                        raise RuntimeError("simulated commit failure")
                    await original()

                session.commit = fail_after_provider
            return await checkout.refund_payment(
                _request(org, "POST"),
                order.id,
                checkout.RefundIn(donation_ids=[row.id]),
                session,
                admin,
            )

    results = await asyncio.gather(
        refund(rows[0]), refund(rows[0]), return_exceptions=True
    )
    assert calls == [rows[0].amount_cents]
    assert any(
        isinstance(r, dict) and r["status"] == "partially_refunded" for r in results
    )
    assert all(
        isinstance(r, dict) or (isinstance(r, HTTPException) and r.status_code == 409)
        for r in results
    )
    with pytest.raises(RuntimeError, match="simulated commit"):
        await refund(rows[1], True)
    with pytest.raises(HTTPException) as exc:
        await refund(rows[1])
    assert exc.value.status_code == 409 and len(calls) == 2
    history = await checkout.refund_history(_request(org), order.id, db, admin)
    assert {r["status"] for r in history} == {"pending", "completed"}


def test_hidden_numbers_in_reminders():
    from app.api.deps import mask_phone
    from app.services.reminders import redact_phones
    from app.models.user import User, UserRole

    user = User(role=UserRole.READONLY)
    text = redact_phones(
        "Ara 0532 111 22 33 veya +44 20 7123 4567", lambda n: mask_phone(n, user)
    )
    assert "111" not in text and "7123" not in text and "***" in text


async def test_email_retry_does_not_repeat_after_sms_failure(db_session, monkeypatch):
    db = db_session
    org, a, c = await _setup(db)
    p = _manual(
        c,
        donor=crm.ManualDonor(
            first_name="Test", email="demo@example.org", phone="05551112233"
        ),
    )
    row = await crm.create_manual_donation(_request(org), p, db, a)
    calls = []

    async def fail(*a, **kw):
        calls.append("sms")
        if calls.count("sms") == 1:
            raise RuntimeError("provider")

    monkeypatch.setattr(tasks, "send_email_task", lambda *a: calls.append("email"))
    monkeypatch.setattr(sms_service, "send_event_sms", fail)
    monkeypatch.setattr(
        tasks,
        "AsyncSessionLocal",
        lambda: AsyncSession(db.bind, expire_on_commit=False),
    )
    with pytest.raises(RuntimeError, match="SMS"):
        await tasks._fetch_donation_and_send_receipt(row["id"])
    assert await tasks._fetch_donation_and_send_receipt(row["id"])
    assert calls == ["email", "sms", "sms"]


async def test_shared_phone_in_file_and_manual_conflict(db_session):
    db = db_session
    org, user, c = await _setup(db)
    content = "Ad Soyad;Telefon\nAli Can;05321112233\nZeynep Can;05321112233\nAli Can;05321112233\n".encode()
    for dry in [True, False]:
        result = await data_tools.import_donors(
            _request(org, "POST"),
            _upload("test.csv", content),
            json.dumps({"full_name": 0, "phone": 1}),
            dry,
            None,
            db=db,
            current_user=user,
        )
        assert result["created"] == 2 and result["matched"] == 1
    payload = _manual(c)
    row = await crm.create_manual_donation(_request(org), payload, db, user)
    assert (await crm.create_manual_donation(_request(org), payload, db, user))[
        "id"
    ] == row["id"]
    with pytest.raises(HTTPException) as exc:
        await crm.create_manual_donation(
            _request(org), payload.model_copy(update={"amount_cents": 1500}), db, user
        )
    assert exc.value.status_code == 409


async def test_checkout_aggregate_rejected_before_bank(db_session):
    from app.models.campaign import CampaignStatus

    org, user, c = await _setup(db_session)
    c.status = CampaignStatus.ACTIVE
    await db_session.flush()
    payload = checkout.CheckoutSessionCreate(
        idempotency_key=uuid.uuid4().hex,
        kvkk_accepted=True,
        terms_accepted=True,
        donor=dict(first_name="Test", last_name="Kisi", phone="05321234567"),
        items=[dict(campaign_id=c.id, unit_amount_cents=900_000_000)] * 3,
    )
    with pytest.raises(HTTPException) as exc:
        await checkout.create_checkout_session(_request(org), payload, db_session, None)
    assert exc.value.status_code == 422 and "sınır" in exc.value.detail
    assert not await db_session.scalar(
        select(PaymentOrder.id).where(PaymentOrder.organization_id == org.id)
    )
