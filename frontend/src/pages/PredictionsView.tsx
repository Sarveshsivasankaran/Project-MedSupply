import { TrendUp, Warning } from "@phosphor-icons/react";
import type { DashboardSnapshot, StockoutPrediction } from "../types/supply";
import { DashMeter } from "../components/ui/boardui/DashMeter";
import { StatusDot } from "../components/ui/boardui/StatusDot";
import SpotlightCard from "../components/ui/reactbits/SpotlightCard";

interface PredictionsViewProps {
  snapshot: DashboardSnapshot;
  onInspectPrediction: (pred: StockoutPrediction) => void;
}

export function PredictionsView({ snapshot, onInspectPrediction }: PredictionsViewProps) {
  return (
    <div className="space-y-4">
      <div className="bezel-outer">
        <div className="bezel-core p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Predictive Stockout & Demand Intelligence</h2>
            <p className="text-xs text-zinc-400">
              Holt-Winters double exponential smoothing with 90% confidence intervals across every facility-medicine pair.
            </p>
          </div>
          <span className="font-mono text-xs px-3 py-1.5 rounded-full border border-white/[0.1] bg-[#0b0d13] text-teal-300">
            Safety Horizon: {snapshot.config.safety_buffer_days}d
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {snapshot.predictions.map((p) => {
          const isCritical = p.status === "critical";
          const isWarn = p.status === "warning";
          const maxStock = Math.max(20, p.current_stock, ...p.forecast_series.map((s) => s.upper_bound));

          return (
            <div key={`${p.facility_id}-${p.medicine_id}`} className="bezel-outer">
              <SpotlightCard
                onClick={() => onInspectPrediction(p)}
                spotlightColor={isCritical ? "rgba(248, 113, 113, 0.2)" : "rgba(45, 212, 191, 0.18)"}
                intensity={0.13}
                className="h-full p-5 cursor-pointer flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-teal-300">
                        <StatusDot tone={isCritical ? "coral" : isWarn ? "amber" : "green"} halo={false} />
                        {p.facility_code}
                      </span>
                      <h3 className="text-sm font-semibold text-zinc-100 mt-0.5">{p.medicine_name}</h3>
                      <p className="text-[11px] text-zinc-400">{p.facility_name}</p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-medium border ${
                        isCritical
                          ? "bg-rose-500/15 text-rose-300 border-rose-400/30"
                          : isWarn
                          ? "bg-amber-500/15 text-amber-300 border-amber-400/30"
                          : "bg-emerald-500/15 text-emerald-300 border-emerald-400/30"
                      }`}
                    >
                      {p.days_to_stockout}d left
                    </span>
                  </div>

                  <svg viewBox="0 0 220 68" className="w-full h-16 mt-3">
                    <polyline
                      fill="none"
                      stroke="rgba(255,255,255,0.12)"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                      points={`0,${60 - Math.min(54, (p.forecast_series[0]?.safety_threshold / maxStock) * 54)} 220,${60 - Math.min(54, (p.forecast_series[0]?.safety_threshold / maxStock) * 54)}`}
                    />
                    <polyline
                      fill="none"
                      stroke={isCritical ? "#f87171" : isWarn ? "#fbbf24" : "#2dd4bf"}
                      strokeWidth="2.1"
                      points={p.forecast_series
                        .map((pt, i) => {
                          const x = (i / Math.max(1, p.forecast_series.length - 1)) * 210 + 5;
                          const y = 60 - (pt.projected_stock / maxStock) * 52;
                          return `${x},${y}`;
                        })
                        .join(" ")}
                    />
                  </svg>
                </div>

                <DashMeter
                  label="Stockout Probability"
                  value={p.stockout_risk_pct}
                  maxValue={100}
                  valueLabel={`${p.stockout_risk_pct}%`}
                  tone={isCritical ? "coral" : isWarn ? "amber" : "teal"}
                  height={12}
                />

                <div className="pt-2.5 border-t border-white/[0.07] grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <p className="text-zinc-500">On Hand</p>
                    <p className="font-mono font-semibold text-zinc-100">{p.current_stock}u</p>
                  </div>
                  <div>
                    <p className="text-zinc-500">Burn Rate</p>
                    <p className="font-mono text-zinc-200 inline-flex items-center gap-1">
                      {p.daily_burn_rate}/d
                      <TrendUp size={11} weight="light" className="text-teal-300" />
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-zinc-500">Stranded</p>
                    <p className="font-mono text-amber-300 inline-flex items-center gap-1">
                      {p.stranded_expiry_units > 0 && <Warning size={11} weight="light" />}
                      {p.stranded_expiry_units}u
                    </p>
                  </div>
                </div>
              </SpotlightCard>
            </div>
          );
        })}
      </div>
    </div>
  );
}
