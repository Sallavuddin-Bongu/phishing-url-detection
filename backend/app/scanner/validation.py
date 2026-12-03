"""URL input validation. The backend NEVER fetches/visits submitted URLs:
analysis is purely lexical, so SSRF / DNS-rebinding / redirect attacks don't apply."""
import ipaddress
import re
from urllib.parse import urlsplit

from fastapi import HTTPException

MAX_URL_LENGTH = 2048
_LABEL = re.compile(r"^(?!-)[a-z0-9-]{1,63}(?<!-)$", re.I)


def validate_url(raw: str) -> str:
    url = (raw or "").strip()
    if not url:
        raise HTTPException(422, "Please enter a URL.")
    if len(url) > MAX_URL_LENGTH:
        raise HTTPException(422, f"URL is too long (max {MAX_URL_LENGTH} characters).")
    if re.search(r"[\s\x00-\x1f\x7f]", url):
        raise HTTPException(422, "URL must not contain spaces or control characters.")
    if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", url):
        if re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:(?!\d)", url):  # javascript:, data:, mailto: ...
            raise HTTPException(422, "Only http:// and https:// URLs can be scanned.")
        url = "http://" + url
    try:
        parts = urlsplit(url)
        host = parts.hostname or ""
        _ = parts.port
    except ValueError:
        raise HTTPException(422, "This does not look like a valid URL.")
    if parts.scheme.lower() not in {"http", "https"}:
        raise HTTPException(422, "Only http:// and https:// URLs can be scanned.")
    if not host:
        raise HTTPException(422, "The URL has no domain name.")
    try:
        ipaddress.ip_address(host)
        return url
    except ValueError:
        pass
    try:
        ascii_host = host.encode("idna").decode("ascii")
    except UnicodeError:
        raise HTTPException(422, "The domain name is not valid.")
    labels = ascii_host.rstrip(".").split(".")
    if len(labels) < 2 or not all(_LABEL.match(l) for l in labels) or labels[-1].isdigit():
        raise HTTPException(422, "The domain name is not valid (example: https://www.example.com).")
    return url
