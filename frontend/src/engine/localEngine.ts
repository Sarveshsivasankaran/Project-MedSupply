import { buildInducedNetworkData, parseCsvToRows } from "./csvIngestor";
import {
  buildAiBriefs,
  buildConsolidatedRoutes,
  buildImpactSummary,
  buildPairPrediction,
  deductFefoBatches,
  enrichDiagnostics,
  holtForecast,
  optimizeTransfers,
  planProcurementOrders,
  shortMedName,
} from "./forecastMath";
import { expiryDateStr, getSeedData } from "./seedDatasets";
import type {
  AuditLogEntry,
  ConsumptionProfile,
  DailyTimelinePoint,
  DashboardSnapshot,
  Facility,
  InTransitShipment,
  InduceRowInput,
  InventoryBatch,
  Medicine,
  PendingPurchaseOrder,
  ScenarioId,
  SimulationConfig,
  StockoutPrediction,
} from "../types/supply";

export { parseCsvToRows };

export class LocalSupplyEngine {
  scenarioId: ScenarioId;
  scenarioName: string;
  facilities: Facility[];
  medicines: Medicine[];
  batches: InventoryBatch[];
  baselineBatches: InventoryBatch[];
  consumption: ConsumptionProfile[];
  config: SimulationConfig;
  inductionSummary: string | null = null;
  transferDecisions: Record<string, "recommended" | "approved" | "dismissed"> = {};
  poDecisions: Record<string, "recommended" | "ordered" | "dismissed"> = {};
  auditLog: AuditLogEntry[] = [];
  inTransit: InTransitShipment[] = [];
  pendingOrders: PendingPurchaseOrder[] = [];

  currentDay = 0;
  aiStockoutEvents = 0;
  baselineStockoutEvents = 0;
  aiMissedDoses = 0;
  baselineMissedDoses = 0;
  aiExpiredUnits = 0;
  baselineExpiredUnits = 0;
  aiWasteValue = 0;
  baselineWasteValue = 0;
  timeline: DailyTimelinePoint[] = [];

  constructor(scenarioId: ScenarioId = "challenge") {
    const seed = getSeedData(scenarioId === "induced" ? "challenge" : scenarioId);
    this.scenarioId = scenarioId;
    this.scenarioName = seed.scenarioName;
    this.facilities = seed.facilities;
    this.medicines = seed.medicines;
    this.batches = seed.batches.map((b) => ({ ...b }));
    this.baselineBatches = seed.batches.map((b) => ({ ...b }));
    this.consumption = seed.consumption;
    this.config = {
      scenario_id: scenarioId,
      surge_facility_id: null,
      surge_pct: 0,
      lead_time_delay_days: 0,
      safety_buffer_days: 7,
      expiry_warning_days: 30,
      donor_min_buffer_days: 10,
      blocked_facility_id: null,
    };
    const initTotal = this.batches.reduce((s, b) => s + b.quantity, 0);
    this.timeline = [
      { day: 0, label: "Day 0", ai_total_stock: initTotal, baseline_total_stock: initTotal, ai_stockouts: 0, baseline_stockouts: 0, ai_expired_units: 0, baseline_expired_units: 0 },
    ];
  }

  static fromInduced(datasetName: string, rows: InduceRowInput[]): LocalSupplyEngine {
    const eng = new LocalSupplyEngine("induced");
    const built = buildInducedNetworkData(datasetName, rows, shortMedName);
    eng.facilities = built.facilities;
    eng.medicines = built.medicines;
    eng.batches = built.batches;
    eng.baselineBatches = built.batches.map((b) => ({ ...b }));
    eng.consumption = built.consumption;
    eng.scenarioName = built.scenarioName;
    eng.inductionSummary = built.inductionSummary;
    const initTotal = eng.batches.reduce((s, b) => s + b.quantity, 0);
    eng.timeline = [{ day: 0, label: "Day 0", ai_total_stock: initTotal, baseline_total_stock: initTotal, ai_stockouts: 0, baseline_stockouts: 0, ai_expired_units: 0, baseline_expired_units: 0 }];
    eng.recordAudit("data_induced", "Real-World Dataset Induced", eng.inductionSummary);
    return eng;
  }

