"""Reyloo as video storage: request signing, chunked private upload, move-over and playback redirect."""
import hashlib
import json
import uuid

import httpx
import pytest
from cryptography.fernet import Fernet
from sqlalchemy import select

from app.core.config import settings
from app.models.channels import DonationVideo
from app.models.organization import Organization
from app.models.user import User, UserRole
from app.services import reyloo
from app.services import videos as vs
from app.services.tenant_credentials import save_credentials

CREDS = {"access_key_id": "RKABCDEFGHIJKLMNOPQR", "secret_access_key": "s" * 43}


@pytest.fixture(autouse=True)
def encryption_key(monkeypatch):
    monkeypatch.setattr(settings, "CREDENTIALS_ENCRYPTION_KEY", Fernet.generate_key().decode())


def test_signature_matches_the_documented_vectors():
    date = "1767225600"
    assert reyloo.sign("ornek-secret", "GET", "/v1/files/f_8Kx2pQ9vLmN3aB7cD4eF", "", date, reyloo.UNSIGNED) == \
        "82d95bfea5245cdd0cb3e0e60c1a977342e37aef3d48a7487a0a06fc16428b2a"
    body_hash = hashlib.sha256(b"merhaba").hexdigest()
    assert reyloo.sign("ornek-secret", "POST", "/v1/files", "path=notlar%2Fmerhaba.txt&private=true", date,
                       body_hash) == "24e2e3492ea361d6484ceaf7735ce2536d2593970eafc0190af1c90c338867ee"
    assert reyloo.sign("ornek-secret", "GET", "/v1/files", "prefix=notlar&limit=2", date, reyloo.UNSIGNED) == \
        "7ff42fd8b4b99aef9f8d5c3fc491255c1c61f55374238e26a3d829076f8f14ff"
    headers = reyloo.signed_headers({"access_key_id": "RKX", "secret_access_key": "ornek-secret"}, "POST", "/v1/files",
                                    "path=notlar%2Fmerhaba.txt&private=true", b"merhaba", now=1767225600)
    assert headers["X-Reyloo-Signature"].startswith("24e2e349") and headers["X-Reyloo-Content-Sha256"] == body_hash


async def test_upload_sends_signed_private_chunks_and_completes(tmp_path):
    source = tmp_path / "v.mov"
    source.write_bytes(b"a" * 10 + b"b" * 10 + b"c" * 5)
    seen = []

    def handler(request: httpx.Request):
        seen.append(request)
        body = request.content
        assert request.headers["X-Reyloo-Key"] == CREDS["access_key_id"]
        body_hash = request.headers["X-Reyloo-Content-Sha256"]
        assert body_hash == (hashlib.sha256(body).hexdigest() if body else reyloo.UNSIGNED)
        expected = reyloo.sign(CREDS["secret_access_key"], request.method, request.url.path, "",
                               request.headers["X-Reyloo-Date"], body_hash)
        assert request.headers["X-Reyloo-Signature"] == expected
        if request.url.path == "/v1/uploads":
            sent = json.loads(body)
            assert sent == {"path": "e-infak/o/v.mov", "size": 25, "content_type": "video/quicktime",
                            "private": True, "overwrite": True}
            return httpx.Response(201, json={"upload": {"upload_id": "u_1", "chunk_size": 10, "total_chunks": 3,
                                                        "received": [1]}})
        if "/chunks/" in request.url.path:
            return httpx.Response(200, json={"received": 1, "total_chunks": 3})
        if request.url.path.endswith("/complete"):
            return httpx.Response(200, json={"file": {"file_id": "f_abc", "preview_status": "pending"}})
        raise AssertionError(request.url)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await reyloo.upload_file(CREDS, source, "e-infak/o/v.mov", "video/quicktime", client=client)
    assert result["file_id"] == "f_abc"
    chunks = [(r.url.path.rsplit("/", 1)[1], r.content) for r in seen if "/chunks/" in r.url.path]
    assert chunks == [("0", b"a" * 10), ("2", b"c" * 5)]  # chunk 1 was already on the server


