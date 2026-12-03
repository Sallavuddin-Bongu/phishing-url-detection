from datetime import timedelta

from sqlalchemy import select

from app.core import email as email_mod
from app.core.rate_limit import reset_rate_limits
from app.config import settings
from app.database.models import OTPCode, User, utcnow
from app.database.session import SessionLocal
from tests.conftest import PASSWORD, last_code, login, make_user

REG = {"full_name": "Asha Rao", "email": "asha@example.com", "phone": "+91 98765 43210",
       "password": PASSWORD, "confirm_password": PASSWORD}


def test_register_verify_login_flow(client):
    r = client.post("/api/auth/register", json=REG)
    assert r.status_code == 201
    # cannot log in before verification
    assert client.post("/api/auth/login", json={"email": REG["email"], "password": PASSWORD}).status_code == 403
    code = last_code(REG["email"])
    r = client.post("/api/auth/verify-otp", json={"email": REG["email"], "code": code})
    assert r.status_code == 200
    r = client.post("/api/auth/login", json={"email": REG["email"], "password": PASSWORD, "remember_me": True})
    assert r.status_code == 200
    body = r.json()
    assert body["user"]["email"] == REG["email"] and body["refresh_token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['access_token']}"})
    assert me.json()["full_name"] == "Asha Rao"
    # confirmation email delivered
    assert any("Registration confirmed" in m["Subject"] for m in email_mod.OUTBOX)


def test_otp_stored_hashed_and_not_in_db_plaintext(client):
    client.post("/api/auth/register", json=REG)
    code = last_code(REG["email"])
    with SessionLocal() as db:
        otp = db.scalar(select(OTPCode))
        assert code not in otp.code_hash and len(otp.code_hash) == 64


def test_register_validation(client):
    weak = {**REG, "password": "weak", "confirm_password": "weak"}
    assert client.post("/api/auth/register", json=weak).status_code == 422
    mismatch = {**REG, "confirm_password": "Other!Pass1"}
    r = client.post("/api/auth/register", json=mismatch)
    assert r.status_code == 422 and "match" in r.json()["detail"]
    assert client.post("/api/auth/register", json={**REG, "email": "not-an-email"}).status_code == 422


def test_duplicate_verified_email_rejected(client):
    make_user(REG["email"])
    assert client.post("/api/auth/register", json=REG).status_code == 409


def test_wrong_otp_attempt_limit(client):
    client.post("/api/auth/register", json=REG)
    code = last_code(REG["email"])
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(settings.OTP_MAX_ATTEMPTS):
        r = client.post("/api/auth/verify-otp", json={"email": REG["email"], "code": wrong})
        assert r.status_code == 400
    # code is burned after max attempts, even the right one fails now
    r = client.post("/api/auth/verify-otp", json={"email": REG["email"], "code": code})
    assert r.status_code == 400


def test_expired_otp(client):
    client.post("/api/auth/register", json=REG)
    code = last_code(REG["email"])
    with SessionLocal() as db:
        otp = db.scalar(select(OTPCode))
        otp.expires_at = utcnow() - timedelta(minutes=1)
        db.commit()
    r = client.post("/api/auth/verify-otp", json={"email": REG["email"], "code": code})
    assert r.status_code == 400 and "expired" in r.json()["detail"]


def test_resend_otp_invalidates_old_code(client):
    client.post("/api/auth/register", json=REG)
    old = last_code(REG["email"])
    client.post("/api/auth/resend-otp", json={"email": REG["email"], "purpose": "register"})
    new = last_code(REG["email"])
    if old != new:
        assert client.post("/api/auth/verify-otp", json={"email": REG["email"], "code": old}).status_code == 400
    assert client.post("/api/auth/verify-otp", json={"email": REG["email"], "code": new}).status_code == 200


def test_login_wrong_password_and_unknown_email_same_message(client):
    make_user()
    a = client.post("/api/auth/login", json={"email": "user@example.com", "password": "Wrong!Pass1"})
    b = client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "Wrong!Pass1"})
    assert a.status_code == b.status_code == 401
    assert a.json()["detail"] == b.json()["detail"]


