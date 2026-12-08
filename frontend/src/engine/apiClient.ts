import { LocalSupplyEngine, parseCsvToRows } from "./localEngine";
import type {
  AiChatTurnInput,
  AiCopilotResponse,
  AiTransferBriefResponse,
  AiUnstructuredParseResponse,
  DashboardSnapshot,
  FdaShortageItem,
  HealthStatus,
  InduceRowInput,
  ScenarioId,
  SimulationConfig,
} from "../types/supply";

let localEngine = new LocalSupplyEngine("challenge");

interface EngineResult {
  snapshot: DashboardSnapshot;
  mode: "fastapi" | "local";
}

export const OFFLINE_FDA_SHORTAGES: FdaShortageItem[] = [
  { generic_name: "Insulin Glargine", status: "Regional Tightness", availability: "Cold-chain allocation", therapeutic_category: "Endocrinology", updated: "WHO EML Reference" },
  { generic_name: "Ceftriaxone Sodium Injection", status: "Active Monitoring", availability: "Lead time 3-5 days", therapeutic_category: "Anti-infective", updated: "WHO EML Reference" },
  { generic_name: "Epinephrine 1mg/mL Ampoules", status: "Critical Buffer", availability: "Intermittent backorder", therapeutic_category: "Emergency Care", updated: "WHO EML Reference" },
];

async function tryFetch<T>(url: string, options?: RequestInit, timeoutMs = 2000): Promise<T | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchSnapshot(scenario?: ScenarioId): Promise<EngineResult> {
  const qs = scenario ? `?scenario=${scenario}` : "";
  const live = await tryFetch<DashboardSnapshot>(`/api/snapshot${qs}`);
  if (live) return { snapshot: live, mode: "fastapi" };
  if (scenario && scenario !== localEngine.scenarioId && scenario !== "induced") {
    localEngine = new LocalSupplyEngine(scenario);
  }
  return { snapshot: localEngine.analyze(), mode: "local" };
}

export async function updateSimulation(config: SimulationConfig): Promise<EngineResult> {
  const live = await tryFetch<DashboardSnapshot>("/api/simulate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  });
  if (live) return { snapshot: live, mode: "fastapi" };
  if (config.scenario_id !== localEngine.scenarioId && config.scenario_id !== "induced") {
    localEngine = new LocalSupplyEngine(config.scenario_id);
  }
  localEngine.config = { ...config };
  return { snapshot: localEngine.analyze(), mode: "local" };
}

export async function resetScenario(scenario: ScenarioId): Promise<EngineResult> {
  const live = await tryFetch<DashboardSnapshot>(`/api/reset?scenario=${scenario}`, { method: "POST" });
  if (live) return { snapshot: live, mode: "fastapi" };
  localEngine = new LocalSupplyEngine(scenario === "induced" ? "challenge" : scenario);
  return { snapshot: localEngine.analyze(), mode: "local" };
}

export async function advanceSimulationDays(days = 1): Promise<EngineResult> {
  const live = await tryFetch<DashboardSnapshot>("/api/advance-day", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ days }),
  });
  if (live) return { snapshot: live, mode: "fastapi" };
  return { snapshot: localEngine.advanceDays(days), mode: "local" };
}

export async function induceRealData(payload: {
  dataset_name: string;
  csv_text?: string;
  rows?: InduceRowInput[];
}): Promise<EngineResult> {
  const live = await tryFetch<DashboardSnapshot>(
    "/api/induce",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    4000
  );
  if (live) return { snapshot: live, mode: "fastapi" };
  const rows = [...(payload.rows ?? []), ...(payload.csv_text ? parseCsvToRows(payload.csv_text) : [])];
  if (rows.length === 0) {
    throw new Error("No valid rows found in CSV/JSON input.");
  }
  localEngine = LocalSupplyEngine.fromInduced(payload.dataset_name, rows);
  return { snapshot: localEngine.analyze(), mode: "local" };
}

export async function decideTransfer(transferId: string, decision: "approve" | "dismiss"): Promise<EngineResult> {
  const live = await tryFetch<DashboardSnapshot>(`/api/transfers/${encodeURIComponent(transferId)}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision }),
  });
  if (live) return { snapshot: live, mode: "fastapi" };
  return { snapshot: localEngine.decideTransfer(transferId, decision), mode: "local" };
}

export async function decideProcurement(poId: string, decision: "approve" | "dismiss"): Promise<EngineResult> {
  const live = await tryFetch<DashboardSnapshot>(`/api/procurements/${encodeURIComponent(poId)}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ decision }),
  });
  if (live) return { snapshot: live, mode: "fastapi" };
  return { snapshot: localEngine.decideProcurement(poId, decision), mode: "local" };
}

