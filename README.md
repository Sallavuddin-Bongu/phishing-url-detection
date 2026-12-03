# PhishGuard AI — AI-Powered Phishing URL Detection System

A full-stack system that classifies URLs as **SAFE / SUSPICIOUS / PHISHING** with a trained
machine-learning model, explains every decision, and gives users history, analytics, and an admin panel.

**Version 2 features:** Chrome browser extension · Email/SMS message scanner (scam-text model + link scan) ·
look-alike brand domain detection · SHAP explanation for every prediction · user feedback → admin review →
one-click retraining with model versioning and rollback.

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Axios, React Router |
| Backend | Python 3.11+, FastAPI, SQLAlchemy 2 ORM, Pydantic v2 |
| Database | SQLite (development) → PostgreSQL (production, same code) |
| Machine learning | scikit-learn (Random Forest, Decision Tree, Logistic Regression), pandas, NumPy, joblib |
| Security | Argon2id password hashing, email OTP, JWT access + rotating refresh tokens, RBAC, rate limiting |
| Explainability | SHAP TreeExplainer (per-prediction feature contributions) |
| Browser extension | Chrome / Edge / Brave, Manifest V3 (`browser-extension/`) |
| Tests | pytest (64 backend tests, also run on PostgreSQL), Vitest + Testing Library (12 frontend integration tests) |

---

## 1. Architecture

```
 Browser (React SPA)
   │  Axios + JWT (auto-refresh)            ┌──────────── backend/app ───────────────┐
   ▼                                        │ auth/      register, OTP, login, reset │
 /api/* ──────────────────────────────────▶ │ users/     profile, email, password    │
                                            │ scanner/   validate → features → model │──▶ trained_model/phishing_model.joblib
                                            │ analytics/ daily/weekly/monthly stats  │
                                            │ admin/     users, scans, logs (admin)  │
                                            │ otp/ core/ (security, email, limiter)  │
                                            └───────────────┬────────────────────────┘
                                                            ▼
                                             SQLite / PostgreSQL (SQLAlchemy)
                                                            │
                                             SMTP (Gmail / Brevo) for OTP & alerts
```