def test_deactivated_user_cannot_login(client):
    make_user(active=False)
    r = client.post("/api/auth/login", json={"email": "user@example.com", "password": PASSWORD})
    assert r.status_code == 403


def test_forgot_and_reset_password(client):
    make_user()
    r = client.post("/api/auth/forgot-password", json={"email": "user@example.com"})
    assert r.status_code == 200
    # unknown email gets identical response (no enumeration)
    r2 = client.post("/api/auth/forgot-password", json={"email": "ghost@example.com"})
    assert r.json() == r2.json()
    code = last_code("user@example.com")
    r = client.post("/api/auth/verify-reset-otp", json={"email": "user@example.com", "code": code})
    assert r.status_code == 200
    token = r.json()["reset_token"]
    new = "N3w!Password"
    r = client.post("/api/auth/reset-password", json={"reset_token": token, "password": new, "confirm_password": new})
    assert r.status_code == 200
    # reset token is single-use
    r = client.post("/api/auth/reset-password", json={"reset_token": token, "password": new, "confirm_password": new})
    assert r.status_code == 400
    assert client.post("/api/auth/login", json={"email": "user@example.com", "password": PASSWORD}).status_code == 401
    login(client, password=new)


def test_refresh_rotation_and_logout(client):
    make_user()
    r = client.post("/api/auth/login", json={"email": "user@example.com", "password": PASSWORD})
    rt = r.json()["refresh_token"]
    r2 = client.post("/api/auth/refresh", json={"refresh_token": rt})
    assert r2.status_code == 200
    # old refresh token cannot be reused (rotation)
    assert client.post("/api/auth/refresh", json={"refresh_token": rt}).status_code == 401
    # reuse detection revoked the whole family, including the new token
    assert client.post("/api/auth/refresh", json={"refresh_token": r2.json()["refresh_token"]}).status_code == 401
    r3 = client.post("/api/auth/login", json={"email": "user@example.com", "password": PASSWORD})
    client.post("/api/auth/logout", json={"refresh_token": r3.json()["refresh_token"]})
    assert client.post("/api/auth/refresh", json={"refresh_token": r3.json()["refresh_token"]}).status_code == 401


def test_protected_route_requires_token(client):
    assert client.get("/api/profile").status_code == 401
    assert client.get("/api/profile", headers={"Authorization": "Bearer garbage"}).status_code == 401


def test_rate_limiting(client, monkeypatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    reset_rate_limits()
    codes = [client.post("/api/auth/login", json={"email": "x@example.com", "password": "Bad!pass1"}).status_code
             for _ in range(12)]
    assert 429 in codes
    reset_rate_limits()


def test_profile_update_password_change_and_email_change(client, user_headers):
    r = client.put("/api/profile", json={"full_name": "New Name", "phone": "9876543210"}, headers=user_headers)
    assert r.status_code == 200 and r.json()["full_name"] == "New Name"
    r = client.put("/api/profile/notifications", headers=user_headers,
                   json={"notify_security_alerts": False, "notify_phishing_alerts": True})
    assert r.json()["notify_phishing_alerts"] is True
    # email change with verification
    r = client.post("/api/profile/email", headers=user_headers,
                    json={"new_email": "new@example.com", "current_password": PASSWORD})
    assert r.status_code == 200
    code = last_code("new@example.com")
    r = client.post("/api/profile/email/verify", headers=user_headers, json={"code": code})
    assert r.status_code == 200 and r.json()["email"] == "new@example.com"
    # password change
    bad = client.post("/api/profile/password", headers=user_headers,
                      json={"current_password": "nope", "password": "An0ther!Pass", "confirm_password": "An0ther!Pass"})
    assert bad.status_code == 400
    ok = client.post("/api/profile/password", headers=user_headers,
                     json={"current_password": PASSWORD, "password": "An0ther!Pass", "confirm_password": "An0ther!Pass"})
    assert ok.status_code == 200
    login(client, "new@example.com", "An0ther!Pass")
    with SessionLocal() as db:
        assert db.scalar(select(User).where(User.email == "new@example.com")) is not None
