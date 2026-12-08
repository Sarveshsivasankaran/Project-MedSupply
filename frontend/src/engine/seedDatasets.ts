import type {
  ConsumptionProfile,
  Facility,
  InventoryBatch,
  Medicine,
  ScenarioId,
} from "../types/supply";

export function expiryDateStr(daysFromNow: number): string {
  const base = new Date(2026, 11, 7);
  base.setDate(base.getDate() + daysFromNow);
  return base.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function makeSeasonalHistory(base: number, trendPerDay = 0, amplitude = 0.1, phase = 0): number[] {
  return Array.from({ length: 30 }, (_, i) => {
    const seasonal = 1 + amplitude * Math.sin(((i + phase) * 2 * Math.PI) / 7);
    return Math.max(0.2, Number(((base + trendPerDay * (i - 15)) * seasonal).toFixed(2)));
  });
}

function getRegionalSeedData() {
  const facilities: Facility[] = [
    { id: "reg-mgh", name: "Metro General Hospital", code: "MGH-01", facility_type: "Tertiary Trauma", region: "Downtown Core", lat: 40.71, lng: -74.01, map_x: 24, map_y: 62, cold_chain_capable: true, capacity_units: 6000 },
    { id: "reg-sjh", name: "St. Jude Regional Hub", code: "SJH-02", facility_type: "Central Depot", region: "North Valley", lat: 40.84, lng: -73.91, map_x: 62, map_y: 22, cold_chain_capable: true, capacity_units: 12000 },
    { id: "reg-vcc", name: "Valley Community Clinic", code: "VCC-03", facility_type: "District Clinic", region: "West Basin", lat: 40.77, lng: -74.12, map_x: 15, map_y: 31, cold_chain_capable: true, capacity_units: 2400 },
    { id: "reg-ntc", name: "Northside Cardiac Center", code: "NTC-04", facility_type: "Specialty ICU", region: "Upper East", lat: 40.8, lng: -73.81, map_x: 82, map_y: 36, cold_chain_capable: true, capacity_units: 3800 },
    { id: "reg-cdd", name: "Coastal District Dispensary", code: "CDD-05", facility_type: "Rural Clinic", region: "Harbor South", lat: 40.62, lng: -73.94, map_x: 46, map_y: 82, cold_chain_capable: false, capacity_units: 1800 },
    { id: "reg-hpc", name: "Highland Pediatric Care", code: "HPC-06", facility_type: "Maternal & Pediatric", region: "East Ridge", lat: 40.72, lng: -73.79, map_x: 84, map_y: 72, cold_chain_capable: true, capacity_units: 3200 },
  ];
  const medicines: Medicine[] = [
    { id: "eml-ins", name: "Insulin Glargine 100U/mL", generic_name: "Insulin Glargine", atc_code: "A10AE04", category: "Endocrinology • Cold Chain", unit: "pens", unit_cost: 38, cold_chain_required: true, criticality: "vital", lead_time_days: 5, min_order_qty: 60, holding_cost_per_unit_day: 0.16 },
    { id: "eml-oxy", name: "Oxytocin 10 IU/mL", generic_name: "Oxytocin", atc_code: "H01BB02", category: "Maternal Health • Cold Chain", unit: "ampoules", unit_cost: 9.5, cold_chain_required: true, criticality: "vital", lead_time_days: 4, min_order_qty: 80, holding_cost_per_unit_day: 0.05 },
    { id: "eml-cef", name: "Ceftriaxone 1g IV", generic_name: "Ceftriaxone", atc_code: "J01DD04", category: "Antibiotic • ICU", unit: "vials", unit_cost: 16, cold_chain_required: false, criticality: "vital", lead_time_days: 3, min_order_qty: 120, holding_cost_per_unit_day: 0.06 },
    { id: "eml-epi", name: "Epinephrine 1mg/mL", generic_name: "Epinephrine", atc_code: "C01CA24", category: "Emergency • Anaphylaxis", unit: "ampoules", unit_cost: 14.5, cold_chain_required: false, criticality: "vital", lead_time_days: 4, min_order_qty: 50, holding_cost_per_unit_day: 0.06 },
    { id: "eml-hep", name: "Heparin Sodium 5000 IU", generic_name: "Heparin", atc_code: "B01AB01", category: "Anticoagulant • Surgery", unit: "vials", unit_cost: 22, cold_chain_required: false, criticality: "vital", lead_time_days: 5, min_order_qty: 60, holding_cost_per_unit_day: 0.09 },
    { id: "eml-van", name: "Vancomycin 500mg IV", generic_name: "Vancomycin", atc_code: "J01XA01", category: "Reserve Antibiotic", unit: "vials", unit_cost: 29, cold_chain_required: false, criticality: "essential", lead_time_days: 6, min_order_qty: 40, holding_cost_per_unit_day: 0.11 },
    { id: "eml-sal", name: "Salbutamol 100mcg Inhaler", generic_name: "Salbutamol", atc_code: "R03AC02", category: "Respiratory", unit: "inhalers", unit_cost: 11, cold_chain_required: false, criticality: "essential", lead_time_days: 3, min_order_qty: 100, holding_cost_per_unit_day: 0.04 },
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
    return { facility_id, medicine_id, base_daily_demand: rate, daily_history: makeSeasonalHistory(rate, rate > 3 ? 0.012 : 0, 0.1, idx * 0.7) };
  });
  return { scenarioName: "Metro Regional Health Network (6 Facilities • 8 WHO EML Drugs)", facilities, medicines, batches, consumption };
}

