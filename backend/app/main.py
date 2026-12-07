"""FastAPI application for Project MedSupply AI Intelligence Platform."""

from __future__ import annotations

import json
import os
from pathlib import Path
import sys
import threading
import time
from typing import Literal
import urllib.request
from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware

_BACKEND_ROOT = str(Path(__file__).resolve().parent.parent)
if _BACKEND_ROOT not in sys.path:
    sys.path.insert(0, _BACKEND_ROOT)

from app.ai_copilot import (
    answer_supply_copilot,
    explain_transfer_with_ai,
    get_shadow_config,
    is_shadow_configured,
    parse_unstructured_telemetry,
)
from app.data_seed import get_challenge_dataset, get_regional_dataset
from app.engine import SupplyIntelligenceEngine, build_engine_from_induced_data
from app.models import (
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

app = FastAPI(
    title="Project MedSupply API",
    description="AI-Powered Medicine Supply Intelligence, FEFO Expiry & LP Redistribution Engine",
    version="1.1.0",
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


@app.middleware("http")
async def add_security_headers(request: Request, call_next) -> Response:
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


def _create_engine(scenario_id: Literal["challenge", "regional"], config: SimulationConfig | None = None) -> SupplyIntelligenceEngine:
    if scenario_id == "regional":
        facs, meds, batches, cons = get_regional_dataset()
        name = "Metro Regional Health Network (6 Facilities • 8 WHO EML Drugs)"
    else:
        facs, meds, batches, cons = get_challenge_dataset()
        name = "Challenge Benchmark Network (Facilities A, B, C • Medicines X, Y, Z)"
    cfg = config or SimulationConfig(scenario_id=scenario_id)
    return SupplyIntelligenceEngine(scenario_id, name, facs, meds, batches, cons, cfg)


_ENGINE: SupplyIntelligenceEngine = _create_engine("challenge")
_ENGINE_LOCK = threading.RLock()
_FDA_LOCK = threading.Lock()
_FDA_CACHE: dict[str, object] | None = None
_FDA_CACHE_TS = 0.0
_FDA_CACHE_TTL_SEC = 300.0


@app.get("/api/health")
def health() -> dict[str, object]:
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
    global _ENGINE
    with _ENGINE_LOCK:
        if scenario and scenario != _ENGINE.scenario_id and scenario in ("challenge", "regional"):
            _ENGINE = _create_engine(scenario)
        return _ENGINE.analyze()


@app.post("/api/simulate", response_model=DashboardSnapshot)
def update_simulation(config: SimulationConfig) -> DashboardSnapshot:
    global _ENGINE
    with _ENGINE_LOCK:
        if config.scenario_id != _ENGINE.scenario_id and config.scenario_id in ("challenge", "regional"):
            _ENGINE = _create_engine(config.scenario_id, config)
        else:
            _ENGINE.config = config
        return _ENGINE.analyze()


@app.post("/api/reset", response_model=DashboardSnapshot)
def reset_scenario(scenario: Literal["challenge", "regional", "induced"] = Query(default="challenge")) -> DashboardSnapshot:
    global _ENGINE
    with _ENGINE_LOCK:
        target = "challenge" if scenario == "induced" else scenario
        _ENGINE = _create_engine(target)
        return _ENGINE.analyze()


@app.post("/api/advance-day", response_model=DashboardSnapshot)
def advance_simulation_day(req: AdvanceDayRequest) -> DashboardSnapshot:
    with _ENGINE_LOCK:
        return _ENGINE.advance_days(req.days)


@app.post("/api/induce", response_model=DashboardSnapshot)
def induce_real_data(req: InduceDataRequest) -> DashboardSnapshot:
    global _ENGINE
    try:
        new_engine = build_engine_from_induced_data(req)
        with _ENGINE_LOCK:
            _ENGINE = new_engine
            return _ENGINE.analyze()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/transfers/{transfer_id}/decision", response_model=DashboardSnapshot)
def decide_transfer(transfer_id: str, req: ActionDecisionRequest) -> DashboardSnapshot:
    with _ENGINE_LOCK:
        try:
            return _ENGINE.apply_transfer_decision(transfer_id, req.decision)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/procurements/{po_id}/decision", response_model=DashboardSnapshot)
def decide_procurement(po_id: str, req: ActionDecisionRequest) -> DashboardSnapshot:
    with _ENGINE_LOCK:
        try:
            return _ENGINE.apply_procurement_decision(po_id, req.decision)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/inventory/adjust", response_model=DashboardSnapshot)
def adjust_inventory(req: StockAdjustRequest) -> DashboardSnapshot:
    with _ENGINE_LOCK:
        try:
            return _ENGINE.adjust_stock(
                req.facility_id, req.medicine_id, req.delta_units, req.expiry_days, req.reason
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/fda-shortages")
def get_fda_shortages_context() -> dict[str, object]:
    """Optional live openFDA Drug Shortages feed cached in-memory with deterministic offline fallback."""
    global _FDA_CACHE, _FDA_CACHE_TS
    now = time.monotonic()
    with _FDA_LOCK:
        if _FDA_CACHE is not None and (now - _FDA_CACHE_TS) < _FDA_CACHE_TTL_SEC:
            return _FDA_CACHE

    url = "https://api.fda.gov/drug/shortages.json?limit=5"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Project-MedSupply/1.0"})
        with urllib.request.urlopen(req, timeout=2.5) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
            results = payload.get("results", [])
            items = [
                {
                    "generic_name": item.get("generic_name", "Unknown"),
                    "status": item.get("status", "Current"),
                    "availability": item.get("availability", "Limited"),
                    "therapeutic_category": ", ".join(item.get("therapeutic_category", [])[:2]) or "Essential Medicine",
                    "updated": item.get("update_date", "2026"),
                }
                for item in results
            ]
            result: dict[str, object] = {"source": "openfda-live", "items": items}
    except Exception:
        result = {
            "source": "offline-reference",
            "items": [
                {"generic_name": "Insulin Glargine", "status": "Regional Tightness", "availability": "Cold-chain allocation", "therapeutic_category": "Endocrinology", "updated": "WHO EML Reference"},
                {"generic_name": "Ceftriaxone Sodium Injection", "status": "Active Monitoring", "availability": "Lead time 3-5 days", "therapeutic_category": "Anti-infective", "updated": "WHO EML Reference"},
                {"generic_name": "Epinephrine 1mg/mL Ampoules", "status": "Critical Buffer", "availability": "Intermittent backorder", "therapeutic_category": "Emergency Care", "updated": "WHO EML Reference"},
            ],
        }

    with _FDA_LOCK:
        _FDA_CACHE = result
        _FDA_CACHE_TS = time.monotonic()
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
        raise HTTPException(status_code=404, detail=str(exc)) from exc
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
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    snapshot: DashboardSnapshot | None = None
    if req.induce_immediately:
        try:
            new_engine = build_engine_from_induced_data(
                InduceDataRequest(dataset_name=req.dataset_name, rows=rows)
            )
            with _ENGINE_LOCK:
                _ENGINE = new_engine
                snapshot = _ENGINE.analyze()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    return AiUnstructuredParseResponse(
        parsed_rows=rows,
        mode=parsed["mode"],
        model=str(parsed["model"]),
        fallback_reason=parsed.get("fallback_reason"),
        snapshot=snapshot,
    )
