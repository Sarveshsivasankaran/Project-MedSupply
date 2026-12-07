import { useState } from "react";
import { MapPin, Snowflake } from "lucide-react";
import type { Facility, StockoutPrediction, TransferProposal } from "../types/supply";

interface FacilityNetworkMapProps {
  facilities: Facility[];
  predictions: StockoutPrediction[];
  transfers: TransferProposal[];
  onSelectFacility?: (facilityId: string) => void;
}

export function FacilityNetworkMap({
  facilities,
  predictions,
  transfers,
  onSelectFacility,
}: FacilityNetworkMapProps) {
  const [activeId, setActiveId] = useState<string | null>(facilities[0]?.id ?? null);
  const facMap = new Map(facilities.map((f) => [f.id, f]));

  const getFacilityHealth = (facId: string) => {
    const items = predictions.filter((p) => p.facility_id === facId);
    const totalUnits = items.reduce((s, p) => s + p.current_stock, 0);
    const hasCritical = items.some((p) => p.status === "critical");
    const hasStranded = items.some((p) => p.stranded_expiry_units > 0);
    const minDays = items.length ? Math.min(...items.map((p) => p.days_to_stockout)) : 99;
    return { items, totalUnits, hasCritical, hasStranded, minDays };
  };

  const activeFac = facilities.find((f) => f.id === activeId) ?? facilities[0];
  const activeHealth = activeFac ? getFacilityHealth(activeFac.id) : null;

  return (
    <div className="glass-panel rounded-2xl p-4 flex flex-col justify-between">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-sky-400" strokeWidth={1.75} />
          <h2 className="text-sm font-bold text-white">Facility Inventory Overview</h2>
        </div>
        <div className="flex items-center gap-2.5 text-[10px] text-slate-300 whitespace-nowrap">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="h-2 w-2 rounded-full bg-rose-400" /> At Risk
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> Surplus
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="h-2 w-2 rounded-full bg-sky-400" /> Balanced
          </span>
        </div>
      </div>

      {/* Interactive Network Topology SVG */}
      <div className="relative rounded-xl border border-sky-400/15 bg-[#040b19]/90 overflow-hidden">
        <svg viewBox="0 0 100 62" className="w-full h-44 sm:h-48" role="img" aria-label="Facility redistribution network map">
          <defs>
            <pattern id="med-grid" width="8" height="8" patternUnits="userSpaceOnUse">
              <path d="M 8 0 L 0 0 0 8" fill="none" stroke="rgba(56,189,248,0.07)" strokeWidth="0.25" />
            </pattern>
            <marker id="arrow-cyan" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="3.5" markerHeight="3.5" orient="auto">
              <path d="M 0 0 L 6 3 L 0 6 z" fill="#38bdf8" />
            </marker>
          </defs>
          <rect width="100" height="62" fill="url(#med-grid)" />

          {/* Transfer Arcs */}
          {transfers
            .filter((t) => t.status !== "dismissed")
            .slice(0, 6)
            .map((t, idx) => {
              const from = facMap.get(t.from_facility_id);
              const to = facMap.get(t.to_facility_id);
              if (!from || !to) return null;
              const x1 = from.map_x;
              const y1 = (from.map_y / 100) * 54 + 4;
              const x2 = to.map_x;
              const y2 = (to.map_y / 100) * 54 + 4;
              const cx = (x1 + x2) / 2;
              const cy = Math.min(y1, y2) - 8 - (idx % 2) * 4;
              const isApproved = t.status === "approved";
              return (
                <g key={t.id}>
                  <path
                    d={`M ${x1} ${y1} Q ${cx} ${Math.max(4, cy)} ${x2} ${y2}`}
                    fill="none"
                    stroke={isApproved ? "#10b981" : "#38bdf8"}
                    strokeWidth={isApproved ? "0.7" : "0.55"}
                    strokeDasharray={isApproved ? undefined : "1.5 1.2"}
                    strokeOpacity="0.85"
                    markerEnd="url(#arrow-cyan)"
                  />
                </g>
              );
            })}

          {/* Facility Nodes */}
          {facilities.map((fac) => {
            const h = getFacilityHealth(fac.id);
            const x = fac.map_x;
            const y = (fac.map_y / 100) * 54 + 4;
            const color = h.hasCritical ? "#fb7185" : h.hasStranded ? "#34d399" : "#38bdf8";
            const isSelected = fac.id === activeFac?.id;
            return (
              <g
                key={fac.id}
                className="cursor-pointer"
                onClick={() => {
                  setActiveId(fac.id);
                  onSelectFacility?.(fac.id);
                }}
              >
                <circle cx={x} cy={y} r={isSelected ? 4.4 : 3.2} fill={color} fillOpacity="0.18" />
                <circle cx={x} cy={y} r="1.8" fill={color} stroke="#060d1f" strokeWidth="0.5" />
                <text
                  x={x}
                  y={y - 3.6}
                  textAnchor="middle"
                  className="fill-slate-100 text-[2.8px] font-mono font-bold"
                >
                  {fac.code}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Floating callout badges matching mockup */}
        {activeFac && activeHealth && (
          <div className="border-t border-sky-400/15 bg-slate-950/80 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <span className="truncate">{activeFac.name}</span>
                {activeFac.cold_chain_capable && (
                  <Snowflake className="h-3 w-3 shrink-0 text-sky-300" strokeWidth={1.75} aria-label="Cold chain verified" />
                )}
              </div>
              <p className="text-[10px] text-slate-400">
                {activeFac.facility_type} • Min buffer: <span className="font-mono text-slate-200">{activeHealth.minDays}d</span>
              </p>
            </div>
            <div className="flex items-center gap-2 font-mono">
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                  activeHealth.hasCritical
                    ? "bg-rose-500/15 text-rose-300 border-rose-400/35"
                    : activeHealth.hasStranded
                    ? "bg-emerald-500/15 text-emerald-300 border-emerald-400/35"
                    : "bg-sky-500/15 text-sky-300 border-sky-400/35"
                }`}
              >
                {activeHealth.hasCritical ? "At Risk" : activeHealth.hasStranded ? "Surplus" : "Healthy"} ({activeHealth.totalUnits}u)
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
