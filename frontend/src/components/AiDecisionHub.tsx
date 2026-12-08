import { useMemo } from "react";
import type { DashboardSnapshot, NavTab, TransferProposal } from "../types/supply";
import { DecisionInbox, type Decision } from "./ui/affectui/DecisionInbox";
import { SmartRecommendation, type Recommendation } from "./ui/affectui/SmartRecommendation";
import { LiquidButton } from "./ui/animateui/LiquidButton";

interface AiDecisionHubProps {
  snapshot: DashboardSnapshot;
  onApproveTransfer: (id: string) => void;
  onApproveProcurement: (id: string) => void;
  onDismissProcurement: (id: string) => void;
  onInspectTransfer: (transfer: TransferProposal) => void;
  onNavigate: (tab: NavTab) => void;
}

export function AiDecisionHub({
  snapshot,
  onApproveTransfer,
  onApproveProcurement,
  onDismissProcurement,
  onInspectTransfer,
  onNavigate,
}: AiDecisionHubProps) {
  const pendingTransfers = snapshot.transfers.filter((t) => t.status === "recommended");
  const pendingPO = snapshot.procurements.find((p) => p.status === "recommended");
  const leadTransfer = pendingTransfers[0];

  const smartOptions: Recommendation[] = useMemo(() => {
    const opts: Recommendation[] = [];
    if (leadTransfer) {
      opts.push({
        id: `trf:${leadTransfer.id}`,
        label: `Transfer ${leadTransfer.units}u (${leadTransfer.from_facility_code} → ${leadTransfer.to_facility_code})`,
        reason: `${leadTransfer.to_facility_code} runs out in ${leadTransfer.recipient_days_before}d; FEFO Batch ${leadTransfer.batch_id} rescues ${leadTransfer.expiry_units_rescued} expiring units.`,
        signal: leadTransfer.priority === "critical" ? 3 : 2,
      });
    }
    if (pendingPO) {
      opts.push({
        id: `po:${pendingPO.id}`,
        label: `Order ${pendingPO.recommended_order_units}u (${pendingPO.id})`,
        reason: `${pendingPO.facility_name} below ROP (${pendingPO.reorder_point}u) • Lead ${pendingPO.lead_time_days}d`,
        signal: pendingPO.urgency === "immediate" ? 3 : 2,
      });
    }
    return opts;
  }, [leadTransfer, pendingPO]);

  const inboxDecisions: Decision[] = useMemo(() => {
    const list: Decision[] = [];
    pendingTransfers.slice(0, 3).forEach((t, idx) => {
      list.push({
        id: `trf:${t.id}`,
        title: `${t.from_facility_code} → ${t.to_facility_code}: ${t.units}u ${t.medicine_name.split("(")[0].trim()}`,
        detail: `${t.recipient_days_before}d → ${t.recipient_days_after}d coverage • $${t.value_saved.toLocaleString()} saved${t.expiry_units_rescued > 0 ? ` • Rescues ${t.expiry_units_rescued} expiring units` : ""}`,
        primary: "Authorize Transfer",
        secondary: "Inspect",
        secondaryKeepsOpen: true,
        collapsed: idx > 0,
      });
    });
    if (pendingPO && list.length < 3) {
      list.push({
        id: `po:${pendingPO.id}`,
        title: `Reorder ${pendingPO.recommended_order_units}u ${pendingPO.medicine_name.split("(")[0].trim()}`,
        detail: `${pendingPO.facility_name} • Lead ${pendingPO.lead_time_days}d • Est. $${pendingPO.estimated_cost.toLocaleString()}`,
        primary: "Issue PO",
        secondary: "Defer",
        collapsed: true,
      });
    }
    return list;
  }, [pendingTransfers, pendingPO]);

  return (
    <div className="bezel-outer h-full">
      <div className="bezel-core h-full p-4 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="text-sm font-semibold tracking-tight text-zinc-100">AI Decision Gate</h2>
          <LiquidButton variant="ghost" showArrowPill onClick={() => onNavigate("redistribution")} className="min-h-[32px] h-8 text-[11px]">
            All Plans
          </LiquidButton>
        </div>

        {/* Genuine affectUI SmartRecommendation with confidence bars + alternatives */}
        {smartOptions.length > 0 && (
          <SmartRecommendation
            key={`${snapshot.scenario_id}-${leadTransfer?.id ?? "none"}-${pendingPO?.id ?? "none"}`}
            title="Optimal Supply Action"
            options={smartOptions}
            onAccept={(opt) => {
              if (opt.id.startsWith("trf:")) onApproveTransfer(opt.id.slice(4));
              else if (opt.id.startsWith("po:")) onApproveProcurement(opt.id.slice(3));
            }}
          />
        )}

        {/* Genuine affectUI DecisionInbox with fold-away confirmations */}
        <DecisionInbox
          key={`${snapshot.scenario_id}-${inboxDecisions.map((d) => d.id).join(",")}`}
          decisions={inboxDecisions}
          onDecide={(d, answer) => {
            if (d.id.startsWith("trf:")) {
              const id = d.id.slice(4);
              if (answer === "primary") {
                onApproveTransfer(id);
              } else {
                const found = snapshot.transfers.find((x) => x.id === id);
                if (found) onInspectTransfer(found);
              }
            } else if (d.id.startsWith("po:")) {
              const id = d.id.slice(3);
              if (answer === "primary") onApproveProcurement(id);
              else onDismissProcurement(id);
            }
          }}
        />
      </div>
    </div>
  );
}
