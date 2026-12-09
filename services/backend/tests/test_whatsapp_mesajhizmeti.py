"""WhatsApp through mesajhizmeti.com.tr: sending, errors, webhook, event fallback, OTP and the admin API."""
import hashlib
import hmac
import json
import uuid
from datetime import datetime, timezone

import httpx
import pytest
from cryptography.fernet import Fernet
from sqlalchemy import select

from app.core.config import settings
from app.models.campaign import Campaign
from app.models.channels import WhatsAppConversation, WhatsAppMessage
from app.models.donation import Donation, DonationStatus, Donor
from app.models.organization import Organization, OrganizationDomain
from app.models.sms_message import SmsMessage
from app.models.user import User, UserRole
from app.services import whatsapp as wa
from app.services import whatsapp_mh as mh
from app.services.integrations import HOOK_SECRET, hook_token
from app.services.sms_service import send_event_sms
from app.services.tenant_credentials import save_credentials

CREDS = {"api_key": "mh_grp_test", "device_id": "dev1", "webhook_secret": "whsec_x", HOOK_SECRET: "hsec"}
EVENT = {"bagis_alindi": {"channel": "whatsapp", "template_name": "bagis_alindi", "language": "tr",
                          "params": ["{ad_soyad}", "{tutar}"]}}


