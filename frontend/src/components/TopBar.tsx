import { Cpu, Menu, Plus, RotateCcw, SlidersHorizontal } from "lucide-react";
import type { ScenarioId } from "../types/supply";

interface TopBarProps {
  scenarioId: ScenarioId;
  engineMode: "fastapi" | "local";
  showSimulator: boolean;
  onToggleSimulator: () => void;
  onSwitchScenario: (id: ScenarioId) => void;
  onReset: () => void;
  onOpenAdjustModal: () => void;
  onOpenMobileMenu: () => void;
}

export function TopBar({
  scenarioId,
  engineMode,
  showSimulator,
  onToggleSimulator,
  onSwitchScenario,
  onReset,
  onOpenAdjustModal,
  onOpenMobileMenu,
}: TopBarProps) {
  return (
    <header className="glass-panel rounded-2xl px-4 py-3.5 sm:px-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden mt-0.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sky-400/25 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20"
          aria-label="Open navigation menu"
        >
          <Menu className="h-5 w-5" strokeWidth={1.75} />
        </button>
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg sm:text-xl lg:text-2xl font-bold tracking-tight text-white">
              Preventing Essential Medicine Stockouts{" "}
              <span className="text-sky-400">Before They Happen</span>
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-300/90 mt-1 max-w-2xl">
            AI-powered demand forecasting, FEFO expiry intelligence, and Linear Programming redistribution across healthcare facilities.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Scenario Switcher */}
        <div className="inline-flex rounded-xl bg-slate-950/70 p-1 border border-sky-400/20" role="group" aria-label="Dataset scenario">
          <button
            type="button"
            onClick={() => onSwitchScenario("challenge")}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              scenarioId === "challenge"
                ? "bg-sky-500/25 text-sky-200 border border-sky-400/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            3-Facility Case (X/Y/Z)
          </button>
          <button
            type="button"
            onClick={() => onSwitchScenario("regional")}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              scenarioId === "regional"
                ? "bg-sky-500/25 text-sky-200 border border-sky-400/40"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Regional Network (6x8)
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleSimulator}
          className={`min-h-[40px] inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold border transition-colors ${
            showSimulator
              ? "bg-amber-500/20 border-amber-400/40 text-amber-200"
              : "bg-slate-900/70 border-sky-400/20 text-slate-200 hover:border-sky-400/45"
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>What-If Simulator</span>
        </button>

        <button
          type="button"
          onClick={onOpenAdjustModal}
          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 active:scale-[0.98] px-3.5 py-2 text-xs font-semibold text-slate-950 transition"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
          <span>Update Stock</span>
        </button>

        <button
          type="button"
          onClick={onReset}
          title="Reset simulation to baseline"
          aria-label="Reset simulation"
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-700/80 bg-slate-900/70 text-slate-300 hover:text-white hover:border-sky-400/40 transition-colors"
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        <div
          className="hidden sm:inline-flex items-center gap-2 rounded-xl border border-sky-400/25 bg-slate-950/60 px-3 py-2 text-[11px] font-medium text-slate-300"
          title="Active AI Optimization Runtime"
        >
          <Cpu className="h-3.5 w-3.5 text-sky-400" strokeWidth={1.75} />
          <span>{engineMode === "fastapi" ? "FastAPI + SciPy LP" : "Local AI Engine"}</span>
        </div>
      </div>
    </header>
  );
}
