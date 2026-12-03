"""Admin: user feedback review queue, model versions, retraining."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.admin.router import log_action
from app.core.deps import require_admin
from app.database.models import Feedback, ModelVersion, User, utcnow
from app.database.session import get_db
from app.feedback.router import FeedbackOut
from app.machine_learning.predictor import load_metrics, predictor
from app.models_admin import service

router = APIRouter(prefix="/api/admin", tags=["admin: model & feedback"], dependencies=[Depends(require_admin)])


class ReviewIn(BaseModel):
    status: Literal["accepted", "rejected", "pending"]


class RetrainIn(BaseModel):
    sample: int = Field(0, ge=0, le=2_000_000, description="0 = use all rows; e.g. 100000 for a faster run")


@router.get("/feedback")
def list_feedback(status: Literal["pending", "accepted", "rejected"] | None = None,
                  page: int = Query(1, ge=1), page_size: int = Query(15, ge=1, le=100), db: Session = Depends(get_db)):
    q = select(Feedback, User.email).join(User, User.id == Feedback.user_id)
    if status:
        q = q.where(Feedback.status == status)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.execute(q.order_by(Feedback.created_at.desc(), Feedback.id.desc())
                      .offset((page - 1) * page_size).limit(page_size)).all()
    counts = dict(db.execute(select(Feedback.status, func.count()).group_by(Feedback.status)).all())
    return {"items": [{**FeedbackOut.model_validate(f).model_dump(), "user_email": e} for f, e in rows],
            "total": total, "page": page, "page_size": page_size,
            "counts": {k: counts.get(k, 0) for k in ("pending", "accepted", "rejected")}}


@router.patch("/feedback/{fid}")
def review_feedback(fid: int, data: ReviewIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    f = db.get(Feedback, fid)
    if not f:
        raise HTTPException(404, "Feedback not found")
    f.status, f.reviewed_by, f.reviewed_at = data.status, admin.email, utcnow()
    log_action(db, admin, f"feedback_{data.status}", f.url[:255], f"user says {f.correct_label}, model said {f.predicted}")
    db.commit()
    return FeedbackOut.model_validate(f)


def _version_out(v: ModelVersion) -> dict:
    m = v.metrics.get("models", {}).get(v.model_name, {})
    return {"id": v.id, "version": v.version, "model_name": v.model_name, "is_active": v.is_active,
            "rows_used": v.rows_used, "feedback_used": v.feedback_used, "trained_by": v.trained_by,
            "notes": v.notes, "created_at": v.created_at,
            "metrics": {k: m.get(k) for k in ("accuracy", "precision", "recall", "f1", "roc_auc")}}


@router.get("/models")
def list_models(db: Session = Depends(get_db)):
    versions = db.scalars(select(ModelVersion).order_by(ModelVersion.id.desc())).all()
    return {"versions": [_version_out(v) for v in versions], "training": service.status(),
            "dataset_available": bool(service.dataset_files()),
            "accepted_feedback_unused": db.scalar(select(func.count()).select_from(Feedback).where(
                Feedback.status == "accepted", Feedback.used_in_version.is_(None))),
            "active_metrics": load_metrics()}


@router.post("/models/retrain", status_code=202)
def retrain(data: RetrainIn, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    try:
        service.start_retraining(admin.email, data.sample)
    except RuntimeError as e:
        raise HTTPException(409, str(e))
    except FileNotFoundError as e:
        raise HTTPException(400, str(e))
    log_action(db, admin, "retrain_model", "", f"sample={data.sample or 'all'}")
    db.commit()
    return {"message": "Training started. This can take a few minutes.", "training": service.status()}


@router.get("/models/status")
def training_status():
    return service.status()


@router.post("/models/{version_id}/activate")
def activate_model(version_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    try:
        v = service.activate(db, version_id)
    except LookupError as e:
        raise HTTPException(404, str(e))
    except Exception as e:  # missing/invalid file: keep the current model
        raise HTTPException(400, f"Could not activate: {e}")
    log_action(db, admin, "activate_model", v.version, v.model_name)
    db.commit()
    return {"message": f"{v.version} ({v.model_name}) is now active.", "active": predictor.version or v.version}
