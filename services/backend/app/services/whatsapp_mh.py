"""mesajhizmeti.com.tr: a Turkish WhatsApp Business provider (https://ws.mesajhizmeti.com.tr/api/docs).

The organisation gets a group key (`mh_grp_…`) and a device (its WhatsApp number) from the provider's
panel. Every send is charged to the group's balance. Compared with Meta's Cloud API:

- Media goes by public https URL: files are uploaded to `/media/{type}` first, which returns the URL.
- Templates take `variables` (a list for {{1}}, {{2}}…) instead of body parameter objects.
- No interactive (button / list) messages, read receipts, calls or template deletion.
- Extras: OTP sends, provider-side campaigns and contact books, the group balance.
- Webhooks are set up in the provider's panel and signed with `X-MH-Signature: sha256=<hmac>`.
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import logging
import mimetypes
import os
import re
from datetime import datetime, timezone
from typing import Any, Optional
from urllib.parse import urlparse

import httpx

logger = logging.getLogger(__name__)

API_BASE = "https://ws.mesajhizmeti.com.tr/api/v1"
if os.environ.get("ENVIRONMENT", "development") != "production" and os.environ.get("MESAJHIZMETI_API_BASE"):
    API_BASE = os.environ["MESAJHIZMETI_API_BASE"].rstrip("/")  # local testing against a mock
PROVIDER = "mesajhizmeti"
CAPABILITIES = {"otp", "campaigns", "contact_books", "balance", "template_status", "template_media_header", "template_buttons"}
SEND_INTERVAL = 1 / 15  # the API allows 20 requests a second per key; stay under it
MEDIA_KINDS = ("image", "video", "audio", "document")
# Upload limits of the provider (bytes); our own request limit is lower (nginx, 8 MB).
UPLOAD_LIMITS = {"video": 300, "image": 25, "audio": 100, "document": 100}

ERRORS = {
    "VALIDATION": "Eksik veya hatalı alan",
    "VARIABLE_COUNT_MISMATCH": "Şablon değişken sayısı uyuşmuyor",
    "TEMPLATE_NOT_APPROVED": "Şablon henüz onaylanmamış",
    "TEMPLATE_NOT_FOUND": "Şablon bulunamadı",
    "DEVICE_NOT_CONNECTED": "WhatsApp cihazının Meta bağlantısı yok (mesajhizmeti panelinden kontrol edin)",
    "META_ERROR": "Meta şablonu reddetti",
    "UNAUTHORIZED": "mesajhizmeti API anahtarı geçersiz veya API kapalı",
    "INSUFFICIENT_BALANCE": "mesajhizmeti bakiyesi yetersiz",
    "DEVICE_NOT_IN_GROUP": "Cihaz bu API anahtarının grubunda değil",
    "DEVICE_NOT_FOUND": "Cihaz bulunamadı (Cihaz ID'sini kontrol edin)",
    "NOT_FOUND": "Kayıt bulunamadı",
    "TEMPLATE_EXISTS": "Bu adla bir şablon zaten var",
    "ALREADY_FINISHED": "Kampanya zaten bitmiş",
    "CAMPAIGN_ACTIVE": "Kampanya hâlâ çalışıyor: önce durdurun",
    "PERMANENT_BOOK": "Sabit rehber silinemez",
    "PAYLOAD_TOO_LARGE": "Dosya veya istek çok büyük",
    "UNSUPPORTED_MEDIA": "Dosya türü desteklenmiyor",
    "VIDEO_PROCESSING": "Video dönüştürülemedi",
    "MEDIA_UPLOAD": "Şablon başlık dosyası yüklenemedi",
    "MEDIA_PROCESSING": "Dosya dönüştürülemedi",
    "RATE_LIMITED": "Gönderim hızı sınırı aşıldı; biraz sonra tekrar denenecek",
    "UPSTREAM": "mesajhizmeti gönderim servisine ulaşılamadı",
    "GROUP_MAP_UNAVAILABLE": "mesajhizmeti geçici olarak yanıt vermiyor",
}
# Temporary failures: the message stays queued and the worker tries again.
RETRYABLE = {"RATE_LIMITED", "UPSTREAM", "GROUP_MAP_UNAVAILABLE"}


class MHError(Exception):
    def __init__(self, message: str, code: Optional[str] = None, status: int = 0):
        super().__init__(message)
        self.code = code
        self.status = status

    @property
    def retryable(self) -> bool:
        return self.code in RETRYABLE or self.status in (429, 502, 503, 504) or self.status == 0


def configured(creds: Optional[dict]) -> bool:
    return bool(creds and creds.get("api_key") and creds.get("device_id"))


def verify_signature(secret: Optional[str], raw_body: bytes, header: Optional[str]) -> bool:
    """X-MH-Signature: sha256=<hex HMAC of the raw body>; without a secret on file every body is accepted."""
    if not secret:
        return True
    expected = "sha256=" + hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return bool(header) and hmac.compare_digest(expected, header.strip())


def _error_text(data: dict, status: int) -> tuple[str, Optional[str]]:
    code = data.get("code") if isinstance(data, dict) else None
    message = (data.get("error") if isinstance(data, dict) else None) or f"HTTP {status}"
    if code in ERRORS:
        detail = ERRORS[code]
        return (f"{detail} ({message})" if message and message != detail and code in ("VALIDATION", "META_ERROR")
                else detail), code
    lowered = str(message).lower()
    if "bakiye" in lowered or "balance" in lowered:
        return ERRORS["INSUFFICIENT_BALANCE"], "INSUFFICIENT_BALANCE"
    if "24" in lowered and ("saat" in lowered or "hour" in lowered):
        return "24 saatlik konuşma penceresi kapalı: serbest metin yerine onaylı şablon gönderin", code
    return str(message), code


async def _call(creds: dict, method: str, path: str, client: Optional[httpx.AsyncClient] = None,
                retry: bool = True, **kwargs) -> dict:
    if not (creds or {}).get("api_key"):
        raise MHError("mesajhizmeti hesabı tanımlı değil", "UNAUTHORIZED", 401)
    own = client is None
    client = client or httpx.AsyncClient(timeout=30.0)
    try:
        res = await client.request(method, f"{API_BASE}/{path.lstrip('/')}",
                                   headers={"Authorization": f"Bearer {creds['api_key']}"}, **kwargs)
        if res.status_code == 429 and retry:
            try:
                wait = min(float(res.headers.get("retry-after") or 1), 5.0)
            except ValueError:
                wait = 1.0
            await asyncio.sleep(wait)
            return await _call(creds, method, path, client, retry=False, **kwargs)
        try:
            data = res.json() if res.content else {}
        except ValueError:
            data = {}
        if res.is_success and (not isinstance(data, dict) or data.get("success", True) is not False):
            return data if isinstance(data, dict) else {"data": data}
        message, code = _error_text(data if isinstance(data, dict) else {}, res.status_code)
        raise MHError(message, code, res.status_code)
    except httpx.HTTPError as exc:
        raise MHError(f"mesajhizmeti'ne ulaşılamadı: {exc}", "UPSTREAM", 0) from exc
    finally:
        if own:
            await client.aclose()


# --- sending -----------------------------------------------------------------------------------

def template_variables(params: Optional[list]) -> list[str]:
    return [str(p) if str(p).strip() else "-" for p in params or []]


def interactive_as_text(spec: Optional[dict], body: Optional[str]) -> str:
    """Buttons and lists are not available here: the options are written under the text instead."""
    spec = spec or {}
    text = (spec.get("body") or body or "").strip()
    options: list[str] = []
    if spec.get("type") == "button":
        options = [b.get("title") for b in spec.get("buttons") or [] if b.get("title")]
    elif spec.get("type") == "list":
        options = [r.get("title") for s in spec.get("sections") or [] for r in s.get("rows") or [] if r.get("title")]
    elif spec.get("type") == "cta_url" and spec.get("url"):
        return f"{text}\n\n{spec.get('display_text') or 'Bağlantı'}: {spec['url']}".strip()
    if options:
        text += "\n\n" + "\n".join(f"• {o}" for o in options) + "\n\nCevap olarak seçeneği yazabilirsiniz."
    return text[:4096]


def _kind_of_mime(mime: str) -> str:
    mime = (mime or "").lower()
    for prefix in ("image", "video", "audio"):
        if mime.startswith(prefix + "/"):
            return prefix
    return "document"


async def upload_media(creds: dict, content: bytes, mime_type: str, filename: str,
                       client: Optional[httpx.AsyncClient] = None) -> dict:
    """Upload a file; returns {"link", "mime_type", "filename"} for sending."""
    kind = _kind_of_mime(mime_type)
    if not filename or "." not in filename:
        filename = (filename or "dosya") + (mimetypes.guess_extension(mime_type or "") or "")
    data = await _call(creds, "POST", f"media/{kind}", client, files={"file": (filename, content, mime_type)})
    if not data.get("url"):
        raise MHError("Dosya mesajhizmeti'ne yüklenemedi", "MEDIA_UPLOAD")
    return {"link": data["url"], "mime_type": data.get("mime") or mime_type,
            "filename": data.get("filename") or filename}


async def send(creds: dict, *, to: str, kind: str, template_name: Optional[str] = None,
               language: Optional[str] = None, params: Optional[list] = None, text: Optional[str] = None,
               media: Optional[dict] = None, interactive: Optional[dict] = None,
               client: Optional[httpx.AsyncClient] = None) -> dict:
    """Send one message; returns the provider's answer ({messageId, chatId})."""
    base: dict[str, Any] = {"deviceId": creds["device_id"], "to": to}
    if kind == "template":
        body: dict[str, Any] = {**base, "templateName": template_name,
                                "language": language or creds.get("default_language") or "tr",
                                "variables": template_variables(params)}
        components = header_components((media or {}).get("header"))
        if components:
            body["components"] = components
        return await _call(creds, "POST", "messages/template", client, json=body)
    if kind in ("image", "video", "audio", "document", "sticker"):
        media = dict(media or {})
        link = media.get("link")
        if not link:
            raise MHError("Dosya bağlantısı yok: önce dosyayı yükleyin", "VALIDATION")
        path_kind = "image" if kind == "sticker" else kind
        body = {**base, "url": link}
        if text and path_kind != "audio":
            body["caption"] = text[:1024]
        if path_kind == "document" and media.get("filename"):
            body["filename"] = media["filename"]
        return await _call(creds, "POST", f"messages/{path_kind}", client, json=body)
    if kind == "interactive":
        text = interactive_as_text(interactive, text)
    return await _call(creds, "POST", "messages/text", client, json={**base, "message": (text or "")[:4096]})


