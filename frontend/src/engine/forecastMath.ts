import { expiryDateStr } from "./seedDatasets";
import type {
  AiDecisionBrief,
  ConsolidatedRoute,
  ConsumptionProfile,
  Facility,
  ForecastPoint,
  ImpactSummary,
  InTransitShipment,
  InventoryBatch,
  Medicine,
  PendingPurchaseOrder,
  ProcurementRecommendation,
  SimulationConfig,
  StockoutPrediction,
  TransferProposal,
} from "../types/supply";

const EARTH_RADIUS_KM = 6371;
const ROAD_TORTUOSITY = 1.32;
const MIN_ROAD_KM = 4.5;
const COURIER_SPEED_KMH = 42;
const PRIORITY_RANK: Record<TransferProposal["priority"], number> = { critical: 0, high: 1, moderate: 2 };
const URGENCY_RANK: Record<ProcurementRecommendation["urgency"], number> = { immediate: 0, scheduled: 1, monitor: 2 };

export function shortMedName(medicineName: string): string {
  return medicineName.split("(")[0].trim();
}

export function haversineKm(f1: Facility, f2: Facility): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(f2.lat - f1.lat);
  const dLon = toRad(f2.lng - f1.lng);
  const arc =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(f1.lat)) * Math.cos(toRad(f2.lat)) * Math.sin(dLon / 2) ** 2;
  return Number(Math.max(MIN_ROAD_KM, 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(arc)) * ROAD_TORTUOSITY).toFixed(1));
}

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

