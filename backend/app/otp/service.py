"""One-time-password lifecycle: create, send, verify (expiry + attempt limits + resend cooldown)."""
import hmac
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.config import settings
from app.core.email import send_otp_email
from app.core.security import generate_otp, hash_otp
from app.database.models import OTPCode, utcnow


def issue_otp(db: Session, email: str, purpose: str, enforce_cooldown: bool = True) -> None:
    email = email.lower()
    latest = db.scalar(select(OTPCode).where(OTPCode.email == email, OTPCode.purpose == purpose)
                       .order_by(OTPCode.created_at.desc()).limit(1))
    if enforce_cooldown and latest and (utcnow() - latest.created_at).total_seconds() < settings.OTP_RESEND_SECONDS:
        wait = settings.OTP_RESEND_SECONDS - int((utcnow() - latest.created_at).total_seconds())
        raise HTTPException(429, f"Please wait {wait} seconds before requesting a new code.")
    # invalidate older codes for this email+purpose
    db.execute(update(OTPCode).where(OTPCode.email == email, OTPCode.purpose == purpose,
                                     OTPCode.used.is_(False)).values(used=True))
    code = generate_otp()
    db.add(OTPCode(email=email, purpose=purpose, code_hash=hash_otp(code, email, purpose),
                   expires_at=utcnow() + timedelta(minutes=settings.OTP_EXPIRE_MINUTES)))
    db.commit()
    if not send_otp_email(email, code, purpose):
        raise HTTPException(503, "Could not send the verification email. Please try again later.")


def verify_otp(db: Session, email: str, purpose: str, code: str) -> None:
    email = email.lower()
    otp = db.scalar(select(OTPCode).where(OTPCode.email == email, OTPCode.purpose == purpose,
                                          OTPCode.used.is_(False))
                    .order_by(OTPCode.created_at.desc()).limit(1))
    if not otp:
        raise HTTPException(400, "No active code. Please request a new one.")
    if otp.expires_at < utcnow():
        otp.used = True
        db.commit()
        raise HTTPException(400, "This code has expired. Please request a new one.")
    if otp.attempts >= settings.OTP_MAX_ATTEMPTS:
        otp.used = True
        db.commit()
        raise HTTPException(429, "Too many incorrect attempts. Please request a new code.")
    if not hmac.compare_digest(otp.code_hash, hash_otp(code.strip(), email, purpose)):
        otp.attempts += 1
        left = settings.OTP_MAX_ATTEMPTS - otp.attempts
        if left <= 0:
            otp.used = True
        db.commit()
        raise HTTPException(400, f"Incorrect code. {max(left, 0)} attempt(s) left.")
    otp.used = True
    db.commit()
