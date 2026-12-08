import { lazy, Suspense } from "react";
import type {
  AiHealthStatus,
  AiSuggestedAction,
  DashboardSnapshot,
  NavTab,
  StockoutPrediction,
  TransferProposal,
} from "../types/supply";

const AiCopilotModal = lazy(() => import("./AiCopilotModal").then((m) => ({ default: m.AiCopilotModal })));
const BatchInspectorModal = lazy(() =>
  import("./BatchInspectorModal").then((m) => ({ default: m.BatchInspectorModal }))
);
const StockAdjustModal = lazy(() =>
  import("./StockAdjustModal").then((m) => ({ default: m.StockAdjustModal }))
);
const TransferDrawer = lazy(() => import("./TransferDrawer").then((m) => ({ default: m.TransferDrawer })));
const CommandPalette = lazy(() =>
  import("./ui/boardui/CommandPalette").then((m) => ({ default: m.CommandPalette }))
);

interface AppModalsProps {
  snapshot: DashboardSnapshot;
  activeTab: NavTab;
  aiHealth: AiHealthStatus | null;
  commandOpen: boolean;
  copilotOpen: boolean;
  adjustOpen: boolean;
  selectedTransfer: TransferProposal | null;
  selectedPrediction: StockoutPrediction | null;
  onCloseCommand: () => void;
  onCloseCopilot: () => void;
  onCloseAdjust: () => void;
  onCloseTransfer: () => void;
  onClosePrediction: () => void;
  onNavigate: (tab: NavTab) => void;
  onSelectTransfer: (t: TransferProposal) => void;
  onSelectPrediction: (p: StockoutPrediction) => void;
  onTransferDecision: (id: string, decision: "approve" | "dismiss") => Promise<void>;
  onCopilotAction: (action: AiSuggestedAction) => Promise<void>;
  onAdjustStock: (payload: {
    facility_id: string;
    medicine_id: string;
    delta_units: number;
    expiry_days: number;
    reason: string;
  }) => Promise<void>;
}

export function AppModals({
  snapshot,
  activeTab,
  aiHealth,
  commandOpen,
  copilotOpen,
  adjustOpen,
  selectedTransfer,
  selectedPrediction,
  onCloseCommand,
  onCloseCopilot,
  onCloseAdjust,
  onCloseTransfer,
  onClosePrediction,
  onNavigate,
  onSelectTransfer,
  onSelectPrediction,
  onTransferDecision,
  onCopilotAction,
  onAdjustStock,
}: AppModalsProps) {
  return (
    <Suspense fallback={null}>
      {commandOpen && (
        <CommandPalette
          open={commandOpen}
          snapshot={snapshot}
          onClose={onCloseCommand}
          onNavigate={onNavigate}
          onSelectTransfer={onSelectTransfer}
          onSelectPrediction={onSelectPrediction}
        />
      )}
      {selectedTransfer && (
        <TransferDrawer
          transfer={selectedTransfer}
          snapshot={snapshot}
          onClose={onCloseTransfer}
          onDecision={onTransferDecision}
        />
      )}
      {copilotOpen && (
        <AiCopilotModal
          open={copilotOpen}
          snapshot={snapshot}
          aiHealth={aiHealth}
          activeTab={activeTab}
          onExecuteAction={onCopilotAction}
          onClose={onCloseCopilot}
        />
      )}
      {selectedPrediction && (
        <BatchInspectorModal prediction={selectedPrediction} onClose={onClosePrediction} />
      )}
      {adjustOpen && (
        <StockAdjustModal
          open={adjustOpen}
          facilities={snapshot.facilities}
          medicines={snapshot.medicines}
          onClose={onCloseAdjust}
          onSubmit={onAdjustStock}
        />
      )}
    </Suspense>
  );
}
