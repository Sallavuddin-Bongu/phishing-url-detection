from datetime import timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.auth.schemas import (EmailIn, LoginIn, MessageOut, RefreshIn, RegisterIn, ResendIn,
                              ResetPasswordIn, ResetTokenOut, TokenOut, UserOut, VerifyOtpIn)
from app.config import settings
from app.core.deps import get_current_user
from app.core.email import send_notice
from app.core.rate_limit import rate_limit
from app.core.security import (create_access_token, create_token, decode_token, hash_password,
                               verify_password)
from app.database.models import RefreshToken, User, utcnow
from app.database.session import get_db
from app.otp.service import issue_otp, verify_otp

router = APIRouter(prefix="/api/auth", tags=["auth"])
GENERIC_RESET_MSG = "If an account exists for that email, a reset code has been sent."
# A real hash so failed logins for unknown emails take the same time as wrong passwords.
_DUMMY_HASH = hash_password("timing-equaliser-Aa1!")


def _issue_tokens(db: Session, user: User, remember: bool) -> TokenOut:
    days = settings.REMEMBER_ME_DAYS if remember else settings.REFRESH_TOKEN_DAYS
    refresh, jti, exp = create_token(str(user.id), "refresh", timedelta(days=days), remember=remember)
    db.add(RefreshToken(user_id=user.id, jti=jti, expires_at=exp.replace(tzinfo=None)))
    db.commit()
    return TokenOut(access_token=create_access_token(user.id, user.role), refresh_token=refresh,
                    user=UserOut.model_validate(user))


@router.post("/register", response_model=MessageOut, status_code=201,
             dependencies=[Depends(rate_limit(5, 60))])
def register(data: RegisterIn, db: Session = Depends(get_db)):
    email = data.email.lower()
    user = db.scalar(select(User).where(User.email == email))
    if user and user.is_verified:
        raise HTTPException(409, "An account with this email already exists. Please log in.")
    if user:  # unverified re-registration: update details and resend
        user.full_name, user.phone, user.password_hash = data.full_name, data.phone, hash_password(data.password)
    else:
        db.add(User(full_name=data.full_name, email=email, phone=data.phone,
                    password_hash=hash_password(data.password)))
    db.commit()
    issue_otp(db, email, "register", enforce_cooldown=False)
    return {"message": "Account created. Enter the 6-digit code we emailed you."}


@router.post("/verify-otp", response_model=MessageOut, dependencies=[Depends(rate_limit(10, 60))])
def verify_registration(data: VerifyOtpIn, bg: BackgroundTasks, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    if not user:
        raise HTTPException(400, "No active code. Please request a new one.")
    if user.is_verified:
        return {"message": "Email already verified. You can log in."}
    verify_otp(db, user.email, "register", data.code)
    user.is_verified = True
    db.commit()
    bg.add_task(send_notice, user.email, "Registration confirmed",
                f"Welcome {user.full_name}! Your account is verified and ready to use.")
    return {"message": "Email verified. You can now log in."}


@router.post("/resend-otp", response_model=MessageOut, dependencies=[Depends(rate_limit(5, 60))])
def resend_otp(data: ResendIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    if data.purpose == "register" and user and not user.is_verified:
        issue_otp(db, user.email, "register")
    elif data.purpose == "reset" and user and user.is_verified and user.is_active:
        issue_otp(db, user.email, "reset")
    return {"message": "If the account needs a code, a new one has been sent."}


@router.post("/login", response_model=TokenOut, dependencies=[Depends(rate_limit(10, 60))])
def login(data: LoginIn, bg: BackgroundTasks, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    if not user:
        verify_password(data.password, _DUMMY_HASH)
        raise HTTPException(401, "Invalid email or password.")
    if not verify_password(data.password, user.password_hash):
        raise HTTPException(401, "Invalid email or password.")
    if not user.is_verified:
        raise HTTPException(403, "Please verify your email before logging in.")
    if not user.is_active:
        raise HTTPException(403, "This account has been deactivated. Contact the administrator.")
    user.last_login_at = utcnow()
    db.commit()
    return _issue_tokens(db, user, data.remember_me)


@router.post("/refresh", response_model=TokenOut, dependencies=[Depends(rate_limit(30, 60))])
def refresh(data: RefreshIn, db: Session = Depends(get_db)):
    payload = decode_token(data.refresh_token, "refresh")
    bad = HTTPException(401, "Session expired. Please log in again.")
    if not payload:
        raise bad
    row = db.scalar(select(RefreshToken).where(RefreshToken.jti == payload["jti"]))
    if not row or row.revoked:
        if row:  # reuse of a rotated token -> revoke the whole family (possible theft)
            db.execute(update(RefreshToken).where(RefreshToken.user_id == row.user_id).values(revoked=True))
            db.commit()
        raise bad
    user = db.get(User, row.user_id)
    if not user or not user.is_active:
        raise bad
    row.revoked = True  # rotation
    db.commit()
    return _issue_tokens(db, user, bool(payload.get("remember")))


@router.post("/logout", response_model=MessageOut)
def logout(data: RefreshIn, db: Session = Depends(get_db)):
    payload = decode_token(data.refresh_token, "refresh")
    if payload:
        db.execute(update(RefreshToken).where(RefreshToken.jti == payload["jti"]).values(revoked=True))
        db.commit()
    return {"message": "Logged out."}


@router.post("/forgot-password", response_model=MessageOut, dependencies=[Depends(rate_limit(5, 60))])
def forgot_password(data: EmailIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    if user and user.is_verified and user.is_active:
        try:
            issue_otp(db, user.email, "reset")
        except HTTPException as e:
            if e.status_code != 429:
                raise
    return {"message": GENERIC_RESET_MSG}  # same answer either way (no account enumeration)


@router.post("/verify-reset-otp", response_model=ResetTokenOut, dependencies=[Depends(rate_limit(10, 60))])
def verify_reset_otp(data: VerifyOtpIn, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    if not user:
        raise HTTPException(400, "No active code. Please request a new one.")
    verify_otp(db, user.email, "reset", data.code)
    token = create_token(str(user.id), "reset", timedelta(minutes=10), ph=user.password_hash[-12:])[0]
    return {"reset_token": token, "message": "Code verified. Choose a new password."}


@router.post("/reset-password", response_model=MessageOut, dependencies=[Depends(rate_limit(5, 60))])
def reset_password(data: ResetPasswordIn, bg: BackgroundTasks, db: Session = Depends(get_db)):
    payload = decode_token(data.reset_token, "reset")
    user = db.get(User, int(payload["sub"])) if payload else None
    # 'ph' binds the token to the current password: it becomes single-use after a reset.
    if not user or payload.get("ph") != user.password_hash[-12:]:
        raise HTTPException(400, "Reset link expired. Please start again.")
    user.password_hash = hash_password(data.password)
    db.execute(update(RefreshToken).where(RefreshToken.user_id == user.id).values(revoked=True))
    db.commit()
    bg.add_task(send_notice, user.email, "Your password was changed",
                "Your password was reset successfully. If this wasn't you, reset it again immediately.")
    return {"message": "Password updated. Please log in with your new password."}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user
