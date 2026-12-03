"""Loads the trained model once and turns a URL into a prediction + explanation."""
from __future__ import annotations

import importlib.util
import json
import threading
from urllib.parse import urlsplit

import joblib
import numpy as np
import pandas as pd

from app.config import settings
from app.machine_learning.features import (FEATURE_NAMES, SUSPICIOUS_KEYWORDS, extract_features,
                                           split_parts)
from app.machine_learning.lookalike import check_lookalike

DISCLAIMER = ("This is an automated, machine-learning estimate based only on the text of the URL. "
              "It cannot guarantee that any website is safe.")


class ModelNotAvailable(RuntimeError):
    pass


FEATURE_LABELS = {
    "url_length": "URL length", "domain_length": "Domain length", "path_length": "Path length",
    "query_length": "Query length", "num_dots": "Number of dots", "num_hyphens": "Number of hyphens",
    "num_underscores": "Underscores", "num_slashes": "Slashes", "num_digits": "Digits", "digit_ratio": "Digit ratio",
    "num_special_chars": "Special characters", "num_subdomains": "Subdomains", "num_params": "Query parameters",
    "has_at_symbol": "@ symbol", "has_ip_address": "IP address instead of domain", "has_port": "Explicit port",
    "suspicious_keyword_count": "Suspicious keywords", "is_shortened": "URL shortener",
    "has_double_slash_in_path": "// inside path", "has_redirect_pattern": "Redirect pattern",
    "risky_tld": "High-risk TLD", "domain_has_digits": "Digits in domain", "domain_hyphens": "Hyphens in domain",
    "domain_entropy": "Domain randomness", "url_entropy": "URL randomness", "longest_token": "Longest word",
    "has_hex_string": "Long hex string", "path_depth": "Path depth", "has_php_or_exe": "Script/executable file",
    "brand_in_subdomain": "Brand outside official domain", "tld_length": "TLD length",
    "domain_in_top_list": "Popular domain (top-100k)",
}


