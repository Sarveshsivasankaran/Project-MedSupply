import { Flame, ShieldAlert, Truck } from "lucide-react";
import type { Facility, SimulationConfig } from "../types/supply";

interface WhatIfSimulatorBarProps {
  config: SimulationConfig;
  facilities: Facility[];
  onChange: (next: SimulationConfig) => void;
}

export function WhatIfSimulatorBar({ config, facilities, onChange }: WhatIfSimulatorBarProps) {
  return (
    <section
      aria-label="What-If Crisis Simulator"
      className="glass-panel rounded-2xl p-4 border-amber-400/25 bg-amber-950/15 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-center"
    >
      <div>
        <div className="flex items-center gap-2 text-xs font-semibold text-amber-200 mb-1.5">
          <Flame className="h-4 w-4 text-amber-400" strokeWidth={1.75} />
          <span>Demand Surge Target</span>
        </div>
        <select
          value={config.surge_facility_id ?? ""}
          onChange={(e) => onChange({ ...config, surge_facility_id: e.target.value || null })}
          className="w-full min-h-[40px] rounded-xl bg-slate-950/80 border border-slate-700 px-3 text-xs text-slate-100"
        >
          <option value="">All Network Facilities</option>
          {facilities.map((f) => (
            <option key={f.id} value={f.id}>
              {f.code} — {f.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <div className="flex items-center justify-between text-xs font-semibold text-slate-200 mb-1.5">
          <span>Outbreak / Demand Spike</span>
          <span className="font-mono text-amber-300">+{config.surge_pct}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={150}
          step={10}
          value={config.surge_pct}
          onChange={(e) => onChange({ ...config, surge_pct: Number(e.target.value) })}
          className="w-full accent-amber-400 cursor-pointer"
        />
      </div>

      <div>
        <div className="flex items-center justify-between text-xs font-semibold text-slate-200 mb-1.5">
          <span className="inline-flex items-center gap-1.5">
            <Truck className="h-3.5 w-3.5 text-sky-400" strokeWidth={1.75} />
            Supplier Lead Delay
          </span>
          <span className="font-mono text-sky-300">+{config.lead_time_delay_days} days</span>
        </div>
        <input
          type="range"
          min={0}
          max={10}
          step={1}
          value={config.lead_time_delay_days}
          onChange={(e) => onChange({ ...config, lead_time_delay_days: Number(e.target.value) })}
          className="w-full accent-sky-400 cursor-pointer"
        />
      </div>

      <div>
        <div className="flex items-center gap-2 text-xs font-semibold text-rose-200 mb-1.5">
          <ShieldAlert className="h-4 w-4 text-rose-400" strokeWidth={1.75} />
          <span>Route / Cold-Chain Blockage</span>
        </div>
        <select
          value={config.blocked_facility_id ?? ""}
          onChange={(e) => onChange({ ...config, blocked_facility_id: e.target.value || null })}
          className="w-full min-h-[40px] rounded-xl bg-slate-950/80 border border-slate-700 px-3 text-xs text-slate-100"
        >
          <option value="">No Blocked Routes</option>
          {facilities.map((f) => (
            <option key={f.id} value={f.id}>
              Isolate {f.code} ({f.name})
            </option>
          ))}
        </select>
      </div>
    </section>
  );
}
