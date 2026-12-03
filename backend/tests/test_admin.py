from tests.conftest import login, make_user


def test_ordinary_user_blocked_from_admin_api(client, user_headers):
    for path in ["/api/admin/dashboard", "/api/admin/users", "/api/admin/scans", "/api/admin/logs",
                 "/api/admin/analytics"]:
        assert client.get(path, headers=user_headers).status_code == 403
    assert client.get("/api/admin/users").status_code == 401


def test_admin_dashboard_and_scans(client, admin_headers):
    make_user()
    u = login(client)
    client.post("/api/scan", json={"url": "http://192.168.1.5/bank/login.php"}, headers=u)
    client.post("/api/scan", json={"url": "https://www.google.com"}, headers=u)
    d = client.get("/api/admin/dashboard", headers=admin_headers).json()
    assert d["total_users"] == 2 and d["totals"]["total"] == 2
    s = client.get("/api/admin/scans", headers=admin_headers, params={"user_email": "user@"}).json()
    assert s["total"] == 2 and s["items"][0]["user_email"] == "user@example.com"
    assert client.get("/api/admin/scans", headers=admin_headers, params={"search": "google"}).json()["total"] == 1


def test_user_management_with_safeguards(client, admin_headers):
    target = make_user("victim@example.com")
    users = client.get("/api/admin/users", headers=admin_headers, params={"search": "victim"}).json()
    assert users["total"] == 1
    assert client.get(f"/api/admin/users/{target.id}", headers=admin_headers).status_code == 200

    # deactivate -> cannot log in
    r = client.patch(f"/api/admin/users/{target.id}", json={"is_active": False}, headers=admin_headers)
    assert r.status_code == 200 and r.json()["is_active"] is False
    assert client.post("/api/auth/login", json={"email": "victim@example.com", "password": "Str0ng!Pass"}).status_code == 403
    client.patch(f"/api/admin/users/{target.id}", json={"is_active": True}, headers=admin_headers)

    # promote / demote
    assert client.patch(f"/api/admin/users/{target.id}", json={"role": "admin"},
                        headers=admin_headers).json()["role"] == "admin"
    client.patch(f"/api/admin/users/{target.id}", json={"role": "user"}, headers=admin_headers)

    # self-protection
    me = client.get("/api/auth/me", headers=admin_headers).json()
    assert client.patch(f"/api/admin/users/{me['id']}", json={"role": "user"}, headers=admin_headers).status_code == 400
    assert client.delete(f"/api/admin/users/{me['id']}", params={"confirm_email": me["email"]},
                         headers=admin_headers).status_code == 400

    # delete requires typed email confirmation
    assert client.delete(f"/api/admin/users/{target.id}", params={"confirm_email": "wrong@example.com"},
                         headers=admin_headers).status_code == 400
    assert client.delete(f"/api/admin/users/{target.id}", params={"confirm_email": "victim@example.com"},
                         headers=admin_headers).status_code == 200
    assert client.get(f"/api/admin/users/{target.id}", headers=admin_headers).status_code == 404

    logs = client.get("/api/admin/logs", headers=admin_headers).json()
    actions = [l["action"] for l in logs["items"]]
    assert "delete_user" in actions and "update_user" in actions


def test_demoted_admin_loses_access_immediately(client, admin_headers):
    other = make_user("admin2@example.com", role="admin")
    h2 = login(client, "admin2@example.com")
    assert client.get("/api/admin/users", headers=h2).status_code == 200
    client.patch(f"/api/admin/users/{other.id}", json={"role": "user"}, headers=admin_headers)
    # same (still unexpired) token no longer grants admin access: role is checked in DB
    assert client.get("/api/admin/users", headers=h2).status_code == 403


def test_health(client):
    r = client.get("/api/health").json()
    assert r["status"] == "ok" and r["model_loaded"] is True