async def test_errors_are_explained_and_rate_limits_retried(monkeypatch):
    async def no_sleep(_):
        return None

    monkeypatch.setattr(reyloo.asyncio, "sleep", no_sleep)
    calls = []

    def handler(request):
        calls.append(1)
        if len(calls) == 1:
            return httpx.Response(429, json={"error": {"code": "rate_limited", "message": "yavaş"}})
        if request.url.path == "/v1/account":
            return httpx.Response(200, json={"account": {"handle": "hicret", "name": "Hicret", "status": "active"}})
        return httpx.Response(401, json={"error": {"code": "invalid_signature", "message": "imza"}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        assert (await reyloo.account(CREDS, client=client))["handle"] == "hicret"
        with pytest.raises(reyloo.ReylooError) as err:
            await reyloo.get_file(CREDS, "f_x", client=client)
    assert len(calls) == 3 and "Access Key ID" in str(err.value) and not err.value.retryable


async def _org_with_video(db, tmp_path, storage="reyloo"):
    slug = f"r-{uuid.uuid4().hex[:8]}"
    org = Organization(slug=slug, name="Hayır Derneği", legal_name="Hayır Derneği", email=f"{slug}@example.com",
                       primary_domain=f"{slug}.example.com", settings={"videos": {"storage": storage}})
    db.add(org)
    await db.flush()
    await save_credentials(db, org.id, "reyloo", CREDS, actor="t")
    video = DonationVideo(organization_id=org.id, original_name="k.mp4", file_name="pending", content_type="video/mp4",
                          size_bytes=4, received_bytes=4, status="ready", title="Kesim")
    db.add(video)
    await db.flush()
    video.file_name = f"{video.id}.mp4"
    path = vs.video_path(video)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"1234")
    await db.commit()
    return org, video, path


async def test_video_moves_to_reyloo_then_streams_from_a_signed_link(db_session, tmp_path, monkeypatch):
    from app.core.db import engine
    from app.core.security import create_access_token
    from app.main import app

    await engine.dispose()
    monkeypatch.setattr(settings, "MEDIA_ROOT", str(tmp_path))
    org, video, path = await _org_with_video(db_session, tmp_path)
    admin = User(organization_id=org.id, email=f"a-{org.slug}@example.com", hashed_password="x", first_name="A",
                 last_name="B", role=UserRole.STK_ADMIN)
    db_session.add(admin)
    await db_session.commit()
    uploads, deleted, state = [], [], {"preview": "processing"}

    async def fake_upload(creds, source, remote, content_type, client=None):
        uploads.append((remote, source.read_bytes(), content_type))
        return {"file_id": "f_k1"}

    async def fake_get(creds, file_id, client=None):
        return {"file_id": file_id, "preview_status": state["preview"],
                "preview_url": "https://cdn.reyloo.com/x/p.mp4" if state["preview"] == "ready" else None}

    async def fake_sign(creds, file_id, expires_in=0, client=None):
        return {"url": f"https://cdn.reyloo.com/h/{file_id}?s=orig", "preview_url": f"https://cdn.reyloo.com/h/{file_id}?s=prev"}

    async def fake_delete(creds, file_id, client=None):
        deleted.append(file_id)

    async def fake_account(creds, client=None):
        return {"handle": "hicret", "name": "Hicret", "status": "active"}

    monkeypatch.setattr(reyloo, "upload_file", fake_upload)
    monkeypatch.setattr(reyloo, "get_file", fake_get)
    monkeypatch.setattr(reyloo, "sign_file", fake_sign)
    monkeypatch.setattr(reyloo, "delete_file", fake_delete)
    monkeypatch.setattr(reyloo, "account", fake_account)
    reyloo._links.clear()

    assert await vs.after_upload(db_session, video.id) == "uploaded"
    await db_session.refresh(video)
    assert video.storage == "uploaded" and video.remote_id == "f_k1" and path.exists()
    assert uploads == [(f"e-infak/{org.id}/{video.id}.mp4", b"1234", "video/mp4")]
    # preview not ready yet: still served from disk
    assert await vs.settle_on_reyloo(db_session, video.id) is None
    state["preview"] = "ready"
    assert await vs.settle_on_reyloo(db_session, video.id) == "reyloo"
    await db_session.refresh(video)
    assert video.storage == "reyloo" and not path.exists()

    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="https://e-infak.org") as http:
            token = vs.token_for(video.id)
            r = await http.get(f"/api/v1/media/video/{token}/file")
            assert r.status_code == 302 and r.headers["location"].endswith("?s=prev")
            r = await http.get(f"/api/v1/media/video/{token}/file?indir=1")
            assert r.status_code == 302 and r.headers["location"].endswith("?s=orig")
            page = await http.get(f"/api/v1/media/video/{token}")
            assert "/file?indir=1" in page.text

            headers = {"Host": f"{org.slug}.example.org",
                       "Authorization": f"Bearer {create_access_token({'sub': str(admin.id)})}"}
            r = await http.get("/api/v1/admin-features/videos/storage", headers=headers)
            body = r.json()
            assert r.status_code == 200 and body["storage"] == "reyloo" and body["configured"]
            assert body["values"]["secret_access_key"].startswith("••") and body["counts"] == {"reyloo": 1}
            r = await http.put("/api/v1/admin-features/videos/storage", headers=headers,
                               json={"storage": "local", "values": {"secret_access_key": body["values"]["secret_access_key"]}})
            assert r.status_code == 200 and r.json()["storage"] == "local"
            r = await http.delete(f"/api/v1/admin-features/videos/{video.id}", headers=headers)
            assert r.status_code == 200 and deleted == ["f_k1"]
    finally:
        await engine.dispose()


