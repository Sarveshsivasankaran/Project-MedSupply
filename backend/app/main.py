"""FastAPI application for Project MedSupply AI Intelligence Platform."""

from __future__ import annotations

import json
import os
import sys
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, Literal

import httpx
from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError

_BACKEND_ROOT = str(Path(__file__).resolve().parent.parent)
if _BACKEND_ROOT not in sys.path:
    sys.path.insert(0, _BACKEND_ROOT)

from app.ai_copilot import (  # noqa: E402
    answer_supply_copilot,
    explain_transfer_with_ai,
    get_shadow_config,
    is_shadow_configured,
    parse_unstructured_telemetry,
)
from app.data_seed import get_challenge_dataset, get_regional_dataset  # noqa: E402
from app.engine import SupplyIntelligenceEngine, build_engine_from_induced_data  # noqa: E402
from app.models import (  # noqa: E402
    ActionDecisionRequest,
    AdvanceDayRequest,
    AiCopilotRequest,
    AiCopilotResponse,
    AiTransferBriefResponse,
    AiUnstructuredParseRequest,
    AiUnstructuredParseResponse,
    DashboardSnapshot,
    InduceDataRequest,
    InduceRow,
    SimulationConfig,
    StockAdjustRequest,
)

_IS_PROD = os.getenv("VERCEL_ENV") == "production" or os.getenv("MEDSUPPLY_ENV") == "production"

app = FastAPI(
    title="Project MedSupply API",
    description="AI-Powered Medicine Supply Intelligence, FEFO Expiry & LP Redistribution Engine",
    version="1.1.0",
    docs_url=None if _IS_PROD else "/docs",
    redoc_url=None if _IS_PROD else "/redoc",
    openapi_url=None if _IS_PROD else "/openapi.json",
)

_VERCEL_ORIGINS = [
    f"https://{host}"
    for env_key in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL")
    if (host := os.getenv(env_key, "").strip())
]
_DEFAULT_ORIGINS = [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:4173",
    "http://localhost:4173",
    *_VERCEL_ORIGINS,
]
_ENV_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_ENV_ORIGINS or _DEFAULT_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)

_MAX_FDA_RESPONSE_BYTES = 262_144
_MAX_REQUEST_BODY_BYTES = 524_288
_RATE_WINDOW_SEC = 60.0
_FDA_OK_TTL_SEC = 300.0
_FDA_FAIL_TTL_SEC = 30.0
_RATE_LIMIT_LOCK = threading.Lock()
_RATE_BUCKETS: dict[str, deque[float]] = {}

_OFFLINE_FDA_ITEMS = [
    {"generic_name": "Insulin Glargine", "status": "Regional Tightness", "availability": "Cold-chain allocation", "therapeutic_category": "Endocrinology", "updated": "WHO EML Reference"},
    {"generic_name": "Ceftriaxone Sodium Injection", "status": "Active Monitoring", "availability": "Lead time 3-5 days", "therapeutic_category": "Anti-infective", "updated": "WHO EML Reference"},
    {"generic_name": "Epinephrine 1mg/mL Ampoules", "status": "Critical Buffer", "availability": "Intermittent backorder", "therapeutic_category": "Emergency Care", "updated": "WHO EML Reference"},
]


def reset_rate_limiter() -> None:
    """Clear per-IP sliding-window request counters cleanly between tests."""
    with _RATE_LIMIT_LOCK:
        _RATE_BUCKETS.clear()


def _check_rate_limit(client_key: str) -> tuple[bool, int, int]:
    """Enforce bounded sliding-window rate limit for heavy AI/ingestion routes."""
    try:
        limit = max(1, int(os.getenv("MEDSUPPLY_RATE_LIMIT_PER_MIN", "120")))
    except ValueError:
        limit = 120
    now = time.monotonic()
    cutoff = now - _RATE_WINDOW_SEC
    with _RATE_LIMIT_LOCK:
        bucket = _RATE_BUCKETS.setdefault(client_key, deque())
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= limit:
            return False, limit, 0
        bucket.append(now)
        return True, limit, limit - len(bucket)


def _client_ip(request: Request) -> str:
    """Derive normalized client identifier from reverse-proxy or socket address."""
    fwd = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    if fwd:
        return fwd[:64]
    return request.client.host if request.client else "local"