class Predictor:
    _lock = threading.Lock()

    def __init__(self) -> None:
        self.bundle = None
        self._explainer = None
        self.model_path = settings.MODEL_PATH  # switched when the admin activates another version

    @property
    def metrics_path(self):
        if self.model_path == settings.MODEL_PATH:
            return settings.METRICS_PATH
        return self.model_path.with_name(self.model_path.stem + "_metrics.json")

    def load(self):
        if self.bundle is None:
            with self._lock:
                if self.bundle is None:
                    if not self.model_path.exists():
                        raise ModelNotAvailable(
                            "Trained model not found. Run: python -m app.machine_learning.train")
                    bundle = joblib.load(self.model_path)
                    if bundle["feature_names"] != FEATURE_NAMES:
                        raise ModelNotAvailable("Model features don't match the code. Retrain the model.")
                    self.bundle = bundle
                    self._explainer = None
        return self.bundle

    def reload(self, path=None) -> None:
        """Called after the admin activates another model version."""
        with self._lock:
            if path is not None:
                self.model_path = path
            self.bundle = None
            self._explainer = None
        self.load()

    @property
    def model_name(self) -> str:
        return self.load()["model_name"]

    @property
    def version(self) -> str | None:
        return self.load().get("version")

    # ---------- SHAP explanation ----------
    def contributions(self, X: pd.DataFrame, fast: bool = False) -> dict:
        """Per-feature contribution to THIS prediction.
        Tree models: SHAP TreeExplainer (exact; 'fast' = Saabas approximation for batch scans).
        Logistic Regression: coefficient x standardised value (log-odds)."""
        model = self.load()["model"]
        try:
            is_tree = hasattr(model, "estimators_") or hasattr(model, "tree_")
            use_shap = is_tree and settings.EXPLAINER != "path"
            if use_shap and settings.EXPLAINER == "auto":
                use_shap = importlib.util.find_spec("shap") is not None
            if is_tree and not use_shap:
                vals, base = _path_attribution(model, X.to_numpy(dtype=np.float32)[0])
                unit, method = "probability", "Decision-path attribution (Saabas method)"
            elif is_tree:
                import shap  # imported lazily: only needed for explanations
                if self._explainer is None:
                    self._explainer = shap.TreeExplainer(model)
                sv = np.asarray(self._explainer.shap_values(X, approximate=fast, check_additivity=False))
                vals = sv[0, :, 1] if sv.ndim == 3 else (sv[1][0] if sv.ndim == 3 else sv[0])
                base = self._explainer.expected_value
                base = float(base[1] if np.ndim(base) else base)
                unit, method = "probability", ("SHAP (Saabas approximation)" if fast else "SHAP TreeExplainer")
            else:
                scaler, lr = model[0], model[-1]
                vals = (scaler.transform(X)[0]) * lr.coef_[0]
                base, unit, method = float(lr.intercept_[0]), "log-odds", "Logistic Regression coefficients"
        except Exception as exc:  # explanation must never break a scan
            return {"method": f"unavailable ({type(exc).__name__})", "items": []}
        order = np.argsort(-np.abs(vals))
        items = [{"feature": FEATURE_NAMES[i], "label": FEATURE_LABELS.get(FEATURE_NAMES[i], FEATURE_NAMES[i]),
                  "value": float(X.iloc[0, i]), "contribution": round(float(vals[i]), 4)}
                 for i in order[:12] if abs(vals[i]) > 1e-4]
        return {"method": method, "unit": unit, "base_value": round(base, 4), "items": items}

    def predict(self, url: str, fast_explain: bool = False) -> dict:
        b = self.load()
        feats = extract_features(url)
        X = pd.DataFrame([[feats[k] for k in FEATURE_NAMES]], columns=FEATURE_NAMES)
        model_proba = float(b["model"].predict_proba(X)[0, 1])  # probability of class 1 = phishing

        # Hybrid layer: a confirmed brand imitation raises the risk floor (model output kept for transparency).
        look = check_lookalike(url)
        proba, adjusted = model_proba, None
        if look.get("is_lookalike"):
            floor = 0.90 if look["similarity"] >= 0.9 else 0.72 if look["similarity"] >= 0.75 else 0.45
            if floor > proba:
                proba = floor
                adjusted = f"Raised from {model_proba * 100:.0f}% because the domain imitates a known brand."

        th = b["thresholds"]
        prediction = "PHISHING" if proba >= th["phishing"] else "SUSPICIOUS" if proba >= th["suspicious"] else "SAFE"
        risk_score = round(proba * 100, 1)
        risk_level = ("CRITICAL" if risk_score >= 90 else "HIGH" if risk_score >= 70
                      else "MEDIUM" if risk_score >= 40 else "LOW")
        confidence = round(max(proba, 1 - proba) * 100, 1)
        explanation = explain(url, feats, prediction, risk_score)
        explanation.update({"model_probability": round(model_proba, 4), "lookalike": look,
                            "rule_adjustment": adjusted, "contributions": self.contributions(X, fast_explain),
                            "model_version": b.get("version")})
        if look.get("is_lookalike"):
            brand = look.get("official_domain")
            msg = (f"Look-alike domain: imitates {look['target_brand']} (official site: {brand}) - {look['technique']}."
                   if brand else f"Suspicious internationalised domain ({look['technique']}).")
            explanation["suspicious_indicators"].insert(0, msg)
        return {
            "prediction": prediction,
            "phishing_probability": round(proba, 4),
            "confidence": confidence,
            "risk_score": risk_score,
            "risk_level": risk_level,
            "model_name": b["model_name"],
            "features": feats,
            "explanation": explanation,
        }


def _path_attribution(model, x: np.ndarray) -> tuple[np.ndarray, float]:
    """Light-weight alternative to SHAP for tree models (no extra library, tiny memory):
    walk each tree along the path this URL takes and credit every change in the phishing
    probability to the feature that was split on. base + sum(contributions) == model probability."""
    trees = model.estimators_ if hasattr(model, "estimators_") else [model]
    contrib = np.zeros(len(x))
    base = 0.0
    for est in trees:
        t = est.tree_
        val, left, right, feat, thr = t.value, t.children_left, t.children_right, t.feature, t.threshold
        node = 0
        p = val[0, 0, 1] / val[0, 0].sum()
        base += p
        while left[node] != -1:
            f = feat[node]
            node = left[node] if x[f] <= thr[node] else right[node]
            pn = val[node, 0, 1] / val[node, 0].sum()
            contrib[f] += pn - p
            p = pn
    return contrib / len(trees), base / len(trees)


