"""Look-alike (typosquatting / homograph) domain detection.

Catches domains that imitate a well-known brand, e.g.
  paypa1.com, amaz0n-in.com, sbi-onlinee.com, xn--pypal-4ve.com (Cyrillic 'а'), g00gle.com.

Purely text-based: no DNS or network calls.
"""
from __future__ import annotations

import unicodedata

from app.machine_learning.features import SHARED_HOSTING, registered_domain, split_parts, top_domains

# brand keyword -> official registered domains
BRANDS: dict[str, tuple[str, ...]] = {
    "google": ("google.com", "google.co.in", "youtube.com", "gmail.com"),
    "gmail": ("gmail.com", "google.com"),
    "youtube": ("youtube.com", "youtu.be"),
    "facebook": ("facebook.com", "fb.com"),
    "instagram": ("instagram.com",),
    "whatsapp": ("whatsapp.com", "whatsapp.net"),
    "microsoft": ("microsoft.com", "live.com", "office.com", "microsoftonline.com", "outlook.com"),
    "outlook": ("outlook.com", "live.com", "office.com"),
    "office365": ("office.com", "microsoft.com"),
    "apple": ("apple.com", "icloud.com"),
    "icloud": ("icloud.com", "apple.com"),
    "amazon": ("amazon.com", "amazon.in", "amazon.co.uk", "amazon.de", "amazonaws.com"),
    "flipkart": ("flipkart.com",),
    "paypal": ("paypal.com", "paypal.me"),
    "netflix": ("netflix.com",),
    "linkedin": ("linkedin.com",),
    "twitter": ("twitter.com", "x.com"),
    "telegram": ("telegram.org", "t.me"),
    "dropbox": ("dropbox.com",),
    "adobe": ("adobe.com",),
    "dhl": ("dhl.com", "dhl.de"),
    "fedex": ("fedex.com",),
    "ebay": ("ebay.com", "ebay.in"),
    "chase": ("chase.com",),
    "wellsfargo": ("wellsfargo.com",),
    "bankofamerica": ("bankofamerica.com",),
    "sbi": ("sbi.co.in", "onlinesbi.sbi", "onlinesbi.com", "sbicard.com"),
    "onlinesbi": ("onlinesbi.sbi", "onlinesbi.com", "sbi.co.in"),
    "hdfcbank": ("hdfcbank.com",),
    "icicibank": ("icicibank.com",),
    "axisbank": ("axisbank.com",),
    "kotak": ("kotak.com",),
    "paytm": ("paytm.com",),
    "phonepe": ("phonepe.com",),
    "irctc": ("irctc.co.in",),
    "incometax": ("incometax.gov.in",),
    "uidai": ("uidai.gov.in",),
    "binance": ("binance.com",),
    "coinbase": ("coinbase.com",),
    "steam": ("steampowered.com", "steamcommunity.com"),
    "github": ("github.com", "github.io"),
}
# brand keywords that are also ordinary words / too short for fuzzy matching
_NO_FUZZY = {"sbi", "dhl", "chase", "apple", "steam", "kotak"}

# extra words scammers glue onto a brand name ("paypalsecure", "sbionline", "amazonoffer")
_SCAM_WORDS = ("login", "logon", "signin", "secure", "security", "verify", "verification", "update", "account",
               "support", "help", "service", "online", "net", "web", "bank", "banking", "kyc", "pay", "payment",
               "refund", "reward", "rewards", "offer", "offers", "sale", "gift", "prize", "bonus", "free", "auth",
               "id", "alert", "confirm", "unlock", "billing", "wallet", "india", "in", "customer", "care", "app")
# characters attackers swap in (digit/symbol -> letter)
_SUBST = str.maketrans({"0": "o", "1": "l", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s"})
_SEQ = (("rn", "m"), ("vv", "w"), ("cl", "d"), ("ii", "u"))
# common non-Latin look-alikes (Cyrillic/Greek) -> Latin
_HOMO = {"а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ј": "j", "ԁ": "d",
         "ѕ": "s", "ɡ": "g", "ⅼ": "l", "ο": "o", "ν": "v", "α": "a", "ı": "i", "ӏ": "l", "ք": "q"}


def _levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def _decode_idna(host: str) -> str:
    try:
        return host.encode("ascii").decode("idna") if "xn--" in host else host
    except UnicodeError:
        return host


def _skeleton(label: str) -> str:
    s = "".join(_HOMO.get(c, c) for c in label.lower())
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    s = s.translate(_SUBST)
    for a, b in _SEQ:
        s = s.replace(a, b)
    return s


def _rest_is_scammy(tok: str, brand: str) -> bool:
    rest = tok.replace(brand, " ").split()
    return bool(rest) and all(any(r == w or r.startswith(w) or r.endswith(w) for w in _SCAM_WORDS) for r in rest)


def check_lookalike(url: str) -> dict:
    """Return {'is_lookalike': bool, ...details}. Official brand domains are never flagged."""
    host = split_parts(url)["host"]
    if not host:
        return {"is_lookalike": False}
    reg = registered_domain(url)
    official = {d for ds in BRANDS.values() for d in ds}
    if reg in official or any(host == d or host.endswith("." + d) for d in official):
        return {"is_lookalike": False}
    # Popular, established domains (top-100k list, excluding free hosting) are not treated as imitations.
    popular = reg in top_domains() and not any(host.endswith(h) for h in SHARED_HOSTING)

    unicode_host = _decode_idna(host)
    is_idn = unicode_host != host or any(ord(c) > 127 for c in host)
    labels = [l for l in unicode_host.split(".") if l]
    core = labels[:-1] if len(labels) > 1 else labels  # drop TLD
    tokens: list[str] = []
    for l in core:
        tokens.append(l)
        tokens.extend(t for t in l.replace("_", "-").split("-") if t)

    best = None
    for tok in tokens:
        sk = _skeleton(tok)
        for brand, domains in BRANDS.items():
            technique, score = None, 0.0
            if tok == brand:
                technique, score = "brand name used on an unrelated domain", 0.75
            elif is_idn and sk == brand:
                technique, score = "homograph attack (look-alike foreign characters)", 0.98
            elif sk == brand and tok != brand:
                technique, score = "character substitution (e.g. 0→o, 1→l, rn→m)", 0.95
            elif len(brand) >= 3 and brand in tok and _rest_is_scammy(tok, brand):
                technique, score = "brand name combined with extra words", 0.8
            elif brand not in _NO_FUZZY and len(brand) >= 5 and abs(len(sk) - len(brand)) <= 2:
                d = _levenshtein(sk, brand)
                if 0 < d <= (1 if len(brand) < 7 else 2):
                    technique, score = f"misspelling ({d} character{'s' if d > 1 else ''} different)", 0.9 - 0.05 * d
            if technique and popular and score < 0.95:
                technique = None  # e.g. googleapis.com: popular domain containing a brand name
            if technique and (best is None or score > best["similarity"]):
                best = {"is_lookalike": True, "target_brand": brand, "official_domain": domains[0],
                        "technique": technique, "similarity": round(score, 2), "matched_part": tok,
                        "unicode_host": unicode_host if is_idn else None}
    if best:
        return best
    if is_idn:
        return {"is_lookalike": True, "target_brand": None, "official_domain": None,
                "technique": "internationalised domain with non-Latin characters", "similarity": 0.5,
                "matched_part": unicode_host, "unicode_host": unicode_host}
    return {"is_lookalike": False}