async def send_otp(creds: dict, to: str, code: str, *, template_name: Optional[str] = None,
                   language: Optional[str] = None, client: Optional[httpx.AsyncClient] = None) -> dict:
    body: dict[str, Any] = {"deviceId": creds["device_id"], "to": to, "code": str(code)[:15]}
    if template_name:
        body["templateName"] = template_name
    if language:
        body["language"] = language
    return await _call(creds, "POST", "messages/otp", client, json=body)


async def message_status(creds: dict, message_id: str, client: Optional[httpx.AsyncClient] = None) -> dict:
    return (await _call(creds, "GET", f"messages/{message_id}", client)).get("message") or {}


# --- account -----------------------------------------------------------------------------------

async def account_info(creds: dict, client: Optional[httpx.AsyncClient] = None) -> dict:
    """Balance and the chosen device, shaped like Meta's phone info where they overlap."""
    me = await _call(creds, "GET", "me", client)
    devices = (await _call(creds, "GET", "devices", client)).get("devices") or []
    wanted = str(creds.get("device_id") or "")
    digits = re.sub(r"\D", "", wanted)
    device = next((d for d in devices if str(d.get("deviceId")) == wanted
                   or (digits and re.sub(r"\D", "", str(d.get("phone") or "")) == digits)), None)
    group = me.get("group") or {}
    out: dict[str, Any] = {
        "provider": PROVIDER, "balance": group.get("balance"), "group_name": group.get("groupName"),
        "devices": [{"id": str(d.get("deviceId")), "name": d.get("name"), "phone": d.get("phone"),
                     "connected": bool(d.get("connected")), "status": d.get("status"),
                     "templates": bool(d.get("templates"))} for d in devices],
    }
    if device:
        out.update(display_phone_number=device.get("phone"), verified_name=device.get("name"),
                   connected=bool(device.get("connected")), device_status=device.get("status"),
                   can_send_templates=bool(device.get("templates")))
    else:
        out["error"] = ERRORS["DEVICE_NOT_FOUND"]
    return out