def _apply_security_headers(request: Request, response: Response) -> Response:
    """Attach baseline OWASP security headers and disable caching on API responses."""
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
        response.headers.setdefault("Cache-Control", "no-store")
    return response


def _safe_value_error(exc: ValueError, fallback: str) -> str:
    """Return user-safe domain validation messages while blocking internal traces/secrets."""
    msg = str(exc).strip()
    lowered = msg.lower()
    if not msg or len(msg) > 160 or "\n" in msg or any(bad in lowered for bad in ("traceback", "file \"", "ibp_", "\\")):
        return fallback
    return msg


@app.middleware("http")
async def add_security_headers(request: Request, call_next: Any) -> Response:
    """Enforce body-size caps, route rate limits, and OWASP headers on every request."""
    raw_len = request.headers.get("content-length")
    if raw_len is not None:
        try:
            if int(raw_len) > _MAX_REQUEST_BODY_BYTES:
                return _apply_security_headers(
                    request,
                    JSONResponse({"detail": "Request payload exceeds 512 KB security limit"}, status_code=413),
                )
        except ValueError:
            return _apply_security_headers(
                request,
                JSONResponse({"detail": "Invalid Content-Length header"}, status_code=400),
            )

    if request.method in ("POST", "PUT", "PATCH"):
        body = await request.body()
        if len(body) > _MAX_REQUEST_BODY_BYTES:
            return _apply_security_headers(
                request,
                JSONResponse({"detail": "Request payload exceeds 512 KB security limit"}, status_code=413),
            )

    rate_headers: dict[str, str] = {}
    if request.method == "POST" and request.url.path.startswith(("/api/ai/", "/api/induce")):
        allowed, limit, remaining = _check_rate_limit(_client_ip(request))
        rate_headers = {"X-RateLimit-Limit": str(limit), "X-RateLimit-Remaining": str(remaining)}
        if not allowed:
            return _apply_security_headers(
                request,
                JSONResponse(
                    {"detail": "Rate limit exceeded. Please wait before retrying."},
                    status_code=429,
                    headers={"Retry-After": "60", **rate_headers},
                ),
            )

    response = await call_next(request)
    for k, v in rate_headers.items():
        response.headers.setdefault(k, v)
    return _apply_security_headers(request, response)


def _create_engine(
    scenario_id: Literal["challenge", "regional"],
    config: SimulationConfig | None = None,
) -> SupplyIntelligenceEngine:
    """Instantiate a seeded SupplyIntelligenceEngine for either benchmark or regional scenarios."""
    if scenario_id == "regional":
        facs, meds, batches, cons = get_regional_dataset()
        name = "Metro Regional Health Network (6 Facilities • 8 WHO EML Drugs)"
    else:
        facs, meds, batches, cons = get_challenge_dataset()
        name = "Challenge Benchmark Network (Facilities A, B, C • Medicines X, Y, Z)"
    return SupplyIntelligenceEngine(scenario_id, name, facs, meds, batches, cons, config or SimulationConfig(scenario_id=scenario_id))


_ENGINE: SupplyIntelligenceEngine = _create_engine("challenge")
_ENGINE_LOCK = threading.RLock()
_FDA_LOCK = threading.Lock()
_FDA_CACHE: dict[str, object] | None = None
_FDA_CACHE_TS = 0.0
_FDA_CACHE_TTL = _FDA_OK_TTL_SEC


@app.get("/api/health")
def health() -> dict[str, object]:
    """Report service health, optimizer backend, and non-secret AI configuration state."""
    _, model, _ = get_shadow_config()
    with _ENGINE_LOCK:
        scenario_id = _ENGINE.scenario_id
    return {
        "status": "ok",
        "engine": "scipy-highs-lp + holt-winters-fefo",
        "scenario": scenario_id,
        "ai_configured": is_shadow_configured(),
        "ai_model": model,
    }


@app.get("/api/snapshot", response_model=DashboardSnapshot)
def get_snapshot(scenario: Literal["challenge", "regional", "induced"] | None = Query(default=None)) -> DashboardSnapshot:
    """Return full workspace predictions, LP transfers, procurement orders & digital-twin snapshot."""
    global _ENGINE
    with _ENGINE_LOCK:
        if scenario == "induced" and _ENGINE.scenario_id != "induced":
            raise HTTPException(status_code=400, detail="No induced telemetry dataset is currently loaded")
        if scenario in ("challenge", "regional") and scenario != _ENGINE.scenario_id:
            _ENGINE = _create_engine(scenario)
        return _ENGINE.analyze()


