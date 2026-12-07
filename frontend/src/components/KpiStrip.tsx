import { motion } from "framer-motion";
import { AlertTriangle, ArrowLeftRight, Clock, Pill } from "lucide-react";
import type { ImpactSummary, NavTab } from "../types/supply";

interface KpiStripProps {
  impact: ImpactSummary;
  onNavigate: (tab: NavTab) => void;
}

export function KpiStrip({ impact, onNavigate }: KpiStripProps) {
  const cards = [
    {
      label: "Total Medicines Tracked",
      sub: `${impact.total_facilities} healthcare facilities`,
      value: impact.total_medicines_tracked,
      delta: `${impact.total_inventory_units.toLocaleString()} units`,
      deltaTone: "text-emerald-300",
      icon: Pill,
      iconBg: "bg-sky-500/15 text-sky-300 border-sky-400/30",
      target: "inventory" as NavTab,
    },
    {
      label: "At Risk of Stockout",
      sub: "within 7-day horizon",
      value: impact.at_risk_stockout_count,
      delta: impact.at_risk_stockout_count > 0 ? "Action needed" : "All buffered",
      deltaTone: impact.at_risk_stockout_count > 0 ? "text-rose-300" : "text-emerald-300",
      icon: AlertTriangle,
      iconBg: "bg-rose-500/15 text-rose-300 border-rose-400/35",
      target: "predictions" as NavTab,
    },
    {
      label: "Expiring Soon",
      sub: "within 30 days (FEFO)",
      value: impact.expiring_soon_count,
      delta: `${impact.units_rescued_from_expiry} units rescueable`,
      deltaTone: "text-amber-300",
      icon: Clock,
      iconBg: "bg-amber-500/15 text-amber-300 border-amber-400/35",
      target: "inventory" as NavTab,
    },
    {
      label: "Suggested Transfers",
      sub: "LP optimal matches",
      value: impact.suggested_transfers_count,
      delta: `$${impact.total_value_saved.toLocaleString()} protected`,
      deltaTone: "text-sky-300",
      icon: ArrowLeftRight,
      iconBg: "bg-emerald-500/15 text-emerald-300 border-emerald-400/35",
      target: "redistribution" as NavTab,
    },
  ];

  return (
    <section aria-label="Key supply metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
      {cards.map((card, idx) => {
        const Icon = card.icon;
        return (
          <motion.button
            key={card.label}
            type="button"
            onClick={() => onNavigate(card.target)}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.05, duration: 0.28 }}
            className="glass-panel glass-panel-hover text-left rounded-2xl p-4 flex items-center gap-4 active:scale-[0.99] cursor-pointer"
          >
            <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${card.iconBg}`}>
              <Icon className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-slate-200 truncate">{card.label}</p>
              <p className="text-[11px] text-slate-400 truncate">{card.sub}</p>
              <div className="mt-1.5 flex items-baseline gap-2.5">
                <span className="font-mono text-2xl font-bold tracking-tight text-white">
                  {card.value}
                </span>
                <span className={`font-mono text-[11px] font-medium truncate ${card.deltaTone}`}>
                  {card.delta}
                </span>
              </div>
            </div>
          </motion.button>
        );
      })}
    </section>
  );
}