# --- templates ---------------------------------------------------------------------------------

def _template_row(item: dict) -> dict:
    components = item.get("components") or []
    body = item.get("body") or next((c.get("text") or "" for c in components if c.get("type") == "BODY"), "")
    header = next((c for c in components if c.get("type") == "HEADER"), None)
    footer = next((c.get("text") for c in components if c.get("type") == "FOOTER"), None)
    buttons = next((c.get("buttons") or [] for c in components if c.get("type") == "BUTTONS"), [])
    variables = item.get("variables")
    count = len(variables) if isinstance(variables, list) else len(set(re.findall(r"\{\{(\w+)\}\}", body)))
    header_format = item.get("header") if isinstance(item.get("header"), str) else (header or {}).get("format")
    return {
        "id": item.get("templateId") or item.get("id") or item.get("name"), "name": item.get("name"),
        "language": item.get("language"), "status": item.get("status") or "APPROVED",
        "category": item.get("category"), "body": body, "param_count": count,
        "variables": variables if isinstance(variables, list) else None,
        "header_format": header_format, "header_text": (header or {}).get("text"), "footer": footer,
        "buttons": [{"type": b.get("type"), "text": b.get("text"), "url": b.get("url"),
                     "phone_number": b.get("phone_number")} for b in buttons],
        "rejected_reason": item.get("rejectedReason"), "quality": None, "otp": bool(item.get("otp")),
    }


