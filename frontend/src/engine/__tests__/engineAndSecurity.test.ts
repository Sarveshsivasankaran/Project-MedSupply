import { describe, expect, it } from "vitest";
import { LocalSupplyEngine, parseCsvToRows } from "../localEngine";
import { buildCsvContent, escapeCsvCell } from "../../utils/csvExport";

describe("LocalSupplyEngine Benchmark & Problem Statement Alignment", () => {
  it("matches the 3x3 benchmark and resolves FAC-A Medicine X shortage from FAC-B expiring surplus", () => {
    const engine = new LocalSupplyEngine("challenge");
    const snap = engine.analyze();

    const byKey = new Map(snap.predictions.map((p) => [`${p.facility_id}:${p.medicine_id}`, p]));
    expect(byKey.get("fac-a:med-x")?.current_stock).toBe(5);
    expect(byKey.get("fac-b:med-x")?.current_stock).toBe(100);
    expect(byKey.get("fac-c:med-x")?.current_stock).toBe(20);
    expect(byKey.get("fac-a:med-x")?.status).toBe("critical");

    const trf = snap.transfers.find(
      (t) => t.medicine_id === "med-x" && t.from_facility_id === "fac-b" && t.to_facility_id === "fac-a"
    );
    expect(trf).toBeDefined();
    expect(trf?.expiry_units_rescued).toBeGreaterThan(0);
    expect(trf?.cold_chain_verified).toBe(true);
  });

  it("prevents stockouts across a 14-day closed-loop workflow simulation", () => {
    const engine = new LocalSupplyEngine("challenge");
    let snap = engine.analyze();
    for (const trf of snap.transfers.filter((t) => t.status === "recommended")) {
      snap = engine.decideTransfer(trf.id, "approve");
    }
    snap = engine.advanceDays(14);
    expect(snap.workflow_metrics.current_day).toBe(14);
    expect(snap.workflow_metrics.baseline_stockout_events).toBeGreaterThan(snap.workflow_metrics.ai_stockout_events);
  });

  it("ingests CSV telemetry records into a valid optimization engine", () => {
    const csv = `facility_code,facility_name,medicine_name,current_stock,daily_consumption,expiry_days,lead_time_days,unit_cost,cold_chain
ICU-NORTH,North ICU,Heparin 5000U,4,2.5,45,4,24,false
DEPOT-MAIN,Main Depot,Heparin 5000U,140,2.0,15,4,24,false`;
    const rows = parseCsvToRows(csv);
    expect(rows).toHaveLength(2);
    const engine = LocalSupplyEngine.fromInduced("Test CSV", rows);
    const snap = engine.analyze();
    expect(snap.scenario_id).toBe("induced");
    expect(snap.transfers.length).toBeGreaterThanOrEqual(1);
    expect(snap.transfers[0].from_facility_code).toBe("DEPOT-MAIN");
    expect(snap.transfers[0].to_facility_code).toBe("ICU-NORTH");
  });
});

describe("CSV Security Sanitization (CWE-1236)", () => {
  it("neutralizes dangerous spreadsheet formula prefixes and preserves RFC-4180 quoting", () => {
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(escapeCsvCell("+1+1")).toBe("'+1+1");
    expect(escapeCsvCell("-2+3")).toBe("'-2+3");
    expect(escapeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(escapeCsvCell('Heparin "5000U", Vial')).toBe('"Heparin ""5000U"", Vial"');

    const content = buildCsvContent(["Code", "Formula"], [["FAC-A", "=1+2"]]);
    expect(content).toBe("Code,Formula\nFAC-A,'=1+2");
  });
});
