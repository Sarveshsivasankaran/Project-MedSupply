"""Pydantic domain and API models for Project MedSupply."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Facility(BaseModel):
    """Clinical care facility node with geographic coordinates and cold-chain capacity."""

    id: str
    name: str
    code: str
    facility_type: str
    region: str
    lat: float
    lng: float
    map_x: float
    map_y: float
    cold_chain_capable: bool = True
    capacity_units: int = 5000


class Medicine(BaseModel):
    """Tracked essential medicine catalog item with SLA criticality and holding costs."""

    id: str
    name: str
    generic_name: str
    atc_code: str
    category: str
    unit: str = "units"
    unit_cost: float
    cold_chain_required: bool = False
    criticality: Literal["vital", "essential", "necessary"] = "essential"
    lead_time_days: int = 3
    min_order_qty: int = 25
    holding_cost_per_unit_day: float = 0.08


class InventoryBatch(BaseModel):
    """FEFO inventory lot tracked by remaining quantity and shelf-life days."""

    batch_id: str
    facility_id: str
    medicine_id: str
    quantity: int = Field(..., ge=0)
    expiry_days: int
    expiry_date: str
    lot_number: str


class ConsumptionProfile(BaseModel):
    """30-day rolling historical consumption profile for demand forecasting."""

    facility_id: str
    medicine_id: str
    daily_history: list[float]
    base_daily_demand: float


class SimulationConfig(BaseModel):
    """Interactive What-If simulation parameters for scenario stress testing."""

    model_config = ConfigDict(extra="forbid")

    scenario_id: Literal["challenge", "regional", "induced"] = "challenge"
    surge_facility_id: str | None = None
    surge_pct: float = Field(default=0.0, ge=0.0, le=200.0)
    lead_time_delay_days: int = Field(default=0, ge=0, le=14)
    safety_buffer_days: int = Field(default=7, ge=2, le=30)
    expiry_warning_days: int = Field(default=30, ge=7, le=90)
    donor_min_buffer_days: int = Field(default=10, ge=3, le=30)
    blocked_facility_id: str | None = None


class ForecastPoint(BaseModel):
    """Single day projection with confidence interval bounds along the 14-day horizon."""

    day: int
    label: str
    projected_stock: float
    lower_bound: float
    upper_bound: float
    safety_threshold: float


class StockoutPrediction(BaseModel):
    """Predictive risk, FEFO wastage, CUSUM, and contagion diagnostics per facility-SKU pair."""

    facility_id: str
    facility_name: str
    facility_code: str
    medicine_id: str
    medicine_name: str
    category: str
    criticality: str
    cold_chain_required: bool
    unit_cost: float
    current_stock: int
    daily_burn_rate: float
    burn_trend_pct: float
    days_to_stockout: float
    stockout_risk_pct: float
    status: Literal["critical", "warning", "healthy"]
    earliest_expiry_days: int
    earliest_expiry_date: str
    expiring_soon_units: int
    stranded_expiry_units: int
    batches: list[InventoryBatch]
    forecast_series: list[ForecastPoint]
    mc_prob_7d: float = 0.0
    mc_prob_14d: float = 0.0
    p10_days: float | None = None
    p50_days: float | None = None
    p90_days: float | None = None
    p80_daily_burn: float = 0.0
    cusum_anomaly: bool = False
    cusum_score: float = 0.0
    shortage_archetype: str = "HEALTHY"
    archetype_rationale: str = ""
    domino_risk_score: float = 0.0
    domino_tier: str = "Isolated"


class TransferProposal(BaseModel):
    """HiGHS LP-recommended inter-facility FEFO transfer with counterfactual evidence."""

    id: str
    medicine_id: str
    medicine_name: str
    from_facility_id: str
    from_facility_name: str
    from_facility_code: str
    to_facility_id: str
    to_facility_name: str
    to_facility_code: str
    units: int
    batch_id: str
    batch_expiry_days: int
    distance_km: float
    transit_hours: float
    cold_chain_verified: bool
    transport_cost: float
    expiry_units_rescued: int
    value_saved: float
    recipient_stock_before: int
    recipient_days_before: float
    recipient_days_after: float
    donor_stock_before: int
    donor_days_after: float
    p80_donor_safe: bool = True
    priority: Literal["critical", "high", "moderate"]
    rationale: str
    counterfactual: str
    status: Literal["recommended", "approved", "dismissed"] = "recommended"


class ConsolidatedRoute(BaseModel):
    """Multi-stop VRP courier chain grouping shared-origin inter-facility transfers."""

    id: str
    origin_code: str
    origin_name: str
    stops: list[str]
    transfer_ids: list[str]
    total_units: int
    total_distance_km: float
    estimated_hours: float
    cold_chain_required: bool
    cost_savings: float


class ProcurementRecommendation(BaseModel):
    """Dual-variance safety stock and EOQ supplier purchase recommendation."""

    id: str
    medicine_id: str
    medicine_name: str
    facility_id: str
    facility_name: str
    current_stock: int
    inbound_transfer_units: int
    daily_demand: float
    reorder_point: int
    safety_stock: int = 0
    service_level_pct: float = 95.0
    eoq_units: int
    recommended_order_units: int
    lead_time_days: int
    estimated_cost: float
    urgency: Literal["immediate", "scheduled", "monitor"]
    rationale: str
    status: Literal["recommended", "ordered", "dismissed"] = "recommended"


class AiDecisionBrief(BaseModel):
    """Structured operational briefing card surfaced on the overview command gate."""

    id: str
    severity: Literal["critical", "warning", "info", "opportunity"]
    category: Literal["stockout", "redistribution", "expiry", "procurement"]
    title: str
    summary: str
    affected_facilities: list[str]
    root_cause: str
    recommended_action: str
    impact_metric: str
    target_id: str | None = None


class AuditLogEntry(BaseModel):
    """Immutable workflow event log entry for human decisions and simulation steps."""

    id: str
    timestamp: str
    action_type: Literal[
        "transfer_approved",
        "transfer_delivered",
        "transfer_dismissed",
        "po_placed",
        "po_received",
        "stock_adjusted",
        "simulation_updated",
        "day_advanced",
        "stockout_event",
        "expiry_waste",
        "data_induced",
    ]
    title: str
    details: str
    value_impact: float = 0.0


class InTransitShipment(BaseModel):
    """Active or delivered inter-facility courier transfer tracked across simulation days."""

    id: str
    transfer_id: str
    medicine_id: str
    medicine_name: str
    from_facility_code: str
    to_facility_id: str
    to_facility_code: str
    units: int
    batch_id: str
    batch_expiry_days: int
    eta_days: int
    days_remaining: int
    status: Literal["in_transit", "delivered"]


class PendingPurchaseOrder(BaseModel):
    """Placed supplier order tracked through lead-time arrival into FEFO inventory."""

    id: str
    po_id: str
    medicine_id: str
    medicine_name: str
    facility_id: str
    facility_code: str
    units: int
    eta_days: int
    days_remaining: int
    estimated_cost: float
    status: Literal["ordered", "received"]


class DailyTimelinePoint(BaseModel):
    """Daily comparison point between AI-managed inventory and the unmitigated baseline twin."""

    day: int
    label: str
    ai_total_stock: int
    baseline_total_stock: int
    ai_stockouts: int
    baseline_stockouts: int
    ai_expired_units: int
    baseline_expired_units: int


class WorkflowTwinMetrics(BaseModel):
    """Cumulative Digital Twin metrics contrasting AI mitigation against unmitigated baseline."""

    current_day: int
    sim_date: str
    ai_stockout_events: int
    baseline_stockout_events: int
    ai_missed_doses: float
    baseline_missed_doses: float
    ai_expired_units: int
    baseline_expired_units: int
    ai_waste_value: float
    baseline_waste_value: float
    in_transit_count: int
    delivered_count: int
    pending_po_count: int
    received_po_count: int
    timeline: list[DailyTimelinePoint]


class ImpactSummary(BaseModel):
    """Executive KPI summary of stockout mitigation, expiry rescue, and cost savings."""

    total_medicines_tracked: int
    total_facilities: int
    at_risk_stockout_count: int
    expiring_soon_count: int
    suggested_transfers_count: int
    pending_procurement_count: int
    stockout_risk_reduction_pct: float
    waste_reduction_pct: float
    patient_coverage_pct: float
    total_value_saved: float
    units_rescued_from_expiry: int
    total_inventory_units: int


class DashboardSnapshot(BaseModel):
    """Complete immutable workspace telemetry snapshot returned by engine endpoints."""

    scenario_id: Literal["challenge", "regional", "induced"]
    scenario_name: str
    generated_at: str
    config: SimulationConfig
    facilities: list[Facility]
    medicines: list[Medicine]
    predictions: list[StockoutPrediction]
    transfers: list[TransferProposal]
    consolidated_routes: list[ConsolidatedRoute] = Field(default_factory=list)
    procurements: list[ProcurementRecommendation]
    ai_briefs: list[AiDecisionBrief]
    impact: ImpactSummary
    audit_log: list[AuditLogEntry]
    in_transit: list[InTransitShipment]
    pending_orders: list[PendingPurchaseOrder]
    workflow_metrics: WorkflowTwinMetrics
    induction_summary: str | None = None


class StockAdjustRequest(BaseModel):
    """Validated manual stock receipt or drawdown request."""

    model_config = ConfigDict(extra="forbid")

    facility_id: str = Field(..., min_length=1, max_length=64)
    medicine_id: str = Field(..., min_length=1, max_length=64)
    delta_units: int = Field(..., ge=-100_000, le=100_000)
    expiry_days: int = Field(default=90, ge=1, le=1095)
    reason: str = Field(default="Manual inventory adjustment", max_length=240)


class ActionDecisionRequest(BaseModel):
    """Decision payload for approving or dismissing a transfer or procurement recommendation."""

    model_config = ConfigDict(extra="forbid")

    decision: Literal["approve", "dismiss"]


class AdvanceDayRequest(BaseModel):
    """Request to step the simulation twin forward by 1–30 days."""

    model_config = ConfigDict(extra="forbid")

    days: int = Field(default=1, ge=1, le=30)


class InduceRow(BaseModel):
    """Normalized hospital inventory telemetry record ingested via CSV or AI extraction."""

    model_config = ConfigDict(extra="forbid")

    facility_code: str = Field(..., min_length=1, max_length=32)
    facility_name: str | None = Field(default=None, max_length=120)
    medicine_name: str = Field(..., min_length=1, max_length=120)
    current_stock: int = Field(..., ge=0, le=1_000_000)
    daily_consumption: float = Field(..., gt=0.0, le=100_000.0)
    expiry_days: int = Field(default=60, ge=1, le=1095)
    lead_time_days: int = Field(default=4, ge=1, le=30)
    unit_cost: float = Field(default=20.0, gt=0.0, le=100_000.0)
    cold_chain_required: bool = False


class InduceDataRequest(BaseModel):
    """Batch CSV or structured JSON hospital telemetry ingestion request."""

    model_config = ConfigDict(extra="forbid")

    dataset_name: str = Field(default="Induced Real-World Hospital Telemetry", min_length=1, max_length=120)
    csv_text: str | None = Field(default=None, max_length=250_000)
    rows: list[InduceRow] | None = Field(default=None, max_length=500)


class AiChatTurn(BaseModel):
    """Single historical user or assistant turn passed to the multi-turn Supply Copilot."""

    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=2000)


class AiSuggestedAction(BaseModel):
    """Grounded, ID-validated action button suggested by the Supply Copilot."""

    action_type: Literal["approve_transfer", "approve_po", "navigate", "advance_day"]
    target_id: str = Field(..., max_length=80)
    label: str = Field(..., max_length=100)


class AiCopilotRequest(BaseModel):
    """Context-aware AI Supply Copilot query payload."""

    model_config = ConfigDict(extra="forbid")

    question: str = Field(..., min_length=2, max_length=1200)
    active_tab: str = Field(default="dashboard", max_length=32)
    history: list[AiChatTurn] = Field(default_factory=list, max_length=10)


class AiCopilotResponse(BaseModel):
    """Response from the AI Supply Copilot with mode indicator and grounded actions."""

    answer: str
    mode: Literal["shadow-qwen", "grounded-fallback"]
    model: str
    fallback_reason: str | None = None
    suggested_actions: list[AiSuggestedAction] = Field(default_factory=list)


class AiTransferBriefResponse(BaseModel):
    """Audit-ready authorization briefing generated for a proposed transfer."""

    transfer_id: str
    brief: str
    mode: Literal["shadow-qwen", "grounded-fallback"]
    model: str
    fallback_reason: str | None = None


class AiUnstructuredParseRequest(BaseModel):
    """Unstructured clinical text payload for LLM or regex telemetry extraction."""

    model_config = ConfigDict(extra="forbid")

    raw_text: str = Field(..., min_length=4, max_length=12000)
    dataset_name: str = Field(default="AI-Extracted Clinical Supply Telemetry", min_length=1, max_length=120)
    induce_immediately: bool = True


class AiUnstructuredParseResponse(BaseModel):
    """Parsed telemetry rows and optional updated engine snapshot."""

    parsed_rows: list[InduceRow]
    mode: Literal["shadow-qwen", "grounded-fallback"]
    model: str
    fallback_reason: str | None = None
    snapshot: DashboardSnapshot | None = None
