"""Demo ortamı (DEMO_MODE=True) için gerçek kart çekmeyen simülasyon ödeme sağlayıcısı.

Müşterilerin bağış sepeti → ödeme → makbuz → admin raporu akışını gerçek Sanal POS
kullanmadan uçtan uca test etmesini sağlar.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from typing import Any, Optional
from urllib.parse import urlencode

from app.core.config import settings
from app.payments.base import (
    CheckoutContext,
    PaymentProvider,
    PaymentResult,
    RefundResult,
    StartResult,
)


def _demo_sig(merchant_payment_id: str, session_token: str, amount_cents: int, currency: str) -> str:
    msg = f"demo-pay:{merchant_payment_id}:{session_token}:{amount_cents}:{currency}".encode("utf-8")
    return hmac.new(settings.SECRET_KEY.encode("utf-8"), msg, hashlib.sha256).hexdigest()[:32]


class DemoPaymentProvider(PaymentProvider):
    key = "demo"
    label = "Demo Ödeme Simülasyonu (Kart Çekilmez)"
    credential_fields = {}
    secret_fields = set()
    optional_fields = set()
    currencies = {"TRY", "USD", "EUR", "GBP"}
    uses_notification = False
    supports_stored_cards = False

    @property
    def configured(self) -> bool:
        return True

    async def start(self, ctx: CheckoutContext) -> StartResult:
        token = f"demo_{secrets.token_urlsafe(16)}"
        sig = _demo_sig(ctx.merchant_payment_id, token, ctx.total_cents, ctx.currency)
        base = ctx.return_url.rsplit("/api/v1/payments/", 1)[0]
        qs = urlencode(
            {
                "order": ctx.merchant_payment_id,
                "token": token,
                "amount": str(ctx.total_cents),
                "currency": ctx.currency,
                "return_url": ctx.return_url,
                "sig": sig,
            }
        )
        return StartResult(
            session_token=token,
            redirect_url=f"{base}/api/v1/payments/demo/pay?{qs}",
            safe_response={"provider": "demo", "mode": "simulation"},
        )

    @classmethod
    def callback_reference(cls, data: dict[str, Any]) -> tuple[Optional[str], Optional[str]]:
        return (
            str(data.get("merchant_payment_id") or data.get("order") or "") or None,
            str(data.get("session_token") or data.get("token") or "") or None,
        )

    async def parse_callback(
        self,
        data: dict[str, Any],
        expected_session_token: Optional[str],
    ) -> PaymentResult:
        order_id = str(data.get("merchant_payment_id") or data.get("order") or "")
        token = str(data.get("session_token") or data.get("token") or "")
        currency = str(data.get("currency") or "TRY")
        try:
            amount_cents = int(data.get("amount_cents") or data.get("amount") or 0)
        except (TypeError, ValueError):
            amount_cents = 0
        sig = str(data.get("sig") or "")
        status = str(data.get("status") or "").lower()

        expected_sig = _demo_sig(order_id, token, amount_cents, currency)
        sig_ok = bool(sig) and hmac.compare_digest(sig, expected_sig)
        token_ok = (not expected_session_token) or (token == expected_session_token)

        if not (sig_ok and token_ok):
            return PaymentResult(
                approved=False,
                merchant_payment_id=order_id or None,
                session_token=token or None,
                code="DEMO_INVALID_SIG",
                message="Geçersiz demo ödeme doğrulaması.",
            )

        approved = status == "approved"
        return PaymentResult(
            approved=approved,
            merchant_payment_id=order_id or None,
            session_token=token or None,
            provider_transaction_id=f"DEMO-{secrets.token_hex(6).upper()}" if approved else None,
            amount_cents=amount_cents or None,
            currency=currency,
            card_last_4="4242" if approved else None,
            card_brand="DEMO VISA" if approved else None,
            code="00" if approved else "05",
            message="Demo ödeme onaylandı (gerçek kart çekilmedi)" if approved else "Demo ödeme kullanıcı tarafından iptal edildi",
            safe_response={"provider": "demo", "status": status},
        )

    async def refund(
        self,
        *,
        merchant_payment_id: str,
        provider_transaction_id: Optional[str],
        amount_cents: int,
        currency: str,
        customer_ip: str = "127.0.0.1",
    ) -> RefundResult:
        return RefundResult(
            ok=True,
            provider_transaction_id=f"DEMO-REF-{secrets.token_hex(4).upper()}",
            message="Demo iade simülasyonu tamamlandı.",
        )
