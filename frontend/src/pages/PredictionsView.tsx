import { TrendUp, Warning } from "@phosphor-icons/react";
import type { DashboardSnapshot, StockoutPrediction } from "../types/supply";
import { DashMeter } from "../components/ui/boardui/DashMeter";
import { StatusDot } from "../components/ui/boardui/StatusDot";
import SpotlightCard from "../components/ui/reactbits/SpotlightCard";

interface PredictionsViewProps {
  snapshot: DashboardSnapshot;
  onInspectPrediction: (pred: StockoutPrediction) => void;
}

const ARCHETYPE_LABELS: Record<string, { label: string; cls: string }> = {
  DEMAND_SURGE: { label: "Demand Surge", cls: "border-rose-400/30 bg-rose-500/12 text-rose-200" },
  PANIC_HOARDING: { label: "Localized Drawdown Spike", cls: "border-amber-400/30 bg-amber-500/12 text-amber-200" },
  SUPPLY_DISRUPTION: { label: "Supply Disruption", cls: "border-rose-400/30 bg-rose-500/12 text-rose-200" },
  CHRONIC_EROSION: { label: "Chronic Erosion", cls: "border-amber-400/30 bg-amber-500/12 text-amber-200" },
  OVERSTOCK_EXPIRY: { label: "Expiry Overstock", cls: "border-amber-400/30 bg-amber-500/12 text-amber-200" },
  HEALTHY: { label: "Nominal", cls: "border-white/[0.08] bg-white/[0.04] text-zinc-300" },
};

export function PredictionsView({ snapshot, onInspectPrediction }: PredictionsViewProps) {
  return (
    <div className="space-y-4">
      <div className="bezel-outer">
        <div className="bezel-core p-5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-zinc-100">
            Stockout &amp; Expiry Forecasts
          </h2>
          <span className="font-mono text-xs px-3 py-1.5 rounded-full border border-white/[0.1] bg-[#0b0d13] text-teal-300">
            {snapshot.config.safety_buffer_days}d Horizon · 200 Paths
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {snapshot.predictions.map((p) => {
          const isCritical = p.status === "critical";
          const isWarn = p.status === "warning";
          const maxStock = Math.max(20, p.current_stock, ...p.forecast_series.map((s) => s.upper_bound));
          const arch = ARCHETYPE_LABELS[p.shortage_archetype] ?? ARCHETYPE_LABELS.HEALTHY;

          return (
            <div key={`${p.facility_id}-${p.medicine_id}`} className="bezel-outer">
              <SpotlightCard
                role="button"
                tabIndex={0}
                aria-label={`Inspect lots for ${p.medicine_name} at ${p.facility_code}`}
                onClick={() => onInspectPrediction(p)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onInspectPrediction(p);
                  }
                }}
                spotlightColor={isCritical ? "rgba(248, 113, 113, 0.2)" : "rgba(45, 212, 191, 0.18)"}
                intensity={0.13}
                className="h-full p-5 cursor-pointer flex flex-col justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-teal-300">
                        <StatusDot tone={isCritical ? "coral" : isWarn ? "amber" : "green"} halo={false} />
                        {p.facility_code} • Domino {Math.round(p.domino_risk_score)}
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

                  {/* Fingerprint & CUSUM tags */}
                  <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${arch.cls}`}>
                      {arch.label}
                    </span>
                    {p.cusum_anomaly && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono border border-amber-400/35 bg-amber-500/15 text-amber-200">
                        CUSUM Drift ({p.cusum_score}σ)
                      </span>
                    )}
                  </div>

                  <svg
                    viewBox="0 0 220 64"
                    className="w-full h-14 mt-2.5"
                    role="img"
                    aria-label={`14-day projected depletion curve for ${p.medicine_name} at ${p.facility_code}`}
                  >
                    <polyline
                      fill="none"
                      stroke="rgba(255,255,255,0.12)"
                      strokeWidth="1"
                      strokeDasharray="3 3"
                      points={`0,${56 - Math.min(50, (p.forecast_series[0]?.safety_threshold / maxStock) * 50)} 220,${56 - Math.min(50, (p.forecast_series[0]?.safety_threshold / maxStock) * 50)}`}
                    />
                    <polyline
                      fill="none"
                      stroke={isCritical ? "#f87171" : isWarn ? "#fbbf24" : "#2dd4bf"}
                      strokeWidth="2.1"
                      points={p.forecast_series
                        .map((pt, i) => {
                          const x = (i / Math.max(1, p.forecast_series.length - 1)) * 210 + 5;
                          const y = 56 - (pt.projected_stock / maxStock) * 48;
                          return `${x},${y}`;
                        })
                        .join(" ")}
                    />
                  </svg>
                </div>

                <DashMeter
                  label="7-Day Monte Carlo Stockout Prob."
                  value={p.mc_prob_7d}
                  maxValue={100}
                  valueLabel={`${p.mc_prob_7d}%`}
                  tone={isCritical ? "coral" : isWarn ? "amber" : "teal"}
                  height={12}
                />

                <div className="pt-2.5 border-t border-white/[0.07] grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <p className="text-zinc-400">P10/P50/P90</p>
                    <p className="font-mono font-semibold text-zinc-100">
                      {p.p10_days ?? "—"} / {p.p50_days ?? "—"} / {p.p90_days ?? "—"}d
                    </p>
                  </div>
                  <div>
                    <p className="text-zinc-400">Burn / P80</p>
                    <p className="font-mono text-zinc-200 inline-flex items-center gap-1">
                      {p.daily_burn_rate}/{p.p80_daily_burn}
                      <TrendUp size={11} weight="light" className="text-teal-300" aria-hidden="true" />
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-zinc-400">Stranded</p>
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
