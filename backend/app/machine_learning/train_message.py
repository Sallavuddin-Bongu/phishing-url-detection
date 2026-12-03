"""Train the message / SMS scam text classifier.

    python -m app.machine_learning.train_message          (from backend/)

Data: UCI SMS Spam Collection (dataset/sms_spam.tsv, label<TAB>text, ham/spam).
Model: TF-IDF (word 1-2 grams + character 3-5 grams) + Logistic Regression.
"""
import json
import os
from datetime import datetime, timezone

import joblib
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import FeatureUnion, make_pipeline

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))


def main() -> None:
    path = os.path.join(ROOT, "dataset", "sms_spam.tsv")
    if not os.path.exists(path):
        raise SystemExit("dataset/sms_spam.tsv missing - run: python dataset/download_dataset.py")
    df = pd.read_csv(path, sep="\t", header=None, names=["label", "text"], quoting=3)
    df = df.dropna().drop_duplicates(subset="text")
    df["y"] = (df.label.str.strip().str.lower() == "spam").astype(int)
    print(f"{len(df):,} messages after de-duplication, {df.y.sum():,} scam/spam")
    Xtr, Xte, ytr, yte = train_test_split(df.text, df.y, test_size=0.2, stratify=df.y, random_state=42)
    model = make_pipeline(
        FeatureUnion([
            ("words", TfidfVectorizer(ngram_range=(1, 2), min_df=2, sublinear_tf=True, lowercase=True)),
            ("chars", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=3, sublinear_tf=True)),
        ]),
        LogisticRegression(max_iter=3000, class_weight="balanced", C=8),
    )
    model.fit(Xtr, ytr)
    p = model.predict_proba(Xte)[:, 1]
    pred = (p >= 0.5).astype(int)
    m = {"accuracy": round(accuracy_score(yte, pred), 4), "precision": round(precision_score(yte, pred), 4),
         "recall": round(recall_score(yte, pred), 4), "f1": round(f1_score(yte, pred), 4),
         "roc_auc": round(roc_auc_score(yte, p), 4), "confusion_matrix": confusion_matrix(yte, pred).tolist()}
    print(m)
    out = os.path.join(ROOT, "trained_model")
    os.makedirs(out, exist_ok=True)
    meta = {"model_name": "TF-IDF + Logistic Regression", "dataset": "UCI SMS Spam Collection",
            "rows": int(len(df)), "trained_at": datetime.now(timezone.utc).isoformat(), "metrics": m}
    joblib.dump({"model": model, **meta}, os.path.join(out, "message_model.joblib"), compress=3)
    with open(os.path.join(out, "message_metrics.json"), "w") as fh:
        json.dump(meta, fh, indent=2)
    print("saved trained_model/message_model.joblib")


if __name__ == "__main__":
    main()
