"""
app/core/security.py — Bearer token authentication and failure throttling.

Follows the constant-time hmac.compare_digest and sliding-window rate-limit
patterns from MARK LVIII's core/cloud.py and dashboard/server.py.
"""
from __future__ import annotations

import hmac
import threading
import time
from collections import defaultdict

from fastapi import Header, HTTPException, Query, Request, status

from app.core.config import settings

_MAX_FAILS = 10
_WINDOW_SECONDS = 15 * 60
_failures: dict[str, list[float]] = defaultdict(list)
_lock = threading.Lock()


def _client_key(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    if forwarded:
        return forwarded
    return request.client.host if request.client else "unknown"


def _is_throttled(ip: str) -> bool:
    now = time.monotonic()
    with _lock:
        recent = [ts for ts in _failures.get(ip, []) if now - ts < _WINDOW_SECONDS]
        _failures[ip] = recent
        return len(recent) >= _MAX_FAILS


def _record_failure(ip: str) -> None:
    now = time.monotonic()
    with _lock:
        _failures[ip] = [ts for ts in _failures.get(ip, []) if now - ts < _WINDOW_SECONDS] + [now]


def _clear_failures(ip: str) -> None:
    with _lock:
        _failures.pop(ip, None)


def verify_token_value(token: str) -> bool:
    expected = settings.backend_auth_token
    if not expected:
        return settings.allow_unauthenticated_dev
    if not token:
        return False
    return hmac.compare_digest(token.strip(), expected)


async def require_auth(
    request: Request,
    authorization: str | None = Header(default=None),
) -> None:
    """FastAPI dependency protecting REST endpoints with Bearer auth."""
    if not settings.backend_auth_token:
        if settings.allow_unauthenticated_dev:
            return
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="BACKEND_AUTH_TOKEN is not configured on the server.",
        )

    ip = _client_key(request)
    if _is_throttled(ip):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed authentication attempts. Try again later.",
        )

    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not verify_token_value(token):
        _record_failure(ip)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    _clear_failures(ip)


def verify_ws_token(client_ip: str, token: str | None = Query(default=None)) -> tuple[bool, str]:
    """Verify WebSocket query token or open dev mode."""
    if not settings.backend_auth_token:
        if settings.allow_unauthenticated_dev:
            return True, ""
        return False, "BACKEND_AUTH_TOKEN is not configured on the server."
    if _is_throttled(client_ip):
        return False, "Too many failed authentication attempts."
    if not verify_token_value(token or ""):
        _record_failure(client_ip)
        return False, "Invalid or missing token."
    _clear_failures(client_ip)
    return True, ""
