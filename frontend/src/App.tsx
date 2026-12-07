import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { MotionConfig } from "motion/react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { FloatingNavIsland } from "./components/FloatingNavIsland";
import { HeroTelemetryStrip } from "./components/HeroTelemetryStrip";
import { ToastBanner } from "./components/ToastBanner";
import { playBenchoTick } from "./components/ui/bencho/sound";
import {
  adjustInventory,
  advanceSimulationDays,
  decideProcurement,
  decideTransfer,
  fetchHealthStatus,
  fetchSnapshot,
  induceRealData,
  parseAndInduceText,
  resetScenario,
  updateSimulation,
} from "./engine/apiClient";
import { DashboardView } from "./pages/DashboardView";
import type {
  AiHealthStatus,
  AiSuggestedAction,
  DashboardSnapshot,
  NavTab,
  ScenarioId,
  SimulationConfig,
  StockoutPrediction,
  TransferProposal,
} from "./types/supply";

const AiCopilotModal = lazy(() => import("./components/AiCopilotModal").then((m) => ({ default: m.AiCopilotModal })));
const BatchInspectorModal = lazy(() =>
  import("./components/BatchInspectorModal").then((m) => ({ default: m.BatchInspectorModal }))
);
const StockAdjustModal = lazy(() =>
  import("./components/StockAdjustModal").then((m) => ({ default: m.StockAdjustModal }))
);
const TransferDrawer = lazy(() => import("./components/TransferDrawer").then((m) => ({ default: m.TransferDrawer })));
const WhatIfSimulatorBar = lazy(() =>
  import("./components/WhatIfSimulatorBar").then((m) => ({ default: m.WhatIfSimulatorBar }))
);
const CommandPalette = lazy(() =>
  import("./components/ui/boardui/CommandPalette").then((m) => ({ default: m.CommandPalette }))
);
const InventoryView = lazy(() => import("./pages/InventoryView").then((m) => ({ default: m.InventoryView })));
const PredictionsView = lazy(() => import("./pages/PredictionsView").then((m) => ({ default: m.PredictionsView })));
const ProcurementView = lazy(() => import("./pages/ProcurementView").then((m) => ({ default: m.ProcurementView })));
const RedistributionView = lazy(() =>
  import("./pages/RedistributionView").then((m) => ({ default: m.RedistributionView }))
);
const ReportsView = lazy(() => import("./pages/ReportsView").then((m) => ({ default: m.ReportsView })));
const SettingsView = lazy(() => import("./pages/SettingsView").then((m) => ({ default: m.SettingsView })));
const WorkflowView = lazy(() => import("./pages/WorkflowView").then((m) => ({ default: m.WorkflowView })));

function ViewSuspenseFallback() {
  return (
    <div className="bezel-outer" role="status" aria-label="Loading module">
      <div className="bezel-core p-6 space-y-3 animate-pulse">
        <div className="h-4 w-48 rounded bg-white/10" />
        <div className="h-24 rounded-xl bg-white/[0.04]" />
      </div>
    </div>
  );
}

