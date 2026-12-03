"""FastAPI entry point.  Run:  uvicorn app.main:app --reload   (from backend/)
Interactive API docs: http://localhost:8000/docs"""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse

from app.admin.router import router as admin_router
from app.analytics.router import router as analytics_router
from app.auth.router import router as auth_router
from app.config import settings
from app.database.session import init_db
from app.machine_learning.predictor import ModelNotAvailable, predictor
from app.scanner.router import router as scanner_router
from app.users.router import router as profile_router
from app.extension.router import router as extension_router
from app.feedback.router import router as feedback_router
from app.models_admin.router import router as models_admin_router
from app.models_admin.service import sync_versions

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("app")


def ensure_admin() -> None:
    """Create the first administrator from ADMIN_EMAIL / ADMIN_PASSWORD (for hosts without a shell).
    Never changes an existing account's password."""
    if not settings.ADMIN_EMAIL or not settings.ADMIN_PASSWORD:
        return
    from sqlalchemy import select
    from app.auth.schemas import check_password_strength
    from app.core.security import hash_password
    from app.database.models import User
    from app.database.session import SessionLocal
    try:
        check_password_strength(settings.ADMIN_PASSWORD)
    except ValueError as e:
        log.error("ADMIN_PASSWORD rejected: %s", e)
        return
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == settings.ADMIN_EMAIL))
        if user is None:
            db.add(User(full_name=settings.ADMIN_NAME, email=settings.ADMIN_EMAIL, role="admin", is_verified=True,
                        is_active=True, password_hash=hash_password(settings.ADMIN_PASSWORD)))
            log.info("Created administrator %s from ADMIN_EMAIL", settings.ADMIN_EMAIL)
        elif user.role != "admin":
            user.role, user.is_verified = "admin", True
            log.info("Promoted %s to administrator", settings.ADMIN_EMAIL)
        db.commit()


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    ensure_admin()
    try:
        sync_versions()
        predictor.load()
        log.info("ML model loaded: %s", predictor.model_name)
    except ModelNotAvailable as e:
        log.warning("%s", e)
    if settings.EMAIL_BACKEND == "file":
        log.warning("EMAIL_BACKEND=file -> emails are NOT sent to real inboxes. They are saved in %s. "
                    "Read the latest code with:  python -m app.show_otp   (or configure SMTP in backend/.env)",
                    settings.DEV_MAILBOX_DIR)
    elif settings.EMAIL_BACKEND == "brevo":
        log.info("EMAIL_BACKEND=brevo (HTTPS API), sender %s", settings.EMAIL_FROM)
    elif settings.EMAIL_BACKEND == "smtp":
        log.info("EMAIL_BACKEND=smtp via %s:%s as %s", settings.SMTP_HOST, settings.SMTP_PORT, settings.SMTP_USER)
    yield


app = FastAPI(title=f"{settings.APP_NAME} API", version="1.0.0", lifespan=lifespan,
              description="AI-powered phishing URL detection: auth, scanning, history, analytics, admin.",
              docs_url=None if settings.ENV == "production" else "/docs",
              redoc_url=None if settings.ENV == "production" else "/redoc")

app.add_middleware(CORSMiddleware, allow_origins=settings.CORS_ORIGINS, allow_credentials=True,
                   allow_origin_regex=r"chrome-extension://[a-p]{32}",  # PhishGuard browser extension
                   allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
                   allow_headers=["Authorization", "Content-Type", "X-API-Key"])


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    if request.url.path.startswith("/api"):  # JSON API: nothing may be rendered/framed
        response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    if settings.ENV == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


@app.exception_handler(RequestValidationError)
async def validation_handler(_: Request, exc: RequestValidationError):
    # Friendly first message for the UI + full list for developers (input values are not echoed back).
    errors = [{"field": ".".join(str(x) for x in e["loc"][1:]), "message": e["msg"].removeprefix("Value error, ")}
              for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": errors[0]["message"] if errors else "Invalid input",
                                                  "errors": errors})


@app.exception_handler(Exception)
async def unhandled(_: Request, exc: Exception):
    log.exception("Unhandled error: %s", type(exc).__name__)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


for r in (auth_router, profile_router, scanner_router, analytics_router, admin_router, feedback_router,
          models_admin_router, extension_router):
    app.include_router(r)


@app.get("/api/health", tags=["system"])
def health():
    try:
        model = predictor.model_name
    except ModelNotAvailable:
        model = None
    return {"status": "ok", "model_loaded": model is not None, "model": model,
            "model_version": predictor.bundle.get("version", "v1") if predictor.bundle else None}


# ---- single-service deployment: FastAPI also serves the built React app (frontend/dist) ----
_DIST = settings.FRONTEND_DIST
_HAS_UI = (_DIST / "index.html").is_file()

if _HAS_UI:
    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        """Static files from the build; every other path gets index.html (React Router handles it)."""
        if path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "Not Found"})
        target = (_DIST / path).resolve()
        if path and target.is_file() and _DIST.resolve() in target.parents:  # no path traversal
            cache = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
            return FileResponse(target, headers={"Cache-Control": cache})
        return FileResponse(_DIST / "index.html", headers={"Cache-Control": "no-cache"})
else:
    @app.get("/", include_in_schema=False)
    def root():
        """Opening the backend URL in a browser shows the API docs instead of 'Not Found'."""
        if settings.ENV != "production":
            return RedirectResponse("/docs")
        return {"name": f"{settings.APP_NAME} API", "status": "running", "health": "/api/health"}
