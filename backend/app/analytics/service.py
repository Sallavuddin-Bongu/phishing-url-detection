"""Aggregations for user analytics and the admin dashboard (portable: SQLite + PostgreSQL)."""
from collections import OrderedDict
from datetime import date, datetime, time, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.models import Scan, utcnow
from app.machine_learning.predictor import load_metrics

CATS = ("SAFE", "SUSPICIOUS", "PHISHING")
LEVELS = ("LOW", "MEDIUM", "HIGH", "CRITICAL")


def _empty() -> dict:
    return {"total": 0, "safe": 0, "suspicious": 0, "phishing": 0}


def _add(bucket: dict, pred: str) -> None:
    bucket["total"] += 1
    bucket[pred.lower()] += 1


def compute_analytics(db: Session, user_id: int | None, date_from: date | None, date_to: date | None) -> dict:
    today = utcnow().date()
    end = date_to or today
    start = date_from or (end - timedelta(days=29))
    if start > end:
        start, end = end, start
    q = select(Scan.created_at, Scan.prediction, Scan.risk_level, Scan.risk_score)
    if user_id is not None:
        q = q.where(Scan.user_id == user_id)
    q = q.where(Scan.created_at >= datetime.combine(start, time.min),
                Scan.created_at < datetime.combine(end + timedelta(days=1), time.min))
    rows = db.execute(q).all()

    totals = _empty()
    levels = {l: 0 for l in LEVELS}
    daily = OrderedDict((start + timedelta(days=i), _empty()) for i in range((end - start).days + 1))
    weekly: OrderedDict[str, dict] = OrderedDict()
    monthly: OrderedDict[str, dict] = OrderedDict()
    for d in daily:  # pre-fill so charts show empty periods too
        iso = d.isocalendar()
        weekly.setdefault(f"{iso.year}-W{iso.week:02d}", _empty())
        monthly.setdefault(d.strftime("%Y-%m"), _empty())
    risk_sum = 0.0
    for created, pred, level, score in rows:
        d = created.date()
        _add(totals, pred)
        levels[level] = levels.get(level, 0) + 1
        risk_sum += score
        _add(daily[d], pred)
        iso = d.isocalendar()
        _add(weekly[f"{iso.year}-W{iso.week:02d}"], pred)
        _add(monthly[d.strftime("%Y-%m")], pred)

    metrics = load_metrics()
    perf = [{"model": name, **{k: m[k] for k in ("accuracy", "precision", "recall", "f1", "roc_auc")}}
            for name, m in metrics.get("models", {}).items()]
    return {
        "date_from": start.isoformat(), "date_to": end.isoformat(),
        "totals": {**totals, "avg_risk_score": round(risk_sum / totals["total"], 1) if totals["total"] else 0},
        "distribution": [{"name": c, "value": totals[c.lower()]} for c in CATS],
        "risk_levels": [{"name": l, "value": levels[l]} for l in LEVELS],
        "daily": [{"date": d.isoformat(), **v} for d, v in daily.items()],
        "weekly": [{"week": k, **v} for k, v in weekly.items()],
        "monthly": [{"month": k, **v} for k, v in monthly.items()],
        "model_performance": perf,
        "selected_model": metrics.get("selected_model"),
        "model_trained_at": metrics.get("trained_at"),
        "feature_importances": metrics.get("feature_importances", [])[:10],
    }


def all_time_totals(db: Session, user_id: int | None) -> dict:
    q = select(Scan.prediction)
    if user_id is not None:
        q = q.where(Scan.user_id == user_id)
    t = _empty()
    for (p,) in db.execute(q):
        _add(t, p)
    return t
