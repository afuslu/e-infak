"""Kurban firmaları ve süreli paylaşım bağlantıları: bayi / kesimci / bağışçı görünümü, süre, sertifika."""
import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.api.v1 import crm, kurban, kurban_links as kl
from app.core.config import settings
from app.models.kurban import KurbanShare, KurbanShareLink
from app.utils.kurban_certificate_image import render_share_certificate
from tests.test_kurban_auto_assign import _animals, _campaign
from tests.test_kurban_tablet import PNG, _upload
from tests.test_orta_modules import _manual, _request, _setup


async def _donation(db, org, admin, dc_id, names, first_name="Hasan", kurban_type="adak", phone="05321112233"):
    receipt = await crm.create_manual_donation(_request(org, "POST"), _manual(
        dc_id, 500_000 * len(names), first_name=first_name, phone=phone,
        metadata={"kurban_type": kurban_type, "kurban_names": names}), db, admin)
    return (await db.execute(select(KurbanShare).where(
        KurbanShare.donation_id == uuid.UUID(receipt["id"])))).scalars().all()


async def _fixture(db):
    org, admin = await _setup(db)
    org.iban, org.bank_name, org.account_holder = "TR580020500009097070700003", "Kuveytürk", "Test Derneği"
    kc_id, dc_id = await _campaign(db, org, admin)
    bayi = await kl.create_partner(_request(org, "POST"), kl.PartnerIn(
        kind="reseller", name="Kurban Hizmeti", phone="+905551112233"), db, admin)
    kesimci = await kl.create_partner(_request(org, "POST"), kl.PartnerIn(
        kind="slaughterer", name="Çad Kesim Ltd", iban="tr12 0006 4000 0011 2345 6789 01", bank_name="İş Bankası"), db, admin)
    mine = await _donation(db, org, admin, dc_id, ["Büşra Akdemir", "Ali Öziş"])
    other = await _donation(db, org, admin, dc_id, ["Emine Uçakbaş"], first_name="Emine", kurban_type="sadaka", phone="05339998877")
    await kl.set_share_partner(_request(org, "POST"), kl.SharePartnerIn(
        share_ids=[s.id for s in mine], partner_id=uuid.UUID(bayi["id"])), db, admin)
    return org, admin, kc_id, bayi, kesimci, mine, other


async def _page(db, token) -> dict:
    res = await kl.public_link(token, db)
    return json.loads(res.body)


async def test_reseller_link_shows_only_its_shares_with_org_iban(db_session):
    org, admin, kc_id, bayi, _, mine, other = await _fixture(db_session)
    link = await kl.create_link(_request(org, "POST"), kl.LinkIn(
        audience="reseller", partner_id=uuid.UUID(bayi["id"]), hours=24), db_session, admin)
    assert link["state"] == "active" and link["path"].startswith("/kurban-baglanti/")

    page = await _page(db_session, link["token"])
    assert page["counterpart"] == "Kurban Hizmeti"
    assert page["summary"] == {"orders": 1, "quantity": 2, "truncated": False}
    assert {c["name"] for c in page["certificates"]} == {"Büşra Akdemir", "Ali Öziş"}
    assert page["bank"]["iban"] == "TR58 0020 5000 0909 7070 7000 03"
    assert page["products"][0]["types"] == [{"label": "Adak", "quantity": 2}]

    listed = await kl.list_links(_request(org), db=db_session, _=admin)
    assert listed["items"][0]["view_count"] == 1

    shares = await kurban.list_shares(_request(org), partner_id=uuid.UUID(bayi["id"]), db=db_session, _=admin)
    assert shares["total"] == 2 and shares["items"][0]["partner_name"] == "Kurban Hizmeti"


async def test_slaughterer_link_follows_campaign_and_shows_partner_iban(db_session):
    org, admin, kc_id, _, kesimci, mine, other = await _fixture(db_session)
    link = await kl.create_link(_request(org, "POST"), kl.LinkIn(
        audience="slaughterer", partner_id=uuid.UUID(kesimci["id"])), db_session, admin)
    assert (await _page(db_session, link["token"]))["summary"]["quantity"] == 0

    await kl.set_campaign_partner(_request(org, "PUT"), kc_id, kl.CampaignPartnerIn(
        slaughter_partner_id=uuid.UUID(kesimci["id"])), db_session, admin)
    page = await _page(db_session, link["token"])
    assert page["summary"]["quantity"] == 3
    assert page["bank"] == {"iban": "TR12 0006 4000 0011 2345 6789 01", "account_holder": "Çad Kesim Ltd",
                            "bank_name": "İş Bankası"}


async def test_donor_link_has_no_iban_and_only_own_shares(db_session):
    org, admin, _, _, _, mine, other = await _fixture(db_session)
    link = await kl.create_link(_request(org, "POST"), kl.LinkIn(
        audience="donor", donor_id=other[0].donor_id, hours=24 * 7), db_session, admin)
    page = await _page(db_session, link["token"])
    assert page["bank"] is None
    assert [c["name"] for c in page["certificates"]] == ["Emine Uçakbaş"]
    assert page["certificates"][0]["kurban_type"] == "Sadaka"