export function getSeedData(scenario: ScenarioId): {
  scenarioName: string;
  facilities: Facility[];
  medicines: Medicine[];
  batches: InventoryBatch[];
  consumption: ConsumptionProfile[];
} {
  if (scenario === "regional") return getRegionalSeedData();

  const facilities: Facility[] = [
    { id: "fac-a", name: "Facility A (Metro Acute Care)", code: "FAC-A", facility_type: "Acute Hospital", region: "Central District", lat: 40.73, lng: -73.99, map_x: 22, map_y: 64, cold_chain_capable: true, capacity_units: 1200 },
    { id: "fac-b", name: "Facility B (North Regional Hub)", code: "FAC-B", facility_type: "Regional Depot", region: "North Corridor", lat: 40.82, lng: -73.92, map_x: 66, map_y: 26, cold_chain_capable: true, capacity_units: 3000 },
    { id: "fac-c", name: "Facility C (East Community Clinic)", code: "FAC-C", facility_type: "Community Hospital", region: "East Sector", lat: 40.75, lng: -73.82, map_x: 78, map_y: 70, cold_chain_capable: true, capacity_units: 1500 },
  ];
  const medicines: Medicine[] = [
    { id: "med-x", name: "Medicine X (Insulin Glargine 100U)", generic_name: "Insulin Glargine", atc_code: "A10AE04", category: "Endocrinology • Cold Chain", unit: "vials", unit_cost: 42, cold_chain_required: true, criticality: "vital", lead_time_days: 5, min_order_qty: 50, holding_cost_per_unit_day: 0.18 },
    { id: "med-y", name: "Medicine Y (Ceftriaxone 1g IV)", generic_name: "Ceftriaxone Sodium", atc_code: "J01DD04", category: "Antimicrobial • Critical Care", unit: "vials", unit_cost: 18.5, cold_chain_required: false, criticality: "vital", lead_time_days: 3, min_order_qty: 100, holding_cost_per_unit_day: 0.07 },
    { id: "med-z", name: "Medicine Z (Epinephrine 1mg/mL)", generic_name: "Epinephrine", atc_code: "C01CA24", category: "Emergency • Resuscitation", unit: "ampoules", unit_cost: 14, cold_chain_required: false, criticality: "vital", lead_time_days: 4, min_order_qty: 40, holding_cost_per_unit_day: 0.06 },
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
    { facility_id: "fac-a", medicine_id: "med-x", base_daily_demand: 1.25, daily_history: makeSeasonalHistory(1.15, 0.014, 0.08, 1.0) },
    { facility_id: "fac-b", medicine_id: "med-x", base_daily_demand: 1.8, daily_history: makeSeasonalHistory(1.8, 0, 0.09, 2.0) },
    { facility_id: "fac-c", medicine_id: "med-x", base_daily_demand: 1.1, daily_history: makeSeasonalHistory(1.1, 0.005, 0.07, 0.5) },
    { facility_id: "fac-a", medicine_id: "med-y", base_daily_demand: 1.1, daily_history: makeSeasonalHistory(1.1, -0.005, 0.08, 1.5) },
    { facility_id: "fac-b", medicine_id: "med-y", base_daily_demand: 2.1, daily_history: makeSeasonalHistory(1.95, 0.018, 0.1, 0.2) },
    { facility_id: "fac-c", medicine_id: "med-y", base_daily_demand: 2.4, daily_history: makeSeasonalHistory(2.25, 0.02, 0.11, 3.0) },
    { facility_id: "fac-a", medicine_id: "med-z", base_daily_demand: 1.4, daily_history: makeSeasonalHistory(1.4, 0, 0.09, 2.2) },
    { facility_id: "fac-b", medicine_id: "med-z", base_daily_demand: 2.0, daily_history: makeSeasonalHistory(1.9, 0.015, 0.09, 1.1) },
    { facility_id: "fac-c", medicine_id: "med-z", base_daily_demand: 1.5, daily_history: makeSeasonalHistory(1.5, -0.004, 0.08, 0.4) },
  ];
  return { scenarioName: "Challenge Benchmark Network (Facilities A, B, C • Medicines X, Y, Z)", facilities, medicines, batches, consumption };
}
