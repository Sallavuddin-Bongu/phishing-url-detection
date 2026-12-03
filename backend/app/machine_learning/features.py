"""URL feature extraction.

The SAME function is used for training and for live prediction, so the model
always sees features computed in exactly the same way.

Important: the URL is never visited. Every feature is computed from the text
of the URL only (lexical analysis), so scanning is safe against SSRF.
"""
from __future__ import annotations

import ipaddress
import math
import os
import re
from collections import Counter
from urllib.parse import urlsplit

SUSPICIOUS_KEYWORDS = (
    "login", "signin", "sign-in", "logon", "verify", "verification", "account",
    "update", "secure", "security", "banking", "bank", "confirm", "password",
    "webscr", "ebayisapi", "wallet", "paypal", "suspend", "unlock", "billing",
    "invoice", "recover", "authenticate", "validation", "webmail", "free", "bonus",
)
SHORTENERS = (
    "bit.ly", "goo.gl", "tinyurl.com", "t.co", "ow.ly", "is.gd", "buff.ly",
    "adf.ly", "bitly.com", "cutt.ly", "rebrand.ly", "shorte.st", "tiny.cc",
    "rb.gy", "s.id", "t.ly", "v.gd", "x.co", "lnkd.in", "db.tt", "qr.ae",
    "bl.ink", "short.io", "soo.gd", "clck.ru",
)
# TLDs frequently abused in phishing campaigns (public threat reports).
RISKY_TLDS = (
    "tk", "ml", "ga", "cf", "gq", "xyz", "top", "work", "click", "link", "zip",
    "review", "country", "kim", "science", "party", "gdn", "loan", "men",
    "date", "racing", "win", "bid", "stream", "download", "info", "biz", "ru", "cn",
)
SPECIAL_CHARS = set("@~!$%^*()+=[]{}|\\;:'\",<>`#&")
_HEX_RE = re.compile(r"[0-9a-f]{16,}")
_REDIRECT_RE = re.compile(r"(redirect|redir|url=|next=|return=|goto=|dest=|continue=)", re.I)

FEATURE_NAMES = [
    "url_length", "domain_length", "path_length", "query_length",
    "num_dots", "num_hyphens", "num_underscores", "num_slashes",
    "num_digits", "digit_ratio", "num_special_chars", "num_subdomains",
    "num_params", "has_at_symbol", "has_ip_address", "has_port",
    "suspicious_keyword_count", "is_shortened", "has_double_slash_in_path",
    "has_redirect_pattern", "risky_tld", "domain_has_digits", "domain_hyphens",
    "domain_entropy", "url_entropy", "longest_token", "has_hex_string",
    "path_depth", "has_php_or_exe", "brand_in_subdomain", "tld_length",
    "domain_in_top_list",
]

# Free hosting / shared platforms: anyone can publish there, so their popularity
# says nothing about a specific page. They are excluded from the reputation list.
SHARED_HOSTING = {
    "weebly.com", "blogspot.com", "wixsite.com", "wix.com", "000webhostapp.com", "github.io",
    "firebaseapp.com", "web.app", "netlify.app", "herokuapp.com", "vercel.app", "pages.dev",
    "wordpress.com", "sites.google.com", "googleusercontent.com", "appspot.com", "azurewebsites.net",
    "glitch.me", "repl.co", "webflow.io", "square.site", "godaddysites.com", "yolasite.com",
    "jimdo.com", "tripod.com", "angelfire.com", "ucoz.com", "narod.ru", "free.fr", "bit.ly",
    "tinyurl.com", "goo.gl", "t.co", "ow.ly", "is.gd", "cutt.ly", "rebrand.ly", "dropboxusercontent.com",
    "storage.googleapis.com", "amazonaws.com", "cloudfront.net", "ngrok.io", "duckdns.org", "no-ip.com",
    "galeon.com", "freehostia.com", "byethost.com", "altervista.org", "livejournal.com", "tumblr.com",
}
_TOP_DOMAINS: set[str] | None = None


def top_domains() -> set[str]:
    """Offline popularity list (top-100k registered domains, public dataset).
    Loaded once from disk; never fetched at request time."""
    global _TOP_DOMAINS
    if _TOP_DOMAINS is None:
        path = os.path.join(os.path.dirname(__file__), "data", "top_domains.txt")
        try:
            with open(path, encoding="utf-8") as fh:
                _TOP_DOMAINS = {l.strip().lower() for l in fh if l.strip()} - SHARED_HOSTING
        except FileNotFoundError:
            _TOP_DOMAINS = set()
    return _TOP_DOMAINS

BRANDS = ("paypal", "apple", "google", "microsoft", "amazon", "facebook", "netflix",
          "ebay", "dropbox", "outlook", "office365", "wellsfargo", "chase", "instagram",
          "whatsapp", "bankofamerica", "icloud", "linkedin", "dhl", "adobe")


