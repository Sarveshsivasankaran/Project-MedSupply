import { LocalSupplyEngine, parseCsvToRows } from "./localEngine";
import type { DashboardSnapshot, FdaShortageItem, InduceRowInput, ScenarioId, SimulationConfig } from "../types/supply";

let localEngine = new LocalSupplyEngine("challenge");

export interface EngineResult {
  snapshot: DashboardSnapshot;
  mode: "fastapi" | "local";
}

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
    items: [
      { generic_name: "Insulin Glargine", status: "Regional Tightness", availability: "Cold-chain allocation", therapeutic_category: "Endocrinology", updated: "WHO EML Reference" },
      { generic_name: "Ceftriaxone Sodium Injection", status: "Active Monitoring", availability: "Lead time 3-5 days", therapeutic_category: "Anti-infective", updated: "WHO EML Reference" },
      { generic_name: "Epinephrine 1mg/mL Ampoules", status: "Critical Buffer", availability: "Intermittent backorder", therapeutic_category: "Emergency Care", updated: "WHO EML Reference" },
    ],
  };
}
