"""Reyloo (reyloo.com) as an optional store for donation videos.

Videos go up as *private files* (not Reyloo "videos", which are always public or unlisted and can be
watched by anyone who learns the id). Private files open only through signed, expiring links, and
Reyloo makes a 720p MP4 preview of every video file, which is what donors watch. Our own watch page
stays in front, so view tracking and the kurban card keep working.

Every API call is signed (docs: "İmzalı istekler"):
    string_to_sign = METHOD \\n PATH \\n QUERY \\n UNIX_SECONDS \\n SHA256(body) | UNSIGNED-PAYLOAD
    X-Reyloo-Signature = hex(HMAC-SHA256(secret_access_key, string_to_sign))
"""
from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import random
import time
from pathlib import Path
from typing import Optional

import httpx

API_BASE = "https://api.reyloo.com"
UNSIGNED = "UNSIGNED-PAYLOAD"
TIMEOUT = httpx.Timeout(60.0, connect=10.0)
RETRYABLE_CODES = {"rate_limited", "server_busy", "internal", "body_error"}
LINK_SECONDS = 6 * 3600

ERRORS = {
    "invalid_signature": "Reyloo anahtarı reddetti: Access Key ID ve Secret Access Key'i kontrol edin "
                         "(sunucu saati de 5 dakikadan fazla kaymış olabilir).",
    "account_not_active": "Reyloo hesabı aktif değil.",
    "no_package": "Reyloo hesabında tanımlı paket yok.",
    "quota_storage": "Reyloo depolama kotası doldu.",
    "quota_monthly": "Reyloo aylık yükleme kotası doldu.",
    "file_too_large": "Video, Reyloo paketinin izin verdiği dosya boyutundan büyük.",
    "not_found": "Dosya Reyloo'da bulunamadı.",
    "rate_limited": "Reyloo istek sınırı aşıldı; biraz sonra yeniden denenecek.",
    "server_busy": "Reyloo şu an yoğun; biraz sonra yeniden denenecek.",
}


class ReylooError(Exception):
    def __init__(self, code: str, message: str = "", status: int = 0):
        self.code, self.status = code, status
        super().__init__(ERRORS.get(code) or message or code)

    @property
    def retryable(self) -> bool:
        return self.code in RETRYABLE_CODES or self.status >= 500 or self.status == 0


def configured(creds: Optional[dict]) -> bool:
    return bool(creds and creds.get("access_key_id") and creds.get("secret_access_key"))


def sign(secret: str, method: str, path: str, query: str, date: str, body_hash: str) -> str:
    message = "\n".join([method.upper(), path, query, date, body_hash])
    return hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()


def signed_headers(creds: dict, method: str, path: str, query: str = "", body: Optional[bytes] = None,
                   now: Optional[int] = None) -> dict:
    date = str(int(now if now is not None else time.time()))
    body_hash = hashlib.sha256(body).hexdigest() if body is not None else UNSIGNED
    return {"X-Reyloo-Key": creds["access_key_id"], "X-Reyloo-Date": date, "X-Reyloo-Content-Sha256": body_hash,
            "X-Reyloo-Signature": sign(creds["secret_access_key"], method, path, query, date, body_hash)}


async def _call(creds: dict, method: str, path: str, *, json_body: Optional[dict] = None, body: Optional[bytes] = None,
                content_type: Optional[str] = None, client: Optional[httpx.AsyncClient] = None, attempts: int = 4):
    """One signed request; retries rate limits and server errors with backoff (Reyloo sends no Retry-After)."""
    if json_body is not None:
        body, content_type = json.dumps(json_body, separators=(",", ":")).encode(), "application/json"
    own = client is None
    client = client or httpx.AsyncClient(timeout=TIMEOUT)
    try:
        for attempt in range(1, attempts + 1):
            headers = signed_headers(creds, method, path, "", body)  # re-signed each try: the date must be fresh
            if content_type:
                headers["Content-Type"] = content_type
            try:
                res = await client.request(method, API_BASE + path, content=body, headers=headers)
            except httpx.HTTPError as exc:
                error = ReylooError("network", f"Reyloo'ya ulaşılamadı: {exc.__class__.__name__}")
            else:
                if res.status_code < 400:
                    return res.json() if res.content else None
                try:
                    detail = res.json()["error"]
                    error = ReylooError(detail.get("code") or f"http_{res.status_code}", detail.get("message") or "",
                                        res.status_code)
                except (ValueError, KeyError, TypeError):
                    error = ReylooError(f"http_{res.status_code}", (res.text or "")[:200], res.status_code)
            if not error.retryable or attempt == attempts:
                raise error
            await asyncio.sleep(min(30.0, 2 ** (attempt - 1)) + random.random() / 2)
    finally:
        if own:
            await client.aclose()


