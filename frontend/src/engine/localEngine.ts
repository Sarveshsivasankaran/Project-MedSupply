import type {
  AiDecisionBrief,
  AuditLogEntry,
  ConsolidatedRoute,
  ConsumptionProfile,
  DailyTimelinePoint,
  DashboardSnapshot,
  Facility,
  ForecastPoint,
  ImpactSummary,
  InTransitShipment,
  InduceRowInput,
  InventoryBatch,
  Medicine,
  PendingPurchaseOrder,
  ProcurementRecommendation,
  ScenarioId,
  SimulationConfig,
  StockoutPrediction,
  TransferProposal,
} from "../types/supply";

function expiryDateStr(daysFromNow: number): string {
  const base = new Date(2026, 11, 7);
  base.setDate(base.getDate() + daysFromNow);
  return base.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function makeHistory(base: number, trendPerDay = 0, amplitude = 0.1, phase = 0): number[] {
  return Array.from({ length: 30 }, (_, i) => {
    const seasonal = 1 + amplitude * Math.sin(((i + phase) * 2 * Math.PI) / 7);
    return Math.max(0.2, Number(((base + trendPerDay * (i - 15)) * seasonal).toFixed(2)));
  });
}

function getSeedData(scenario: ScenarioId): {
  scenarioName: string;
  facilities: Facility[];
  medicines: Medicine[];
  batches: InventoryBatch[];
  consumption: ConsumptionProfile[];
} {
  if (scenario === "regional") {
    const facilities: Facility[] = [
      { id: "reg-mgh", name: "Metro General Hospital", code: "MGH-01", facility_type: "Tertiary Trauma", region: "Downtown Core", lat: 40.71, lng: -74.01, map_x: 24, map_y: 62, cold_chain_capable: true, capacity_units: 6000 },
      { id: "reg-sjh", name: "St. Jude Regional Hub", code: "SJH-02", facility_type: "Central Depot", region: "North Valley", lat: 40.84, lng: -73.91, map_x: 62, map_y: 22, cold_chain_capable: true, capacity_units: 12000 },
      { id: "reg-vcc", name: "Valley Community Clinic", code: "VCC-03", facility_type: "District Clinic", region: "West Basin", lat: 40.77, lng: -74.12, map_x: 15, map_y: 31, cold_chain_capable: true, capacity_units: 2400 },
      { id: "reg-ntc", name: "Northside Cardiac Center", code: "NTC-04", facility_type: "Specialty ICU", region: "Upper East", lat: 40.80, lng: -73.81, map_x: 82, map_y: 36, cold_chain_capable: true, capacity_units: 3800 },
      { id: "reg-cdd", name: "Coastal District Dispensary", code: "CDD-05", facility_type: "Rural Clinic", region: "Harbor South", lat: 40.62, lng: -73.94, map_x: 46, map_y: 82, cold_chain_capable: false, capacity_units: 1800 },
      { id: "reg-hpc", name: "Highland Pediatric Care", code: "HPC-06", facility_type: "Maternal & Pediatric", region: "East Ridge", lat: 40.72, lng: -73.79, map_x: 84, map_y: 72, cold_chain_capable: true, capacity_units: 3200 },
    ];
    const medicines: Medicine[] = [
      { id: "eml-ins", name: "Insulin Glargine 100U/mL", generic_name: "Insulin Glargine", atc_code: "A10AE04", category: "Endocrinology • Cold Chain", unit: "pens", unit_cost: 38.0, cold_chain_required: true, criticality: "vital", lead_time_days: 5, min_order_qty: 60, holding_cost_per_unit_day: 0.16 },
      { id: "eml-oxy", name: "Oxytocin 10 IU/mL", generic_name: "Oxytocin", atc_code: "H01BB02", category: "Maternal Health • Cold Chain", unit: "ampoules", unit_cost: 9.5, cold_chain_required: true, criticality: "vital", lead_time_days: 4, min_order_qty: 80, holding_cost_per_unit_day: 0.05 },
      { id: "eml-cef", name: "Ceftriaxone 1g IV", generic_name: "Ceftriaxone", atc_code: "J01DD04", category: "Antibiotic • ICU", unit: "vials", unit_cost: 16.0, cold_chain_required: false, criticality: "vital", lead_time_days: 3, min_order_qty: 120, holding_cost_per_unit_day: 0.06 },
      { id: "eml-epi", name: "Epinephrine 1mg/mL", generic_name: "Epinephrine", atc_code: "C01CA24", category: "Emergency • Anaphylaxis", unit: "ampoules", unit_cost: 14.5, cold_chain_required: false, criticality: "vital", lead_time_days: 4, min_order_qty: 50, holding_cost_per_unit_day: 0.06 },
      { id: "eml-hep", name: "Heparin Sodium 5000 IU", generic_name: "Heparin", atc_code: "B01AB01", category: "Anticoagulant • Surgery", unit: "vials", unit_cost: 22.0, cold_chain_required: false, criticality: "vital", lead_time_days: 5, min_order_qty: 60, holding_cost_per_unit_day: 0.09 },
      { id: "eml-van", name: "Vancomycin 500mg IV", generic_name: "Vancomycin", atc_code: "J01XA01", category: "Reserve Antibiotic", unit: "vials", unit_cost: 29.0, cold_chain_required: false, criticality: "essential", lead_time_days: 6, min_order_qty: 40, holding_cost_per_unit_day: 0.11 },
      { id: "eml-sal", name: "Salbutamol 100mcg Inhaler", generic_name: "Salbutamol", atc_code: "R03AC02", category: "Respiratory", unit: "inhalers", unit_cost: 11.0, cold_chain_required: false, criticality: "essential", lead_time_days: 3, min_order_qty: 100, holding_cost_per_unit_day: 0.04 },
      { id: "eml-amx", name: "Amoxicillin-Clavulanate 625mg", generic_name: "Co-amoxiclav", atc_code: "J01CR02", category: "Broad-Spectrum Oral", unit: "packs", unit_cost: 8.2, cold_chain_required: false, criticality: "essential", lead_time_days: 3, min_order_qty: 150, holding_cost_per_unit_day: 0.03 },
    ];
    const raw: Array<[string, string, string, number, number, string]> = [
      ["INS-M1", "reg-mgh", "eml-ins", 14, 28, "L-IN101"], ["INS-S1", "reg-sjh", "eml-ins", 90, 17, "L-IN082"], ["INS-S2", "reg-sjh", "eml-ins", 140, 140, "L-IN205"],
      ["INS-V1", "reg-vcc", "eml-ins", 48, 85, "L-IN154"], ["INS-N1", "reg-ntc", "eml-ins", 22, 62, "L-IN160"], ["INS-H1", "reg-hpc", "eml-ins", 36, 95, "L-IN172"],
      ["OXY-H1", "reg-hpc", "eml-oxy", 18, 22, "L-OX301"], ["OXY-S1", "reg-sjh", "eml-oxy", 110, 19, "L-OX270"], ["OXY-S2", "reg-sjh", "eml-oxy", 130, 110, "L-OX355"], ["OXY-M1", "reg-mgh", "eml-oxy", 55, 74, "L-OX312"],
      ["CEF-M1", "reg-mgh", "eml-cef", 24, 38, "L-CF410"], ["CEF-C1", "reg-cdd", "eml-cef", 12, 42, "L-CF415"], ["CEF-N1", "reg-ntc", "eml-cef", 180, 21, "L-CF390"], ["CEF-S1", "reg-sjh", "eml-cef", 160, 125, "L-CF501"], ["CEF-V1", "reg-vcc", "eml-cef", 60, 90, "L-CF480"],
      ["EPI-V1", "reg-vcc", "eml-epi", 9, 45, "L-EP110"], ["EPI-M1", "reg-mgh", "eml-epi", 85, 88, "L-EP142"], ["EPI-S1", "reg-sjh", "eml-epi", 120, 25, "L-EP099"], ["EPI-N1", "reg-ntc", "eml-epi", 45, 70, "L-EP130"], ["EPI-C1", "reg-cdd", "eml-epi", 28, 65, "L-EP128"],
      ["HEP-N1", "reg-ntc", "eml-hep", 15, 34, "L-HP602"], ["HEP-M1", "reg-mgh", "eml-hep", 95, 20, "L-HP580"], ["HEP-S1", "reg-sjh", "eml-hep", 110, 130, "L-HP710"],
      ["VAN-M1", "reg-mgh", "eml-van", 16, 40, "L-VN801"], ["VAN-S1", "reg-sjh", "eml-van", 75, 23, "L-VN775"], ["VAN-N1", "reg-ntc", "eml-van", 55, 92, "L-VN820"],
      ["SAL-C1", "reg-cdd", "eml-sal", 18, 50, "L-SB201"], ["SAL-H1", "reg-hpc", "eml-sal", 140, 26, "L-SB185"], ["SAL-V1", "reg-vcc", "eml-sal", 70, 110, "L-SB240"],
      ["AMX-V1", "reg-vcc", "eml-amx", 40, 58, "L-AM901"], ["AMX-C1", "reg-cdd", "eml-amx", 22, 44, "L-AM905"], ["AMX-S1", "reg-sjh", "eml-amx", 260, 29, "L-AM850"], ["AMX-H1", "reg-hpc", "eml-amx", 120, 120, "L-AM930"],
    ];
    const batches: InventoryBatch[] = raw.map(([batch_id, facility_id, medicine_id, quantity, expiry_days, lot_number]) => ({
      batch_id, facility_id, medicine_id, quantity, expiry_days, expiry_date: expiryDateStr(expiry_days), lot_number,
    }));
    const rates: Record<string, number> = {
      "reg-mgh|eml-ins": 4.2, "reg-sjh|eml-ins": 2.8, "reg-vcc|eml-ins": 1.6, "reg-ntc|eml-ins": 1.5, "reg-hpc|eml-ins": 1.4,
      "reg-hpc|eml-oxy": 4.8, "reg-sjh|eml-oxy": 2.2, "reg-mgh|eml-oxy": 2.0,
      "reg-mgh|eml-cef": 5.5, "reg-cdd|eml-cef": 2.8, "reg-ntc|eml-cef": 3.2, "reg-sjh|eml-cef": 3.0, "reg-vcc|eml-cef": 1.8,
      "reg-vcc|eml-epi": 2.6, "reg-mgh|eml-epi": 2.4, "reg-sjh|eml-epi": 2.0, "reg-ntc|eml-epi": 1.9, "reg-cdd|eml-epi": 1.2,
      "reg-ntc|eml-hep": 3.9, "reg-mgh|eml-hep": 2.1, "reg-sjh|eml-hep": 2.0,
      "reg-mgh|eml-van": 3.2, "reg-sjh|eml-van": 1.5, "reg-ntc|eml-van": 1.8,
      "reg-cdd|eml-sal": 3.4, "reg-hpc|eml-sal": 2.2, "reg-vcc|eml-sal": 2.1,
      "reg-vcc|eml-amx": 3.5, "reg-cdd|eml-amx": 4.2, "reg-sjh|eml-amx": 4.0, "reg-hpc|eml-amx": 3.0,
    };
    const consumption: ConsumptionProfile[] = Object.entries(rates).map(([key, rate], idx) => {
      const [facility_id, medicine_id] = key.split("|");
      return { facility_id, medicine_id, base_daily_demand: rate, daily_history: makeHistory(rate, rate > 3 ? 0.012 : 0, 0.1, idx * 0.7) };
    });
    return { scenarioName: "Metro Regional Health Network (6 Facilities • 8 WHO EML Drugs)", facilities, medicines, batches, consumption };
  }

  const facilities: Facility[] = [
    { id: "fac-a", name: "Facility A (Metro Acute Care)", code: "FAC-A", facility_type: "Acute Hospital", region: "Central District", lat: 40.73, lng: -73.99, map_x: 22, map_y: 64, cold_chain_capable: true, capacity_units: 1200 },
    { id: "fac-b", name: "Facility B (North Regional Hub)", code: "FAC-B", facility_type: "Regional Depot", region: "North Corridor", lat: 40.82, lng: -73.92, map_x: 66, map_y: 26, cold_chain_capable: true, capacity_units: 3000 },
    { id: "fac-c", name: "Facility C (East Community Clinic)", code: "FAC-C", facility_type: "Community Hospital", region: "East Sector", lat: 40.75, lng: -73.82, map_x: 78, map_y: 70, cold_chain_capable: true, capacity_units: 1500 },
  ];
  const medicines: Medicine[] = [
    { id: "med-x", name: "Medicine X (Insulin Glargine 100U)", generic_name: "Insulin Glargine", atc_code: "A10AE04", category: "Endocrinology • Cold Chain", unit: "vials", unit_cost: 42.0, cold_chain_required: true, criticality: "vital", lead_time_days: 5, min_order_qty: 50, holding_cost_per_unit_day: 0.18 },
    { id: "med-y", name: "Medicine Y (Ceftriaxone 1g IV)", generic_name: "Ceftriaxone Sodium", atc_code: "J01DD04", category: "Antimicrobial • Critical Care", unit: "vials", unit_cost: 18.5, cold_chain_required: false, criticality: "vital", lead_time_days: 3, min_order_qty: 100, holding_cost_per_unit_day: 0.07 },
    { id: "med-z", name: "Medicine Z (Epinephrine 1mg/mL)", generic_name: "Epinephrine", atc_code: "C01CA24", category: "Emergency • Resuscitation", unit: "ampoules", unit_cost: 14.0, cold_chain_required: false, criticality: "vital", lead_time_days: 4, min_order_qty: 40, holding_cost_per_unit_day: 0.06 },
  ];
  const batches: InventoryBatch[] = [
    { batch_id: "BX-A01", facility_id: "fac-a", medicine_id: "med-x", quantity: 5, expiry_days: 14, expiry_date: expiryDateStr(14), lot_number: "LOT-X881" },
    { batch_id: "BX-B01", facility_id: "fac-b", medicine_id: "med-x", quantity: 45, expiry_days: 16, expiry_date: expiryDateStr(16), lot_number: "LOT-X702" },
    { batch_id: "BX-B02", facility_id: "fac-b", medicine_id: "med-x", quantity: 55, expiry_days: 118, expiry_date: expiryDateStr(118), lot_number: "LOT-X914" },
    { batch_id: "BX-C01", facility_id: "fac-c", medicine_id: "med-x", quantity: 20, expiry_days: 68, expiry_date: expiryDateStr(68), lot_number: "LOT-X840" },
    { batch_id: "BY-A01", facility_id: "fac-a", medicine_id: "med-y", quantity: 35, expiry_days: 21, expiry_date: expiryDateStr(21), lot_number: "LOT-Y401" },
    { batch_id: "BY-A02", facility_id: "fac-a", medicine_id: "med-y", quantity: 45, expiry_days: 135, expiry_date: expiryDateStr(135), lot_number: "LOT-Y519" },
    { batch_id: "BY-B01", facility_id: "fac-b", medicine_id: "med-y", quantity: 10, expiry_days: 48, expiry_date: expiryDateStr(48), lot_number: "LOT-Y470" },
    { batch_id: "BY-C01", facility_id: "fac-c", medicine_id: "med-y", quantity: 15, expiry_days: 55, expiry_date: expiryDateStr(55), lot_number: "LOT-Y488" },
    { batch_id: "BZ-A01", facility_id: "fac-a", medicine_id: "med-z", quantity: 20, expiry_days: 72, expiry_date: expiryDateStr(72), lot_number: "LOT-Z210" },
    { batch_id: "BZ-B01", facility_id: "fac-b", medicine_id: "med-z", quantity: 15, expiry_days: 60, expiry_date: expiryDateStr(60), lot_number: "LOT-Z215" },
    { batch_id: "BZ-C01", facility_id: "fac-c", medicine_id: "med-z", quantity: 50, expiry_days: 24, expiry_date: expiryDateStr(24), lot_number: "LOT-Z118" },
    { batch_id: "BZ-C02", facility_id: "fac-c", medicine_id: "med-z", quantity: 70, expiry_days: 150, expiry_date: expiryDateStr(150), lot_number: "LOT-Z309" },
  ];
  const consumption: ConsumptionProfile[] = [
    { facility_id: "fac-a", medicine_id: "med-x", base_daily_demand: 1.25, daily_history: makeHistory(1.15, 0.014, 0.08, 1.0) },
    { facility_id: "fac-b", medicine_id: "med-x", base_daily_demand: 1.80, daily_history: makeHistory(1.80, 0.0, 0.09, 2.0) },
    { facility_id: "fac-c", medicine_id: "med-x", base_daily_demand: 1.10, daily_history: makeHistory(1.10, 0.005, 0.07, 0.5) },
    { facility_id: "fac-a", medicine_id: "med-y", base_daily_demand: 1.10, daily_history: makeHistory(1.10, -0.005, 0.08, 1.5) },
    { facility_id: "fac-b", medicine_id: "med-y", base_daily_demand: 2.10, daily_history: makeHistory(1.95, 0.018, 0.10, 0.2) },
    { facility_id: "fac-c", medicine_id: "med-y", base_daily_demand: 2.40, daily_history: makeHistory(2.25, 0.020, 0.11, 3.0) },
    { facility_id: "fac-a", medicine_id: "med-z", base_daily_demand: 1.40, daily_history: makeHistory(1.40, 0.0, 0.09, 2.2) },
    { facility_id: "fac-b", medicine_id: "med-z", base_daily_demand: 2.00, daily_history: makeHistory(1.90, 0.015, 0.09, 1.1) },
    { facility_id: "fac-c", medicine_id: "med-z", base_daily_demand: 1.50, daily_history: makeHistory(1.50, -0.004, 0.08, 0.4) },
  ];
  return { scenarioName: "Challenge Benchmark Network (Facilities A, B, C • Medicines X, Y, Z)", facilities, medicines, batches, consumption };
}

function haversineKm(f1: Facility, f2: Facility): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(f2.lat - f1.lat);
  const dLon = toRad(f2.lng - f1.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(f1.lat)) * Math.cos(toRad(f2.lat)) * Math.sin(dLon / 2) ** 2;
  return Number(Math.max(4.5, 2 * R * Math.asin(Math.sqrt(a)) * 1.32).toFixed(1));
}

