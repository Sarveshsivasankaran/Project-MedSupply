import type { Facility, Medicine, ScenarioId, StockoutPrediction } from "./domain";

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
  daily_demand: number;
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
