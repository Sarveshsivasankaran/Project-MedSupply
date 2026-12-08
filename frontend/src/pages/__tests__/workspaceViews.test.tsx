// @vitest-environment happy-dom
import type { ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "../../App";
import { AiCopilotModal } from "../../components/AiCopilotModal";
import { BatchInspectorModal } from "../../components/BatchInspectorModal";
import { CommandPalette } from "../../components/ui/boardui/CommandPalette";
import { ErrorBoundary } from "../../components/ErrorBoundary";
import { StockAdjustModal } from "../../components/StockAdjustModal";
import { TransferDrawer } from "../../components/TransferDrawer";
import { WhatIfSimulatorBar } from "../../components/WhatIfSimulatorBar";
import { LocalSupplyEngine } from "../../engine/localEngine";
import { DashboardView } from "../DashboardView";
import { InventoryView } from "../InventoryView";
import { PredictionsView } from "../PredictionsView";
import { ProcurementView } from "../ProcurementView";
import { RedistributionView } from "../RedistributionView";
import { ReportsView } from "../ReportsView";
import { SettingsView } from "../SettingsView";
import { WorkflowView } from "../WorkflowView";

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const origFetch = globalThis.fetch;
const origAnimate = HTMLElement.prototype.animate;

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    vi.stubGlobal("ResizeObserver", MockResizeObserver);
  }
  // Disable happy-dom partial WAAPI timers that fire after test cleanup
  Object.defineProperty(HTMLElement.prototype, "animate", {
    value: undefined,
    configurable: true,
    writable: true,
  });
});

