import { Flame, ShieldWarning } from "@phosphor-icons/react";
import type { Facility, SimulationConfig } from "../types/supply";
import { BenchoTactileSlider } from "./ui/bencho/BenchoTactileSlider";

interface WhatIfSimulatorBarProps {
  config: SimulationConfig;
  facilities: Facility[];
  soundEnabled: boolean;
  onChange: (next: SimulationConfig) => void;
}

export function WhatIfSimulatorBar({ config, facilities, soundEnabled, onChange }: WhatIfSimulatorBarProps) {
  return (
    <section aria-label="What-If Crisis Simulator" className="bezel-outer">
      <div className="bezel-core p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-center">
        <div>
          <label htmlFor="whatif-surge-fac" className="flex items-center gap-2 text-xs font-medium text-amber-200 mb-2">
            <Flame size={15} weight="light" className="text-amber-400" aria-hidden="true" />
            <span>Demand Surge Target</span>
          </label>
          <select
            id="whatif-surge-fac"
            value={config.surge_facility_id ?? ""}
            onChange={(e) => onChange({ ...config, surge_facility_id: e.target.value || null })}
            className="w-full min-h-[38px] rounded-xl bg-[#0b0d13] border border-white/[0.09] px-3 text-xs text-zinc-100"
          >
            <option value="">All Network Facilities</option>
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.code} — {f.name}
              </option>
            ))}
          </select>
        </div>

        <BenchoTactileSlider
          label="Outbreak / Demand Surge"
          value={config.surge_pct}
          min={0}
          max={150}
          step={10}
          suffix="%"
          soundEnabled={soundEnabled}
          onChange={(v) => onChange({ ...config, surge_pct: v })}
        />

        <BenchoTactileSlider
          label="Supplier Lead Delay"
          value={config.lead_time_delay_days}
          min={0}
          max={10}
          step={1}
          suffix="d"
          soundEnabled={soundEnabled}
          onChange={(v) => onChange({ ...config, lead_time_delay_days: v })}
        />

        <div>
          <label htmlFor="whatif-blocked-fac" className="flex items-center gap-2 text-xs font-medium text-rose-200 mb-2">
            <ShieldWarning size={15} weight="light" className="text-rose-400" aria-hidden="true" />
            <span>Route / Cold-Chain Blockage</span>
          </label>
          <select
            id="whatif-blocked-fac"
            value={config.blocked_facility_id ?? ""}
            onChange={(e) => onChange({ ...config, blocked_facility_id: e.target.value || null })}
            className="w-full min-h-[38px] rounded-xl bg-[#0b0d13] border border-white/[0.09] px-3 text-xs text-zinc-100"
          >
            <option value="">No Blocked Routes</option>
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                Isolate {f.code} ({f.name})
              </option>
            ))}
          </select>
        </div>
      </div>
    </section>
  );
}