async def list_templates(creds: dict, client: Optional[httpx.AsyncClient] = None, *,
                         approved_only: bool = False) -> list[dict]:
    """The device's approved templates (the API lists approved ones only)."""
    data = await _call(creds, "GET", "templates", client, params={"deviceId": creds["device_id"]})
    return [_template_row(t) for t in data.get("templates") or []]


async def template_status(creds: dict, name: str, language: Optional[str] = None,
                          client: Optional[httpx.AsyncClient] = None) -> dict:
    params = {"deviceId": creds["device_id"]}
    if language:
        params["language"] = language
    data = await _call(creds, "GET", f"templates/{name}/status", client, params=params)
    item = data.get("template") or data
    return {"name": item.get("name") or name, "language": item.get("language") or language,
            "status": item.get("status"), "rejected_reason": item.get("rejectedReason"),
            "approved_at": item.get("approvedAt"), "created_at": item.get("createdAt")}


async def create_template(creds: dict, payload: dict, client: Optional[httpx.AsyncClient] = None) -> dict:
    """`payload` has name, language, category and either Meta-format components or an `otp` object."""
    body = {"deviceId": creds["device_id"], **payload}
    data = await _call(creds, "POST", "templates", client, json=body)
    item = data.get("template") or {}
    return {"id": item.get("templateId"), "name": item.get("name") or payload.get("name"),
            "status": item.get("status") or "PENDING", "category": item.get("category") or payload.get("category")}


