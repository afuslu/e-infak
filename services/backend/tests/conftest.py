import asyncio
import os
import re
import uuid

import pytest
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.pool import NullPool

# All clients, including the application ASGI engine, must point at this run's database.
_base = make_url(
    os.environ.get(
        "TEST_DATABASE_URL",
        os.environ.get("DATABASE_URL", "postgresql+asyncpg://einfak:einfak123@localhost:5432/einfak_test"),
    )
)
if (
    _base.drivername != "postgresql+asyncpg"
    or not re.fullmatch(r"[a-z0-9_]+_test", _base.database or "")
    or (_base.host not in ("127.0.0.1", "localhost", "::1", None))
    or (_base.query.get("host") and not _base.query["host"].startswith("/"))
    or set(_base.query) - {"host", "port"}
):
    raise pytest.UsageError("Yerel, _test ile biten TEST_DATABASE_URL gerekli")
_name = "einfak_" + uuid.uuid4().hex + "_test"
TEST_DATABASE_URL = _base.set(database=_name).render_as_string(hide_password=False)
os.environ["DATABASE_URL"] = os.environ["TEST_DATABASE_URL"] = TEST_DATABASE_URL
os.environ.setdefault("SECRET_KEY", "test-secret-key-at-least-32-characters")
from app.core.db import Base, engine as app_engine
import app.models  # noqa: F401
import app.main  # noqa: F401


async def _run_database_ddl(operation):
    admin = create_async_engine(_base, isolation_level="AUTOCOMMIT", poolclass=NullPool)
    try:
        async with admin.connect() as conn:
            await conn.exec_driver_sql(f'{operation} DATABASE "{_name}"')
    finally:
        await admin.dispose()


@pytest.fixture(scope="session", autouse=True)
def isolated_database():
    asyncio.run(_run_database_ddl("CREATE"))
    try:
        yield
    finally:
        asyncio.run(_run_database_ddl("DROP"))


@pytest.fixture(autouse=True)
async def reset_http_pool():
    yield
    await app_engine.dispose()


_schema_ready = False


@pytest.fixture(autouse=True)
def sms_kicks(monkeypatch):
    """No broker in tests: collect the ids of SMS that would be handed to a worker."""
    from app.services import sms_service

    kicked: list[str] = []
    monkeypatch.setattr(sms_service, "_kick", kicked.append)
    monkeypatch.setattr(sms_service, "_kick_batch", lambda batch_id: kicked.append(f"batch:{batch_id}"))
    return kicked


@pytest.fixture(autouse=True)
def push_kicks(monkeypatch):
    """No broker in tests: collect the outbox events that would be handed to the push worker."""
    from app.services import staff_notify

    kicked: list = []
    monkeypatch.setattr(staff_notify, "_kick", kicked.append)
    return kicked


@pytest.fixture
async def db_session():
    """Database session on a function-scoped engine.

    pytest-asyncio gives each test its own event loop, so the engine (and its
    connections) must not outlive a test. The schema is rebuilt once per run
    so model changes always reach the test database.
    """
    global _schema_ready
    engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    async with engine.begin() as conn:
        if not _schema_ready:
            await conn.run_sync(Base.metadata.create_all)
            _schema_ready = True
    async with async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)() as session:
        yield session
        await session.rollback()
    await engine.dispose()
