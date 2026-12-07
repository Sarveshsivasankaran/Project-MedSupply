import { AiRecommendationsPanel } from "../components/AiRecommendationsPanel";
import { ExpectedImpactCard } from "../components/ExpectedImpactCard";
import { FacilityNetworkMap } from "../components/FacilityNetworkMap";
import { InventoryExpiryTable } from "../components/InventoryExpiryTable";
import { KpiStrip } from "../components/KpiStrip";
import { RedistributionPlanCard } from "../components/RedistributionPlanCard";
import { StockoutForecastChart } from "../components/StockoutForecastChart";
import type { AiDecisionBrief, DashboardSnapshot, NavTab, StockoutPrediction, TransferProposal } from "../types/supply";

interface DashboardViewProps {
  snapshot: DashboardSnapshot;
  onNavigate: (tab: NavTab) => void;
  onApproveTransfer: (id: string) => void;
  onInspectTransfer: (transfer: TransferProposal) => void;
  onInspectPrediction: (pred: StockoutPrediction) => void;
  onTakeBriefAction: (brief: AiDecisionBrief) => void;
}

export function DashboardView({
  snapshot,
  onNavigate,
  onApproveTransfer,
  onInspectTransfer,
  onInspectPrediction,
  onTakeBriefAction,
}: DashboardViewProps) {
  const featuredTransfer =
    snapshot.transfers.find((t) => t.status === "recommended") ?? snapshot.transfers[0];

  return (
    <div className="space-y-4">
      <KpiStrip impact={snapshot.impact} onNavigate={onNavigate} />

      {/* Middle 3-column bento matching mockup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4">
          <StockoutForecastChart predictions={snapshot.predictions} facilities={snapshot.facilities} />
        </div>
        <div className="lg:col-span-4">
          <FacilityNetworkMap
            facilities={snapshot.facilities}
            predictions={snapshot.predictions}
            transfers={snapshot.transfers}
          />
        </div>
        <div className="lg:col-span-4">
          <AiRecommendationsPanel
            briefs={snapshot.ai_briefs}
            onTakeAction={onTakeBriefAction}
            onNavigate={onNavigate}
          />
        </div>
      </div>

      {/* Bottom 3-column bento matching mockup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5">
          <InventoryExpiryTable
            predictions={snapshot.predictions}
            onInspectPrediction={onInspectPrediction}
          />
        </div>
        <div className="lg:col-span-3">
          <RedistributionPlanCard
            transfer={featuredTransfer}
            onApprove={onApproveTransfer}
            onInspect={onInspectTransfer}
          />
        </div>
        <div className="lg:col-span-4">
          <ExpectedImpactCard impact={snapshot.impact} />
        </div>
      </div>
    </div>
  );
}
