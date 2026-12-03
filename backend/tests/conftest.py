import os
import re
import sys
import tempfile
from pathlib import Path

_tmp = tempfile.mkdtemp()
os.makedirs(f"{_tmp}/dataset", exist_ok=True)
# Set TEST_DATABASE_URL to run the whole suite against PostgreSQL instead of SQLite.
os.environ.update({"DATABASE_URL": os.getenv("TEST_DATABASE_URL") or f"sqlite:///{_tmp}/test.db", "EMAIL_BACKEND": "memory",
                   "MODEL_VERSIONS_DIR": f"{_tmp}/versions", "DATASET_DIR": f"{_tmp}/dataset",
                   "RATE_LIMIT_ENABLED": "false", "SECRET_KEY": "test-secret-key-0123456789abcdef0123",
                   "OTP_RESEND_SECONDS": "0"})
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core import email as email_mod  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.database.models import User  # noqa: E402
from app.database.session import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402

PASSWORD = "Str0ng!Pass"


TEST_DATASET_DIR = Path(_tmp) / "dataset"


@pytest.fixture(autouse=True)
def clean_db():
    from app.config import settings
    from app.machine_learning.predictor import predictor
    if predictor.model_path != settings.MODEL_PATH:  # a test activated another version -> restore
        predictor.reload(settings.MODEL_PATH)
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    email_mod.OUTBOX.clear()
    yield


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def last_code(to: str) -> str:
    for msg in reversed(email_mod.OUTBOX):
        if msg["To"] == to:
            m = re.search(r"\b(\d{6})\b", msg.get_body(("plain",)).get_content())
            if m:
                return m.group(1)
    raise AssertionError(f"no OTP email for {to}")


def make_user(email="user@example.com", role="user", name="Test User", active=True) -> User:
    with SessionLocal() as db:
        u = User(full_name=name, email=email, password_hash=hash_password(PASSWORD), role=role,
                 is_verified=True, is_active=active)
        db.add(u)
        db.commit()
        db.refresh(u)
        return u


def login(client, email="user@example.com", password=PASSWORD) -> dict:
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def user_headers(client):
    make_user()
    return login(client)


@pytest.fixture
def admin_headers(client):
    make_user("admin@example.com", role="admin", name="Admin")
    return login(client, "admin@example.com")
