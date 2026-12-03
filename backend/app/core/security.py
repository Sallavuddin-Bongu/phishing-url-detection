"""Password hashing (Argon2id) and JWT helpers."""
import hashlib
import hmac
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.config import settings

_ph = PasswordHasher()  # Argon2id with library-recommended parameters
ALGORITHM = "HS256"


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    try:
        return _ph.verify(hashed, password)
    except (VerificationError, InvalidHashError):
        return False


def hash_otp(code: str, email: str, purpose: str) -> str:
    """OTPs are stored as keyed HMACs - a database leak does not reveal codes."""
    msg = f"{email.lower()}|{purpose}|{code}".encode()
    return hmac.new(settings.SECRET_KEY.encode(), msg, hashlib.sha256).hexdigest()


def generate_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def create_token(sub: str, token_type: str, expires: timedelta, **extra) -> tuple[str, str, datetime]:
    jti = uuid.uuid4().hex
    exp = _now() + expires
    payload = {"sub": sub, "type": token_type, "jti": jti, "iat": _now(), "exp": exp, **extra}
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM), jti, exp


def create_access_token(user_id: int, role: str) -> str:
    return create_token(str(user_id), "access", timedelta(minutes=settings.ACCESS_TOKEN_MINUTES), role=role)[0]


def decode_token(token: str, expected_type: str) -> dict | None:
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return None
    return payload if payload.get("type") == expected_type else None
