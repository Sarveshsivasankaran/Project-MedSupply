import { expiryDateStr } from "./seedDatasets";
import type {
  ConsumptionProfile,
  Facility,
  ForecastPoint,
  InventoryBatch,
  Medicine,
  SimulationConfig,
  StockoutPrediction,
} from "../types/supply";

export { buildAiBriefs, buildImpactSummary } from "./forecastBriefs";
export { buildConsolidatedRoutes, haversineKm, optimizeTransfers, planProcurementOrders, shortMedName } from "./forecastOptimize";

export function holtForecast(history: number[], baseDemand: number, surgeMult: number): [number, number, number] {
  const arr = history.length ? history : Array<number>(14).fill(baseDemand);
  const alpha = 0.35;
  const beta = 0.15;
  let level = arr[0];
  let trend = ((arr[arr.length - 1] - arr[0]) / Math.max(1, arr.length - 1)) * 0.25;
  const residuals: number[] = [];
  for (let i = 1; i < arr.length; i++) {
    const prev = level;
    residuals.push(arr[i] - (level + trend));
    level = alpha * arr[i] + (1 - alpha) * (level + trend);
    trend = beta * (level - prev) + (1 - beta) * trend;
  }
  const adjusted = Number((Math.max(0.25, 0.55 * (level + trend) + 0.45 * baseDemand) * surgeMult).toFixed(2));
  const meanRes = residuals.reduce((s, v) => s + v, 0) / Math.max(1, residuals.length);
  const variance = residuals.reduce((s, v) => s + (v - meanRes) ** 2, 0) / Math.max(1, residuals.length);
  const stdDev = Math.max(0.12, Number((Math.sqrt(variance) * surgeMult).toFixed(2)));
  const half = Math.max(1, Math.floor(arr.length / 2));
  const firstHalf = arr.slice(0, half).reduce((s, v) => s + v, 0) / half;
  const secondHalf = arr.slice(half).reduce((s, v) => s + v, 0) / Math.max(1, arr.length - half);
  const trendPct = Number((((secondHalf - firstHalf) / Math.max(0.1, firstHalf)) * 100 + (surgeMult - 1) * 100).toFixed(1));
  return [adjusted, stdDev, trendPct];
}

export function deductFefoBatches(
  pool: InventoryBatch[],
  facilityId: string,
  medicineId: string,
  unitsNeeded: number,
  currentDay: number
): { unmet: number; earliestDate: string } {
  const ordered = pool
    .filter((b) => b.facility_id === facilityId && b.medicine_id === medicineId && b.quantity > 0)
    .sort((a, b) => a.expiry_days - b.expiry_days);
  const earliestDate = ordered[0]?.expiry_date ?? expiryDateStr(currentDay + 30);
  let remaining = Math.max(0, unitsNeeded);
  for (const batch of ordered) {
    if (remaining <= 0) break;
    const take = Math.min(batch.quantity, remaining);
    batch.quantity -= take;
    remaining -= take;
  }
  return { unmet: remaining, earliestDate };
}

