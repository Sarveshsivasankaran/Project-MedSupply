import { CheckCircle, ShoppingBag } from "@phosphor-icons/react";
import type { DashboardSnapshot } from "../types/supply";
import { LiquidButton } from "../components/ui/animateui/LiquidButton";
import { StatusDot } from "../components/ui/boardui/StatusDot";

interface ProcurementViewProps {
  snapshot: DashboardSnapshot;
  onDecision: (id: string, decision: "approve" | "dismiss") => void;
}

export function ProcurementView({ snapshot, onDecision }: ProcurementViewProps) {
  return (
    <div className="space-y-4">
      <div className="bezel-outer">
        <div className="bezel-core p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Intelligent Procurement Planning (Dual-Variance Safety Stock + EOQ)
            </h2>
            <p className="text-xs text-zinc-400">
              Accounts for inbound transfers, demand & lead-time volatility (σ_D, σ_LT), and criticality service targets (99% Vital / 95% Essential).
            </p>
          </div>
          <span className="font-mono text-xs px-3 py-1.5 rounded-full border border-white/[0.1] bg-[#0b0d13] text-teal-300">
            Pending POs: {snapshot.impact.pending_procurement_count}
          </span>
        </div>
      </div>

      {snapshot.procurements.length === 0 ? (
        <div className="bezel-outer">
          <div className="bezel-core p-8 text-center">
            <CheckCircle size={32} weight="light" className="text-emerald-400 mx-auto mb-2" />
            <p className="text-sm font-semibold text-zinc-100">All Reorder Points Satisfied</p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {snapshot.procurements.map((po) => (
            <div key={po.id} className="bezel-outer">
              <div className="bezel-core h-full p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase border border-white/[0.09] bg-[#0b0d13] text-zinc-200">
                          <StatusDot tone={po.urgency === "immediate" ? "coral" : "amber"} halo={false} />
                          {po.urgency} • Lead {po.lead_time_days}d
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono border border-teal-400/25 bg-teal-400/10 text-teal-200">
                          {po.service_level_pct}% SLA (SS {po.safety_stock}u)
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-zinc-100">{po.medicine_name}</h3>
                      <p className="text-xs text-zinc-400">{po.facility_name}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-base font-semibold text-teal-300">{po.recommended_order_units}u</p>
                      <p className="font-mono text-xs text-zinc-400">${po.estimated_cost.toLocaleString()}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2 mt-3 rounded-xl border border-white/[0.07] bg-[#0b0d13] p-3 text-[11px]">
                    <div>
                      <p className="text-zinc-500">On Hand</p>
                      <p className="font-mono font-medium text-zinc-100">{po.current_stock}u</p>
                    </div>
                    <div>
                      <p className="text-zinc-500">Inbound</p>
                      <p className="font-mono font-medium text-emerald-300">+{po.inbound_transfer_units}u</p>
                    </div>
                    <div>
                      <p className="text-zinc-500">ROP</p>
                      <p className="font-mono font-medium text-amber-300">{po.reorder_point}u</p>
                    </div>
                    <div>
                      <p className="text-zinc-500">EOQ</p>
                      <p className="font-mono font-medium text-teal-300">{po.eoq_units}u</p>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-400 mt-3 leading-relaxed">{po.rationale}</p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/[0.07]">
                  {po.status === "ordered" ? (
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-xs font-medium text-emerald-200">
                      <CheckCircle size={15} weight="light" /> Purchase Order Dispatched
                    </span>
                  ) : (
                    <LiquidButton variant="primary" showArrowPill onClick={() => onDecision(po.id, "approve")}>
                      <span className="inline-flex items-center gap-1.5">
                        <ShoppingBag size={13} weight="light" /> Issue PO ({po.id})
                      </span>
                    </LiquidButton>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
