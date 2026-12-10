import asyncio
import logging

from app.core.config import settings

logger = logging.getLogger(__name__)


async def _record(organization_id, phone: str, log_text: str, ok: bool, source: str, error: str | None = None) -> None:
    """Keep a trace of a directly sent SMS in the organisation's SMS log (never the secret text)."""
    from uuid import UUID
    from app.core.db import AsyncSessionLocal
    from app.services.sms_service import enqueue_sms
    try:
        async with AsyncSessionLocal() as session:
            row = await enqueue_sms(session, UUID(str(organization_id)), phone, log_text, source=source,
                                    status="sent" if ok else "failed")
            row.error = error
            await session.commit()
    except Exception:  # noqa: BLE001 - logging must never block a login code
        logger.exception("SMS kaydı yazılamadı")


async def send_sms(phone: str, message: str, organization_id=None, log_text: str | None = None,
                   source: str = "otp") -> bool:
    """Send an SMS right away with the organisation's own provider account (platform account as fallback).

    Used for login codes, which cannot wait in a queue. With `log_text` (the message with the
    code masked) the send is recorded in the organisation's SMS log.
    Without any configured account the message is only logged outside production.
    """
    if settings.DEMO_MODE:
        logger.info("[DEMO_MODE] SMS gönderimi atlandı: %s", phone)
        return False
    ok, error = await _send_now(phone, message, organization_id)
    if log_text and organization_id:
        await _record(organization_id, phone, log_text, ok, source, error)
    return ok


async def send_login_code(phone: str, message: str, code: str, organization_id=None,
                          log_text: str | None = None, source: str = "otp") -> str:
    """Send a login code: over WhatsApp when the organisation turned that on (mesajhizmeti OTP
    template), otherwise — or when WhatsApp fails — by SMS. Returns the channel used ("whatsapp" / "sms")."""
    if organization_id and await _send_whatsapp_otp(phone, code, organization_id):
        return "whatsapp"
    await send_sms(phone, message, organization_id, log_text=log_text, source=source)
    return "sms"


async def _send_whatsapp_otp(phone: str, code: str, organization_id) -> bool:
    if settings.DEMO_MODE:
        return False
    from datetime import datetime, timezone
    from uuid import UUID

    from app.core.db import AsyncSessionLocal
    from app.models.channels import WhatsAppMessage
    from app.models.organization import Organization
    from app.services import whatsapp as wa
    from app.services import whatsapp_mh as mh
    from app.services.whatsapp_inbox import settings_of

    try:
        async with AsyncSessionLocal() as session:
            org = await session.get(Organization, UUID(str(organization_id)))
            conf = settings_of(org).get("otp") or {}
            if not org or not conf.get("enabled"):
                return False
            creds = await wa.load_account(session, org)
            to = wa.normalize_phone(phone)
            if "otp" not in wa.capabilities(creds) or not wa.configured(creds) or len(to) < 10:
                return False
            row = WhatsAppMessage(organization_id=org.id, phone=to, kind="template", source="otp",
                                  template_name=conf.get("template") or None, language=conf.get("language") or "tr",
                                  body="Giriş kodu ******", status="queued", attempts=1)
            try:
                data = await mh.send_otp(creds, to, code, template_name=conf.get("template") or None,
                                         language=conf.get("language") or None)
                row.status, row.provider_ref = "sent", data.get("messageId")
                row.template_name = data.get("templateName") or row.template_name
                row.sent_at = datetime.now(timezone.utc)
            except mh.MHError as exc:
                row.status, row.error = "failed", str(exc)
                logger.warning("WhatsApp giriş kodu gönderilemedi, SMS'e geçiliyor: %s", exc)
            session.add(row)
            await session.commit()
            return row.status == "sent"
    except Exception:  # noqa: BLE001 - the SMS path must still run
        logger.exception("WhatsApp giriş kodu denemesi başarısız")
        return False


async def _send_now(phone: str, message: str, organization_id) -> tuple[bool, str | None]:
    from app.core.db import AsyncSessionLocal
    from app.services.tenant_credentials import sms_account
    from app.sms import PROVIDERS, SmsError, deliver

    async with AsyncSessionLocal() as session:
        account = await sms_account(session, organization_id)
    provider = PROVIDERS.get(account.get("provider") or "")
    if provider and not account.get("disabled") and provider(account).configured:
        try:
            await asyncio.to_thread(deliver, phone, message, account)
            return True, None
        except SmsError as exc:
            logger.error("SMS gönderilemedi: %s", exc)
            return False, str(exc)
    if settings.ENVIRONMENT == "production":
        logger.error("SMS hesabı yapılandırılmadı; mesaj gönderilmedi")
        return False, "SMS hesabı yapılandırılmadı"
    logger.info("[dev] SMS %s: %s", phone, message)
    return True, None
