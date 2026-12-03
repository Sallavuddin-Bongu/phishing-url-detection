"""Tests for v2 features: look-alike detection, SHAP explanations, message scanner,
feedback + retraining + model versions, API keys / browser extension."""
import csv
import time

import pytest

from app.machine_learning.lookalike import check_lookalike
from app.machine_learning.message import analyse_text, extract_urls
from app.machine_learning.predictor import predictor
from tests.conftest import TEST_DATASET_DIR, login, make_user


# ---------- look-alike domains ----------
@pytest.mark.parametrize("url,brand", [
    ("https://paypa1.com/login", "paypal"), ("http://amaz0n-in.com", "amazon"), ("http://g00gle.com", "google"),
    ("http://xn--pypal-4ve.com", "paypal"), ("http://rnicrosoft.com", "microsoft"), ("http://lrctc.co.in", "irctc"),
    ("http://hdfcbank-kyc-update.in", "hdfcbank"), ("http://paypalsecure-login.com", "paypal"),
])
def test_lookalike_detected(url, brand):
    r = check_lookalike(url)
    assert r["is_lookalike"] and r["target_brand"] == brand


@pytest.mark.parametrize("url", ["https://www.google.com", "https://mail.google.com", "https://www.amazon.in/dp/x",
                                 "https://github.com/login", "https://googleapis.com", "https://www.sbi.co.in",
                                 "https://stackoverflow.com", "https://applebees.com", "https://example.com"])
def test_lookalike_not_flagged(url):
    assert check_lookalike(url)["is_lookalike"] is False


def test_lookalike_raises_risk_and_is_explained():
    r = predictor.predict("https://g00gle.com")
    ex = r["explanation"]
    assert r["prediction"] == "PHISHING" and ex["lookalike"]["target_brand"] == "google"
    assert "Look-alike" in ex["suspicious_indicators"][0]
    assert 0 <= ex["model_probability"] <= 1


# ---------- SHAP ----------
def test_shap_contributions_add_up():
    r = predictor.predict("http://192.168.4.20/paypal/login.php")
    c = r["explanation"]["contributions"]
    assert c["method"] == "SHAP TreeExplainer" and len(c["items"]) > 3
    # SHAP property: base value + all contributions = model probability (top 12 cover almost everything)
    total = c["base_value"] + sum(i["contribution"] for i in c["items"])
    assert abs(total - r["explanation"]["model_probability"]) < 0.05
    assert {"feature", "label", "value", "contribution"} <= set(c["items"][0])


# ---------- message scanner ----------
SCAM = ("Dear Customer, your SBI account will be BLOCKED today. Update your KYC immediately at "
        "http://sbi-kyc-update.in/login or www.0nlinesbi.com. Contact sbi.support@gmail.com")


def test_extract_urls_skips_emails():
    urls = extract_urls(SCAM)
    assert urls == ["http://sbi-kyc-update.in/login", "www.0nlinesbi.com"]


def test_text_analysis():
    r = analyse_text(SCAM)
    assert r["label"] == "SCAM" and r["model_probability"] is not None
    cats = {f["category"] for f in r["red_flags"]}
    assert {"Urgency / pressure", "Asks for OTP / password / KYC", "Impersonation"} <= cats
    assert analyse_text("Hi Ravi, the meeting moved to 4pm tomorrow. Bring the report.")["label"] == "LIKELY SAFE"


def test_message_endpoint_scans_links_and_saves_history(client, user_headers):
    r = client.post("/api/scan/message", json={"text": SCAM}, headers=user_headers)
    assert r.status_code == 200
    body = r.json()
    assert body["verdict"] == "DANGEROUS" and len(body["urls"]) == 2
    assert all(u["explanation"]["source"] == "message" for u in body["urls"])
    assert client.get("/api/history", headers=user_headers).json()["total"] == 2
    assert client.post("/api/scan/message", json={"text": ""}, headers=user_headers).status_code == 422
    assert client.post("/api/scan/message", json={"text": SCAM}).status_code == 401


# ---------- feedback ----------
def _scan(client, headers, url="https://www.google.com"):
    return client.post("/api/scan", json={"url": url}, headers=headers).json()


