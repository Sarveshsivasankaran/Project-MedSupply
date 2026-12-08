import { lazy, Suspense, useEffect, useState } from "react";
import { IconContext } from "@phosphor-icons/react";
import { MotionConfig } from "motion/react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { FloatingNavIsland } from "./components/FloatingNavIsland";
import { HeroTelemetryStrip } from "./components/HeroTelemetryStrip";
import { ToastBanner } from "./components/ToastBanner";
import { playBenchoTick } from "./components/ui/bencho/sound";
import { useSupplyWorkspace } from "./hooks/useSupplyWorkspace";
import { DashboardView } from "./pages/DashboardView";
import type { NavTab, StockoutPrediction, TransferProposal } from "./types/supply";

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

const ICON_CONTEXT = { "aria-hidden": true as const };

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
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [showSimulator, setShowSimulator] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [selectedTransfer, setSelectedTransfer] = useState<TransferProposal | null>(null);
  const [selectedPrediction, setSelectedPrediction] = useState<StockoutPrediction | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);

  const ws = useSupplyWorkspace({
    soundEnabled,
    onSelectTab: setActiveTab,
    onCloseCopilot: () => setCopilotOpen(false),
  });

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

  if (!ws.snapshot) {
    return (
      <div
        role="status"
        aria-label="Initializing MedSupply clinical workspace"
        className="min-h-[100dvh] obsidian-canvas p-6 flex items-center justify-center"
      >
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

  const { snapshot } = ws;

  return (
    <MotionConfig reducedMotion="user">
      <IconContext.Provider value={ICON_CONTEXT}>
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
            engineMode={ws.engineMode}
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

          <main
            id="main-content"
            tabIndex={-1}
            className="max-w-[1520px] mx-auto px-3 sm:px-6 pt-5 space-y-5 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70 rounded-2xl"
          >
            <ErrorBoundary>
              <HeroTelemetryStrip
                scenarioId={snapshot.scenario_id}
                currentDay={snapshot.workflow_metrics.current_day}
                simDate={snapshot.workflow_metrics.sim_date}
                impact={snapshot.impact}
                computing={ws.computing}
                onSwitchScenario={ws.handleSwitchScenario}
                onAdvanceOneDay={() => ws.handleAdvanceDays(1)}
                onOpenWorkflow={() => setActiveTab("workflow")}
                onReset={ws.handleReset}
              />

              <Suspense fallback={null}>
                {showSimulator && (
                  <WhatIfSimulatorBar
                    config={snapshot.config}
                    facilities={snapshot.facilities}
                    soundEnabled={soundEnabled}
                    onChange={ws.handleSimulationChange}
                  />
                )}
              </Suspense>

              {activeTab === "dashboard" && (
                <DashboardView
                  snapshot={snapshot}
                  onNavigate={setActiveTab}
                  onApproveTransfer={(id) => ws.handleTransferDecision(id, "approve")}
                  onApproveProcurement={(id) => ws.handleProcurementDecision(id, "approve")}
                  onDismissProcurement={(id) => ws.handleProcurementDecision(id, "dismiss")}
                  onInspectTransfer={setSelectedTransfer}
                  onInspectPrediction={setSelectedPrediction}
                />
              )}

              <Suspense fallback={<ViewSuspenseFallback />}>
                {activeTab === "workflow" && (
                  <WorkflowView
                    snapshot={snapshot}
                    autoPlaying={ws.autoPlaying}
                    onAdvanceDays={ws.handleAdvanceDays}
                    onToggleAutoPlay={() => ws.setAutoPlaying((v) => !v)}
                    onReset={ws.handleReset}
                    onInduceData={ws.handleInduceData}
                    onInduceAiText={ws.handleInduceAiText}
                    onRunGuidedAutopilot={ws.handleRunGuidedAutopilot}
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
                    onDecision={ws.handleTransferDecision}
                    onInspect={setSelectedTransfer}
                  />
                )}
                {activeTab === "procurement" && (
                  <ProcurementView snapshot={snapshot} onDecision={ws.handleProcurementDecision} />
                )}
                {activeTab === "reports" && (
                  <ReportsView snapshot={snapshot} onOpenCopilot={() => setCopilotOpen(true)} />
                )}
                {activeTab === "settings" && (
                  <SettingsView
                    config={snapshot.config}
                    soundEnabled={soundEnabled}
                    onChange={ws.handleSimulationChange}
                    onReset={ws.handleReset}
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
                onDecision={ws.handleTransferDecision}
              />
            )}
            {copilotOpen && (
              <AiCopilotModal
                open={copilotOpen}
                snapshot={snapshot}
                aiHealth={ws.aiHealth}
                activeTab={activeTab}
                onExecuteAction={ws.handleCopilotAction}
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
                onSubmit={ws.handleAdjustStock}
              />
            )}
          </Suspense>

          <footer className="max-w-[1520px] mx-auto px-3 sm:px-6 pt-6">
            <div className="border-t border-white/[0.06] pt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
              <span>MedSupply · {snapshot.facilities.length} facilities · {snapshot.medicines.length} SKUs</span>
              <span>Ctrl+K Search · Esc Close</span>
            </div>
          </footer>

          <ToastBanner message={ws.toast} onDismiss={ws.dismissToast} />
        </div>
      </IconContext.Provider>
    </MotionConfig>
  );
}

export default App;