afterAll(() => {
  Object.defineProperty(HTMLElement.prototype, "animate", {
    value: origAnimate,
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  cleanup();
  globalThis.fetch = origFetch;
  vi.restoreAllMocks();
});

function Thrower(): ReactNode {
  throw new Error("Simulated component crash");
}

describe("Workspace Pages, Modals & App Integration", () => {
  it("renders DashboardView, interactive map/chart/table, and workflow actions", () => {
    const snap = new LocalSupplyEngine("challenge").analyze();
    const handlers = {
      onNavigate: vi.fn(),
      onApproveTransfer: vi.fn(),
      onApproveProcurement: vi.fn(),
      onDismissProcurement: vi.fn(),
      onInspectTransfer: vi.fn(),
      onInspectPrediction: vi.fn(),
    };
    const { container } = render(<DashboardView snapshot={snap} {...handlers} />);

    // Filter forecast chart & focus horizon dot
    fireEvent.change(screen.getByLabelText("Filter forecast by facility"), { target: { value: "fac-a" } });
    const dots = container.querySelectorAll('circle[role="button"]');
    expect(dots.length).toBeGreaterThan(0);
    fireEvent.keyDown(dots[0], { key: "Enter" });

    // Interact with FacilityNetworkMap SVG node via keyboard
    const facBtn = screen.getByRole("button", { name: /Select Facility B/i });
    fireEvent.keyDown(facBtn, { key: "Enter" });
    expect(facBtn.getAttribute("aria-pressed")).toBe("true");

    // Inspect FEFO table lot
    fireEvent.click(screen.getAllByRole("button", { name: /Inspect lots/i })[0]);
    expect(handlers.onInspectPrediction).toHaveBeenCalledTimes(1);
  });

  it("exercises WorkflowView mode toggles, CSV/AI induction, and timeline controls", async () => {
    const snap = new LocalSupplyEngine("challenge").analyze();
    const onInduceData = vi.fn().mockResolvedValue(undefined);
    const onInduceAiText = vi.fn().mockResolvedValue({ count: 3, mode: "grounded-fallback", model: "shadow-qwen" });
    const onRunGuidedAutopilot = vi.fn().mockResolvedValue(undefined);

    render(
      <WorkflowView
        snapshot={snap}
        autoPlaying={false}
        onAdvanceDays={vi.fn()}
        onToggleAutoPlay={vi.fn()}
        onReset={vi.fn()}
        onInduceData={onInduceData}
        onInduceAiText={onInduceAiText}
        onRunGuidedAutopilot={onRunGuidedAutopilot}
      />
    );

    const csvBtn = screen.getByRole("button", { name: "CSV Telemetry" });
    const aiBtn = screen.getByRole("button", { name: "AI Text Extractor" });
    expect(csvBtn.getAttribute("aria-pressed")).toBe("true");
    expect(aiBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "Induce Data" }));
    await waitFor(() => expect(onInduceData).toHaveBeenCalledTimes(1));

    fireEvent.click(aiBtn);
    expect(aiBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Preset: Regional Shortage Wire" }));
    fireEvent.click(screen.getByRole("button", { name: "Extract & Induce" }));
    await waitFor(() => expect(onInduceAiText).toHaveBeenCalledTimes(1));
  });

  it("renders Inventory, Predictions, Redistribution, Procurement, Reports, Settings, and WhatIfSimulatorBar", () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("offline"));
    const snap = new LocalSupplyEngine("challenge").analyze();

    // InventoryView filter & empty clear
    const { unmount: uInv } = render(
      <InventoryView snapshot={snap} onInspectPrediction={vi.fn()} onOpenAdjust={vi.fn()} />
    );
    fireEvent.change(screen.getByLabelText("Filter inventory by medicine or facility"), {
      target: { value: "no-match-sku-999" },
    });
    expect(screen.getByText(/No inventory rows match/i)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /Clear Filters/i }));
    uInv();

    // PredictionsView keyboard card activation
    const onInspectPred = vi.fn();
    const { unmount: uPred } = render(<PredictionsView snapshot={snap} onInspectPrediction={onInspectPred} />);
    const predCard = screen.getAllByRole("button", { name: /Inspect lots/i })[0];
    fireEvent.keyDown(predCard, { key: " " });
    expect(onInspectPred).toHaveBeenCalledTimes(1);
    uPred();

    // RedistributionView approve & inspect
    const onDecision = vi.fn();
    const { unmount: uRedist } = render(
      <RedistributionView snapshot={snap} onDecision={onDecision} onInspect={vi.fn()} />
    );
    fireEvent.click(screen.getAllByRole("button", { name: /Approve Transfer/i })[0]);
    expect(onDecision).toHaveBeenCalled();
    uRedist();

    // ProcurementView issue PO
    const onPoDecision = vi.fn();
    const { unmount: uPo } = render(<ProcurementView snapshot={snap} onDecision={onPoDecision} />);
    fireEvent.click(screen.getAllByRole("button", { name: /Issue PO/i })[0]);
    expect(onPoDecision).toHaveBeenCalled();
    uPo();

    // ReportsView + SettingsView + WhatIfSimulatorBar
    const { unmount: uRep } = render(<ReportsView snapshot={snap} onOpenCopilot={vi.fn()} />);
    expect(screen.getByRole("table", { name: /Shortage fingerprints/i })).toBeDefined();
    uRep();

    const onCfgChange = vi.fn();
    const { unmount: uSet } = render(
      <SettingsView config={snap.config} soundEnabled={false} onChange={onCfgChange} onReset={vi.fn()} />
    );
    expect(screen.getByText("7d")).toBeDefined();
    uSet();

    render(
      <WhatIfSimulatorBar config={snap.config} facilities={snap.facilities} soundEnabled={false} onChange={onCfgChange} />
    );
    fireEvent.change(screen.getByLabelText(/Demand Surge Target/i), { target: { value: "fac-a" } });
    expect(onCfgChange).toHaveBeenCalled();
  });

  it("covers TransferDrawer, StockAdjustModal validation alert, BatchInspector, AiCopilotModal, CommandPalette & ErrorBoundary", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("offline"));
    const snap = new LocalSupplyEngine("challenge").analyze();

    // TransferDrawer brief generation & decision
    const { unmount: uTrf } = render(
      <TransferDrawer transfer={snap.transfers[0]} snapshot={snap} onClose={vi.fn()} onDecision={vi.fn()} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Draft AI Memo" }));
    await waitFor(() => expect(screen.getByText(/Clinical Urgency/i)).toBeDefined());
    uTrf();

    // StockAdjustModal error alert & valid submit
    const onAdjust = vi.fn();
    const { unmount: uAdj } = render(
      <StockAdjustModal
        open
        facilities={snap.facilities}
        medicines={snap.medicines}
        onClose={vi.fn()}
        onSubmit={onAdjust}
      />
    );
    fireEvent.change(screen.getByLabelText(/Quantity/i), { target: { value: "0" } });
    fireEvent.submit(screen.getByRole("dialog"));
    expect(screen.getByRole("alert").textContent).toContain("greater than 0");
    fireEvent.change(screen.getByLabelText(/Quantity/i), { target: { value: "15" } });
    fireEvent.submit(screen.getByRole("dialog"));
    expect(onAdjust).toHaveBeenCalledTimes(1);
    uAdj();

    // BatchInspectorModal + CommandPalette filter & navigate
    const { unmount: uBat } = render(<BatchInspectorModal prediction={snap.predictions[0]} onClose={vi.fn()} />);
    expect(screen.getByRole("dialog")).toBeDefined();
    uBat();

    const onNav = vi.fn();
    const { unmount: uCmd } = render(
      <CommandPalette
        open
        snapshot={snap}
        onClose={vi.fn()}
        onNavigate={onNav}
        onSelectTransfer={vi.fn()}
        onSelectPrediction={vi.fn()}
      />
    );
    fireEvent.change(screen.getByRole("textbox", { name: /Search facilities/i }), {
      target: { value: "no-matching-query" },
    });
    expect(screen.getByText(/No matching views, transfers, or inventory lots/i)).toBeDefined();
    uCmd();

    // AiCopilotModal quick prompt
    const { unmount: uCop } = render(
      <AiCopilotModal open snapshot={snap} aiHealth={null} activeTab="dashboard" onClose={vi.fn()} />
    );
    fireEvent.click(screen.getByRole("button", { name: /Draft an executive transfer/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Copy/i })).toBeDefined());
    uCop();

    // ErrorBoundary catch & recovery
    vi.spyOn(console, "error").mockImplementation(() => {});
    let shouldThrow = true;
    function ConditionalChild() {
      return shouldThrow ? <Thrower /> : <div>Recovered Ok</div>;
    }
    render(
      <ErrorBoundary>
        <ConditionalChild />
      </ErrorBoundary>
    );
    expect(screen.getByRole("alert").textContent).toContain("Workspace Recovery Mode");
    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: "Restore Workspace" }));
    expect(screen.getByText("Recovered Ok")).toBeDefined();
  });

  it("boots full App workspace cleanly, toggles What-If/Ask AI/Log Stock, and opens Ctrl+K palette", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("offline"));
    render(<App />);
    await waitFor(() => {
      expect(screen.getByText("Prevent Essential Medicine Stockouts")).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: /Show What-If simulator/i }));
    await waitFor(() => expect(screen.getByLabelText("What-If Crisis Simulator")).toBeDefined());

    fireEvent.click(screen.getByRole("button", { name: /Open Shadow-Qwen AI Supply Copilot/i }));
    await waitFor(() => expect(screen.getByRole("dialog", { name: /Shadow-Qwen/i })).toBeDefined());
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    await waitFor(() => expect(screen.getByRole("dialog", { name: /Command palette/i })).toBeDefined());
    fireEvent.keyDown(window, { key: "Escape" });
  });
});
