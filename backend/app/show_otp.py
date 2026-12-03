"""DEVELOPMENT helper (EMAIL_BACKEND=file): show the newest code saved in backend/dev_mailbox/.

    python -m app.show_otp                      # newest email
    python -m app.show_otp you@gmail.com        # newest email for that address
"""
import email
import re
import sys
from email import policy

from app.config import settings


def main() -> None:
    folder = settings.DEV_MAILBOX_DIR
    files = sorted(folder.glob("*.eml")) if folder.exists() else []
    if len(sys.argv) > 1:
        tag = sys.argv[1].lower().replace("@", "_at_")
        files = [f for f in files if tag in f.name.lower()]
    if not files:
        print(f"No emails in {folder}. (Is EMAIL_BACKEND=file? Did you register first?)")
        return
    msg = email.message_from_bytes(files[-1].read_bytes(), policy=policy.default)
    body = msg.get_body(("plain",)).get_content()
    code = re.search(r"\b(\d{6})\b", body)
    print(f"To:      {msg['To']}\nSubject: {msg['Subject']}\nFile:    {files[-1].name}")
    print(f"\n  >>> CODE: {code.group(1)} <<<\n" if code else f"\n{body}\n")


if __name__ == "__main__":
    main()