# --- campaigns and contact books ------------------------------------------------------------------

async def list_campaigns(creds: dict, *, limit: int = 50, skip: int = 0,
                         client: Optional[httpx.AsyncClient] = None) -> dict:
    data = await _call(creds, "GET", "campaigns", client,
                       params={"deviceId": creds["device_id"], "limit": limit, "skip": skip})
    return {"total": data.get("total") or 0, "campaigns": data.get("campaigns") or []}


async def campaign(creds: dict, campaign_id: str, client: Optional[httpx.AsyncClient] = None) -> dict:
    return (await _call(creds, "GET", f"campaigns/{campaign_id}", client)).get("campaign") or {}


async def stop_campaign(creds: dict, campaign_id: str, client: Optional[httpx.AsyncClient] = None) -> dict:
    return await _call(creds, "POST", f"campaigns/{campaign_id}/stop", client)


async def delete_campaign(creds: dict, campaign_id: str, client: Optional[httpx.AsyncClient] = None) -> dict:
    return await _call(creds, "DELETE", f"campaigns/{campaign_id}", client)


async def create_campaign(creds: dict, *, template_name: str, recipients: list[dict], language: Optional[str] = None,
                          name: Optional[str] = None, scheduled_at: Optional[datetime] = None,
                          components: Optional[list] = None, client: Optional[httpx.AsyncClient] = None) -> dict:
    """Start (or schedule, up to 30 days ahead) a provider-side bulk send of up to 10,000 recipients.

    `recipients`: [{"to", "variables", "name"}]; duplicates are sent once by the provider."""
    body: dict[str, Any] = {"deviceId": creds["device_id"], "templateName": template_name,
                            "language": language or creds.get("default_language") or "tr",
                            "recipients": recipients[:10_000]}
    if name:
        body["name"] = name[:120]
    if scheduled_at:
        body["scheduledAt"] = scheduled_at.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    if components:
        body["components"] = components
    return await _call(creds, "POST", "campaigns", client, json=body)


def header_components(header: Optional[dict]) -> Optional[list]:
    """A template header file ({type, link, filename}) in Meta's component format."""
    if not header or header.get("type") not in ("image", "video", "document") or not header.get("link"):
        return None
    obj = {"link": header["link"]}
    if header["type"] == "document" and header.get("filename"):
        obj["filename"] = header["filename"]
    return [{"type": "header", "parameters": [{"type": header["type"], header["type"]: obj}]}]


async def list_contact_books(creds: dict, client: Optional[httpx.AsyncClient] = None) -> list[dict]:
    data = await _call(creds, "GET", "contact-books", client, params={"deviceId": creds["device_id"]})
    return data.get("contactBooks") or data.get("books") or data.get("data") or []


async def create_contact_book(creds: dict, name: str, contacts: Optional[list[dict]] = None,
                              client: Optional[httpx.AsyncClient] = None) -> dict:
    body: dict[str, Any] = {"deviceId": creds["device_id"], "name": name[:120]}
    if contacts:
        body["contacts"] = contacts[:10_000]
    data = await _call(creds, "POST", "contact-books", client, json=body)
    return data.get("contactBook") or data.get("book") or data


async def add_contacts(creds: dict, book_id: str, contacts: list[dict],
                       client: Optional[httpx.AsyncClient] = None) -> dict:
    """Adds in chunks of 10,000; returns the summed {added, skipped}."""
    added = skipped = 0
    for start in range(0, len(contacts), 10_000):
        data = await _call(creds, "POST", f"contact-books/{book_id}/contacts", client,
                           json={"contacts": contacts[start:start + 10_000]})
        added += int(data.get("added") or 0)
        skipped += int(data.get("skipped") or 0)
    return {"added": added, "skipped": skipped}


