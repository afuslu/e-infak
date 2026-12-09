"""Donation videos: chunked upload, per-donor watch links, view tracking and range streaming.

Uploads come in 5 MB chunks because the reverse proxy caps request bodies at 8 MB; the browser
sends the chunks in order and the last one marks the video ready. Files live under
MEDIA_ROOT/videos/<org>/<video id>.<ext>.

Watch links are signed: /api/v1/media/video/<token> where the token carries the video id and,
for links sent to a donor, the donor id. Opening the page records a view for that donor, so
staff can see who watched their slaughter video (STK PRO's "izlenme durumu").
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import html
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings

CHUNK_BYTES = 5 * 1024 * 1024
MAX_VIDEO_BYTES = 1024 * 1024 * 1024  # 1 GB
STREAM_BLOCK = 512 * 1024
CONTENT_TYPES = {".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm"}


class VideoError(ValueError):
    pass


def video_dir(organization_id) -> Path:
    return Path(settings.MEDIA_ROOT) / "videos" / str(organization_id)


def video_path(video) -> Path:
    return video_dir(video.organization_id) / video.file_name


def extension_for(filename: str, content_type: Optional[str]) -> str:
    ext = os.path.splitext(filename or "")[1].lower()
    if ext in CONTENT_TYPES:
        return ext
    for known, ctype in CONTENT_TYPES.items():
        if ctype == (content_type or "").lower():
            return known
    raise VideoError("Yalnız MP4, MOV veya WEBM video yüklenebilir")


def write_chunk(video, index: int, data: bytes) -> int:
    """Write chunk `index` at its offset; returns the bytes received so far."""
    expected_index = video.received_bytes // CHUNK_BYTES
    if index != expected_index:
        raise VideoError(f"Beklenen parça {expected_index}, gelen {index}")
    offset = index * CHUNK_BYTES
    last = offset + len(data) >= video.size_bytes
    if not data or (len(data) != CHUNK_BYTES and not last) or offset + len(data) > video.size_bytes:
        raise VideoError("Parça boyutu hatalı")
    path = video_path(video)
    path.parent.mkdir(parents=True, exist_ok=True)
    mode = "r+b" if path.exists() and offset > 0 else "wb"
    with open(path, mode) as fh:
        fh.seek(offset)
        fh.write(data)
    return offset + len(data)


def remove_file(video) -> None:
    try:
        video_path(video).unlink()
    except FileNotFoundError:
        pass


# --- signed links ------------------------------------------------------------------------------

def _sig(payload: str) -> str:
    digest = hmac.new(settings.SECRET_KEY.encode(), f"video:{payload}".encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest[:12]).decode().rstrip("=")


def _b64(value: UUID) -> str:
    return base64.urlsafe_b64encode(value.bytes).decode().rstrip("=")


def _unb64(value: str) -> UUID:
    return UUID(bytes=base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)))


def token_for(video_id: UUID, donor_id: Optional[UUID] = None) -> str:
    payload = _b64(video_id) + ("." + _b64(donor_id) if donor_id else "")
    return f"{payload}.{_sig(payload)}"


def parse_token(token: str) -> Optional[tuple[UUID, Optional[UUID]]]:
    parts = (token or "").split(".")
    if len(parts) not in (2, 3):
        return None
    payload, sig = ".".join(parts[:-1]), parts[-1]
    if not hmac.compare_digest(_sig(payload), sig):
        return None
    try:
        video_id = _unb64(parts[0])
        donor_id = _unb64(parts[1]) if len(parts) == 3 else None
    except (ValueError, TypeError):
        return None
    return video_id, donor_id


def watch_path(video_id: UUID, donor_id: Optional[UUID] = None) -> str:
    return f"/api/v1/media/video/{token_for(video_id, donor_id)}"


async def watch_url(db: AsyncSession, organization_id: UUID, video_id: UUID, donor_id: Optional[UUID] = None) -> str:
    from app.models.organization import Organization
    from app.services.sms_service import site_url

    org = await db.get(Organization, organization_id)
    return f"{site_url(org).rstrip('/')}{watch_path(video_id, donor_id)}" if org else watch_path(video_id, donor_id)


async def video_for_animal(db: AsyncSession, animal_id: Optional[UUID]):
    from app.models.channels import DonationVideo

    if not animal_id:
        return None
    return (await db.execute(select(DonationVideo).where(
        DonationVideo.kurban_animal_id == animal_id, DonationVideo.status == "ready",
    ).order_by(DonationVideo.created_at.desc()).limit(1))).scalars().first()


async def record_view(db: AsyncSession, video, donor_id: Optional[UUID]) -> None:
    from app.models.channels import VideoView

    now = datetime.now(timezone.utc)
    query = select(VideoView).where(VideoView.video_id == video.id)
    query = query.where(VideoView.donor_id == donor_id) if donor_id else query.where(VideoView.donor_id.is_(None))
    view = (await db.execute(query.with_for_update())).scalars().first()
    if view:
        view.view_count += 1
        view.last_viewed_at = now
    else:
        db.add(VideoView(organization_id=video.organization_id, video_id=video.id, donor_id=donor_id,
                         first_viewed_at=now, last_viewed_at=now))


# --- streaming ---------------------------------------------------------------------------------

def parse_range(header: Optional[str], size: int) -> Optional[tuple[int, int]]:
    """'bytes=START-END' → (start, end) inclusive; None for no or unusable header."""
    if not header or not header.startswith("bytes=") or "," in header:
        return None
    start_s, _, end_s = header[6:].partition("-")
    try:
        if start_s == "":
            length = int(end_s)
            start, end = max(size - length, 0), size - 1
        else:
            start = int(start_s)
            end = int(end_s) if end_s else size - 1
    except ValueError:
        return None
    if start >= size or start > end:
        return None
    return start, min(end, size - 1)


def iter_file(path: Path, start: int, end: int):
    with open(path, "rb") as fh:
        fh.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            block = fh.read(min(STREAM_BLOCK, remaining))
            if not block:
                break
            remaining -= len(block)
            yield block


def watch_page(org_name: str, title: str, src: str, primary: str = "#065f46", card: Optional[str] = None) -> str:
    esc = html.escape
    card_html = (f'<img class="c" src="{esc(card)}" alt="Kurban isim kartı">' if card else "")
    return f"""<!doctype html><html lang="tr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>{esc(title)} · {esc(org_name)}</title>