**Scan pipeline (`POST /api/scan`)**: validate URL → extract 32 lexical features (the URL is **never visited**,
so SSRF / DNS-rebinding / redirect attacks don't apply) → Random Forest `predict_proba` → thresholds
(≥ 0.70 PHISHING, ≥ 0.40 SUSPICIOUS, else SAFE) → rule-based explanation → saved to the database → returned.

* **Risk score** = phishing probability × 100. **Risk level**: LOW < 40 ≤ MEDIUM < 70 ≤ HIGH < 90 ≤ CRITICAL.
* **Model confidence** = how strongly the model leans to its answer (max(p, 1−p)) — shown separately from the
  phishing probability. The UI always states that no result guarantees safety. HTTPS is shown as a positive
  sign but explicitly *not* proof of legitimacy.

## 2. Database schema

| Table | Key columns |
|---|---|
| `users` | id, full_name, email (unique), phone, password_hash (Argon2id), role (`user`/`admin`), is_active, is_verified, pending_email, notify_security_alerts, notify_phishing_alerts, created_at, last_login_at |
| `otp_codes` | id, email, purpose (`register`/`reset`/`email_change`), code_hash (HMAC-SHA256 — never the raw code), expires_at, attempts, used, created_at |
| `refresh_tokens` | id, user_id → users (cascade), jti (unique), expires_at, revoked, created_at |
| `scans` | id, user_id → users (cascade), url, prediction, confidence, risk_score, risk_level, model_name, features (JSON), explanation (JSON), created_at |
| `admin_logs` | id, admin_id → users (set null), admin_email, action, target, details, created_at |

Tables are created automatically on first start (`init_db()`).

## 3. Project structure

```
phishing-url-detection/
├── backend/
│   ├── app/
│   │   ├── main.py              FastAPI app, CORS, security headers, error handling
│   │   ├── config.py            settings from environment / .env
│   │   ├── create_admin.py      CLI: create or promote an admin
│   │   ├── auth/                register, verify-otp, login, refresh, logout, forgot/reset password
│   │   ├── users/               profile, email change (OTP), password change, notification prefs
│   │   ├── otp/                 OTP issue/verify (expiry, attempt limit, resend cooldown)
│   │   ├── scanner/             URL validation, scan, history (search/filter/sort/delete)
│   │   ├── machine_learning/    features.py, train.py, predictor.py (+SHAP), lookalike.py,
│   │   │                        message.py, train_message.py, data/top_domains.txt
│   │   ├── analytics/           user analytics + dashboard aggregations
│   │   ├── feedback/            "report wrong result" API
│   │   ├── models_admin/        feedback review, background retraining, model versions
│   │   ├── extension/           personal API keys + /api/ext/* endpoints for the browser extension
│   │   ├── admin/               admin dashboard, user management, URL monitoring, logs
│   │   ├── database/            engine/session + ORM models
│   │   └── core/                security (Argon2, JWT), email (SMTP), rate limiter, auth deps
│   ├── tests/                   pytest suite
│   ├── requirements.txt
│   └── Dockerfile
├── frontend/                    React + TS + Vite app (17 pages) + Vitest tests
├── browser-extension/           Chrome extension (Manifest V3) - also served as a zip from Settings
├── dataset/                     download script + dataset docs (CSV files not committed)
├── notebooks/                   exploration / training notebook
├── trained_model/               phishing_model.joblib + metrics.json
├── render.yaml                  Render blueprint (backend)
├── .env.example
└── README.md
```

---

## 4. Run it locally (step by step)

### Prerequisites
* **Python 3.11+** — `python --version`
* **Node.js 20+** — `node --version`
* Git (optional)

### PHASE 1 – Setup
```bash
cd phishing-url-detection
cp .env.example backend/.env           # Windows: copy .env.example backend\.env
```
Open `backend/.env` and set `SECRET_KEY` (generate with
`python -c "import secrets; print(secrets.token_urlsafe(48))"`). Leave `EMAIL_BACKEND=file` for now.

### PHASE 4 – Backend & database
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate      macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python -m app.create_admin --email admin@example.com --name "Admin" --password "Adm1n!Pass"
uvicorn app.main:app --reload
```
* API: http://127.0.0.1:8000 — interactive docs: **http://127.0.0.1:8000/docs**
* Health check: http://127.0.0.1:8000/api/health → `"model_loaded": true`

### PHASE 5 – (Re)train the machine-learning model *(optional — a trained model is included)*
```bash
# from the project root
python dataset/download_dataset.py
cd backend
python -m app.machine_learning.train            # ~1–2 minutes on a laptop
python -m app.machine_learning.train --sample 100000   # quicker run
```
Prints accuracy / precision / recall / F1 / ROC-AUC for all three models, picks the best by F1, and writes
`trained_model/phishing_model.joblib` + `trained_model/metrics.json`. Restart the backend afterwards.

> The included model was trained with scikit-learn 1.9. If you install a different scikit-learn version and the
> health check shows `"model_loaded": false`, just run the training command above to rebuild it.

### PHASE 2/3 – Frontend
Open a **second terminal**:
```bash
cd frontend
npm install
npm run dev
```
Open **http://localhost:5173**. Vite forwards `/api` to the backend, so no extra configuration is needed.

### Try the full flow
1. **Register** → you're sent to the OTP page.
2. With `EMAIL_BACKEND=file` (default) **no real email is sent** — it is saved in `backend/dev_mailbox/`.
   Get the code with `python -m app.show_otp` (run inside `backend/`). To receive it in Gmail, see section 6.
3. Verify → log in → **URL Scanner** → paste e.g. `http://paypal.com.secure-login.verify-account.tk/webscr?cmd=login`.
4. Check **Scan History**, **Analytics**, **Profile**, **Settings**.
5. Log in as the admin you created → **Admin Overview / User Management / URL Monitoring**.

---

---

## Version 2 features

### Upgrading from version 1
Replace the `backend/app`, `frontend/src`, `frontend/public` folders and `trained_model/` with the new ones,
add the new `browser-extension/` folder, **keep your `backend/.env` and `phishing.db`**, then:
```bash
cd backend && pip install -r requirements.txt     # adds shap
cd ../frontend && npm install && npm run dev
```
The new database tables are created automatically on start; existing users and scans are kept.

### 1. Chrome browser extension (`browser-extension/`)
* Checks every page you open (only the URL is sent), toolbar badge ✓ / ! / ✕, full-width warning banner on
  phishing pages ("It imitates paypal. The real website is paypal.com"), right-click → *Check link with PhishGuard AI*.
* Install: website **Settings → Browser extension & API keys** → download zip → `chrome://extensions` →
  Developer mode → *Load unpacked* → create an API key → paste it in the extension settings.
* Security: personal API keys (`X-API-Key`, SHA-256 hashed in DB, max 5, revocable), local/private
  addresses never sent, banner built with `textContent` in a closed Shadow DOM, 10-minute result cache.

### 2. Email / SMS message scanner (Scanner → *Email / SMS message* tab)
* Text model: TF-IDF (word + character n-grams) + Logistic Regression trained on the **UCI SMS Spam
  Collection** (5,171 unique messages): accuracy 98.5 %, precision 95.3 %, recall 92.4 %, F1 93.8 %, ROC-AUC 99.7 %
  (`trained_model/message_metrics.json`). Retrain: `python -m app.machine_learning.train_message`.
* Red-flag phrase detection (urgency, threats, OTP/KYC/password requests, prizes, payment/UPI, impersonation of
  banks/couriers/government) - highlighted in the original message.
* Every link in the message (email addresses ignored) is extracted and scanned by the URL model and saved to history.

### 3. Look-alike domain detection (`machine_learning/lookalike.py`)
Detects imitations of ~40 brands (global + Indian banks/UPI apps/IRCTC/government): character substitution
(`paypa1`, `g00gle`, `rnicrosoft`), homograph/IDN attacks (`xn--pypal-4ve` = Cyrillic "а"), misspellings
(Levenshtein distance, `lrctc.co.in`), brand + scam words (`hdfcbank-kyc-update.in`). Official and popular
domains are never flagged. A detected imitation raises the risk floor; the raw model probability is still
shown, plus a note saying the score was raised.

### 4. SHAP explanations
Every scan shows *"Why the model decided this"*: a diverging bar chart of the features that pushed **this**
URL towards phishing (red) or safe (green), from SHAP TreeExplainer (exact for single scans, Saabas
approximation for batch/message/extension scans). Base value + contributions = model probability (tested).

### 5. Feedback → review → retraining → versions
* Users click **Report wrong result** on any scan; their reports and status appear under History.
* Admin → **Model & Feedback**: accept/reject reports, **Start retraining** (50k / 100k / all rows) in the
  background with a live log, then compare versions (▲▼ vs active) and **Activate** or **Roll back** instantly.
* Accepted corrections override the dataset label for that URL. Versions are saved in `trained_model/versions/`.
  Retraining on the server needs the dataset: `python dataset/download_dataset.py`.

### New API endpoints
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/scan/message` | user | analyse a message + all its links |
| POST | `/api/feedback`, GET `/api/feedback/mine` | user | report a wrong result / my reports |
| GET/POST/DELETE | `/api/keys` | user | manage API keys |
| GET | `/api/ext/me`, POST `/api/ext/scan` | API key | browser extension |
| GET/PATCH | `/api/admin/feedback` | admin | review queue |
| GET | `/api/admin/models`, `/api/admin/models/status` | admin | versions, training status |
| POST | `/api/admin/models/retrain`, `/api/admin/models/{id}/activate` | admin | retrain / activate / roll back |

---

## UI design (version 3)
* **Look:** four switchable colour themes (Settings → Appearance, or the dots in the landing-page footer): **Aurora** (violet/pink, default), Ocean, Cyber, Graphite. Themes are CSS variables in `frontend/src/index.css` under `[data-theme="..."]`; the choice is saved in the browser. Green/amber/red are used only for verdicts.
* **Type:** Bricolage Grotesque (headings), Instrument Sans (interface), JetBrains Mono (URLs). Fonts are bundled with
  npm (`@fontsource-variable/*`), so they work offline - run `npm install` after updating.
* **Signature element - link anatomy** (`components/UrlAnatomy.tsx`): every URL is split into protocol, subdomain,
  real domain, ending, path and query, each underlined in its risk colour with a short note ("imitates sbi").
* **Motion:** typing + scan-beam demo on the landing page, scan beam on the input while checking, risk-gauge needle
  sweep (`components/RiskGauge.tsx`), count-up stat numbers, page fade on navigation. All motion is switched off
  when the system's reduced-motion setting is on.

## 5. Testing (PHASE 10)
```bash
cd backend && python -m pytest -v          # 64 tests
# same tests on PostgreSQL:  set TEST_DATABASE_URL=postgresql://user:pass@host/db  then run pytest
cd frontend && npm test                    # 12 integration tests
cd frontend && npm run build               # type-check + production build
```
Backend tests cover: registration, OTP hashing/expiry/attempt limits/resend, login (incl. identical error for
unknown email), deactivated accounts, forgot/reset password (single-use reset token), refresh-token rotation and
reuse detection, logout, rate limiting, profile/email/password changes, URL validation (javascript:, ftp:, spaces,
oversize…), real deterministic model predictions, HTTPS-is-not-proof, scan history search/filter/sort/date/delete,
**per-user isolation**, SQL-injection attempts, analytics totals, admin-only APIs, admin safeguards (no self-demotion,
last-admin protection, typed-email delete confirmation), immediate loss of admin rights after demotion, audit logs.

Frontend tests cover: client URL validation, protected-route redirect, login + "remember me", server error display,
register password mismatch, non-admin blocked from admin pages, 404, and scanner → backend → result rendering.

## 6. Real email delivery
Set in `backend/.env`:
```
EMAIL_BACKEND=smtp
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=you@gmail.com
SMTP_PASSWORD=<16-character Google App Password>
EMAIL_FROM=PhishGuard AI <you@gmail.com>
```
Gmail: turn on 2-Step Verification → https://myaccount.google.com/apppasswords → create an app password
(paste the 16 letters without spaces). **Restart the backend**, then test with
`python -m app.check_email you@gmail.com` — it prints a clear reason if sending fails. Check the Spam folder too.
Free alternative: **Brevo** (300 emails/day) — `SMTP_HOST=smtp-relay.brevo.com`, user = Brevo login, password = SMTP key.
Emails sent: registration OTP, registration confirmation, password-reset OTP, password-changed confirmation,
email-changed alert (to the old address), optional phishing-detection alerts. OTPs/passwords are never logged.

## 7. Deployment
**Follow [`DEPLOY.md`](DEPLOY.md)** - a step-by-step guide to put the whole project online for free as **one
service** (the FastAPI server also serves the website): GitHub → Neon (PostgreSQL) → Brevo (email) → Render.

Why it is built this way: Render's free plan has 512 MB of memory and blocks the SMTP ports, so the Docker image
uses a smaller "lite" Random Forest (`trained_model/lite/`, 2.8 MB, 91.7 % accuracy / 90.2 % recall), a built-in
decision-path explainer instead of the SHAP library, and Brevo's HTTPS API for email. Measured peak memory of
this setup: about 340 MB. Run it locally with Docker: `docker build -t phishguard . && docker run -p 8000:8000
--env-file backend/.env phishguard`, then open http://localhost:8000.

## 8. API reference (full interactive docs at `/docs`)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | – | create account, email OTP |
| POST | `/api/auth/verify-otp` | – | verify registration code |
| POST | `/api/auth/resend-otp` | – | resend code (60 s cooldown) |
| POST | `/api/auth/login` | – | access + refresh tokens (`remember_me`) |
| POST | `/api/auth/refresh` | refresh token | rotate tokens |
| POST | `/api/auth/logout` | refresh token | revoke session |
| POST | `/api/auth/forgot-password` | – | send reset code (no account enumeration) |
| POST | `/api/auth/verify-reset-otp` | – | returns 10-min single-use reset token |
| POST | `/api/auth/reset-password` | reset token | set new password, revoke sessions |
| GET | `/api/auth/me`, `/api/profile` | user | current user |
| PUT | `/api/profile` | user | update name/phone |
| POST | `/api/profile/email`, `/api/profile/email/verify` | user | change email with OTP to new address |
| POST | `/api/profile/password` | user | change password |
| PUT | `/api/profile/notifications` | user | notification preferences |
| POST | `/api/scan` | user | scan a URL |
| GET | `/api/history` | user | search, prediction, risk_level, date_from, date_to, sort, order, page |
| GET/DELETE | `/api/history/{id}` | user (owner) | view / delete a scan |
| DELETE | `/api/history` | user | clear history |
| GET | `/api/dashboard`, `/api/analytics`, `/api/model-info` | user | stats & charts data |
| GET | `/api/admin/dashboard`, `/api/admin/analytics` | admin | global stats |
| GET | `/api/admin/users`, `/api/admin/users/{id}` | admin | list/search/detail |
| PATCH | `/api/admin/users/{id}` | admin | activate/deactivate, change role |
| DELETE | `/api/admin/users/{id}?confirm_email=` | admin | delete with safeguards |
| GET | `/api/admin/scans`, `/api/admin/logs` | admin | URL monitoring, audit log |

## 9. Machine-learning details
* **Data**: 420k labelled URLs (faizann24 GitHub dataset) + 36k popular legitimate domains; Kaggle
  datasets are also supported (see `dataset/README.md`). Cleaning: missing values, invalid lengths,
  duplicates (after normalisation), and URLs labelled both ways are removed.
* **Features (32)**: URL/domain/path/query length, dots, hyphens, underscores, slashes, digits & digit ratio,
  special characters, subdomains, parameters, `@`, IP host, explicit port, suspicious keywords, shorteners,
  `//` in path, redirect patterns, high-risk TLD, digits/hyphens in domain, domain & URL entropy, longest token,
  hex strings, path depth, script/executable file, brand outside official domain, TLD length, and an offline
  popularity signal (domain in a public top-100k list; free-hosting platforms excluded).
* **Leakage prevention**: `GroupShuffleSplit` by registered domain — no domain appears in both train and test,
  so the scores reflect *unseen* websites. Class imbalance handled with `class_weight="balanced"`.
* **Results on held-out domains** (from `trained_model/metrics.json`):

| Model | Accuracy | Precision | Recall | F1 | ROC-AUC |
|---|---|---|---|---|---|
| **Random Forest (selected)** | 93.1% | 67.4% | 90.2% | 77.2% | 97.6% |
| Decision Tree | 91.6% | 62.6% | 87.2% | 72.9% | 93.4% |
| Logistic Regression | 86.3% | 48.5% | 84.9% | 61.8% | 93.7% |

* **Honest limitations**: the model only reads the URL text. It can flag unknown small legitimate sites as
  suspicious (lower precision), and cannot see page content, certificates, or live reputation. Recall is
  prioritised (missing a phishing link is worse than a false alarm). Always present results as estimates.

## 10. Security checklist
- [x] Argon2id password hashing; strong-password policy (front + back)
- [x] OTPs: 6 digits from `secrets`, stored as HMAC, 10-min expiry, 5 attempts, resend cooldown, old codes invalidated
- [x] JWT access (15 min) + refresh tokens stored server-side, rotated, revocable; reuse detection revokes the family
- [x] Role checked in the database on every admin request (not trusted from the token)
- [x] Rate limiting on auth, OTP and scan endpoints
- [x] SQLAlchemy bound parameters (no SQL injection); Pydantic validation on every request/response
- [x] React escapes output (XSS); API sends `Content-Security-Policy`, `X-Frame-Options`, `nosniff`; emails HTML-escaped
- [x] CORS restricted to configured origins; secrets only from environment variables
- [x] Users only access their own scans (404 for others' IDs); no account enumeration on login/forgot-password
- [x] **Submitted URLs are never fetched** — no SSRF/DNS-rebinding/redirect exposure
- [x] OTPs, passwords and tokens are never written to logs

## 11. Feature checklist
- [x] 16 pages: Landing, Register, OTP Verification, Login, Forgot Password, Reset Password, Dashboard, URL Scanner,
      Scan History, Analytics, Profile, Settings, Admin Dashboard, Admin User Management, Admin URL Monitoring, 404
- [x] Real ML predictions (no random/hardcoded results), confidence vs. probability, risk score/level, explanations, recommendations
- [x] History: search, filter, sort, date range, details, delete, clear
- [x] Analytics (Recharts, live DB data, date filters, auto-refresh, table view for every chart): pie, daily bar,
      trend line, risk doughnut, weekly, monthly, model comparison, totals
- [x] Admin: overview, global analytics, user search/detail/activate/deactivate/roles/delete with safeguards, scan monitoring, activity logs
- [x] Email: registration OTP, reset OTP, password-change confirmation, security alerts, optional phishing alerts
- [x] Responsive dark navy UI, loading states, success/error toasts, mobile sidebar

## 12. Credits
Dataset: Faizan Ahmad — *Using machine learning to detect malicious URLs* (GitHub). SMS model: UCI SMS Spam
Collection (Almeida & Hidalgo, 2011). Popular-domain lists:
zer0h/top-1000000-domains, OpenDNS public-domain-lists. Icons: Lucide (ISC).

## 13. Screenshots
See `docs/screenshots/` — landing page, scanner result, dashboard, history, analytics, admin overview,
user management and URL monitoring (captured from a real run of this code).
