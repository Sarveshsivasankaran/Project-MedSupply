"""FastAPI application for Project MedSupply AI Intelligence Platform."""

from __future__ import annotations

import json
import os
import sys
import threading
import time
from pathlib import Path
from typing import Annotated, Any, Literal

import httpx
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError

_BACKEND_ROOT = str(Path(__file__).resolve().parent.parent)
if _BACKEND_ROOT not in sys.path:
    sys.path.insert(0, _BACKEND_ROOT)

from app.ai_copilot import (  # noqa: E402  # pylint: disable=wrong-import-position
    answer_supply_copilot,
    explain_transfer_with_ai,
    get_shadow_config,
    is_shadow_configured,
    parse_unstructured_telemetry,
)
from app.engine import build_engine_from_induced_data  # noqa: E402  # pylint: disable=wrong-import-position
from app.models import (  # noqa: E402  # pylint: disable=wrong-import-position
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
from app.security import (  # noqa: E402  # pylint: disable=wrong-import-position
    RequestBodyLimit,
    enforce_request_limits,
    global_exception_handler,
    reset_rate_limiter,
    safe_value_error,
)
from app.workspaces import Workspace, create_engine, current_workspace, peek_workspace  # noqa: E402  # pylint: disable=wrong-import-position

Session = Annotated[Workspace, Depends(current_workspace)]

__all__ = ["app", "reset_rate_limiter"]

_IS_PROD = os.getenv("VERCEL_ENV") == "production" or os.getenv("MEDSUPPLY_ENV") == "production"

app = FastAPI(
    title="Project MedSupply API",
    description="AI-Powered Medicine Supply Intelligence, FEFO Expiry & LP Redistribution Engine",
    version="1.1.0",
    docs_url=None if _IS_PROD else "/docs",
    redoc_url=None if _IS_PROD else "/redoc",
    openapi_url=None if _IS_PROD else "/openapi.json",
)
app.add_exception_handler(Exception, global_exception_handler)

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


@app.middleware("http")
async def add_security_headers(request: Request, call_next: Any) -> Response:
    """Delegate body caps, rate limiting, and OWASP headers to security perimeter."""
    return await enforce_request_limits(request, call_next)


app.add_middleware(RequestBodyLimit)


_MAX_FDA_RESPONSE_BYTES = 262_144
_FDA_OK_TTL_SEC = 300.0
_FDA_FAIL_TTL_SEC = 30.0
_OFFLINE_FDA_ITEMS = [
    {
        "generic_name": "Insulin Glargine",
        "status": "Regional Tightness",
        "availability": "Cold-chain allocation",
        "therapeutic_category": "Endocrinology",
        "updated": "WHO EML Reference",
    },
    {
        "generic_name": "Ceftriaxone Sodium Injection",
        "status": "Active Monitoring",
        "availability": "Lead time 3-5 days",
        "therapeutic_category": "Anti-infective",
        "updated": "WHO EML Reference",
    },
    {
        "generic_name": "Epinephrine 1mg/mL Ampoules",
        "status": "Critical Buffer",
        "availability": "Intermittent backorder",
        "therapeutic_category": "Emergency Care",
        "updated": "WHO EML Reference",
    },
]


_FDA_LOCK = threading.Lock()
_FDA_CACHE: dict[str, object] | None = None
_FDA_CACHE_TS = 0.0
_FDA_CACHE_TTL = _FDA_OK_TTL_SEC


@app.get("/api/health")
def health(request: Request) -> dict[str, object]:
    """Report service health, optimizer backend, and non-secret AI configuration state."""
    _, model, _ = get_shadow_config()
    workspace = peek_workspace(request)
    scenario_id = workspace.engine.scenario_id if workspace else "challenge"
    return {
        "status": "ok",
        "engine": "scipy-highs-lp + holt-winters-fefo",
        "scenario": scenario_id,
        "ai_configured": is_shadow_configured(),
        "ai_model": model,
    }


@app.get("/api/snapshot", response_model=DashboardSnapshot)
def get_snapshot(
    workspace: Session,
    scenario: Literal["challenge", "regional", "induced"] | None = Query(default=None),
) -> DashboardSnapshot:
    """Return full workspace predictions, LP transfers, procurement orders
    & digital-twin snapshot."""
    with workspace.lock:
        if scenario == "induced" and workspace.engine.scenario_id != "induced":
            raise HTTPException(
                status_code=400, detail="No induced telemetry dataset is currently loaded"
            )
        if scenario in ("challenge", "regional") and scenario != workspace.engine.scenario_id:
            workspace.engine = create_engine(scenario)
        return workspace.engine.analyze()


@app.post("/api/simulate", response_model=DashboardSnapshot)
def update_simulation(workspace: Session, config: SimulationConfig) -> DashboardSnapshot:
    """Apply interactive What-If stress parameters and recompute LP redistribution."""
    with workspace.lock:
        if (
            config.scenario_id in ("challenge", "regional")
            and config.scenario_id != workspace.engine.scenario_id
        ):
            workspace.engine = create_engine(config.scenario_id, config)
        else:
            workspace.engine.config = config
        return workspace.engine.analyze()


@app.post("/api/reset", response_model=DashboardSnapshot)
def reset_scenario(
    workspace: Session,
    scenario: Literal["challenge", "regional", "induced"] = Query(default="challenge"),
) -> DashboardSnapshot:
    """Reset the active simulation back to Day 0 defaults for the selected scenario."""
    with workspace.lock:
        target: Literal["challenge", "regional"] = (
            "challenge" if scenario == "induced" else scenario
        )
        workspace.engine = create_engine(target)
        workspace.briefs.clear()
        return workspace.engine.analyze()


@app.post("/api/advance-day", response_model=DashboardSnapshot)
def advance_simulation_day(workspace: Session, req: AdvanceDayRequest) -> DashboardSnapshot:
    """Advance both AI-managed and baseline twin simulations forward by 1–30 days."""
    with workspace.lock:
        return workspace.engine.advance_days(req.days)


@app.post("/api/induce", response_model=DashboardSnapshot)
def induce_real_data(workspace: Session, req: InduceDataRequest) -> DashboardSnapshot:
    """Ingest real-world hospital CSV or JSON rows into a live optimization engine."""
    try:
        new_engine = build_engine_from_induced_data(req)
        with workspace.lock:
            workspace.engine = new_engine
            workspace.briefs.clear()
            return workspace.engine.analyze()
    except ValueError as exc:
        raise HTTPException(
            status_code=400, detail=safe_value_error(exc, "Invalid telemetry dataset input.")
        ) from exc


@app.post("/api/transfers/{transfer_id}/decision", response_model=DashboardSnapshot)
def decide_transfer(
    workspace: Session, transfer_id: str, req: ActionDecisionRequest
) -> DashboardSnapshot:
    """Approve or dismiss an LP-recommended inter-facility transfer."""
    with workspace.lock:
        try:
            return workspace.engine.apply_transfer_decision(transfer_id, req.decision)
        except ValueError as exc:
            raise HTTPException(
                status_code=404, detail="Requested transfer proposal was not found"
            ) from exc


@app.post("/api/procurements/{po_id}/decision", response_model=DashboardSnapshot)
def decide_procurement(
    workspace: Session, po_id: str, req: ActionDecisionRequest
) -> DashboardSnapshot:
    """Approve or dismiss an EOQ supplier procurement recommendation."""
    with workspace.lock:
        try:
            return workspace.engine.apply_procurement_decision(po_id, req.decision)
        except ValueError as exc:
            raise HTTPException(
                status_code=404, detail="Requested procurement order was not found"
            ) from exc


@app.post("/api/inventory/adjust", response_model=DashboardSnapshot)
def adjust_inventory(workspace: Session, req: StockAdjustRequest) -> DashboardSnapshot:
    """Manually adjust facility batch stock levels symmetrically across both twins."""
    with workspace.lock:
        try:
            return workspace.engine.adjust_stock(
                req.facility_id, req.medicine_id, req.delta_units, req.expiry_days, req.reason
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail=safe_value_error(exc, "Invalid inventory adjustment request."),
            ) from exc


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
        items = [
            {
                "generic_name": str(item.get("generic_name", "Unknown")),
                "status": str(item.get("status", "Current")),
                "availability": str(item.get("availability", "Limited")),
                "therapeutic_category": ", ".join(
                    str(c) for c in item.get("therapeutic_category", [])[:2]
                )
                or "Essential Medicine",
                "updated": str(item.get("update_date", "2026")),
            }
            for item in resp.json().get("results", [])
            if isinstance(item, dict)
        ]
        return {"source": "openfda-live", "items": items}, _FDA_OK_TTL_SEC
    except (
        httpx.HTTPError,
        OSError,
        UnicodeDecodeError,
        json.JSONDecodeError,
        ValueError,
        TypeError,
        AttributeError,
    ):
        return {"source": "offline-reference", "items": _OFFLINE_FDA_ITEMS}, _FDA_FAIL_TTL_SEC


@app.get("/api/fda-shortages")
def get_fda_shortages_context() -> dict[str, object]:
    """Fetch cached live openFDA Drug Shortages context with deterministic offline fallback."""
    global _FDA_CACHE, _FDA_CACHE_TS, _FDA_CACHE_TTL  # pylint: disable=global-statement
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
def run_ai_copilot(workspace: Session, req: AiCopilotRequest) -> AiCopilotResponse:
    """Answer multi-turn clinical supply-chain questions grounded in live state & user context."""
    with workspace.lock:
        snapshot = workspace.engine.analyze()
    result = answer_supply_copilot(
        req.question,
        snapshot,
        req.active_tab,
        [h.model_dump() for h in req.history],
        cache=workspace.briefs,
    )
    return AiCopilotResponse(
        answer=str(result["answer"]),
        mode=result["mode"],
        model=str(result["model"]),
        fallback_reason=result.get("fallback_reason"),
        suggested_actions=result.get("suggested_actions", []),
    )


@app.post("/api/ai/transfers/{transfer_id}/explain", response_model=AiTransferBriefResponse)
def explain_transfer_ai(workspace: Session, transfer_id: str) -> AiTransferBriefResponse:
    """Generate a clinical transfer authorization memo for a proposed redistribution."""
    with workspace.lock:
        snapshot = workspace.engine.analyze()
    try:
        result = explain_transfer_with_ai(transfer_id, snapshot, cache=workspace.briefs)
    except ValueError as exc:
        raise HTTPException(
            status_code=404, detail="Requested transfer proposal was not found"
        ) from exc
    return AiTransferBriefResponse(
        transfer_id=transfer_id,
        brief=str(result["brief"]),
        mode=result["mode"],
        model=str(result["model"]),
        fallback_reason=result.get("fallback_reason"),
    )


@app.post("/api/ai/induce-text", response_model=AiUnstructuredParseResponse)
def ai_parse_and_induce(
    workspace: Session, req: AiUnstructuredParseRequest
) -> AiUnstructuredParseResponse:
    """Extract structured hospital inventory rows from clinical prose and induce into the engine."""
    try:
        parsed = parse_unstructured_telemetry(req.raw_text)
        rows = [InduceRow(**item) for item in parsed["rows"]]
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=safe_value_error(exc, "Unable to parse clinical telemetry text."),
        ) from exc
    except (ValidationError, TypeError, KeyError) as exc:
        raise HTTPException(
            status_code=400,
            detail="Unable to extract valid numeric inventory fields from telemetry text.",
        ) from exc

    snapshot: DashboardSnapshot | None = None
    if req.induce_immediately:
        try:
            new_engine = build_engine_from_induced_data(
                InduceDataRequest(dataset_name=req.dataset_name, rows=rows)
            )
            with workspace.lock:
                workspace.engine = new_engine
                workspace.briefs.clear()
                snapshot = workspace.engine.analyze()
        except ValueError as exc:
            raise HTTPException(
                status_code=400, detail=safe_value_error(exc, "Invalid induced telemetry batch.")
            ) from exc

    return AiUnstructuredParseResponse(
        parsed_rows=rows,
        mode=parsed["mode"],
        model=str(parsed["model"]),
        fallback_reason=parsed.get("fallback_reason"),
        snapshot=snapshot,
    )
