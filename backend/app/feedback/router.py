"""Users report wrong results ("this site is actually safe / actually phishing")."""
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.core.rate_limit import rate_limit
from app.database.models import Feedback, Scan, User
from app.database.session import get_db

router = APIRouter(prefix="/api/feedback", tags=["feedback"])


class FeedbackIn(BaseModel):
    scan_id: int
    correct_label: Literal["SAFE", "PHISHING"]
    comment: str = Field("", max_length=500)


class FeedbackOut(BaseModel):
    id: int
    scan_id: int | None
    url: str
    predicted: str
    correct_label: str
    comment: str
    status: str
    reviewed_at: datetime | None
    used_in_version: str | None
    created_at: datetime

    model_config = {"from_attributes": True}


@router.post("", response_model=FeedbackOut, status_code=201, dependencies=[Depends(rate_limit(20, 60))])
def submit(data: FeedbackIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    scan = db.get(Scan, data.scan_id)
    if not scan or scan.user_id != user.id:
        raise HTTPException(404, "Scan not found")
    if db.scalar(select(Feedback).where(Feedback.scan_id == scan.id, Feedback.user_id == user.id)):
        raise HTTPException(409, "You already reported this result.")
    if (scan.prediction == "PHISHING" and data.correct_label == "PHISHING") or \
       (scan.prediction == "SAFE" and data.correct_label == "SAFE"):
        raise HTTPException(400, "That is what the model already said - nothing to correct.")
    fb = Feedback(user_id=user.id, scan_id=scan.id, url=scan.url, predicted=scan.prediction,
                  correct_label=data.correct_label, comment=data.comment.strip())
    db.add(fb)
    db.commit()
    db.refresh(fb)
    return fb


@router.get("/mine", response_model=list[FeedbackOut])
def mine(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(select(Feedback).where(Feedback.user_id == user.id)
                      .order_by(Feedback.created_at.desc()).limit(100)).all()