async def test_reyloo_gets_the_shrunk_file(db_session, tmp_path, monkeypatch):
    from datetime import datetime, timedelta, timezone

    from sqlalchemy.ext.asyncio import async_sessionmaker

    monkeypatch.setattr(settings, "MEDIA_ROOT", str(tmp_path))
    monkeypatch.setattr(vs, "ffmpeg_available", lambda: True)
    org, video, _ = await _org_with_video(db_session, tmp_path)
    video.created_at = datetime.now(timezone.utc) - timedelta(hours=2)
    await db_session.commit()
    monkeypatch.setattr(vs, "_run_ffmpeg", lambda s, t: t.write_bytes(b"1") or True)
    sent = []

    async def fake_upload(creds, source, remote, content_type, client=None):
        sent.append((source.name, source.read_bytes(), remote))
        return {"file_id": "f_s1"}

    async def fake_get(creds, file_id, client=None):
        return {"file_id": file_id, "preview_status": "failed"}

    monkeypatch.setattr(reyloo, "upload_file", fake_upload)
    monkeypatch.setattr(reyloo, "get_file", fake_get)
    factory = async_sessionmaker(db_session.bind, expire_on_commit=False)
    # not shrunk yet: nothing goes to Reyloo
    async with factory() as db:
        assert await vs.push_to_reyloo(db, video.id) is None
    assert await vs.shrink_pending(factory, limit=200) >= 1
    assert await vs.sync_reyloo(factory, limit=200) >= 1  # copied
    assert sent[-1][1] == b"1" and sent[-1][0].endswith(".small.mp4") and sent[-1][2].endswith(f"{video.id}.mp4")
    assert await vs.sync_reyloo(factory, limit=200) >= 1  # preview failed: keep serving from disk
    await db_session.refresh(video)
    assert video.remote_id == "f_s1" and video.storage == "kept" and vs.video_path(video).exists()


async def test_platform_account_is_the_default_and_remembered_per_file(db_session, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "MEDIA_ROOT", str(tmp_path))
    monkeypatch.setattr(settings, "REYLOO_ACCESS_KEY_ID", "RKPLATFORM000000000")
    monkeypatch.setattr(settings, "REYLOO_SECRET_ACCESS_KEY", "p" * 43)
    slug = f"p-{uuid.uuid4().hex[:8]}"
    org = Organization(slug=slug, name="Yeni Dernek", legal_name="Yeni Dernek", email=f"{slug}@example.com",
                       primary_domain=f"{slug}.example.com", settings={})
    db_session.add(org)
    await db_session.flush()
    assert vs.storage_of(org) == "reyloo"
    assert vs.storage_of(Organization(settings={"videos": {"storage": "local"}})) == "local"
    video = DonationVideo(organization_id=org.id, original_name="k.mp4", file_name="pending", content_type="video/mp4",
                          size_bytes=4, received_bytes=4, status="ready")
    db_session.add(video)
    await db_session.flush()
    video.file_name = f"{video.id}.mp4"
    vs.video_path(video).parent.mkdir(parents=True, exist_ok=True)
    vs.video_path(video).write_bytes(b"1234")
    await db_session.commit()
    used, deleted = [], []

    async def fake_upload(creds, source, remote, content_type, client=None):
        used.append(creds["access_key_id"])
        return {"file_id": "f_p1"}

    async def fake_delete(creds, file_id, client=None):
        deleted.append((creds["access_key_id"], file_id))

    monkeypatch.setattr(reyloo, "upload_file", fake_upload)
    monkeypatch.setattr(reyloo, "delete_file", fake_delete)
    assert await vs.after_upload(db_session, video.id) == "uploaded"
    await db_session.refresh(video)
    assert used == ["RKPLATFORM000000000"] and video.remote_id == "p:f_p1"
    # the organisation later connects its own account: this file still belongs to e-infak's
    await save_credentials(db_session, org.id, "reyloo", CREDS, actor="t")
    await db_session.commit()
    await vs.delete_video(db_session, video)
    await db_session.commit()
    assert deleted == [("RKPLATFORM000000000", "f_p1")]
