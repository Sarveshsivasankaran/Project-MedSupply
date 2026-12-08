import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, CheckCircle, Snowflake, Sparkle, Truck, X } from "@phosphor-icons/react";
import { explainTransferAi } from "../engine/apiClient";
import type { AiTransferBriefResponse, DashboardSnapshot, TransferProposal } from "../types/supply";
import { useModalA11y } from "../utils/useModalA11y";
import { ThinkingLoader } from "./ui/affectui/ThinkingLoader";
import { LiquidButton } from "./ui/animateui/LiquidButton";

interface TransferDrawerProps {
  transfer: TransferProposal | null;
  snapshot?: DashboardSnapshot;
  onClose: () => void;
  onDecision: (id: string, decision: "approve" | "dismiss") => void;
}

export function TransferDrawer({ transfer, snapshot, onClose, onDecision }: TransferDrawerProps) {
  const [briefState, setBriefState] = useState<{
    transferId: string;
    brief: AiTransferBriefResponse | null;
    error: string | null;
  } | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const dialogRef = useModalA11y<HTMLElement>(Boolean(transfer), onClose);

  const matchedBrief =
    briefState && transfer && briefState.transferId === transfer.id ? briefState : null;
  const aiBrief = matchedBrief?.brief ?? null;
  const briefError = matchedBrief?.error ?? null;

  const handleGenerateBrief = async () => {
    if (!transfer || briefLoading) return;
    const targetId = transfer.id;
    setBriefLoading(true);
    setBriefState({ transferId: targetId, brief: null, error: null });
    try {
      const res = await explainTransferAi(targetId, snapshot);
      setBriefState({ transferId: targetId, brief: res, error: null });
    } catch (err) {
      setBriefState({
        transferId: targetId,
        brief: null,
        error: err instanceof Error ? err.message : "Unable to generate AI memo.",
      });
    } finally {
      setBriefLoading(false);
    }
  };
  return (
    <AnimatePresence>
      {transfer && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            aria-hidden="true"
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />
          <motion.aside
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="transfer-drawer-title"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 290, damping: 32 }}
            className="relative z-10 w-full max-w-lg bg-[#0d0f15] border-l border-white/[0.1] p-6 overflow-y-auto flex flex-col justify-between focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
          >
            <div>
              <div className="flex items-start justify-between gap-3 pb-4 border-b border-white/[0.08]">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-teal-300">{transfer.id}</p>
                  <h3 id="transfer-drawer-title" className="text-lg font-semibold text-zinc-50 mt-0.5">{transfer.medicine_name}</h3>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.06]"
                  aria-label="Close transfer drawer"
                >
                  <X size={18} weight="light" />
                </button>
              </div>

              <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-2xl border border-white/[0.08] bg-[#141720] p-4">
                <div>
                  <p className="text-[11px] text-zinc-400">Donor Facility</p>
                  <p className="text-sm font-semibold text-zinc-100">{transfer.from_facility_code}</p>
                  <p className="text-xs text-zinc-400">{transfer.from_facility_name}</p>
                  <p className="font-mono text-[11px] text-emerald-300 mt-1">
                    Post-transfer: {transfer.donor_days_after}d
                  </p>
                </div>
                <div className="flex flex-col items-center">
                  <ArrowRight size={18} weight="light" className="text-teal-300" />
                  <span className="font-mono text-xs font-semibold text-zinc-100 mt-1">{transfer.units}u</span>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-zinc-400">Recipient</p>
                  <p className="text-sm font-semibold text-zinc-100">{transfer.to_facility_code}</p>
                  <p className="text-xs text-zinc-400">{transfer.to_facility_name}</p>
                  <p className="font-mono text-[11px] text-teal-300 mt-1">
                    {transfer.recipient_days_before}d → {transfer.recipient_days_after}d
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-white/[0.07] bg-[#141720] p-3">
                  <p className="text-zinc-400">FEFO Batch Assigned</p>
                  <p className="font-mono font-medium text-zinc-100 mt-0.5">
                    {transfer.batch_id} ({transfer.batch_expiry_days}d)
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-[#141720] p-3">
                  <p className="text-zinc-400">Logistics</p>
                  <p className="font-mono font-medium text-emerald-300 mt-0.5 inline-flex items-center gap-1.5">
                    <Truck size={14} weight="light" /> {transfer.distance_km}km • {transfer.transit_hours}h
                    {transfer.cold_chain_verified && <Snowflake size={14} weight="light" className="text-teal-300" />}
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-[#141720] p-3">
                  <p className="text-zinc-400">Expiry Rescued</p>
                  <p className="font-mono font-medium text-amber-300 mt-0.5">{transfer.expiry_units_rescued} units</p>
                </div>
                <div className="rounded-xl border border-white/[0.07] bg-[#141720] p-3">
                  <p className="text-zinc-400">Protected Value</p>
                  <p className="font-mono font-medium text-teal-300 mt-0.5">
                    ${transfer.value_saved.toLocaleString()} (Cost ${transfer.transport_cost})
                  </p>
                </div>
              </div>

              <div className="mt-5 space-y-3">
                <div className="rounded-xl border border-white/[0.08] bg-[#141720] p-3.5">
                  <p className="text-xs font-semibold text-teal-300 mb-1">Causal Rationale</p>
                  <p className="text-xs text-zinc-300 leading-relaxed">{transfer.rationale}</p>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#141720] p-3.5">
                  <p className="text-xs font-semibold text-emerald-300 mb-1">Counterfactual Analysis</p>
                  <p className="text-xs text-zinc-300 leading-relaxed">{transfer.counterfactual}</p>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#141720] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-300">
                      <Sparkle size={14} weight="light" /> AI Authorization Memo
                    </span>
                    <button
                      type="button"
                      onClick={handleGenerateBrief}
                      disabled={briefLoading}
                      className="px-2.5 py-1 rounded-full bg-teal-400/12 border border-teal-400/30 hover:bg-teal-400/20 text-[11px] font-medium text-teal-200 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {briefLoading ? "Drafting..." : aiBrief ? "Regenerate Brief" : "Draft AI Memo"}
                    </button>
                  </div>

                  {briefLoading && (
                    <ThinkingLoader
                      phases={["Auditing FEFO Batch", "Synthesizing Brief"]}
                      done={false}
                      size="sm"
                    />
                  )}
                  {briefError && <p role="alert" className="text-xs text-rose-300">{briefError}</p>}
                  {aiBrief && !briefLoading && (
                    <div className="space-y-1.5">
                      <p className="text-xs text-zinc-200 leading-relaxed whitespace-pre-wrap">
                        {aiBrief.brief}
                      </p>
                      <p className="font-mono text-[10px] text-zinc-400">
                        {aiBrief.model}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-white/[0.08] flex items-center gap-3">
              {transfer.status === "approved" ? (
                <div className="w-full py-3 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-200 text-xs font-medium flex items-center justify-center gap-2">
                  <CheckCircle size={16} weight="light" /> Transfer Authorized & Executed
                </div>
              ) : (
                <>
                  <LiquidButton
                    variant="ghost"
                    onClick={() => {
                      onDecision(transfer.id, "dismiss");
                      onClose();
                    }}
                  >
                    Dismiss
                  </LiquidButton>
                  <LiquidButton
                    variant="primary"
                    showArrowPill
                    className="flex-1"
                    onClick={() => {
                      onDecision(transfer.id, "approve");
                      onClose();
                    }}
                  >
                    Authorize & Execute Transfer
                  </LiquidButton>
                </>
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
