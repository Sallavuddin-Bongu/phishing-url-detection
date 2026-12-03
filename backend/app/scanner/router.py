from datetime import date, datetime, time, timedelta
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.core.email import send_notice
from app.core.rate_limit import rate_limit
from app.database.models import Scan, User
from app.database.session import get_db
from app.machine_learning.message import MAX_MESSAGE_CHARS, analyse_text, extract_urls
from app.machine_learning.predictor import ModelNotAvailable, predictor
from app.scanner.validation import validate_url

router = APIRouter(prefix="/api", tags=["scanner"])

Prediction = Literal["SAFE", "SUSPICIOUS", "PHISHING"]
RiskLevel = Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]


class ScanIn(BaseModel):
    url: str = Field(max_length=4096)


class ScanOut(BaseModel):
    id: int
    url: str
    prediction: str
    confidence: float
    risk_score: float
    risk_level: str
    model_name: str
    features: dict
    explanation: dict
    created_at: datetime
    user_email: str | None = None

    model_config = {"from_attributes": True}


class ScanPage(BaseModel):
    items: list[ScanOut]
    total: int
    page: int
    page_size: int


def filtered_scans(q, search: str | None, prediction: str | None, risk_level: str | None,
                   date_from: date | None, date_to: date | None):
    if search:
        q = q.where(Scan.url.ilike(f"%{search.strip()[:200]}%"))  # bound parameter -> no SQL injection
    if prediction:
        q = q.where(Scan.prediction == prediction)
    if risk_level:
        q = q.where(Scan.risk_level == risk_level)
    if date_from:
        q = q.where(Scan.created_at >= datetime.combine(date_from, time.min))
    if date_to:
        q = q.where(Scan.created_at < datetime.combine(date_to + timedelta(days=1), time.min))
    return q


def paginate(db: Session, q, sort: str, order: str, page: int, page_size: int) -> dict:
    col = {"created_at": Scan.created_at, "risk_score": Scan.risk_score,
           "confidence": Scan.confidence, "url": Scan.url}[sort]
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.scalars(q.order_by(col.desc() if order == "desc" else col.asc(), Scan.id.desc())
                      .offset((page - 1) * page_size).limit(page_size)).all()
    return {"items": rows, "total": total, "page": page, "page_size": page_size}


def run_scan(db: Session, user: User, raw_url: str, bg: BackgroundTasks | None, source: str = "web",
             fast_explain: bool = False) -> Scan:
    """Validate -> predict -> save. Shared by the web scanner, message scanner and browser extension."""
    url = validate_url(raw_url)
    try:
        result = predictor.predict(url, fast_explain=fast_explain)
    except ModelNotAvailable as e:
        raise HTTPException(503, str(e))
    scan = Scan(user_id=user.id, url=url, prediction=result["prediction"], confidence=result["confidence"],
                risk_score=result["risk_score"], risk_level=result["risk_level"],
                model_name=result["model_name"], features=result["features"],
                explanation={**result["explanation"], "phishing_probability": result["phishing_probability"],
                             "source": source})
    db.add(scan)
    db.commit()
    db.refresh(scan)
    if bg and scan.prediction == "PHISHING" and user.notify_phishing_alerts:
        bg.add_task(send_notice, user.email, "Phishing URL detected",
                    f"A URL you scanned was classified as PHISHING (risk {scan.risk_score:.0f}/100): "
                    f"{url[:200]}. Do not open it or enter any personal details.")
    return scan


@router.post("/scan", response_model=ScanOut, dependencies=[Depends(rate_limit(30, 60))])
def scan_url(data: ScanIn, bg: BackgroundTasks, user: User = Depends(get_current_user),
             db: Session = Depends(get_db)):
    return run_scan(db, user, data.url, bg)


class MessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARS)


@router.post("/scan/message", dependencies=[Depends(rate_limit(10, 60))])
def scan_message(data: MessageIn, bg: BackgroundTasks, user: User = Depends(get_current_user),
                 db: Session = Depends(get_db)):
    """Analyse an email/SMS/WhatsApp message: scam wording + every link inside it."""
    text = data.text.strip()
    if not text:
        raise HTTPException(422, "Please paste a message.")
    text_result = analyse_text(text)
    scans, skipped = [], []
    for raw in extract_urls(text):
        try:
            scans.append(run_scan(db, user, raw, bg, source="message", fast_explain=True))
        except HTTPException as e:
            if e.status_code == 503:
                raise
            skipped.append({"url": raw, "reason": e.detail})
    url_max = max((s.risk_score for s in scans), default=0.0)
    overall = max(url_max, text_result["risk_score"])
    verdict = "DANGEROUS" if overall >= 70 else "SUSPICIOUS" if overall >= 40 else "LIKELY SAFE"
    worst = max(scans, key=lambda s: s.risk_score, default=None)
    parts = [f"The wording looks {text_result['label'].lower()} ({text_result['risk_score']:.0f}/100)."]
    if scans:
        n_bad = sum(s.prediction != "SAFE" for s in scans)
        parts.append(f"{len(scans)} link(s) found, {n_bad} flagged" + (f"; riskiest: {worst.url}." if n_bad else "."))
    else:
        parts.append("No links found in the message.")
    return {"verdict": verdict, "risk_score": round(overall, 1), "summary": " ".join(parts),
            "text_analysis": text_result, "urls": [ScanOut.model_validate(s).model_dump() for s in scans],
            "skipped_urls": skipped,
            "disclaimer": "Automated estimate. Never share OTPs, PINs or passwords with anyone, whatever a message says."}


@router.get("/history", response_model=ScanPage)
def history(search: str | None = None, prediction: Prediction | None = None, risk_level: RiskLevel | None = None,
            date_from: date | None = None, date_to: date | None = None,
            sort: Literal["created_at", "risk_score", "confidence", "url"] = "created_at",
            order: Literal["asc", "desc"] = "desc", page: int = Query(1, ge=1),
            page_size: int = Query(10, ge=1, le=100),
            user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = filtered_scans(select(Scan).where(Scan.user_id == user.id), search, prediction, risk_level, date_from, date_to)
    return paginate(db, q, sort, order, page, page_size)


def _own_scan(db: Session, scan_id: int, user: User) -> Scan:
    scan = db.get(Scan, scan_id)
    if not scan or scan.user_id != user.id:  # 404 (not 403) so IDs of others' scans aren't revealed
        raise HTTPException(404, "Scan not found")
    return scan


@router.get("/history/{scan_id}", response_model=ScanOut)
def scan_detail(scan_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _own_scan(db, scan_id, user)


@router.delete("/history/{scan_id}")
def delete_scan(scan_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.delete(_own_scan(db, scan_id, user))
    db.commit()
    return {"message": "Scan deleted."}


@router.delete("/history")
def clear_history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    n = db.execute(delete(Scan).where(Scan.user_id == user.id)).rowcount
    db.commit()
    return {"message": f"Deleted {n} scan(s).", "deleted": n}