@app.post("/api/simulate", response_model=DashboardSnapshot)
def update_simulation(config: SimulationConfig) -> DashboardSnapshot:
    """Apply interactive What-If stress parameters and recompute LP redistribution."""
    global _ENGINE
    with _ENGINE_LOCK:
        if config.scenario_id in ("challenge", "regional") and config.scenario_id != _ENGINE.scenario_id:
            _ENGINE = _create_engine(config.scenario_id, config)
        else:
            _ENGINE.config = config
        return _ENGINE.analyze()


@app.post("/api/reset", response_model=DashboardSnapshot)
def reset_scenario(scenario: Literal["challenge", "regional", "induced"] = Query(default="challenge")) -> DashboardSnapshot:
    """Reset the active simulation back to Day 0 defaults for the selected scenario."""
    global _ENGINE
    with _ENGINE_LOCK:
        target: Literal["challenge", "regional"] = "challenge" if scenario == "induced" else scenario
        _ENGINE = _create_engine(target)
        return _ENGINE.analyze()


@app.post("/api/advance-day", response_model=DashboardSnapshot)
def advance_simulation_day(req: AdvanceDayRequest) -> DashboardSnapshot:
    """Advance both AI-managed and baseline twin simulations forward by 1–30 days."""
    with _ENGINE_LOCK:
        return _ENGINE.advance_days(req.days)


@app.post("/api/induce", response_model=DashboardSnapshot)
def induce_real_data(req: InduceDataRequest) -> DashboardSnapshot:
    """Ingest real-world hospital CSV or JSON rows into a live optimization engine."""
    global _ENGINE
    try:
        new_engine = build_engine_from_induced_data(req)
        with _ENGINE_LOCK:
            _ENGINE = new_engine
            return _ENGINE.analyze()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=_safe_value_error(exc, "Invalid telemetry dataset input.")) from exc


@app.post("/api/transfers/{transfer_id}/decision", response_model=DashboardSnapshot)
def decide_transfer(transfer_id: str, req: ActionDecisionRequest) -> DashboardSnapshot:
    """Approve or dismiss an LP-recommended inter-facility transfer."""
    with _ENGINE_LOCK:
        try:
            return _ENGINE.apply_transfer_decision(transfer_id, req.decision)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail="Requested transfer proposal was not found") from exc


@app.post("/api/procurements/{po_id}/decision", response_model=DashboardSnapshot)
def decide_procurement(po_id: str, req: ActionDecisionRequest) -> DashboardSnapshot:
    """Approve or dismiss an EOQ supplier procurement recommendation."""
    with _ENGINE_LOCK:
        try:
            return _ENGINE.apply_procurement_decision(po_id, req.decision)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail="Requested procurement order was not found") from exc


@app.post("/api/inventory/adjust", response_model=DashboardSnapshot)
def adjust_inventory(req: StockAdjustRequest) -> DashboardSnapshot:
    """Manually adjust facility batch stock levels symmetrically across both twins."""
    with _ENGINE_LOCK:
        try:
            return _ENGINE.adjust_stock(req.facility_id, req.medicine_id, req.delta_units, req.expiry_days, req.reason)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=_safe_value_error(exc, "Invalid inventory adjustment request.")) from exc


def _fetch_fda_response() -> httpx.Response:
    """Perform redirect-disabled HTTP GET to openFDA Drug Shortages endpoint."""
    with httpx.Client(follow_redirects=False, timeout=2.5) as client:
        return client.get(
            "https://api.fda.gov/drug/shortages.json?limit=5",
            headers={"User-Agent": "Project-MedSupply/1.0"},
        )


