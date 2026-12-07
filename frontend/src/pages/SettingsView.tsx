import { Sliders } from "lucide-react";
import type { SimulationConfig } from "../types/supply";

interface SettingsViewProps {
  config: SimulationConfig;
  onChange: (next: SimulationConfig) => void;
  onReset: () => void;
}

export function SettingsView({ config, onChange, onReset }: SettingsViewProps) {
  return (
    <div className="glass-panel rounded-2xl p-5 max-w-2xl space-y-5">
      <div className="flex items-center gap-2">
        <Sliders className="h-4 w-4 text-sky-400" />
        <h2 className="text-base font-bold text-white">Optimization & Risk Threshold Settings</h2>
      </div>

      <div className="space-y-4 text-xs">
        <div>
          <div className="flex justify-between font-semibold text-slate-200 mb-1.5">
            <span>Recipient Safety Buffer Horizon</span>
            <span className="font-mono text-sky-300">{config.safety_buffer_days} days</span>
          </div>
          <input
            type="range"
            min={3}
            max={21}
            value={config.safety_buffer_days}
            onChange={(e) => onChange({ ...config, safety_buffer_days: Number(e.target.value) })}
            className="w-full accent-sky-400"
          />
          <p className="text-[11px] text-slate-400 mt-1">
            Facilities falling below this runway trigger predictive stockout warnings and LP transfer demand.
          </p>
        </div>

        <div>
          <div className="flex justify-between font-semibold text-slate-200 mb-1.5">
            <span>Donor Minimum Reserve Floor</span>
            <span className="font-mono text-emerald-300">{config.donor_min_buffer_days} days</span>
          </div>
          <input
            type="range"
            min={5}
            max={25}
            value={config.donor_min_buffer_days}
            onChange={(e) => onChange({ ...config, donor_min_buffer_days: Number(e.target.value) })}
            className="w-full accent-emerald-400"
          />
          <p className="text-[11px] text-slate-400 mt-1">
            Guarantees donor facilities never fall below this supply buffer after transferring surplus stock.
          </p>
        </div>

        <div>
          <div className="flex justify-between font-semibold text-slate-200 mb-1.5">
            <span>FEFO Expiry Warning Window</span>
            <span className="font-mono text-amber-300">{config.expiry_warning_days} days</span>
          </div>
          <input
            type="range"
            min={10}
            max={90}
            step={5}
            value={config.expiry_warning_days}
            onChange={(e) => onChange({ ...config, expiry_warning_days: Number(e.target.value) })}
            className="w-full accent-amber-400"
          />
        </div>
      </div>

      <div className="pt-3 border-t border-slate-800 flex justify-end">
        <button
          type="button"
          onClick={onReset}
          className="min-h-[40px] px-4 rounded-xl border border-rose-400/35 bg-rose-500/15 hover:bg-rose-500/25 text-xs font-semibold text-rose-200"
        >
          Restore Default Scenario Baseline
        </button>
      </div>
    </div>
  );
}
