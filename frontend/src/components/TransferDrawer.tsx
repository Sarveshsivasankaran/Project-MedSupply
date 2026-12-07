import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, CheckCircle2, Snowflake, Truck, X } from "lucide-react";
import type { TransferProposal } from "../types/supply";

interface TransferDrawerProps {
  transfer: TransferProposal | null;
  onClose: () => void;
  onDecision: (id: string, decision: "approve" | "dismiss") => void;
}

export function TransferDrawer({ transfer, onClose, onDecision }: TransferDrawerProps) {
  return (
    <AnimatePresence>
      {transfer && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm"
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 280, damping: 30 }}
            className="relative z-10 w-full max-w-lg bg-[#08132b] border-l border-sky-400/25 p-6 overflow-y-auto flex flex-col justify-between"
            aria-label="Transfer Proposal Details"
          >
            <div>
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-sky-400/15">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-sky-400">{transfer.id}</p>
                  <h3 className="text-lg font-bold text-white mt-0.5">{transfer.medicine_name}</h3>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10"
                  aria-label="Close transfer drawer"
                >
                  <X className="h-5 w-5" strokeWidth={1.75} />
                </button>
              </div>

              <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-2xl border border-sky-400/20 bg-slate-950/60 p-4">
                <div>
                  <p className="text-[11px] text-slate-400">Donor Facility</p>
                  <p className="text-sm font-bold text-white">{transfer.from_facility_code}</p>
                  <p className="text-xs text-slate-300">{transfer.from_facility_name}</p>
                  <p className="font-mono text-[11px] text-emerald-300 mt-1">
                    Post-transfer: {transfer.donor_days_after}d supply
                  </p>
                </div>
                <div className="flex flex-col items-center">
                  <ArrowRight className="h-5 w-5 text-sky-400" strokeWidth={2} />
                  <span className="font-mono text-xs font-bold text-white mt-1">{transfer.units} u</span>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-slate-400">Recipient Facility</p>
                  <p className="text-sm font-bold text-white">{transfer.to_facility_code}</p>
                  <p className="text-xs text-slate-300">{transfer.to_facility_name}</p>
                  <p className="font-mono text-[11px] text-sky-300 mt-1">
                    {transfer.recipient_days_before}d → {transfer.recipient_days_after}d
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                  <p className="text-slate-400">FEFO Batch Assigned</p>
                  <p className="font-mono font-semibold text-white mt-0.5">
                    {transfer.batch_id} ({transfer.batch_expiry_days}d shelf life)
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                  <p className="text-slate-400">Logistics & Cold Chain</p>
                  <p className="font-mono font-semibold text-emerald-300 mt-0.5 inline-flex items-center gap-1.5">
                    <Truck className="h-3.5 w-3.5" /> {transfer.distance_km} km • {transfer.transit_hours}h
                    {transfer.cold_chain_verified && <Snowflake className="h-3.5 w-3.5 text-sky-300" />}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                  <p className="text-slate-400">Expiry Waste Rescued</p>
                  <p className="font-mono font-semibold text-amber-300 mt-0.5">{transfer.expiry_units_rescued} units</p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                  <p className="text-slate-400">Net Protected Value</p>
                  <p className="font-mono font-semibold text-emerald-300 mt-0.5">
                    ${transfer.value_saved.toLocaleString()} (Cost ${transfer.transport_cost})
                  </p>
                </div>
              </div>

              <div className="mt-5 space-y-3">
                <div className="rounded-xl border border-sky-400/20 bg-sky-950/20 p-3.5">
                  <p className="text-xs font-bold text-sky-300 mb-1">AI Decision Rationale</p>
                  <p className="text-xs text-slate-200 leading-relaxed">{transfer.rationale}</p>
                </div>
                <div className="rounded-xl border border-emerald-400/20 bg-emerald-950/15 p-3.5">
                  <p className="text-xs font-bold text-emerald-300 mb-1">Counterfactual Impact Analysis</p>
                  <p className="text-xs text-slate-200 leading-relaxed">{transfer.counterfactual}</p>
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-sky-400/15 flex items-center gap-3">
              {transfer.status === "approved" ? (
                <div className="w-full py-3 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-xs font-semibold flex items-center justify-center gap-2">
                  <CheckCircle2 className="h-4 w-4" /> Transfer Approved & Executed in Ledger
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onDecision(transfer.id, "dismiss");
                      onClose();
                    }}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                  >
                    Dismiss
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onDecision(transfer.id, "approve");
                      onClose();
                    }}
                    className="flex-1 min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 transition"
                  >
                    Authorize & Execute Transfer
                  </button>
                </>
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
