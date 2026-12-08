export type ScenarioId = "challenge" | "regional" | "induced";

export type NavTab =
  | "dashboard"
  | "workflow"
  | "inventory"
  | "predictions"
  | "redistribution"
  | "procurement"
  | "reports"
  | "settings";

export interface Facility {
  id: string;
  name: string;
  code: string;
  facility_type: string;
  region: string;
  lat: number;
  lng: number;
  map_x: number;
  map_y: number;
  cold_chain_capable: boolean;
  capacity_units: number;
}

export interface Medicine {
  id: string;
  name: string;
  generic_name: string;
  atc_code: string;
  category: string;
  unit: string;
  unit_cost: number;
  cold_chain_required: boolean;
  criticality: "vital" | "essential" | "necessary";
  lead_time_days: number;
  min_order_qty: number;
  holding_cost_per_unit_day: number;
}

export interface InventoryBatch {
  batch_id: string;
  facility_id: string;
  medicine_id: string;
  quantity: number;
  expiry_days: number;
  expiry_date: string;
  lot_number: string;
}

export interface ConsumptionProfile {
  facility_id: string;
  medicine_id: string;
  daily_history: number[];
  base_daily_demand: number;
}

export interface ForecastPoint {
  day: number;
  label: string;
  projected_stock: number;
  lower_bound: number;
  upper_bound: number;
  safety_threshold: number;
}

export interface StockoutPrediction {
  facility_id: string;
  facility_name: string;
  facility_code: string;
  medicine_id: string;
  medicine_name: string;
  category: string;
  criticality: string;
  cold_chain_required: boolean;
  unit_cost: number;
  current_stock: number;
  daily_burn_rate: number;
  burn_trend_pct: number;
  days_to_stockout: number;
  stockout_risk_pct: number;
  status: "critical" | "warning" | "healthy";
  earliest_expiry_days: number;
  earliest_expiry_date: string;
  expiring_soon_units: number;
  stranded_expiry_units: number;
  batches: InventoryBatch[];
  forecast_series: ForecastPoint[];
  mc_prob_7d: number;
  mc_prob_14d: number;
  p10_days: number | null;
  p50_days: number | null;
  p90_days: number | null;
  p80_daily_burn: number;
  cusum_anomaly: boolean;
  cusum_score: number;
  shortage_archetype: string;
  archetype_rationale: string;
  domino_risk_score: number;
  domino_tier: string;
}
