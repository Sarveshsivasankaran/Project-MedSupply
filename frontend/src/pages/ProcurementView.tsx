import { CheckCircle2, ShoppingCart } from "lucide-react";
import type { DashboardSnapshot } from "../types/supply";

interface ProcurementViewProps {
  snapshot: DashboardSnapshot;
  onDecision: (id: string, decision: "approve" | "dismiss") => void;
}

export function ProcurementView({ snapshot, onDecision }: ProcurementViewProps) {
  return (
    <div className="space-y-4">
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">Intelligent Procurement Planning (EOQ & Dynamic Reorder Point)</h2>
          <p className="text-xs text-slate-400">
            Accounts for inbound inter-facility transfers before calculating Economic Order Quantities and lead-time safety buffers.
          </p>
        </div>
        <span className="font-mono text-xs px-3 py-1.5 rounded-xl border border-sky-400/25 bg-sky-500/10 text-sky-200">
          Pending POs: {snapshot.impact.pending_procurement_count}
        </span>
      </div>

      {snapshot.procurements.length === 0 ? (
        <div className="glass-panel rounded-2xl p-8 text-center">
          <CheckCircle2 className="h-9 w-9 text-emerald-400 mx-auto mb-2" />
          <p className="text-sm font-bold text-white">All Reorder Points Satisfied</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {snapshot.procurements.map((po) => (
            <div key={po.id} className="glass-panel rounded-2xl p-4 flex flex-col justify-between space-y-3">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span
                      className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase border mb-1 ${
                        po.urgency === "immediate"
                          ? "bg-rose-500/20 text-rose-300 border-rose-400/35"
                          : "bg-amber-500/20 text-amber-300 border-amber-400/35"
                      }`}
                    >
                      {po.urgency} • Lead {po.lead_time_days}d
                    </span>
                    <h3 className="text-sm font-bold text-white">{po.medicine_name}</h3>
                    <p className="text-xs text-slate-400">{po.facility_name}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-base font-bold text-sky-300">{po.recommended_order_units} u</p>
                    <p className="font-mono text-xs text-slate-300">${po.estimated_cost.toLocaleString()}</p>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 mt-3 rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 text-[11px]">
                  <div>
                    <p className="text-slate-400">On Hand</p>
                    <p className="font-mono font-semibold text-white">{po.current_stock} u</p>
                  </div>
                  <div>
                    <p className="text-slate-400">Inbound Trf</p>
                    <p className="font-mono font-semibold text-emerald-300">+{po.inbound_transfer_units} u</p>
                  </div>
                  <div>
                    <p className="text-slate-400">Reorder Pt</p>
                    <p className="font-mono font-semibold text-amber-300">{po.reorder_point} u</p>
                  </div>
                  <div>
                    <p className="text-slate-400">EOQ Optimal</p>
                    <p className="font-mono font-semibold text-sky-300">{po.eoq_units} u</p>
                  </div>
                </div>

                <p className="text-xs text-slate-300 mt-3 leading-relaxed">{po.rationale}</p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800/70">
                {po.status === "ordered" ? (
                  <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-xs font-bold text-emerald-200">
                    <CheckCircle2 className="h-4 w-4" /> Purchase Order Dispatched
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onDecision(po.id, "approve")}
                    className="min-h-[38px] inline-flex items-center gap-2 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-xs font-bold text-slate-950 transition"
                  >
                    <ShoppingCart className="h-3.5 w-3.5" /> Issue Purchase Order ({po.id})
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
