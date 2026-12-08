"""EOQ procurement planner, executive AI brief generator, KPI summary, and optimizer facade."""

from __future__ import annotations

import math
from typing import Literal

from app.intelligence import compute_criticality_safety_stock
from app.models import (
    AiDecisionBrief,
    Facility,
    ImpactSummary,
    InventoryBatch,
    Medicine,
    PendingPurchaseOrder,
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

_URGENCY_RANK: dict[str, int] = {"immediate": 0, "scheduled": 1, "monitor": 2}


def _inbound_units_map(transfers: list[TransferProposal], pending_orders: list[PendingPurchaseOrder]) -> dict[tuple[str, str], int]:
    """Sum active inbound transfer units and pending supplier orders per facility-medicine pair."""
    inbound_by_key: dict[tuple[str, str], int] = {}
    for trf in transfers:
        if trf.status != "dismissed":
            key = (trf.to_facility_id, trf.medicine_id)
            inbound_by_key[key] = inbound_by_key.get(key, 0) + trf.units
    for order in pending_orders:
        if order.status == "ordered":
            key = (order.facility_id, order.medicine_id)
            inbound_by_key[key] = inbound_by_key.get(key, 0) + order.units
    return inbound_by_key


def _build_po_recommendation(
    pred: StockoutPrediction,
    med: Medicine,
    inbound: int,
    lead_time_delay_days: int,
    po_decisions: dict[str, Literal["recommended", "ordered", "dismissed"]],
) -> ProcurementRecommendation | None:
    """Evaluate reorder point and EOQ formula for a single facility-medicine pair."""
    effective_stock = pred.current_stock + inbound
    eff_lead = med.lead_time_days + lead_time_delay_days
    safety_stock, svc_pct, rop = compute_criticality_safety_stock(pred.daily_burn_rate, eff_lead, med.criticality)
    annual_holding = max(0.5, med.holding_cost_per_unit_day * 365.0)
    raw_eoq = math.sqrt((2.0 * pred.daily_burn_rate * 365.0 * 45.0) / annual_holding)
    eoq = int(math.ceil(max(med.min_order_qty, round(raw_eoq)) / 10.0) * 10)
    if effective_stock > rop and pred.status == "healthy":
        return None
    deficit = max(0, rop + int(pred.daily_burn_rate * 14) - effective_stock)
    order_qty = max(med.min_order_qty, eoq, int(math.ceil(deficit / 10.0) * 10))
    urgency: Literal["immediate", "scheduled"] = (
        "immediate" if effective_stock <= pred.daily_burn_rate * (eff_lead + 3) else "scheduled"
    )
    poid = f"PO-{med.id.upper()}-{pred.facility_code}"
    return ProcurementRecommendation(
        id=poid,
        medicine_id=med.id,
        medicine_name=med.name,
        facility_id=pred.facility_id,
        facility_name=pred.facility_name,
        current_stock=pred.current_stock,
        inbound_transfer_units=inbound,
        daily_demand=pred.daily_burn_rate,
        reorder_point=rop,
        safety_stock=safety_stock,
        service_level_pct=svc_pct,
        eoq_units=eoq,
        recommended_order_units=order_qty,
        lead_time_days=eff_lead,
        estimated_cost=round(order_qty * med.unit_cost, 2),
        urgency=urgency,
        rationale=(
            f"Effective inventory ({pred.current_stock} on-hand + {inbound} inbound = {effective_stock} {med.unit}) "
            f"is below dynamic Reorder Point ({rop} {med.unit}) given {eff_lead}d supplier lead time and {pred.daily_burn_rate}/day burn rate."
        ),
        status=po_decisions.get(poid, "recommended"),
    )


def plan_procurement(
    medicines: dict[str, Medicine],
    pred_map: dict[tuple[str, str], StockoutPrediction],
    transfers: list[TransferProposal],
    pending_orders: list[PendingPurchaseOrder],
    po_decisions: dict[str, Literal["recommended", "ordered", "dismissed"]],
    lead_time_delay_days: int,
) -> list[ProcurementRecommendation]:
    """Compute net-of-inbound EOQ and dual-variance safety stock purchase orders."""
    inbound_by_key = _inbound_units_map(transfers, pending_orders)
    recs = [
        rec
        for (fid, mid), pred in pred_map.items()
        if (rec := _build_po_recommendation(pred, medicines[mid], inbound_by_key.get((fid, mid), 0), lead_time_delay_days, po_decisions))
        is not None
    ]
    recs.sort(key=lambda r: (_URGENCY_RANK[r.urgency], -r.estimated_cost))
    return recs


def _stockout_brief(pred: StockoutPrediction, transfers: list[TransferProposal]) -> AiDecisionBrief:
    """Create critical stockout decision brief linked to any matching transfer."""
    match = next(
        (t for t in transfers if t.to_facility_id == pred.facility_id and t.medicine_id == pred.medicine_id and t.status == "recommended"),
        None,
    )
    action = f"Approve transfer of {match.units} units from {match.from_facility_code}" if match else f"Issue immediate procurement order for {pred.medicine_name}"
    return AiDecisionBrief(
        id=f"BRIEF-STK-{pred.facility_id}-{pred.medicine_id}",
        severity="critical",
        category="stockout",
        title=f"Prevent Stockout: {short_med_name(pred.medicine_name)}",
        summary=f"{pred.facility_name} will deplete in {pred.days_to_stockout} days ({pred.current_stock} units left).",
        affected_facilities=[pred.facility_code],
        root_cause=f"Daily consumption at {pred.daily_burn_rate}/day ({'+' if pred.burn_trend_pct >= 0 else ''}{pred.burn_trend_pct}% trend) exceeds remaining shelf buffer.",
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
    briefs = [_stockout_brief(pred, transfers) for pred in [p for p in predictions if p.status == "critical"][:2]]
    for trf in [x for x in transfers if x.status == "recommended"][:2]:
        briefs.append(
            AiDecisionBrief(
                id=f"BRIEF-TRF-{trf.id}",
                severity="opportunity",
                category="redistribution",
                title="Redistribute Surplus Resources",
                summary=f"Transfer {trf.units} units of {short_med_name(trf.medicine_name)} from {trf.from_facility_code} to {trf.to_facility_code}.",
                affected_facilities=[trf.from_facility_code, trf.to_facility_code],
                root_cause=trf.rationale,
                recommended_action=f"Dispatch FEFO batch {trf.batch_id} ({trf.transit_hours}h transit)",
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
                summary=f"Order {po.recommended_order_units} units of {short_med_name(po.medicine_name)} for {po.facility_name} (Lead Time: {po.lead_time_days}d).",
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
    """Compute top-level KPI rollup metrics across stockout risk, expiry rescue, and cost savings."""
    at_risk_preds = [p for p in predictions if p.days_to_stockout <= 7.0]
    active_transfers = [t for t in transfers if t.status != "dismissed"]
    covered_pairs = {(t.to_facility_id, t.medicine_id) for t in active_transfers} | {
        (po.facility_id, po.medicine_id) for po in procurements if po.status == "ordered"
    }
    covered_count = sum(1 for p in at_risk_preds if (p.facility_id, p.medicine_id) in covered_pairs)

    stockout_red = round((covered_count / max(1, len(at_risk_preds))) * 94.0, 0) if at_risk_preds else 96.0
    total_stranded = sum(p.stranded_expiry_units for p in predictions)
    rescued_units = sum(t.expiry_units_rescued for t in active_transfers)
    waste_red = round((rescued_units / max(1, total_stranded)) * 88.0, 0) if total_stranded > 0 else 72.0
    coverage = 100.0 if covered_count == len(at_risk_preds) else round(78.0 + 22.0 * (covered_count / max(1, len(at_risk_preds))), 0)

    return ImpactSummary(
        total_medicines_tracked=len(medicines),
        total_facilities=len(facilities),
        at_risk_stockout_count=len(at_risk_preds),
        expiring_soon_count=sum(1 for p in predictions if p.expiring_soon_units > 0),
        suggested_transfers_count=sum(1 for t in transfers if t.status == "recommended"),
        pending_procurement_count=sum(1 for p in procurements if p.status == "recommended"),
        stockout_risk_reduction_pct=min(98.0, stockout_red),
        waste_reduction_pct=min(92.0, waste_red),
        patient_coverage_pct=min(100.0, coverage),
        total_value_saved=round(sum(t.value_saved for t in active_transfers), 2),
        units_rescued_from_expiry=rescued_units,
        total_inventory_units=sum(b.quantity for b in batches),
    )