def _fetch_openfda_shortages() -> tuple[dict[str, object], float]:
    """Query live openFDA Drug Shortages API with strict byte cap and redirect blocking."""
    try:
        resp = _fetch_fda_response()
        if resp.status_code != 200 or len(resp.content) > _MAX_FDA_RESPONSE_BYTES:
            raise ValueError("FDA shortage response rejected")
        payload = resp.json()
        items = [
            {
                "generic_name": str(item.get("generic_name", "Unknown")),
                "status": str(item.get("status", "Current")),
                "availability": str(item.get("availability", "Limited")),
                "therapeutic_category": ", ".join(str(c) for c in item.get("therapeutic_category", [])[:2]) or "Essential Medicine",
                "updated": str(item.get("update_date", "2026")),
            }
            for item in payload.get("results", [])
            if isinstance(item, dict)
        ]
        return {"source": "openfda-live", "items": items}, _FDA_OK_TTL_SEC
    except (httpx.HTTPError, OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError, TypeError, AttributeError):
        return {"source": "offline-reference", "items": _OFFLINE_FDA_ITEMS}, _FDA_FAIL_TTL_SEC


@app.get("/api/fda-shortages")
def get_fda_shortages_context() -> dict[str, object]:
    """Fetch cached live openFDA Drug Shortages context with deterministic offline fallback."""
    global _FDA_CACHE, _FDA_CACHE_TS, _FDA_CACHE_TTL
    now = time.monotonic()
    with _FDA_LOCK:
        if _FDA_CACHE is not None and (now - _FDA_CACHE_TS) < _FDA_CACHE_TTL:
            return _FDA_CACHE

    result, ttl = _fetch_openfda_shortages()
    with _FDA_LOCK:
        _FDA_CACHE = result
        _FDA_CACHE_TS = time.monotonic()
        _FDA_CACHE_TTL = ttl
    return result


@app.post("/api/ai/copilot", response_model=AiCopilotResponse)
def run_ai_copilot(req: AiCopilotRequest) -> AiCopilotResponse:
    """Answer multi-turn clinical supply-chain questions grounded in live state & user context."""
    with _ENGINE_LOCK:
        snapshot = _ENGINE.analyze()
    history_dicts = [h.model_dump() for h in req.history]
    result = answer_supply_copilot(req.question, snapshot, req.active_tab, history_dicts)
    return AiCopilotResponse(
        answer=str(result["answer"]),
        mode=result["mode"],
        model=str(result["model"]),
        fallback_reason=result.get("fallback_reason"),
        suggested_actions=result.get("suggested_actions", []),
    )


@app.post("/api/ai/transfers/{transfer_id}/explain", response_model=AiTransferBriefResponse)
def explain_transfer_ai(transfer_id: str) -> AiTransferBriefResponse:
    """Generate a clinical transfer authorization memo for a proposed redistribution."""
    with _ENGINE_LOCK:
        snapshot = _ENGINE.analyze()
    try:
        result = explain_transfer_with_ai(transfer_id, snapshot)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="Requested transfer proposal was not found") from exc
    return AiTransferBriefResponse(
        transfer_id=transfer_id,
        brief=str(result["brief"]),
        mode=result["mode"],
        model=str(result["model"]),
        fallback_reason=result.get("fallback_reason"),
    )


@app.post("/api/ai/induce-text", response_model=AiUnstructuredParseResponse)
def ai_parse_and_induce(req: AiUnstructuredParseRequest) -> AiUnstructuredParseResponse:
    """Extract structured hospital inventory rows from clinical prose and induce into the engine."""
    global _ENGINE
    try:
        parsed = parse_unstructured_telemetry(req.raw_text)
        rows = [InduceRow(**item) for item in parsed["rows"]]
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=_safe_value_error(exc, "Unable to parse clinical telemetry text.")) from exc
    except (ValidationError, TypeError, KeyError) as exc:
        raise HTTPException(status_code=400, detail="Unable to extract valid numeric inventory fields from telemetry text.") from exc

    snapshot: DashboardSnapshot | None = None
    if req.induce_immediately:
        try:
            new_engine = build_engine_from_induced_data(InduceDataRequest(dataset_name=req.dataset_name, rows=rows))
            with _ENGINE_LOCK:
                _ENGINE = new_engine
                snapshot = _ENGINE.analyze()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=_safe_value_error(exc, "Invalid induced telemetry batch.")) from exc

    return AiUnstructuredParseResponse(
        parsed_rows=rows,
        mode=parsed["mode"],
        model=str(parsed["model"]),
        fallback_reason=parsed.get("fallback_reason"),
        snapshot=snapshot,
    )
