import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

PASSWORD_RULES = "at least 8 characters with an uppercase letter, a lowercase letter, a number and a symbol"


def check_password_strength(v: str) -> str:
    if (len(v) < 8 or len(v) > 128 or not re.search(r"[A-Z]", v) or not re.search(r"[a-z]", v)
            or not re.search(r"\d", v) or not re.search(r"[^A-Za-z0-9]", v)):
        raise ValueError(f"Password must be {PASSWORD_RULES}")
    return v


def clean_name_value(v: str) -> str:
    v = " ".join(v.split())
    if not re.fullmatch(r"[\w .'\-]{2,120}", v, re.UNICODE):
        raise ValueError("Name contains invalid characters")
    return v


def clean_phone_value(v: str | None) -> str | None:
    if v is None or not v.strip():
        return None
    if not re.fullmatch(r"\+?[0-9 \-]{7,20}", v.strip()):
        raise ValueError("Invalid phone number")
    return v.strip()


class PasswordPair(BaseModel):
    password: str
    confirm_password: str

    @field_validator("password")
    @classmethod
    def strong(cls, v: str) -> str:
        return check_password_strength(v)

    @model_validator(mode="after")
    def match(self):
        if self.password != self.confirm_password:
            raise ValueError("Passwords do not match")
        return self


class RegisterIn(PasswordPair):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    phone: str | None = Field(default=None, max_length=30)

    @field_validator("full_name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        return clean_name_value(v)

    @field_validator("phone")
    @classmethod
    def clean_phone(cls, v: str | None) -> str | None:
        return clean_phone_value(v)


class EmailIn(BaseModel):
    email: EmailStr


class ResendIn(EmailIn):
    purpose: Literal["register", "reset"] = "register"


class VerifyOtpIn(EmailIn):
    code: str = Field(pattern=r"^\d{6}$")


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = False


class RefreshIn(BaseModel):
    refresh_token: str


class ResetPasswordIn(PasswordPair):
    reset_token: str


class UserOut(BaseModel):
    id: int
    full_name: str
    email: str
    phone: str | None
    role: str
    is_active: bool
    is_verified: bool
    pending_email: str | None = None
    notify_security_alerts: bool
    notify_phishing_alerts: bool
    created_at: datetime
    last_login_at: datetime | None

    model_config = {"from_attributes": True}


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserOut


class MessageOut(BaseModel):
    message: str


class ResetTokenOut(BaseModel):
    reset_token: str
    message: str