def explain(url: str, f: dict, prediction: str, risk_score: float) -> dict:
    bad: list[str] = []
    good: list[str] = []
    parts = split_parts(url)
    host = parts["host"]
    scheme = urlsplit(url).scheme.lower()

    if f["url_length"] > 75:
        bad.append(f"Unusually long URL ({int(f['url_length'])} characters) - long URLs can hide the real destination.")
    elif f["url_length"] <= 54:
        good.append("Short, simple URL structure.")
    if f["has_ip_address"]:
        bad.append("IP address used instead of a domain name.")
    if f["has_at_symbol"]:
        bad.append("Contains an '@' symbol - browsers ignore everything before it, a common trick.")
    if f["num_subdomains"] >= 3:
        bad.append(f"Unusual number of subdomains ({int(f['num_subdomains'])}).")
    if f["suspicious_keyword_count"]:
        found = [k for k in SUSPICIOUS_KEYWORDS if k in parts["norm"].lower()][:6]
        bad.append(f"Suspicious keywords identified: {', '.join(found)}.")
    if f["is_shortened"]:
        bad.append("Uses a URL-shortening service that hides the real destination.")
    if f["has_redirect_pattern"]:
        bad.append("Contains a redirect pattern or an embedded second URL.")
    if f["has_double_slash_in_path"]:
        bad.append("Double slash '//' inside the path (possible redirect).")
    if f["risky_tld"]:
        bad.append(f"Top-level domain '.{host.rsplit('.', 1)[-1]}' is frequently abused in phishing campaigns.")
    if f["domain_hyphens"] >= 2:
        bad.append(f"Domain contains {int(f['domain_hyphens'])} hyphens (typical of look-alike domains).")
    if f["domain_has_digits"]:
        bad.append("Digits in the domain name (can indicate look-alikes such as 'paypa1').")
    if f["brand_in_subdomain"]:
        bad.append("A well-known brand name appears outside that brand's official domain.")
    if f["has_hex_string"]:
        bad.append("Contains a long random-looking hexadecimal string.")
    if f["has_port"]:
        bad.append("Uses an explicit, non-standard port number.")
    if f["has_php_or_exe"]:
        bad.append("Links directly to a script or executable file.")
    if f["domain_entropy"] > 3.9:
        bad.append("Domain name looks randomly generated.")
    if f["num_special_chars"] >= 5:
        bad.append(f"Many special characters ({int(f['num_special_chars'])}).")

    if scheme == "https":
        good.append("Uses HTTPS (encrypted connection). Note: HTTPS alone does NOT prove a site is legitimate.")
    else:
        bad.append("HTTPS is missing - the connection would not be encrypted.")
    if f["domain_in_top_list"]:
        good.append("Domain appears in a public list of the 100,000 most popular domains (reputation signal, not a guarantee).")
    if not f["has_ip_address"] and not f["has_at_symbol"] and not f["is_shortened"]:
        good.append("Uses a normal domain name (no IP address, '@' trick or shortener).")
    if f["num_subdomains"] <= 1 and not f["has_ip_address"]:
        good.append("Few subdomains.")

    if prediction == "PHISHING":
        summary = (f"The model estimates a {risk_score:.0f}% phishing probability. "
                   "The URL's structure closely matches known phishing links.")
        recs = ["Do not open this link or enter any passwords, OTPs or card details.",
                "If it came by email/SMS, report it as phishing and delete the message.",
                "Visit the organisation's website by typing its address yourself.",
                "If you already entered details, change your password and contact your bank."]
    elif prediction == "SUSPICIOUS":
        summary = (f"The model estimates a {risk_score:.0f}% phishing probability - not conclusive. "
                   "Some characteristics resemble phishing links.")
        recs = ["Treat this link with caution and verify the sender.",
                "Check the domain spelling carefully before logging in anywhere.",
                "Prefer navigating to the site directly instead of clicking the link."]
    else:
        summary = (f"The model estimates a {risk_score:.0f}% phishing probability. "
                   "The URL structure looks like legitimate links it was trained on.")
        recs = ["Still check the domain spelling before entering credentials.",
                "Never share OTPs or passwords through links you received unexpectedly.",
                "Keep your browser and security software up to date."]
    return {"suspicious_indicators": bad, "positive_indicators": good, "summary": summary,
            "recommendations": recs, "disclaimer": DISCLAIMER}


predictor = Predictor()


def load_metrics() -> dict:
    try:
        with open(predictor.metrics_path, encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        return {}
