"""Administrator API. Every route depends on require_admin (role checked in DB on each request)."""
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from app.analytics.service import CATS, all_time_totals, compute_analytics
from app.auth.schemas import UserOut
from app.core.deps import require_admin
from app.database.models import AdminLog, RefreshToken, Scan, User, utcnow
from app.database.session import get_db
from app.scanner.router import Prediction, RiskLevel, ScanOut, filtered_scans

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])


class UserPatch(BaseModel):
    is_active: bool | None = None
    role: Literal["user", "admin"] | None = None


def log_action(db: Session, admin: User, action: str, target: str = "", details: str = "") -> None:
    db.add(AdminLog(admin_id=admin.id, admin_email=admin.email, action=action, target=target, details=details))


def _admin_count(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(User).where(User.role == "admin", User.is_active.is_(True)))


def _scan_out(scan: Scan, email: str) -> dict:
    return {**ScanOut.model_validate(scan).model_dump(), "user_email": email}


@router.get("/dashboard")
def admin_dashboard(db: Session = Depends(get_db)):
    totals = all_time_totals(db, None)
    week_ago = utcnow() - timedelta(days=7)
    a = compute_analytics(db, None, None, None)
    recent_phish = db.execute(select(Scan, User.email).join(User).where(Scan.prediction == "PHISHING")
                              .order_by(Scan.created_at.desc()).limit(8)).all()
    return {
        "total_users": db.scalar(select(func.count()).select_from(User)),
        "active_users": db.scalar(select(func.count()).select_from(User).where(User.is_active.is_(True))),
        "verified_users": db.scalar(select(func.count()).select_from(User).where(User.is_verified.is_(True))),
        "admins": db.scalar(select(func.count()).select_from(User).where(User.role == "admin")),
        "new_users_7d": db.scalar(select(func.count()).select_from(User).where(User.created_at >= week_ago)),
        "scans_7d": db.scalar(select(func.count()).select_from(Scan).where(Scan.created_at >= week_ago)),
        "totals": totals,
        "distribution": [{"name": c, "value": totals[c.lower()]} for c in CATS],
        "daily": a["daily"],
        "recent_phishing": [_scan_out(s, e) for s, e in recent_phish],
    }


@router.get("/analytics")
def admin_analytics(date_from: date | None = None, date_to: date | None = None, db: Session = Depends(get_db)):
    return compute_analytics(db, None, date_from, date_to)


@router.get("/users")
def list_users(search: str | None = None, role: Literal["user", "admin"] | None = None,
               status: Literal["active", "inactive", "unverified"] | None = None,
               page: int = Query(1, ge=1), page_size: int = Query(10, ge=1, le=100), db: Session = Depends(get_db)):
    q = select(User)
    if search:
        s = f"%{search.strip()[:100]}%"
        q = q.where(or_(User.email.ilike(s), User.full_name.ilike(s)))
    if role:
        q = q.where(User.role == role)
    if status == "active":
        q = q.where(User.is_active.is_(True))
    elif status == "inactive":
        q = q.where(User.is_active.is_(False))
    elif status == "unverified":
        q = q.where(User.is_verified.is_(False))
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    users = db.scalars(q.order_by(User.created_at.desc()).offset((page - 1) * page_size).limit(page_size)).all()
    counts = dict(db.execute(select(Scan.user_id, func.count()).where(Scan.user_id.in_([u.id for u in users]))
                             .group_by(Scan.user_id)).all()) if users else {}
    return {"items": [{**UserOut.model_validate(u).model_dump(), "scan_count": counts.get(u.id, 0)} for u in users],
            "total": total, "page": page, "page_size": page_size}


def _get_user(db: Session, user_id: int) -> User:
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    return u


@router.get("/users/{user_id}")
def user_detail(user_id: int, db: Session = Depends(get_db)):
    u = _get_user(db, user_id)
    recent = db.scalars(select(Scan).where(Scan.user_id == u.id).order_by(Scan.created_at.desc()).limit(10)).all()
    return {"user": UserOut.model_validate(u).model_dump(), "totals": all_time_totals(db, u.id),
            "recent_scans": [ScanOut.model_validate(s).model_dump() for s in recent]}


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(user_id: int, data: UserPatch, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = _get_user(db, user_id)
    if u.id == admin.id and (data.is_active is False or data.role == "user"):
        raise HTTPException(400, "You cannot deactivate or demote your own account.")
    if u.role == "admin" and (data.role == "user" or data.is_active is False) and _admin_count(db) <= 1:
        raise HTTPException(400, "Cannot remove the last active administrator.")
    changes = []
    if data.is_active is not None and data.is_active != u.is_active:
        u.is_active = data.is_active
        changes.append(f"is_active={data.is_active}")
        if not data.is_active:  # end their sessions
            db.execute(update(RefreshToken).where(RefreshToken.user_id == u.id).values(revoked=True))
    if data.role and data.role != u.role:
        changes.append(f"role {u.role}->{data.role}")
        u.role = data.role
    if changes:
        log_action(db, admin, "update_user", u.email, ", ".join(changes))
    db.commit()
    return u


@router.delete("/users/{user_id}")
def delete_user(user_id: int, confirm_email: str = Query(..., description="Must equal the user's email"),
                admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = _get_user(db, user_id)
    if u.id == admin.id:
        raise HTTPException(400, "You cannot delete your own account.")
    if confirm_email.strip().lower() != u.email:
        raise HTTPException(400, "Confirmation email does not match. User not deleted.")
    if u.role == "admin" and _admin_count(db) <= 1:
        raise HTTPException(400, "Cannot delete the last administrator.")
    email = u.email
    db.delete(u)
    log_action(db, admin, "delete_user", email, "user and their scan history deleted")
    db.commit()
    return {"message": f"User {email} deleted."}


@router.get("/scans")
def all_scans(search: str | None = None, user_email: str | None = None, prediction: Prediction | None = None,
              risk_level: RiskLevel | None = None, date_from: date | None = None, date_to: date | None = None,
              sort: Literal["created_at", "risk_score", "confidence", "url"] = "created_at",
              order: Literal["asc", "desc"] = "desc", page: int = Query(1, ge=1),
              page_size: int = Query(15, ge=1, le=100), db: Session = Depends(get_db)):
    q = filtered_scans(select(Scan, User.email).join(User), search, prediction, risk_level, date_from, date_to)
    if user_email:
        q = q.where(User.email.ilike(f"%{user_email.strip()[:100]}%"))
    col = {"created_at": Scan.created_at, "risk_score": Scan.risk_score,
           "confidence": Scan.confidence, "url": Scan.url}[sort]
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.execute(q.order_by(col.desc() if order == "desc" else col.asc(), Scan.id.desc())
                      .offset((page - 1) * page_size).limit(page_size)).all()
    return {"items": [_scan_out(s, e) for s, e in rows], "total": total, "page": page, "page_size": page_size}


@router.get("/logs")
def admin_logs(page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100), db: Session = Depends(get_db)):
    total = db.scalar(select(func.count()).select_from(AdminLog))
    rows = db.scalars(select(AdminLog).order_by(AdminLog.created_at.desc(), AdminLog.id.desc())
                      .offset((page - 1) * page_size).limit(page_size)).all()
    return {"items": [{"id": r.id, "admin_email": r.admin_email, "action": r.action, "target": r.target,
                       "details": r.details, "created_at": r.created_at} for r in rows],
            "total": total, "page": page, "page_size": page_size}
