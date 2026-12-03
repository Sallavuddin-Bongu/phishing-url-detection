"""Create (or promote) an administrator account from the command line.

    python -m app.create_admin --email admin@example.com --name "Admin" --password "Str0ng!Pass"
If --password is omitted you will be prompted (input hidden)."""
import argparse
import getpass

from sqlalchemy import select

from app.auth.schemas import check_password_strength
from app.core.security import hash_password
from app.database.models import User
from app.database.session import SessionLocal, init_db


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--email", required=True)
    ap.add_argument("--name", default="Administrator")
    ap.add_argument("--password")
    a = ap.parse_args()
    pw = a.password or getpass.getpass("Admin password: ")
    check_password_strength(pw)
    init_db()
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == a.email.lower()))
        if user:
            user.role, user.is_verified, user.is_active = "admin", True, True
            user.password_hash = hash_password(pw)
            print(f"Promoted existing user {user.email} to admin.")
        else:
            db.add(User(full_name=a.name, email=a.email.lower(), password_hash=hash_password(pw),
                        role="admin", is_verified=True, is_active=True))
            print(f"Created admin {a.email.lower()}.")
        db.commit()


if __name__ == "__main__":
    main()