def test_feedback_flow(client, user_headers, admin_headers):
    s = _scan(client, user_headers)  # SAFE
    assert client.post("/api/feedback", json={"scan_id": s["id"], "correct_label": "SAFE"},
                       headers=user_headers).status_code == 400  # same as model
    r = client.post("/api/feedback", json={"scan_id": s["id"], "correct_label": "PHISHING", "comment": "fake page"},
                    headers=user_headers)
    assert r.status_code == 201 and r.json()["status"] == "pending"
    assert client.post("/api/feedback", json={"scan_id": s["id"], "correct_label": "PHISHING"},
                       headers=user_headers).status_code == 409  # duplicate
    make_user("other@example.com")
    other = login(client, "other@example.com")
    assert client.post("/api/feedback", json={"scan_id": s["id"], "correct_label": "PHISHING"},
                       headers=other).status_code == 404  # not their scan
    assert len(client.get("/api/feedback/mine", headers=user_headers).json()) == 1

    assert client.get("/api/admin/feedback", headers=user_headers).status_code == 403
    q = client.get("/api/admin/feedback?status=pending", headers=admin_headers).json()
    assert q["total"] == 1 and q["counts"]["pending"] == 1 and q["items"][0]["user_email"] == "user@example.com"
    fid = q["items"][0]["id"]
    r = client.patch(f"/api/admin/feedback/{fid}", json={"status": "accepted"}, headers=admin_headers)
    assert r.json()["status"] == "accepted"


