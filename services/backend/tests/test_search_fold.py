"""Searches ignore case and Turkish letters: "yılmaz" finds names imported in capitals from STK PRO."""
import pytest
from sqlalchemy import func, select

from app.core.search_fold import fold_text
from app.models.donation import Donor
from tests.test_orta_modules import _setup

NAMES = [("MEHMET", "YILMAZ"), ("ŞÜKRÜ", "ÇİÇEK"), ("Ayşe", "Aydın"), ("IŞIK", "GÜLER")]


@pytest.mark.parametrize("query, expected", [
    ("yılmaz", {"YILMAZ"}), ("yilmaz", {"YILMAZ"}), ("Yılmaz", {"YILMAZ"}),
    ("sukru cicek", {"ÇİÇEK"}), ("şükrü çiçek", {"ÇİÇEK"}), ("AYDIN", {"Aydın"}), ("aydin", {"Aydın"}),
    ("ışık", {"GÜLER"}), ("isik gul", {"GÜLER"}), ("zzz", set()),
])
async def test_ilike_folds_turkish_letters(db_session, query, expected):
    org, _ = await _setup(db_session)
    db_session.add_all([Donor(organization_id=org.id, first_name=f, last_name=l) for f, l in NAMES])
    await db_session.flush()
    full = Donor.first_name + " " + func.coalesce(Donor.last_name, "")
    found = (await db_session.execute(select(Donor.last_name).where(
        Donor.organization_id == org.id, full.ilike(f"%{query}%")))).scalars().all()
    assert set(found) == expected
    excluded = (await db_session.execute(select(func.count()).where(
        Donor.organization_id == org.id, full.not_ilike(f"%{query}%")))).scalar_one()
    assert excluded == len(NAMES) - len(expected)


def test_fold_text():
    assert fold_text("İSMAİL IŞIK Şükrü") == "ismail isik sukru"
