import json
from typing import List
from pydantic_settings import BaseSettings
from pydantic import AnyHttpUrl, model_validator


class Settings(BaseSettings):
    # Application
    APP_NAME: str = "E-İnfak API"
    APP_VERSION: str = "2.0.0"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True

    # Server
    HOST: str = "0.0.0.0"
    PORT: int = 8000

    # Database
    DATABASE_URL: str
    DATABASE_POOL_SIZE: int = 5
    DATABASE_MAX_OVERFLOW: int = 10

    # Redis
    REDIS_URL: str = "redis://localhost:6379/0"

    # JWT Security
    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    # Mobile app sessions stay signed in; every refresh in the second half extends them again.
    REMEMBERED_SESSION_DAYS: int = 365
    REMEMBERED_DONOR_SESSION_DAYS: int = 180

    # CORS
    BACKEND_CORS_ORIGINS: List[AnyHttpUrl] = []

    # Email
    SENDGRID_API_KEY: str = ""
    FROM_EMAIL: str = "noreply@e-infak.org"
    FROM_NAME: str = "E-İnfak"

    # File Storage
    S3_ENDPOINT_URL: str = ""
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: str = ""
    S3_BUCKET_NAME: str = "e-infak-files"
    S3_REGION: str = "auto"

    # Ziraat Pay API v2 / Hosted Payment Page
    ZIRAATPAY_API_URL: str = "https://test.ziraatpay.com.tr/ziraatpay/api/v2"
    ZIRAATPAY_HPP_URL: str = "https://test.ziraatpay.com.tr/payment"
    ZIRAATPAY_MERCHANT: str = ""
    ZIRAATPAY_MERCHANT_USER: str = ""
    ZIRAATPAY_MERCHANT_PASSWORD: str = ""
    ZIRAATPAY_SECRET_KEY: str = ""
    # Optional JSON secret map: {"hicret-dernegi": {"merchant": "...", ...}}
    ZIRAATPAY_TENANT_CREDENTIALS: str = ""
    PAYMENTS_LIVE_ENABLED: bool = False
    PUBLIC_WEB_URL: str = "http://localhost:3000"
    # Public, stable endpoint used by the payment provider. This must point to
    # the API gateway, not to an arbitrary inbound request host.
    PAYMENT_CALLBACK_BASE_URL: str = ""

    # Multi-tenant hosting
    PLATFORM_BASE_DOMAIN: str = "e-infak.org"  # organisations get <subdomain>.<this>
    PLATFORM_CNAME_TARGET: str = "cname.e-infak.org"  # shown to organisations for custom domains
    PLATFORM_PUBLIC_IP: str = ""  # A-record target; custom domains verify against it
    PLATFORM_ALLOWED_IPS: str = ""  # optional comma-separated IP whitelist for /platform/*
    # Caddy certificate service (deploy/docker/Caddyfile); empty disables certificate warm-up
    CERT_SERVICE_HOST: str = ""
    CERT_SERVICE_PORT: int = 8443
    DEV_DEFAULT_ORG_SLUG: str = "hicret-dernegi"  # localhost fallback outside production
    MEDIA_ROOT: str = "./media"  # uploaded logos and images
    # e-infak's own Reyloo account (reyloo.com/studio/keys): when set, donation videos of every
    # organisation are kept there as private files unless the organisation chose otherwise.
    REYLOO_ACCESS_KEY_ID: str = ""
    REYLOO_SECRET_ACCESS_KEY: str = ""
    CREDENTIALS_ENCRYPTION_KEY: str = ""  # Fernet key(s), comma separated, newest first

    # Tenant headers are accepted only from the trusted web gateway in
    # production. The gateway signs the slug and timestamp with this secret.
    TENANT_PROXY_SECRET: str = ""
    TENANT_SIGNATURE_MAX_AGE_SECONDS: int = 60

    # Redis-backed abuse protection. A temporary Redis outage is logged and
    # does not make the public donation flow unavailable.
    RATE_LIMIT_ENABLED: bool = True
    RATE_LIMIT_DEFAULT_WINDOW_SECONDS: int = 60

    # SMS
    NETGSM_USERNAME: str = ""
    NETGSM_PASSWORD: str = ""
    NETGSM_SENDER: str = "EINFAK"

    # Celery
    CELERY_BROKER_URL: str = "redis://localhost:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/0"

    # Monitoring
    SENTRY_DSN: str = ""

    # Demo Mode (only enabled on isolated demo.e-infak.org environment)
    DEMO_MODE: bool = False
    DEMO_KURUM_ADI: str = "Anadolu İlim ve Kültür Vakfı"
    DEMO_DEFAULT_PASSWORD: str = "Demo2026!"
    DEMO_RESET_SAATI: str = "04:00"

    @model_validator(mode="after")
    def validate_production_gate(self):
        if self.DEMO_MODE:
            # Demo ortamından gerçek Sanal POS, SMS, e-posta veya Reyloo'ya
            # tek bir istek gitmesini kesin olarak engelle.
            self.PAYMENTS_LIVE_ENABLED = False
            self.SENDGRID_API_KEY = ""
            self.NETGSM_USERNAME = ""
            self.NETGSM_PASSWORD = ""
            self.ZIRAATPAY_MERCHANT = ""
            self.ZIRAATPAY_MERCHANT_USER = ""
            self.ZIRAATPAY_MERCHANT_PASSWORD = ""
            self.ZIRAATPAY_SECRET_KEY = ""
            self.ZIRAATPAY_TENANT_CREDENTIALS = ""
            self.REYLOO_ACCESS_KEY_ID = ""
            self.REYLOO_SECRET_ACCESS_KEY = ""
        if self.ENVIRONMENT != "production":
            return self
        if self.DEBUG:
            raise ValueError("Production requires DEBUG=false")
        if len(self.SECRET_KEY) < 32 or "change-in-production" in self.SECRET_KEY:
            raise ValueError("Production requires a strong SECRET_KEY")
        if self.PAYMENTS_LIVE_ENABLED:
            if "test." in self.ZIRAATPAY_API_URL or "test." in self.ZIRAATPAY_HPP_URL:
                raise ValueError("Live payments cannot use Ziraat Pay test URLs")
            if not self.PAYMENT_CALLBACK_BASE_URL.startswith("https://"):
                raise ValueError("Live payments require an HTTPS PAYMENT_CALLBACK_BASE_URL")
            # Merchant credentials live per organisation in the database (encrypted);
            # the legacy JSON env map is optional but must be well-formed when present.
            if self.ZIRAATPAY_TENANT_CREDENTIALS:
                try:
                    legacy = json.loads(self.ZIRAATPAY_TENANT_CREDENTIALS)
                except (TypeError, ValueError) as exc:
                    raise ValueError("ZIRAATPAY_TENANT_CREDENTIALS must be valid JSON") from exc
                if not isinstance(legacy, dict):
                    raise ValueError("ZIRAATPAY_TENANT_CREDENTIALS must be a JSON object keyed by organisation slug")
        if self.ENVIRONMENT == "production" and not self.CREDENTIALS_ENCRYPTION_KEY:
            raise ValueError("Production requires CREDENTIALS_ENCRYPTION_KEY for organisation credentials")
        if self.ENVIRONMENT == "production" and len(self.TENANT_PROXY_SECRET) < 32:
            raise ValueError("Production requires a strong TENANT_PROXY_SECRET")
        return self

    class Config:
        env_file = ".env"
        case_sensitive = True


settings = Settings()
