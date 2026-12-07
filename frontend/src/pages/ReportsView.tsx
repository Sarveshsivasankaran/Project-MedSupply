import { useEffect, useState } from "react";
import { BrainCircuit, Download, Globe, History } from "lucide-react";
import { fetchFdaShortages } from "../engine/apiClient";
import type { DashboardSnapshot, FdaShortageItem } from "../types/supply";

interface ReportsViewProps {
  snapshot: DashboardSnapshot;
}

export function ReportsView({ snapshot }: ReportsViewProps) {
  const [fdaFeed, setFdaFeed] = useState<{ source: string; items: FdaShortageItem[] }>({
    source: "offline-reference",
    items: [
      { generic_name: "Insulin Glargine", status: "Regional Tightness", availability: "Cold-chain allocation", therapeutic_category: "Endocrinology", updated: "WHO EML Reference" },
      { generic_name: "Ceftriaxone Sodium Injection", status: "Active Monitoring", availability: "Lead time 3-5 days", therapeutic_category: "Anti-infective", updated: "WHO EML Reference" },
      { generic_name: "Epinephrine 1mg/mL Ampoules", status: "Critical Buffer", availability: "Intermittent backorder", therapeutic_category: "Emergency Care", updated: "WHO EML Reference" },
    ],
  });

  useEffect(() => {
    let active = true;
    fetchFdaShortages().then((res) => {
      if (active) setFdaFeed(res);
    });
    return () => {
      active = false;
    };
  }, []);

  const exportJsonReport = () => {
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `medsupply-intelligence-report-${snapshot.scenario_id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white">AI Decision Intelligence & Executive Audit</h2>
          <p className="text-xs text-slate-400">
            Explainable root-cause breakdown, external regulatory context, and immutable action log.
          </p>
        </div>
        <button
          type="button"
          onClick={exportJsonReport}
          className="min-h-[38px] inline-flex items-center gap-2 rounded-xl border border-sky-400/30 bg-sky-500/15 hover:bg-sky-500/25 px-3.5 text-xs font-semibold text-sky-200"
        >
          <Download className="h-4 w-4" /> Export Intelligence JSON
        </button>
      </div>

      {/* Explainable AI Briefs */}
      <div className="glass-panel rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <BrainCircuit className="h-4 w-4 text-sky-400" />
          <span>Causal Decision Intelligence</span>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {snapshot.ai_briefs.map((b) => (
            <div key={b.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white">{b.title}</span>
                <span className="font-mono text-[11px] font-semibold text-sky-300">{b.impact_metric}</span>
              </div>
              <p className="text-xs text-slate-300">{b.summary}</p>
              <p className="text-[11px] text-slate-400">
                <strong className="text-slate-200">Root Cause:</strong> {b.root_cause}
              </p>
              <p className="text-[11px] text-emerald-300">
                <strong>Recommended Action:</strong> {b.recommended_action}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Audit Log */}
        <div className="glass-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <History className="h-4 w-4 text-sky-400" />
            <span>Action & Decision Audit Log</span>
          </div>
          {snapshot.audit_log.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">
              No transfers or purchase orders executed yet in this session. Approve a recommendation to record it here.
            </p>
          ) : (
            <div className="space-y-2">
              {snapshot.audit_log.map((entry) => (
                <div key={entry.id} className="rounded-xl border border-slate-800 bg-slate-950/55 px-3 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-white">{entry.title}</p>
                    <p className="text-[11px] text-slate-400">{entry.details}</p>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <p className="text-[10px] text-slate-400">{entry.timestamp}</p>
                    {entry.value_impact > 0 && <p className="text-emerald-300 font-semibold">${entry.value_impact.toLocaleString()}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* openFDA / WHO EML Global Shortages Context */}
        <div className="glass-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Globe className="h-4 w-4 text-sky-400" />
              <span>External Drug Shortage Intelligence</span>
            </div>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded-full border border-sky-400/25 text-sky-300">
              {fdaFeed?.source === "openfda-live" ? "openFDA Live" : "WHO EML Reference"}
            </span>
          </div>
          <div className="space-y-2">
            {(fdaFeed?.items ?? []).map((item, i) => (
              <div key={i} className="rounded-xl border border-slate-800 bg-slate-950/55 px-3 py-2.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-100">{item.generic_name}</p>
                  <p className="text-[11px] text-slate-400">{item.therapeutic_category} • {item.availability}</p>
                </div>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/30 text-amber-200 shrink-0">
                  {item.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
