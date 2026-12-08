import { memo, useState } from "react";
import { MapPin } from "@phosphor-icons/react";
import type { Facility, StockoutPrediction, TransferProposal } from "../types/supply";
import { StatusDot } from "./ui/boardui/StatusDot";
import SpotlightCard from "./ui/reactbits/SpotlightCard";
import { SkiperExpandStrip } from "./ui/skiper/SkiperExpandStrip";

interface FacilityNetworkMapProps {
  facilities: Facility[];
  predictions: StockoutPrediction[];
  transfers: TransferProposal[];
}

export const FacilityNetworkMap = memo(function FacilityNetworkMap({
  facilities,
  predictions,
  transfers,
}: FacilityNetworkMapProps) {
  const [activeId, setActiveId] = useState<string>(facilities[0]?.id ?? "");
  const facMap = new Map(facilities.map((f) => [f.id, f]));
  const selectedId = facilities.some((f) => f.id === activeId) ? activeId : facilities[0]?.id ?? "";

  const getFacilityHealth = (facId: string) => {
    const items = predictions.filter((p) => p.facility_id === facId);
    const hasCritical = items.some((p) => p.status === "critical");
    const hasStranded = items.some((p) => p.stranded_expiry_units > 0);
    return { hasCritical, hasStranded };
  };

  return (
    <div className="bezel-outer h-full">
      <SpotlightCard
        spotlightColor="rgba(45, 212, 191, 0.16)"
        intensity={0.11}
        borderGlow={0.3}
        className="h-full flex flex-col justify-between p-5 gap-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MapPin size={16} weight="light" className="text-teal-300" />
            <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
              Facility Topology & Buffer Health
            </h2>
          </div>
          <div className="flex items-center gap-3 text-[10px] text-zinc-400 whitespace-nowrap">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <StatusDot tone="coral" halo={false} /> At Risk
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <StatusDot tone="amber" halo={false} /> Expiry Surplus
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <StatusDot tone="green" halo={false} /> Balanced
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-[#0b0d13] overflow-hidden">
          <svg viewBox="0 0 100 50" className="w-full h-36" role="group" aria-label="Facility redistribution topology map">
            <defs>
              <pattern id="obs-grid" width="8" height="8" patternUnits="userSpaceOnUse">
                <path d="M 8 0 L 0 0 0 8" fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="0.25" />
              </pattern>
              <marker id="arrow-teal" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="3.2" markerHeight="3.2" orient="auto">
                <path d="M 0 0 L 6 3 L 0 6 z" fill="#2dd4bf" />
              </marker>
            </defs>
            <rect width="100" height="50" fill="url(#obs-grid)" />

            {transfers
              .filter((t) => t.status !== "dismissed")
              .slice(0, 6)
              .map((t, idx) => {
                const from = facMap.get(t.from_facility_id);
                const to = facMap.get(t.to_facility_id);
                if (!from || !to) return null;
                const x1 = from.map_x;
                const y1 = (from.map_y / 100) * 40 + 5;
                const x2 = to.map_x;
                const y2 = (to.map_y / 100) * 40 + 5;
                const cx = (x1 + x2) / 2;
                const cy = Math.max(4, Math.min(y1, y2) - 7 - (idx % 2) * 3);
                const isApproved = t.status === "approved";
                return (
                  <path
                    key={t.id}
                    d={`M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`}
                    fill="none"
                    stroke={isApproved ? "#34d399" : "#2dd4bf"}
                    strokeWidth={isApproved ? "0.65" : "0.5"}
                    strokeDasharray={isApproved ? undefined : "1.5 1.2"}
                    strokeOpacity="0.85"
                    markerEnd="url(#arrow-teal)"
                  />
                );
              })}

            {facilities.map((fac) => {
              const h = getFacilityHealth(fac.id);
              const x = fac.map_x;
              const y = (fac.map_y / 100) * 40 + 5;
              const color = h.hasCritical ? "#f87171" : h.hasStranded ? "#fbbf24" : "#34d399";
              const isSelected = fac.id === selectedId;
              return (
                <g
                  key={fac.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Select ${fac.name} (${fac.code})`}
                  aria-pressed={isSelected}
                  className="cursor-pointer focus-visible:outline-none"
                  onClick={() => setActiveId(fac.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActiveId(fac.id);
                    }
                  }}
                >
                  <circle
                    cx={x}
                    cy={y}
                    r={isSelected ? 4.2 : 3.0}
                    fill={color}
                    fillOpacity="0.16"
                    stroke={isSelected ? "#2dd4bf" : "none"}
                    strokeWidth="0.35"
                  />
                  <circle cx={x} cy={y} r="1.7" fill={color} stroke="#090a0e" strokeWidth="0.45" />
                  <text x={x} y={y - 3.2} textAnchor="middle" className="fill-zinc-200 text-[2.7px] font-mono font-semibold">
                    {fac.code}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Screen-reader topology twin (WCAG 1.1.1) */}
        <ul className="sr-only" aria-label="Facility supply network topology summary">
          {facilities.map((fac) => {
            const h = getFacilityHealth(fac.id);
            const state = h.hasCritical ? "at stockout risk" : h.hasStranded ? "holding expiring surplus" : "balanced";
            return (
              <li key={fac.id}>
                {fac.name} ({fac.code}): {state}
              </li>
            );
          })}
          {transfers
            .filter((t) => t.status !== "dismissed")
            .slice(0, 6)
            .map((t) => (
              <li key={t.id}>
                Route {t.from_facility_code} to {t.to_facility_code}: {t.units} units of {t.medicine_name} ({t.status})
              </li>
            ))}
        </ul>

        {/* Skiper UI Horizontal Expand Strip with BoardUI DashMeter */}
        <SkiperExpandStrip
          facilities={facilities}
          predictions={predictions}
          activeFacilityId={selectedId}
          onSelectFacility={setActiveId}
        />
      </SpotlightCard>
    </div>
  );
});
