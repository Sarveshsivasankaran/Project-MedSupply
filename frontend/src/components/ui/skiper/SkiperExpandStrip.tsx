import { AnimatePresence, motion } from "motion/react";
import { Snowflake, Warning } from "@phosphor-icons/react";
import { useState } from "react";
import type { Facility, StockoutPrediction } from "../../../types/supply";
import { cx } from "../../../utils/cx";
import { DashMeter } from "../boardui/DashMeter";
import { StatusDot } from "../boardui/StatusDot";

interface SkiperExpandStripProps {
  facilities: Facility[];
  predictions: StockoutPrediction[];
  activeFacilityId: string;
  onSelectFacility: (facilityId: string) => void;
}

/**
 * Adapted from Skiper UI skiper52 (HoverExpand_001) for horizontal Facility Telemetry exploration.
 */
export function SkiperExpandStrip({
  facilities,
  predictions,
  activeFacilityId,
  onSelectFacility,
}: SkiperExpandStripProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const expandedId = hoveredId ?? activeFacilityId ?? facilities[0]?.id;

  return (
    <div className="flex flex-col sm:flex-row gap-2 w-full">
      {facilities.map((fac) => {
        const items = predictions.filter((p) => p.facility_id === fac.id);
        const totalUnits = items.reduce((s, p) => s + p.current_stock, 0);
        const minDays = items.length ? Math.min(...items.map((p) => p.days_to_stockout)) : 99;
        const criticalItem = items.find((p) => p.status === "critical");
        const hasStranded = items.some((p) => p.stranded_expiry_units > 0);
        const maxDomino = items.length ? Math.max(...items.map((p) => p.domino_risk_score ?? 0)) : 0;
        const dominoTier = items.find((p) => (p.domino_risk_score ?? 0) === maxDomino)?.domino_tier ?? "Isolated";
        const isExpanded = expandedId === fac.id;
        const tone = criticalItem ? "coral" : hasStranded ? "amber" : "green";

        return (
          <motion.button
            key={fac.id}
            type="button"
            layout
            onClick={() => onSelectFacility(fac.id)}
            onHoverStart={() => setHoveredId(fac.id)}
            onHoverEnd={() => setHoveredId(null)}
            transition={{ type: "spring", stiffness: 260, damping: 28 }}
            className={cx(
              "relative text-left rounded-2xl border p-3.5 overflow-hidden cursor-pointer transition-colors",
              "min-h-[118px] flex flex-col justify-between",
              isExpanded
                ? "sm:flex-[2.4] bg-[#181c26] border-white/[0.14]"
                : "sm:flex-1 bg-[#11141c] border-white/[0.06] hover:border-white/[0.12]"
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <StatusDot tone={tone} pulse={Boolean(criticalItem)} />
                <span className="font-mono text-xs font-bold text-zinc-100 truncate">{fac.code}</span>
              </div>
              {fac.cold_chain_capable && (
                <Snowflake size={13} weight="light" className="text-teal-300 shrink-0" />
              )}
            </div>

            <AnimatePresence mode="wait">
              {isExpanded ? (
                <motion.div
                  key="expanded"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="mt-2 space-y-2"
                >
                  <div>
                    <p className="text-xs font-semibold text-white truncate">{fac.name}</p>
                    <p className="text-[11px] text-zinc-400">
                      {fac.facility_type} • <span className="font-mono text-zinc-200">{totalUnits}u</span> •{" "}
                      <span className="font-mono text-teal-300">Domino {Math.round(maxDomino)} ({dominoTier})</span>
                    </p>
                  </div>
                  <DashMeter
                    label={criticalItem ? `Lowest: ${criticalItem.medicine_name.split("(")[0].trim()}` : "Min Runway"}
                    value={Math.min(21, minDays)}
                    maxValue={21}
                    valueLabel={`${minDays}d`}
                    tone={criticalItem ? "coral" : "teal"}
                    height={10}
                  />
                </motion.div>
              ) : (
                <motion.div
                  key="compact"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="mt-3"
                >
                  <p className="font-mono text-sm font-bold text-zinc-200">{totalUnits}u</p>
                  <p className="font-mono text-[11px] text-zinc-400 inline-flex items-center gap-1 mt-0.5">
                    {criticalItem && <Warning size={11} className="text-rose-400" />}
                    {minDays}d min
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.button>
        );
      })}
    </div>
  );
}
