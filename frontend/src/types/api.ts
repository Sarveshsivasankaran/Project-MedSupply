import type { DashboardSnapshot } from "./simulation";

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