async def test_wrong_partner_kind_and_missing_target_are_rejected(db_session):
    org, admin, kc_id, bayi, kesimci, mine, _ = await _fixture(db_session)
    with pytest.raises(HTTPException) as exc:
        await kl.create_link(_request(org, "POST"), kl.LinkIn(
            audience="slaughterer", partner_id=uuid.UUID(bayi["id"])), db_session, admin)
    assert exc.value.status_code == 409
    with pytest.raises(HTTPException):
        await kl.set_share_partner(_request(org, "POST"), kl.SharePartnerIn(
            share_ids=[mine[0].id], partner_id=uuid.UUID(kesimci["id"])), db_session, admin)
    with pytest.raises(ValueError):
        kl.LinkIn(audience="donor")


async def test_expired_and_revoked_links_return_410(db_session):
    org, admin, _, bayi, _, _, _ = await _fixture(db_session)
    link = await kl.create_link(_request(org, "POST"), kl.LinkIn(
        audience="reseller", partner_id=uuid.UUID(bayi["id"])), db_session, admin)
    await kl.revoke_link(_request(org, "POST"), uuid.UUID(link["id"]), db_session, admin)
    with pytest.raises(HTTPException) as exc:
        await kl.public_link(link["token"], db_session)
    assert exc.value.status_code == 410

    second = await kl.create_link(_request(org, "POST"), kl.LinkIn(
        audience="reseller", partner_id=uuid.UUID(bayi["id"])), db_session, admin)
    row = await db_session.get(KurbanShareLink, uuid.UUID(second["id"]))
    row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    await db_session.commit()
    with pytest.raises(HTTPException) as exc:
        await kl.public_certificate(second["token"], uuid.uuid4(), db=db_session)
    assert exc.value.status_code == 410
    with pytest.raises(HTTPException) as exc:
        await kl.public_link("yok-boyle-bir-token", db_session)
    assert exc.value.status_code == 404


async def test_certificate_only_for_shares_in_the_link(db_session):
    org, admin, _, bayi, _, mine, other = await _fixture(db_session)
    link = await kl.create_link(_request(org, "POST"), kl.LinkIn(
        audience="reseller", partner_id=uuid.UUID(bayi["id"])), db_session, admin)
    png = await kl.public_certificate(link["token"], mine[0].id, db=db_session)
    assert png.media_type == "image/png" and png.body.startswith(PNG)
    download = await kl.public_certificate(link["token"], mine[0].id, download=True, db=db_session)
    assert "attachment" in download.headers["content-disposition"]
    with pytest.raises(HTTPException) as exc:
        await kl.public_certificate(link["token"], other[0].id, db=db_session)
    assert exc.value.status_code == 404
    admin_png = await kurban.share_certificate_png(_request(org), other[0].id, db_session, admin)
    assert admin_png.body.startswith(PNG)


async def test_video_count_on_certificates(db_session, tmp_path, monkeypatch):
    from app.services import videos as vs

    monkeypatch.setattr(settings, "MEDIA_ROOT", str(tmp_path))
    monkeypatch.setattr(vs, "CHUNK_BYTES", 4)
    org, admin, kc_id, bayi, _, mine, _ = await _fixture(db_session)
    animal_id = next(uuid.UUID(a["id"]) for a in await _animals(db_session, org, admin, kc_id)
                     if a["id"] == str(mine[0].animal_id))
    await _upload(db_session, org, admin, animal_id)
    await _upload(db_session, org, admin, animal_id)
    link = await kl.create_link(_request(org, "POST"), kl.LinkIn(
        audience="reseller", partner_id=uuid.UUID(bayi["id"])), db_session, admin)
    certs = {c["id"]: c for c in (await _page(db_session, link["token"]))["certificates"]}
    cert = certs[str(mine[0].id)]
    assert cert["video_count"] == 2 and cert["video_url"].startswith("/api/v1/media/video/")


async def test_delete_partner_clears_links_and_shares(db_session):
    org, admin, _, bayi, _, mine, _ = await _fixture(db_session)
    await kl.create_link(_request(org, "POST"), kl.LinkIn(
        audience="reseller", partner_id=uuid.UUID(bayi["id"])), db_session, admin)
    await kl.delete_partner(_request(org, "DELETE"), uuid.UUID(bayi["id"]), db_session, admin)
    assert (await kl.list_links(_request(org), db=db_session, _=admin))["items"] == []
    await db_session.refresh(mine[0])
    assert mine[0].partner_id is None


def test_certificate_fits_long_names():
    for name in ("Erkan bey ve çocukları - Gönül hanım ve çocukları haneleri için", "Alparslan yurtdaş (2)", "X"):
        png = render_share_certificate({"name": name, "kurban_type": "Sadaka", "animal_label": "Koç",
                                        "date": datetime(2026, 11, 27)}, "Test Derneği")
        assert png.startswith(PNG)


async def test_bulk_entry_tags_shares_with_reseller(db_session):
    org, admin = await _setup(db_session)
    kc_id, _ = await _campaign(db_session, org, admin)
    bayi = await kl.create_partner(_request(org, "POST"), kl.PartnerIn(kind="reseller", name="Bayi A"), db_session, admin)
    res = await kurban.bulk_receipts(_request(org, "POST"), kc_id, kurban.BulkReceiptsIn(
        batch_key=uuid.uuid4().hex, partner_id=uuid.UUID(bayi["id"]),
        rows=[kurban.BulkRow(donor_name="Veli Can", phone="05301234567", shares=2, on_behalf_of="Veli; Ayşe")]),
        db_session, admin)
    assert res["failed"] is None
    shares = (await db_session.execute(select(KurbanShare).where(KurbanShare.campaign_id == kc_id))).scalars().all()
    assert len(shares) == 2 and all(str(s.partner_id) == bayi["id"] for s in shares)
