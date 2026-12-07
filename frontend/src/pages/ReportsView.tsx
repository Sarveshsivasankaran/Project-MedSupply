import { useEffect, useState } from "react";
import { Brain, ClockCounterClockwise, DownloadSimple, Globe, Sparkle } from "@phosphor-icons/react";
import { fetchFdaShortages } from "../engine/apiClient";
import type { DashboardSnapshot, FdaShortageItem } from "../types/supply";
import { downloadCsv } from "../utils/csvExport";
import { LiquidButton } from "../components/ui/animateui/LiquidButton";

interface ReportsViewProps {
  snapshot: DashboardSnapshot;
  onOpenCopilot?: () => void;
}

export function ReportsView({ snapshot, onOpenCopilot }: ReportsViewProps) {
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

  const exportAuditCsv = () => {
    downloadCsv(
      `medsupply-audit-ledger-${snapshot.scenario_id}.csv`,
      ["AuditID", "Timestamp", "ActionType", "Title", "Details", "ValueImpact"],
      snapshot.audit_log.map((e) => [e.id, e.timestamp, e.action_type, e.title, e.details, e.value_impact])
    );
  };

  return (
    <div className="space-y-4">
      <div className="bezel-outer">
        <div className="bezel-core p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">AI Decision Intelligence & Executive Audit</h2>
            <p className="text-xs text-zinc-400">
              Explainable root-cause reasoning, openFDA shortage context, and immutable execution ledger.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenCopilot && (
              <LiquidButton variant="primary" onClick={onOpenCopilot}>
                <span className="inline-flex items-center gap-1.5">
                  <Sparkle size={14} weight="light" /> Ask Shadow-Qwen Copilot
                </span>
              </LiquidButton>
            )}
            <LiquidButton variant="ghost" onClick={exportAuditCsv}>
              <span className="inline-flex items-center gap-1.5">
                <DownloadSimple size={14} weight="light" /> Export Audit CSV
              </span>
            </LiquidButton>
            <LiquidButton variant="ghost" onClick={exportJsonReport}>
              <span className="inline-flex items-center gap-1.5">
                <DownloadSimple size={14} weight="light" /> Export Intelligence JSON
              </span>
            </LiquidButton>
          </div>
        </div>
      </div>

      <div className="bezel-outer">
        <div className="bezel-core p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Brain size={16} weight="light" className="text-teal-300" />
              <span>Shortage Fingerprints & SIS Domino Contagion Diagnostic</span>
            </div>
            <span className="font-mono text-[11px] text-zinc-400">CUSUM + 200-Path MC FEFO</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-zinc-400">
                  <th className="py-2 pr-3 font-medium">Facility • Medicine</th>
                  <th className="py-2 pr-3 font-medium">Fingerprint</th>
                  <th className="py-2 pr-3 text-right font-medium">Domino Risk</th>
                  <th className="py-2 pr-3 text-right font-medium">MC 7d Prob</th>
                  <th className="py-2 font-medium">Diagnostic Guidance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {snapshot.predictions.slice(0, 6).map((p) => (
                  <tr key={`${p.facility_id}-${p.medicine_id}`}>
                    <td className="py-2.5 pr-3 font-mono text-zinc-100 whitespace-nowrap">
                      {p.facility_code} • {p.medicine_name.split("(")[0].trim()}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-teal-300 whitespace-nowrap">
                      {p.shortage_archetype}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-zinc-200 whitespace-nowrap">
                      {p.domino_risk_score} ({p.domino_tier})
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono text-rose-300 whitespace-nowrap">
                      {p.mc_prob_7d}%
                    </td>
                    <td className="py-2.5 text-zinc-400">{p.archetype_rationale}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="bezel-outer">
        <div className="bezel-core p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Brain size={16} weight="light" className="text-teal-300" />
            <span>Causal Decision Intelligence</span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {snapshot.ai_briefs.map((b) => (
              <div key={b.id} className="rounded-xl border border-white/[0.07] bg-[#0b0d13] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-100">{b.title}</span>
                  <span className="font-mono text-[11px] text-teal-300">{b.impact_metric}</span>
                </div>
                <p className="text-xs text-zinc-300">{b.summary}</p>
                <p className="text-[11px] text-zinc-400">
                  <strong className="text-zinc-200">Root Cause:</strong> {b.root_cause}
                </p>
                <p className="text-[11px] text-emerald-300">
                  <strong>Action:</strong> {b.recommended_action}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bezel-outer">
          <div className="bezel-core p-5 space-y-3 h-full">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <ClockCounterClockwise size={16} weight="light" className="text-teal-300" />
              <span>Action & Decision Audit Log</span>
            </div>
            {snapshot.audit_log.length === 0 ? (
              <p className="text-xs text-zinc-400 py-4">
                No transfers or purchase orders executed yet in this session. Authorize a recommendation to record it here.
              </p>
            ) : (
              <div className="space-y-2">
                {snapshot.audit_log.map((entry) => (
                  <div key={entry.id} className="rounded-xl border border-white/[0.07] bg-[#0b0d13] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-medium text-zinc-100">{entry.title}</p>
                      <p className="text-[11px] text-zinc-400">{entry.details}</p>
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <p className="text-[10px] text-zinc-400">{entry.timestamp}</p>
                      {entry.value_impact > 0 && <p className="text-teal-300">${entry.value_impact.toLocaleString()}</p>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="bezel-outer">
          <div className="bezel-core p-5 space-y-3 h-full">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Globe size={16} weight="light" className="text-teal-300" />
                <span>External Drug Shortage Intelligence</span>
              </div>
              <span className="font-mono text-[10px] px-2.5 py-0.5 rounded-full border border-white/[0.1] bg-[#0b0d13] text-teal-300">
                {fdaFeed.source === "openfda-live" ? "openFDA Live" : "WHO EML Reference"}
              </span>
            </div>
            <div className="space-y-2">
              {fdaFeed.items.map((item, i) => (
                <div key={i} className="rounded-xl border border-white/[0.07] bg-[#0b0d13] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-medium text-zinc-100">{item.generic_name}</p>
                    <p className="text-[11px] text-zinc-400">
                      {item.therapeutic_category} • {item.availability}
                    </p>
                  </div>
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded-full bg-amber-500/12 border border-amber-400/25 text-amber-200 shrink-0">
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