def normalize_url(url: str) -> str:
    """Strip scheme and leading 'www.' so training data (mostly scheme-less)
    and user input (usually with https://) are represented identically."""
    u = url.strip()
    u = re.sub(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", "", u)
    u = re.sub(r"^www\d?\.", "", u, flags=re.I)
    # Trailing slashes are a formatting artefact in public datasets (legit rows
    # often end with "/", malicious ones not) - remove so the model can't cheat.
    return u.rstrip("/")


def _entropy(s: str) -> float:
    if not s:
        return 0.0
    counts = Counter(s)
    n = len(s)
    return -sum(c / n * math.log2(c / n) for c in counts.values())


def _is_ip(host: str) -> bool:
    try:
        ipaddress.ip_address(host.strip("[]"))
        return True
    except ValueError:
        # decimal / hex encoded IPs such as 0x7f000001 or 3232235777
        return bool(re.fullmatch(r"(0x[0-9a-f]+|\d{8,10})", host, re.I))


def split_parts(url: str) -> dict:
    norm = normalize_url(url)
    try:
        parts = urlsplit("http://" + norm)
        host = (parts.hostname or "").lower()
    except ValueError:  # malformed (e.g. broken IPv6 brackets) -> manual fallback
        cleaned = norm.replace("[", "").replace("]", "")
        parts = urlsplit("http://" + cleaned)
        host = (parts.hostname or "").lower()
    return {"norm": norm, "host": host, "path": parts.path or "", "query": parts.query or "",
            "port": parts.port if _safe_port(parts) else None}


def _safe_port(parts) -> bool:
    try:
        return parts.port is not None
    except ValueError:
        return False


def extract_features(url: str) -> dict[str, float]:
    p = split_parts(url)
    norm, host, path, query = p["norm"], p["host"], p["path"], p["query"]
    lower = norm.lower()
    labels = [x for x in host.split(".") if x]
    is_ip = _is_ip(host)
    tld = labels[-1] if labels and not is_ip else ""
    sub_labels = labels[:-2] if len(labels) > 2 and not is_ip else []
    tokens = [t for t in re.split(r"[/.?=&_\-]", lower) if t]

    f = {
        "url_length": len(norm),
        "domain_length": len(host),
        "path_length": len(path),
        "query_length": len(query),
        "num_dots": norm.count("."),
        "num_hyphens": norm.count("-"),
        "num_underscores": norm.count("_"),
        "num_slashes": norm.count("/"),
        "num_digits": sum(c.isdigit() for c in norm),
        "digit_ratio": (sum(c.isdigit() for c in norm) / len(norm)) if norm else 0.0,
        "num_special_chars": sum(c in SPECIAL_CHARS for c in norm),
        "num_subdomains": len(sub_labels),
        "num_params": len([q for q in query.split("&") if q]) if query else 0,
        "has_at_symbol": int("@" in norm),
        "has_ip_address": int(is_ip),
        "has_port": int(p["port"] is not None),
        "suspicious_keyword_count": sum(k in lower for k in SUSPICIOUS_KEYWORDS),
        "is_shortened": int(any(host == s or host.endswith("." + s) for s in SHORTENERS)),
        "has_double_slash_in_path": int("//" in path),
        "has_redirect_pattern": int(bool(_REDIRECT_RE.search(lower)) or "http" in lower[4:]),
        "risky_tld": int(tld in RISKY_TLDS),
        "domain_has_digits": int(any(c.isdigit() for c in host)) if not is_ip else 0,
        "domain_hyphens": host.count("-"),
        "domain_entropy": round(_entropy(host), 4),
        "url_entropy": round(_entropy(lower), 4),
        "longest_token": max((len(t) for t in tokens), default=0),
        "has_hex_string": int(bool(_HEX_RE.search(lower))),
        "path_depth": len([x for x in path.split("/") if x]),
        "has_php_or_exe": int(bool(re.search(r"\.(php|exe|scr|zip|js|cgi)(\b|$)", path.lower()))),
        "brand_in_subdomain": int(any(b in ".".join(sub_labels) or b in path.lower() for b in BRANDS)
                                  and not any(host == f"{b}.com" or host.endswith(f".{b}.com") for b in BRANDS)),
        "tld_length": len(tld),
        "domain_in_top_list": int(not is_ip and registered_domain(url) in top_domains()
                                  and not any(host.endswith(h) for h in SHARED_HOSTING)),
    }
    return {k: float(f[k]) for k in FEATURE_NAMES}


def feature_vector(url: str) -> list[float]:
    f = extract_features(url)
    return [f[k] for k in FEATURE_NAMES]


def registered_domain(url: str) -> str:
    """Approximate registered domain (last two labels, three for ccSLDs like co.uk).
    Used for domain-aware train/test splitting to prevent leakage."""
    host = split_parts(url)["host"]
    labels = host.split(".")
    if _is_ip(host) or len(labels) <= 2:
        return host
    if len(labels[-1]) == 2 and labels[-2] in {"co", "com", "ac", "gov", "org", "net", "edu", "ne", "or"}:
        return ".".join(labels[-3:])
    return ".".join(labels[-2:])
