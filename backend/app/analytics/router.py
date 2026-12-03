from datetime import date

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.analytics.service import CATS, LEVELS, all_time_totals, compute_analytics
from app.core.deps import get_current_user
from app.database.models import Scan, User
from app.database.session import get_db
from app.machine_learning.predictor import load_metrics
from app.scanner.router import ScanOut

router = APIRouter(prefix="/api", tags=["analytics"])


@router.get("/analytics")
def analytics(date_from: date | None = None, date_to: date | None = None,
              user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return compute_analytics(db, user.id, date_from, date_to)


@router.get("/dashboard")
def dashboard(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    recent = db.scalars(select(Scan).where(Scan.user_id == user.id)
                        .order_by(Scan.created_at.desc(), Scan.id.desc()).limit(5)).all()
    a = compute_analytics(db, user.id, None, None)
    totals = all_time_totals(db, user.id)
    levels = dict(db.execute(select(Scan.risk_level, func.count()).where(Scan.user_id == user.id)
                             .group_by(Scan.risk_level)).all())
    return {"totals": totals,
            "recent": [ScanOut.model_validate(s).model_dump() for s in recent],
            "daily": a["daily"][-14:],
            "distribution": [{"name": c, "value": totals[c.lower()]} for c in CATS],
            "risk_levels": [{"name": l, "value": levels.get(l, 0)} for l in LEVELS]}


@router.get("/model-info")
def model_info(user: User = Depends(get_current_user)):
    return load_metrics()
