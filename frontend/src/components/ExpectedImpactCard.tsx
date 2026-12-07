import { BarChart2, HeartPulse, ShieldCheck, Trash2 } from "lucide-react";
import type { ImpactSummary } from "../types/supply";

interface ExpectedImpactCardProps {
  impact: ImpactSummary;
}

export function ExpectedImpactCard({ impact }: ExpectedImpactCardProps) {
  const pillars = [
    {
      label: "Stockout Risk",
      metric: `↓ ${impact.stockout_risk_reduction_pct}%`,
      tone: "text-emerald-300",
      icon: ShieldCheck,
      iconBg: "bg-emerald-500/15 border-emerald-400/35 text-emerald-300",
    },
    {
      label: "Medicine Waste",
      metric: `↓ ${impact.waste_reduction_pct}%`,
      tone: "text-sky-300",
      icon: Trash2,
      iconBg: "bg-sky-500/15 border-sky-400/35 text-sky-300",
    },
    {
      label: "Patient Care",
      metric: `↑ ${impact.patient_coverage_pct}%`,
      tone: "text-emerald-300",
      icon: HeartPulse,
      iconBg: "bg-teal-500/15 border-teal-400/35 text-teal-300",
    },
  ];

  return (
    <div className="glass-panel rounded-2xl p-4 flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <BarChart2 className="h-4 w-4 text-sky-400" strokeWidth={1.75} />
          <h2 className="text-sm font-bold text-white">Expected Impact</h2>
        </div>
        <span className="font-mono text-[11px] font-semibold text-emerald-300">
          ${impact.total_value_saved.toLocaleString()} saved
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 my-1">
        {pillars.map((p) => {
          const Icon = p.icon;
          return (
            <div key={p.label} className="rounded-xl border border-slate-800 bg-slate-950/55 p-3 text-center flex flex-col items-center">
              <div className={`flex h-9 w-9 items-center justify-center rounded-lg border mb-2 ${p.iconBg}`}>
                <Icon className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <p className="text-[11px] text-slate-300 font-medium leading-tight">{p.label}</p>
              <p className={`font-mono text-base sm:text-lg font-bold mt-1 ${p.tone}`}>{p.metric}</p>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-slate-400 text-center mt-2">
        Rescuing <span className="font-mono text-slate-200 font-semibold">{impact.units_rescued_from_expiry}</span> near-expiry units across {impact.total_facilities} facilities.
      </p>
    </div>
  );
}
