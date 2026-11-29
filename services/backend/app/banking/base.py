"""Bank account movement connectors.

A connector pulls the movements of one organisation bank account for a date
window. Credentials live in the encrypted per-organisation store under the
provider key ``bank:<key>`` (see app.services.tenant_credentials).
"""
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import ClassVar, Optional


class BankConnectorError(RuntimeError):
    """The bank refused or failed the request; the message is shown to the organisation."""


class BankUnreachable(BankConnectorError):
    """The bank's server could not be reached or did not answer in time (often a short outage on the bank's side,
    e.g. its end-of-day window at night). Sync alerts wait for repeated failures before telling staff."""


def unreachable(bank: str, exc: Exception) -> BankUnreachable:
    """Explain a network failure: a timeout points at the bank, a refused connection at the IP allow-list."""
    import httpx

    name = type(exc).__name__
    if isinstance(exc, httpx.TimeoutException):
        return BankUnreachable(f"{bank} servisi yanıt vermedi ({name}); banka tarafında geçici bir kesinti olabilir, "
                               "sistem tekrar deneyecek")
    return BankUnreachable(f"{bank} servisine ulaşılamadı ({name}); sorun sürerse sunucu IP'si (31.97.159.228) "
                           "bankada tanımlı mı kontrol edin")


class BankConnectorNotReady(BankConnectorError):
    """The bank's statement web service is not implemented yet (waiting for its documentation)."""


@dataclass
class BankMovement:
    external_id: str  # unique per account on the bank side (dekont / işlem no)
    booked_at: datetime
    amount_cents: int  # positive = incoming
    currency: str = "TRY"
    sender_name: Optional[str] = None
    sender_iban: Optional[str] = None
    description: str = ""
    raw: dict = field(default_factory=dict)


class BankConnector(ABC):
    key: ClassVar[str]
    label: ClassVar[str]
    credential_fields: ClassVar[dict] = {}
    secret_fields: ClassVar[tuple] = ()
    optional_fields: ClassVar[tuple] = ()
    ready: ClassVar[bool] = False  # False: only Excel/CSV statements can be used for now
    # The bank asks not to be queried more often than this (None: the beat interval decides).
    min_interval: ClassVar[Optional[timedelta]] = None
    # How often the background job queries the bank (a longer min_interval wins); "Şimdi Çek" does not wait for it.
    poll_interval: ClassVar[timedelta] = timedelta(minutes=10)
    # What BankAccount.account_no means for this bank (label shown in the account form).
    account_no_label: ClassVar[Optional[str]] = None

    def __init__(self, credentials: dict):
        self.credentials = credentials or {}

    @abstractmethod
    async def fetch(self, account, since: datetime, until: datetime) -> list[BankMovement]:
        """Movements booked in [since, until] for ``account`` (an app.models.automation.BankAccount)."""