async def contact_book(creds: dict, book_id: str, *, search: Optional[str] = None, limit: int = 100,
                       skip: int = 0, client: Optional[httpx.AsyncClient] = None) -> dict:
    params: dict[str, Any] = {"limit": limit, "skip": skip}
    if search:
        params["search"] = search
    data = await _call(creds, "GET", f"contact-books/{book_id}", client, params=params)
    return {"book": data.get("contactBook") or data.get("book") or {}, "contacts": data.get("contacts") or [],
            "total": data.get("total") or 0, "limit": data.get("limit") or limit, "skip": data.get("skip") or skip}


async def delete_contact(creds: dict, book_id: str, phone: str, client: Optional[httpx.AsyncClient] = None) -> dict:
    return await _call(creds, "DELETE", f"contact-books/{book_id}/contacts/{phone}", client)


async def delete_contact_book(creds: dict, book_id: str, client: Optional[httpx.AsyncClient] = None) -> dict:
    return await _call(creds, "DELETE", f"contact-books/{book_id}", client)


# --- webhook -----------------------------------------------------------------------------------

def _ts(value: Any) -> datetime:
    if isinstance(value, (int, float)) or (isinstance(value, str) and value.isdigit()):
        number = float(value)
        return datetime.fromtimestamp(number / 1000 if number > 1e11 else number, tz=timezone.utc)
    if isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    return datetime.now(timezone.utc)


def parse_status(body: dict) -> Optional[dict]:
    """A `status` event → {ref, status, at, error}."""
    data = body.get("data") or {}
    state = data.get("status")
    if body.get("event") != "status" or not data.get("id") or state not in ("sent", "delivered", "read", "failed"):
        return None
    error = data.get("error")
    if isinstance(error, dict):
        error = error.get("title") or error.get("message") or (f"Meta hata kodu {error.get('code')}" if error.get("code") else None)
    return {"ref": str(data["id"]), "status": state, "at": _ts(data.get("timestamp")),
            "error": str(error)[:500] if error else None}


def parse_incoming(body: dict) -> Optional[dict]:
    """A `message` event → {ref, phone, name, at, kind, body, media, reply_to}."""
    data = body.get("data") or {}
    if body.get("event") != "message" or not data.get("id") or not data.get("from"):
        return None
    kind = data.get("type") or "text"
    media = None
    if kind in MEDIA_KINDS and data.get("mediaUrl"):
        media = {"link": data["mediaUrl"]}
        if data.get("filename"):
            media["filename"] = data["filename"]
    elif kind not in ("text",) + MEDIA_KINDS:
        kind = "unsupported"
    return {"ref": str(data["id"]), "phone": str(data["from"]), "name": data.get("name"),
            "at": _ts(data.get("timestamp")), "kind": kind,
            "body": data.get("text") or ("(desteklenmeyen mesaj türü)" if kind == "unsupported" else None),
            "media": media, "interactive": None, "reply_to": data.get("replyTo")}


async def download(creds: dict, url: str, client: Optional[httpx.AsyncClient] = None) -> tuple[bytes, str]:
    """An incoming file; the key is sent only to the provider's own host."""
    host = (urlparse(url).hostname or "").lower()
    headers = {"Authorization": f"Bearer {creds['api_key']}"} if host.endswith("mesajhizmeti.com.tr") else {}
    own = client is None
    client = client or httpx.AsyncClient(timeout=60.0, follow_redirects=True)
    try:
        res = await client.get(url, headers=headers)
        if not res.is_success:
            raise MHError(f"Dosya indirilemedi (HTTP {res.status_code})", status=res.status_code)
        return res.content, res.headers.get("content-type") or "application/octet-stream"
    except httpx.HTTPError as exc:
        raise MHError(f"Dosya indirilemedi: {exc}") from exc
    finally:
        if own:
            await client.aclose()
