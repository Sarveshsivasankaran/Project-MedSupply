import { ArrowRight, Buildings } from "@phosphor-icons/react";
import type { ImpactSummary, TransferProposal } from "../types/supply";
import { ChangeSummary } from "./ui/affectui/ChangeSummary";
import { LiquidButton } from "./ui/animateui/LiquidButton";

interface ExpectedImpactCardProps {
  impact: ImpactSummary;
  featuredTransfer: TransferProposal | undefined;
  onApproveTransfer: (id: string) => void;
  onInspectTransfer: (t: TransferProposal) => void;
}

export function ExpectedImpactCard({
  impact,
  featuredTransfer,
  onApproveTransfer,
  onInspectTransfer,
}: ExpectedImpactCardProps) {
  return (
    <div className="bezel-outer h-full">
      <div className="bezel-core h-full p-4 flex flex-col justify-between gap-3">
        {/* Genuine affectUI ChangeSummary */}
        <ChangeSummary
          title="Impact"
          period={`$${Math.round(impact.total_value_saved).toLocaleString()} saved`}
          changes={[
            {
              label: "Stockout Risk",
              change: `↓ ${impact.stockout_risk_reduction_pct}% across facilities`,
              tone: "good",
              direction: "down",
            },
            {
              label: "Expiry Waste",
              change: `↓ ${impact.waste_reduction_pct}% (${impact.units_rescued_from_expiry}u rescued)`,
              tone: "good",
              direction: "down",
            },
            {
              label: "Coverage",
              change: `↑ ${impact.patient_coverage_pct}% readiness`,
              tone: "good",
              direction: "up",
            },
          ]}
        />

        {/* Compact Featured Redistribution Match */}
        {featuredTransfer && (
          <div className="rounded-xl border border-white/[0.08] bg-[#0d1017] p-3 space-y-2.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-mono text-zinc-400">Priority Match</span>
              <span className="font-mono font-semibold text-teal-300">+{featuredTransfer.units}u</span>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => onInspectTransfer(featuredTransfer)}
                className="flex-1 rounded-lg border border-white/[0.07] bg-[#141720] px-2 py-1.5 text-left hover:border-white/[0.15] cursor-pointer"
              >
                <span className="inline-flex items-center gap-1 font-mono font-semibold text-zinc-100">
                  <Buildings size={12} weight="light" className="text-teal-300" />
                  {featuredTransfer.from_facility_code}
                </span>
                <span className="block font-mono text-[10px] text-zinc-400">
                  {featuredTransfer.donor_stock_before}u
                </span>
              </button>
              <ArrowRight size={14} weight="light" className="text-teal-300 shrink-0" />
              <button
                type="button"
                onClick={() => onInspectTransfer(featuredTransfer)}
                className="flex-1 rounded-lg border border-rose-400/20 bg-rose-950/20 px-2 py-1.5 text-right hover:border-rose-400/40 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1 font-mono font-semibold text-zinc-100">
                  {featuredTransfer.to_facility_code}
                </span>
                <span className="block font-mono text-[10px] text-rose-300">
                  {featuredTransfer.recipient_stock_before}u
                </span>
              </button>
            </div>

            <LiquidButton
              variant={featuredTransfer.status === "approved" ? "ghost" : "primary"}
              disabled={featuredTransfer.status === "approved"}
              onClick={() => onApproveTransfer(featuredTransfer.id)}
              className="w-full min-h-[34px] h-8 text-[11px]"
            >
              {featuredTransfer.status === "approved" ? "Transfer Executed" : "Approve Priority Transfer"}
            </LiquidButton>
          </div>
        )}
      </div>
    </div>
  );
}
