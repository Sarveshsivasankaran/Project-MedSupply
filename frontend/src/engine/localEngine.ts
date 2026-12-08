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
import { expiryDateStr, getSeedData, makeSeasonalHistory } from "./seedDatasets";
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

const MAX_CSV_ROWS = 500;
const TRIGGER_CHARS = new Set(["=", "+", "-", "@", "\t", "\r"]);
const FORMAT_CHAR_RE = /[\uFEFF\u200B-\u200D\u2060]/g;

function sanitizeCsvInputCell(value: string): string {
  const withoutFormat = value.replace(FORMAT_CHAR_RE, "");
  let cleaned = Array.from(withoutFormat)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return (code >= 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) && code !== 0x7f;
    })
    .join("")
    .trim();
  while (cleaned.length > 0 && TRIGGER_CHARS.has(cleaned[0])) {
    cleaned = cleaned.slice(1).trimStart();
  }
  return cleaned;
}

function splitRfc4180Line(line: string): string[] {
  const fields: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

function parseFiniteNum(raw: string, fallback: number): number {
  if (!raw) return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new Error(`Invalid numeric telemetry value: "${raw.slice(0, 24)}"`);
  }
  return num;
}

export function parseCsvToRows(csvText: string): InduceRowInput[] {
  const lines = csvText
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = splitRfc4180Line(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, "_"));
  const rows: InduceRowInput[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (rows.length >= MAX_CSV_ROWS) {
      throw new Error(`CSV exceeds maximum supported limit of ${MAX_CSV_ROWS} telemetry rows.`);
    }
    const cols = splitRfc4180Line(lines[i]);
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = cols[idx] ?? "";
    });
    const facCode = sanitizeCsvInputCell(rec.facility_code || rec.facility || rec.hospital || "");
    const medName = sanitizeCsvInputCell(rec.medicine_name || rec.medicine || rec.drug || "");
    if (!facCode || !medName) continue;

    rows.push({
      facility_code: facCode.toUpperCase().slice(0, 32),
      facility_name: sanitizeCsvInputCell(rec.facility_name || "") || `${facCode.toUpperCase()} Clinical Center`,
      medicine_name: medName.slice(0, 120),
      current_stock: Math.max(0, Math.min(1_000_000, Math.round(parseFiniteNum(rec.current_stock || rec.stock || rec.quantity || "", 0)))),
      daily_consumption: Math.max(0.2, Math.min(100_000, parseFiniteNum(rec.daily_consumption || rec.daily_burn || rec.demand || "", 1.5))),
      expiry_days: Math.max(1, Math.min(1095, Math.round(parseFiniteNum(rec.expiry_days || rec.days_to_expiry || "", 60)))),
      lead_time_days: Math.max(1, Math.min(30, Math.round(parseFiniteNum(rec.lead_time_days || rec.lead_time || "", 4)))),
      unit_cost: Math.max(1, Math.min(100_000, parseFiniteNum(rec.unit_cost || rec.cost || "", 22))),
      cold_chain_required: ["true", "1", "yes", "cold", "2-8c"].includes((rec.cold_chain_required || rec.cold_chain || "").toLowerCase()),
    });
  }
  return rows;
}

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
    const facCodes = Array.from(new Set(rows.map((r) => r.facility_code.toUpperCase())));
    const medNames = Array.from(new Set(rows.map((r) => r.medicine_name)));
    const nF = Math.max(1, facCodes.length);

    eng.facilities = facCodes.map((code, i) => {
      const angle = (2 * Math.PI * i) / nF - Math.PI / 2;
      const match = rows.find((r) => r.facility_code.toUpperCase() === code)!;
      return {
        id: `ind-${code.toLowerCase()}`,
        name: match.facility_name || `${code} Medical Center`,
        code,
        facility_type: "Induced Facility",
        region: "Ingested Network",
        lat: Number((40.7 + 0.08 * Math.sin(angle)).toFixed(4)),
        lng: Number((-73.95 + 0.1 * Math.cos(angle)).toFixed(4)),
        map_x: Number((50 + 32 * Math.cos(angle)).toFixed(1)),
        map_y: Number((50 + 30 * Math.sin(angle)).toFixed(1)),
        cold_chain_capable: true,
        capacity_units: 5000,
      };
    });

    const facByCode = new Map(eng.facilities.map((f) => [f.code, f.id]));
    eng.medicines = medNames.map((name, i) => {
      const sample = rows.find((r) => r.medicine_name === name)!;
      return {
        id: `ind-med-${i + 1}`,
        name,
        generic_name: shortMedName(name),
        atc_code: `IND-${String(i + 1).padStart(3, "0")}`,
        category: sample.cold_chain_required ? "Cold Chain" : "Essential Supply",
        unit: "units",
        unit_cost: sample.unit_cost,
        cold_chain_required: sample.cold_chain_required,
        criticality: "vital",
        lead_time_days: sample.lead_time_days,
        min_order_qty: 30,
        holding_cost_per_unit_day: Number(Math.max(0.04, sample.unit_cost * 0.004).toFixed(3)),
      };
    });
    const medByName = new Map(eng.medicines.map((m) => [m.name, m.id]));

    eng.batches = rows.map((r, i) => ({
      batch_id: `IND-${String(i + 1).padStart(3, "0")}`,
      facility_id: facByCode.get(r.facility_code.toUpperCase())!,
      medicine_id: medByName.get(r.medicine_name)!,
      quantity: r.current_stock,
      expiry_days: r.expiry_days,
      expiry_date: expiryDateStr(r.expiry_days),
      lot_number: `CSV-${r.facility_code.toUpperCase()}-${i + 1}`,
    }));
    eng.baselineBatches = eng.batches.map((b) => ({ ...b }));

    const burnMap = new Map<string, number>();
    for (const r of rows) {
      burnMap.set(`${facByCode.get(r.facility_code.toUpperCase())!}|${medByName.get(r.medicine_name)!}`, r.daily_consumption);
    }
    eng.consumption = Array.from(burnMap.entries()).map(([k, burn], idx) => {
      const [facility_id, medicine_id] = k.split("|");
      return { facility_id, medicine_id, base_daily_demand: burn, daily_history: makeSeasonalHistory(burn, 0, 0.08, idx * 0.5) };
    });

    const safeDataset = sanitizeCsvInputCell(datasetName) || "Induced Telemetry";
    eng.scenarioName = `${safeDataset} (${eng.facilities.length} Facilities • ${eng.medicines.length} Medicines)`;
    eng.inductionSummary = `Ingested ${rows.length} telemetry records across ${eng.facilities.length} facilities and ${eng.medicines.length} medicines.`;
    const initTotal = eng.batches.reduce((s, b) => s + b.quantity, 0);
    eng.timeline = [{ day: 0, label: "Day 0", ai_total_stock: initTotal, baseline_total_stock: initTotal, ai_stockouts: 0, baseline_stockouts: 0, ai_expired_units: 0, baseline_expired_units: 0 }];
    eng.recordAudit("data_induced", "Real-World Dataset Induced", eng.inductionSummary);
    return eng;
  }

  private recordAudit(actionType: AuditLogEntry["action_type"], title: string, details: string, valueImpact = 0): void {
    this.auditLog.push({
      id: `AUD-${String(this.auditLog.length + 1).padStart(3, "0")}`,
      timestamp: `Day ${this.currentDay}`,
      action_type: actionType,
      title,
      details,
      value_impact: valueImpact,
    });
  }

  analyze(): DashboardSnapshot {
    const facMap = new Map(this.facilities.map((f) => [f.id, f]));
    const medMap = new Map(this.medicines.map((m) => [m.id, m]));
    const predictions: StockoutPrediction[] = [];
    const predMap = new Map<string, StockoutPrediction>();

    for (const fac of this.facilities) {
      for (const med of this.medicines) {
        const facBatches = this.batches
          .filter((b) => b.facility_id === fac.id && b.medicine_id === med.id && b.quantity > 0)
          .sort((a, b) => a.expiry_days - b.expiry_days);
        const profile = this.consumption.find((c) => c.facility_id === fac.id && c.medicine_id === med.id);
        if (!facBatches.length && !profile) continue;
        const pred = buildPairPrediction(fac, med, facBatches, profile, this.config, this.currentDay);
        predictions.push(pred);
        predMap.set(`${fac.id}|${med.id}`, pred);
      }
    }

    enrichDiagnostics(predictions, this.config.lead_time_delay_days);
    const transfers = optimizeTransfers(
      this.medicines, this.facilities, facMap, predMap, this.inTransit, this.transferDecisions, this.config
    );
    const procurements = planProcurementOrders(
      predictions, medMap, transfers, this.pendingOrders, this.poDecisions, this.config.lead_time_delay_days
    );
    const consolidatedRoutes = buildConsolidatedRoutes(transfers, facMap, medMap);
    const aiBriefs = buildAiBriefs(predictions, transfers, procurements);
    const impact = buildImpactSummary(this.facilities, this.medicines, this.batches, predictions, transfers, procurements);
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
      ai_briefs: aiBriefs,
      impact,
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
    const snap = this.analyze();
    const target = snap.transfers.find((t) => t.id === transferId);
    if (!target) return snap;
    if (decision === "approve" && target.status !== "approved") {
      const { unmet, earliestDate } = deductFefoBatches(
        this.batches, target.from_facility_id, target.medicine_id, target.units, this.currentDay
      );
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
        this.batches.push({
          batch_id: `${target.batch_id}-TRF`,
          facility_id: target.to_facility_id,
          medicine_id: target.medicine_id,
          quantity: moved,
          expiry_days: target.batch_expiry_days,
          expiry_date: earliestDate,
          lot_number: `TRF-${target.from_facility_code}`,
        });
      }
      this.transferDecisions[transferId] = "approved";
      const deliveryLabel = etaDays === 0 ? "Same-day delivered" : `In transit, ETA ${etaDays}d`;
      this.recordAudit("transfer_approved", `Authorized Transfer: ${moved} ${shortMedName(target.medicine_name)}`, `${target.from_facility_code} → ${target.to_facility_code} (${deliveryLabel})`, target.value_saved);
    } else if (decision === "dismiss" && target.status !== "dismissed") {
      this.transferDecisions[transferId] = "dismissed";
      this.recordAudit("transfer_dismissed", `Deferred Transfer ${transferId}`, `${target.from_facility_code} → ${target.to_facility_code}`);
    }
    return this.analyze();
  }

  decideProcurement(poId: string, decision: "approve" | "dismiss"): DashboardSnapshot {
    const snap = this.analyze();
    const target = snap.procurements.find((p) => p.id === poId);
    if (!target) return snap;
    if (decision === "approve" && target.status !== "ordered") {
      this.poDecisions[poId] = "ordered";
      const fac = this.facilities.find((f) => f.id === target.facility_id);
      this.pendingOrders.push({
        id: `ORD-${String(this.pendingOrders.length + 1).padStart(3, "0")}`,
        po_id: poId,
        medicine_id: target.medicine_id,
        medicine_name: target.medicine_name,
        facility_id: target.facility_id,
        facility_code: fac?.code ?? target.facility_id,
        units: target.recommended_order_units,
        eta_days: target.lead_time_days,
        days_remaining: target.lead_time_days,
        estimated_cost: target.estimated_cost,
        status: "ordered",
      });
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
    let stockouts = 0;
    let missed = 0;
    let expired = 0;
    let wasteVal = 0;
    for (const b of pool) {
      if (b.quantity <= 0) continue;
      b.expiry_days -= 1;
      if (b.expiry_days <= 0) {
        const med = this.medicines.find((m) => m.id === b.medicine_id);
        const cost = med?.unit_cost ?? 20;
        expired += b.quantity;
        wasteVal += b.quantity * cost;
        if (!isBaseline) {
          this.recordAudit("expiry_waste", `Lot Expired: ${b.batch_id} (${b.quantity}u)`, med?.name ?? b.medicine_id, Number((b.quantity * cost).toFixed(2)));
        }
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
          if (!isBaseline) {
            this.recordAudit("stockout_event", `Stockout @ ${fac.code}: ${shortMedName(med.name)}`, `${unmet} ${med.unit} unmet demand`);
          }
        }
      }
    }
    return { stockouts, missed, expired, wasteVal };
  }

  advanceDays(days = 1): DashboardSnapshot {
    for (let d = 0; d < days; d++) {
      this.currentDay += 1;
      for (const shp of this.inTransit) {
        if (shp.status === "in_transit") {
          shp.days_remaining = Math.max(0, shp.days_remaining - 1);
          if (shp.days_remaining === 0) {
            shp.status = "delivered";
            const remExpiry = Math.max(2, shp.batch_expiry_days - Math.max(1, shp.eta_days));
            this.batches.push({ batch_id: `${shp.batch_id}-DEL`, facility_id: shp.to_facility_id, medicine_id: shp.medicine_id, quantity: shp.units, expiry_days: remExpiry, expiry_date: expiryDateStr(this.currentDay + remExpiry), lot_number: `TRF-${shp.from_facility_code}` });
            this.recordAudit("transfer_delivered", `Transfer Delivered: ${shp.units}u ${shortMedName(shp.medicine_name)}`, `${shp.from_facility_code} → ${shp.to_facility_code}`);
          }
        }
      }
      for (const ord of this.pendingOrders) {
        if (ord.status === "ordered") {
          ord.days_remaining = Math.max(0, ord.days_remaining - 1);
          if (ord.days_remaining === 0) {
            ord.status = "received";
            this.batches.push({ batch_id: `PO-${ord.id}`, facility_id: ord.facility_id, medicine_id: ord.medicine_id, quantity: ord.units, expiry_days: 180, expiry_date: expiryDateStr(this.currentDay + 180), lot_number: ord.po_id });
            this.recordAudit("po_received", `Supplier Order Received: ${ord.units}u ${shortMedName(ord.medicine_name)}`, `Stocked at ${ord.facility_code}`, ord.estimated_cost);
          }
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
