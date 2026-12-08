import { memo } from "react";
import type { WorkflowTwinMetrics } from "../../types/supply";
import { ChangeSummary } from "../ui/affectui/ChangeSummary";
import CountUp from "../ui/reactbits/CountUp";
import SpotlightCard from "../ui/reactbits/SpotlightCard";

interface DigitalTwinChartProps {
  metrics: WorkflowTwinMetrics;
}

export const DigitalTwinChart = memo(function DigitalTwinChart({ metrics }: DigitalTwinChartProps) {
  const tl = metrics.timeline;
  const maxTlStock = Math.max(50, ...tl.map((p) => Math.max(p.ai_total_stock, p.baseline_total_stock)));
  const maxDay = Math.max(1, tl[tl.length - 1]?.day ?? 1);

  return (
    <div className="lg:col-span-5 bezel-outer">
      <SpotlightCard
        spotlightColor="rgba(45, 212, 191, 0.18)"
        intensity={0.12}
        className="h-full p-5 flex flex-col justify-between gap-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-100">Digital Twin Proof</h2>
          <span className="font-mono text-[11px] px-2.5 py-1 rounded-full bg-[#0b0d13] border border-white/[0.08] text-teal-300">
            Day {metrics.current_day}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-rose-400/20 bg-rose-950/15 p-3 space-y-1">
            <p className="text-[10px] font-mono uppercase tracking-wider text-rose-300">Without MedSupply</p>
            <p className="font-mono text-xl font-semibold text-rose-200">
              <CountUp to={metrics.baseline_stockout_events} duration={0.4} />{" "}
              <span className="text-xs font-normal text-rose-300/80">stockouts</span>
            </p>
            <p className="font-mono text-[11px] text-zinc-400">
              {metrics.baseline_missed_doses} missed doses • {metrics.baseline_expired_units}u expired
            </p>
          </div>

          <div className="rounded-xl border border-teal-400/25 bg-teal-950/15 p-3 space-y-1">
            <p className="text-[10px] font-mono uppercase tracking-wider text-teal-300">With AI Workflow</p>
            <p className="font-mono text-xl font-semibold text-teal-200">
              <CountUp to={metrics.ai_stockout_events} duration={0.4} />{" "}
              <span className="text-xs font-normal text-teal-300/80">stockouts</span>
            </p>
            <p className="font-mono text-[11px] text-zinc-400">
              {metrics.ai_missed_doses} missed doses • {metrics.ai_expired_units}u expired
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-[#0b0d13] p-3">
          <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 mb-1.5">
            <span>Network Stock Trajectory (Simulated)</span>
            <span className="flex items-center gap-3">
              <span className="text-teal-300">● AI Managed</span>
              <span className="text-zinc-400">● Baseline</span>
            </span>
          </div>
          <svg
            viewBox="0 0 320 90"
            className="w-full h-24"
            aria-hidden="true"
            role="presentation"
          >
            <line x1="8" y1="80" x2="312" y2="80" stroke="rgba(255,255,255,0.08)" />
            {tl.length > 1 ? (
              <>
                <polyline
                  fill="none"
                  stroke="#71717a"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                  points={tl
                    .map((pt) => {
                      const x = 8 + (pt.day / maxDay) * 304;
                      const y = 78 - (pt.baseline_total_stock / maxTlStock) * 68;
                      return `${x},${y}`;
                    })
                    .join(" ")}
                />
                <polyline
                  fill="none"
                  stroke="#2dd4bf"
                  strokeWidth="2.2"
                  points={tl
                    .map((pt) => {
                      const x = 8 + (pt.day / maxDay) * 304;
                      const y = 78 - (pt.ai_total_stock / maxTlStock) * 68;
                      return `${x},${y}`;
                    })
                    .join(" ")}
                />
              </>
            ) : (
              <text x="160" y="46" textAnchor="middle" className="fill-zinc-400 text-[10px] font-mono">
                Click +1 Day or Auto-Mitigate to trace divergence
              </text>
            )}
          </svg>
          <p className="sr-only">
            Day {metrics.current_day}: AI workflow {metrics.ai_stockout_events} stockouts and {metrics.ai_expired_units} expired units versus baseline {metrics.baseline_stockout_events} stockouts and {metrics.baseline_expired_units} expired units.
          </p>
        </div>

        <ChangeSummary
          title="Cumulative Savings"
          period={`Day 0 → ${metrics.current_day}`}
          changes={[
            {
              label: "Stockouts Avoided",
              change: `${Math.max(0, metrics.baseline_stockout_events - metrics.ai_stockout_events)} facility-day outages prevented`,
              tone: "good",
              direction: "up",
            },
            {
              label: "Waste Prevented",
              change: `${Math.max(0, metrics.baseline_expired_units - metrics.ai_expired_units)} expired units saved ($${Math.max(0, Math.round(metrics.baseline_waste_value - metrics.ai_waste_value)).toLocaleString()})`,
              tone: "good",
              direction: "down",
            },
          ]}
        />
      </SpotlightCard>
    </div>
  );
});
