import { Sliders } from "@phosphor-icons/react";
import type { SimulationConfig } from "../types/supply";
import { LiquidButton } from "../components/ui/animateui/LiquidButton";
import { BenchoTactileSlider } from "../components/ui/bencho/BenchoTactileSlider";

interface SettingsViewProps {
  config: SimulationConfig;
  soundEnabled: boolean;
  onChange: (next: SimulationConfig) => void;
  onReset: () => void;
}

export function SettingsView({ config, soundEnabled, onChange, onReset }: SettingsViewProps) {
  return (
    <div className="bezel-outer max-w-2xl">
      <div className="bezel-core p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Sliders size={16} weight="light" className="text-teal-300" />
          <h2 className="text-base font-semibold text-zinc-100">Optimization & Risk Threshold Settings</h2>
        </div>

        <div className="space-y-4">
          <div>
            <BenchoTactileSlider
              label="Recipient Safety Buffer Horizon"
              value={config.safety_buffer_days}
              min={3}
              max={21}
              step={1}
              suffix="d"
              soundEnabled={soundEnabled}
              onChange={(v) => onChange({ ...config, safety_buffer_days: v })}
            />
            <p className="text-[11px] text-zinc-400 mt-1">
              Facilities falling below this runway trigger predictive stockout warnings and LP transfer demand.
            </p>
          </div>

          <div>
            <BenchoTactileSlider
              label="Donor Minimum Reserve Floor"
              value={config.donor_min_buffer_days}
              min={5}
              max={25}
              step={1}
              suffix="d"
              soundEnabled={soundEnabled}
              onChange={(v) => onChange({ ...config, donor_min_buffer_days: v })}
            />
            <p className="text-[11px] text-zinc-400 mt-1">
              Guarantees donor facilities never fall below this buffer after transferring surplus stock.
            </p>
          </div>

          <div>
            <BenchoTactileSlider
              label="FEFO Expiry Warning Window"
              value={config.expiry_warning_days}
              min={10}
              max={90}
              step={5}
              suffix="d"
              soundEnabled={soundEnabled}
              onChange={(v) => onChange({ ...config, expiry_warning_days: v })}
            />
          </div>
        </div>

        <div className="pt-4 border-t border-white/[0.08] flex justify-end">
          <LiquidButton variant="danger" onClick={onReset}>
            Restore Default Scenario Baseline
          </LiquidButton>
        </div>
      </div>
    </div>
  );
}
