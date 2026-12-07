import { ArrowRight, Building2, CheckCircle2, RefreshCw } from "lucide-react";
import type { TransferProposal } from "../types/supply";

interface RedistributionPlanCardProps {
  transfer: TransferProposal | undefined;
  onApprove: (id: string) => void;
  onInspect: (transfer: TransferProposal) => void;
}

export function RedistributionPlanCard({ transfer, onApprove, onInspect }: RedistributionPlanCardProps) {
  if (!transfer) {
    return (
      <div className="glass-panel rounded-2xl p-4 flex flex-col justify-center items-center text-center">
        <CheckCircle2 className="h-8 w-8 text-emerald-400 mb-2" strokeWidth={1.75} />
        <p className="text-sm font-bold text-white">Network Balanced</p>
        <p className="text-xs text-slate-400 mt-1">All priority inter-facility transfers have been executed.</p>
      </div>
    );
  }

  const isApproved = transfer.status === "approved";

  return (
    <div className="glass-panel rounded-2xl p-4 flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <RefreshCw className="h-4 w-4 text-sky-400" strokeWidth={1.75} />
          <h2 className="text-sm font-bold text-white">Smart Redistribution Plan</h2>
        </div>
        <span className="font-mono text-[11px] font-semibold text-sky-300">
          +{transfer.units} units
        </span>
      </div>

      {/* Donor -> Recipient Visual Match matching mockup */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 my-1">
        <div className="rounded-xl border border-sky-400/30 bg-sky-950/35 p-3 text-center">
          <Building2 className="h-5 w-5 text-sky-300 mx-auto mb-1" strokeWidth={1.75} />
          <p className="text-xs font-bold text-white truncate">{transfer.from_facility_code}</p>
          <p className="font-mono text-[11px] text-sky-200 mt-0.5">({transfer.donor_stock_before} units)</p>
        </div>

        <div className="flex flex-col items-center px-1">
          <div className="flex items-center justify-center h-8 w-8 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300">
            <ArrowRight className="h-4 w-4" strokeWidth={2} />
          </div>
          <span className="font-mono text-[10px] text-slate-400 mt-1">{transfer.transit_hours}h</span>
        </div>

        <div className="rounded-xl border border-rose-400/35 bg-rose-950/30 p-3 text-center">
          <Building2 className="h-5 w-5 text-rose-300 mx-auto mb-1" strokeWidth={1.75} />
          <p className="text-xs font-bold text-white truncate">{transfer.to_facility_code}</p>
          <p className="font-mono text-[11px] text-rose-200 mt-0.5">({transfer.recipient_stock_before} units)</p>
        </div>
      </div>

      <p className="text-[11px] text-slate-300 text-center mt-2 truncate">
        {transfer.medicine_name.split("(")[0].trim()} • Batch {transfer.batch_id} ({transfer.batch_expiry_days}d exp)
      </p>

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onInspect(transfer)}
          className="flex-1 min-h-[38px] rounded-xl border border-sky-400/25 bg-slate-900/70 hover:bg-slate-800 text-xs font-semibold text-slate-200 transition"
        >
          Details
        </button>
        <button
          type="button"
          disabled={isApproved}
          onClick={() => onApprove(transfer.id)}
          className={`flex-1 min-h-[38px] rounded-xl text-xs font-semibold transition active:scale-[0.98] ${
            isApproved
              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/35 cursor-default"
              : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
          }`}
        >
          {isApproved ? "Transfer Executed" : "Approve Transfer"}
        </button>
      </div>
    </div>
  );
}