export function optimizeTransfers(
  medicines: Medicine[],
  facilities: Facility[],
  facMap: Map<string, Facility>,
  predMap: Map<string, StockoutPrediction>,
  inTransit: InTransitShipment[],
  transferDecisions: Record<string, TransferProposal["status"]>,
  config: SimulationConfig
): TransferProposal[] {
  const transfers: TransferProposal[] = [];
  for (const med of medicines) {
    const donors: Array<{ pred: StockoutPrediction; cap: number; batch: InventoryBatch }> = [];
    const recipients: Array<{ pred: StockoutPrediction; need: number }> = [];

    for (const fac of facilities) {
      if (config.blocked_facility_id === fac.id || (med.cold_chain_required && !fac.cold_chain_capable)) continue;
      const pred = predMap.get(`${fac.id}|${med.id}`);
      if (!pred) continue;

      const cap = Math.max(0, pred.current_stock - Math.ceil(pred.daily_burn_rate * config.donor_min_buffer_days));
      const viable = pred.batches.find((b) => b.expiry_days >= 6 && b.quantity > 0);
      if (cap >= 8 && viable) donors.push({ pred, cap, batch: viable });

      const inbound = inTransit
        .filter((s) => s.to_facility_id === fac.id && s.medicine_id === med.id && s.status === "in_transit")
        .reduce((acc, s) => acc + s.units, 0);
      const target = Math.ceil(pred.daily_burn_rate * (config.safety_buffer_days + 12));
      if (pred.status !== "healthy" || pred.days_to_stockout < config.safety_buffer_days + 5) {
        const need = Math.max(0, target - (pred.current_stock + inbound));
        if (need >= 5) recipients.push({ pred, need });
      }
    }

    const edges: Array<{ dIdx: number; rIdx: number; score: number; dist: number }> = [];
    donors.forEach((d, dIdx) => {
      const dFac = facMap.get(d.pred.facility_id)!;
      recipients.forEach((r, rIdx) => {
        if (d.pred.facility_id === r.pred.facility_id) return;
        const dist = haversineKm(dFac, facMap.get(r.pred.facility_id)!);
        const cost = dist * 0.14 + (med.cold_chain_required ? 1.25 : 0.45);
        const reward =
          (r.pred.status === "critical" ? 25 : 14) +
          Math.max(0, 12 - r.pred.days_to_stockout) * 1.5 +
          (d.pred.stranded_expiry_units > 0 || d.batch.expiry_days <= 30 ? 16 : 2);
        edges.push({ dIdx, rIdx, score: cost - reward, dist });
      });
    });
    edges.sort((a, b) => a.score - b.score);

    for (const edge of edges) {
      if (edge.score >= 0) continue;
      const d = donors[edge.dIdx];
      const r = recipients[edge.rIdx];
      const qty = Math.min(d.cap, r.need);
      if (qty < 5) continue;
      d.cap -= qty;
      r.need -= qty;

      const dFac = facMap.get(d.pred.facility_id)!;
      const rFac = facMap.get(r.pred.facility_id)!;
      const rescued = d.batch.expiry_days <= config.expiry_warning_days ? Math.min(qty, d.pred.stranded_expiry_units) : 0;
      const rDaysAfter = Number(((r.pred.current_stock + qty) / Math.max(0.1, r.pred.daily_burn_rate)).toFixed(1));
      const dDaysAfter = Number(((d.pred.current_stock - qty) / Math.max(0.1, d.pred.daily_burn_rate)).toFixed(1));
      const pid = `TRF-${med.id.toUpperCase()}-${dFac.code}-${rFac.code}`;
      const priority: TransferProposal["priority"] =
        r.pred.days_to_stockout <= 5 ? "critical" : r.pred.status === "warning" || rescued > 0 ? "high" : "moderate";

      transfers.push({
        id: pid,
        medicine_id: med.id,
        medicine_name: med.name,
        from_facility_id: dFac.id,
        from_facility_name: dFac.name,
        from_facility_code: dFac.code,
        to_facility_id: rFac.id,
        to_facility_name: rFac.name,
        to_facility_code: rFac.code,
        units: qty,
        batch_id: d.batch.batch_id,
        batch_expiry_days: d.batch.expiry_days,
        distance_km: edge.dist,
        transit_hours: Number(Math.max(0.8, edge.dist / COURIER_SPEED_KMH + 0.6).toFixed(1)),
        cold_chain_verified: !med.cold_chain_required || (dFac.cold_chain_capable && rFac.cold_chain_capable),
        transport_cost: Number((qty * (edge.dist * 0.14 + (med.cold_chain_required ? 1.25 : 0.45))).toFixed(2)),
        expiry_units_rescued: rescued,
        value_saved: Number((rescued * med.unit_cost + qty * med.unit_cost * 0.45).toFixed(2)),
        recipient_stock_before: r.pred.current_stock,
        recipient_days_before: r.pred.days_to_stockout,
        recipient_days_after: rDaysAfter,
        donor_stock_before: d.pred.current_stock,
        donor_days_after: dDaysAfter,
        p80_donor_safe:
          d.pred.current_stock - qty >= Math.ceil(Math.max(d.pred.daily_burn_rate, d.pred.p80_daily_burn) * config.donor_min_buffer_days),
        priority,
        rationale: `${rFac.name} faces stockout in ${r.pred.days_to_stockout} days (${r.pred.current_stock} ${med.unit} at ${r.pred.daily_burn_rate}/day). ${dFac.name} holds ${d.pred.current_stock} ${med.unit}. ${rescued > 0 ? `FEFO Batch ${d.batch.batch_id} (expires in ${d.batch.expiry_days}d) rescues ${rescued} stranded units.` : `Dispatched from FEFO Batch ${d.batch.batch_id}.`}`,
        counterfactual: `Without transfer: ${rFac.code} runs dry in ${r.pred.days_to_stockout}d${rescued > 0 ? ` and ${rescued} units expire unused at ${dFac.code}` : ""}. With transfer: ${rFac.code} reaches ${rDaysAfter}d coverage while ${dFac.code} retains ${dDaysAfter}d buffer.`,
        status: transferDecisions[pid] ?? "recommended",
      });
    }
  }
  return transfers.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || b.value_saved - a.value_saved);
}

