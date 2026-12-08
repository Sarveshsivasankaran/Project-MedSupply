import type {
  ConsolidatedRoute,
  Facility,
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
  const arc = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(f1.lat)) * Math.cos(toRad(f2.lat)) * Math.sin(dLon / 2) ** 2;
  return Number(Math.max(MIN_ROAD_KM, 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(arc)) * ROAD_TORTUOSITY).toFixed(1));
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
