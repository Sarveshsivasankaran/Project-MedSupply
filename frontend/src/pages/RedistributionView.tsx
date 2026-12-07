import { ArrowRight, CheckCircle, DownloadSimple, Path, ShieldCheck, Snowflake, Truck } from "@phosphor-icons/react";
import type { DashboardSnapshot, TransferProposal } from "../types/supply";
import { LiquidButton } from "../components/ui/animateui/LiquidButton";
import { StatusDot } from "../components/ui/boardui/StatusDot";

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
      <div className="bezel-outer">
        <div className="bezel-core p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Smart Resource Redistribution (P80-Safe LP + Multi-Stop Route Chaining)
            </h2>
            <p className="text-xs text-zinc-400">
              Matches surplus & near-expiry FEFO batches with predicted shortage nodes subject to P80 stress donor reserves & cold-chain constraints.
            </p>
          </div>
          <LiquidButton variant="ghost" onClick={exportManifest}>
            <span className="inline-flex items-center gap-1.5">
              <DownloadSimple size={14} weight="light" /> Export CSV Manifest
            </span>
          </LiquidButton>
        </div>
      </div>

      {/* Consolidated Multi-Stop VRP Routes */}
      {snapshot.consolidated_routes.length > 0 && (
        <div className="bezel-outer">
          <div className="bezel-core p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
              <Path size={15} weight="light" className="text-teal-300" />
              <span>Consolidated Multi-Stop Courier Chains</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {snapshot.consolidated_routes.map((route) => (
                <div key={route.id} className="rounded-xl border border-white/[0.08] bg-[#0b0d13] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-teal-300">
                      {route.id} • Origin {route.origin_code}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-300">
                      {route.total_units}u • {route.total_distance_km}km • {route.estimated_hours}h
                    </span>
                  </div>
                  <p className="text-xs text-zinc-200 font-mono">
                    {route.origin_code} → {route.stops.join(" → ")}
                  </p>
                  {route.cost_savings > 0 && (
                    <p className="text-[11px] font-mono text-emerald-300">
                      Chained dispatch saves ${route.cost_savings} vs separate trips
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {snapshot.transfers.length === 0 ? (
        <div className="bezel-outer">
          <div className="bezel-core p-8 text-center">
            <CheckCircle size={32} weight="light" className="text-emerald-400 mx-auto mb-2" />
            <p className="text-sm font-semibold text-zinc-100">No Pending Redistribution Transfers</p>
            <p className="text-xs text-zinc-400 mt-1">
              All facilities meet safety buffers or have no eligible P80-safe surplus donors under current constraints.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {snapshot.transfers.map((t) => (
            <div key={t.id} className="bezel-outer">
              <div className="bezel-core p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-2.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase px-2.5 py-0.5 rounded-full bg-white/[0.04] border border-white/[0.08] text-zinc-200">
                      <StatusDot tone={t.priority === "critical" ? "coral" : "amber"} halo={false} />
                      {t.priority}
                    </span>
                    <span className="font-mono text-xs text-teal-300">{t.id}</span>
                    <h3 className="text-sm font-semibold text-zinc-100">{t.medicine_name}</h3>
                    {t.cold_chain_verified && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono text-teal-200 bg-teal-400/10 border border-teal-400/25 px-2 py-0.5 rounded-full">
                        <Snowflake size={12} weight="light" /> 2–8°C Verified
                      </span>
                    )}
                    {t.p80_donor_safe && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-200 bg-emerald-400/10 border border-emerald-400/25 px-2 py-0.5 rounded-full">
                        <ShieldCheck size={12} weight="light" /> P80 Donor Safe
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <span className="font-mono text-zinc-100 bg-[#0b0d13] border border-white/[0.08] px-2.5 py-1 rounded-lg">
                      {t.from_facility_code} ({t.donor_stock_before}u → {t.donor_days_after}d)
                    </span>
                    <ArrowRight size={14} weight="light" className="text-teal-300" />
                    <span className="font-mono font-semibold text-teal-300">{t.units}u</span>
                    <ArrowRight size={14} weight="light" className="text-teal-300" />
                    <span className="font-mono text-zinc-100 bg-[#0b0d13] border border-white/[0.08] px-2.5 py-1 rounded-lg">
                      {t.to_facility_code} ({t.recipient_days_before}d → {t.recipient_days_after}d)
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-zinc-400">
                      <Truck size={13} weight="light" /> {t.distance_km}km • {t.transit_hours}h
                    </span>
                  </div>

                  <p className="text-xs text-zinc-400 leading-relaxed">{t.rationale}</p>
                </div>

                <div className="flex flex-wrap lg:flex-col items-end justify-between gap-2.5 shrink-0">
                  <div className="text-right">
                    <p className="font-mono text-sm font-semibold text-teal-300">${t.value_saved.toLocaleString()} protected</p>
                    {t.expiry_units_rescued > 0 && (
                      <p className="font-mono text-[11px] text-amber-300">{t.expiry_units_rescued} expiring units rescued</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <LiquidButton variant="ghost" onClick={() => onInspect(t)}>
                      Counterfactuals
                    </LiquidButton>
                    {t.status === "approved" ? (
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-xs font-medium text-emerald-200">
                        <CheckCircle size={15} weight="light" /> Approved
                      </span>
                    ) : t.status === "dismissed" ? (
                      <span className="px-3 py-2 text-xs text-zinc-500">Dismissed</span>
                    ) : (
                      <LiquidButton variant="primary" showArrowPill onClick={() => onDecision(t.id, "approve")}>
                        Approve Transfer
                      </LiquidButton>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