export async function adjustInventory(payload: {
  facility_id: string;
  medicine_id: string;
  delta_units: number;
  expiry_days: number;
  reason: string;
}): Promise<EngineResult> {
  const live = await tryFetch<DashboardSnapshot>("/api/inventory/adjust", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (live) return { snapshot: live, mode: "fastapi" };
  return {
    snapshot: localEngine.adjustStock(
      payload.facility_id,
      payload.medicine_id,
      payload.delta_units,
      payload.expiry_days,
      payload.reason
    ),
    mode: "local",
  };
}

export async function fetchFdaShortages(): Promise<{ source: string; items: FdaShortageItem[] }> {
  const live = await tryFetch<{ source: string; items: FdaShortageItem[] }>("/api/fda-shortages", undefined, 4500);
  if (live) return live;
  return {
    source: "offline-reference",
    items: OFFLINE_FDA_SHORTAGES,
  };
}

export async function fetchHealthStatus(): Promise<HealthStatus | null> {
  return tryFetch<HealthStatus>("/api/health", undefined, 2500);
}

export async function askAiCopilot(
  question: string,
  snapshot?: DashboardSnapshot,
  options?: { activeTab?: string; history?: AiChatTurnInput[] }
): Promise<AiCopilotResponse> {
  const live = await tryFetch<AiCopilotResponse>(
    "/api/ai/copilot",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        active_tab: options?.activeTab ?? "dashboard",
        history: (options?.history ?? []).slice(-6),
      }),
    },
    18000
  );
  if (live) return live;

  const snap = snapshot ?? localEngine.analyze();
  const topCrit = snap.predictions.find((p) => p.status === "critical");
  const topTrf = snap.transfers.find((t) => t.status === "recommended");
  const lines: string[] = [];
  if (topCrit) {
    lines.push(
      `Priority Risk: ${topCrit.facility_code} holds ${topCrit.current_stock}u of ${topCrit.medicine_name} (${topCrit.days_to_stockout}d stockout horizon).`
    );
  }
  if (topTrf) {
    lines.push(
      `Recommended LP Transfer (${topTrf.id}): Move ${topTrf.units}u from ${topTrf.from_facility_code} (Batch ${topTrf.batch_id}, ${topTrf.batch_expiry_days}d) to ${topTrf.to_facility_code}, rescuing ${topTrf.expiry_units_rescued} expiring units ($${topTrf.value_saved.toLocaleString()}).`
    );
  }
  if (lines.length === 0) {
    lines.push(`Network stable: ${snap.impact.total_inventory_units} total units active with 0 critical shortages.`);
  }
  return {
    answer: lines.join("\n\n"),
    mode: "grounded-fallback",
    model: "shadow-qwen (local fallback)",
    fallback_reason: "FastAPI backend unreachable",
    suggested_actions: topTrf
      ? [
          {
            action_type: "approve_transfer",
            target_id: topTrf.id,
            label: `Authorize ${topTrf.from_facility_code} → ${topTrf.to_facility_code} (${topTrf.units}u)`,
          },
        ]
      : [],
  };
}

export async function explainTransferAi(
  transferId: string,
  snapshot?: DashboardSnapshot
): Promise<AiTransferBriefResponse> {
  const live = await tryFetch<AiTransferBriefResponse>(
    `/api/ai/transfers/${encodeURIComponent(transferId)}/explain`,
    { method: "POST" },
    18000
  );
  if (live) return live;

  const snap = snapshot ?? localEngine.analyze();
  const trf = snap.transfers.find((t) => t.id === transferId);
  if (!trf) {
    throw new Error(`Transfer ${transferId} not found.`);
  }
  return {
    transfer_id: transferId,
    brief: `• Clinical Urgency: ${trf.to_facility_code} has ${trf.recipient_days_before}d left; moving ${trf.units}u extends coverage to ${trf.recipient_days_after}d.\n• FEFO Safety: Batch ${trf.batch_id} (${trf.batch_expiry_days}d) rescues ${trf.expiry_units_rescued} units while ${trf.from_facility_code} keeps ${trf.donor_days_after}d reserve.\n• Protected Value: ${trf.distance_km}km (${trf.transit_hours}h), saves $${trf.value_saved.toLocaleString()}.`,
    mode: "grounded-fallback",
    model: "shadow-qwen (local fallback)",
    fallback_reason: "FastAPI backend unreachable",
  };
}

export async function parseAndInduceText(payload: {
  raw_text: string;
  dataset_name?: string;
  induce_immediately?: boolean;
}): Promise<AiUnstructuredParseResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const res = await fetch("/api/ai/induce-text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        raw_text: payload.raw_text,
        dataset_name: payload.dataset_name ?? "AI-Extracted Clinical Supply Telemetry",
        induce_immediately: payload.induce_immediately ?? true,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as { detail?: string } | null;
      throw new Error(errJson?.detail ?? `Failed to parse clinical text (${res.status})`);
    }
    return (await res.json()) as AiUnstructuredParseResponse;
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && !err.message.includes("Failed to fetch") && err.name !== "AbortError") {
      throw err;
    }
    throw new Error("Start the FastAPI backend to parse unstructured clinical dispatch text.");
  }
}
