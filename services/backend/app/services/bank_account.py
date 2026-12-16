"""The bank account a donor should send a transfer to."""
from __future__ import annotations

import re
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.cms import SitePage
from app.models.organization_settings import OrganizationSettings

IBAN_PAGE_SLUGS = ["hesap-numaralarimiz", "hesap-numaralari", "banka-hesaplari", "iban"]


def valid_tr_iban(value: Any) -> bool:
    """Checks the mod-97 digits, so template samples such as "TR00 0000…" do not count."""
    iban = re.sub(r"\s+", "", str(value or "")).upper()
    if not re.fullmatch(r"TR\d{24}", iban):
        return False
    return int(iban[4:] + "2927" + iban[2:4]) % 97 == 1


def _page_accounts(blocks: Any) -> list[dict]:
    found: list[dict] = []
    for block in blocks if isinstance(blocks, list) else []:
        if not isinstance(block, dict):
            continue
        if block.get("type") == "bank_accounts":
            items = (block.get("props") or {}).get("items")
            found += [i for i in items if isinstance(i, dict)] if isinstance(items, list) else []
        found += _page_accounts(block.get("children"))
    return found


async def transfer_account(db: AsyncSession, organization, currency: str = "TRY") -> Optional[dict]:
    """{bank_name, iban, account_holder} for transfers in `currency`; None when the organisation shows no account."""
    holder = organization.account_holder or organization.legal_name or organization.name
    main: Optional[dict] = None
    if organization.iban:
        main = {"bank_name": organization.bank_name, "iban": organization.iban, "account_holder": holder}
    else:
        row = (await db.execute(
            select(OrganizationSettings).where(OrganizationSettings.organization_id == organization.id)
        )).scalar_one_or_none()
        for bank, iban in ((row.bank1_name, row.bank1_iban), (row.bank2_name, row.bank2_iban)) if row else ():
            if iban:
                main = {"bank_name": bank, "iban": iban, "account_holder": holder}
                break
    if main and currency == "TRY":
        return main

    pages = (await db.execute(
        select(SitePage.blocks).where(
            SitePage.organization_id == organization.id,
            SitePage.kind == "page",
            SitePage.is_published.is_(True),
            SitePage.slug.in_(IBAN_PAGE_SLUGS),
        )
    )).scalars().all()
    accounts = [a for blocks in pages for a in _page_accounts(blocks) if valid_tr_iban(a.get("iban"))]
    match = next((a for a in accounts if (a.get("currency") or "TRY") == currency), None)
    if match is None and main is None and accounts:
        match = accounts[0]
    if match:
        return {"bank_name": match.get("bank"), "iban": match["iban"], "account_holder": match.get("holder") or holder}
    return main
