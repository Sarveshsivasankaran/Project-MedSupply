"""Lot-aware supplier planning for a facility and medicine over the supplier lead time."""

from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Literal

from app.intelligence import compute_criticality_safety_stock
from app.models import (
    InTransitShipment,
    Medicine,
    PendingPurchaseOrder,
    ProcurementRecommendation,
    StockoutPrediction,
    TransferProposal,
)


@dataclass(frozen=True)
class Receipt:
    """A single scheduled receipt of medicine units into a facility pool."""

    arrival: int
    expiry: int
    units: int


@dataclass
class Supply:
    """Aggregated supply position for one facility-medicine pair."""

    receipts: list[Receipt] = field(default_factory=list)
    proposed: int = 0
    completed_orders: int = 0
    open_order: PendingPurchaseOrder | None = None


def _index_supply(
    transfers: list[TransferProposal],
    orders: list[PendingPurchaseOrder],
    shipments: list[InTransitShipment],
) -> dict[tuple[str, str], Supply]:
    supply: defaultdict[tuple[str, str], Supply] = defaultdict(Supply)
    for offer in transfers:
        if offer.status == "recommended":
            supply[offer.to_facility_id, offer.medicine_id].proposed += offer.units
    for trip in shipments:
        if trip.status == "in_transit":
            expiry = trip.days_remaining + trip.batch_expiry_days - trip.eta_days
            supply[trip.to_facility_id, trip.medicine_id].receipts.append(
                Receipt(trip.days_remaining, expiry, trip.units)
            )
    for order in orders:
        destination = supply[order.facility_id, order.medicine_id]
        if order.status == "received":
            destination.completed_orders += 1
        else:
            destination.open_order = order
            destination.receipts.append(
                Receipt(order.days_remaining, order.days_remaining + 179, order.units)
            )
    return supply


def project_supply(
    lots: list[Receipt], daily_demand: float, lead: int
) -> tuple[int, int, int | None]:
    """Return usable inventory position, unmet units and first gap day before a new PO arrives.

    Days are relative to today. Receipts arrive before demand. A lot cannot be used
    on its expiry day. Work on a private balance so forecasts never mutate inventory.
    """
    ordered = sorted(lots, key=lambda lot: lot.expiry)
    balances = [float(lot.units) for lot in ordered]
    shortage = 0.0
    first_gap = None
    for day in range(1, lead):
        needed = daily_demand
        for i, lot in enumerate(ordered):
            if lot.arrival <= day < lot.expiry:
                used = min(balances[i], needed)
                balances[i] -= used
                needed -= used
                if needed <= 0:
                    break
        if needed > 1e-8:
            first_gap = first_gap or day
            shortage += needed
    consumed = sum(lot.units for lot in ordered) - sum(balances)
    usable_at_delivery = sum(
        qty for lot, qty in zip(ordered, balances, strict=True) if lot.arrival <= lead < lot.expiry
    )
    return math.floor(consumed + usable_at_delivery + 1e-8), math.ceil(shortage - 1e-8), first_gap


def _build_po_recommendation(
    pred: StockoutPrediction,
    med: Medicine,
    supply: Supply,
    lead_time_delay_days: int,
    po_decisions: dict[str, Literal["recommended", "ordered", "dismissed"]],
) -> ProcurementRecommendation | None:
    """Evaluate reorder point and EOQ formula for a single facility-medicine pair."""
    eff_lead = med.lead_time_days + lead_time_delay_days
    lots = [Receipt(0, batch.expiry_days, batch.quantity) for batch in pred.batches]
    effective_stock, shortage, first_gap = project_supply(
        lots + supply.receipts, pred.daily_burn_rate, eff_lead
    )
    inbound = sum(
        r.units for r in supply.receipts if r.arrival <= eff_lead and r.expiry > r.arrival
    )
    safety_stock, svc_pct, rop = compute_criticality_safety_stock(
        pred.daily_burn_rate, eff_lead, med.criticality
    )
    annual_holding = max(0.5, med.holding_cost_per_unit_day * 365.0)
    raw_eoq = math.sqrt((2.0 * pred.daily_burn_rate * 365.0 * 45.0) / annual_holding)
    eoq = int(math.ceil(max(med.min_order_qty, round(raw_eoq)) / 10.0) * 10)
    if effective_stock > rop and not supply.open_order:
        return None
    deficit = max(0, rop + int(pred.daily_burn_rate * 14) - effective_stock)
    order_qty = max(med.min_order_qty, eoq, int(math.ceil(deficit / 10.0) * 10))
    urgency: Literal["immediate", "scheduled"] = (
        "immediate"
        if shortage or effective_stock <= pred.daily_burn_rate * (eff_lead + 3)
        else "scheduled"
    )
    poid = f"PO-{med.id.upper()}-{pred.facility_code}"
    if supply.completed_orders:
        poid += f"-R{supply.completed_orders + 1}"
    if supply.open_order:
        poid = supply.open_order.po_id
        order_qty = supply.open_order.units
    return ProcurementRecommendation(
        id=poid,
        medicine_id=med.id,
        medicine_name=med.name,
        facility_id=pred.facility_id,
        facility_name=pred.facility_name,
        current_stock=pred.current_stock,
        inbound_transfer_units=inbound,
        proposed_transfer_units=supply.proposed,
        pre_delivery_shortfall_units=shortage,
        first_uncovered_day=first_gap,
        daily_demand=pred.daily_burn_rate,
        reorder_point=rop,
        safety_stock=safety_stock,
        service_level_pct=svc_pct,
        eoq_units=eoq,
        recommended_order_units=order_qty,
        lead_time_days=eff_lead,
        open_order_eta_days=supply.open_order.days_remaining if supply.open_order else None,
        estimated_cost=round(order_qty * med.unit_cost, 2),
        urgency=urgency,
        rationale=(
            f"Usable inventory through day {eff_lead} is {effective_stock} {med.unit}. "
            f"The reorder point is {rop} at forecast demand of {pred.daily_burn_rate}/day."
        ),
        status="ordered" if supply.open_order else po_decisions.get(poid, "recommended"),
    )


def plan_procurement(
    medicines: dict[str, Medicine],
    pred_map: dict[tuple[str, str], StockoutPrediction],
    transfers: list[TransferProposal],
    pending_orders: list[PendingPurchaseOrder],
    po_decisions: dict[str, Literal["recommended", "ordered", "dismissed"]],
    lead_time_delay_days: int,
    shipments: list[InTransitShipment] | None = None,
) -> list[ProcurementRecommendation]:
    """Size supplier orders independently of unapproved transfer offers."""
    supply = _index_supply(transfers, pending_orders, shipments or [])
    recommendations = []
    for key, pred in pred_map.items():
        rec = _build_po_recommendation(
            pred,
            medicines[pred.medicine_id],
            supply.get(key, Supply()),
            lead_time_delay_days,
            po_decisions,
        )
        if rec:
            recommendations.append(rec)
    return sorted(
        recommendations, key=lambda rec: (rec.urgency != "immediate", -rec.estimated_cost)
    )
