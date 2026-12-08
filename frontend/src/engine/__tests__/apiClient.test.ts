// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  adjustInventory,
  advanceSimulationDays,
  askAiCopilot,
  decideProcurement,
  decideTransfer,
  explainTransferAi,
  fetchFdaShortages,
  fetchHealthStatus,
  fetchSnapshot,
  induceRealData,
  parseAndInduceText,
  resetScenario,
  updateSimulation,
} from "../apiClient";
import { LocalSupplyEngine } from "../localEngine";
import { downloadCsv, downloadTextFile } from "../../utils/csvExport";

const origFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = origFetch;
  vi.restoreAllMocks();
});

describe("apiClient Live + Deterministic Local Fallback", () => {
  it("falls back seamlessly to LocalSupplyEngine when backend fetch is unreachable", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("offline"));

    const initial = await fetchSnapshot("challenge");
    expect(initial.mode).toBe("local");
    expect(initial.snapshot.facilities).toHaveLength(3);

    const reg = await fetchSnapshot("regional");
    expect(reg.mode).toBe("local");
    expect(reg.snapshot.facilities).toHaveLength(6);

    const sim = await updateSimulation({ ...reg.snapshot.config, surge_pct: 20 });
    expect(sim.snapshot.config.surge_pct).toBe(20);

    const reset = await resetScenario("challenge");
    expect(reset.snapshot.scenario_id).toBe("challenge");

    const adv = await advanceSimulationDays(2);
    expect(adv.snapshot.workflow_metrics.current_day).toBe(2);

    const trfId = reset.snapshot.transfers[0]?.id ?? "";
    const trfRes = await decideTransfer(trfId, "approve");
    expect(trfRes.mode).toBe("local");

    const poId = reset.snapshot.procurements[0]?.id ?? "";
    const poRes = await decideProcurement(poId, "approve");
    expect(poRes.mode).toBe("local");

    const adj = await adjustInventory({
      facility_id: "fac-a",
      medicine_id: "med-x",
      delta_units: 12,
      expiry_days: 90,
      reason: "Unit test stock receipt",
    });
    expect(adj.mode).toBe("local");

    const induced = await induceRealData({
      dataset_name: "Test Offline CSV",
      csv_text:
        "facility_code,medicine_name,current_stock,daily_consumption,expiry_days\nICU-1,Heparin,4,2,60\nDEP-1,Heparin,90,2,20",
    });
    expect(induced.snapshot.scenario_id).toBe("induced");

    const fda = await fetchFdaShortages();
    expect(fda.source).toBe("offline-reference");
    expect(fda.items.length).toBeGreaterThanOrEqual(3);

    expect(await fetchHealthStatus()).toBeNull();

    const cp = await askAiCopilot("What is critical?", induced.snapshot);
    expect(cp.mode).toBe("grounded-fallback");

    const memo = await explainTransferAi(induced.snapshot.transfers[0].id, induced.snapshot);
    expect(memo.mode).toBe("grounded-fallback");
    await expect(explainTransferAi("missing-trf", induced.snapshot)).rejects.toThrow("not found");

    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(parseAndInduceText({ raw_text: "ICU-1 holds 5u Insulin" })).rejects.toThrow(/FastAPI backend/i);
  });

  it("uses live FastAPI responses cleanly when fetch resolves 200 OK and handles HTTP error detail", async () => {
    const snap = new LocalSupplyEngine("challenge").analyze();
    globalThis.fetch = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/health")) {
        return new Response(
          JSON.stringify({ status: "ok", engine: "scipy", scenario: "challenge", ai_configured: true, ai_model: "shadow-qwen" }),
          { status: 200 }
        );
      }
      if (url.includes("/api/fda-shortages")) {
        return new Response(JSON.stringify({ source: "openfda-live", items: [] }), { status: 200 });
      }
      if (url.includes("/api/ai/copilot")) {
        return new Response(
          JSON.stringify({ answer: "Live answer", mode: "shadow-qwen", model: "shadow-qwen", suggested_actions: [] }),
          { status: 200 }
        );
      }
      if (url.includes("/explain")) {
        return new Response(
          JSON.stringify({ transfer_id: "T-1", brief: "Live memo", mode: "shadow-qwen", model: "shadow-qwen" }),
          { status: 200 }
        );
      }
      if (url.includes("/api/ai/induce-text")) {
        return new Response(
          JSON.stringify({ parsed_rows: [], mode: "shadow-qwen", model: "shadow-qwen", snapshot: snap }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify(snap), { status: 200 });
    });

    expect((await fetchSnapshot()).mode).toBe("fastapi");
    expect((await fetchHealthStatus())?.ai_configured).toBe(true);
    expect((await fetchFdaShortages()).source).toBe("openfda-live");
    expect((await askAiCopilot("hello")).mode).toBe("shadow-qwen");
    expect((await explainTransferAi("T-1")).mode).toBe("shadow-qwen");
    expect((await parseAndInduceText({ raw_text: "valid text" })).mode).toBe("shadow-qwen");

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: "Bad dispatch note" }), { status: 400 })
    );
    await expect(parseAndInduceText({ raw_text: "bad" })).rejects.toThrow("Bad dispatch note");
  });

  it("triggers safe file download lifecycle for text and CSV blobs", () => {
    const createUrl = vi.fn(() => "blob:mock-url");
    const revokeUrl = vi.fn();
    vi.stubGlobal("URL", { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    downloadTextFile("report.json", '{"ok":true}', "application/json");
    downloadCsv("export.csv", ["Fac", "Note"], [["FAC-A", "=1+1"]]);

    expect(createUrl).toHaveBeenCalledTimes(2);
    expect(clickSpy).toHaveBeenCalledTimes(2);
    expect(revokeUrl).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});