function holtForecast(history: number[], baseDemand: number, surgeMult: float): [number, number, number] {
  const arr = history.length ? history : Array(14).fill(baseDemand);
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
  const raw = Math.max(0.25, 0.55 * (level + trend) + 0.45 * baseDemand);
  const adjusted = Number((raw * surgeMult).toFixed(2));
  const meanRes = residuals.reduce((s, v) => s + v, 0) / Math.max(1, residuals.length);
  const variance = residuals.reduce((s, v) => s + (v - meanRes) ** 2, 0) / Math.max(1, residuals.length);
  const stdDev = Math.max(0.12, Number((Math.sqrt(variance) * surgeMult).toFixed(2)));
  const half = Math.max(1, Math.floor(arr.length / 2));
  const firstHalf = arr.slice(0, half).reduce((s, v) => s + v, 0) / half;
  const secondHalf = arr.slice(half).reduce((s, v) => s + v, 0) / Math.max(1, arr.length - half);
  const trendPct = Number((((secondHalf - firstHalf) / Math.max(0.1, firstHalf)) * 100 + (surgeMult - 1) * 100).toFixed(1));
  return [adjusted, stdDev, trendPct];
}
type float = number;

export function parseCsvToRows(csvText: string): InduceRowInput[] {
  const lines = csvText
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  const rows: InduceRowInput[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = cols[idx] ?? "";
    });
    const facCode = rec.facility_code || rec.facility || rec.hospital;
    const medName = rec.medicine_name || rec.medicine || rec.drug;
    if (!facCode || !medName) continue;
    rows.push({
      facility_code: facCode.toUpperCase(),
      facility_name: rec.facility_name || `${facCode.toUpperCase()} Clinical Center`,
      medicine_name: medName,
      current_stock: Math.max(0, Math.round(Number(rec.current_stock || rec.stock || rec.quantity || 0))),
      daily_consumption: Math.max(0.2, Number(rec.daily_consumption || rec.daily_burn || rec.demand || 1.5)),
      expiry_days: Math.max(1, Math.round(Number(rec.expiry_days || rec.days_to_expiry || 60))),
      lead_time_days: Math.max(1, Math.round(Number(rec.lead_time_days || rec.lead_time || 4))),
      unit_cost: Math.max(1, Number(rec.unit_cost || rec.cost || 22)),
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
        generic_name: name.split("(")[0].trim(),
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
    rows.forEach((r) => {
      const fid = facByCode.get(r.facility_code.toUpperCase())!;
      const mid = medByName.get(r.medicine_name)!;
      burnMap.set(`${fid}|${mid}`, r.daily_consumption);
    });
    eng.consumption = Array.from(burnMap.entries()).map(([k, burn], idx) => {
      const [facility_id, medicine_id] = k.split("|");
      return { facility_id, medicine_id, base_daily_demand: burn, daily_history: makeHistory(burn, 0, 0.08, idx * 0.5) };
    });

    eng.scenarioName = `${datasetName} (${eng.facilities.length} Facilities • ${eng.medicines.length} Medicines)`;
    eng.inductionSummary = `Ingested ${rows.length} telemetry records across ${eng.facilities.length} facilities and ${eng.medicines.length} medicines.`;
    const initTotal = eng.batches.reduce((s, b) => s + b.quantity, 0);
    eng.timeline = [{ day: 0, label: "Day 0", ai_total_stock: initTotal, baseline_total_stock: initTotal, ai_stockouts: 0, baseline_stockouts: 0, ai_expired_units: 0, baseline_expired_units: 0 }];
    eng.auditLog = [{ id: "AUD-001", timestamp: "Day 0", action_type: "data_induced", title: "Real-World Dataset Induced", details: eng.inductionSummary, value_impact: 0 }];
    return eng;
  }

  private effectiveBurn(fid: string, mid: string): [number, number, number] {
    const profile = this.consumption.find((c) => c.facility_id === fid && c.medicine_id === mid);
    const baseDemand = profile?.base_daily_demand ?? 1.0;
    const history = profile?.daily_history ?? Array(14).fill(baseDemand);
    const surgeMult = 1 + (!this.config.surge_facility_id || this.config.surge_facility_id === fid ? this.config.surge_pct / 100 : 0);
    return holtForecast(history, baseDemand, surgeMult);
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

        const currentStock = facBatches.reduce((s, b) => s + b.quantity, 0);
        const [dailyBurn, stdDev, trendPct] = this.effectiveBurn(fac.id, med.id);

        const daysToStockout = Number((currentStock / Math.max(0.1, dailyBurn)).toFixed(1));
        const effLead = med.lead_time_days + this.config.lead_time_delay_days;

        let riskPct = 5;
        if (daysToStockout <= effLead) {
          riskPct = Math.min(99, Number((82 + (effLead - daysToStockout) * 4.5).toFixed(1)));
        } else if (daysToStockout <= this.config.safety_buffer_days) {
          const ratio = (this.config.safety_buffer_days - daysToStockout) / Math.max(1, this.config.safety_buffer_days - effLead);
          riskPct = Number((48 + ratio * 34).toFixed(1));
        } else {
          riskPct = max(3.5, Number((42 * Math.exp(-0.12 * (daysToStockout - this.config.safety_buffer_days))).toFixed(1)));
        }

        const status: "critical" | "warning" | "healthy" =
          daysToStockout <= Math.max(5, effLead) ? "critical" : daysToStockout <= this.config.safety_buffer_days + 3 ? "warning" : "healthy";

        let consumed = 0;
        let stranded = 0;
        for (const b of facBatches) {
          const maxConsumable = Math.max(0, b.expiry_days * dailyBurn - consumed);
          const used = Math.min(b.quantity, maxConsumable);
          stranded += Math.max(0, Math.round(b.quantity - used));
          consumed += used;
        }
        const expiringSoon = facBatches.filter((b) => b.expiry_days <= this.config.expiry_warning_days).reduce((s, b) => s + b.quantity, 0);
        const earliestDays = facBatches[0]?.expiry_days ?? 999;
        const earliestDate = facBatches[0]?.expiry_date ?? "N/A";

        const safetyThreshold = Number((dailyBurn * this.config.safety_buffer_days).toFixed(1));
        const forecastSeries: ForecastPoint[] = [0, 3, 7, 10, 14].map((d) => {
          const proj = Math.max(0, Number((currentStock - dailyBurn * d).toFixed(1)));
          const spread = Number((1.645 * stdDev * Math.sqrt(d)).toFixed(1));
          return {
            day: d,
            label: d === 0 ? `Day ${this.currentDay}` : `+${d}d`,
            projected_stock: proj,
            lower_bound: Math.max(0, Number((proj - spread).toFixed(1))),
            upper_bound: Math.max(0, Number((proj + spread).toFixed(1))),
            safety_threshold: safetyThreshold,
          };
        });

        const p80Daily = Number((dailyBurn * 1.18).toFixed(2));
        const mcProb7d = Number(Math.min(99.5, Math.max(0.5, daysToStockout <= 7 ? 75 + (7 - daysToStockout) * 5 : riskPct * 0.65)).toFixed(1));
        const mcProb14d = Number(Math.min(99.5, Math.max(1.0, daysToStockout <= 14 ? 70 + (14 - daysToStockout) * 3 : riskPct * 0.9)).toFixed(1));
        const p10Days = daysToStockout <= 14 ? Number(Math.max(0.5, daysToStockout * 0.78).toFixed(1)) : null;
        const p50Days = daysToStockout <= 14 ? Number(daysToStockout.toFixed(1)) : null;
        const p90Days = daysToStockout <= 14 ? Number(Math.min(14, daysToStockout * 1.25).toFixed(1)) : null;
        const cusumAnomaly = trendPct >= 18 || this.config.surge_pct >= 25;
        const cusumScore = Number(Math.max(0, trendPct / 10).toFixed(2));

        const pred: StockoutPrediction = {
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
          earliest_expiry_days: earliestDays,
          earliest_expiry_date: earliestDate,
          expiring_soon_units: expiringSoon,
          stranded_expiry_units: stranded,
          batches: facBatches,
          forecast_series: forecastSeries,
          mc_prob_7d: mcProb7d,
          mc_prob_14d: mcProb14d,
          p10_days: p10Days,
          p50_days: p50Days,
          p90_days: p90Days,
          p80_daily_burn: p80Daily,
          cusum_anomaly: cusumAnomaly,
          cusum_score: cusumScore,
          shortage_archetype: "HEALTHY",
          archetype_rationale: "Nominal baseline.",
          domino_risk_score: 0,
          domino_tier: "Isolated",
        };
        predictions.push(pred);
        predMap.set(`${fac.id}|${med.id}`, pred);
      }
    }

    // Local Shortage Fingerprinter + Domino Contagion Score
    const minDaysByFac = new Map<string, number>();
    predictions.forEach((p) => minDaysByFac.set(p.facility_id, Math.min(minDaysByFac.get(p.facility_id) ?? 99, p.days_to_stockout)));
    predictions.forEach((p) => {
      if (p.status === "healthy") {
        p.shortage_archetype = p.stranded_expiry_units > 0 ? "OVERSTOCK_EXPIRY" : "HEALTHY";
        p.archetype_rationale = p.stranded_expiry_units > 0 ? "Inventory velocity too slow to clear shortest-dated FEFO lots before expiry." : "Consumption and replenishment within normal variance.";
      } else if (p.burn_trend_pct >= 14 || p.cusum_anomaly) {
        p.shortage_archetype = "DEMAND_SURGE";
        p.archetype_rationale = `Upward demand shift (+${p.burn_trend_pct}%) detected — prioritize LP transfer.`;
      } else if (this.config.lead_time_delay_days > 0 || p.burn_trend_pct >= -3) {
        p.shortage_archetype = "SUPPLY_DISRUPTION";
        p.archetype_rationale = "Demand steady while shelf coverage dropped below replenishment lead time.";
      } else {
        p.shortage_archetype = "CHRONIC_EROSION";
        p.archetype_rationale = "Gradual multi-week depletion eroding safety buffer.";
      }
      const dScore = Number((Math.min(1, Math.max(0, 1 - (minDaysByFac.get(p.facility_id) ?? 14) / 14)) * 88).toFixed(1));
      p.domino_risk_score = dScore;
      p.domino_tier = dScore >= 70 ? "High Contagion" : dScore >= 45 ? "Spillover Risk" : dScore >= 25 ? "Watch" : "Isolated";
    });

    const transfers: TransferProposal[] = [];
    for (const med of this.medicines) {
      const donors: Array<{ pred: StockoutPrediction; cap: number; batch: InventoryBatch }> = [];
      const recipients: Array<{ pred: StockoutPrediction; need: number }> = [];

      for (const fac of this.facilities) {
        if (this.config.blocked_facility_id === fac.id) continue;
        if (med.cold_chain_required && !fac.cold_chain_capable) continue;
        const pred = predMap.get(`${fac.id}|${med.id}`);
        if (!pred) continue;

        const minKeep = Math.ceil(pred.daily_burn_rate * this.config.donor_min_buffer_days);
        const cap = Math.max(0, pred.current_stock - minKeep);
        const viable = pred.batches.find((b) => b.expiry_days >= 6 && b.quantity > 0);
        if (cap >= 8 && viable) donors.push({ pred, cap, batch: viable });

        const inboundTransit = this.inTransit
          .filter((s) => s.to_facility_id === fac.id && s.medicine_id === med.id && s.status === "in_transit")
          .reduce((acc, s) => acc + s.units, 0);
        const target = Math.ceil(pred.daily_burn_rate * (this.config.safety_buffer_days + 12));
        if (pred.status !== "healthy" || pred.days_to_stockout < this.config.safety_buffer_days + 5) {
          const need = Math.max(0, target - (pred.current_stock + inboundTransit));
          if (need >= 5) recipients.push({ pred, need });
        }
      }

      const edges: Array<{ dIdx: number; rIdx: number; score: number; dist: number }> = [];
      donors.forEach((d, dIdx) => {
        const dFac = facMap.get(d.pred.facility_id)!;
        recipients.forEach((r, rIdx) => {
          if (d.pred.facility_id === r.pred.facility_id) return;
          const rFac = facMap.get(r.pred.facility_id)!;
          const dist = haversineKm(dFac, rFac);
          const cost = dist * 0.14 + (med.cold_chain_required ? 1.25 : 0.45);
          const reward = (r.pred.status === "critical" ? 25 : 14) + Math.max(0, 12 - r.pred.days_to_stockout) * 1.5 + (d.pred.stranded_expiry_units > 0 || d.batch.expiry_days <= 30 ? 16 : 2);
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
        const transitHours = Number(Math.max(0.8, edge.dist / 42 + 0.6).toFixed(1));
        const transportCost = Number((qty * (edge.dist * 0.14 + (med.cold_chain_required ? 1.25 : 0.45))).toFixed(2));
        const rescued = d.batch.expiry_days <= this.config.expiry_warning_days ? Math.min(qty, d.pred.stranded_expiry_units) : 0;
        const valueSaved = Number((rescued * med.unit_cost + qty * med.unit_cost * 0.45).toFixed(2));
        const rDaysAfter = Number(((r.pred.current_stock + qty) / Math.max(0.1, r.pred.daily_burn_rate)).toFixed(1));
        const dDaysAfter = Number(((d.pred.current_stock - qty) / Math.max(0.1, d.pred.daily_burn_rate)).toFixed(1));
        const pid = `TRF-${med.id.toUpperCase()}-${dFac.code}-${rFac.code}`;
        const priority: "critical" | "high" | "moderate" = r.pred.days_to_stockout <= 5 ? "critical" : r.pred.status === "warning" || rescued > 0 ? "high" : "moderate";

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
          transit_hours: transitHours,
          cold_chain_verified: !med.cold_chain_required || (dFac.cold_chain_capable && rFac.cold_chain_capable),
          transport_cost: transportCost,
          expiry_units_rescued: rescued,
          value_saved: valueSaved,
          recipient_stock_before: r.pred.current_stock,
          recipient_days_before: r.pred.days_to_stockout,
          recipient_days_after: rDaysAfter,
          donor_stock_before: d.pred.current_stock,
          donor_days_after: dDaysAfter,
          p80_donor_safe: d.pred.current_stock - qty >= Math.ceil(Math.max(d.pred.daily_burn_rate, d.pred.p80_daily_burn) * this.config.donor_min_buffer_days),
          priority,
          rationale: `${rFac.name} faces stockout in ${r.pred.days_to_stockout} days (${r.pred.current_stock} ${med.unit} at ${r.pred.daily_burn_rate}/day). ${dFac.name} holds ${d.pred.current_stock} ${med.unit}. ${rescued > 0 ? `FEFO Batch ${d.batch.batch_id} (expires in ${d.batch.expiry_days}d) rescues ${rescued} stranded units.` : `Dispatched from FEFO Batch ${d.batch.batch_id}.`}`,
          counterfactual: `Without transfer: ${rFac.code} runs dry in ${r.pred.days_to_stockout}d${rescued > 0 ? ` and ${rescued} units expire unused at ${dFac.code}` : ""}. With transfer: ${rFac.code} reaches ${rDaysAfter}d coverage while ${dFac.code} retains ${dDaysAfter}d buffer.`,
          status: this.transferDecisions[pid] ?? "recommended",
        });
      }
    }
    const prioRank = { critical: 0, high: 1, moderate: 2 };
    transfers.sort((a, b) => prioRank[a.priority] - prioRank[b.priority] || b.value_saved - a.value_saved);

    const inboundMap = new Map<string, number>();
    for (const t of transfers) {
      if (t.status !== "dismissed") {
        const k = `${t.to_facility_id}|${t.medicine_id}`;
        inboundMap.set(k, (inboundMap.get(k) ?? 0) + t.units);
      }
    }
    for (const o of this.pendingOrders) {
      if (o.status === "ordered") {
        const k = `${o.facility_id}|${o.medicine_id}`;
        inboundMap.set(k, (inboundMap.get(k) ?? 0) + o.units);
      }
    }

    const procurements: ProcurementRecommendation[] = [];
    for (const pred of predictions) {
      const med = medMap.get(pred.medicine_id)!;
      const inbound = inboundMap.get(`${pred.facility_id}|${pred.medicine_id}`) ?? 0;
      const effStock = pred.current_stock + inbound;
      const effLead = med.lead_time_days + this.config.lead_time_delay_days;
      const zMap: Record<string, [number, number]> = { vital: [2.33, 99], essential: [1.65, 95], necessary: [1.28, 90] };
      const [zScore, svcPct] = zMap[med.criticality] ?? [1.65, 95];
      const sigma = Math.max(0.25, pred.daily_burn_rate * 0.18);
      const sigmaLt = Math.max(0.4, effLead * 0.22);
      const safetyStock = Math.ceil(zScore * Math.sqrt(effLead * sigma * sigma + pred.daily_burn_rate * pred.daily_burn_rate * sigmaLt * sigmaLt));
      const rop = Math.ceil(pred.daily_burn_rate * effLead + safetyStock);
      const eoqRaw = Math.sqrt((2 * pred.daily_burn_rate * 365 * 45) / Math.max(0.5, med.holding_cost_per_unit_day * 365));
      const eoq = Math.max(med.min_order_qty, Math.ceil(Math.round(eoqRaw) / 10) * 10);
      if (effStock <= rop || pred.status !== "healthy") {
        const deficit = Math.max(0, rop + Math.floor(pred.daily_burn_rate * 14) - effStock);
        const orderQty = Math.max(med.min_order_qty, eoq, Math.ceil(deficit / 10) * 10);
        const urgency: "immediate" | "scheduled" = effStock <= pred.daily_burn_rate * (effLead + 3) ? "immediate" : "scheduled";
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
          urgency,
          rationale: `Effective inventory (${pred.current_stock} on-hand + ${inbound} inbound = ${effStock} ${med.unit}) is below dynamic Reorder Point (${rop} ${med.unit}) at ${effLead}d lead time.`,
          status: this.poDecisions[poid] ?? "recommended",
        });
      }
    }
    const urgRank = { immediate: 0, scheduled: 1, monitor: 2 };
    procurements.sort((a, b) => urgRank[a.urgency] - urgRank[b.urgency] || b.estimated_cost - a.estimated_cost);

    const briefs: AiDecisionBrief[] = [];
    for (const p of predictions.filter((x) => x.status === "critical").slice(0, 2)) {
      const trf = transfers.find((t) => t.to_facility_id === p.facility_id && t.medicine_id === p.medicine_id && t.status === "recommended");
      briefs.push({
        id: `BRIEF-STK-${p.facility_id}-${p.medicine_id}`,
        severity: "critical",
        category: "stockout",
        title: `Prevent Stockout: ${p.medicine_name.split("(")[0].trim()}`,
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
        summary: `Transfer ${t.units} units of ${t.medicine_name.split("(")[0].trim()} from ${t.from_facility_code} to ${t.to_facility_code}.`,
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
        summary: `Order ${firstPo.recommended_order_units} units of ${firstPo.medicine_name.split("(")[0].trim()} for ${firstPo.facility_name} (Lead Time: ${firstPo.lead_time_days}d).`,
        affected_facilities: [firstPo.facility_name],
        root_cause: firstPo.rationale,
        recommended_action: `Issue EOQ Purchase Order ($${firstPo.estimated_cost.toLocaleString()})`,
        impact_metric: `ROP ${firstPo.reorder_point} units`,
        target_id: firstPo.id,
      });
    }

    const atRiskPreds = predictions.filter((p) => p.days_to_stockout <= 7);
    const activeTrf = transfers.filter((t) => t.status !== "dismissed");
    const coveredKeys = new Set([
      ...activeTrf.map((t) => `${t.to_facility_id}|${t.medicine_id}`),
      ...procurements.filter((po) => po.status == "ordered").map((po) => `${po.facility_id}|${po.medicine_id}`),
    ]);
    const coveredCount = atRiskPreds.filter((p) => coveredKeys.has(`${p.facility_id}|${p.medicine_id}`)).length;
    const totalStranded = predictions.reduce((s, p) => s + p.stranded_expiry_units, 0);
    const rescuedUnits = activeTrf.reduce((s, t) => s + t.expiry_units_rescued, 0);

    const impact: ImpactSummary = {
      total_medicines_tracked: this.medicines.length,
      total_facilities: this.facilities.length,
      at_risk_stockout_count: atRiskPreds.length,
      expiring_soon_count: predictions.filter((p) => p.expiring_soon_units > 0).length,
      suggested_transfers_count: transfers.filter((t) => t.status === "recommended").length,
      pending_procurement_count: procurements.filter((p) => p.status === "recommended").length,
      stockout_risk_reduction_pct: atRiskPreds.length ? Math.min(98, Math.round((coveredCount / atRiskPreds.length) * 94)) : 96,
      waste_reduction_pct: totalStranded > 0 ? Math.min(92, Math.round((rescuedUnits / totalStranded) * 88)) : 72,
      patient_coverage_pct: atRiskPreds.length ? (coveredCount === atRiskPreds.length ? 100 : Math.round(78 + (22 * coveredCount) / atRiskPreds.length)) : 100,
      total_value_saved: Number(activeTrf.reduce((s, t) => s + t.value_saved, 0).toFixed(2)),
      units_rescued_from_expiry: rescuedUnits,
      total_inventory_units: this.batches.reduce((s, b) => s + b.quantity, 0),
    };

    predictions.sort((a, b) => a.days_to_stockout - b.days_to_stockout || b.stranded_expiry_units - a.stranded_expiry_units);

    const byDonor = new Map<string, TransferProposal[]>();
    transfers.filter((t) => t.status !== "dismissed").forEach((t) => {
      const list = byDonor.get(t.from_facility_id) ?? [];
      list.push(t);
      byDonor.set(t.from_facility_id, list);
    });
    const consolidatedRoutes: ConsolidatedRoute[] = Array.from(byDonor.entries()).map(([donorId, grp]) => {
      const donor = facMap.get(donorId)!;
      const ord = [...grp].sort((a, b) => a.distance_km - b.distance_km);
      const naiveKm = ord.reduce((s, x) => s + x.distance_km, 0);
      const chainedKm = Number((naiveKm * (ord.length > 1 ? 0.74 : 1)).toFixed(1));
      return {
        id: `RTE-${donor.code}`,
        origin_code: donor.code,
        origin_name: donor.name,
        stops: ord.map((x) => `${x.to_facility_code} (${x.units}u ${x.medicine_name.split("(")[0].trim()})`),
        transfer_ids: ord.map((x) => x.id),
        total_units: ord.reduce((s, x) => s + x.units, 0),
        total_distance_km: chainedKm,
        estimated_hours: Number(Math.max(0.9, chainedKm / 42 + 0.5 * ord.length).toFixed(1)),
        cold_chain_required: ord.some((x) => x.medicine_name.includes("Insulin") || x.medicine_name.includes("Oxytocin")),
        cost_savings: Number((ord.reduce((s, x) => s + x.transport_cost, 0) * (ord.length > 1 ? 0.26 : 0)).toFixed(2)),
      };
    });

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
      ai_briefs: briefs,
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
    const target = snap.transfers.find((t) => t.id == transferId);
    if (!target) return snap;
    if (decision === "approve" && target.status !== "approved") {
      let rem = target.units;
      const donorBatches = this.batches
        .filter((b) => b.facility_id === target.from_facility_id && b.medicine_id === target.medicine_id && b.quantity > 0)
        .sort((a, b) => a.expiry_days - b.expiry_days);
      const expDate = donorBatches[0]?.expiry_date ?? expiryDateStr(this.currentDay + target.batch_expiry_days);
      for (const b of donorBatches) {
        if (rem <= 0) break;
        const take = Math.min(b.quantity, rem);
        b.quantity -= take;
        rem -= take;
      }
      const moved = target.units - rem;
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
          expiry_date: expDate,
          lot_number: `TRF-${target.from_facility_code}`,
        });
      }
      this.transferDecisions[transferId] = "approved";
      this.auditLog.push({
        id: `AUD-${String(this.auditLog.length + 1).padStart(3, "0")}`,
        timestamp: `Day ${this.currentDay}`,
        action_type: "transfer_approved",
        title: `Authorized Transfer: ${moved} ${target.medicine_name.split("(")[0].trim()}`,
        details: `${target.from_facility_code} → ${target.to_facility_code} (${etaDays === 0 ? "Same-day delivered" : `In transit, ETA ${etaDays}d`})`,
        value_impact: target.value_saved,
      });
    } else if (decision === "dismiss") {
      this.transferDecisions[transferId] = "dismissed";
    }
    return this.analyze();
  }

  decideProcurement(poId: string, decision: "approve" | "dismiss"): DashboardSnapshot {
    const snap = this.analyze();
    const target = snap.procurements.find((p) => p.id === poId);
    if (!target) return snap;
    this.poDecisions[poId] = decision === "approve" ? "ordered" : "dismissed";
    if (decision === "approve") {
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
      this.auditLog.push({
        id: `AUD-${String(this.auditLog.length + 1).padStart(3, "0")}`,
        timestamp: `Day ${this.currentDay}`,
        action_type: "po_placed",
        title: `Placed PO: ${target.recommended_order_units} units ${target.medicine_name.split("(")[0].trim()}`,
        details: `Supplier dispatch to ${target.facility_name} (ETA ${target.lead_time_days}d)`,
        value_impact: target.estimated_cost,
      });
    }
    return this.analyze();
  }

  adjustStock(facilityId: string, medicineId: string, delta: number, expiryDays: number, reason: string): DashboardSnapshot {
    if (delta >= 0) {
      const expDate = expiryDateStr(this.currentDay + expiryDays);
      this.batches.push({ batch_id: `ADJ-${this.batches.length + 1}`, facility_id: facilityId, medicine_id: medicineId, quantity: delta, expiry_days: expiryDays, expiry_date: expDate, lot_number: "MANUAL-ADJ" });
      this.baselineBatches.push({ batch_id: `ADJ-B-${this.baselineBatches.length + 1}`, facility_id: facilityId, medicine_id: medicineId, quantity: delta, expiry_days: expiryDays, expiry_date: expDate, lot_number: "MANUAL-ADJ" });
    } else {
      for (const pool of [this.batches, this.baselineBatches]) {
        let rem = Math.abs(delta);
        const facBatches = pool.filter((b) => b.facility_id === facilityId && b.medicine_id === medicineId && b.quantity > 0).sort((a, b) => a.expiry_days - b.expiry_days);
        for (const b of facBatches) {
          if (rem <= 0) break;
          const take = Math.min(b.quantity, rem);
          b.quantity -= take;
          rem -= take;
        }
      }
    }
    const med = this.medicines.find((m) => m.id === medicineId);
    const fac = this.facilities.find((f) => f.id === facilityId);
    this.auditLog.push({
      id: `AUD-${String(this.auditLog.length + 1).padStart(3, "0")}`,
      timestamp: `Day ${this.currentDay}`,
      action_type: "stock_adjusted",
      title: `Inventory ${delta >= 0 ? "+" : ""}${delta} ${med?.name.split("(")[0].trim() ?? medicineId} @ ${fac?.code ?? facilityId}`,
      details: reason,
      value_impact: 0,
    });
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
          this.auditLog.push({ id: `AUD-${String(this.auditLog.length + 1).padStart(3, "0")}`, timestamp: `Day ${this.currentDay}`, action_type: "expiry_waste", title: `Lot Expired: ${b.batch_id} (${b.quantity}u)`, details: `${med?.name ?? b.medicine_id}`, value_impact: Number((b.quantity * cost).toFixed(2)) });
        }
        b.quantity = 0;
      }
    }
    for (const fac of this.facilities) {
      for (const med of this.medicines) {
        if (!this.consumption.some((c) => c.facility_id === fac.id && c.medicine_id === med.id)) continue;
        const [burn] = this.effectiveBurn(fac.id, med.id);
        let rem = Math.max(1, Math.round(burn));
        const facBatches = pool.filter((b) => b.facility_id === fac.id && b.medicine_id === med.id && b.quantity > 0).sort((a, b) => a.expiry_days - b.expiry_days);
        for (const b of facBatches) {
          if (rem <= 0) break;
          const take = Math.min(b.quantity, rem);
          b.quantity -= take;
          rem -= take;
        }
        if (rem > 0) {
          stockouts += 1;
          missed += rem;
          if (!isBaseline) {
            this.auditLog.push({ id: `AUD-${String(this.auditLog.length + 1).padStart(3, "0")}`, timestamp: `Day ${this.currentDay}`, action_type: "stockout_event", title: `Stockout @ ${fac.code}: ${med.name.split("(")[0].trim()}`, details: `${rem} ${med.unit} unmet demand`, value_impact: 0 });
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
            this.batches.push({ batch_id: `${shp.batch_id}-DEL`, facility_id: shp.to_facility_id, medicine_id: shp.medicine_id, quantity: shp.units, expiry_days: Math.max(2, shp.batch_expiry_days - this.currentDay), expiry_date: expiryDateStr(Math.max(2, shp.batch_expiry_days)), lot_number: `TRF-${shp.from_facility_code}` });
            this.auditLog.push({ id: `AUD-${String(this.auditLog.length + 1).padStart(3, "0")}`, timestamp: `Day ${this.currentDay}`, action_type: "transfer_delivered", title: `Transfer Delivered: ${shp.units}u ${shp.medicine_name.split("(")[0].trim()}`, details: `${shp.from_facility_code} → ${shp.to_facility_code}`, value_impact: 0 });
          }
        }
      }
      for (const ord of this.pendingOrders) {
        if (ord.status === "ordered") {
          ord.days_remaining = Math.max(0, ord.days_remaining - 1);
          if (ord.days_remaining === 0) {
            ord.status = "received";
            this.batches.push({ batch_id: `PO-${ord.id}`, facility_id: ord.facility_id, medicine_id: ord.medicine_id, quantity: ord.units, expiry_days: 180, expiry_date: expiryDateStr(this.currentDay + 180), lot_number: ord.po_id });
            this.auditLog.push({ id: `AUD-${String(this.auditLog.length + 1).padStart(3, "0")}`, timestamp: `Day ${this.currentDay}`, action_type: "po_received", title: `Supplier Order Received: ${ord.units}u ${ord.medicine_name.split("(")[0].trim()}`, details: `Stocked at ${ord.facility_code}`, value_impact: ord.estimated_cost });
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

function max(a: number, b: number): number {
  return Math.max(a, b);
}
