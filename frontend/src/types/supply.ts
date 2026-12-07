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

export interface SimulationConfig {
  scenario_id: ScenarioId;
  surge_facility_id: string | null;
  surge_pct: number;
  lead_time_delay_days: number;
  safety_buffer_days: number;
  expiry_warning_days: number;
  donor_min_buffer_days: number;
  blocked_facility_id: string | null;
}

export interface ForecastPoint {
  day: number;
  label: string;
  projected_stock: number;
  lower_bound: floatOrNum;
  upper_bound: floatOrNum;
  safety_threshold: number;
}
type floatOrNum = number;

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

export interface TransferProposal {
  id: string;
  medicine_id: string;
  medicine_name: string;
  from_facility_id: string;
  from_facility_name: string;
  from_facility_code: string;
  to_facility_id: string;
  to_facility_name: string;
  to_facility_code: string;
  units: number;
  batch_id: string;
  batch_expiry_days: number;
  distance_km: number;
  transit_hours: number;
  cold_chain_verified: boolean;
  transport_cost: number;
  expiry_units_rescued: number;
  value_saved: number;
  recipient_stock_before: number;
  recipient_days_before: number;
  recipient_days_after: number;
  donor_stock_before: number;
  donor_days_after: number;
  p80_donor_safe: boolean;
  priority: "critical" | "high" | "moderate";
  rationale: string;
  counterfactual: string;
  status: "recommended" | "approved" | "dismissed";
}

export interface ConsolidatedRoute {
  id: string;
  origin_code: string;
  origin_name: string;
  stops: string[];
  transfer_ids: string[];
  total_units: number;
  total_distance_km: number;
  estimated_hours: number;
  cold_chain_required: boolean;
  cost_savings: number;
}

export interface ProcurementRecommendation {
  id: string;
  medicine_id: string;
  medicine_name: string;
  facility_id: string;
  facility_name: string;
  current_stock: number;
  inbound_transfer_units: number;
  daily_demand: floatOrNum;
  reorder_point: number;
  safety_stock: number;
  service_level_pct: number;
  eoq_units: number;
  recommended_order_units: number;
  lead_time_days: number;
  estimated_cost: number;
  urgency: "immediate" | "scheduled" | "monitor";
  rationale: string;
  status: "recommended" | "ordered" | "dismissed";
}

export interface AiDecisionBrief {
  id: string;
  severity: "critical" | "warning" | "info" | "opportunity";
  category: "stockout" | "redistribution" | "expiry" | "procurement";
  title: string;
  summary: string;
  affected_facilities: string[];
  root_cause: string;
  recommended_action: string;
  impact_metric: string;
  target_id: string | null;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action_type:
    | "transfer_approved"
    | "transfer_delivered"
    | "transfer_dismissed"
    | "po_placed"
    | "po_received"
    | "stock_adjusted"
    | "simulation_updated"
    | "day_advanced"
    | "stockout_event"
    | "expiry_waste"
    | "data_induced";
  title: string;
  details: string;
  value_impact: number;
}

export interface InTransitShipment {
  id: string;
  transfer_id: string;
  medicine_id: string;
  medicine_name: string;
  from_facility_code: string;
  to_facility_id: string;
  to_facility_code: string;
  units: number;
  batch_id: string;
  batch_expiry_days: number;
  eta_days: number;
  days_remaining: number;
  status: "in_transit" | "delivered";
}

export interface PendingPurchaseOrder {
  id: string;
  po_id: string;
  medicine_id: string;
  medicine_name: string;
  facility_id: string;
  facility_code: string;
  units: number;
  eta_days: number;
  days_remaining: number;
  estimated_cost: number;
  status: "ordered" | "received";
}

export interface DailyTimelinePoint {
  day: number;
  label: string;
  ai_total_stock: number;
  baseline_total_stock: number;
  ai_stockouts: number;
  baseline_stockouts: number;
  ai_expired_units: number;
  baseline_expired_units: number;
}

export interface WorkflowTwinMetrics {
  current_day: number;
  sim_date: string;
  ai_stockout_events: number;
  baseline_stockout_events: number;
  ai_missed_doses: number;
  baseline_missed_doses: number;
  ai_expired_units: number;
  baseline_expired_units: number;
  ai_waste_value: number;
  baseline_waste_value: number;
  in_transit_count: number;
  delivered_count: number;
  pending_po_count: number;
  received_po_count: number;
  timeline: DailyTimelinePoint[];
}

export interface ImpactSummary {
  total_medicines_tracked: number;
  total_facilities: number;
  at_risk_stockout_count: number;
  expiring_soon_count: number;
  suggested_transfers_count: number;
  pending_procurement_count: number;
  stockout_risk_reduction_pct: number;
  waste_reduction_pct: number;
  patient_coverage_pct: number;
  total_value_saved: number;
  units_rescued_from_expiry: number;
  total_inventory_units: number;
}

export interface DashboardSnapshot {
  scenario_id: ScenarioId;
  scenario_name: string;
  generated_at: string;
  config: SimulationConfig;
  facilities: Facility[];
  medicines: Medicine[];
  predictions: StockoutPrediction[];
  transfers: TransferProposal[];
  consolidated_routes: ConsolidatedRoute[];
  procurements: ProcurementRecommendation[];
  ai_briefs: AiDecisionBrief[];
  impact: ImpactSummary;
  audit_log: AuditLogEntry[];
  in_transit: InTransitShipment[];
  pending_orders: PendingPurchaseOrder[];
  workflow_metrics: WorkflowTwinMetrics;
  induction_summary?: string | null;
}

export interface InduceRowInput {
  facility_code: string;
  facility_name?: string;
  medicine_name: string;
  current_stock: number;
  daily_consumption: number;
  expiry_days: number;
  lead_time_days: number;
  unit_cost: number;
  cold_chain_required: boolean;
}

export interface FdaShortageItem {
  generic_name: string;
  status: string;
  availability: string;
  therapeutic_category: string;
  updated: string;
}

export type AiInferenceMode = "shadow-qwen" | "grounded-fallback";

export interface AiHealthStatus {
  status: string;
  engine: string;
  scenario: string;
  ai_configured: boolean;
  ai_model: string;
}

export interface AiChatTurnInput {
  role: "user" | "assistant";
  content: string;
}

export interface AiSuggestedAction {
  action_type: "approve_transfer" | "approve_po" | "navigate" | "advance_day";
  target_id: string;
  label: string;
}

export interface AiCopilotResponse {
  answer: string;
  mode: AiInferenceMode;
  model: string;
  fallback_reason?: string | null;
  suggested_actions?: AiSuggestedAction[];
}

export interface AiTransferBriefResponse {
  transfer_id: string;
  brief: string;
  mode: AiInferenceMode;
  model: string;
  fallback_reason?: string | null;
}

export interface AiUnstructuredParseResponse {
  parsed_rows: InduceRowInput[];
  mode: AiInferenceMode;
  model: string;
  fallback_reason?: string | null;
  snapshot?: DashboardSnapshot | null;
}

export interface HealthStatus {
  status: string;
  engine: string;
  scenario: string;
  ai_configured?: boolean;
  ai_model?: string;
}

