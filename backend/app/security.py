"""OWASP HTTP perimeter hardening, sliding-window rate limits,
CWE-209 handlers, and input sanitization."""

from __future__ import annotations

import os
import re
import threading
import time
import uuid
from collections import OrderedDict, deque
from typing import Any

from fastapi import Request, Response
from fastapi.responses import JSONResponse
from starlette.requests import ClientDisconnect
from starlette.types import ASGIApp, Message, Receive, Scope, Send

MAX_REQUEST_BODY_BYTES = 524_288
_REQUEST_ID_HEADER = "x-request-id"
_RATE_WINDOW_SEC = 60.0
_RATE_LIMIT_LOCK = threading.Lock()
_MAX_RATE_CLIENTS = 4096
_RATE_BUCKETS: OrderedDict[str, deque[float]] = OrderedDict()
_CLOSING_TAG_RE = re.compile(
    r"</\s*(?:user_query|operator_query|clinical_dispatch|raw_telemetry)\s*>", re.I
)


def reset_rate_limiter() -> None:
    """Clear per-IP sliding-window request counters cleanly between tests."""
    with _RATE_LIMIT_LOCK:
        _RATE_BUCKETS.clear()


def check_rate_limit(client_key: str) -> tuple[bool, int, int]:
    """Enforce bounded sliding-window rate limit for heavy AI/ingestion routes."""
    try:
        limit = max(1, int(os.getenv("MEDSUPPLY_RATE_LIMIT_PER_MIN", "120")))
    except ValueError:
        limit = 120
    with _RATE_LIMIT_LOCK:
        now = time.monotonic()
        cutoff = now - _RATE_WINDOW_SEC
        # Clients are ordered by their most recent accepted request.
        while _RATE_BUCKETS and next(iter(_RATE_BUCKETS.values()))[-1] <= cutoff:
            _RATE_BUCKETS.popitem(last=False)
        if client_key not in _RATE_BUCKETS and len(_RATE_BUCKETS) >= _MAX_RATE_CLIENTS:
            return False, limit, 0
        bucket = _RATE_BUCKETS.setdefault(client_key, deque())
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if len(bucket) >= limit:
            return False, limit, 0
        bucket.append(now)
        _RATE_BUCKETS.move_to_end(client_key)
        return True, limit, limit - len(bucket)


def client_ip(request: Request) -> str:
    """Derive normalized client identifier from reverse-proxy or socket address."""
    fwd = (
        request.headers.get("x-vercel-forwarded-for", "").split(",")[0].strip()
        if os.getenv("VERCEL") == "1"
        else ""
    )
    if fwd:
        return fwd[:64]
    return request.client.host if request.client else "local"


def apply_security_headers(request: Request, response: Response) -> Response:
    """Attach baseline OWASP security headers and disable caching on API responses."""
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if request.url.path.startswith("/api/"):
        response.headers.setdefault(
            "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
        )
        response.headers.setdefault("Cache-Control", "no-store")
    return response


def safe_value_error(exc: ValueError, fallback: str) -> str:
    """Return user-safe domain validation messages while blocking internal traces/secrets."""
    msg = str(exc).strip()
    lowered = msg.lower()
    if (
        not msg
        or len(msg) > 160
        or "\n" in msg
        or any(bad in lowered for bad in ("traceback", 'file "', "ibp_", "\\"))
    ):
        return fallback
    return msg


def sanitize_control_chars(text: str, max_len: int, *, allow_newlines: bool = False) -> str:
    """Strip unsafe ASCII control characters (0-31, 127) and prompt-delimiter breakout tags."""
    cleaned = "".join(
        ch
        for ch in text
        if (ch == "\n" and allow_newlines) or (ch == "\t") or (ord(ch) >= 32 and ord(ch) != 127)
    )
    cleaned = _CLOSING_TAG_RE.sub("", cleaned)
    return cleaned.strip()[:max_len]


def _validate_content_length(request: Request) -> JSONResponse | None:
    """Reject oversized or malformed Content-Length headers prior to route execution."""
    raw_len = request.headers.get("content-length")
    if raw_len is None:
        return None
    try:
        if not raw_len.isascii() or not raw_len.isdecimal():
            raise ValueError("invalid length")
        if int(raw_len) > MAX_REQUEST_BODY_BYTES:
            return JSONResponse(
                {"detail": "Request payload exceeds 512 KB security limit"}, status_code=413
            )
    except ValueError:
        return JSONResponse({"detail": "Invalid Content-Length header"}, status_code=400)
    return None


class RequestBodyLimit:
    """Keep at most one capped request body in memory before dispatching a write."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request = Request(scope, receive)
        error = _validate_content_length(request)
        if error is not None:
            await apply_security_headers(request, error)(scope, receive, send)
            return
        if request.method not in {"POST", "PUT", "PATCH"}:
            await self.app(scope, receive, send)
            return
        body = bytearray()
        try:
            async for chunk in request.stream():
                if len(body) + len(chunk) > MAX_REQUEST_BODY_BYTES:
                    error = JSONResponse(
                        {"detail": "Request payload exceeds 512 KB security limit"}, status_code=413
                    )
                    await apply_security_headers(request, error)(scope, receive, send)
                    return
                body.extend(chunk)
        except ClientDisconnect:
            return
        buffered: bytes | None = bytes(body)
        body.clear()

        async def replay() -> Message:
            nonlocal buffered
            if buffered is None:
                return await receive()
            chunk, buffered = buffered, None
            return {"type": "http.request", "body": chunk, "more_body": False}

        await self.app(scope, replay, send)


async def enforce_request_limits(request: Request, call_next: Any) -> Response:
    """Rate-limit expensive routes, attach request IDs, and set security headers on responses."""
    rate_headers: dict[str, str] = {}
    request_id = request.headers.get(_REQUEST_ID_HEADER) or uuid.uuid4().hex

    # Rate-limit all state-changing POST /api/ endpoints (not just AI/induce).
    if request.method == "POST" and request.url.path.startswith("/api/"):
        allowed, limit, remaining = check_rate_limit(client_ip(request))
        rate_headers = {
            "X-RateLimit-Limit": str(limit),
            "X-RateLimit-Remaining": str(remaining),
        }
        if not allowed:
            return apply_security_headers(
                request,
                JSONResponse(
                    {"detail": "Rate limit exceeded. Please wait before retrying."},
                    status_code=429,
                    headers={"Retry-After": "60", **rate_headers, _REQUEST_ID_HEADER: request_id},
                ),
            )

    response = await call_next(request)
    response.headers[_REQUEST_ID_HEADER] = request_id
    for k, v in rate_headers.items():
        response.headers.setdefault(k, v)
    return apply_security_headers(request, response)


async def global_exception_handler(_request: Request, _exc: Exception) -> JSONResponse:
    """CWE-209 compliant fallback handler returning opaque 500 JSON without trace leakage."""
    return JSONResponse({"detail": "Internal server error"}, status_code=500)