  private recordAudit(actionType: AuditLogEntry["action_type"], title: string, details: string, valueImpact = 0): void {
    this.auditLog.push({ id: `AUD-${String(this.auditLog.length + 1).padStart(3, "0")}`, timestamp: `Day ${this.currentDay}`, action_type: actionType, title, details, value_impact: valueImpact });
  }

  analyze(): DashboardSnapshot {
    const facMap = new Map(this.facilities.map((f) => [f.id, f]));
    const medMap = new Map(this.medicines.map((m) => [m.id, m]));
    const predictions: StockoutPrediction[] = [];
    const predMap = new Map<string, StockoutPrediction>();

    for (const fac of this.facilities) {
      for (const med of this.medicines) {
        const facBatches = this.batches.filter((b) => b.facility_id === fac.id && b.medicine_id === med.id && b.quantity > 0).sort((a, b) => a.expiry_days - b.expiry_days);
        const profile = this.consumption.find((c) => c.facility_id === fac.id && c.medicine_id === med.id);
        if (!facBatches.length && !profile) continue;
        const pred = buildPairPrediction(fac, med, facBatches, profile, this.config, this.currentDay);
        predictions.push(pred);
        predMap.set(`${fac.id}|${med.id}`, pred);
      }
    }

    enrichDiagnostics(predictions, this.config.lead_time_delay_days);
    const transfers = optimizeTransfers(this.medicines, this.facilities, facMap, predMap, this.inTransit, this.transferDecisions, this.config);
    const procurements = planProcurementOrders(predictions, medMap, transfers, this.pendingOrders, this.poDecisions, this.config.lead_time_delay_days);
    const consolidatedRoutes = buildConsolidatedRoutes(transfers, facMap, medMap);
    predictions.sort((a, b) => a.days_to_stockout - b.days_to_stockout || b.stranded_expiry_units - a.stranded_expiry_units);

    return {
      scenario_id: this.scenarioId,
      scenario_name: this.scenarioName,
      generated_at: new Date().toLocaleTimeString(),
      config: { ...this.config },
      facilities: this.facilities,
      medicines: this.medicines,
      predictions,
      transfers,
      consolidated_routes: consolidatedRoutes,
      procurements,
      ai_briefs: buildAiBriefs(predictions, transfers, procurements),
      impact: buildImpactSummary(this.facilities, this.medicines, this.batches, predictions, transfers, procurements),
      audit_log: [...this.auditLog].reverse().slice(0, 30),
      in_transit: [...this.inTransit].reverse(),
      pending_orders: [...this.pendingOrders].reverse(),
      workflow_metrics: {
        current_day: this.currentDay,
        sim_date: expiryDateStr(this.currentDay),
        ai_stockout_events: this.aiStockoutEvents,
        baseline_stockout_events: this.baselineStockoutEvents,
        ai_missed_doses: Number(this.aiMissedDoses.toFixed(1)),
        baseline_missed_doses: Number(this.baselineMissedDoses.toFixed(1)),
        ai_expired_units: this.aiExpiredUnits,
        baseline_expired_units: this.baselineExpiredUnits,
        ai_waste_value: Number(this.aiWasteValue.toFixed(2)),
        baseline_waste_value: Number(this.baselineWasteValue.toFixed(2)),
        in_transit_count: this.inTransit.filter((s) => s.status === "in_transit").length,
        delivered_count: this.inTransit.filter((s) => s.status === "delivered").length,
        pending_po_count: this.pendingOrders.filter((o) => o.status === "ordered").length,
        received_po_count: this.pendingOrders.filter((o) => o.status === "received").length,
        timeline: this.timeline,
      },
      induction_summary: this.inductionSummary,
    };
  }

