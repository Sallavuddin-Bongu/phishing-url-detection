"""Email delivery.

EMAIL_BACKEND=brevo  -> real delivery through Brevo's HTTPS API (use when the host blocks SMTP ports)
EMAIL_BACKEND=gmail_script -> real delivery from your own Gmail via a Google Apps Script web app (HTTPS)
EMAIL_BACKEND=smtp   -> real delivery through any SMTP server (Gmail app password, Brevo, Mailtrap...)
EMAIL_BACKEND=file   -> development: each email is saved as a .eml file in backend/dev_mailbox/
EMAIL_BACKEND=memory -> automated tests: emails kept in OUTBOX list

OTPs and passwords are never written to application logs.
"""
import json
import logging
import os
import smtplib
import ssl
import urllib.error
import urllib.request
from datetime import datetime
from email.message import EmailMessage
from email.utils import parseaddr
from html import escape

from app.config import settings

log = logging.getLogger("email")
OUTBOX: list[EmailMessage] = []
LAST_ERROR: list[str] = [""]


def _wrap(title: str, body_html: str) -> str:
    return f"""<div style="font-family:Arial,sans-serif;background:#0b1220;padding:24px">
<div style="max-width:520px;margin:auto;background:#111a2e;border-radius:12px;padding:28px;color:#e2e8f0">
<h2 style="color:#60a5fa;margin-top:0">{escape(settings.APP_NAME)}</h2>
<h3 style="margin:0 0 12px">{escape(title)}</h3>{body_html}
<p style="color:#64748b;font-size:12px;margin-top:24px">If you did not request this, you can ignore this email
or change your password.</p></div></div>"""


def send_email(to: str, subject: str, text: str, html: str) -> bool:
    msg = EmailMessage()
    msg["Subject"] = f"{settings.APP_NAME}: {subject}"
    msg["From"] = settings.EMAIL_FROM
    msg["To"] = to
    msg.set_content(text)
    msg.add_alternative(html, subtype="html")
    backend = settings.EMAIL_BACKEND
    try:
        if backend == "memory":
            OUTBOX.append(msg)
        elif backend == "file":
            settings.DEV_MAILBOX_DIR.mkdir(parents=True, exist_ok=True)
            name = f"{datetime.now():%Y%m%d-%H%M%S-%f}_{to.replace('@', '_at_')}.eml"
            (settings.DEV_MAILBOX_DIR / name).write_bytes(bytes(msg))
        elif backend == "brevo":
            _send_brevo(to, msg["Subject"], text, html)
        elif backend == "gmail_script":
            _send_gmail_script(to, msg["Subject"], text, html)
        else:
            ctx = ssl.create_default_context()
            if settings.SMTP_PORT == 465:
                with smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, context=ctx, timeout=15) as s:
                    s.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                    s.send_message(msg)
            else:
                with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as s:
                    if settings.SMTP_USE_TLS:
                        s.starttls(context=ctx)
                    if settings.SMTP_USER:
                        s.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                    s.send_message(msg)
        log.info("email sent: subject=%r backend=%s", subject, backend)  # no body, no OTP
        return True
    except Exception as exc:  # pragma: no cover - network dependent
        # SMTP error text never contains the password or the email body, so it is safe to log.
        log.error("email delivery failed (%s): %s: %s", backend, type(exc).__name__, str(exc)[:200])
        LAST_ERROR[0] = f"{type(exc).__name__}: {exc}"
        return False


def _send_brevo(to: str, subject: str, text: str, html: str) -> None:
    """Brevo transactional email over HTTPS (port 443) - for hosts such as Render's free tier
    that block the SMTP ports. EMAIL_FROM must be a sender verified in your Brevo account."""
    if not settings.BREVO_API_KEY:
        raise RuntimeError("BREVO_API_KEY is not set")
    name, addr = parseaddr(settings.EMAIL_FROM)
    payload = {"sender": {"name": name or settings.APP_NAME, "email": addr}, "to": [{"email": to}],
               "subject": subject, "htmlContent": html, "textContent": text}
    req = urllib.request.Request("https://api.brevo.com/v3/smtp/email", data=json.dumps(payload).encode(),
                                 headers={"api-key": settings.BREVO_API_KEY, "Content-Type": "application/json",
                                          "Accept": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=15) as r:  # fixed, trusted URL
            r.read()
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Brevo API {e.code}: {e.read().decode(errors='replace')[:200]}") from None


def _send_gmail_script(to: str, subject: str, text: str, html: str) -> None:
    """Send through your own Gmail using a Google Apps Script web app (see DEPLOY.md, Step 3).
    Works over HTTPS, so it is not affected by hosts that block SMTP ports, and needs no
    third-party email account. Environment: MAIL_SCRIPT_URL (ends with /exec), MAIL_SCRIPT_SECRET."""
    url, secret = os.getenv("MAIL_SCRIPT_URL", "").strip(), os.getenv("MAIL_SCRIPT_SECRET", "").strip()
    if not url.startswith("https://script.google.com/") or not secret:
        raise RuntimeError("MAIL_SCRIPT_URL / MAIL_SCRIPT_SECRET are not set correctly")
    payload = {"secret": secret, "to": to, "subject": subject, "text": text, "html": html, "name": settings.APP_NAME}
    req = urllib.request.Request(url, data=json.dumps(payload).encode(),
                                 headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=25) as r:  # Google answers with a redirect, followed automatically
            body = r.read().decode(errors="replace")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Mail script HTTP {e.code} (is the web app deployed with access 'Anyone'?)") from None
    try:
        result = json.loads(body)
    except ValueError:
        raise RuntimeError("Mail script did not return JSON - redeploy it and check 'Who has access: Anyone'") from None
    if not result.get("ok"):
        raise RuntimeError(f"Mail script refused: {result.get('error', 'unknown error')}")


def send_otp_email(to: str, code: str, purpose: str) -> bool:
    titles = {"register": "Verify your email", "reset": "Password reset code",
              "email_change": "Confirm your new email address"}
    title = titles.get(purpose, "Verification code")
    mins = settings.OTP_EXPIRE_MINUTES
    html = _wrap(title, f"""<p>Your one-time code is:</p>
<p style="font-size:32px;letter-spacing:8px;font-weight:bold;color:#fff">{escape(code)}</p>
<p>It expires in {mins} minutes. Never share this code with anyone.</p>""")
    return send_email(to, title, f"Your code is {code}. It expires in {mins} minutes.", html)


def send_notice(to: str, subject: str, message: str) -> bool:
    return send_email(to, subject, message, _wrap(subject, f"<p>{escape(message)}</p>"))
