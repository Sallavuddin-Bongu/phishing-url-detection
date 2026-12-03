"""Train, compare and save the phishing URL models.

Usage (from the backend/ folder):
    python -m app.machine_learning.train                       # uses ../dataset/*.csv
    python -m app.machine_learning.train --data ../dataset/phishing_site_urls.csv
    python -m app.machine_learning.train --sample 100000       # faster run

Supported CSV layouts (auto-detected):
  * url,label            label in {good,bad}         (faizann24 GitHub dataset)
  * URL,Label            Label in {good,bad}         (Kaggle "Phishing Site URLs")
  * url,type             type in {benign,phishing,malware,defacement} (Kaggle "Malicious URLs")
  * url,status / url,result  with 0/1 or legitimate/phishing
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import time
from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, confusion_matrix, f1_score, precision_score,
                             recall_score, roc_auc_score)
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier

from .features import FEATURE_NAMES, extract_features, normalize_url, registered_domain

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
DEFAULT_OUT = os.path.join(ROOT, "trained_model")

POSITIVE = {"bad", "phishing", "malicious", "malware", "defacement", "1", "phish", "spam"}
NEGATIVE = {"good", "benign", "legitimate", "safe", "0", "legit"}


def load_dataset(paths: list[str]) -> pd.DataFrame:
    frames = []
    for p in paths:
        df = pd.read_csv(p, low_memory=False, encoding_errors="replace")
        cols = {c.lower().strip(): c for c in df.columns}
        url_col = next((cols[c] for c in ("url", "urls", "domain") if c in cols), None)
        lab_col = next((cols[c] for c in ("label", "type", "status", "result", "class") if c in cols), None)
        if not url_col or not lab_col:
            print(f"  skip {p}: needs url + label/type/status column")
            continue
        sub = pd.DataFrame({"url": df[url_col].astype(str), "raw": df[lab_col].astype(str).str.lower().str.strip()})
        sub["label"] = np.where(sub.raw.isin(POSITIVE), 1, np.where(sub.raw.isin(NEGATIVE), 0, -1))
        sub = sub[sub.label >= 0][["url", "label"]]
        print(f"  loaded {p}: {len(sub):,} rows")
        frames.append(sub)
    if not frames:
        raise SystemExit("No usable dataset found. See dataset/README.md for download instructions.")
    return pd.concat(frames, ignore_index=True)


def clean(df: pd.DataFrame) -> pd.DataFrame:
    n0 = len(df)
    df = df.dropna(subset=["url", "label"])
    df["url"] = df.url.str.strip()
    df = df[(df.url.str.len() > 3) & (df.url.str.len() < 2048) & (df.url.str.lower() != "nan")]
    df["norm"] = df.url.map(normalize_url).str.lower()
    # drop URLs that appear with BOTH labels (ambiguous), then exact duplicates
    conflict = df.groupby("norm").label.nunique()
    df = df[~df.norm.isin(conflict[conflict > 1].index)]
    df = df.drop_duplicates(subset="norm")
    print(f"  cleaning: {n0:,} -> {len(df):,} rows (removed missing, duplicates, conflicting labels)")
    return df.reset_index(drop=True)


def evaluate(model, X, y) -> dict:
    proba = model.predict_proba(X)[:, 1]
    pred = (proba >= 0.5).astype(int)
    return {
        "accuracy": round(accuracy_score(y, pred), 4),
        "precision": round(precision_score(y, pred, zero_division=0), 4),
        "recall": round(recall_score(y, pred, zero_division=0), 4),
        "f1": round(f1_score(y, pred, zero_division=0), 4),
        "roc_auc": round(roc_auc_score(y, proba), 4),
        "confusion_matrix": confusion_matrix(y, pred).tolist(),  # [[TN, FP], [FN, TP]]
    }


def train_models(paths: list[str], extra: pd.DataFrame | None = None, sample: int = 0, seed: int = 42,
                 log=print, trees: int = 120, depth: int = 22) -> tuple[dict, dict]:
    """Full pipeline. `extra` = admin-accepted user feedback (url,label) which overrides dataset labels.
    Returns (bundle_to_save, metadata)."""
    log("1) Loading dataset")
    df = load_dataset(paths)
    n_feedback = 0
    if extra is not None and len(extra):
        extra = extra[["url", "label"]].copy()
        n_feedback = len(extra)
        fb_norm = set(extra.url.map(normalize_url).str.lower())
        df = df[~df.url.map(normalize_url).str.lower().isin(fb_norm)]  # feedback wins over old labels
        # feedback rows are repeated so a handful of corrections actually influence the model
        df = pd.concat([df] + [extra] * 5, ignore_index=True)
        log(f"  + {n_feedback} accepted user feedback correction(s)")
    df = clean(df) if extra is None else _clean_keep_feedback(df)
    if sample and len(df) > sample:
        df = df.sample(sample, random_state=seed).reset_index(drop=True)
    y_counts = df.label.value_counts().to_dict()
    log(f"  class balance: {y_counts} (1 = phishing/malicious)")

    log("2) Extracting features")
    t = time.time()
    X = pd.DataFrame([extract_features(u) for u in df.url], columns=FEATURE_NAMES)
    X = X.replace([np.inf, -np.inf], np.nan).fillna(0)  # missing-value handling
    y = df.label.values
    groups = df.url.map(registered_domain).values
    log(f"  {X.shape[1]} features x {len(X):,} rows in {time.time() - t:.1f}s")

    log("3) Domain-aware train/test split (no domain appears in both sets -> no leakage)")
    gss = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=seed)
    tr, te = next(gss.split(X, y, groups))
    Xtr, Xte, ytr, yte = X.iloc[tr], X.iloc[te], y[tr], y[te]
    log(f"  train {len(tr):,} | test {len(te):,} | shared domains: {len(set(groups[tr]) & set(groups[te]))}")

    candidates = {
        "Random Forest": RandomForestClassifier(n_estimators=trees, max_depth=depth, min_samples_leaf=3,
                                                class_weight="balanced", n_jobs=-1, random_state=seed),
        "Decision Tree": DecisionTreeClassifier(max_depth=16, min_samples_leaf=5,
                                                class_weight="balanced", random_state=seed),
        "Logistic Regression": make_pipeline(StandardScaler(), LogisticRegression(
            max_iter=2000, class_weight="balanced")),
    }
    results, fitted = {}, {}
    log("4) Training and evaluating")
    for name, model in candidates.items():
        t = time.time()
        model.fit(Xtr, ytr)
        m = evaluate(model, Xte, yte)
        m["train_seconds"] = round(time.time() - t, 1)
        results[name], fitted[name] = m, model
        log(f"  {name:20s} acc={m['accuracy']:.4f} prec={m['precision']:.4f} "
            f"rec={m['recall']:.4f} f1={m['f1']:.4f} auc={m['roc_auc']:.4f}")

    best = max(results, key=lambda k: (results[k]["f1"], results[k]["roc_auc"]))
    model = fitted[best]
    log(f"5) Selected model: {best} (highest F1 on held-out domains)")
    if hasattr(model, "feature_importances_"):
        imp = model.feature_importances_
    else:
        imp = np.abs(model[-1].coef_[0])
        imp = imp / imp.sum()
    importances = sorted(zip(FEATURE_NAMES, map(float, imp)), key=lambda x: -x[1])
    trained_at = datetime.now(timezone.utc).isoformat()
    bundle = {"model": model, "model_name": best, "feature_names": FEATURE_NAMES,
              "trained_at": trained_at, "thresholds": {"suspicious": 0.40, "phishing": 0.70}}
    meta = {"selected_model": best, "trained_at": trained_at, "dataset_files": [os.path.basename(p) for p in paths],
            "rows_used": int(len(df)), "train_rows": int(len(tr)), "test_rows": int(len(te)),
            "feedback_rows": n_feedback, "split": "GroupShuffleSplit by registered domain (80/20)",
            "class_balance": {"legitimate": int((y == 0).sum()), "phishing": int((y == 1).sum())},
            "models": results, "feature_importances": [{"feature": f, "importance": round(v, 4)} for f, v in importances]}
    return bundle, meta


def _clean_keep_feedback(df: pd.DataFrame) -> pd.DataFrame:
    """Like clean(), but keeps the repeated feedback rows (only exact dataset duplicates are dropped)."""
    df = df.dropna(subset=["url", "label"])
    df["url"] = df.url.astype(str).str.strip()
    df = df[(df.url.str.len() > 3) & (df.url.str.len() < 2048)]
    return df.reset_index(drop=True)


def dataset_paths() -> list[str]:
    return sorted(glob.glob(os.path.join(ROOT, "dataset", "*.csv")))


def save(bundle: dict, meta: dict, out_dir: str, version: str | None = None) -> str:
    os.makedirs(out_dir, exist_ok=True)
    name = f"phishing_model_{version}.joblib" if version else "phishing_model.joblib"
    if version:
        bundle = {**bundle, "version": version}
        meta = {**meta, "version": version}
    joblib.dump(bundle, os.path.join(out_dir, name), compress=3)
    with open(os.path.join(out_dir, name.replace(".joblib", "_metrics.json") if version else "metrics.json"), "w") as fh:
        json.dump(meta, fh, indent=2)
    return os.path.join(out_dir, name)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", nargs="*", help="CSV file(s); default: dataset/*.csv")
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--sample", type=int, default=0, help="optional row limit for quick runs")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--trees", type=int, default=120, help="Random Forest size (use ~40 for a small server)")
    ap.add_argument("--depth", type=int, default=22, help="Random Forest max depth (use ~14 for a small server)")
    args = ap.parse_args()
    bundle, meta = train_models(args.data or dataset_paths(), sample=args.sample, seed=args.seed,
                                trees=args.trees, depth=args.depth)
    save(bundle, meta, args.out)
    print(f"6) Saved model + metrics to {args.out}")


if __name__ == "__main__":
    main()
