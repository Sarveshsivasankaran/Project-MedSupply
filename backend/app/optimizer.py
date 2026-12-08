"""Planner exports, executive decision briefs and network impact calculations."""

from __future__ import annotations

from app.models import (
    AiDecisionBrief,
    Facility,
    ImpactSummary,
    InventoryBatch,
    Medicine,
    ProcurementRecommendation,
    StockoutPrediction,
    TransferProposal,
)
from app.optimizer_lp import optimize_redistribution
from app.optimizer_metrics import (
    build_forecast_series,
    build_pair_prediction,
    compute_fefo_stranded,
    enrich_predictions_with_diagnostics,
    holt_forecast,
    short_med_name,
)
from app.procurement import plan_procurement

__all__ = [
    "build_forecast_series",
    "build_pair_prediction",
    "compute_fefo_stranded",
    "compute_impact",
    "enrich_predictions_with_diagnostics",
    "generate_ai_briefs",
    "holt_forecast",
    "optimize_redistribution",
    "plan_procurement",
    "short_med_name",
]


def _stockout_brief(pred: StockoutPrediction, transfers: list[TransferProposal]) -> AiDecisionBrief:
    """Create critical stockout decision brief linked to any matching transfer."""
    match = next(
        (
            t
            for t in transfers
            if t.to_facility_id == pred.facility_id
            and t.medicine_id == pred.medicine_id
            and t.status == "recommended"
        ),
        None,
    )
    action = (
        f"Approve transfer of {match.units} units from {match.from_facility_code}"
        if match
        else f"Issue immediate procurement order for {pred.medicine_name}"
    )
    return AiDecisionBrief(
        id=f"BRIEF-STK-{pred.facility_id}-{pred.medicine_id}",
        severity="critical",
        category="stockout",
        title=f"Prevent Stockout: {short_med_name(pred.medicine_name)}",
        summary=(
            f"{pred.facility_name} will deplete in {pred.days_to_stockout} days "
            f"({pred.current_stock} units left)."
        ),
        affected_facilities=[pred.facility_code],
        root_cause=(
            f"Daily consumption at {pred.daily_burn_rate}/day "
            f"({'+' if pred.burn_trend_pct >= 0 else ''}{pred.burn_trend_pct}% trend) "
            f"exceeds remaining shelf buffer."
        ),
        recommended_action=action,
        impact_metric=f"{pred.stockout_risk_pct}% stockout probability",
        target_id=match.id if match else pred.medicine_id,
    )


def generate_ai_briefs(
    predictions: list[StockoutPrediction],
    transfers: list[TransferProposal],
    procurements: list[ProcurementRecommendation],
) -> list[AiDecisionBrief]:
    """Assemble prioritized AI executive briefing cards across shortages, transfers, and POs."""
    briefs = [
        _stockout_brief(pred, transfers)
        for pred in [p for p in predictions if p.status == "critical"][:2]
    ]
    for trf in [x for x in transfers if x.status == "recommended"][:2]:
        briefs.append(
            AiDecisionBrief(
                id=f"BRIEF-TRF-{trf.id}",
                severity="opportunity",
                category="redistribution",
                title="Redistribute Surplus Resources",
                summary=(
                    f"Transfer {trf.units} units of {short_med_name(trf.medicine_name)} "
                    f"from {trf.from_facility_code} to {trf.to_facility_code}."
                ),
                affected_facilities=[trf.from_facility_code, trf.to_facility_code],
                root_cause=trf.rationale,
                recommended_action=(
                    f"Dispatch FEFO batch {trf.batch_id} ({trf.transit_hours}h transit)"
                ),
                impact_metric=f"${trf.value_saved:,.0f} value protected",
                target_id=trf.id,
            )
        )
    for po in [x for x in procurements if x.status == "recommended"][:1]:
        briefs.append(
            AiDecisionBrief(
                id=f"BRIEF-PO-{po.id}",
                severity="warning" if po.urgency == "immediate" else "info",
                category="procurement",
                title="Procurement Suggestion",
                summary=(
                    f"Order {po.recommended_order_units} units of "
                    f"{short_med_name(po.medicine_name)} "
                    f"for {po.facility_name} (Lead Time: {po.lead_time_days}d)."
                ),
                affected_facilities=[po.facility_name],
                root_cause=po.rationale,
                recommended_action=f"Issue EOQ Purchase Order (${po.estimated_cost:,.0f})",
                impact_metric=f"ROP {po.reorder_point} units",
                target_id=po.id,
            )
        )
    return briefs


def compute_impact(
    medicines: dict[str, Medicine],
    facilities: dict[str, Facility],
    batches: list[InventoryBatch],
    predictions: list[StockoutPrediction],
    transfers: list[TransferProposal],
    procurements: list[ProcurementRecommendation],
) -> ImpactSummary:
    """Compute top-level KPI rollup metrics across stockout risk,
    expiry rescue, and cost savings."""
    at_risk_preds = [p for p in predictions if p.days_to_stockout <= 7.0]
    active_transfers = [t for t in transfers if t.status != "dismissed"]
    covered_pairs = {(t.to_facility_id, t.medicine_id) for t in active_transfers} | {
        (po.facility_id, po.medicine_id) for po in procurements if po.status == "ordered"
    }
    covered_count = sum(1 for p in at_risk_preds if (p.facility_id, p.medicine_id) in covered_pairs)

    planned_share = 100 * covered_count / len(at_risk_preds) if at_risk_preds else 0
    total_stranded = sum(p.stranded_expiry_units for p in predictions)
    rescued_units = sum(t.expiry_units_rescued for t in active_transfers)
    rescue_share = 100 * rescued_units / total_stranded if total_stranded else 0
    stocked = sum(p.days_to_stockout > 7 for p in predictions)
    coverage = 100 * stocked / len(predictions) if predictions else 0

    return ImpactSummary(
        total_medicines_tracked=len(medicines),
        total_facilities=len(facilities),
        at_risk_stockout_count=len(at_risk_preds),
        expiring_soon_count=sum(1 for p in predictions if p.expiring_soon_units > 0),
        suggested_transfers_count=sum(1 for t in transfers if t.status == "recommended"),
        pending_procurement_count=sum(1 for p in procurements if p.status == "recommended"),
        stockout_risk_reduction_pct=round(planned_share, 1),
        waste_reduction_pct=round(rescue_share, 1),
        patient_coverage_pct=round(coverage, 1),
        total_value_saved=round(sum(t.value_saved for t in active_transfers), 2),
        units_rescued_from_expiry=rescued_units,
        total_inventory_units=sum(b.quantity for b in batches),
    )
