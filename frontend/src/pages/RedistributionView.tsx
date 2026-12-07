import { ArrowRight, CheckCircle2, Download, Snowflake, Truck } from "lucide-react";
import type { DashboardSnapshot, TransferProposal } from "../types/supply";

interface RedistributionViewProps {
  snapshot: DashboardSnapshot;
  onDecision: (id: string, decision: "approve" | "dismiss") => void;
  onInspect: (transfer: TransferProposal) => void;
}

export function RedistributionView({ snapshot, onDecision, onInspect }: RedistributionViewProps) {
  const exportManifest = () => {
    const header = "TransferID,Medicine,From,To,Units,BatchID,ExpiryDays,DistanceKm,TransitHours,ExpiryRescued,ValueSaved,Status\n";
    const body = snapshot.transfers
      .map(
        (t) =>
          `${t.id},"${t.medicine_name}",${t.from_facility_code},${t.to_facility_code},${t.units},${t.batch_id},${t.batch_expiry_days},${t.distance_km},${t.transit_hours},${t.expiry_units_rescued},${t.value_saved},${t.status}`
      )
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `medsupply-redistribution-${snapshot.scenario_id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">Smart Resource Redistribution (Linear Programming Optimizer)</h2>
          <p className="text-xs text-slate-400">
            Matches surplus & near-expiry FEFO batches with predicted shortage nodes subject to cold-chain & safety reserve constraints.
          </p>
        </div>
        <button
          type="button"
          onClick={exportManifest}
          className="min-h-[38px] inline-flex items-center gap-2 rounded-xl border border-sky-400/30 bg-sky-500/15 hover:bg-sky-500/25 px-3.5 text-xs font-semibold text-sky-200"
        >
          <Download className="h-4 w-4" /> Export Transfer Manifest (CSV)
        </button>
      </div>

      {snapshot.transfers.length === 0 ? (
        <div className="glass-panel rounded-2xl p-8 text-center">
          <CheckCircle2 className="h-9 w-9 text-emerald-400 mx-auto mb-2" />
          <p className="text-sm font-bold text-white">No Pending Redistribution Transfers</p>
          <p className="text-xs text-slate-400 mt-1">
            All facilities meet safety buffers or have no eligible surplus donors under current constraints.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {snapshot.transfers.map((t) => (
            <div key={t.id} className="glass-panel rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase border ${
                      t.priority === "critical"
                        ? "bg-rose-500/20 text-rose-300 border-rose-400/35"
                        : "bg-amber-500/20 text-amber-300 border-amber-400/35"
                    }`}
                  >
                    {t.priority}
                  </span>
                  <span className="font-mono text-xs text-sky-300 font-semibold">{t.id}</span>
                  <h3 className="text-sm font-bold text-white">{t.medicine_name}</h3>
                  {t.cold_chain_verified && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-300 bg-sky-500/10 border border-sky-400/25 px-2 py-0.5 rounded-full">
                      <Snowflake className="h-3 w-3" /> Cold-Chain Verified
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="font-mono font-semibold text-slate-100 bg-slate-900/90 border border-slate-700 px-2.5 py-1 rounded-lg">
                    {t.from_facility_code} ({t.donor_stock_before}u → {t.donor_days_after}d left)
                  </span>
                  <ArrowRight className="h-4 w-4 text-emerald-400" />
                  <span className="font-mono font-bold text-emerald-300">{t.units} units</span>
                  <ArrowRight className="h-4 w-4 text-emerald-400" />
                  <span className="font-mono font-semibold text-slate-100 bg-slate-900/90 border border-slate-700 px-2.5 py-1 rounded-lg">
                    {t.to_facility_code} ({t.recipient_days_before}d → {t.recipient_days_after}d)
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-slate-400">
                    <Truck className="h-3.5 w-3.5" /> {t.distance_km} km • {t.transit_hours}h
                  </span>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">{t.rationale}</p>
              </div>

              <div className="flex flex-wrap lg:flex-col items-end justify-between gap-2 shrink-0">
                <div className="text-right">
                  <p className="font-mono text-sm font-bold text-emerald-300">${t.value_saved.toLocaleString()} protected</p>
                  {t.expiry_units_rescued > 0 && (
                    <p className="font-mono text-[11px] text-amber-300">{t.expiry_units_rescued} near-expiry units rescued</p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onInspect(t)}
                    className="min-h-[38px] px-3 rounded-xl border border-sky-400/25 bg-slate-900/80 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                  >
                    Counterfactuals
                  </button>
                  {t.status === "approved" ? (
                    <span className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-xs font-bold text-emerald-200">
                      <CheckCircle2 className="h-4 w-4" /> Approved
                    </span>
                  ) : t.status === "dismissed" ? (
                    <span className="px-3 py-2 text-xs text-slate-400">Dismissed</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onDecision(t.id, "approve")}
                      className="min-h-[38px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-bold text-slate-950 transition"
                    >
                      Approve Transfer
                    </button>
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
