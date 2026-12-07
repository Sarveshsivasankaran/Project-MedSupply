import { useMemo, useState } from "react";
import { TrendingDown } from "lucide-react";
import type { Facility, StockoutPrediction } from "../types/supply";

interface StockoutForecastChartProps {
  predictions: StockoutPrediction[];
  facilities: Facility[];
}

const SERIES_COLORS = ["#f43f5e", "#38bdf8", "#a78bfa"];

export function StockoutForecastChart({ predictions, facilities }: StockoutForecastChartProps) {
  const [selectedFacility, setSelectedFacility] = useState<string>("all");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const displayed = useMemo(() => {
    const pool =
      selectedFacility === "all"
        ? predictions
        : predictions.filter((p) => p.facility_id === selectedFacility);
    // Pick up to 3 most informative series (most urgent + two others for contrast)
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
      100,
      ...displayed.flatMap((p) => p.forecast_series.map((pt) => pt.projected_stock))
    );
    return Math.ceil(peak / 25) * 25;
  }, [displayed]);

  const W = 440;
  const H = 205;
  const PAD = { top: 20, right: 18, bottom: 28, left: 36 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const xPos = (day: number) => PAD.left + (day / 14) * plotW;
  const yPos = (val: number) => PAD.top + plotH - (Math.min(maxStock, Math.max(0, val)) / maxStock) * plotH;

  const leadRiskPred = displayed[0];
  const criticalPoint = useMemo(() => {
    if (!leadRiskPred || leadRiskPred.days_to_stockout > 14) return null;
    const d = Math.min(13.5, Math.max(1.2, leadRiskPred.days_to_stockout));
    return {
      x: xPos(d),
      y: yPos(0),
      days: leadRiskPred.days_to_stockout,
      label: `${leadRiskPred.facility_code} • ${leadRiskPred.medicine_name.split("(")[0].trim()}`,
    };
  }, [leadRiskPred, maxStock]);

  const xTicks = [0, 3, 7, 14];
  const yTicks = [0, Math.round(maxStock * 0.25), Math.round(maxStock * 0.5), Math.round(maxStock * 0.75), maxStock];

  return (
    <div className="glass-panel rounded-2xl p-4 flex flex-col justify-between">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <TrendingDown className="h-4 w-4 text-sky-400" strokeWidth={1.75} />
          <h2 className="text-sm font-bold text-white">Predictive Stockout Forecast</h2>
        </div>
        <select
          aria-label="Filter forecast by facility"
          value={selectedFacility}
          onChange={(e) => setSelectedFacility(e.target.value)}
          className="rounded-lg bg-slate-950/80 border border-sky-400/20 px-2.5 py-1 text-[11px] font-medium text-slate-200"
        >
          <option value="all">Critical Network Watch</option>
          {facilities.map((f) => (
            <option key={f.id} value={f.id}>
              {f.code}
            </option>
          ))}
        </select>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-3 mb-2 text-[11px]">
        {displayed.map((p, idx) => (
          <div key={`${p.facility_id}-${p.medicine_id}`} className="flex items-center gap-1.5 text-slate-300">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }} />
            <span className="truncate max-w-[130px]">
              {p.medicine_name.split("(")[0].trim()} ({p.facility_code})
            </span>
          </div>
        ))}
      </div>

      <div className="relative w-full">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible" role="img" aria-label="14-day stockout depletion chart">
          {/* Grid lines */}
          {yTicks.map((t) => {
            const y = yPos(t);
            return (
              <g key={t}>
                <line x1={PAD.left} y1={y} x2={W - PAD.right} y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray="3 3" />
                <text x={PAD.left - 8} y={y + 3} textAnchor="end" className="fill-slate-400 text-[9px] font-mono">
                  {t}
                </text>
              </g>
            );
          })}

          {xTicks.map((d) => (
            <text key={d} x={xPos(d)} y={H - 8} textAnchor="middle" className="fill-slate-400 text-[9px] font-medium">
              {d === 0 ? "Today" : `${d} Days`}
            </text>
          ))}

          {/* Series paths */}
          {displayed.map((pred, idx) => {
            const color = SERIES_COLORS[idx % SERIES_COLORS.length];
            const pts = pred.forecast_series.map((pt) => `${xPos(pt.day)},${yPos(pt.projected_stock)}`).join(" ");
            return (
              <g key={`${pred.facility_id}-${pred.medicine_id}`}>
                <polyline
                  fill="none"
                  stroke={color}
                  strokeWidth={idx === 0 ? 2.6 : 2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={pts}
                />
                {pred.forecast_series.map((pt, pIdx) => (
                  <circle
                    key={pt.day}
                    cx={xPos(pt.day)}
                    cy={yPos(pt.projected_stock)}
                    r={hoverIdx === pIdx ? 4.2 : 2.6}
                    fill={color}
                    className="cursor-pointer transition-all"
                    onMouseEnter={() => setHoverIdx(pIdx)}
                    onMouseLeave={() => setHoverIdx(null)}
                  />
                ))}
              </g>
            );
          })}

          {/* Stockout Risk Callout Bubble matching mockup */}
          {criticalPoint && (
            <g transform={`translate(${Math.min(W - 128, Math.max(PAD.left + 8, criticalPoint.x - 45))}, ${Math.max(12, criticalPoint.y - 58)})`}>
              <rect width="116" height="36" rx="8" fill="#be123c" stroke="#fda4af" strokeOpacity="0.45" strokeWidth="1" />
              <text x="58" y="15" textAnchor="middle" className="fill-white text-[9.5px] font-bold">
                Stockout Risk
              </text>
              <text x="58" y="28" textAnchor="middle" className="fill-rose-100 text-[9.5px] font-mono font-semibold">
                in {criticalPoint.days} Days
              </text>
              <circle cx="45" cy="54" r="4.5" fill="#fb7185" stroke="#ffffff" strokeWidth="1.5" />
            </g>
          )}
        </svg>

        {hoverIdx !== null && displayed[0]?.forecast_series[hoverIdx] && (
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/85 border border-sky-400/20 px-2.5 py-1.5 text-[11px]">
            <span className="font-semibold text-sky-300">
              {displayed[0].forecast_series[hoverIdx].label} Projection:
            </span>
            <div className="flex flex-wrap gap-3 font-mono text-slate-200">
              {displayed.map((p, i) => (
                <span key={p.medicine_id + p.facility_id} style={{ color: SERIES_COLORS[i] }}>
                  {p.medicine_name.split("(")[0].trim()}: {p.forecast_series[hoverIdx]?.projected_stock ?? 0}u
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
