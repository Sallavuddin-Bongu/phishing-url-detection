"""Email / SMS / WhatsApp message analysis.

1. A text classifier (TF-IDF + Logistic Regression, trained on the UCI SMS Spam Collection)
   estimates how scam-like the wording is.
2. Rule-based red-flag phrases (urgency, threats, OTP/KYC requests, rewards, payment, impersonation)
   are highlighted so the user sees *why*.
3. Every link in the message is extracted and scanned by the URL model (done by the API layer).
"""
from __future__ import annotations

import re
import threading

import joblib

from app.config import settings

MAX_MESSAGE_CHARS = 10_000
MAX_URLS = 15

_TLDS = (r"com|in|net|org|info|biz|co|io|ly|me|xyz|top|tk|ml|ga|cf|gq|link|click|shop|online|site|live|app|"
         r"club|store|vip|win|loan|work|support|services|icu|cn|ru|uk|us|gov|edu|ac|cc|tv|pw|buzz|rest|bond")
_URL_RE = re.compile(
    r"(?<![@\w.-])((?:https?://|www\.)[^\s<>\"'()\[\]{}]+"
    rf"|(?:[a-z0-9](?:[a-z0-9-]{{0,61}}[a-z0-9])?\.)+(?:{_TLDS})(?:\.[a-z]{{2}})?(?::\d{{2,5}})?(?:/[^\s<>\"'()\[\]{{}}]*)?)",
    re.IGNORECASE)

RED_FLAGS: dict[str, tuple[str, ...]] = {
    "Urgency / pressure": (r"urgent\w*", r"immediately", r"within \d+ ?(hours?|hrs?|minutes?|mins?)", r"act now",
                           r"last (chance|date|warning)", r"expires? (today|tonight|soon)", r"final (notice|reminder)",
                           r"today itself", r"right now", r"asap"),
    "Threat / account problem": (r"(account|card|sim|number|connection)\s+(will be |has been |is )?(blocked|suspended|deactivated|disabled|closed|disconnected)",
                                 r"suspend\w*", r"legal action", r"penalty", r"arrest\w*", r"disconnect\w*",
                                 r"unauthori[sz]ed (login|transaction|access)", r"unusual (activity|sign-?in)"),
    "Asks for OTP / password / KYC": (r"\botp\b", r"\bpin\b", r"\bcvv\b", r"password", r"\bkyc\b", r"verify (your )?(account|identity|details)",
                                      r"(update|confirm) (your )?(details|account|kyc|pan|aadhaa?r)", r"login details",
                                      r"share (the )?code", r"bank details", r"card (number|details)"),
    "Prize / reward bait": (r"congratulations?", r"you (have )?won", r"winner", r"\bprize\b", r"lottery", r"cash ?back",
                            r"free (gift|recharge|iphone|voucher)", r"\breward\w*", r"\bclaim\b", r"lucky draw", r"bonus"),
    "Payment / money request": (r"\bupi\b", r"pay (now|immediately)", r"refund", r"processing fee", r"(transfer|send) (money|rs|₹|inr)",
                                r"gift ?card", r"(rs\.?|₹|inr)\s?\d[\d,]*", r"loan (approved|offer)", r"bitcoin|crypto"),
    "Impersonation": (r"dear (customer|user|sir|madam|valued)", r"income ?tax", r"customs", r"courier", r"(parcel|delivery|package) (failed|pending|on hold)",
                      r"aadhaa?r", r"\bpan\b card", r"electricity (bill|board|connection)", r"\bsbi\b|\bhdfc\b|\bicici\b|\baxis bank\b",
                      r"paytm|phonepe|google pay|gpay", r"customer (care|support) (number)?", r"\bfedex\b|\bdhl\b|india post"),
}
_FLAG_RE = {cat: re.compile("|".join(f"(?:{p})" for p in pats), re.IGNORECASE) for cat, pats in RED_FLAGS.items()}


class MessageModel:
    _lock = threading.Lock()

    def __init__(self) -> None:
        self.bundle = None

    def load(self):
        if self.bundle is None:
            with self._lock:
                if self.bundle is None:
                    path = settings.MODEL_PATH.with_name("message_model.joblib")
                    self.bundle = joblib.load(path) if path.exists() else False
        return self.bundle or None

    def proba(self, text: str) -> float | None:
        b = self.load()
        return float(b["model"].predict_proba([text])[0, 1]) if b else None


message_model = MessageModel()


def extract_urls(text: str) -> list[str]:
    seen: dict[str, None] = {}
    for m in _URL_RE.finditer(text):
        if text[m.end():m.end() + 1] == "@":  # part of an email address, not a link
            continue
        u = m.group(1).rstrip(".,;:!?'\")]}>")
        if len(u) < 4 or "." not in u:
            continue
        key = u.lower()
        if key not in seen:
            seen[key] = None
            if len(seen) >= MAX_URLS:
                break
    return list(seen)


def find_red_flags(text: str) -> list[dict]:
    flags = []
    for cat, rx in _FLAG_RE.items():
        hits: dict[str, str] = {}
        for m in rx.finditer(text):
            hits.setdefault(m.group(0).strip().lower(), m.group(0).strip())
        hits = list(hits.values())
        if hits:
            flags.append({"category": cat, "phrases": hits[:6]})
    return flags


def analyse_text(text: str) -> dict:
    flags = find_red_flags(text)
    model_p = message_model.proba(text)
    rule_p = min(1.0, 0.18 * len(flags) + 0.04 * sum(len(f["phrases"]) for f in flags))
    combined = rule_p if model_p is None else 0.6 * model_p + 0.4 * rule_p
    if len(flags) >= 3:  # three different scam tactics in one message is a strong signal on its own
        combined = max(combined, 0.75)
    label = "SCAM" if combined >= 0.7 else "SUSPICIOUS" if combined >= 0.4 else "LIKELY SAFE"
    return {"label": label, "risk_score": round(combined * 100, 1),
            "model_probability": None if model_p is None else round(model_p, 4),
            "rule_score": round(rule_p, 4), "red_flags": flags,
            "model_name": "TF-IDF + Logistic Regression (UCI SMS Spam Collection)" if model_p is not None else None}
