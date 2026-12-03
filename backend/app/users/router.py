from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.auth.schemas import MessageOut, PasswordPair, UserOut, clean_name_value, clean_phone_value
from app.core.deps import get_current_user
from app.core.email import send_notice
from app.core.rate_limit import rate_limit
from app.core.security import hash_password, verify_password
from app.database.models import RefreshToken, User
from app.database.session import get_db
from app.otp.service import issue_otp, verify_otp

router = APIRouter(prefix="/api/profile", tags=["profile"])


class ProfileUpdate(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    phone: str | None = None

    @field_validator("full_name")
    @classmethod
    def _name(cls, v: str) -> str:
        return clean_name_value(v)

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str | None) -> str | None:
        return clean_phone_value(v)


class EmailChangeIn(BaseModel):
    new_email: EmailStr
    current_password: str


class CodeIn(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")


class ChangePasswordIn(PasswordPair):
    current_password: str


class NotificationsIn(BaseModel):
    notify_security_alerts: bool
    notify_phishing_alerts: bool


def alert(bg: BackgroundTasks, user: User, subject: str, text: str) -> None:
    if user.notify_security_alerts:
        bg.add_task(send_notice, user.email, subject, text)


@router.get("", response_model=UserOut)
def get_profile(user: User = Depends(get_current_user)):
    return user


@router.put("", response_model=UserOut)
def update_profile(data: ProfileUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.full_name, user.phone = data.full_name, data.phone
    db.commit()
    return user


@router.post("/email", response_model=MessageOut, dependencies=[Depends(rate_limit(5, 60))])
def request_email_change(data: EmailChangeIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(400, "Current password is incorrect.")
    new = data.new_email.lower()
    if new == user.email:
        raise HTTPException(400, "That is already your email address.")
    if db.scalar(select(User).where(User.email == new)):
        raise HTTPException(409, "That email is already in use.")
    user.pending_email = new
    db.commit()
    issue_otp(db, new, "email_change", enforce_cooldown=False)
    return {"message": f"We sent a 6-digit code to {new}."}


@router.post("/email/verify", response_model=UserOut, dependencies=[Depends(rate_limit(10, 60))])
def confirm_email_change(data: CodeIn, bg: BackgroundTasks, user: User = Depends(get_current_user),
                         db: Session = Depends(get_db)):
    if not user.pending_email:
        raise HTTPException(400, "No email change in progress.")
    verify_otp(db, user.pending_email, "email_change", data.code)
    if db.scalar(select(User).where(User.email == user.pending_email)):
        raise HTTPException(409, "That email is already in use.")
    old = user.email
    user.email, user.pending_email = user.pending_email, None
    db.commit()
    bg.add_task(send_notice, old, "Your email was changed",
                f"Your account email was changed to {user.email}. If this wasn't you, contact support.")
    return user


@router.post("/password", response_model=MessageOut, dependencies=[Depends(rate_limit(5, 60))])
def change_password(data: ChangePasswordIn, bg: BackgroundTasks, user: User = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(400, "Current password is incorrect.")
    user.password_hash = hash_password(data.password)
    db.execute(update(RefreshToken).where(RefreshToken.user_id == user.id).values(revoked=True))
    db.commit()
    bg.add_task(send_notice, user.email, "Your password was changed",
                "Your password was changed. If this wasn't you, reset your password immediately.")
    return {"message": "Password changed. Please log in again."}


@router.put("/notifications", response_model=UserOut)
def update_notifications(data: NotificationsIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.notify_security_alerts = data.notify_security_alerts
    user.notify_phishing_alerts = data.notify_phishing_alerts
    db.commit()
    return user
