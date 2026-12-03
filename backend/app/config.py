"""Application settings, read from environment variables (.env supported)."""
import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent
load_dotenv(PROJECT_DIR / ".env")
load_dotenv(BACKEND_DIR / ".env")


def _bool(v: str | None, default: bool = False) -> bool:
    return default if v is None else v.strip().lower() in {"1", "true", "yes", "on"}


class Settings:
    def __init__(self) -> None:
        self.APP_NAME = os.getenv("APP_NAME", "PhishGuard AI")
        self.ENV = os.getenv("ENV", "development")
        self.SECRET_KEY = os.getenv("SECRET_KEY", "")
        if not self.SECRET_KEY:
            if self.ENV == "production":
                raise RuntimeError("SECRET_KEY must be set in production")
            self.SECRET_KEY = "dev-only-insecure-secret-change-me-0123456789abcdef"
        self.DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{BACKEND_DIR / 'phishing.db'}")
        if self.DATABASE_URL.startswith("postgres://"):  # Render/Heroku style URL
            self.DATABASE_URL = self.DATABASE_URL.replace("postgres://", "postgresql+psycopg://", 1)
        elif self.DATABASE_URL.startswith("postgresql://"):
            self.DATABASE_URL = self.DATABASE_URL.replace("postgresql://", "postgresql+psycopg://", 1)

        self.ACCESS_TOKEN_MINUTES = int(os.getenv("ACCESS_TOKEN_MINUTES", "15"))
        self.REFRESH_TOKEN_DAYS = int(os.getenv("REFRESH_TOKEN_DAYS", "1"))
        self.REMEMBER_ME_DAYS = int(os.getenv("REMEMBER_ME_DAYS", "30"))
        self.OTP_EXPIRE_MINUTES = int(os.getenv("OTP_EXPIRE_MINUTES", "10"))
        self.OTP_MAX_ATTEMPTS = int(os.getenv("OTP_MAX_ATTEMPTS", "5"))
        self.OTP_RESEND_SECONDS = int(os.getenv("OTP_RESEND_SECONDS", "60"))

        self.CORS_ORIGINS = [o.strip() for o in os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
        self.FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")

        # email: "brevo" (HTTPS API - works on hosts that block SMTP), "smtp" (real delivery), "file" (dev: writes .eml files to dev_mailbox/), "memory" (tests)
        self.EMAIL_BACKEND = os.getenv("EMAIL_BACKEND", "file")
        self.SMTP_HOST = os.getenv("SMTP_HOST", "")
        self.SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
        self.SMTP_USER = os.getenv("SMTP_USER", "")
        self.SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
        self.SMTP_USE_TLS = _bool(os.getenv("SMTP_USE_TLS"), True)
        self.EMAIL_FROM = os.getenv("EMAIL_FROM", self.SMTP_USER or "no-reply@phishguard.local")
        self.DEV_MAILBOX_DIR = Path(os.getenv("DEV_MAILBOX_DIR", str(BACKEND_DIR / "dev_mailbox")))

        self.BREVO_API_KEY = os.getenv("BREVO_API_KEY", "")
        # first-run administrator (hosting without a shell, e.g. Render free)
        self.ADMIN_EMAIL = os.getenv("ADMIN_EMAIL", "").strip().lower()
        self.ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "")
        self.ADMIN_NAME = os.getenv("ADMIN_NAME", "Administrator")
        # explanation engine: auto (SHAP if installed, else built-in), shap, or path (low memory)
        self.EXPLAINER = os.getenv("EXPLAINER", "auto").lower()
        self.FRONTEND_DIST = Path(os.getenv("FRONTEND_DIST", str(PROJECT_DIR / "frontend" / "dist")))
        self.MODEL_PATH = Path(os.getenv("MODEL_PATH", str(PROJECT_DIR / "trained_model" / "phishing_model.joblib")))
        self.METRICS_PATH = self.MODEL_PATH.with_name("metrics.json")
        self.MODEL_VERSIONS_DIR = Path(os.getenv("MODEL_VERSIONS_DIR", str(self.MODEL_PATH.parent / "versions")))
        self.DATASET_DIR = Path(os.getenv("DATASET_DIR", str(PROJECT_DIR / "dataset")))
        self.RATE_LIMIT_ENABLED = _bool(os.getenv("RATE_LIMIT_ENABLED"), True)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
