import pytest

from app.machine_learning.features import FEATURE_NAMES, extract_features, normalize_url
from app.machine_learning.predictor import predictor
from tests.conftest import login, make_user


def test_feature_extraction_consistent():
    f = extract_features("http://192.168.0.1/paypal/login.php?redirect=http://x.com")
    assert list(f) == FEATURE_NAMES
    assert f["has_ip_address"] == 1 and f["suspicious_keyword_count"] >= 2 and f["has_redirect_pattern"] == 1
    assert extract_features("https://www.example.com/") == extract_features("example.com")
    assert normalize_url("HTTPS://www.Example.com/") == "Example.com"
    assert extract_features("https://bit.ly/abc")["is_shortened"] == 1
    assert extract_features("http://user@evil.com")["has_at_symbol"] == 1


def test_model_predictions_are_real_and_deterministic():
    a = predictor.predict("http://paypal.com.secure-login.verify-account.tk/webscr?cmd=login")
    b = predictor.predict("http://paypal.com.secure-login.verify-account.tk/webscr?cmd=login")
    assert a["risk_score"] == b["risk_score"]  # not random
    assert a["prediction"] == "PHISHING"
    assert predictor.predict("https://www.google.com")["prediction"] == "SAFE"
    assert 0 <= a["confidence"] <= 100 and a["risk_level"] in {"HIGH", "CRITICAL"}
    assert a["explanation"]["suspicious_indicators"]


def test_https_not_treated_as_proof():
    r = predictor.predict("https://paypal-verify-account.secure-login.xyz/update/billing.php")
    assert r["prediction"] in {"SUSPICIOUS", "PHISHING"}
    assert any("does NOT prove" in g for g in r["explanation"]["positive_indicators"])


@pytest.mark.parametrize("bad", ["", "   ", "javascript:alert(1)", "ftp://files.example.com", "http://",
                                 "not a url", "http://exa mple.com", "localhost", "a" * 3000,
                                 "data:text/html,<script>alert(1)</script>"])
def test_url_validation_rejects(client, user_headers, bad):
    r = client.post("/api/scan", json={"url": bad}, headers=user_headers)
    assert r.status_code == 422


def test_scan_requires_auth(client):
    assert client.post("/api/scan", json={"url": "https://example.com"}).status_code == 401


def test_scan_saves_history_and_isolation(client, user_headers):
    r = client.post("/api/scan", json={"url": "google.com"}, headers=user_headers)
    assert r.status_code == 200
    s = r.json()
    assert s["url"] == "http://google.com" and s["prediction"] in {"SAFE", "SUSPICIOUS", "PHISHING"}
    assert set(s["features"]) == set(FEATURE_NAMES)
    client.post("/api/scan", json={"url": "http://192.168.1.5/bank/login.php"}, headers=user_headers)

    h = client.get("/api/history", headers=user_headers).json()
    assert h["total"] == 2
    assert client.get("/api/history?prediction=PHISHING", headers=user_headers).json()["total"] >= 1
    assert client.get("/api/history?search=google", headers=user_headers).json()["total"] == 1
    asc = client.get("/api/history?sort=risk_score&order=asc", headers=user_headers).json()["items"]
    assert asc[0]["risk_score"] <= asc[-1]["risk_score"]
    assert client.get("/api/history?date_from=2000-01-01&date_to=2000-01-02", headers=user_headers).json()["total"] == 0

    # another user can't see or delete it
    make_user("other@example.com")
    other = login(client, "other@example.com")
    assert client.get("/api/history", headers=other).json()["total"] == 0
    assert client.get(f"/api/history/{s['id']}", headers=other).status_code == 404
    assert client.delete(f"/api/history/{s['id']}", headers=other).status_code == 404

    assert client.get(f"/api/history/{s['id']}", headers=user_headers).status_code == 200
    assert client.delete(f"/api/history/{s['id']}", headers=user_headers).status_code == 200
    assert client.delete("/api/history", headers=user_headers).json()["deleted"] == 1
    assert client.get("/api/history", headers=user_headers).json()["total"] == 0


def test_sql_injection_in_search_is_harmless(client, user_headers):
    client.post("/api/scan", json={"url": "https://example.com"}, headers=user_headers)
    r = client.get("/api/history", params={"search": "' OR 1=1; DROP TABLE scans; --"}, headers=user_headers)
    assert r.status_code == 200 and r.json()["total"] == 0
    assert client.get("/api/history", headers=user_headers).json()["total"] == 1


def test_analytics_reflects_scans(client, user_headers):
    a0 = client.get("/api/analytics", headers=user_headers).json()
    assert a0["totals"]["total"] == 0 and len(a0["daily"]) == 30
    for u in ["https://www.google.com", "http://192.168.1.5/bank/login.php", "https://wikipedia.org"]:
        client.post("/api/scan", json={"url": u}, headers=user_headers)
    a = client.get("/api/analytics", headers=user_headers).json()
    assert a["totals"]["total"] == 3
    assert sum(d["value"] for d in a["distribution"]) == 3
    assert sum(d["total"] for d in a["daily"]) == 3
    assert sum(d["value"] for d in a["risk_levels"]) == 3
    assert {m["model"] for m in a["model_performance"]} == {"Random Forest", "Decision Tree", "Logistic Regression"}
    d = client.get("/api/dashboard", headers=user_headers).json()
    assert d["totals"]["total"] == 3 and len(d["recent"]) == 3