export function planProcurementOrders(
  predictions: StockoutPrediction[],
  medMap: Map<string, Medicine>,
  transfers: TransferProposal[],
  pendingOrders: PendingPurchaseOrder[],
  poDecisions: Record<string, ProcurementRecommendation["status"]>,
  leadTimeDelayDays: number
): ProcurementRecommendation[] {
  const inboundMap = new Map<string, number>();
  for (const t of transfers) {
    if (t.status !== "dismissed") inboundMap.set(`${t.to_facility_id}|${t.medicine_id}`, (inboundMap.get(`${t.to_facility_id}|${t.medicine_id}`) ?? 0) + t.units);
  }
  for (const o of pendingOrders) {
    if (o.status === "ordered") inboundMap.set(`${o.facility_id}|${o.medicine_id}`, (inboundMap.get(`${o.facility_id}|${o.medicine_id}`) ?? 0) + o.units);
  }

  const zMap: Record<string, [number, number]> = { vital: [2.33, 99], essential: [1.65, 95], necessary: [1.28, 90] };
  const procurements: ProcurementRecommendation[] = [];
  for (const pred of predictions) {
    const med = medMap.get(pred.medicine_id)!;
    const inbound = inboundMap.get(`${pred.facility_id}|${pred.medicine_id}`) ?? 0;
    const effStock = pred.current_stock + inbound;
    const effLead = med.lead_time_days + leadTimeDelayDays;
    const [zScore, svcPct] = zMap[med.criticality] ?? [1.65, 95];
    const sigma = Math.max(0.25, pred.daily_burn_rate * 0.18);
    const sigmaLt = Math.max(0.4, effLead * 0.22);
    const safetyStock = Math.ceil(zScore * Math.sqrt(effLead * sigma * sigma + pred.daily_burn_rate ** 2 * sigmaLt * sigmaLt));
    const rop = Math.ceil(pred.daily_burn_rate * effLead + safetyStock);
    const eoqRaw = Math.sqrt((2 * pred.daily_burn_rate * 365 * 45) / Math.max(0.5, med.holding_cost_per_unit_day * 365));
    const eoq = Math.max(med.min_order_qty, Math.ceil(Math.round(eoqRaw) / 10) * 10);

    if (effStock <= rop || pred.status !== "healthy") {
      const deficit = Math.max(0, rop + Math.floor(pred.daily_burn_rate * 14) - effStock);
      const orderQty = Math.max(med.min_order_qty, eoq, Math.ceil(deficit / 10) * 10);
      const poid = `PO-${med.id.toUpperCase()}-${pred.facility_code}`;
      procurements.push({
        id: poid,
        medicine_id: med.id,
        medicine_name: med.name,
        facility_id: pred.facility_id,
        facility_name: pred.facility_name,
        current_stock: pred.current_stock,
        inbound_transfer_units: inbound,
        daily_demand: pred.daily_burn_rate,
        reorder_point: rop,
        safety_stock: safetyStock,
        service_level_pct: svcPct,
        eoq_units: eoq,
        recommended_order_units: orderQty,
        lead_time_days: effLead,
        estimated_cost: Number((orderQty * med.unit_cost).toFixed(2)),
        urgency: effStock <= pred.daily_burn_rate * (effLead + 3) ? "immediate" : "scheduled",
        rationale: `Effective inventory (${pred.current_stock} on-hand + ${inbound} inbound = ${effStock} ${med.unit}) is below dynamic Reorder Point (${rop} ${med.unit}) at ${effLead}d lead time.`,
        status: poDecisions[poid] ?? "recommended",
      });
    }
  }
  return procurements.sort((a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] || b.estimated_cost - a.estimated_cost);
}

export function buildConsolidatedRoutes(
  transfers: TransferProposal[],
  facMap: Map<string, Facility>,
  medMap: Map<string, Medicine>
): ConsolidatedRoute[] {
  const byDonor = new Map<string, TransferProposal[]>();
  for (const t of transfers) {
    if (t.status === "dismissed") continue;
    const list = byDonor.get(t.from_facility_id) ?? [];
    list.push(t);
    byDonor.set(t.from_facility_id, list);
  }
  return Array.from(byDonor.entries()).map(([donorId, grp]) => {
    const donor = facMap.get(donorId)!;
    const ord = [...grp].sort((a, b) => a.distance_km - b.distance_km);
    const naiveKm = ord.reduce((s, x) => s + x.distance_km, 0);
    const chainedKm = Number((naiveKm * (ord.length > 1 ? 0.74 : 1)).toFixed(1));
    return {
      id: `RTE-${donor.code}`,
      origin_code: donor.code,
      origin_name: donor.name,
      stops: ord.map((x) => `${x.to_facility_code} (${x.units}u ${shortMedName(x.medicine_name)})`),
      transfer_ids: ord.map((x) => x.id),
      total_units: ord.reduce((s, x) => s + x.units, 0),
      total_distance_km: chainedKm,
      estimated_hours: Number(Math.max(0.9, chainedKm / COURIER_SPEED_KMH + 0.5 * ord.length).toFixed(1)),
      cold_chain_required: ord.some((x) => Boolean(medMap.get(x.medicine_id)?.cold_chain_required)),
      cost_savings: Number((ord.reduce((s, x) => s + x.transport_cost, 0) * (ord.length > 1 ? 0.26 : 0)).toFixed(2)),
    };
  });
}

