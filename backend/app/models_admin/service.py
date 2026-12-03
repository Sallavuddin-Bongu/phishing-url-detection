"""Model version management + background retraining with accepted user feedback."""
from __future__ import annotations

import glob
import json
import logging
import threading
import traceback
from datetime import datetime
from pathlib import Path

import pandas as pd
from sqlalchemy import func, select, update

from app.config import settings
from app.database.models import Feedback, ModelVersion, utcnow
from app.database.session import SessionLocal
from app.machine_learning.predictor import predictor

log = logging.getLogger("retrain")

_state_lock = threading.Lock()
STATE: dict = {"running": False, "log": [], "started_at": None, "finished_at": None, "error": None,
               "version": None, "started_by": None}


def _metrics_for(path: Path) -> dict:
    mp = settings.METRICS_PATH if path == settings.MODEL_PATH else path.with_name(path.stem + "_metrics.json")
    try:
        return json.loads(mp.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def sync_versions() -> None:
    """At startup: register the shipped model as v1 and load whichever version is marked active."""
    with SessionLocal() as db:
        if not db.scalar(select(func.count()).select_from(ModelVersion)):
            if settings.MODEL_PATH.exists():
                m = _metrics_for(settings.MODEL_PATH)
                db.add(ModelVersion(version="v1", model_name=m.get("selected_model", "unknown"),
                                    file_path=str(settings.MODEL_PATH), metrics=m, rows_used=m.get("rows_used", 0),
                                    is_active=True, trained_by="initial training script",
                                    notes="Model shipped with the project"))
                db.commit()
            return
        active = db.scalar(select(ModelVersion).where(ModelVersion.is_active.is_(True)))
        if active and Path(active.file_path).exists() and Path(active.file_path) != predictor.model_path:
            predictor.reload(Path(active.file_path))


def activate(db, version_id: int) -> ModelVersion:
    v = db.get(ModelVersion, version_id)
    if not v:
        raise LookupError("Version not found")
    path = Path(v.file_path)
    if not path.exists():
        raise FileNotFoundError(f"Model file missing: {path.name}")
    predictor.reload(path)  # raises if the file is invalid -> nothing changes in the DB
    db.execute(update(ModelVersion).values(is_active=False))
    v.is_active = True
    db.commit()
    return v


def dataset_files() -> list[str]:
    return sorted(glob.glob(str(settings.DATASET_DIR / "*.csv")))


def _log(msg: str) -> None:
    with _state_lock:
        STATE["log"].append(f"{datetime.now():%H:%M:%S}  {msg}")
    log.info(msg)


def start_retraining(admin_email: str, sample: int = 0) -> None:
    with _state_lock:
        if STATE["running"]:
            raise RuntimeError("A training job is already running.")
        if not dataset_files():
            raise FileNotFoundError("No dataset found on the server. Run: python dataset/download_dataset.py")
        STATE.update(running=True, log=[], started_at=utcnow().isoformat(), finished_at=None, error=None,
                     version=None, started_by=admin_email)
    threading.Thread(target=_job, args=(admin_email, sample), daemon=True).start()


def _job(admin_email: str, sample: int) -> None:
    from app.machine_learning.train import save, train_models  # heavy imports only when training
    try:
        with SessionLocal() as db:
            fb = db.scalars(select(Feedback).where(Feedback.status == "accepted")).all()
            extra = pd.DataFrame([{"url": f.url, "label": 1 if f.correct_label == "PHISHING" else 0} for f in fb])
            n = db.scalar(select(func.count()).select_from(ModelVersion)) or 0
            version = f"v{n + 1}"
        _log(f"Training {version} (sample={sample or 'all rows'}) with {len(extra)} accepted feedback item(s)")
        bundle, meta = train_models(dataset_files(), extra=extra if len(extra) else None, sample=sample, log=_log)
        path = Path(save(bundle, meta, str(settings.MODEL_VERSIONS_DIR), version=version))
        with SessionLocal() as db:
            db.add(ModelVersion(version=version, model_name=meta["selected_model"], file_path=str(path),
                                metrics=meta, rows_used=meta["rows_used"], feedback_used=len(extra),
                                is_active=False, trained_by=admin_email,
                                notes=f"Retrained from admin panel{' (sample ' + str(sample) + ')' if sample else ''}"))
            if len(extra):
                db.execute(update(Feedback).where(Feedback.id.in_([f.id for f in fb])).values(used_in_version=version))
            db.commit()
        _log(f"Saved {version}. Review its metrics and click 'Activate' to start using it.")
        with _state_lock:
            STATE["version"] = version
    except Exception as exc:  # report to the admin UI
        traceback.print_exc()
        with _state_lock:
            STATE["error"] = f"{type(exc).__name__}: {exc}"
        _log(f"FAILED: {exc}")
    finally:
        with _state_lock:
            STATE["running"] = False
            STATE["finished_at"] = utcnow().isoformat()


def status() -> dict:
    with _state_lock:
        return {**STATE, "log": list(STATE["log"][-200:])}
