import { Activity, AlertTriangle, TrendingUp } from "lucide-react";
import type { DashboardSnapshot, StockoutPrediction } from "../types/supply";

interface PredictionsViewProps {
  snapshot: DashboardSnapshot;
  onInspectPrediction: (pred: StockoutPrediction) => void;
}

export function PredictionsView({ snapshot, onInspectPrediction }: PredictionsViewProps) {
  return (
    <div className="space-y-4">
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">Predictive Stockout & Demand Intelligence</h2>
          <p className="text-xs text-slate-400">
            Holt-Winters double exponential smoothing with 90% confidence intervals across every facility-medicine pair.
          </p>
        </div>
        <span className="font-mono text-xs px-3 py-1.5 rounded-xl border border-sky-400/25 bg-sky-500/10 text-sky-200">
          Safety Buffer Target: {snapshot.config.safety_buffer_days} days
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {snapshot.predictions.map((p) => {
          const isCritical = p.status === "critical";
          const isWarn = p.status === "warning";
          const maxStock = Math.max(20, p.current_stock, ...p.forecast_series.map((s) => s.upper_bound));

          return (
            <div
              key={`${p.facility_id}-${p.medicine_id}`}
              onClick={() => onInspectPrediction(p)}
              className={`glass-panel glass-panel-hover rounded-2xl p-4 cursor-pointer flex flex-col justify-between ${
                isCritical ? "border-rose-400/40" : isWarn ? "border-amber-400/30" : ""
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-[11px] font-semibold text-sky-300">{p.facility_code}</span>
                    <h3 className="text-sm font-bold text-white mt-0.5">{p.medicine_name}</h3>
                    <p className="text-[11px] text-slate-400">{p.facility_name}</p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border ${
                      isCritical
                        ? "bg-rose-500/20 text-rose-300 border-rose-400/35"
                        : isWarn
                        ? "bg-amber-500/20 text-amber-300 border-amber-400/35"
                        : "bg-emerald-500/20 text-emerald-300 border-emerald-400/35"
                    }`}
                  >
                    {p.days_to_stockout}d left
                  </span>
                </div>

                {/* Mini 14-day sparkline with CI band */}
                <svg viewBox="0 0 220 68" className="w-full h-16 mt-3">
                  <polyline
                    fill="none"
                    stroke="rgba(148,163,184,0.25)"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                    points={`0,${60 - Math.min(54, (p.forecast_series[0]?.safety_threshold / maxStock) * 54)} 220,${60 - Math.min(54, (p.forecast_series[0]?.safety_threshold / maxStock) * 54)}`}
                  />
                  <polyline
                    fill="none"
                    stroke={isCritical ? "#fb7185" : isWarn ? "#fbbf24" : "#38bdf8"}
                    strokeWidth="2.2"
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

              <div className="mt-2 pt-3 border-t border-slate-800/80 grid grid-cols-3 gap-2 text-[11px]">
                <div>
                  <p className="text-slate-400">On Hand</p>
                  <p className="font-mono font-bold text-white">{p.current_stock} u</p>
                </div>
                <div>
                  <p className="text-slate-400">Burn / Trend</p>
                  <p className="font-mono font-semibold text-slate-200 inline-flex items-center gap-1">
                    {p.daily_burn_rate}/d
                    <TrendingUp className="h-3 w-3 text-sky-400" />
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-slate-400">Stockout Risk</p>
                  <p className={`font-mono font-bold inline-flex items-center gap-1 ${isCritical ? "text-rose-300" : "text-slate-200"}`}>
                    {isCritical ? <AlertTriangle className="h-3 w-3" /> : <Activity className="h-3 w-3 text-emerald-400" />}
                    {p.stockout_risk_pct}%
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
