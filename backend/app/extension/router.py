"""Personal API keys + endpoints used by the PhishGuard Chrome extension.

The extension authenticates with the header  X-API-Key: pg_xxxxx  (keys are created in Settings).
Only a SHA-256 hash of each key is stored; the full key is shown to the user once.
"""
import hashlib
import secrets
from datetime import datetime

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.core.rate_limit import rate_limit
from app.database.models import ApiKey, User, utcnow
from app.database.session import get_db
from app.scanner.router import ScanIn, run_scan

router = APIRouter(tags=["browser extension"])
MAX_KEYS = 5


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


class KeyIn(BaseModel):
    name: str = Field("Chrome extension", min_length=1, max_length=60)


class KeyOut(BaseModel):
    id: int
    name: str
    prefix: str
    revoked: bool
    last_used_at: datetime | None
    created_at: datetime

    model_config = {"from_attributes": True}


@router.get("/api/keys", response_model=list[KeyOut])
def list_keys(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(select(ApiKey).where(ApiKey.user_id == user.id, ApiKey.revoked.is_(False))
                      .order_by(ApiKey.created_at.desc())).all()


@router.post("/api/keys", status_code=201, dependencies=[Depends(rate_limit(10, 60))])
def create_key(data: KeyIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    n = db.scalar(select(func.count()).select_from(ApiKey).where(ApiKey.user_id == user.id, ApiKey.revoked.is_(False)))
    if n >= MAX_KEYS:
        raise HTTPException(400, f"You can have at most {MAX_KEYS} active keys. Revoke one first.")
    key = "pg_" + secrets.token_urlsafe(32)
    row = ApiKey(user_id=user.id, name=data.name.strip(), prefix=key[:10], key_hash=_hash(key))
    db.add(row)
    db.commit()
    db.refresh(row)
    return {**KeyOut.model_validate(row).model_dump(), "key": key,
            "message": "Copy this key now - it will not be shown again."}


@router.delete("/api/keys/{key_id}")
def revoke_key(key_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.get(ApiKey, key_id)
    if not row or row.user_id != user.id:
        raise HTTPException(404, "Key not found")
    row.revoked = True
    db.commit()
    return {"message": "Key revoked."}


def user_from_api_key(x_api_key: str | None = Header(None), db: Session = Depends(get_db)) -> User:
    if not x_api_key:
        raise HTTPException(401, "Missing X-API-Key header")
    row = db.scalar(select(ApiKey).where(ApiKey.key_hash == _hash(x_api_key.strip()), ApiKey.revoked.is_(False)))
    user = db.get(User, row.user_id) if row else None
    if not user or not user.is_active or not user.is_verified:
        raise HTTPException(401, "Invalid or revoked API key")
    row.last_used_at = utcnow()
    db.commit()
    return user


@router.get("/api/ext/me")
def ext_me(user: User = Depends(user_from_api_key)):
    return {"full_name": user.full_name, "email": user.email}


@router.post("/api/ext/scan", dependencies=[Depends(rate_limit(60, 60))])
def ext_scan(data: ScanIn, bg: BackgroundTasks, user: User = Depends(user_from_api_key), db: Session = Depends(get_db)):
    scan = run_scan(db, user, data.url, bg, source="extension", fast_explain=True)
    ex = scan.explanation
    return {"id": scan.id, "url": scan.url, "prediction": scan.prediction, "risk_score": scan.risk_score,
            "risk_level": scan.risk_level, "confidence": scan.confidence, "summary": ex.get("summary"),
            "lookalike": ex.get("lookalike"), "top_reasons": ex.get("suspicious_indicators", [])[:4],
            "positives": ex.get("positive_indicators", [])[:3]}
