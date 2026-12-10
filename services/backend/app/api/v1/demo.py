"""Demo ortamı (DEMO_MODE=True) için herkese açık tanıtım bilgisi ve simülasyon ödeme ekranı."""

from __future__ import annotations

from html import escape
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.db import get_db
from app.models.organization import Organization
from app.models.user import User
from app.payments.base import money

router = APIRouter(tags=["demo"])

DEMO_SHOWCASE_ACCOUNTS: tuple[dict[str, str], ...] = (
    {
        "key": "yonetici",
        "email": "yonetici@anadoluilim.demo",
        "role_label": "Dernek Yöneticisi",
        "description": "Kampanyalar, bağışlar, kurban, site tasarımı ve tüm yönetim modülleri",
    },
    {
        "key": "muhasebe",
        "email": "muhasebe@anadoluilim.demo",
        "role_label": "Muhasebe & Finans",
        "description": "Kasa/banka hareketleri, gelir-gider, makbuzlar ve finans raporları",
    },
    {
        "key": "crm",
        "email": "crm@anadoluilim.demo",
        "role_label": "Bağışçı İlişkileri (CRM)",
        "description": "Bağışçı kartları, çağrı kuyruğu, hatırlatmalar ve SMS/WhatsApp şablonları",
    },
    {
        "key": "operasyon",
        "email": "operasyon@anadoluilim.demo",
        "role_label": "Saha & Kurban Operasyon",
        "description": "Kurban hisse planlama, vekâlet takibi, yetim/su kuyusu süreçleri",
    },
)


@router.get("/public/demo-info")
async def get_demo_info(db: AsyncSession = Depends(get_db)):
    """Canlı ortamda yalnızca `{"demo_mode": false}` döner; demo ortamında vitrin hesaplarını listeler."""
    if not settings.DEMO_MODE:
        return {"demo_mode": False}

    org = (
        await db.execute(select(Organization).where(Organization.is_active.is_(True)).order_by(Organization.created_at.asc()).limit(1))
    ).scalar_one_or_none()
    kurum_adi = (org.name if org and org.name else None) or settings.DEMO_KURUM_ADI

    showcase_emails = [item["email"] for item in DEMO_SHOWCASE_ACCOUNTS]
    users = (
        await db.execute(
            select(User).where(User.email.in_(showcase_emails), User.is_active.is_(True))
        )
    ).scalars().all()
    user_map = {u.email.lower(): u for u in users}

    accounts = []
    for item in DEMO_SHOWCASE_ACCOUNTS:
        u = user_map.get(item["email"].lower())
        if not u:
            continue
        accounts.append(
            {
                "key": item["key"],
                "role_label": item["role_label"],
                "description": item["description"],
                "full_name": u.full_name,
                "email": u.email,
                "password": settings.DEMO_DEFAULT_PASSWORD,
            }
        )

    return {
        "demo_mode": True,
        "kurum_adi": kurum_adi,
        "reset_saati": settings.DEMO_RESET_SAATI,
        "accounts": accounts,
    }


@router.get("/payments/demo/pay", response_class=HTMLResponse)
async def demo_payment_page(
    order: str = Query(..., min_length=1),
    token: str = Query(..., min_length=1),
    amount: int = Query(..., ge=0),
    currency: str = Query("TRY"),
    return_url: str = Query(..., min_length=1),
    sig: str = Query(..., min_length=8),
):
    """Gerçek Sanal POS yerine müşterinin tek tıkla test edebileceği Demo Ödeme Sayfası."""
    if not settings.DEMO_MODE:
        raise HTTPException(status_code=404, detail="Not found")

    formatted_amount = f"{money(amount)} {escape(currency)}"
    safe_return = escape(return_url, quote=True)
    safe_order = escape(order, quote=True)
    safe_token = escape(token, quote=True)
    safe_currency = escape(currency, quote=True)
    safe_sig = escape(sig, quote=True)
    safe_kurum = escape(settings.DEMO_KURUM_ADI)

    html = f"""<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Demo Ödeme Simülasyonu — {safe_kurum}</title>
  <style>
    body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f3f7f6; color: #111827; margin: 0; padding: 24px; display: flex; min-height: 100vh; align-items: center; justify-content: center; box-sizing: border-box; }}
    .card {{ background: #ffffff; max-width: 440px; width: 100%; border-radius: 20px; padding: 28px; box-shadow: 0 20px 50px rgba(15, 23, 42, 0.08); border: 1px solid #e2e8f0; }}
    .badge {{ display: inline-block; background: #fef3c7; color: #92400e; font-size: 11px; font-weight: 800; letter-spacing: 0.06em; padding: 5px 10px; border-radius: 999px; text-transform: uppercase; }}
    h1 {{ font-size: 21px; margin: 14px 0 6px; }}
    .sub {{ color: #475569; font-size: 14px; line-height: 1.5; margin: 0 0 18px; }}
    .amount-box {{ background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 14px; padding: 16px; text-align: center; margin-bottom: 18px; }}
    .amount-label {{ font-size: 12px; color: #0f766e; font-weight: 600; }}
    .amount-val {{ font-size: 28px; font-weight: 800; color: #115e59; margin-top: 4px; }}
    .info {{ background: #f8fafc; border-radius: 12px; padding: 12px 14px; font-size: 12px; color: #475569; margin-bottom: 20px; line-height: 1.5; }}
    .btn {{ display: block; width: 100%; border: 0; border-radius: 12px; padding: 14px 16px; font-size: 15px; font-weight: 700; cursor: pointer; transition: opacity 0.15s; }}
    .btn:hover {{ opacity: 0.92; }}
    .btn-ok {{ background: #0f766e; color: #ffffff; margin-bottom: 10px; }}
    .btn-fail {{ background: #fee2e2; color: #991b1b; }}
    .meta {{ margin-top: 14px; text-align: center; font-size: 11px; color: #94a3b8; }}
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">Tanıtım (Demo) Ödeme Ekranı</span>
    <h1>{safe_kurum}</h1>
    <p class="sub">Bu ekran satış tanıtımı için hazırlanmış simülasyon ödeme sayfasıdır. Gerçek kart bilgisi istenmez ve hiçbir tahsilat yapılmaz.</p>
    <div class="amount-box">
      <div class="amount-label">Ödenecek Demo Bağış Tutarı</div>
      <div class="amount-val">{formatted_amount}</div>
    </div>
    <div class="info">
      <strong>Sipariş No:</strong> {safe_order}<br />
      <strong>Test Kartı:</strong> 4242 •••• •••• 4242 (Simülasyon)
    </div>
    <form method="post" action="{safe_return}">
      <input type="hidden" name="merchant_payment_id" value="{safe_order}" />
      <input type="hidden" name="session_token" value="{safe_token}" />
      <input type="hidden" name="amount_cents" value="{amount}" />
      <input type="hidden" name="currency" value="{safe_currency}" />
      <input type="hidden" name="sig" value="{safe_sig}" />
      <button type="submit" name="status" value="approved" class="btn btn-ok">Demo Ödemeyi Onayla (Başarılı)</button>
      <button type="submit" name="status" value="declined" class="btn btn-fail">Başarısız Ödeme Simüle Et</button>
    </form>
    <div class="meta">e-infak.org · Gerçek Sanal POS entegrasyonu demo modunda devre dışıdır</div>
  </div>
</body>
</html>"""
    return HTMLResponse(content=html)