export function App() {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [aiHealth, setAiHealth] = useState<AiHealthStatus | null>(null);
  const [engineMode, setEngineMode] = useState<"fastapi" | "local">("local");
  const [computing, setComputing] = useState(false);
  const [autoPlaying, setAutoPlaying] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [showSimulator, setShowSimulator] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [selectedTransfer, setSelectedTransfer] = useState<TransferProposal | null>(null);
  const [selectedPrediction, setSelectedPrediction] = useState<StockoutPrediction | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const simDebounceRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (simDebounceRef.current !== null) {
        window.clearTimeout(simDebounceRef.current);
      }
    };
  }, []);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4200);
  }, []);

  useEffect(() => {
    setComputing(true);
    fetchSnapshot("challenge").then((res) => {
      setSnapshot(res.snapshot);
      setEngineMode(res.mode);
      setTimeout(() => setComputing(false), 500);
    });
    fetchHealthStatus().then((res) => {
      if (!res) return;
      setAiHealth({
        status: res.status,
        engine: res.engine,
        scenario: res.scenario,
        ai_configured: Boolean(res.ai_configured),
        ai_model: res.ai_model ?? "shadow-qwen",
      });
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!autoPlaying) return;
    const timer = window.setInterval(async () => {
      const res = await advanceSimulationDays(1);
      setSnapshot(res.snapshot);
      setEngineMode(res.mode);
      if (res.snapshot.workflow_metrics.current_day >= 18) {
        setAutoPlaying(false);
        notify("Completed 18-day closed-loop workflow simulation.");
      }
    }, 900);
    return () => window.clearInterval(timer);
  }, [autoPlaying, notify]);

  const handleSwitchScenario = async (scenario: ScenarioId) => {
    setAutoPlaying(false);
    playBenchoTick(soundEnabled, 740);
    setComputing(true);
    const res = await fetchSnapshot(scenario);
    setSnapshot(res.snapshot);
    setEngineMode(res.mode);
    setTimeout(() => setComputing(false), 450);
    notify(
      scenario === "challenge"
        ? "Loaded 3-Facility Challenge Benchmark (Medicines X, Y, Z)."
        : "Loaded Metro Regional Network (6 Facilities, 8 WHO EML Medicines)."
    );
  };

  const handleSimulationChange = (next: SimulationConfig) => {
    setSnapshot((prev) => (prev ? { ...prev, config: next } : prev));
    if (simDebounceRef.current !== null) {
      window.clearTimeout(simDebounceRef.current);
    }
    simDebounceRef.current = window.setTimeout(async () => {
      setComputing(true);
      try {
        const res = await updateSimulation(next);
        setSnapshot(res.snapshot);
        setEngineMode(res.mode);
      } finally {
        setTimeout(() => setComputing(false), 300);
      }
    }, 80);
  };

  const handleReset = async () => {
    setAutoPlaying(false);
    playBenchoTick(soundEnabled, 520);
    const scenario = snapshot?.scenario_id ?? "challenge";
    setComputing(true);
    const res = await resetScenario(scenario);
    setSnapshot(res.snapshot);
    setEngineMode(res.mode);
    setTimeout(() => setComputing(false), 400);
    notify("Simulation reset to Day 0 baseline.");
  };

  const handleAdvanceDays = async (days: number) => {
    playBenchoTick(soundEnabled, 680);
    const res = await advanceSimulationDays(days);
    setSnapshot(res.snapshot);
    setEngineMode(res.mode);
    notify(`Advanced simulation +${days} day${days > 1 ? "s" : ""} (Day ${res.snapshot.workflow_metrics.current_day}).`);
  };

  const handleInduceData = async (datasetName: string, csvText: string) => {
    setAutoPlaying(false);
    setComputing(true);
    const res = await induceRealData({ dataset_name: datasetName, csv_text: csvText });
    setSnapshot(res.snapshot);
    setEngineMode(res.mode);
    setTimeout(() => setComputing(false), 450);
    notify(`Induced "${datasetName}" — ${res.snapshot.transfers.length} LP transfers generated.`);
  };

  const handleInduceAiText = async (datasetName: string, rawText: string) => {
    setAutoPlaying(false);
    setComputing(true);
    try {
      const res = await parseAndInduceText({
        dataset_name: datasetName,
        raw_text: rawText,
        induce_immediately: true,
      });
      if (res.snapshot) {
        setSnapshot(res.snapshot);
        setEngineMode("fastapi");
        notify(
          `AI parsed ${res.parsed_rows.length} rows (${res.mode}) and solved ${res.snapshot.transfers.length} LP transfers.`
        );
      }
      return {
        count: res.parsed_rows.length,
        mode: res.mode,
        model: res.model,
      };
    } finally {
      setTimeout(() => setComputing(false), 400);
    }
  };

  const handleRunGuidedAutopilot = async () => {
    if (!snapshot) return;
    setAutoPlaying(false);
    setComputing(true);
    let current = snapshot;
    for (let day = 0; day < 14; day++) {
      for (const trf of current.transfers.filter((t) => t.status === "recommended")) {
        const r = await decideTransfer(trf.id, "approve");
        current = r.snapshot;
      }
      for (const po of current.procurements.filter((p) => p.status === "recommended")) {
        const r = await decideProcurement(po.id, "approve");
        current = r.snapshot;
      }
      const adv = await advanceSimulationDays(1);
      current = adv.snapshot;
      setEngineMode(adv.mode);
    }
    setSnapshot(current);
    setComputing(false);
    notify(
      `Closed-loop 14-day AI autopilot complete: ${current.workflow_metrics.baseline_stockout_events} baseline outages vs ${current.workflow_metrics.ai_stockout_events} AI outages.`
    );
  };

  const handleTransferDecision = async (id: string, decision: "approve" | "dismiss") => {
    playBenchoTick(soundEnabled, decision === "approve" ? 860 : 480);
    const res = await decideTransfer(id, decision);
    setSnapshot(res.snapshot);
    setEngineMode(res.mode);
    notify(decision === "approve" ? `Authorized transfer ${id} and updated facility ledgers.` : `Deferred proposal ${id}.`);
  };

  const handleProcurementDecision = async (id: string, decision: "approve" | "dismiss") => {
    playBenchoTick(soundEnabled, decision === "approve" ? 840 : 480);
    const res = await decideProcurement(id, decision);
    setSnapshot(res.snapshot);
    setEngineMode(res.mode);
    notify(decision === "approve" ? `Purchase order ${id} dispatched to supplier.` : `Dismissed ${id}.`);
  };

  const handleAdjustStock = async (payload: {
    facility_id: string;
    medicine_id: string;
    delta_units: number;
    expiry_days: number;
    reason: string;
  }) => {
    playBenchoTick(soundEnabled, 780);
    const res = await adjustInventory(payload);
    setSnapshot(res.snapshot);
    setEngineMode(res.mode);
    notify("Stock ledger updated and AI forecasts recalculated.");
  };

  const handleCopilotAction = async (action: AiSuggestedAction) => {
    if (action.action_type === "approve_transfer") {
      await handleTransferDecision(action.target_id, "approve");
    } else if (action.action_type === "approve_po") {
      await handleProcurementDecision(action.target_id, "approve");
    } else if (action.action_type === "advance_day") {
      await handleAdvanceDays(Math.max(1, Number(action.target_id) || 1));
    } else if (action.action_type === "navigate") {
      setActiveTab(action.target_id as NavTab);
      setCopilotOpen(false);
    }
  };

  if (!snapshot) {
    return (
      <div className="min-h-[100dvh] obsidian-canvas p-6 flex items-center justify-center">
        <div className="bezel-outer max-w-md w-full">
          <div className="bezel-core p-8 space-y-4 animate-pulse">
            <div className="h-5 w-44 rounded bg-white/10" />
            <div className="h-4 w-72 rounded bg-white/[0.06]" />
            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="h-20 rounded-xl bg-white/[0.04]" />
              <div className="h-20 rounded-xl bg-white/[0.04]" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-[100dvh] obsidian-canvas pb-10">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-full focus:bg-teal-400 focus:text-[#090a0e] focus:text-xs focus:font-semibold"
        >
          Skip to main workspace
        </a>

        <FloatingNavIsland
          activeTab={activeTab}
          onSelect={(tab) => {
            playBenchoTick(soundEnabled, 660);
            setActiveTab(tab);
          }}
          engineMode={engineMode}
          showSimulator={showSimulator}
          soundEnabled={soundEnabled}
          onToggleSound={() => setSoundEnabled((v) => !v)}
          onToggleSimulator={() => setShowSimulator((v) => !v)}
          onOpenCommandPalette={() => setCommandOpen(true)}
          onOpenAdjustModal={() => setAdjustOpen(true)}
          onOpenCopilot={() => {
            playBenchoTick(soundEnabled, 760);
            setCopilotOpen(true);
          }}
          badges={{
            predictions: snapshot.impact.at_risk_stockout_count,
            redistribution: snapshot.impact.suggested_transfers_count,
            procurement: snapshot.impact.pending_procurement_count,
          }}
        />

        <main id="main-content" tabIndex={-1} className="max-w-[1520px] mx-auto px-3 sm:px-6 pt-5 space-y-5 focus:outline-none">
          <ErrorBoundary>
            <HeroTelemetryStrip
              scenarioId={snapshot.scenario_id}
              currentDay={snapshot.workflow_metrics.current_day}
              simDate={snapshot.workflow_metrics.sim_date}
              impact={snapshot.impact}
              computing={computing}
              onSwitchScenario={handleSwitchScenario}
              onAdvanceOneDay={() => handleAdvanceDays(1)}
              onOpenWorkflow={() => setActiveTab("workflow")}
              onReset={handleReset}
            />

            <Suspense fallback={null}>
              {showSimulator && (
                <WhatIfSimulatorBar
                  config={snapshot.config}
                  facilities={snapshot.facilities}
                  soundEnabled={soundEnabled}
                  onChange={handleSimulationChange}
                />
              )}
            </Suspense>

            {activeTab === "dashboard" && (
              <DashboardView
                snapshot={snapshot}
                onNavigate={setActiveTab}
                onApproveTransfer={(id) => handleTransferDecision(id, "approve")}
                onDismissTransfer={(id) => handleTransferDecision(id, "dismiss")}
                onApproveProcurement={(id) => handleProcurementDecision(id, "approve")}
                onInspectTransfer={setSelectedTransfer}
                onInspectPrediction={setSelectedPrediction}
              />
            )}

            <Suspense fallback={<ViewSuspenseFallback />}>
              {activeTab === "workflow" && (
                <WorkflowView
                  snapshot={snapshot}
                  autoPlaying={autoPlaying}
                  onAdvanceDays={handleAdvanceDays}
                  onToggleAutoPlay={() => setAutoPlaying((v) => !v)}
                  onReset={handleReset}
                  onInduceData={handleInduceData}
                  onInduceAiText={handleInduceAiText}
                  onRunGuidedAutopilot={handleRunGuidedAutopilot}
                />
              )}
              {activeTab === "inventory" && (
                <InventoryView
                  snapshot={snapshot}
                  onInspectPrediction={setSelectedPrediction}
                  onOpenAdjust={() => setAdjustOpen(true)}
                />
              )}
              {activeTab === "predictions" && (
                <PredictionsView snapshot={snapshot} onInspectPrediction={setSelectedPrediction} />
              )}
              {activeTab === "redistribution" && (
                <RedistributionView
                  snapshot={snapshot}
                  onDecision={handleTransferDecision}
                  onInspect={setSelectedTransfer}
                />
              )}
              {activeTab === "procurement" && (
                <ProcurementView snapshot={snapshot} onDecision={handleProcurementDecision} />
              )}
              {activeTab === "reports" && <ReportsView snapshot={snapshot} onOpenCopilot={() => setCopilotOpen(true)} />}
              {activeTab === "settings" && (
                <SettingsView
                  config={snapshot.config}
                  soundEnabled={soundEnabled}
                  onChange={handleSimulationChange}
                  onReset={handleReset}
                />
              )}
            </Suspense>
          </ErrorBoundary>
        </main>

        <Suspense fallback={null}>
          {commandOpen && (
            <CommandPalette
              open={commandOpen}
              snapshot={snapshot}
              onClose={() => setCommandOpen(false)}
              onNavigate={setActiveTab}
              onSelectTransfer={setSelectedTransfer}
              onSelectPrediction={setSelectedPrediction}
            />
          )}
          {selectedTransfer && (
            <TransferDrawer
              transfer={selectedTransfer}
              snapshot={snapshot}
              onClose={() => setSelectedTransfer(null)}
              onDecision={handleTransferDecision}
            />
          )}
          {copilotOpen && (
            <AiCopilotModal
              open={copilotOpen}
              snapshot={snapshot}
              aiHealth={aiHealth}
              activeTab={activeTab}
              onExecuteAction={handleCopilotAction}
              onClose={() => setCopilotOpen(false)}
            />
          )}
          {selectedPrediction && (
            <BatchInspectorModal
              prediction={selectedPrediction}
              onClose={() => setSelectedPrediction(null)}
            />
          )}
          {adjustOpen && (
            <StockAdjustModal
              open={adjustOpen}
              facilities={snapshot.facilities}
              medicines={snapshot.medicines}
              onClose={() => setAdjustOpen(false)}
              onSubmit={handleAdjustStock}
            />
          )}
        </Suspense>

        <footer className="max-w-[1520px] mx-auto px-3 sm:px-6 pt-8 pb-2">
          <div className="rounded-2xl border border-white/[0.06] bg-[#0d1016]/70 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
            <span className="font-mono">
              Project MedSupply • {snapshot.facilities.length} facilities · {snapshot.medicines.length} SKUs · Decision-support simulation (pharmacist sign-off required)
            </span>
            <span className="font-mono">
              Shortcuts: <strong className="text-zinc-200">Ctrl+K</strong> Command Palette · <strong className="text-zinc-200">Esc</strong> Close Dialogs
            </span>
          </div>
        </footer>

        <ToastBanner message={toast} onDismiss={() => setToast(null)} />
      </div>
    </MotionConfig>
  );
}

export default App;
