import { memo } from "react";
import { motion } from "motion/react";
import { AiDecisionHub } from "../components/AiDecisionHub";
import { ExpectedImpactCard } from "../components/ExpectedImpactCard";
import { FacilityNetworkMap } from "../components/FacilityNetworkMap";
import { InventoryExpiryTable } from "../components/InventoryExpiryTable";
import { StockoutForecastChart } from "../components/StockoutForecastChart";
import type { DashboardSnapshot, NavTab, StockoutPrediction, TransferProposal } from "../types/supply";

interface DashboardViewProps {
  snapshot: DashboardSnapshot;
  onNavigate: (tab: NavTab) => void;
  onApproveTransfer: (id: string) => void;
  onApproveProcurement: (id: string) => void;
  onDismissProcurement: (id: string) => void;
  onInspectTransfer: (transfer: TransferProposal) => void;
  onInspectPrediction: (pred: StockoutPrediction) => void;
}

export const DashboardView = memo(function DashboardView({
  snapshot,
  onNavigate,
  onApproveTransfer,
  onApproveProcurement,
  onDismissProcurement,
  onInspectTransfer,
  onInspectPrediction,
}: DashboardViewProps) {
  const featuredTransfer =
    snapshot.transfers.find((t) => t.status === "recommended") ?? snapshot.transfers[0];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-4"
    >
      {/* Row 1: Asymmetric 7 / 5 split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7">
          <StockoutForecastChart predictions={snapshot.predictions} facilities={snapshot.facilities} />
        </div>
        <div className="lg:col-span-5">
          <AiDecisionHub
            snapshot={snapshot}
            onApproveTransfer={onApproveTransfer}
            onApproveProcurement={onApproveProcurement}
            onDismissProcurement={onDismissProcurement}
            onInspectTransfer={onInspectTransfer}
            onNavigate={onNavigate}
          />
        </div>
      </div>

      {/* Row 2: Asymmetric 5 / 4 / 3 split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-5">
          <FacilityNetworkMap
            facilities={snapshot.facilities}
            predictions={snapshot.predictions}
            transfers={snapshot.transfers}
          />
        </div>
        <div className="lg:col-span-4">
          <InventoryExpiryTable
            predictions={snapshot.predictions}
            onInspectPrediction={onInspectPrediction}
          />
        </div>
        <div className="lg:col-span-3">
          <ExpectedImpactCard
            impact={snapshot.impact}
            featuredTransfer={featuredTransfer}
            onApproveTransfer={onApproveTransfer}
            onInspectTransfer={onInspectTransfer}
          />
        </div>
      </div>
    </motion.div>
  );
});