  decideTransfer(transferId: string, decision: "approve" | "dismiss"): DashboardSnapshot {
    const target = this.analyze().transfers.find((t) => t.id === transferId);
    if (!target) return this.analyze();
    if (decision === "approve" && target.status !== "approved") {
      const { unmet, earliestDate } = deductFefoBatches(this.batches, target.from_facility_id, target.medicine_id, target.units, this.currentDay);
      const moved = target.units - unmet;
      const etaDays = target.transit_hours <= 2.5 ? 0 : 1;
      this.inTransit.push({
        id: `SHP-${String(this.inTransit.length + 1).padStart(3, "0")}`,
        transfer_id: transferId,
        medicine_id: target.medicine_id,
        medicine_name: target.medicine_name,
        from_facility_code: target.from_facility_code,
        to_facility_id: target.to_facility_id,
        to_facility_code: target.to_facility_code,
        units: moved,
        batch_id: target.batch_id,
        batch_expiry_days: target.batch_expiry_days,
        eta_days: etaDays,
        days_remaining: etaDays,
        status: etaDays === 0 ? "delivered" : "in_transit",
      });
      if (etaDays === 0 && moved > 0) {
        this.batches.push({ batch_id: `${target.batch_id}-TRF`, facility_id: target.to_facility_id, medicine_id: target.medicine_id, quantity: moved, expiry_days: target.batch_expiry_days, expiry_date: earliestDate, lot_number: `TRF-${target.from_facility_code}` });
      }
      this.transferDecisions[transferId] = "approved";
      this.recordAudit("transfer_approved", `Authorized Transfer: ${moved} ${shortMedName(target.medicine_name)}`, `${target.from_facility_code} → ${target.to_facility_code} (${etaDays === 0 ? "Same-day delivered" : `In transit, ETA ${etaDays}d`})`, target.value_saved);
    } else if (decision === "dismiss" && target.status !== "dismissed") {
      this.transferDecisions[transferId] = "dismissed";
      this.recordAudit("transfer_dismissed", `Deferred Transfer ${transferId}`, `${target.from_facility_code} → ${target.to_facility_code}`);
    }
    return this.analyze();
  }

  decideProcurement(poId: string, decision: "approve" | "dismiss"): DashboardSnapshot {
    const target = this.analyze().procurements.find((p) => p.id === poId);
    if (!target) return this.analyze();
    if (decision === "approve" && target.status !== "ordered") {
      this.poDecisions[poId] = "ordered";
      const fac = this.facilities.find((f) => f.id === target.facility_id);
      this.pendingOrders.push({ id: `ORD-${String(this.pendingOrders.length + 1).padStart(3, "0")}`, po_id: poId, medicine_id: target.medicine_id, medicine_name: target.medicine_name, facility_id: target.facility_id, facility_code: fac?.code ?? target.facility_id, units: target.recommended_order_units, eta_days: target.lead_time_days, days_remaining: target.lead_time_days, estimated_cost: target.estimated_cost, status: "ordered" });
      this.recordAudit("po_placed", `Placed PO: ${target.recommended_order_units} units ${shortMedName(target.medicine_name)}`, `Supplier dispatch to ${target.facility_name} (ETA ${target.lead_time_days}d)`, target.estimated_cost);
    } else if (decision === "dismiss") {
      this.poDecisions[poId] = "dismissed";
    }
    return this.analyze();
  }

  adjustStock(facilityId: string, medicineId: string, delta: number, expiryDays: number, reason: string): DashboardSnapshot {
    if (delta >= 0) {
      const expDate = expiryDateStr(this.currentDay + expiryDays);
      this.batches.push({ batch_id: `ADJ-${this.batches.length + 1}`, facility_id: facilityId, medicine_id: medicineId, quantity: delta, expiry_days: expiryDays, expiry_date: expDate, lot_number: "MANUAL-ADJ" });
      this.baselineBatches.push({ batch_id: `ADJ-B-${this.baselineBatches.length + 1}`, facility_id: facilityId, medicine_id: medicineId, quantity: delta, expiry_days: expiryDays, expiry_date: expDate, lot_number: "MANUAL-ADJ" });
    } else {
      deductFefoBatches(this.batches, facilityId, medicineId, Math.abs(delta), this.currentDay);
      deductFefoBatches(this.baselineBatches, facilityId, medicineId, Math.abs(delta), this.currentDay);
    }
    const med = this.medicines.find((m) => m.id === medicineId);
    const fac = this.facilities.find((f) => f.id === facilityId);
    this.recordAudit("stock_adjusted", `Inventory ${delta >= 0 ? "+" : ""}${delta} ${shortMedName(med?.name ?? medicineId)} @ ${fac?.code ?? facilityId}`, reason);
    return this.analyze();
  }

