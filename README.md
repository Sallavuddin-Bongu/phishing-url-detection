# PhishGuard AI — Phishing URL Detection System

PhishGuard takes any link apart, scores it with a trained machine-learning model, and explains in plain words
whether to trust it and why. It includes a website, an API, a Chrome extension, an email/SMS scam scanner,
an admin panel, and a retraining loop that learns from user feedback.

**Live site:** https://phishguard-qy68.onrender.com
(The free server sleeps after 15 idle minutes, so the first visit can take about a minute.)

![Landing page](docs/screenshots/v3/01_landing.png)

---

## Contents
1. [Features](#1-features)
2. [Technology](#2-technology)
3. [How it works](#3-how-it-works)
4. [Machine learning](#4-machine-learning)
5. [Model retraining and the training log](#5-model-retraining-and-the-training-log)
6. [Run it on your computer](#6-run-it-on-your-computer)
7. [Chrome extension](#7-chrome-extension)
8. [Deployment](#8-deployment)
9. [Project structure](#9-project-structure)
10. [API overview](#10-api-overview)
11. [Database](#11-database)
12. [Security](#12-security)
13. [Testing](#13-testing)
14. [Limitations](#14-limitations)
15. [Credits](#15-credits)

---

## 1. Features

**For users**
- **Link scanner** – verdict (Safe / Suspicious / Phishing), risk score out of 100, model confidence, and reasons.
- **Link anatomy** – the URL is split into protocol, subdomain, real domain, ending, path and query; each part
  is underlined in its risk colour with a short note such as "imitates paypal".
- **Look-alike detection** – catches fake brand domains (`paypa1.com`, `g00gle.com`, `lrctc.co.in`,
  `hdfcbank-kyc-update.in`) and foreign-letter tricks, and shows the real site.
- **"Why the model decided this"** – a chart of which characteristics pushed the score towards phishing or safe.
- **Email / SMS scanner** – paste a whole message; scam phrases are highlighted and every link inside is checked.
- **History** – search, filter, sort, view details, delete, clear.
- **Analytics** – daily, weekly and monthly charts, risk distribution, model comparison.
- **Report wrong result** – feedback goes to an administrator and into the next retraining.
- **Account** – registration with emailed one-time code, login with "remember me", forgot/reset password,
  profile, email change with verification, notification settings, four colour themes.
- **Chrome extension** – checks pages as you browse, warning banner on phishing pages, right-click any link.

**For administrators**
- Overview of users and scans, global analytics, activity log.
- User management: search, activate/deactivate, change role, delete with safeguards.
- URL monitoring across all users.
- Model & feedback: review reports, retrain the model, compare versions, activate or roll back.

| Scan result | History |
|---|---|
| ![Scan result](docs/screenshots/v3/04_result.png) | ![History](docs/screenshots/v3/05_history.png) |

## 2. Technology

| Layer | Used |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, Recharts, Axios, React Router |
| Backend | Python, FastAPI, SQLAlchemy 2, Pydantic v2 |
| Database | SQLite on a laptop, PostgreSQL (Neon) online — same code |
| Machine learning | scikit-learn (Random Forest, Decision Tree, Logistic Regression), pandas, NumPy, joblib, SHAP |
| Security | Argon2id password hashing, emailed OTP, JWT access + rotating refresh tokens, role-based access, rate limiting |
| Browser extension | Chrome / Edge / Brave, Manifest V3 |
| Hosting | Render (Docker, one service for website + API), Neon (database), Google Apps Script (email) |

## 3. How it works

```
 Browser / Chrome extension
        │  HTTPS (JWT or API key)
        ▼
 FastAPI ── validate URL ── extract 32 features ── Random Forest ── look-alike check ── explanation
        │                                                                   │
        ▼                                                                   ▼
 PostgreSQL / SQLite (users, scans, reports, model versions)        result shown to the user
        │
        └── email (OTP codes, alerts) through SMTP locally, or an HTTPS mail script online
```

**A scan, step by step**
1. The URL is validated (only `http`/`https`, valid domain, length limits).
2. 32 characteristics are computed **from the text of the URL only**. The server never opens the link.
3. The model returns a phishing probability. ≥ 70 % = Phishing, ≥ 40 % = Suspicious, otherwise Safe.
4. A separate check looks for brand imitation; a confirmed look-alike raises the risk.
5. The explanation is built (reasons, positive signs, feature contributions, recommendations) and saved to history.

*Risk score* is the phishing probability × 100. *Model confidence* is how strongly the model leans to its answer.
Neither is a guarantee, and HTTPS is shown as a positive sign but never as proof of safety.

## 4. Machine learning

**Data.** About 420,000 labelled URLs (public dataset by Faizan Ahmad) plus about 36,000 popular legitimate
domains. Kaggle phishing datasets are also supported (see `dataset/README.md`). Cleaning removes missing
values, duplicates and URLs that appear with both labels.

**Features (32).** Lengths of URL, domain, path and query; counts of dots, hyphens, slashes, digits and special
characters; subdomains; `@` symbol; IP address host; explicit port; suspicious keywords; URL shorteners; redirect
patterns; high-risk endings; digits and hyphens in the domain; randomness (entropy); hex strings; script or
executable files; brand outside its official domain; and whether the domain is in a public top-100k list.
The same function is used for training and for live scans.

**Fair evaluation.** The train/test split is grouped by registered domain, so no website appears in both
sets. Scores therefore reflect websites the model has never seen.

| Model | Accuracy | Precision | Recall | F1 | ROC-AUC |
|---|---|---|---|---|---|
| **Random Forest (selected)** | 93.1 % | 67.4 % | 90.2 % | 77.2 % | 97.6 % |
| Decision Tree | 91.6 % | 62.6 % | 87.2 % | 72.9 % | 93.4 % |
| Logistic Regression | 86.3 % | 48.5 % | 84.9 % | 61.8 % | 93.7 % |

The live site uses a smaller "lite" Random Forest so it fits the free server: accuracy 91.7 %, precision 62.4 %,
recall 90.2 %, F1 73.8 %, ROC-AUC 97.1 %.

**Message model.** TF-IDF (word and character n-grams) + Logistic Regression trained on the UCI SMS Spam
Collection: accuracy 98.5 %, precision 95.3 %, recall 92.4 %, F1 93.8 %, ROC-AUC 99.7 %. It is combined with
rule-based scam-phrase detection (urgency, threats, OTP/KYC requests, prizes, payment requests, impersonation).

**A dataset problem that was found and fixed.** In the public data, legitimate URLs usually end with `/` and
phishing ones do not, so the first model learned that shortcut and scored `google.com` as 97 % phishing.
Trailing slashes, the scheme and `www.` are now removed before features are computed, and popular homepages
were added as legitimate examples.

## 5. Model retraining and the training log

Administrators can retrain the model from the **Model & feedback** page.

**The training log** shows, step by step and in real time, what the computer is doing while it retrains the
model, so you can see the progress, the accuracy results and any errors.

| Line in the log | Meaning |
|---|---|
| `1) Loading dataset` | Reads the labelled example links from the `dataset/` folder |
| `class balance: {0: ..., 1: ...}` | Number of safe links (0) and phishing links (1) used |
| `2) Extracting features` | Computes the 32 characteristics of every link |
| `3) Domain-aware train/test split` | Keeps some websites aside as an unseen test |
| `4) Training and evaluating` | Trains the three models and tests each one |
| `Random Forest acc=... prec=... rec=... f1=... auc=...` | That model's scores |
| `5) Selected model: ...` | The model with the best F1-score is chosen automatically |
| `Saved v2. Review its metrics and click 'Activate'` | The new version is ready |

**How to retrain** (on a development computer)
1. Download the data once: `python dataset/download_dataset.py`
2. Start the backend and frontend (section 6) and log in as an administrator.
3. Open **Model & feedback**, choose how many rows to use, click **Start retraining**.
4. When it finishes, a new version appears under **Model versions** with its scores next to the active one.
5. Click **Activate** to use it. **Roll back** returns to an older version at any time.

**The feedback loop**
1. A user clicks **Report wrong result** on a scan.
2. The report appears in the administrator's queue; the administrator accepts or rejects it.
3. Accepted reports override the dataset label for that URL in the next retraining.

Retraining is switched off on the live site, because the free server has no dataset and only 512 MB of memory.
The live site serves predictions; training is done offline.

![Model and feedback page](docs/screenshots/v3/03_admin_model.png)

## 6. Run it on your computer

Needs Python 3.11+ and Node.js 20+. Commands are for Windows PowerShell; on macOS/Linux use
`source .venv/bin/activate` and `cp` instead of `copy`.

**First time**
```
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy ..\.env.example .env
python -m app.create_admin --email admin@example.com --name "Admin" --password "Choose-A-Str0ng!Password"
cd ..\frontend
npm install
```

**Every time — terminal 1 (backend)**
```
cd backend
.venv\Scripts\activate
uvicorn app.main:app --reload
```

**Every time — terminal 2 (frontend)**
```
cd frontend
npm run dev
```

Open http://localhost:5173. API documentation: http://127.0.0.1:8000/docs.

**Email on a laptop.** With `EMAIL_BACKEND=file` (the default) emails are saved, not sent; read the latest code
with `python -m app.show_otp`. For real delivery set `EMAIL_BACKEND=smtp` and the `SMTP_*` values in
`backend/.env` (for Gmail use an App Password), then test with `python -m app.check_email you@example.com`.

**Train the models yourself (optional — trained models are included)**
```
python dataset/download_dataset.py
cd backend
python -m app.machine_learning.train            # URL model (all rows)
python -m app.machine_learning.train_message    # message model
```

## 7. Chrome extension

1. Website → **Settings → Browser extension & API keys** → download the extension and unzip it
   (or use the `browser-extension/` folder).
2. Chrome → `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → select the folder.
3. Create an **API key** on the website and copy it (shown once).
4. Extension icon → **Settings** → paste the key and the server address → **Save & test connection**.

The icon shows ✓, ! or ✕ for each page; phishing pages get a warning banner. Only the URL is sent, never page
content, and local addresses are never sent.

## 8. Deployment

The whole project runs online as **one Docker service**: the FastAPI server also serves the built website.
Full step-by-step instructions are in [`DEPLOY.md`](DEPLOY.md).

| Part | Service | Notes |
|---|---|---|
| Website + API | Render (free) | Built from `Dockerfile`, configured by `render.yaml` |
| Database | Neon (free PostgreSQL) | Connection string in `DATABASE_URL` |
| Email | Google Apps Script web app | Sends from a Gmail account over HTTPS (`deploy/gmail_script.gs`) |

Choices made for the free tier: a lite model and a built-in explanation method keep memory near 340 MB
(limit 512 MB), and email goes over HTTPS because the free plan blocks the SMTP ports. The first administrator
is created from the `ADMIN_EMAIL` and `ADMIN_PASSWORD` settings.

After any change: `git add .`, `git commit -m "message"`, `git push` — Render redeploys automatically.

## 9. Project structure

```
phishing-url-detection/
├── backend/
│   ├── app/
│   │   ├── main.py               app, CORS, security headers, serves the website when built
│   │   ├── config.py             settings from environment variables
│   │   ├── auth/                 register, OTP, login, refresh, logout, forgot/reset password
│   │   ├── users/                profile, email change, password change, notifications
│   │   ├── otp/                  one-time codes (expiry, attempt limit, resend cooldown)
│   │   ├── scanner/              URL validation, scan, message scan, history
│   │   ├── machine_learning/     features, training, predictor, look-alike, message model
│   │   ├── analytics/            statistics for charts
│   │   ├── admin/                admin dashboard, users, scans, logs
│   │   ├── feedback/             "report wrong result"
│   │   ├── models_admin/         report review, retraining, model versions
│   │   ├── extension/            API keys and extension endpoints
│   │   ├── database/             tables and sessions
│   │   └── core/                 hashing, tokens, email, rate limiter, access checks
│   ├── tests/                    automated tests
│   └── requirements.txt / requirements-deploy.txt
├── frontend/                     React website (17 pages) and its tests
├── browser-extension/            Chrome extension
├── trained_model/                URL model, lite model, message model, metrics
├── dataset/                      download script and dataset notes (data files are not committed)
├── deploy/                       Google Apps Script for email
├── docs/                         project guide and screenshots
├── Dockerfile, render.yaml       deployment
└── DEPLOY.md, README.md
```

## 10. API overview

Interactive documentation is at `/docs` when running locally.

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/register`, `verify-otp`, `resend-otp`, `login`, `refresh`, `logout`, `forgot-password`, `verify-reset-otp`, `reset-password`; `GET /api/auth/me` |
| Profile | `GET/PUT /api/profile`, `POST /api/profile/email`, `/email/verify`, `/password`, `PUT /api/profile/notifications` |
| Scanning | `POST /api/scan`, `POST /api/scan/message` |
| History | `GET /api/history`, `GET/DELETE /api/history/{id}`, `DELETE /api/history` |
| Analytics | `GET /api/dashboard`, `/api/analytics`, `/api/model-info` |
| Feedback | `POST /api/feedback`, `GET /api/feedback/mine` |
| Extension | `GET/POST/DELETE /api/keys`, `GET /api/ext/me`, `POST /api/ext/scan` (API key) |
| Admin | `GET /api/admin/dashboard`, `/analytics`, `/users`, `/scans`, `/logs`, `/feedback`, `/models`; `PATCH/DELETE /api/admin/users/{id}`; `POST /api/admin/models/retrain`, `/models/{id}/activate` |
| System | `GET /api/health` |

## 11. Database

| Table | Holds |
|---|---|
| `users` | name, email, hashed password, role, active/verified flags, notification settings |
| `otp_codes` | hashed one-time codes with purpose, expiry and attempt count |
| `refresh_tokens` | login sessions that can be revoked |
| `scans` | URL, verdict, confidence, risk, features and explanation for every scan |
| `feedback` | user reports of wrong results and their review status |
| `model_versions` | every trained model with its scores and which one is active |
| `api_keys` | hashed API keys for the extension |
| `admin_logs` | record of administrator actions |

Tables are created automatically on first start.

## 12. Security

- Passwords are hashed with Argon2id; a strong-password rule is enforced on both website and server.
- One-time codes are random, stored only as keyed hashes, expire in 10 minutes and allow 5 attempts.
- Short-lived access tokens with rotating refresh tokens; reuse of an old refresh token ends all sessions.
- Administrator rights are checked in the database on every admin request.
- Rate limiting on login, registration, codes and scanning.
- Users can only see their own scans; login and password-reset messages do not reveal whether an email exists.
- **Submitted links are never fetched by the server**, which rules out server-side request forgery.
- All secrets come from environment variables; codes, passwords and tokens are never written to logs.

## 13. Testing

```
cd backend
python -m pytest -v
cd ../frontend
npm test
npm run build
```

More than 60 backend tests and 12 frontend tests cover registration and codes, login and sessions, password
reset, permissions, URL validation, real model predictions, look-alike detection, explanations, the message
scanner, history, analytics, feedback, retraining with version switching, API keys, and the admin safeguards.
The backend suite also passes on PostgreSQL (set `TEST_DATABASE_URL`).

## Admin Login

The project does not ship with a default admin account (for security).
Create one locally with a single command, then log in with it.

### Create the admin account

From the `backend` folder, with the virtual environment active and
dependencies installed (`pip install -r requirements.txt`):

```bash
python -m app.create_admin --email admin@phishguard.com --name "Admin" --password "Admin@12345"
```

Expected output:

```
Created admin admin@phishguard.com.
```

The admin account is auto-verified, so it does not require an OTP.
If the email already exists, the command promotes that user to admin
and resets its password.

> Password must be strong: at least 8 characters with an uppercase
> letter, a lowercase letter, a number and a symbol.

### Log in

1. Start the backend:  `uvicorn app.main:app --reload`
2. Start the frontend: `npm run dev`
3. Open **http://localhost:5173** and log in:

| Field    | Value                  |
|----------|------------------------|
| Email    | `admin@phishguard.com` |
| Password | `Admin@12345`          |

After logging in, the **Admin** section appears in the menu
(users, URL monitoring, model & feedback).

### Change the admin email or password

**Option A — re-run the command** (creates a new admin, or resets the
password / promotes an existing user):

```bash
python -m app.create_admin --email youremail@example.com --name "Your Name" --password "NewStr0ng@Pass"
```

- Same email as before → password is reset to the new one.
- New email → a new admin account is created.

**Option B — change the password after logging in:**
Log in as admin and update the password from the **Profile / Settings**
page in the app.

**Option C — set it in `backend/.env`** (admin is created automatically
when the backend starts):

```
ADMIN_EMAIL=admin@phishguard.com
ADMIN_PASSWORD=Admin@12345
```

> Change the email and password to your own before sharing the repo
> publicly, and never commit your real `.env` file.

## 14. Limitations

- The model reads only the text of a link. It cannot see the page, its certificate or live reputation data, so
  small unknown legitimate sites can be marked suspicious.
- Recall is favoured over precision: missing a phishing link is treated as worse than a false alarm.
- The message model was trained on older English SMS data; local scam styles rely more on the phrase rules.
- The extension is loaded in Developer mode and is not published on the Chrome Web Store.
- The free server sleeps when idle, and the rate limiter is kept in memory.
- Results are estimates and never a guarantee that a website is safe.

## 15. Credits

- URL dataset: Faizan Ahmad, *Using machine learning to detect malicious URLs* (GitHub).
- Popular-domain lists: zer0h/top-1000000-domains and OpenDNS public-domain-lists.
- SMS dataset: UCI SMS Spam Collection (Almeida and Hidalgo).
- Icons: Lucide. Fonts: Bricolage Grotesque, Instrument Sans, JetBrains Mono.

More detail for day-to-day use is in [`docs/PROJECT_GUIDE.md`](docs/PROJECT_GUIDE.md).
