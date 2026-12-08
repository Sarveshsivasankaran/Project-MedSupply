"""Digital Twin FEFO depletion, transit delivery, and supplier PO receipt helpers."""

from __future__ import annotations

from collections.abc import Callable

from app.data_seed import sim_date_str
from app.models import (
    ConsumptionProfile,
    Facility,
    InTransitShipment,
    InventoryBatch,
    Medicine,
    PendingPurchaseOrder,
    SimulationConfig,
)
from app.optimizer import short_med_name


def deduct_fefo_batches(
    batch_pool: list[InventoryBatch],
    facility_id: str,
    medicine_id: str,
    units_needed: int,
    current_day: int,
) -> tuple[int, str]:
    """Deduct units greedily in ascending expiry order.

    Return `(remaining_unmet, earliest_date)`.
    """
    ordered = sorted(
        (
            b
            for b in batch_pool
            if b.facility_id == facility_id and b.medicine_id == medicine_id and b.quantity > 0
        ),
        key=lambda b: b.expiry_days,
    )
    earliest_date = ordered[0].expiry_date if ordered else sim_date_str(current_day + 30)
    remaining = max(0, units_needed)
    for batch in ordered:
        if remaining <= 0:
            break
        take = min(batch.quantity, remaining)
        batch.quantity -= take
        remaining -= take
    return remaining, earliest_date


def age_and_expire_batches(
    batch_pool: list[InventoryBatch],
    medicines: dict[str, Medicine],
    facilities: dict[str, Facility],
    is_baseline: bool,
    record_audit: Callable[..., None],
) -> tuple[int, float]:
    """Decrement batch shelf-lives by 1 day and tally expired waste."""
    expired_units, waste_value = 0, 0.0
    for batch in batch_pool:
        if batch.quantity <= 0:
            continue
        batch.expiry_days -= 1
        if batch.expiry_days > 0:
            continue
        med = medicines.get(batch.medicine_id)
        cost = med.unit_cost if med else 20.0
        expired_units += batch.quantity
        waste_value += batch.quantity * cost
        if not is_baseline:
            record_audit(
                "expiry_waste",
                f"Lot Expired: {batch.batch_id} ({batch.quantity}u)",
                f"{facilities[batch.facility_id].code} • {med.name if med else batch.medicine_id}",
                value_impact=round(batch.quantity * cost, 2),
            )
        batch.quantity = 0
    return expired_units, waste_value


def consume_one_day(
    batch_pool: list[InventoryBatch],
    consumption: dict[tuple[str, str], ConsumptionProfile],
    medicines: dict[str, Medicine],
    facilities: dict[str, Facility],
    config: SimulationConfig,
    current_day: int,
    is_baseline: bool,
    record_audit: Callable[..., None],
) -> tuple[int, float, int, float]:
    """Simulate one day of expiration and FEFO consumption across one twin pool."""
    expired_units, waste_value = age_and_expire_batches(
        batch_pool, medicines, facilities, is_baseline, record_audit
    )
    stockout_events, missed_doses = 0, 0.0
    for (fid, mid), profile in consumption.items():
        surge_mult = 1.0 + (
            config.surge_pct / 100.0 if config.surge_facility_id in (None, "", fid) else 0.0
        )
        daily_need = max(1, int(round(profile.base_daily_demand * surge_mult)))
        unmet, _ = deduct_fefo_batches(batch_pool, fid, mid, daily_need, current_day)
        if unmet > 0:
            stockout_events += 1
            missed_doses += unmet
            if not is_baseline:
                med = medicines[mid]
                record_audit(
                    "stockout_event",
                    f"Stockout @ {facilities[fid].code}: {short_med_name(med.name)}",
                    f"{unmet} {med.unit} unmet clinical demand",
                )
    return stockout_events, missed_doses, expired_units, waste_value


def deliver_arriving_shipments(
    in_transit: list[InTransitShipment],
    batches: list[InventoryBatch],
    current_day: int,
    record_audit: Callable[..., None],
) -> None:
    """Advance in-transit shipments by 1 day and credit arrived FEFO batches."""
    for shp in in_transit:
        if shp.status != "in_transit":
            continue
        shp.days_remaining = max(0, shp.days_remaining - 1)
        if shp.days_remaining > 0:
            continue
        shp.status = "delivered"
        rem_expiry = shp.batch_expiry_days - shp.eta_days
        batches.append(
            InventoryBatch(
                batch_id=f"{shp.batch_id}-{shp.id}",
                facility_id=shp.to_facility_id,
                medicine_id=shp.medicine_id,
                quantity=shp.units,
                expiry_days=rem_expiry + 1,  # Both twins age stock once during today's consumption.
                expiry_date=sim_date_str(current_day + rem_expiry),
                lot_number=shp.lot_number or shp.batch_id,
            )
        )
        record_audit(
            "transfer_delivered",
            f"Transfer Delivered: {shp.units}u {short_med_name(shp.medicine_name)}",
            f"{shp.from_facility_code} → {shp.to_facility_code}",
        )


def receive_arriving_orders(
    pending_orders: list[PendingPurchaseOrder],
    batches: list[InventoryBatch],
    current_day: int,
    record_audit: Callable[..., None],
) -> None:
    """Advance open supplier POs by 1 day and credit fresh batches upon arrival."""
    for ord_item in pending_orders:
        if ord_item.status != "ordered":
            continue
        ord_item.days_remaining = max(0, ord_item.days_remaining - 1)
        if ord_item.days_remaining > 0:
            continue
        ord_item.status = "received"
        batches.append(
            InventoryBatch(
                batch_id=f"PO-{ord_item.id}",
                facility_id=ord_item.facility_id,
                medicine_id=ord_item.medicine_id,
                quantity=ord_item.units,
                expiry_days=180,
                expiry_date=sim_date_str(current_day + 180),
                lot_number=ord_item.po_id,
            )
        )
        record_audit(
            "po_received",
            f"Supplier Order Received: {ord_item.units}u {short_med_name(ord_item.medicine_name)}",
            f"Stocked at {ord_item.facility_code} ({ord_item.po_id})",
            value_impact=ord_item.estimated_cost,
        )


def apply_stock_adjustment_pools(
    pools: tuple[list[InventoryBatch], list[InventoryBatch]],
    facility_id: str,
    medicine_id: str,
    delta_units: int,
    expiry_days: int,
    current_day: int,
) -> None:
    """Credit positive stock receipt or FEFO deduct negative drawdown across both twin pools."""
    if delta_units >= 0:
        exp_date = sim_date_str(current_day + expiry_days)
        for prefix, pool in zip(("ADJ", "ADJ-B"), pools, strict=True):
            pool.append(
                InventoryBatch(
                    batch_id=f"{prefix}-{len(pool) + 1:03d}",
                    facility_id=facility_id,
                    medicine_id=medicine_id,
                    quantity=delta_units,
                    expiry_days=expiry_days,
                    expiry_date=exp_date,
                    lot_number="MANUAL-ADJ",
                )
            )
    else:
        for pool in pools:
            deduct_fefo_batches(pool, facility_id, medicine_id, abs(delta_units), current_day)