  private consumeOneDay(pool: InventoryBatch[], isBaseline: boolean) {
    let stockouts = 0, missed = 0, expired = 0, wasteVal = 0;
    for (const b of pool) {
      if (b.quantity <= 0) continue;
      b.expiry_days -= 1;
      if (b.expiry_days <= 0) {
        const med = this.medicines.find((m) => m.id === b.medicine_id);
        const cost = med?.unit_cost ?? 20;
        expired += b.quantity;
        wasteVal += b.quantity * cost;
        if (!isBaseline) this.recordAudit("expiry_waste", `Lot Expired: ${b.batch_id} (${b.quantity}u)`, med?.name ?? b.medicine_id, Number((b.quantity * cost).toFixed(2)));
        b.quantity = 0;
      }
    }
    for (const fac of this.facilities) {
      for (const med of this.medicines) {
        const profile = this.consumption.find((c) => c.facility_id === fac.id && c.medicine_id === med.id);
        if (!profile) continue;
        const surgeMult = 1 + (!this.config.surge_facility_id || this.config.surge_facility_id === fac.id ? this.config.surge_pct / 100 : 0);
        const [burn] = holtForecast(profile.daily_history, profile.base_daily_demand, surgeMult);
        const { unmet } = deductFefoBatches(pool, fac.id, med.id, Math.max(1, Math.round(burn)), this.currentDay);
        if (unmet > 0) {
          stockouts += 1;
          missed += unmet;
          if (!isBaseline) this.recordAudit("stockout_event", `Stockout @ ${fac.code}: ${shortMedName(med.name)}`, `${unmet} ${med.unit} unmet demand`);
        }
      }
    }
    return { stockouts, missed, expired, wasteVal };
  }

  advanceDays(days = 1): DashboardSnapshot {
    for (let d = 0; d < days; d++) {
      this.currentDay += 1;
      for (const shp of this.inTransit) {
        if (shp.status === "in_transit" && (shp.days_remaining = Math.max(0, shp.days_remaining - 1)) === 0) {
          shp.status = "delivered";
          const remExpiry = Math.max(2, shp.batch_expiry_days - Math.max(1, shp.eta_days));
          this.batches.push({ batch_id: `${shp.batch_id}-DEL`, facility_id: shp.to_facility_id, medicine_id: shp.medicine_id, quantity: shp.units, expiry_days: remExpiry, expiry_date: expiryDateStr(this.currentDay + remExpiry), lot_number: `TRF-${shp.from_facility_code}` });
          this.recordAudit("transfer_delivered", `Transfer Delivered: ${shp.units}u ${shortMedName(shp.medicine_name)}`, `${shp.from_facility_code} → ${shp.to_facility_code}`);
        }
      }
      for (const ord of this.pendingOrders) {
        if (ord.status === "ordered" && (ord.days_remaining = Math.max(0, ord.days_remaining - 1)) === 0) {
          ord.status = "received";
          this.batches.push({ batch_id: `PO-${ord.id}`, facility_id: ord.facility_id, medicine_id: ord.medicine_id, quantity: ord.units, expiry_days: 180, expiry_date: expiryDateStr(this.currentDay + 180), lot_number: ord.po_id });
          this.recordAudit("po_received", `Supplier Order Received: ${ord.units}u ${shortMedName(ord.medicine_name)}`, `Stocked at ${ord.facility_code}`, ord.estimated_cost);
        }
      }
      const ai = this.consumeOneDay(this.batches, false);
      const base = this.consumeOneDay(this.baselineBatches, true);
      this.aiStockoutEvents += ai.stockouts;
      this.aiMissedDoses += ai.missed;
      this.aiExpiredUnits += ai.expired;
      this.aiWasteValue += ai.wasteVal;
      this.baselineStockoutEvents += base.stockouts;
      this.baselineMissedDoses += base.missed;
      this.baselineExpiredUnits += base.expired;
      this.baselineWasteValue += base.wasteVal;
      this.timeline.push({
        day: this.currentDay,
        label: `Day ${this.currentDay}`,
        ai_total_stock: this.batches.reduce((s, b) => s + b.quantity, 0),
        baseline_total_stock: this.baselineBatches.reduce((s, b) => s + b.quantity, 0),
        ai_stockouts: this.aiStockoutEvents,
        baseline_stockouts: this.baselineStockoutEvents,
        ai_expired_units: this.aiExpiredUnits,
        baseline_expired_units: this.baselineExpiredUnits,
      });
    }
    return this.analyze();
  }
}