export function buildPairPrediction(
  fac: Facility,
  med: Medicine,
  facBatches: InventoryBatch[],
  profile: ConsumptionProfile | undefined,
  config: SimulationConfig,
  currentDay: number
): StockoutPrediction {
  const baseDemand = profile?.base_daily_demand ?? 1.0;
  const history = profile?.daily_history ?? Array<number>(14).fill(baseDemand);
  const surgeMult = 1 + (!config.surge_facility_id || config.surge_facility_id === fac.id ? config.surge_pct / 100 : 0);
  const [dailyBurn, stdDev, trendPct] = holtForecast(history, baseDemand, surgeMult);

  const currentStock = facBatches.reduce((s, b) => s + b.quantity, 0);
  const daysToStockout = Number((currentStock / Math.max(0.1, dailyBurn)).toFixed(1));
  const effLead = med.lead_time_days + config.lead_time_delay_days;

  let riskPct: number;
  if (daysToStockout <= effLead) {
    riskPct = Math.min(99, Number((82 + (effLead - daysToStockout) * 4.5).toFixed(1)));
  } else if (daysToStockout <= config.safety_buffer_days) {
    const ratio = (config.safety_buffer_days - daysToStockout) / Math.max(1, config.safety_buffer_days - effLead);
    riskPct = Number((48 + ratio * 34).toFixed(1));
  } else {
    riskPct = Math.max(3.5, Number((42 * Math.exp(-0.12 * (daysToStockout - config.safety_buffer_days))).toFixed(1)));
  }

  const status: StockoutPrediction["status"] =
    daysToStockout <= Math.max(5, effLead) ? "critical" : daysToStockout <= config.safety_buffer_days + 3 ? "warning" : "healthy";

  let consumed = 0;
  let stranded = 0;
  for (const b of facBatches) {
    const used = Math.min(b.quantity, Math.max(0, b.expiry_days * dailyBurn - consumed));
    stranded += Math.max(0, Math.round(b.quantity - used));
    consumed += used;
  }

  const safetyThreshold = Number((dailyBurn * config.safety_buffer_days).toFixed(1));
  const forecastSeries: ForecastPoint[] = [0, 3, 7, 10, 14].map((d) => {
    const proj = Math.max(0, Number((currentStock - dailyBurn * d).toFixed(1)));
    const spread = Number((1.645 * stdDev * Math.sqrt(d)).toFixed(1));
    return {
      day: d,
      label: d === 0 ? `Day ${currentDay}` : `+${d}d`,
      projected_stock: proj,
      lower_bound: Math.max(0, Number((proj - spread).toFixed(1))),
      upper_bound: Math.max(0, Number((proj + spread).toFixed(1))),
      safety_threshold: safetyThreshold,
    };
  });

  const mcProb7d = Number(Math.min(99.5, Math.max(0.5, daysToStockout <= 7 ? 75 + (7 - daysToStockout) * 5 : riskPct * 0.65)).toFixed(1));
  const mcProb14d = Number(Math.min(99.5, Math.max(1, daysToStockout <= 14 ? 70 + (14 - daysToStockout) * 3 : riskPct * 0.9)).toFixed(1));

  return {
    facility_id: fac.id,
    facility_name: fac.name,
    facility_code: fac.code,
    medicine_id: med.id,
    medicine_name: med.name,
    category: med.category,
    criticality: med.criticality,
    cold_chain_required: med.cold_chain_required,
    unit_cost: med.unit_cost,
    current_stock: currentStock,
    daily_burn_rate: dailyBurn,
    burn_trend_pct: trendPct,
    days_to_stockout: daysToStockout,
    stockout_risk_pct: riskPct,
    status,
    earliest_expiry_days: facBatches[0]?.expiry_days ?? 999,
    earliest_expiry_date: facBatches[0]?.expiry_date ?? "N/A",
    expiring_soon_units: facBatches.filter((b) => b.expiry_days <= config.expiry_warning_days).reduce((s, b) => s + b.quantity, 0),
    stranded_expiry_units: stranded,
    batches: facBatches,
    forecast_series: forecastSeries,
    mc_prob_7d: mcProb7d,
    mc_prob_14d: mcProb14d,
    p10_days: daysToStockout <= 14 ? Number(Math.max(0.5, daysToStockout * 0.78).toFixed(1)) : null,
    p50_days: daysToStockout <= 14 ? Number(daysToStockout.toFixed(1)) : null,
    p90_days: daysToStockout <= 14 ? Number(Math.min(14, daysToStockout * 1.25).toFixed(1)) : null,
    p80_daily_burn: Number((dailyBurn * 1.18).toFixed(2)),
    cusum_anomaly: trendPct >= 18 || config.surge_pct >= 25,
    cusum_score: Number(Math.max(0, trendPct / 10).toFixed(2)),
    shortage_archetype: "HEALTHY",
    archetype_rationale: "Nominal baseline.",
    domino_risk_score: 0,
    domino_tier: "Isolated",
  };
}

export function enrichDiagnostics(predictions: StockoutPrediction[], leadTimeDelayDays: number): void {
  const minDaysByFac = new Map<string, number>();
  for (const p of predictions) {
    minDaysByFac.set(p.facility_id, Math.min(minDaysByFac.get(p.facility_id) ?? 99, p.days_to_stockout));
  }
  for (const p of predictions) {
    if (p.status === "healthy") {
      p.shortage_archetype = p.stranded_expiry_units > 0 ? "OVERSTOCK_EXPIRY" : "HEALTHY";
      p.archetype_rationale =
        p.stranded_expiry_units > 0
          ? "Inventory velocity too slow to clear shortest-dated FEFO lots before expiry."
          : "Consumption and replenishment within normal variance.";
    } else if (p.burn_trend_pct >= 14 || p.cusum_anomaly) {
      p.shortage_archetype = "DEMAND_SURGE";
      p.archetype_rationale = `Upward demand shift (+${p.burn_trend_pct}%) detected — prioritize LP transfer.`;
    } else if (leadTimeDelayDays > 0 || p.burn_trend_pct >= -3) {
      p.shortage_archetype = "SUPPLY_DISRUPTION";
      p.archetype_rationale = "Demand steady while shelf coverage dropped below replenishment lead time.";
    } else {
      p.shortage_archetype = "CHRONIC_EROSION";
      p.archetype_rationale = "Gradual multi-week depletion eroding safety buffer.";
    }
    const dScore = Number((Math.min(1, Math.max(0, 1 - (minDaysByFac.get(p.facility_id) ?? 14) / 14)) * 88).toFixed(1));
    p.domino_risk_score = dScore;
    p.domino_tier = dScore >= 70 ? "High Contagion" : dScore >= 45 ? "Spillover Risk" : dScore >= 25 ? "Watch" : "Isolated";
  }
}