@pytest.fixture(autouse=True)
def encryption_key(monkeypatch):
    monkeypatch.setattr(settings, "CREDENTIALS_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.setattr(wa, "kick_dispatch", lambda: None)


def _account():
    return wa.Account(wa.MESAJHIZMETI, CREDS)


async def _setup(db, *, events=None, whatsapp=None):
    slug = f"m-{uuid.uuid4().hex[:8]}"
    org = Organization(slug=slug, subdomain=slug, name="Hayır Derneği", legal_name="Hayır Derneği",
                       email=f"{slug}@example.com", primary_domain=f"{slug}.example.com", plan="ileri",
                       enabled_addons=["whatsapp"], extra_user_seats=0,
                       settings={"whatsapp": {"provider": "mesajhizmeti", **(whatsapp or {}), "events": events or {}}})
    db.add(org)
    await db.flush()
    admin = User(organization_id=org.id, email=f"{slug}@example.com", hashed_password="x", first_name="Ayşe",
                 last_name="Admin", role=UserRole.STK_ADMIN)
    campaign = Campaign(organization_id=org.id, slug="su-kuyusu", title="Su Kuyusu", summary="s",
                        target_cents=1_000_000, collected_cents=0)
    donor = Donor(organization_id=org.id, first_name="Seçkin", last_name="Bozkurt", phone="0545 623 67 12",
                  whatsapp_opt_in_at=datetime.now(timezone.utc))
    db.add_all([admin, campaign, donor,
                OrganizationDomain(organization_id=org.id, domain=f"{slug}.example.org", status="active",
                                   verification_token="t", is_primary=True)])
    await db.flush()
    await save_credentials(db, org.id, "mesajhizmeti", CREDS, actor="t")
    return org, admin, campaign, donor


def _client(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


# --- client ----------------------------------------------------------------------------------------

async def test_send_text_template_and_media_bodies():
    calls = []

    def handler(request):
        calls.append((request.url.path, request.headers["authorization"], json.loads(request.content)))
        return httpx.Response(200, json={"success": True, "messageId": f"wamid.{len(calls)}", "chatId": "c"})

    async with _client(handler) as client:
        a = await mh.send(CREDS, to="905456236712", kind="text", text="Merhaba", client=client)
        await mh.send(CREDS, to="905456236712", kind="template", template_name="bagis", params=["Ali", ""],
                      media={"header": {"type": "image", "link": "https://x/y.jpg"}}, client=client)
        await mh.send(CREDS, to="905456236712", kind="document", text="Makbuz",
                      media={"link": "https://x/m.pdf", "filename": "m.pdf"}, client=client)
        await mh.send(CREDS, to="905456236712", kind="interactive", interactive={
            "type": "button", "body": "Seçin", "buttons": [{"id": "a", "title": "Bağış"}]}, client=client)
    assert a["messageId"] == "wamid.1"
    assert calls[0] == ("/api/v1/messages/text", "Bearer mh_grp_test",
                        {"deviceId": "dev1", "to": "905456236712", "message": "Merhaba"})
    assert calls[1][0] == "/api/v1/messages/template"
    assert calls[1][2]["variables"] == ["Ali", "-"] and calls[1][2]["templateName"] == "bagis"
    assert calls[1][2]["components"][0]["parameters"][0]["image"]["link"] == "https://x/y.jpg"
    assert calls[2][0] == "/api/v1/messages/document" and calls[2][2]["filename"] == "m.pdf"
    assert calls[2][2]["caption"] == "Makbuz"
    assert calls[3][0] == "/api/v1/messages/text" and "• Bağış" in calls[3][2]["message"]


async def test_errors_are_turkish_and_temporary_ones_retry():
    def handler(request):
        return httpx.Response(402, json={"success": False, "error": "no money", "code": "INSUFFICIENT_BALANCE"})

    async with _client(handler) as client:
        with pytest.raises(mh.MHError) as err:
            await mh.send(CREDS, to="905456236712", kind="text", text="x", client=client)
    assert "bakiyesi yetersiz" in str(err.value) and not err.value.retryable

    def busy(request):
        return httpx.Response(503, json={"success": False, "error": "x", "code": "GROUP_MAP_UNAVAILABLE"})

    async with _client(busy) as client:
        with pytest.raises(mh.MHError) as err:
            await mh.send(CREDS, to="905456236712", kind="text", text="x", client=client)
    assert err.value.retryable


async def test_send_queued_keeps_message_queued_on_temporary_errors_and_falls_back_on_real_ones(db_session):
    org, _, campaign, donor = await _setup(db_session, events=EVENT)
    donation = Donation(organization_id=org.id, campaign_id=campaign.id, donor_id=donor.id, amount_cents=25_000,
                        currency="TRY", status=DonationStatus.CONFIRMED, receipt_number=f"R-{uuid.uuid4().hex[:6]}",
                        payment_provider="paytr")
    db_session.add(donation)
    await db_session.flush()

    queued = await send_event_sms(db_session, org.id, "bagis_alindi", donor.phone, donor=donor, donation=donation,
                                  related=("donation", donation.id))
    assert isinstance(queued, WhatsAppMessage) and queued.template_name == "bagis_alindi"

    async with _client(lambda r: httpx.Response(502, json={"success": False, "error": "x", "code": "UPSTREAM"})) as c:
        await wa.send_queued(db_session, queued, _account(), c)
    assert queued.status == "queued" and queued.attempts == 1

    async with _client(lambda r: httpx.Response(400, json={"success": False, "error": "x",
                                                           "code": "TEMPLATE_NOT_APPROVED"})) as c:
        await wa.send_queued(db_session, queued, _account(), c)
    assert queued.status == "failed" and "onaylanmamış" in queued.error
    sms = (await db_session.execute(select(SmsMessage).where(SmsMessage.organization_id == org.id))).scalars().all()
    assert len(sms) == 1 and "250,00" in sms[0].body


async def test_account_info_and_templates():
    def handler(request):
        path = request.url.path
        if path.endswith("/me"):
            return httpx.Response(200, json={"success": True, "group": {"groupId": "1", "groupName": "G", "balance": 12.5}})
        if path.endswith("/devices"):
            return httpx.Response(200, json={"success": True, "devices": [
                {"deviceId": "dev1", "name": "Dernek", "phone": "908501112233", "connected": True, "templates": True}]})
        return httpx.Response(200, json={"success": True, "templates": [
            {"name": "bagis", "language": "tr", "category": "UTILITY", "body": "Merhaba {{1}} {{2}}",
             "variables": ["1", "2"], "header": "IMAGE"}]})

    async with _client(handler) as client:
        info = await wa.phone_info(_account(), client)
        templates = await wa.list_templates(_account(), client)
    assert info["balance"] == 12.5 and info["display_phone_number"] == "908501112233" and info["connected"]
    assert templates[0]["param_count"] == 2 and templates[0]["header_format"] == "IMAGE"


# --- webhook ---------------------------------------------------------------------------------------

def test_signature_and_parsing():
    raw = b'{"event":"status"}'
    good = "sha256=" + hmac.new(b"whsec_x", raw, hashlib.sha256).hexdigest()
    assert mh.verify_signature("whsec_x", raw, good)
    assert not mh.verify_signature("whsec_x", raw, "sha256=bad")
    status = mh.parse_status({"event": "status", "data": {"id": "w1", "status": "failed", "timestamp": 1765000000,
                                                          "error": {"code": 131026, "title": "Undeliverable"}}})
    assert status["status"] == "failed" and status["error"] == "Undeliverable"
    msg = mh.parse_incoming({"event": "message", "data": {"id": "in1", "from": "905456236712", "type": "image",
                                                          "text": "foto", "mediaUrl": "https://x/i.jpg"}})
    assert msg["kind"] == "image" and msg["media"] == {"link": "https://x/i.jpg"} and msg["body"] == "foto"


async def test_webhook_incoming_status_and_admin_api(db_session, monkeypatch):
    from app.core.db import engine
    from app.core.security import create_access_token
    from app.main import app

    await engine.dispose()
    org, admin, _, donor = await _setup(db_session)
    await db_session.commit()
    sent = []

    async def fake_call(creds, method, path, client=None, retry=True, **kwargs):
        sent.append((method, path, kwargs.get("json"), kwargs.get("params")))
        if path == "messages/text":
            return {"success": True, "messageId": f"wamid.OUT{len(sent)}"}
        if path == "campaigns":
            return {"success": True, "total": 1, "campaigns": [{"campaignId": "c1", "status": "running"}]}
        if path == "contact-books":
            return {"success": True, "contactBook": {"id": "b1"}, "added": 1, "skipped": 0}
        if path.startswith("templates/"):
            return {"success": True, "name": "bagis", "status": "REJECTED", "rejectedReason": "spam"}
        return {"success": True}

    monkeypatch.setattr(mh, "_call", fake_call)
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://e-infak.org") as http:
            url = f"/api/v1/hooks/mesajhizmeti/{hook_token(org.id, 'hsec')}"
            body = {"event": "message", "deviceId": "dev1", "groupId": "1", "sentAt": "2026-12-09T10:00:00Z",
                    "data": {"id": "in.1", "from": "905456236712", "name": "Seçkin", "type": "text",
                             "text": "Merhaba", "mediaUrl": None, "timestamp": int(datetime.now().timestamp())}}
            raw = json.dumps(body).encode()
            assert (await http.post(url, content=raw, headers={"x-mh-signature": "sha256=bad"})).status_code == 401
            sig = "sha256=" + hmac.new(b"whsec_x", raw, hashlib.sha256).hexdigest()
            for _ in range(2):  # retried delivery is stored once
                r = await http.post(url, content=raw, headers={"x-mh-signature": sig})
                assert r.status_code == 200, r.text

            headers = {"Host": f"{org.slug}.example.org",
                       "Authorization": f"Bearer {create_access_token({'sub': str(admin.id)})}"}
            account = (await http.get("/api/v1/admin-features/whatsapp/account", headers=headers)).json()
            assert account["provider"] == "mesajhizmeti" and account["configured"]
            assert "calls" not in account["capabilities"] and "otp" in account["capabilities"]
            assert account["webhook_url"].endswith(f"/hooks/mesajhizmeti/{org.id}.hsec")
            assert account["values"]["api_key"] != "mh_grp_test"  # masked

            item = (await http.get("/api/v1/admin-features/whatsapp/conversations", headers=headers)).json()["items"][0]
            assert item["unread_count"] == 1 and item["window_open"]
            r = await http.post(f"/api/v1/admin-features/whatsapp/conversations/{item['id']}/reply",
                                json={"kind": "text", "text": "Merhaba {ad}"}, headers=headers)
            assert r.status_code == 200, r.text
            assert sent[-1][2] == {"deviceId": "dev1", "to": "905456236712", "message": "Merhaba Seçkin"}
            out = (await db_session.execute(select(WhatsAppMessage).where(
                WhatsAppMessage.organization_id == org.id, WhatsAppMessage.direction == "out"))).scalar_one()
            assert out.provider_ref.startswith("wamid.OUT")

            status = json.dumps({"event": "status", "data": {"id": out.provider_ref, "status": "read",
                                                             "timestamp": int(datetime.now().timestamp())}}).encode()
            sig = "sha256=" + hmac.new(b"whsec_x", status, hashlib.sha256).hexdigest()
            assert (await http.post(url, content=status, headers={"x-mh-signature": sig})).status_code == 200
            await db_session.refresh(out)
            assert out.status == "read" and out.read_at

            r = await http.get("/api/v1/admin-features/whatsapp/calls/settings", headers=headers)
            assert r.status_code == 400 and "sağlayıcısında" in r.json()["detail"]
            r = await http.get("/api/v1/admin-features/whatsapp/provider/campaigns", headers=headers)
            assert r.status_code == 200 and r.json()["campaigns"][0]["campaignId"] == "c1"
            r = await http.get("/api/v1/admin-features/whatsapp/templates/bagis/status", headers=headers)
            assert r.status_code == 200 and r.json()["rejected_reason"] == "spam"
            r = await http.post("/api/v1/admin-features/whatsapp/provider/contact-books/export", headers=headers,
                                json={})
            assert r.status_code == 200, r.text
            assert r.json()["book_id"] == "b1" and r.json()["total"] == 1
            assert sent[-1][2]["contacts"][0]["phone"] == "905456236712"
            r = await http.put("/api/v1/admin-features/whatsapp/settings", headers=headers,
                               json={"otp": {"enabled": True, "template": "giris_kodu"}})
            assert r.status_code == 200 and r.json()["otp"]["enabled"]

            # switching back to Meta keeps both accounts; the form of the other provider can be read
            r = await http.get("/api/v1/admin-features/whatsapp/account?provider=meta", headers=headers)
            assert r.json()["provider"] == "meta" and r.json()["chosen_provider"] == "mesajhizmeti"
            assert any(f["key"] == "phone_number_id" for f in r.json()["fields"])
        conv = (await db_session.execute(select(WhatsAppConversation).where(
            WhatsAppConversation.organization_id == org.id))).scalar_one()
        assert conv.contact_name == "Seçkin"
    finally:
        await engine.dispose()


# --- login codes -------------------------------------------------------------------------------------

async def test_login_code_goes_over_whatsapp_and_falls_back_to_sms(db_session, monkeypatch):
    from app.core.db import engine
    from app.utils import sms as sms_util

    await engine.dispose()
    org, *_ = await _setup(db_session, whatsapp={"otp": {"enabled": True, "template": "", "language": "tr"}})
    await db_session.commit()
    sms_sent = []

    async def fake_sms(phone, message, organization_id=None, log_text=None, source="otp"):
        sms_sent.append(phone)
        return True

    monkeypatch.setattr(sms_util, "send_sms", fake_sms)
    otp_calls = []

    async def ok_otp(creds, to, code, **kw):
        otp_calls.append((to, code))
        return {"success": True, "messageId": "wamid.otp", "templateName": "giris"}

    monkeypatch.setattr(mh, "send_otp", ok_otp)
    try:
        assert await sms_util.send_login_code("05456236712", "kod 1234", "1234", org.id) == "whatsapp"
        assert otp_calls == [("905456236712", "1234")] and sms_sent == []

        async def bad_otp(creds, to, code, **kw):
            raise mh.MHError("Şablon bulunamadı", "TEMPLATE_NOT_FOUND", 404)

        monkeypatch.setattr(mh, "send_otp", bad_otp)
        assert await sms_util.send_login_code("05456236712", "kod 1234", "1234", org.id) == "sms"
        assert sms_sent == ["05456236712"]
        rows = (await db_session.execute(select(WhatsAppMessage).where(
            WhatsAppMessage.organization_id == org.id, WhatsAppMessage.source == "otp"))).scalars().all()
        assert sorted(r.status for r in rows) == ["failed", "sent"] and all("1234" not in (r.body or "") for r in rows)
    finally:
        await engine.dispose()


# --- campaigns, header media, contact books, follow-up -------------------------------------------------

async def test_bulk_as_scheduled_campaign_header_upload_and_contacts(db_session, monkeypatch):
    from datetime import timedelta

    from app.core.db import engine
    from app.core.security import create_access_token
    from app.main import app

    await engine.dispose()
    org, admin, _, donor = await _setup(db_session, whatsapp={"consent": {"require_opt_in_for_bulk": False}})
    db_session.add(Donor(organization_id=org.id, first_name="Ali", last_name="Veli", phone="05321112233",
                         whatsapp_opt_in_at=datetime.now(timezone.utc)))
    await db_session.commit()
    sent = []

    async def fake_call(creds, method, path, client=None, retry=True, **kwargs):
        sent.append((method, path, kwargs.get("json"), kwargs.get("params"), kwargs.get("files")))
        if path == "campaigns" and method == "POST":
            return {"success": True, "campaignId": "camp1", "status": "scheduled", "totalRecipients": 2}
        if path.startswith("media/"):
            return {"success": True, "url": "https://cdn.mh/x.jpg", "mime": "image/jpeg"}
        if path == "contact-books/b1":
            return {"success": True, "contactBook": {"id": "b1", "name": "R"}, "contacts": [{"phone": "905321112233"}],
                    "total": 1}
        return {"success": True}

    monkeypatch.setattr(mh, "_call", fake_call)
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://e-infak.org") as http:
            headers = {"Host": f"{org.slug}.example.org",
                       "Authorization": f"Bearer {create_access_token({'sub': str(admin.id)})}"}
            r = await http.post("/api/v1/admin-features/whatsapp/upload", headers=headers,
                                files={"file": ("afis.jpg", b"\xff\xd8jpeg", "image/jpeg")})
            assert r.status_code == 200, r.text
            header = r.json()
            assert header == {"type": "image", "link": "https://cdn.mh/x.jpg", "id": None, "filename": "afis.jpg",
                              "mime_type": "image/jpeg"}

            when_at = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
            r = await http.post("/api/v1/admin-features/whatsapp/bulk", headers=headers, json={
                "kind": "template", "template_name": "kurban_duyuru", "params": ["{ad}"], "via_campaign": True,
                "scheduled_at": when_at, "header_media": {"type": "image", "link": header["link"]},
                "audience": {"kind": "never_donated"}})
            assert r.status_code == 200, r.text
            assert r.json()["campaigns"][0]["campaign_id"] == "camp1" and r.json()["scheduled_at"]
            body = next(c[2] for c in sent if c[1] == "campaigns")
            assert body["templateName"] == "kurban_duyuru" and body["scheduledAt"].endswith("Z")
            assert sorted(x["to"] for x in body["recipients"]) == ["905321112233", "905456236712"]
            assert {x["variables"][0] for x in body["recipients"]} == {"Seçkin", "Ali"}
            assert body["components"][0]["parameters"][0]["image"]["link"] == "https://cdn.mh/x.jpg"
            # no per-message rows: the provider sends and counts campaign messages
            assert not (await db_session.execute(select(WhatsAppMessage).where(
                WhatsAppMessage.organization_id == org.id))).scalars().all()

            r = await http.post("/api/v1/admin-features/whatsapp/bulk", headers=headers, json={
                "kind": "template", "template_name": "x", "via_campaign": True,
                "scheduled_at": (datetime.now(timezone.utc) + timedelta(days=40)).isoformat(),
                "audience": {"kind": "numbers", "numbers": "05456236712"}})
            assert r.status_code == 400 and "30 gün" in r.json()["detail"]

            r = await http.get("/api/v1/admin-features/whatsapp/provider/contact-books/b1?search=532", headers=headers)
            assert r.status_code == 200 and r.json()["total"] == 1
            assert sent[-1][3]["search"] == "532"
            r = await http.delete("/api/v1/admin-features/whatsapp/provider/contact-books/b1/contacts/905321112233",
                                  headers=headers)
            assert r.status_code == 200 and sent[-1][:2] == ("DELETE", "contact-books/b1/contacts/905321112233")

            # template header file on a single send
            r = await http.post("/api/v1/admin-features/whatsapp/send", headers=headers, json={
                "phone": "05456236712", "kind": "template", "template_name": "afis", "params": [],
                "header_media": {"type": "image", "link": header["link"]}})
            assert r.status_code == 200, r.text
            tpl = next(c[2] for c in reversed(sent) if c[1] == "messages/template")
            assert tpl["components"][0]["parameters"][0]["image"]["link"] == "https://cdn.mh/x.jpg"
    finally:
        await engine.dispose()


async def test_follow_up_reports_template_approval_and_late_statuses(db_session, monkeypatch):
    from datetime import timedelta

    from app.core.db import engine
    from sqlalchemy.ext.asyncio import async_sessionmaker

    org, *_ = await _setup(db_session)
    wa.remember_pending_template(org, "bagis_tesekkur", "tr")
    old = datetime.now(timezone.utc) - timedelta(minutes=30)
    msg = WhatsAppMessage(organization_id=org.id, phone="905456236712", kind="text", body="x", status="sent",
                          provider_ref="wamid.late", sent_at=old, source="manual")
    db_session.add(msg)
    await db_session.commit()
    alerts = []

    async def fake_alert(db, org_id, title, body, data=None, push_body=None):
        alerts.append((title, body))
        return 1

    async def fake_status(creds, name, language=None, client=None):
        return {"name": name, "status": "REJECTED", "rejected_reason": "INVALID_FORMAT"}

    async def fake_message(creds, message_id, client=None):
        return {"id": message_id, "status": "read", "readAt": datetime.now(timezone.utc).isoformat()}

    import app.services.staff_notify as staff_notify
    monkeypatch.setattr(staff_notify, "notify_system_alert", fake_alert)
    monkeypatch.setattr(mh, "template_status", fake_status)
    monkeypatch.setattr(mh, "message_status", fake_message)
    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)
    changed = await wa.poll_mesajhizmeti(factory)
    assert changed >= 2
    assert alerts and "reddedildi" in alerts[0][0] and "INVALID_FORMAT" in alerts[0][1]
    await db_session.refresh(msg)
    await db_session.refresh(org)
    assert msg.status == "read" and msg.read_at
    assert org.settings["whatsapp"]["pending_templates"] == [] and org.settings["whatsapp"]["polled_at"]
    # within ten minutes nothing is asked again
    assert await wa.poll_mesajhizmeti(factory) == 0