# ---------- retraining + versions ----------
def _write_tiny_dataset():
    legit = ["google.com", "wikipedia.org", "github.com/user/repo", "stackoverflow.com/questions/1/how",
             "python.org/downloads", "bbc.co.uk/news/world", "amazon.in/dp/B0", "flipkart.com/mobiles",
             "irctc.co.in/nget", "nytimes.com/2024/01/01/world", "microsoft.com/en-us", "apple.com/iphone"]
    bad = ["paypal-secure-login.tk/webscr", "192.168.2.1/bank/login.php", "verify-account-update.xyz/signin",
           "apple-id-unlock.ml/account", "secure-bank-login.ga/confirm", "bit.ly/3xYz", "free-gift-claim.top/win",
           "login-microsoft-support.info/office365", "sbi-kyc-update.cf/verify", "amaz0n-offer.gq/login"]
    with open(TEST_DATASET_DIR / "tiny.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["url", "label"])
        for i in range(25):
            w.writerows([[f"{u}?ref={i}", "good"] for u in legit])
            w.writerows([[f"{u}{i}", "bad"] for u in bad])


def test_retrain_activate_and_rollback(client, user_headers, admin_headers):
    _write_tiny_dataset()
    s = _scan(client, user_headers, "https://www.google.com")
    fid = client.post("/api/feedback", json={"scan_id": s["id"], "correct_label": "PHISHING"},
                      headers=user_headers).json()["id"]
    client.patch(f"/api/admin/feedback/{fid}", json={"status": "accepted"}, headers=admin_headers)

    m = client.get("/api/admin/models", headers=admin_headers).json()
    assert [v["version"] for v in m["versions"]] == ["v1"] and m["versions"][0]["is_active"]
    assert m["accepted_feedback_unused"] == 1 and m["dataset_available"]
    assert client.post("/api/admin/models/retrain", json={"sample": 0}, headers=user_headers).status_code == 403
    r = client.post("/api/admin/models/retrain", json={"sample": 0}, headers=admin_headers)
    assert r.status_code == 202
    for _ in range(120):
        st = client.get("/api/admin/models/status", headers=admin_headers).json()
        if not st["running"]:
            break
        time.sleep(0.5)
    assert st["error"] is None and st["version"] == "v2", st
    m = client.get("/api/admin/models", headers=admin_headers).json()
    v2 = next(v for v in m["versions"] if v["version"] == "v2")
    assert v2["feedback_used"] == 1 and not v2["is_active"] and m["accepted_feedback_unused"] == 0

    assert client.post(f"/api/admin/models/{v2['id']}/activate", headers=admin_headers).status_code == 200
    assert client.get("/api/health").json()["model_version"] == "v2"
    assert _scan(client, user_headers)["explanation"]["model_version"] == "v2"
    v1 = next(v for v in m["versions"] if v["version"] == "v1")
    client.post(f"/api/admin/models/{v1['id']}/activate", headers=admin_headers)  # rollback
    assert client.get("/api/health").json()["model_version"] == "v1"
    logs = [l["action"] for l in client.get("/api/admin/logs", headers=admin_headers).json()["items"]]
    assert {"retrain_model", "activate_model", "feedback_accepted"} <= set(logs)


# ---------- API keys + extension ----------
def test_api_keys_and_extension(client, user_headers):
    r = client.post("/api/keys", json={"name": "My laptop"}, headers=user_headers)
    assert r.status_code == 201
    key, kid = r.json()["key"], r.json()["id"]
    assert key.startswith("pg_") and "key" not in client.get("/api/keys", headers=user_headers).json()[0]
    ext = {"X-API-Key": key}
    assert client.get("/api/ext/me", headers=ext).json()["email"] == "user@example.com"
    res = client.post("/api/ext/scan", json={"url": "https://paypa1.com/login"}, headers=ext).json()
    assert res["prediction"] == "PHISHING" and res["lookalike"]["target_brand"] == "paypal"
    h = client.get("/api/history", headers=user_headers).json()
    assert h["total"] == 1 and h["items"][0]["explanation"]["source"] == "extension"
    assert client.post("/api/ext/scan", json={"url": "https://x.com"}, headers={"X-API-Key": "pg_wrong"}).status_code == 401
    assert client.post("/api/ext/scan", json={"url": "https://x.com"}).status_code == 401
    # JWT access tokens are not accepted as API keys and vice versa
    assert client.get("/api/history", headers={"Authorization": f"Bearer {key}"}).status_code == 401
    client.delete(f"/api/keys/{kid}", headers=user_headers)
    assert client.get("/api/ext/me", headers=ext).status_code == 401
    for i in range(5):
        client.post("/api/keys", json={"name": f"k{i}"}, headers=user_headers)
    assert client.post("/api/keys", json={"name": "too many"}, headers=user_headers).status_code == 400


# ---------- deployment helpers ----------
def test_builtin_path_explainer_adds_up(monkeypatch):
    """Low-memory explainer used on small servers (no SHAP library)."""
    from app.config import settings
    monkeypatch.setattr(settings, "EXPLAINER", "path")
    r = predictor.predict("http://192.168.4.20/paypal/login.php")
    c = r["explanation"]["contributions"]
    assert "Decision-path" in c["method"] and len(c["items"]) > 3
    assert abs(c["base_value"] + sum(i["contribution"] for i in c["items"]) - r["explanation"]["model_probability"]) < 0.03


def test_admin_created_from_environment(client, monkeypatch):
    from app.config import settings
    from app.main import ensure_admin
    monkeypatch.setattr(settings, "ADMIN_EMAIL", "boss@example.com")
    monkeypatch.setattr(settings, "ADMIN_PASSWORD", "B0ss!Password")
    ensure_admin()
    ensure_admin()  # idempotent
    h = login(client, "boss@example.com", "B0ss!Password")
    assert client.get("/api/admin/users", headers=h).json()["total"] == 1
    monkeypatch.setattr(settings, "ADMIN_PASSWORD", "weak")
    monkeypatch.setattr(settings, "ADMIN_EMAIL", "other@example.com")
    ensure_admin()  # weak password -> no account created
    assert client.get("/api/admin/users", headers=h).json()["total"] == 1


def test_brevo_backend_builds_request(monkeypatch):
    import json as _json
    from app.config import settings
    from app.core import email as mail
    sent = {}

    class FakeResp:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self): return b"{}"

    def fake_urlopen(req, timeout=0):
        sent.update(url=req.full_url, headers=dict(req.header_items()), body=_json.loads(req.data))
        return FakeResp()

    monkeypatch.setattr(settings, "EMAIL_BACKEND", "brevo")
    monkeypatch.setattr(settings, "BREVO_API_KEY", "xkeysib-test")
    monkeypatch.setattr(settings, "EMAIL_FROM", "PhishGuard AI <me@gmail.com>")
    monkeypatch.setattr(mail.urllib.request, "urlopen", fake_urlopen)
    assert mail.send_otp_email("friend@example.com", "123456", "register") is True
    assert sent["url"] == "https://api.brevo.com/v3/smtp/email"
    assert sent["body"]["to"] == [{"email": "friend@example.com"}]          # goes to the user, not the sender
    assert sent["body"]["sender"] == {"name": "PhishGuard AI", "email": "me@gmail.com"}
    assert "123456" in sent["body"]["textContent"] and sent["headers"]["Api-key"] == "xkeysib-test"
    monkeypatch.setattr(settings, "BREVO_API_KEY", "")
    assert mail.send_otp_email("friend@example.com", "123456", "register") is False  # clear failure, no crash
