"""Video shrinking to 720p and the per-organisation retention period."""
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.config import settings
from app.models.channels import DonationVideo
from app.models.kurban import KurbanAnimal, KurbanCampaign
from app.models.organization import Organization
from app.services import videos as vs


async def _org(db, **settings_):
    slug = f"v-{uuid.uuid4().hex[:8]}"
    org = Organization(slug=slug, name="Hayır Derneği", legal_name="Hayır Derneği", email=f"{slug}@example.com",
                       primary_domain=f"{slug}.example.com", settings=settings_ or {})
    db.add(org)
    await db.flush()
    return org


async def _video(db, org, data: bytes, name: str = "a.mov", created_at=None, **kw):
    video = DonationVideo(organization_id=org.id, original_name=name, file_name="pending", content_type="video/quicktime",
                          size_bytes=len(data), received_bytes=len(data), status="ready", **kw)
    if created_at:
        video.created_at = created_at
    db.add(video)
    await db.flush()
    video.file_name = f"{video.id}.mov"
    path = vs.video_path(video)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    await db.commit()
    return video


def test_ffmpeg_command_fits_short_side_without_upscaling():
    args = vs.ffmpeg_args(Path("in.mov"), Path("out.mp4"))
    vf = args[args.index("-vf") + 1]
    assert "min(iw,720)" in vf and "min(ih,720)" in vf and "-2" in vf
    assert args[-1] == "out.mp4" and "+faststart" in args and "libx264" in args


async def test_shrink_replaces_file_or_marks_it_kept(db_session, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "MEDIA_ROOT", str(tmp_path))
    monkeypatch.setattr(vs, "ffmpeg_available", lambda: True)
    org = await _org(db_session)
    big = await _video(db_session, org, b"x" * 1000)
    calls = []

    def fake_ffmpeg(source, target):
        calls.append(source)
        target.write_bytes(b"y" * 100)
        return True

    monkeypatch.setattr(vs, "_run_ffmpeg", fake_ffmpeg)
    old_path = vs.video_path(big)
    assert await vs.shrink(db_session, big.id) == "small"
    await db_session.refresh(big)
    assert big.file_name == f"{big.id}.small.mp4" and big.content_type == "video/mp4" and big.size_bytes == 100
    assert vs.video_path(big).read_bytes() == b"y" * 100 and not old_path.exists()
    # settled videos are left alone
    assert await vs.shrink(db_session, big.id) is None and len(calls) == 1

    # a result that saves nothing keeps the original and is never tried again
    small = await _video(db_session, org, b"x" * 50)
    assert await vs.shrink(db_session, small.id) == "keep"
    await db_session.refresh(small)
    assert small.file_name == f"{small.id}.keep.mov" and vs.video_path(small).read_bytes() == b"x" * 50
    assert vs.is_settled(small)

    # failures keep the file too
    monkeypatch.setattr(vs, "_run_ffmpeg", lambda s, t: False)
    broken = await _video(db_session, org, b"x" * 500)
    assert await vs.shrink(db_session, broken.id) == "keep"

    # without ffmpeg nothing happens
    monkeypatch.setattr(vs, "ffmpeg_available", lambda: False)
    other = await _video(db_session, org, b"x" * 500)
    assert await vs.shrink(db_session, other.id) is None


async def test_sweep_shrinks_only_older_unsettled_videos(db_session, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "MEDIA_ROOT", str(tmp_path))
    monkeypatch.setattr(vs, "ffmpeg_available", lambda: True)
    monkeypatch.setattr(vs, "_run_ffmpeg", lambda s, t: t.write_bytes(b"s") or True)
    org = await _org(db_session)
    old = await _video(db_session, org, b"x" * 100, created_at=datetime.now(timezone.utc) - timedelta(hours=2))
    fresh = await _video(db_session, org, b"x" * 100)
    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)
    assert await vs.shrink_pending(factory, limit=50) >= 1
    await db_session.refresh(old)
    await db_session.refresh(fresh)
    assert old.file_name.endswith(".small.mp4") and fresh.file_name.endswith(".mov")


async def test_retention_warns_a_week_ahead_then_deletes(db_session, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "MEDIA_ROOT", str(tmp_path))
    alerts = []

    async def fake_alert(db, org_id, title, body, data=None, push_body=None):
        alerts.append((org_id, title, body))
        return 1

    import app.services.staff_notify as staff_notify
    monkeypatch.setattr(staff_notify, "notify_system_alert", fake_alert)
    now = datetime.now(timezone.utc)
    org = await _org(db_session, videos={"retention_months": 3})
    keep_forever = await _org(db_session)
    campaign = KurbanCampaign(organization_id=org.id, title="Kurban 2026", price_per_share_cents=100_000)
    db_session.add(campaign)
    await db_session.flush()
    animal = KurbanAnimal(organization_id=org.id, campaign_id=campaign.id, animal_number="12", video_status="recorded")
    db_session.add(animal)
    await db_session.flush()
    expired = await _video(db_session, org, b"x", created_at=now - timedelta(days=120), kurban_animal_id=animal.id)
    animal.video_url = vs.watch_path(expired.id)
    soon = await _video(db_session, org, b"x" * 2048, created_at=now - timedelta(days=88))
    recent = await _video(db_session, org, b"x", created_at=now - timedelta(days=10))
    untouched = await _video(db_session, keep_forever, b"x", created_at=now - timedelta(days=900))
    await db_session.commit()
    expired_path = vs.video_path(expired)

    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)
    assert await vs.apply_retention(factory) >= 1
    left = set((await db_session.execute(select(DonationVideo.id).where(
        DonationVideo.id.in_([expired.id, soon.id, recent.id, untouched.id])))).scalars().all())
    assert left == {soon.id, recent.id, untouched.id} and not expired_path.exists()
    await db_session.refresh(animal)
    assert animal.video_url is None and animal.video_status == "none"
    mine = [a for a in alerts if a[0] == org.id]
    assert len(mine) == 1 and "1 video" in mine[0][2] and "3 aylık" in mine[0][2]
    assert not [a for a in alerts if a[0] == keep_forever.id]
    # the warning is not repeated the next day
    await vs.apply_retention(factory)
    assert len([a for a in alerts if a[0] == org.id]) == 1


def test_retention_months_reads_only_known_choices():
    from types import SimpleNamespace

    assert vs.retention_months(SimpleNamespace(settings={"videos": {"retention_months": 6}})) == 6
    assert vs.retention_months(SimpleNamespace(settings={"videos": {"retention_months": 5}})) == 0
    assert vs.retention_months(SimpleNamespace(settings=None)) == 0
