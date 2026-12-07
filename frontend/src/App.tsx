import { useCallback, useEffect, useState } from "react";
import { BatchInspectorModal } from "./components/BatchInspectorModal";
import { Sidebar } from "./components/Sidebar";
import { StockAdjustModal } from "./components/StockAdjustModal";
import { ToastBanner } from "./components/ToastBanner";
import { TopBar } from "./components/TopBar";
import { TransferDrawer } from "./components/TransferDrawer";
import { WhatIfSimulatorBar } from "./components/WhatIfSimulatorBar";
import {
  adjustInventory,
  decideProcurement,
  decideTransfer,
  fetchSnapshot,
  resetScenario,
  updateSimulation,
} from "./engine/apiClient";
import { DashboardView } from "./pages/DashboardView";
import { InventoryView } from "./pages/InventoryView";
import { PredictionsView } from "./pages/PredictionsView";
import { ProcurementView } from "./pages/ProcurementView";
import { RedistributionView } from "./pages/RedistributionView";
import { ReportsView } from "./pages/ReportsView";
import { SettingsView } from "./pages/SettingsView";
import type {
  AiDecisionBrief,
  DashboardSnapshot,
  NavTab,
  ScenarioId,
  SimulationConfig,
  StockoutPrediction,
  TransferProposal,
} from "./types/supply";

export function App() {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [engineMode, setEngineMode] = useState<"fastapi" | "local">("local");
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showSimulator, setShowSimulator] = useState(false);
  const [selectedTransfer, setSelectedTransfer] = useState<TransferProposal | null>(null);
  const [selectedPrediction, setSelectedPrediction] = useState<StockoutPrediction | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4200);
  }, []);

  useEffect(() => {
    fetchSnapshot("challenge").then((res) => {
      setSnapshot(res.snapshot);
      setEngineMode(res.mode);
    });
  }, []);

  const handleSwitchScenario = async (scenario: ScenarioId) => {
    const res = await fetchSnapshot(scenario);
    setSnapshot(res.snapshot);
    setEngineMode(res.mode);
    notify(
      scenario === "challenge"
        ? "Loaded 3-Facility Challenge Benchmark (Medicines X, Y, Z)."
        : "Loaded Metro Regional Network (6 Facilities, 8 WHO EML Medicines)."
    );
  };

  const handleSimulationChange = async (next: SimulationConfig) => {
    const res = await updateSimulation(next);
    setSnapshot(res.snapshot);
    setEngineMode(res.mode);
  };

  const handleReset = async () => {
    const scenario = snapshot?.scenario_id ?? "challenge";
    const res = await resetScenario(scenario);
    setSnapshot(res.snapshot);
    setEngineMode(res.mode);
    notify("Simulation state reset to clean baseline.");
  };

  const handleTransferDecision = async (id: string, decision: "approve" | "dismiss") => {
    const res = await decideTransfer(id, decision);
    setSnapshot(res.snapshot);
    setEngineMode(res.mode);
    notify(decision === "approve" ? `Executed transfer ${id} and updated facility ledgers.` : `Dismissed proposal ${id}.`);
  };

  const handleProcurementDecision = async (id: string, decision: "approve" | "dismiss") => {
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
    const res = await adjustInventory(payload);
    setSnapshot(res.snapshot);
    setEngineMode(res.mode);
    notify("Stock ledger updated and AI forecasts recalculated.");
  };

  const handleTakeBriefAction = (brief: AiDecisionBrief) => {
    if (brief.category === "procurement") {
      setActiveTab("procurement");
      return;
    }
    const matching = snapshot?.transfers.find((t) => t.id === brief.target_id);
    if (matching) {
      setSelectedTransfer(matching);
      return;
    }
    setActiveTab("redistribution");
  };

  if (!snapshot) {
    return (
      <div className="min-h-[100dvh] clinical-surface p-6 flex items-center justify-center">
        <div className="glass-panel rounded-2xl p-8 max-w-md w-full space-y-4 animate-pulse">
          <div className="h-6 w-48 rounded bg-sky-400/20" />
          <div className="h-4 w-72 rounded bg-slate-700/60" />
          <div className="grid grid-cols-2 gap-3 pt-2">
            <div className="h-20 rounded-xl bg-slate-800/70" />
            <div className="h-20 rounded-xl bg-slate-800/70" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] clinical-surface flex">
      <Sidebar
        activeTab={activeTab}
        onSelect={setActiveTab}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        badges={{
          predictions: snapshot.impact.at_risk_stockout_count,
          redistribution: snapshot.impact.suggested_transfers_count,
          procurement: snapshot.impact.pending_procurement_count,
        }}
      />

      <main className="flex-1 min-w-0 p-3 sm:p-5 lg:p-6 max-w-[1560px] mx-auto space-y-4">
        <TopBar
          scenarioId={snapshot.scenario_id}
          engineMode={engineMode}
          showSimulator={showSimulator}
          onToggleSimulator={() => setShowSimulator((v) => !v)}
          onSwitchScenario={handleSwitchScenario}
          onReset={handleReset}
          onOpenAdjustModal={() => setAdjustOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        {showSimulator && (
          <WhatIfSimulatorBar
            config={snapshot.config}
            facilities={snapshot.facilities}
            onChange={handleSimulationChange}
          />
        )}

        {activeTab === "dashboard" && (
          <DashboardView
            snapshot={snapshot}
            onNavigate={setActiveTab}
            onApproveTransfer={(id) => handleTransferDecision(id, "approve")}
            onInspectTransfer={setSelectedTransfer}
            onInspectPrediction={setSelectedPrediction}
            onTakeBriefAction={handleTakeBriefAction}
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
        {activeTab === "reports" && <ReportsView snapshot={snapshot} />}
        {activeTab === "settings" && (
          <SettingsView
            config={snapshot.config}
            onChange={handleSimulationChange}
            onReset={handleReset}
          />
        )}
      </main>

      <TransferDrawer
        transfer={selectedTransfer}
        onClose={() => setSelectedTransfer(null)}
        onDecision={handleTransferDecision}
      />
      <BatchInspectorModal
        prediction={selectedPrediction}
        onClose={() => setSelectedPrediction(null)}
      />
      <StockAdjustModal
        open={adjustOpen}
        facilities={snapshot.facilities}
        medicines={snapshot.medicines}
        onClose={() => setAdjustOpen(false)}
        onSubmit={handleAdjustStock}
      />
      <ToastBanner message={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}

export default App;
