import { LocalSupplyEngine, parseCsvToRows } from "./localEngine";
import { buildLocalCopilotFallback, buildLocalTransferBrief, OFFLINE_FDA_SHORTAGES } from "./offlineFallback";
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
const channelControllers = new Map<string, AbortController>();

export { OFFLINE_FDA_SHORTAGES };

interface EngineResult {
  snapshot: DashboardSnapshot;
  mode: "fastapi" | "local";
}

async function tryFetch<T>(url: string, options?: RequestInit, timeoutMs = 2000, channel?: string): Promise<T | null> {
  if (channel) {
    channelControllers.get(channel)?.abort();
  }
  const controller = new AbortController();
  if (channel) {
    channelControllers.set(channel, controller);
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (channel && channelControllers.get(channel) === controller) {
      channelControllers.delete(channel);
    }
  }
}

export async function fetchSnapshot(scenario?: ScenarioId): Promise<EngineResult> {
  const qs = scenario ? `?scenario=${scenario}` : "";
  const live = await tryFetch<DashboardSnapshot>(`/api/snapshot${qs}`, undefined, 2500, "snapshot");
  if (live) return { snapshot: live, mode: "fastapi" };
  if (scenario && scenario !== localEngine.scenarioId && scenario !== "induced") {
    localEngine = new LocalSupplyEngine(scenario);
  }
  return { snapshot: localEngine.analyze(), mode: "local" };
}

export async function updateSimulation(config: SimulationConfig): Promise<EngineResult> {
  const live = await tryFetch<DashboardSnapshot>(
    "/api/simulate",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(config) },
    2500,
    "simulate"
  );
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
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) },
    4000
  );
  if (live) return { snapshot: live, mode: "fastapi" };
  const rows = [...(payload.rows ?? []), ...(payload.csv_text ? parseCsvToRows(payload.csv_text) : [])];
  if (rows.length === 0) throw new Error("No valid rows found in CSV/JSON input.");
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
    snapshot: localEngine.adjustStock(payload.facility_id, payload.medicine_id, payload.delta_units, payload.expiry_days, payload.reason),
    mode: "local",
  };
}

export async function fetchFdaShortages(): Promise<{ source: string; items: FdaShortageItem[] }> {
  const live = await tryFetch<{ source: string; items: FdaShortageItem[] }>("/api/fda-shortages", undefined, 4500);
  return live ?? { source: "offline-reference", items: OFFLINE_FDA_SHORTAGES };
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
      body: JSON.stringify({ question, active_tab: options?.activeTab ?? "dashboard", history: (options?.history ?? []).slice(-6) }),
    },
    18000
  );
  return live ?? buildLocalCopilotFallback(snapshot ?? localEngine.analyze());
}

export async function explainTransferAi(transferId: string, snapshot?: DashboardSnapshot): Promise<AiTransferBriefResponse> {
  const live = await tryFetch<AiTransferBriefResponse>(
    `/api/ai/transfers/${encodeURIComponent(transferId)}/explain`,
    { method: "POST" },
    18000
  );
  return live ?? buildLocalTransferBrief(transferId, snapshot ?? localEngine.analyze());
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
    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as { detail?: string } | null;
      throw new Error(errJson?.detail ?? `Failed to parse clinical text (${res.status})`);
    }
    return (await res.json()) as AiUnstructuredParseResponse;
  } catch (err) {
    if (err instanceof Error && !err.message.includes("Failed to fetch") && err.name !== "AbortError") {
      throw err;
    }
    throw new Error("Start the FastAPI backend to parse unstructured clinical dispatch text.");
  } finally {
    clearTimeout(timer);
  }
}