export function buildAiBriefs(
  predictions: StockoutPrediction[],
  transfers: TransferProposal[],
  procurements: ProcurementRecommendation[]
): AiDecisionBrief[] {
  const briefs: AiDecisionBrief[] = [];
  for (const p of predictions.filter((x) => x.status === "critical").slice(0, 2)) {
    const trf = transfers.find((t) => t.to_facility_id === p.facility_id && t.medicine_id === p.medicine_id && t.status === "recommended");
    briefs.push({
      id: `BRIEF-STK-${p.facility_id}-${p.medicine_id}`,
      severity: "critical",
      category: "stockout",
      title: `Prevent Stockout: ${shortMedName(p.medicine_name)}`,
      summary: `${p.facility_name} will deplete in ${p.days_to_stockout} days (${p.current_stock} units left).`,
      affected_facilities: [p.facility_code],
      root_cause: `Daily consumption at ${p.daily_burn_rate}/day (${p.burn_trend_pct >= 0 ? "+" : ""}${p.burn_trend_pct}% trend) exceeds safety buffer.`,
      recommended_action: trf ? `Approve transfer of ${trf.units} units from ${trf.from_facility_code}` : `Place immediate EOQ order for ${p.medicine_name}`,
      impact_metric: `${p.stockout_risk_pct}% stockout probability`,
      target_id: trf?.id ?? p.medicine_id,
    });
  }
  for (const t of transfers.filter((x) => x.status === "recommended").slice(0, 2)) {
    briefs.push({
      id: `BRIEF-TRF-${t.id}`,
      severity: "opportunity",
      category: "redistribution",
      title: "Redistribute Surplus Resources",
      summary: `Transfer ${t.units} units of ${shortMedName(t.medicine_name)} from ${t.from_facility_code} to ${t.to_facility_code}.`,
      affected_facilities: [t.from_facility_code, t.to_facility_code],
      root_cause: t.rationale,
      recommended_action: `Dispatch FEFO batch ${t.batch_id} (${t.transit_hours}h transit)`,
      impact_metric: `$${t.value_saved.toLocaleString()} value protected`,
      target_id: t.id,
    });
  }
  const firstPo = procurements.find((x) => x.status === "recommended");
  if (firstPo) {
    briefs.push({
      id: `BRIEF-PO-${firstPo.id}`,
      severity: firstPo.urgency === "immediate" ? "warning" : "info",
      category: "procurement",
      title: "Procurement Suggestion",
      summary: `Order ${firstPo.recommended_order_units} units of ${shortMedName(firstPo.medicine_name)} for ${firstPo.facility_name} (Lead Time: ${firstPo.lead_time_days}d).`,
      affected_facilities: [firstPo.facility_name],
      root_cause: firstPo.rationale,
      recommended_action: `Issue EOQ Purchase Order ($${firstPo.estimated_cost.toLocaleString()})`,
      impact_metric: `ROP ${firstPo.reorder_point} units`,
      target_id: firstPo.id,
    });
  }
  return briefs;
}

export function buildImpactSummary(
  facilities: Facility[],
  medicines: Medicine[],
  batches: InventoryBatch[],
  predictions: StockoutPrediction[],
  transfers: TransferProposal[],
  procurements: ProcurementRecommendation[]
): ImpactSummary {
  const atRiskPreds = predictions.filter((p) => p.days_to_stockout <= 7);
  const activeTrf = transfers.filter((t) => t.status !== "dismissed");
  const coveredKeys = new Set([
    ...activeTrf.map((t) => `${t.to_facility_id}|${t.medicine_id}`),
    ...procurements.filter((po) => po.status === "ordered").map((po) => `${po.facility_id}|${po.medicine_id}`),
  ]);
  const coveredCount = atRiskPreds.filter((p) => coveredKeys.has(`${p.facility_id}|${p.medicine_id}`)).length;
  const totalStranded = predictions.reduce((s, p) => s + p.stranded_expiry_units, 0);
  const rescuedUnits = activeTrf.reduce((s, t) => s + t.expiry_units_rescued, 0);

  return {
    total_medicines_tracked: medicines.length,
    total_facilities: facilities.length,
    at_risk_stockout_count: atRiskPreds.length,
    expiring_soon_count: predictions.filter((p) => p.expiring_soon_units > 0).length,
    suggested_transfers_count: transfers.filter((t) => t.status === "recommended").length,
    pending_procurement_count: procurements.filter((p) => p.status === "recommended").length,
    stockout_risk_reduction_pct: atRiskPreds.length ? Math.min(98, Math.round((coveredCount / atRiskPreds.length) * 94)) : 96,
    waste_reduction_pct: totalStranded > 0 ? Math.min(92, Math.round((rescuedUnits / totalStranded) * 88)) : 72,
    patient_coverage_pct: atRiskPreds.length
      ? coveredCount === atRiskPreds.length
        ? 100
        : Math.round(78 + (22 * coveredCount) / atRiskPreds.length)
      : 100,
    total_value_saved: Number(activeTrf.reduce((s, t) => s + t.value_saved, 0).toFixed(2)),
    units_rescued_from_expiry: rescuedUnits,
    total_inventory_units: batches.reduce((s, b) => s + b.quantity, 0),
  };
}
