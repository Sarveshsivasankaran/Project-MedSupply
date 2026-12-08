import {
  ArrowCounterClockwise,
  CheckCircle,
  Clock,
  FastForward,
  Pause,
  Play,
  RocketLaunch,
  Truck,
} from "@phosphor-icons/react";
import type { DashboardSnapshot } from "../../types/supply";
import { LiquidButton } from "../ui/animateui/LiquidButton";
import { DashMeter } from "../ui/boardui/DashMeter";
import { StatusDot } from "../ui/boardui/StatusDot";

interface PipelineStagesProps {
  snapshot: DashboardSnapshot;
  autoPlaying: boolean;
  busy: boolean;
  onAdvanceDays: (days: number) => void;
  onToggleAutoPlay: () => void;
  onReset: () => void;
  onRunGuidedAutopilot: () => void;
}

export function PipelineStages({
  snapshot,
  autoPlaying,
  busy,
  onAdvanceDays,
  onToggleAutoPlay,
  onReset,
  onRunGuidedAutopilot,
}: PipelineStagesProps) {
  const wm = snapshot.workflow_metrics;
  const stepDisabled = autoPlaying || busy;

  const stages = [
    {
      num: "01",
      title: "Telemetry Induction",
      desc: snapshot.induction_summary ?? `${snapshot.facilities.length} facilities • ${snapshot.medicines.length} SKUs loaded`,
      done: true,
    },
    {
      num: "02",
      title: "Stockout & FEFO Risk",
      desc: `${snapshot.impact.at_risk_stockout_count} at-risk • ${snapshot.impact.units_rescued_from_expiry}u stranded`,
      done: true,
    },
    {
      num: "03",
      title: "LP Redistribution",
      desc: `${snapshot.transfers.length} optimal transfer routes solved`,
      done: snapshot.transfers.length > 0 || wm.delivered_count > 0,
    },
    {
      num: "04",
      title: "Authorize & Dispatch",
      desc: `${wm.delivered_count + wm.in_transit_count} transfers • ${wm.pending_po_count + wm.received_po_count} POs`,
      done: wm.delivered_count + wm.in_transit_count > 0,
    },
    {
      num: "05",
      title: "Multi-Day Proof",
      desc: `Day ${wm.current_day} (${wm.sim_date}) • ${wm.baseline_stockout_events - wm.ai_stockout_events} stockouts prevented`,
      done: wm.current_day > 0,
    },
  ];

  return (
    <div className="lg:col-span-7 bezel-outer">
      <div className="bezel-core h-full p-5 flex flex-col justify-between gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <StatusDot tone="teal" pulse />
            <h2 className="text-sm font-semibold text-zinc-100">Closed-Loop Workflow</h2>
          </div>
          <LiquidButton
            variant="primary"
            showArrowPill
            disabled={stepDisabled}
            onClick={onRunGuidedAutopilot}
          >
            <span className="inline-flex items-center gap-1.5">
              <RocketLaunch size={13} weight="light" /> Auto-Mitigate &amp; Sim 14d
            </span>
          </LiquidButton>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          {stages.map((st) => (
            <div
              key={st.num}
              className={`rounded-xl border p-3 flex flex-col justify-between transition-colors ${
                st.done ? "bg-[#171c26] border-teal-400/25" : "bg-[#0e1017] border-white/[0.06]"
              }`}
            >
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className={st.done ? "text-teal-300" : "text-zinc-400"}>{st.num}</span>
                {st.done ? (
                  <CheckCircle size={13} weight="fill" className="text-teal-400" aria-hidden="true" />
                ) : (
                  <Clock size={13} weight="light" className="text-zinc-400" aria-hidden="true" />
                )}
              </div>
              <div className="mt-2">
                <p className="text-[11px] font-semibold text-zinc-100 leading-snug">{st.title}</p>
                <p className="text-[10px] text-zinc-400 mt-1 leading-snug">{st.desc}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#0b0d13] p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-xs font-semibold text-zinc-100">
              Simulation Clock: <span className="text-teal-300">Day {wm.current_day}</span> • {wm.sim_date}
            </p>
            <p className="text-[11px] text-zinc-400">
              {wm.in_transit_count} in transit • {wm.pending_po_count} supplier POs inbound
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <LiquidButton
              variant="ghost"
              disabled={stepDisabled}
              onClick={() => onAdvanceDays(1)}
              className="min-h-[34px] h-8 px-3"
            >
              +1 Day
            </LiquidButton>
            <LiquidButton
              variant="ghost"
              disabled={stepDisabled}
              onClick={() => onAdvanceDays(4)}
              className="min-h-[34px] h-8 px-3"
            >
              <span className="inline-flex items-center gap-1">
                <FastForward size={12} weight="light" /> +4 Days
              </span>
            </LiquidButton>
            <LiquidButton
              variant={autoPlaying ? "danger" : "ghost"}
              disabled={busy}
              onClick={onToggleAutoPlay}
              className="min-h-[34px] h-8 px-3"
            >
              <span className="inline-flex items-center gap-1">
                {autoPlaying ? <Pause size={12} weight="fill" /> : <Play size={12} weight="fill" />}
                {autoPlaying ? "Pause" : "Auto-Play"}
              </span>
            </LiquidButton>
            <button
              type="button"
              disabled={stepDisabled}
              onClick={onReset}
              title="Reset simulation clock to Day 0"
              className="h-8 px-2.5 rounded-full border border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:text-white text-[11px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <ArrowCounterClockwise size={12} weight="light" /> Day 0
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-white/[0.07] bg-[#0d1017] p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-zinc-300">
              <span className="inline-flex items-center gap-1.5">
                <Truck size={14} weight="light" className="text-teal-300" />
                Inter-Facility Transfers
              </span>
              <span className="font-mono text-zinc-400">{snapshot.in_transit.length} logged</span>
            </div>
            {snapshot.in_transit.length === 0 ? (
              <p className="text-[11px] text-zinc-400">Authorize a transfer proposal to dispatch stock.</p>
            ) : (
              <div className="space-y-2 max-h-28 overflow-y-auto pr-1">
                {snapshot.in_transit.slice(0, 3).map((s) => (
                  <DashMeter
                    key={s.id}
                    label={`${s.from_facility_code}→${s.to_facility_code} (${s.units}u ${s.medicine_name.split("(")[0].trim()})`}
                    value={
                      s.status === "delivered"
                        ? 100
                        : Math.max(20, Math.round(((s.eta_days - s.days_remaining) / Math.max(1, s.eta_days)) * 100))
                    }
                    maxValue={100}
                    valueLabel={s.status === "delivered" ? "Delivered" : `ETA ${s.days_remaining}d`}
                    tone={s.status === "delivered" ? "emerald" : "teal"}
                    height={8}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#0d1017] p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-zinc-300">
              <span>Supplier Replenishment Orders</span>
              <span className="font-mono text-zinc-400">{snapshot.pending_orders.length} active</span>
            </div>
            {snapshot.pending_orders.length === 0 ? (
              <p className="text-[11px] text-zinc-400">Issue an EOQ Purchase Order to track supplier ETA.</p>
            ) : (
              <div className="space-y-2 max-h-28 overflow-y-auto pr-1">
                {snapshot.pending_orders.slice(0, 3).map((o) => (
                  <DashMeter
                    key={o.id}
                    label={`${o.facility_code} (${o.units}u ${o.medicine_name.split("(")[0].trim()})`}
                    value={
                      o.status === "received"
                        ? 100
                        : Math.max(12, Math.round(((o.eta_days - o.days_remaining) / Math.max(1, o.eta_days)) * 100))
                    }
                    maxValue={100}
                    valueLabel={o.status === "received" ? "Received" : `ETA ${o.days_remaining}d`}
                    tone={o.status === "received" ? "emerald" : "amber"}
                    height={8}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
