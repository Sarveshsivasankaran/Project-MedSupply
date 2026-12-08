import { expiryDateStr, makeSeasonalHistory } from "./seedDatasets";
import type { ConsumptionProfile, Facility, InduceRowInput, InventoryBatch, Medicine } from "../types/supply";

const MAX_CSV_ROWS = 500;
const TRIGGER_CHARS = new Set(["=", "+", "-", "@", "\t", "\r"]);
const FORMAT_CHAR_RE = /[\uFEFF\u200B-\u200D\u2060]/g;

export function sanitizeCsvInputCell(value: string): string {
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
  const lines = csvText.replace(/^\uFEFF/, "").trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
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

export function buildInducedNetworkData(datasetName: string, rows: InduceRowInput[], shortNameFn: (n: string) => string): {
  facilities: Facility[];
  medicines: Medicine[];
  batches: InventoryBatch[];
  consumption: ConsumptionProfile[];
  scenarioName: string;
  inductionSummary: string;
} {
  const facCodes = Array.from(new Set(rows.map((r) => r.facility_code.toUpperCase())));
  const medNames = Array.from(new Set(rows.map((r) => r.medicine_name)));
  const nF = Math.max(1, facCodes.length);

  const facilities: Facility[] = facCodes.map((code, i) => {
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

  const facByCode = new Map(facilities.map((f) => [f.code, f.id]));
  const medicines: Medicine[] = medNames.map((name, i) => {
    const sample = rows.find((r) => r.medicine_name === name)!;
    return {
      id: `ind-med-${i + 1}`,
      name,
      generic_name: shortNameFn(name),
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
  const medByName = new Map(medicines.map((m) => [m.name, m.id]));

  const batches: InventoryBatch[] = rows.map((r, i) => ({
    batch_id: `IND-${String(i + 1).padStart(3, "0")}`,
    facility_id: facByCode.get(r.facility_code.toUpperCase())!,
    medicine_id: medByName.get(r.medicine_name)!,
    quantity: r.current_stock,
    expiry_days: r.expiry_days,
    expiry_date: expiryDateStr(r.expiry_days),
    lot_number: `CSV-${r.facility_code.toUpperCase()}-${i + 1}`,
  }));

  const burnMap = new Map<string, number>();
  for (const r of rows) {
    burnMap.set(`${facByCode.get(r.facility_code.toUpperCase())!}|${medByName.get(r.medicine_name)!}`, r.daily_consumption);
  }
  const consumption: ConsumptionProfile[] = Array.from(burnMap.entries()).map(([k, burn], idx) => {
    const [facility_id, medicine_id] = k.split("|");
    return { facility_id, medicine_id, base_daily_demand: burn, daily_history: makeSeasonalHistory(burn, 0, 0.08, idx * 0.5) };
  });

  const safeDataset = sanitizeCsvInputCell(datasetName) || "Induced Telemetry";
  return {
    facilities,
    medicines,
    batches,
    consumption,
    scenarioName: `${safeDataset} (${facilities.length} Facilities • ${medicines.length} Medicines)`,
    inductionSummary: `Ingested ${rows.length} telemetry records across ${facilities.length} facilities and ${medicines.length} medicines.`,
  };
}
