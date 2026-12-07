import { ArrowCounterClockwise, Database, FastForward } from "@phosphor-icons/react";
import type { ImpactSummary, ScenarioId } from "../types/supply";
import { ThinkingLoader } from "./ui/affectui/ThinkingLoader";
import { SegmentedControl, SegmentedControlItem } from "./ui/boardui/SegmentedControl";
import { StatusDot } from "./ui/boardui/StatusDot";
import CountUp from "./ui/reactbits/CountUp";
import DecryptedText from "./ui/reactbits/DecryptedText";

interface HeroTelemetryStripProps {
  scenarioId: ScenarioId;
  currentDay: number;
  simDate: string;
  impact: ImpactSummary;
  computing: boolean;
  onSwitchScenario: (id: ScenarioId) => void;
  onAdvanceOneDay: () => void;
  onOpenWorkflow: () => void;
  onReset: () => void;
}

export function HeroTelemetryStrip({
  scenarioId,
  currentDay,
  simDate,
  impact,
  computing,
  onSwitchScenario,
  onAdvanceOneDay,
  onOpenWorkflow,
  onReset,
}: HeroTelemetryStripProps) {
  return (
    <section
      aria-label="Clinical Supply Telemetry Header"
      className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-end pt-2"
    >
      <div className="xl:col-span-6 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <ThinkingLoader
            phases={["Holt-Winters Demand", "FEFO Lot Depletion", "SciPy HiGHS LP"]}
            done={!computing}
            doneLabel={`Day ${currentDay} • ${simDate}`}
            size="sm"
          />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#141720] px-2.5 py-1 text-[11px] font-mono text-zinc-400">
            <DecryptedText
              text={
                scenarioId === "challenge"
                  ? "NET-3X3 // FAC-A·B·C"
                  : scenarioId === "regional"
                  ? "NET-6X8 // WHO-EML"
                  : "NET-LIVE // INDUCED-CSV"
              }
              animateOn="view"
              speed={35}
            />
          </span>
        </div>

        <div>
          <h1 className="text-2xl sm:text-3xl lg:text-[2.15rem] font-semibold tracking-tight text-zinc-50 leading-[1.12]">
            Preventing Essential Medicine Stockouts Before They Happen
          </h1>
          <p className="text-sm text-zinc-400 mt-1.5 max-w-[60ch] leading-relaxed">
            Real-time shortage prediction, stranded-expiry detection, and optimal inter-facility redistribution.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <SegmentedControl
            aria-label="Supply network scenario"
            selectedKeys={[scenarioId === "induced" ? "challenge" : scenarioId]}
            onSelectionChange={(keys) => {
              const first = Array.from(keys)[0] as ScenarioId | undefined;
              if (first) onSwitchScenario(first);
            }}
          >
            <SegmentedControlItem id="challenge">3-Facility Case (X/Y/Z)</SegmentedControlItem>
            <SegmentedControlItem id="regional">Regional Network (6x8)</SegmentedControlItem>
          </SegmentedControl>

          <button
            type="button"
            onClick={onAdvanceOneDay}
            title="Step simulation forward +1 day"
            className="inline-flex h-[42px] items-center gap-1.5 rounded-xl border border-teal-400/30 bg-teal-400/10 hover:bg-teal-400/20 px-3 text-xs font-medium text-teal-200 tactile-btn cursor-pointer"
          >
            <FastForward size={14} weight="light" />
            <span>Step +1d</span>
          </button>

          <button
            type="button"
            onClick={onOpenWorkflow}
            title="Open live workflow & induce real CSV data"
            className="inline-flex h-[42px] items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#11131a] hover:border-white/[0.16] px-3 text-xs font-medium text-zinc-200 tactile-btn cursor-pointer"
          >
            <Database size={14} weight="light" className="text-teal-300" />
            <span>Induce Data</span>
          </button>

          <button
            type="button"
            onClick={onReset}
            title="Reset simulation to Day 0 baseline"
            aria-label="Reset simulation"
            className="inline-flex h-[42px] items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#11131a] px-3 text-xs font-medium text-zinc-300 hover:text-white hover:border-white/[0.16] tactile-btn cursor-pointer"
          >
            <ArrowCounterClockwise size={14} weight="light" />
          </button>
        </div>
      </div>

      <div className="xl:col-span-6 bezel-outer">
        <div className="bezel-core grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.07]">
          <div className="p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span>Tracked SKUs</span>
              <StatusDot tone="teal" halo={false} />
            </div>
            <div className="mt-2">
              <p className="font-mono text-2xl font-semibold tracking-tight text-zinc-50">
                <CountUp to={impact.total_medicines_tracked} duration={0.7} />
              </p>
              <p className="font-mono text-[11px] text-zinc-400 mt-0.5">
                <CountUp to={impact.total_inventory_units} separator="," duration={0.8} /> units
              </p>
            </div>
          </div>

          <div className="p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span>Stockout Risk</span>
              <StatusDot tone={impact.at_risk_stockout_count > 0 ? "coral" : "green"} pulse={impact.at_risk_stockout_count > 0} />
            </div>
            <div className="mt-2">
              <p className="font-mono text-2xl font-semibold tracking-tight text-rose-300">
                <CountUp to={impact.at_risk_stockout_count} duration={0.7} />
              </p>
              <p className="font-mono text-[11px] text-zinc-400 mt-0.5">7-day window</p>
            </div>
          </div>

          <div className="p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span>Expiring Lots</span>
              <StatusDot tone="amber" halo={false} />
            </div>
            <div className="mt-2">
              <p className="font-mono text-2xl font-semibold tracking-tight text-amber-300">
                <CountUp to={impact.expiring_soon_count} duration={0.7} />
              </p>
              <p className="font-mono text-[11px] text-zinc-400 mt-0.5">
                {impact.units_rescued_from_expiry}u rescueable
              </p>
            </div>
          </div>

          <div className="p-4 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span>Protected Value</span>
              <StatusDot tone="green" halo={false} />
            </div>
            <div className="mt-2">
              <p className="font-mono text-2xl font-semibold tracking-tight text-teal-300">
                <CountUp to={Math.round(impact.total_value_saved)} prefix="$" separator="," duration={0.8} />
              </p>
              <p className="font-mono text-[11px] text-zinc-400 mt-0.5">
                {impact.suggested_transfers_count} LP matches
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
