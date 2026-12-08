import { useState } from "react";
import type { DashboardSnapshot } from "../types/supply";
import { ThinkingLoader } from "../components/ui/affectui/ThinkingLoader";
import { DigitalTwinChart } from "../components/workflow/DigitalTwinChart";
import { PipelineStages } from "../components/workflow/PipelineStages";
import { TelemetryInductionPanel } from "../components/workflow/TelemetryInductionPanel";

interface WorkflowViewProps {
  snapshot: DashboardSnapshot;
  autoPlaying: boolean;
  onAdvanceDays: (days: number) => void;
  onToggleAutoPlay: () => void;
  onReset: () => void;
  onInduceData: (datasetName: string, csvText: string) => Promise<void>;
  onInduceAiText: (datasetName: string, rawText: string) => Promise<{ count: number; mode: string; model: string }>;
  onRunGuidedAutopilot: () => Promise<void>;
}

export function WorkflowView({
  snapshot,
  autoPlaying,
  onAdvanceDays,
  onToggleAutoPlay,
  onReset,
  onInduceData,
  onInduceAiText,
  onRunGuidedAutopilot,
}: WorkflowViewProps) {
  const [inducing, setInducing] = useState(false);
  const [autopilotRunning, setAutopilotRunning] = useState(false);
  const wm = snapshot.workflow_metrics;
  const busy = inducing || autopilotRunning;

  const handleAutopilot = async () => {
    if (busy) return;
    setAutopilotRunning(true);
    try {
      await onRunGuidedAutopilot();
    } finally {
      setAutopilotRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <PipelineStages
          snapshot={snapshot}
          autoPlaying={autoPlaying}
          busy={busy}
          onAdvanceDays={onAdvanceDays}
          onToggleAutoPlay={onToggleAutoPlay}
          onReset={onReset}
          onRunGuidedAutopilot={() => void handleAutopilot()}
        />
        <DigitalTwinChart metrics={wm} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <TelemetryInductionPanel
          inducing={inducing}
          onInducingChange={setInducing}
          onInduceData={onInduceData}
          onInduceAiText={onInduceAiText}
        />

        <div className="lg:col-span-5 bezel-outer">
          <div className="bezel-core p-5 space-y-3 h-full flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-zinc-100">Audit Stream</h2>
                <ThinkingLoader
                  phases={["Validating Schema", "Solving LP Flow", "Simulating FEFO"]}
                  done={!busy}
                  doneLabel={`Day ${wm.current_day} Synced`}
                  size="sm"
                />
              </div>

              {snapshot.audit_log.length === 0 ? (
                <div className="rounded-xl border border-white/[0.06] bg-[#0b0d13] p-6 text-center text-xs text-zinc-400">
                  No simulation actions recorded yet.
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {snapshot.audit_log.slice(0, 12).map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-white/[0.07] bg-[#0b0d13] px-3 py-2 flex items-start justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-zinc-100 truncate">{entry.title}</p>
                        <p className="text-[11px] text-zinc-400 truncate">{entry.details}</p>
                      </div>
                      <span className="font-mono text-[10px] text-teal-300 shrink-0">{entry.timestamp}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-white/[0.07] flex items-center justify-between text-[11px] text-zinc-400">
              <span>Active Dataset</span>
              <span className="font-mono text-zinc-200 truncate max-w-[230px]">{snapshot.scenario_name}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