<style>body{{margin:0;background:#0b1220;color:#e5e7eb;font-family:system-ui,-apple-system,Segoe UI,sans-serif;
min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;box-sizing:border-box}}
h1{{font-size:18px;margin:0 0 4px}}p{{margin:0 0 16px;color:#9ca3af;font-size:14px}}
video{{width:100%;max-width:960px;border-radius:14px;background:#000;box-shadow:0 10px 40px rgba(0,0,0,.5)}}
.b{{display:inline-block;margin-top:16px;color:#fff;background:{esc(primary)};padding:10px 18px;border-radius:999px;
text-decoration:none;font-weight:600;font-size:14px}}
.c{{width:100%;max-width:960px;border-radius:14px;margin-bottom:16px;background:#fff}}</style></head>
<body><h1>{esc(title)}</h1><p>{esc(org_name)}</p>{card_html}
<video src="{esc(src)}" controls playsinline preload="metadata"></video>
<a class="b" href="{esc(src)}?indir=1" download>Videoyu indir</a></body></html>"""


# --- shrinking -----------------------------------------------------------------------------------
# Phone videos are 50–150 MB a minute. After upload a worker re-encodes them to at most 720p
# H.264 (about 10–15 MB a minute) so a kurban season fits on the server. The file name records
# the outcome so nothing is tried twice: <id>.small.mp4 (shrunk) or <id>.keep.<ext> (kept as is,
# because shrinking failed or did not save space).

SMALL_SUFFIX = ".small.mp4"
KEEP_MARK = ".keep"
SHORT_SIDE = 720
SHRINK_TIMEOUT = 30 * 60


def is_settled(video) -> bool:
    name = video.file_name or ""
    return name.endswith(SMALL_SUFFIX) or KEEP_MARK in name


def ffmpeg_args(source: Path, target: Path) -> list[str]:
    # Fit the short side into 720 px without upscaling, for landscape and portrait alike.
    scale = (f"scale='if(gt(iw,ih),-2,min(iw,{SHORT_SIDE}))':'if(gt(iw,ih),min(ih,{SHORT_SIDE}),-2)'")
    return ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i", str(source),
            "-vf", scale, "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-pix_fmt", "yuv420p",
            "-threads", "2", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", str(target)]


def _run_ffmpeg(source: Path, target: Path) -> bool:
    import subprocess

    try:
        done = subprocess.run(ffmpeg_args(source, target), capture_output=True, timeout=SHRINK_TIMEOUT)
    except (OSError, subprocess.TimeoutExpired):
        return False
    return done.returncode == 0 and target.exists() and target.stat().st_size > 0


def ffmpeg_available() -> bool:
    import shutil

    return shutil.which("ffmpeg") is not None


async def shrink(db: AsyncSession, video_id: UUID) -> Optional[str]:
    """Re-encode one ready video; returns 'small', 'keep' or None (nothing to do / not possible)."""
    import asyncio

    from app.models.channels import DonationVideo

    video = await db.get(DonationVideo, video_id)
    if not video or video.status != "ready" or is_settled(video) or not ffmpeg_available():
        return None
    source = video_path(video)
    if not source.exists():
        return None
    original_name = video.file_name
    target = source.with_name(f"{video.id}{SMALL_SUFFIX}")
    temp = source.with_name(f"{video.id}.part.mp4")
    ok = await asyncio.to_thread(_run_ffmpeg, source, temp)
    await db.refresh(video)
    if video.file_name != original_name:  # deleted or handled meanwhile
        temp.unlink(missing_ok=True)
        return None
    if ok and temp.stat().st_size < source.stat().st_size * 0.9:
        os.replace(temp, target)
        size = target.stat().st_size
        video.file_name, video.content_type = target.name, "video/mp4"
        video.size_bytes = video.received_bytes = size
        outcome = "small"
    else:
        temp.unlink(missing_ok=True)
        base, ext = os.path.splitext(original_name)
        kept = source.with_name(f"{base}{KEEP_MARK}{ext}")
        os.replace(source, kept)
        video.file_name = kept.name
        outcome = "keep"
    await db.commit()
    if outcome == "small":
        source.unlink(missing_ok=True)
    return outcome


async def shrink_pending(session_factory, limit: int = 3) -> int:
    """Hourly sweep: older uploads (and ones whose job was lost) get shrunk a few at a time."""
    from datetime import timedelta

    from app.models.channels import DonationVideo

    if not ffmpeg_available():
        return 0
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=30)
    async with session_factory() as db:
        ids = (await db.execute(select(DonationVideo.id).where(
            DonationVideo.status == "ready", DonationVideo.created_at < cutoff, DonationVideo.storage == "local",
            ~DonationVideo.file_name.like(f"%{SMALL_SUFFIX}"), ~DonationVideo.file_name.like(f"%{KEEP_MARK}%"),
        ).order_by(DonationVideo.created_at.desc()).limit(limit))).scalars().all()
    done = 0
    for video_id in ids:
        async with session_factory() as db:
            if await shrink(db, video_id):
                done += 1
    return done


# --- removal and retention -----------------------------------------------------------------------

RETENTION_CHOICES = (0, 3, 6, 12, 24)  # months; 0 = keep forever
WARN_DAYS = 7


async def delete_video(db: AsyncSession, video) -> None:
    """Remove the file and the row, and unlink it from its kurban animal (caller commits)."""
    from app.models.kurban import KurbanAnimal

    if video.kurban_animal_id:
        animal = await db.get(KurbanAnimal, video.kurban_animal_id)
        if animal and animal.video_url == watch_path(video.id):
            animal.video_url = None
            if animal.video_status == "recorded":
                animal.video_status = "none"
    remove_file(video)
    if video.remote_id:
        await _delete_remote(db, video)
    await db.delete(video)


def retention_months(org) -> int:
    try:
        months = int(((org.settings or {}).get("videos") or {}).get("retention_months") or 0)
    except (TypeError, ValueError):
        return 0
    return months if months in RETENTION_CHOICES else 0


def _months_ago(now: datetime, months: int) -> datetime:
    from datetime import timedelta

    return now - timedelta(days=round(months * 30.44))


async def apply_retention(session_factory) -> int:
    """Daily: delete videos older than each organisation's chosen period; warn staff a week ahead."""
    from datetime import timedelta

    from sqlalchemy import func as sa_func
    from sqlalchemy.orm.attributes import flag_modified

    from app.models.audit_log import AuditLog
    from app.models.channels import DonationVideo
    from app.models.organization import Organization
    from app.services.staff_notify import notify_system_alert

    now = datetime.now(timezone.utc)
    deleted = 0
    async with session_factory() as db:
        orgs = (await db.execute(select(Organization))).scalars().all()
        for org in orgs:
            months = retention_months(org)
            if not months:
                continue
            cutoff = _months_ago(now, months)
            old = (await db.execute(select(DonationVideo).where(
                DonationVideo.organization_id == org.id, DonationVideo.created_at < cutoff))).scalars().all()
            for video in old:
                await delete_video(db, video)
                deleted += 1
            if old:
                db.add(AuditLog(organization_id=org.id, action="video_otomatik_sil",
                                details={"count": len(old), "months": months}))
            soon_cutoff = cutoff + timedelta(days=WARN_DAYS)
            conf = dict((org.settings or {}).get("videos") or {})
            soon = (await db.execute(select(sa_func.count(), sa_func.coalesce(sa_func.sum(DonationVideo.size_bytes), 0))
                                     .where(DonationVideo.organization_id == org.id,
                                            DonationVideo.created_at >= cutoff,
                                            DonationVideo.created_at < soon_cutoff))).one()
            week_ago = (now - timedelta(days=WARN_DAYS)).date().isoformat()
            if soon[0] and (not conf.get("warned_on") or conf["warned_on"] <= week_ago):
                mb = int(soon[1] or 0) // (1024 * 1024)
                await notify_system_alert(
                    db, org.id, "Eski videolar bir hafta içinde silinecek",
                    f"{soon[0]} video ({mb} MB), {months} aylık saklama süresi dolduğu için {WARN_DAYS} gün içinde "
                    "otomatik silinecek. Saklamak istediklerinizi şimdi indirin ya da Videolar sayfasından "
                    "saklama süresini değiştirin.", data={"url": "/admin/videolar"})
                conf["warned_on"] = now.date().isoformat()
                org.settings = {**(org.settings or {}), "videos": conf}
                flag_modified(org, "settings")
            await db.commit()
    return deleted


# --- Reyloo storage ------------------------------------------------------------------------------
# An organisation can keep its videos on Reyloo (free video/file hosting) instead of this server.
# Flow: upload finishes here → worker copies the file to Reyloo as a *private* file (storage
# "uploaded", still served from disk) → once Reyloo's 720p preview is ready the local file is removed
# and the watch page redirects to a signed, expiring Reyloo link (storage "reyloo").

STORAGE_CHOICES = ("local", "reyloo")


PLATFORM_PREFIX = "p:"  # remote_id of a file in e-infak's own Reyloo account


def platform_creds() -> Optional[dict]:
    """e-infak's shared Reyloo account (server settings), used by organisations without their own."""
    if settings.REYLOO_ACCESS_KEY_ID and settings.REYLOO_SECRET_ACCESS_KEY:
        return {"access_key_id": settings.REYLOO_ACCESS_KEY_ID, "secret_access_key": settings.REYLOO_SECRET_ACCESS_KEY}
    return None


def storage_of(org) -> str:
    """The organisation's choice; without one, Reyloo when e-infak's account is set up."""
    value = ((org.settings or {}).get("videos") or {}).get("storage") if org else None
    if value in STORAGE_CHOICES:
        return value
    return "reyloo" if platform_creds() else "local"


def _reyloo_orgs_query():
    from sqlalchemy import or_

    from app.models.organization import Organization

    choice = Organization.settings["videos"]["storage"].astext
    if platform_creds():
        return select(Organization.id).where(or_(choice == "reyloo", choice.is_(None)))
    return select(Organization.id).where(choice == "reyloo")


async def own_reyloo_creds(db: AsyncSession, organization_id) -> Optional[dict]:
    from app.services import reyloo
    from app.services.tenant_credentials import get_credentials

    creds = await get_credentials(db, organization_id, "reyloo")
    return creds if reyloo.configured(creds) else None


async def reyloo_creds(db: AsyncSession, organization_id) -> Optional[dict]:
    """Keys for new uploads: the organisation's own account, else e-infak's."""
    return await own_reyloo_creds(db, organization_id) or platform_creds()


async def _video_creds(db: AsyncSession, video) -> tuple[Optional[dict], str]:
    """Keys of the account that holds this video, and its Reyloo file id."""
    remote = video.remote_id or ""
    if remote.startswith(PLATFORM_PREFIX):
        return platform_creds(), remote[len(PLATFORM_PREFIX):]
    return await own_reyloo_creds(db, video.organization_id), remote


async def _delete_remote(db: AsyncSession, video) -> None:
    from app.services import reyloo

    creds, file_id = await _video_creds(db, video)
    if not creds:
        return
    try:
        await reyloo.delete_file(creds, file_id)
    except reyloo.ReylooError:
        pass  # the row goes anyway; a stray remote file is harmless
    reyloo.forget_links(file_id)


async def push_to_reyloo(db: AsyncSession, video_id: UUID) -> Optional[str]:
    """Copy one ready local video to Reyloo; returns 'uploaded' or None."""
    from app.models.channels import DonationVideo
    from app.models.organization import Organization
    from app.services import reyloo

    video = await db.get(DonationVideo, video_id)
    if not video or video.status != "ready" or video.storage != "local" or video.remote_id:
        return None
    if ffmpeg_available() and not is_settled(video):
        return None  # shrink first: Reyloo's free plan has 5 GB, a phone video is ~100 MB, 720p ~12 MB
    org = await db.get(Organization, video.organization_id)
    own = await own_reyloo_creds(db, video.organization_id) if storage_of(org) == "reyloo" else None
    creds = own or (platform_creds() if storage_of(org) == "reyloo" else None)
    source = video_path(video)
    if not creds or not source.exists():
        return None
    ext = os.path.splitext(video.file_name)[1] or ".mp4"
    remote = await reyloo.upload_file(creds, source, reyloo.remote_path(video.organization_id, video.id, ext),
                                      video.content_type)
    await db.refresh(video)
    if video.status != "ready":
        return None
    video.remote_id = ("" if own else PLATFORM_PREFIX) + remote["file_id"]
    video.storage = "uploaded"
    await db.commit()
    return "uploaded"


async def settle_on_reyloo(db: AsyncSession, video_id: UUID) -> Optional[str]:
    """After the copy: switch to Reyloo once its preview is ready ('reyloo'), or keep serving the local
    file if the preview failed ('kept')."""
    from app.models.channels import DonationVideo
    from app.services import reyloo

    video = await db.get(DonationVideo, video_id)
    if not video or video.storage != "uploaded" or not video.remote_id:
        return None
    creds, file_id = await _video_creds(db, video)
    if not creds:
        return None
    remote = await reyloo.get_file(creds, file_id)
    state = remote.get("preview_status")
    if state == "ready" and remote.get("preview_url") or (state is None and video.content_type == "video/mp4"):
        video.storage = "reyloo"
        await db.commit()
        remove_file(video)
        return "reyloo"
    if state == "failed":
        video.storage = "kept"
        await db.commit()
        return "kept"
    return None


async def sync_reyloo(session_factory, limit: int = 5) -> int:
    """Every few minutes: copy waiting videos of Reyloo organisations, then settle copied ones."""
    from datetime import timedelta

    from app.models.channels import DonationVideo
    from app.services import reyloo

    moved = 0
    async with session_factory() as db:
        push_query = select(DonationVideo.id).where(
            DonationVideo.status == "ready", DonationVideo.storage == "local", DonationVideo.remote_id.is_(None),
            DonationVideo.organization_id.in_(_reyloo_orgs_query()))
        if ffmpeg_available():
            push_query = push_query.where(DonationVideo.file_name.like(f"%{SMALL_SUFFIX}")
                                          | DonationVideo.file_name.like(f"%{KEEP_MARK}%"))
        to_push = (await db.execute(push_query.order_by(DonationVideo.created_at.desc()).limit(limit))).scalars().all()
        to_settle = (await db.execute(select(DonationVideo.id).where(
            DonationVideo.storage == "uploaded",
            DonationVideo.created_at > datetime.now(timezone.utc) - timedelta(days=30),
        ).limit(50))).scalars().all()
    for video_id in to_push:
        async with session_factory() as db:
            try:
                if await push_to_reyloo(db, video_id):
                    moved += 1
            except reyloo.ReylooError:
                continue  # tried again on the next run
    for video_id in to_settle:
        async with session_factory() as db:
            try:
                if await settle_on_reyloo(db, video_id):
                    moved += 1
            except reyloo.ReylooError:
                continue
    return moved


async def after_upload(db: AsyncSession, video_id: UUID) -> Optional[str]:
    """Worker job for a finished upload: shrink to 720p, then copy to Reyloo when the organisation uses it."""
    from app.models.channels import DonationVideo
    from app.models.organization import Organization

    video = await db.get(DonationVideo, video_id)
    if not video:
        return None
    shrunk = await shrink(db, video_id)
    if storage_of(await db.get(Organization, video.organization_id)) == "reyloo":
        return await push_to_reyloo(db, video_id) or shrunk
    return shrunk


async def remote_link(db: AsyncSession, video, download: bool = False) -> Optional[str]:
    """Signed Reyloo link for a video served from Reyloo (the preview MP4 to watch, the original to download)."""
    from app.services import reyloo

    if video.storage != "reyloo" or not video.remote_id:
        return None
    creds, file_id = await _video_creds(db, video)
    if not creds:
        return None
    links = await reyloo.playback_links(creds, file_id)
    return (links.get("url") if download else links.get("preview_url")) or links.get("url")