async def account(creds: dict, client=None) -> dict:
    """GET /v1/account: used by "Bağlantıyı test et"."""
    data = await _call(creds, "GET", "/v1/account", client=client) or {}
    acc = data.get("account") or data
    return {"handle": acc.get("handle"), "name": acc.get("name"), "status": acc.get("status"),
            "usage": acc.get("usage"), "package": acc.get("package") or acc.get("package_id")}


def remote_path(organization_id, video_id, ext: str) -> str:
    return f"e-infak/{organization_id}/{video_id}{ext}"


async def upload_file(creds: dict, source: Path, path: str, content_type: str, client=None) -> dict:
    """Chunked private upload (POST /v1/uploads → PUT chunks → complete); returns the file object."""
    size = source.stat().st_size
    own = client is None
    client = client or httpx.AsyncClient(timeout=TIMEOUT)
    try:
        opened = await _call(creds, "POST", "/v1/uploads", json_body={
            "path": path, "size": size, "content_type": content_type, "private": True, "overwrite": True,
        }, client=client) or {}
        upload = opened.get("upload") or opened
        upload_id, chunk = upload["upload_id"], int(upload.get("chunk_size") or 16 * 1024 * 1024)
        done = set(upload.get("received") or [])
        try:
            with open(source, "rb") as fh:
                index = 0
                while True:
                    data = fh.read(chunk)
                    if not data:
                        break
                    if index not in done:
                        await _call(creds, "PUT", f"/v1/uploads/{upload_id}/chunks/{index}", body=data,
                                    content_type="application/octet-stream", client=client)
                    index += 1
            result = await _call(creds, "POST", f"/v1/uploads/{upload_id}/complete", client=client) or {}
        except Exception:
            try:
                await _call(creds, "DELETE", f"/v1/uploads/{upload_id}", client=client, attempts=1)
            except ReylooError:
                pass
            raise
        return result.get("file") or result
    finally:
        if own:
            await client.aclose()


async def get_file(creds: dict, file_id: str, client=None) -> dict:
    data = await _call(creds, "GET", f"/v1/files/{file_id}", client=client) or {}
    return data.get("file") or data


async def sign_file(creds: dict, file_id: str, expires_in: int = LINK_SECONDS, client=None) -> dict:
    """{url, preview_url, poster_url, expires_at}: temporary links to a private file."""
    return await _call(creds, "POST", f"/v1/files/{file_id}/sign", json_body={"expires_in": expires_in},
                       client=client) or {}


async def delete_file(creds: dict, file_id: str, client=None) -> None:
    try:
        await _call(creds, "DELETE", f"/v1/files/{file_id}", client=client)
    except ReylooError as exc:
        if exc.code != "not_found" and exc.status != 404:
            raise


# Signed links last six hours; one request per video per hour is plenty (a <video> element makes many
# range requests, each of which comes through our redirect).
_links: dict[str, tuple[float, dict]] = {}


async def playback_links(creds: dict, file_id: str) -> dict:
    cached = _links.get(file_id)
    if cached and cached[0] > time.time():
        return cached[1]
    links = await sign_file(creds, file_id)
    _links[file_id] = (time.time() + 3600, links)
    return links


def forget_links(file_id: Optional[str]) -> None:
    _links.pop(file_id or "", None)
