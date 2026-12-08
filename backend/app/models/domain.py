"""Core clinical supply-chain entity and predictive risk Pydantic models."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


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
