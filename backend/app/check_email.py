"""Check that real email sending works with the settings in backend/.env:

    python -m app.check_email you@gmail.com
"""
import sys

from app.config import settings
from app.core import email as mail


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit("Usage: python -m app.check_email you@example.com")
    to = sys.argv[1]
    print(f"EMAIL_BACKEND = {settings.EMAIL_BACKEND}")
    if settings.EMAIL_BACKEND == "brevo":
        print(f"Brevo API, sender = {settings.EMAIL_FROM}")
        ok = mail.send_notice(to, "Test email", "If you can read this, email delivery works.")
        print(f"OK - test email sent to {to}. Check inbox and Spam." if ok else f"FAILED - {mail.LAST_ERROR[0]}\n"
              "-> Check BREVO_API_KEY and that EMAIL_FROM is a verified sender in Brevo (Senders & IP).")
        return
    if settings.EMAIL_BACKEND != "smtp":
        print("-> Emails are only saved to backend/dev_mailbox/, not sent.\n"
              "   Set EMAIL_BACKEND=smtp and the SMTP_* values in backend/.env, then restart the backend.")
        return
    print(f"SMTP server   = {settings.SMTP_HOST}:{settings.SMTP_PORT}  user = {settings.SMTP_USER or '(empty!)'}")
    if not settings.SMTP_HOST or not settings.SMTP_USER or not settings.SMTP_PASSWORD:
        sys.exit("-> SMTP_HOST, SMTP_USER and SMTP_PASSWORD must all be set in backend/.env")
    ok = mail.send_notice(to, "Test email", "If you can read this, email delivery works.")
    if ok:
        print(f"OK - test email sent to {to}. Check the inbox AND the Spam folder.")
        return
    err = mail.LAST_ERROR[0]
    print(f"FAILED - {err}")
    if "Authentication" in err or "535" in err or "534" in err:
        print("-> Gmail rejected the login. Use a 16-character App Password (not your normal password):\n"
              "   https://myaccount.google.com/apppasswords  (2-Step Verification must be ON). Remove the spaces.")
    elif "timed out" in err.lower() or "Connection" in err:
        print("-> Could not reach the SMTP server. Check SMTP_HOST/SMTP_PORT (Gmail: smtp.gmail.com / 587),\n"
              "   firewall, or try SMTP_PORT=465.")


if __name__ == "__main__":
    main()
