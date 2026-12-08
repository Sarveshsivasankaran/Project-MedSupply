import { memo, useMemo, useState } from "react";
import { TrendDown } from "@phosphor-icons/react";
import type { Facility, StockoutPrediction } from "../types/supply";
import SpotlightCard from "./ui/reactbits/SpotlightCard";

interface StockoutForecastChartProps {
  predictions: StockoutPrediction[];
  facilities: Facility[];
}

const SERIES_COLORS = ["#f87171", "#2dd4bf", "#a1a1aa"];

export const StockoutForecastChart = memo(function StockoutForecastChart({
  predictions,
  facilities,
}: StockoutForecastChartProps) {
  const [selectedFacility, setSelectedFacility] = useState<string>("all");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const displayed = useMemo(() => {
    const pool =
      selectedFacility === "all"
        ? predictions
        : predictions.filter((p) => p.facility_id === selectedFacility);
    const sorted = [...pool].sort((a, b) => a.days_to_stockout - b.days_to_stockout);
    const picked: StockoutPrediction[] = [];
    const seenMeds = new Set<string>();
    for (const p of sorted) {
      if (selectedFacility === "all" && seenMeds.has(p.medicine_id)) continue;
      picked.push(p);
      seenMeds.add(p.medicine_id);
      if (picked.length === 3) break;
    }
    return picked;
  }, [predictions, selectedFacility]);

  const maxStock = useMemo(() => {
    const peak = Math.max(
      25,
      ...displayed.flatMap((p) => p.forecast_series.map((pt) => pt.projected_stock))
    );
    return Math.ceil(peak / 25) * 25;
  }, [displayed]);

  const W = 540;
  const H = 225;
  const PAD = { top: 24, right: 18, bottom: 28, left: 38 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const xPos = (day: number) => PAD.left + (day / 14) * plotW;
  const yPos = (val: number) => PAD.top + plotH - (Math.min(maxStock, Math.max(0, val)) / maxStock) * plotH;

  const leadRiskPred = displayed[0];
  const criticalPoint =
    !leadRiskPred || leadRiskPred.days_to_stockout > 14
      ? null
      : (() => {
          const d = Math.min(13.2, Math.max(1.2, leadRiskPred.days_to_stockout));
          return {
            x: PAD.left + (d / 14) * plotW,
            y: PAD.top + plotH,
            days: leadRiskPred.days_to_stockout,
          };
        })();

  const xTicks = [0, 3, 7, 10, 14];
  const yTicks = [0, Math.round(maxStock * 0.25), Math.round(maxStock * 0.5), Math.round(maxStock * 0.75), maxStock];

  return (
    <div className="bezel-outer h-full">
      <SpotlightCard
        spotlightColor="rgba(45, 212, 191, 0.22)"
        intensity={0.14}
        borderGlow={0.35}
        className="h-full flex flex-col justify-between p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <TrendDown size={16} weight="light" className="text-teal-300" />
            <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
              Predictive Stockout Trajectory
            </h2>
          </div>
          <select
            aria-label="Filter forecast by facility"
            value={selectedFacility}
            onChange={(e) => setSelectedFacility(e.target.value)}
            className="rounded-lg bg-[#0b0d13] border border-white/[0.09] px-2.5 py-1 text-[11px] font-medium text-zinc-200"
          >
            <option value="all">Critical Network Watch</option>
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.code}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-4 mb-2 text-[11px]">
          {displayed.map((p, idx) => (
            <div key={`${p.facility_id}-${p.medicine_id}`} className="flex items-center gap-1.5 text-zinc-300">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }} />
              <span className="truncate max-w-[160px]">
                {p.medicine_name.split("(")[0].trim()} <span className="font-mono text-zinc-400">({p.facility_code})</span>
              </span>
            </div>
          ))}
        </div>

        <div className="relative w-full">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible" role="img" aria-label="14-day stockout depletion chart">
            {/* 90% CI envelope for lead series */}
            {leadRiskPred && (
              <polygon
                fill="rgba(248, 113, 113, 0.08)"
                points={[
                  ...leadRiskPred.forecast_series.map((pt) => `${xPos(pt.day)},${yPos(pt.upper_bound)}`),
                  ...[...leadRiskPred.forecast_series].reverse().map((pt) => `${xPos(pt.day)},${yPos(pt.lower_bound)}`),
                ].join(" ")}
              />
            )}

            {yTicks.map((t) => {
              const y = yPos(t);
              return (
                <g key={t}>
                  <line x1={PAD.left} y1={y} x2={W - PAD.right} y2={y} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
                  <text x={PAD.left - 8} y={y + 3} textAnchor="end" className="fill-zinc-400 text-[9px] font-mono">
                    {t}
                  </text>
                </g>
              );
            })}

            {xTicks.map((d) => (
              <text key={d} x={xPos(d)} y={H - 8} textAnchor="middle" className="fill-zinc-400 text-[9px] font-mono">
                {d === 0 ? "Today" : `${d}d`}
              </text>
            ))}

            {displayed.map((pred, idx) => {
              const color = SERIES_COLORS[idx % SERIES_COLORS.length];
              const pts = pred.forecast_series.map((pt) => `${xPos(pt.day)},${yPos(pt.projected_stock)}`).join(" ");
              return (
                <g key={`${pred.facility_id}-${pred.medicine_id}`}>
                  <polyline
                    fill="none"
                    stroke={color}
                    strokeWidth={idx === 0 ? 2.4 : 1.75}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={pts}
                  />
                  {pred.forecast_series.map((pt, pIdx) => (
                    <circle
                      key={pt.day}
                      cx={xPos(pt.day)}
                      cy={yPos(pt.projected_stock)}
                      r={hoverIdx === pIdx ? 4.4 : 2.6}
                      fill={color}
                      role="button"
                      tabIndex={0}
                      aria-label={`${pred.medicine_name.split("(")[0].trim()} ${pt.label}: ${pt.projected_stock} units`}
                      className="cursor-pointer transition-all focus-visible:outline-none focus-visible:stroke-white"
                      onMouseEnter={() => setHoverIdx(pIdx)}
                      onMouseLeave={() => setHoverIdx(null)}
                      onFocus={() => setHoverIdx(pIdx)}
                      onBlur={() => setHoverIdx(null)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setHoverIdx((prev) => (prev === pIdx ? null : pIdx));
                        } else if (e.key === "Escape") {
                          setHoverIdx(null);
                        }
                      }}
                    />
                  ))}
                </g>
              );
            })}

            {criticalPoint && (
              <g transform={`translate(${Math.min(W - 144, Math.max(PAD.left + 8, criticalPoint.x - 45))}, ${Math.max(10, criticalPoint.y - 58)})`}>
                <rect width="136" height="40" rx="10" fill="#1f1215" stroke="rgba(248,113,113,0.45)" strokeWidth="1" />
                <text x="68" y="15" textAnchor="middle" className="fill-rose-200 text-[9px] font-semibold">
                  Stockout in {criticalPoint.days}d • MC {leadRiskPred?.mc_prob_7d ?? 90}%
                </text>
                <text x="68" y="29" textAnchor="middle" className="fill-rose-300 text-[8.5px] font-mono">
                  P10/P50/P90: {leadRiskPred?.p10_days ?? "-"} / {leadRiskPred?.p50_days ?? "-"} / {leadRiskPred?.p90_days ?? "-"}d
                </text>
                <circle cx="45" cy="58" r="4" fill="#f87171" stroke="#090a0e" strokeWidth="1.5" />
              </g>
            )}
          </svg>

          {hoverIdx !== null && displayed[0]?.forecast_series[hoverIdx] && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0b0d13] border border-white/[0.08] px-3 py-1.5 text-[11px]">
              <span className="font-mono font-medium text-teal-300">
                {displayed[0].forecast_series[hoverIdx].label}
              </span>
              <div className="flex flex-wrap gap-3 font-mono text-zinc-200">
                {displayed.map((p, i) => (
                  <span key={p.medicine_id + p.facility_id} style={{ color: SERIES_COLORS[i] }}>
                    {p.medicine_name.split("(")[0].trim()}: {p.forecast_series[hoverIdx]?.projected_stock ?? 0}u
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
        <ul className="sr-only" aria-label="14-day stockout forecast summary">
          {displayed.map((p) => (
            <li key={`sr-${p.facility_id}-${p.medicine_id}`}>
              {p.medicine_name} at {p.facility_code}: {p.current_stock} units on hand, {p.days_to_stockout} days until stockout, 7-day Monte Carlo risk {p.mc_prob_7d}%
            </li>
          ))}
        </ul>
      </SpotlightCard>
    </div>
  );
});
