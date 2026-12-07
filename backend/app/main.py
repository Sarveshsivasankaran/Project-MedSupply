"""FastAPI application for Project MedSupply AI Intelligence Platform."""

from __future__ import annotations

import json
from typing import Literal
import urllib.request
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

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

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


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


@app.get("/api/health")
def health() -> dict[str, object]:
    _, model, _ = get_shadow_config()
    return {
        "status": "ok",
        "engine": "scipy-highs-lp + holt-winters-fefo",
        "scenario": _ENGINE.scenario_id,
        "ai_configured": is_shadow_configured(),
        "ai_model": model,
    }


@app.get("/api/snapshot", response_model=DashboardSnapshot)
def get_snapshot(scenario: Literal["challenge", "regional", "induced"] | None = Query(default=None)) -> DashboardSnapshot:
    global _ENGINE
    if scenario and scenario != _ENGINE.scenario_id and scenario in ("challenge", "regional"):
        _ENGINE = _create_engine(scenario)
    return _ENGINE.analyze()


@app.post("/api/simulate", response_model=DashboardSnapshot)
def update_simulation(config: SimulationConfig) -> DashboardSnapshot:
    global _ENGINE
    if config.scenario_id != _ENGINE.scenario_id and config.scenario_id in ("challenge", "regional"):
        _ENGINE = _create_engine(config.scenario_id, config)
    else:
        _ENGINE.config = config
    return _ENGINE.analyze()


@app.post("/api/reset", response_model=DashboardSnapshot)
def reset_scenario(scenario: Literal["challenge", "regional", "induced"] = Query(default="challenge")) -> DashboardSnapshot:
    global _ENGINE
    target = "challenge" if scenario == "induced" else scenario
    _ENGINE = _create_engine(target)
    return _ENGINE.analyze()


@app.post("/api/advance-day", response_model=DashboardSnapshot)
def advance_simulation_day(req: AdvanceDayRequest) -> DashboardSnapshot:
    return _ENGINE.advance_days(req.days)


@app.post("/api/induce", response_model=DashboardSnapshot)
def induce_real_data(req: InduceDataRequest) -> DashboardSnapshot:
    global _ENGINE
    try:
        _ENGINE = build_engine_from_induced_data(req)
        return _ENGINE.analyze()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/transfers/{transfer_id}/decision", response_model=DashboardSnapshot)
def decide_transfer(transfer_id: str, req: ActionDecisionRequest) -> DashboardSnapshot:
    try:
        return _ENGINE.apply_transfer_decision(transfer_id, req.decision)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/procurements/{po_id}/decision", response_model=DashboardSnapshot)
def decide_procurement(po_id: str, req: ActionDecisionRequest) -> DashboardSnapshot:
    try:
        return _ENGINE.apply_procurement_decision(po_id, req.decision)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/inventory/adjust", response_model=DashboardSnapshot)
def adjust_inventory(req: StockAdjustRequest) -> DashboardSnapshot:
    try:
        return _ENGINE.adjust_stock(
            req.facility_id, req.medicine_id, req.delta_units, req.expiry_days, req.reason
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/fda-shortages")
def get_fda_shortages_context() -> dict[str, object]:
    """Optional live openFDA Drug Shortages feed with deterministic offline fallback."""
    url = "https://api.fda.gov/drug/shortages.json?limit=5"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Project-MedSupply/1.0"})
        with urllib.request.urlopen(req, timeout=3.5) as resp:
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
            return {"source": "openfda-live", "items": items}
    except Exception:
        return {
            "source": "offline-reference",
            "items": [
                {"generic_name": "Insulin Glargine", "status": "Regional Tightness", "availability": "Cold-chain allocation", "therapeutic_category": "Endocrinology", "updated": "WHO EML Reference"},
                {"generic_name": "Ceftriaxone Sodium Injection", "status": "Active Monitoring", "availability": "Lead time 3-5 days", "therapeutic_category": "Anti-infective", "updated": "WHO EML Reference"},
                {"generic_name": "Epinephrine 1mg/mL Ampoules", "status": "Critical Buffer", "availability": "Intermittent backorder", "therapeutic_category": "Emergency Care", "updated": "WHO EML Reference"},
            ],
        }


@app.post("/api/ai/copilot", response_model=AiCopilotResponse)
def run_ai_copilot(req: AiCopilotRequest) -> AiCopilotResponse:
    """Answer clinical supply-chain questions grounded in live simulation state."""
    snapshot = _ENGINE.analyze()
    result = answer_supply_copilot(req.question, snapshot)
    return AiCopilotResponse(
        answer=str(result["answer"]),
        mode=result["mode"],
        model=str(result["model"]),
        fallback_reason=result.get("fallback_reason"),
    )


@app.post("/api/ai/transfers/{transfer_id}/explain", response_model=AiTransferBriefResponse)
def explain_transfer_ai(transfer_id: str) -> AiTransferBriefResponse:
    """Generate a clinical transfer authorization memo for a proposed redistribution."""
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
            _ENGINE = build_engine_from_induced_data(
                InduceDataRequest(dataset_name=req.dataset_name, rows=rows)
            )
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
