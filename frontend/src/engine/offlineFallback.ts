import type {
  AiCopilotResponse,
  AiTransferBriefResponse,
  DashboardSnapshot,
  FdaShortageItem,
} from "../types/supply";

export const OFFLINE_FDA_SHORTAGES: FdaShortageItem[] = [
  { generic_name: "Insulin Glargine", status: "Regional Tightness", availability: "Cold-chain allocation", therapeutic_category: "Endocrinology", updated: "WHO EML Reference" },
  { generic_name: "Ceftriaxone Sodium Injection", status: "Active Monitoring", availability: "Lead time 3-5 days", therapeutic_category: "Anti-infective", updated: "WHO EML Reference" },
  { generic_name: "Epinephrine 1mg/mL Ampoules", status: "Critical Buffer", availability: "Intermittent backorder", therapeutic_category: "Emergency Care", updated: "WHO EML Reference" },
];

export function buildLocalCopilotFallback(snap: DashboardSnapshot): AiCopilotResponse {
  const topCrit = snap.predictions.find((p) => p.status === "critical");
  const topTrf = snap.transfers.find((t) => t.status === "recommended");
  const lines: string[] = [];
  if (topCrit) {
    lines.push(
      `Priority Risk: ${topCrit.facility_code} holds ${topCrit.current_stock}u of ${topCrit.medicine_name} (${topCrit.days_to_stockout}d stockout horizon).`
    );
  }
  if (topTrf) {
    lines.push(
      `Recommended LP Transfer (${topTrf.id}): Move ${topTrf.units}u from ${topTrf.from_facility_code} (Batch ${topTrf.batch_id}, ${topTrf.batch_expiry_days}d) to ${topTrf.to_facility_code}, rescuing ${topTrf.expiry_units_rescued} expiring units ($${topTrf.value_saved.toLocaleString()}).`
    );
  }
  if (lines.length === 0) {
    lines.push(`Network stable: ${snap.impact.total_inventory_units} total units active with 0 critical shortages.`);
  }
  return {
    answer: lines.join("\n\n"),
    mode: "grounded-fallback",
    model: "shadow-qwen (local fallback)",
    fallback_reason: "FastAPI backend unreachable",
    suggested_actions: topTrf
      ? [
          {
            action_type: "approve_transfer",
            target_id: topTrf.id,
            label: `Authorize ${topTrf.from_facility_code} → ${topTrf.to_facility_code} (${topTrf.units}u)`,
          },
        ]
      : [],
  };
}

export function buildLocalTransferBrief(transferId: string, snap: DashboardSnapshot): AiTransferBriefResponse {
  const trf = snap.transfers.find((t) => t.id === transferId);
  if (!trf) {
    throw new Error(`Transfer ${transferId} not found.`);
  }
  return {
    transfer_id: transferId,
    brief: `• Clinical Urgency: ${trf.to_facility_code} has ${trf.recipient_days_before}d left; moving ${trf.units}u extends coverage to ${trf.recipient_days_after}d.\n• FEFO Safety: Batch ${trf.batch_id} (${trf.batch_expiry_days}d) rescues ${trf.expiry_units_rescued} units while ${trf.from_facility_code} keeps ${trf.donor_days_after}d reserve.\n• Protected Value: ${trf.distance_km}km (${trf.transit_hours}h), saves $${trf.value_saved.toLocaleString()}.`,
    mode: "grounded-fallback",
    model: "shadow-qwen (local fallback)",
    fallback_reason: "FastAPI backend unreachable",
  };
}
