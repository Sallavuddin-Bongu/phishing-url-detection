"""Simple in-memory sliding-window rate limiter (per client IP + route).
For multi-instance production deployments swap the store for Redis."""
import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import HTTPException, Request

from app.config import settings

_hits: dict[str, deque] = defaultdict(deque)
_lock = Lock()


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    return fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "unknown")


def rate_limit(limit: int, window_seconds: int):
    def dependency(request: Request) -> None:
        if not settings.RATE_LIMIT_ENABLED:
            return
        key = f"{request.url.path}|{client_ip(request)}"
        now = time.monotonic()
        with _lock:
            q = _hits[key]
            while q and now - q[0] > window_seconds:
                q.popleft()
            if len(q) >= limit:
                retry = int(window_seconds - (now - q[0])) + 1
                raise HTTPException(429, "Too many requests. Please try again later.",
                                    headers={"Retry-After": str(retry)})
            q.append(now)
    return dependency


def reset_rate_limits() -> None:
    with _lock:
        _hits.clear()
