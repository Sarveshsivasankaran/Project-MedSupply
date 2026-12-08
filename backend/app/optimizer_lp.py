"""SciPy HiGHS Linear Program solver for inter-facility FEFO medicine redistribution."""

from __future__ import annotations

import math
from typing import Literal

import numpy as np
from scipy.optimize import linprog

from app.intelligence import haversine_km
from app.models import (
    Facility,
    InTransitShipment,
    InventoryBatch,
    Medicine,
    SimulationConfig,
    StockoutPrediction,
    TransferProposal,
)

_PRIORITY_RANK: dict[str, int] = {"critical": 0, "high": 1, "moderate": 2}
_MAX_CORRIDOR_KM = 450.0


def _collect_lp_candidates(
    med: Medicine,
    facilities: dict[str, Facility],
    pred_map: dict[tuple[str, str], StockoutPrediction],
    in_transit: list[InTransitShipment],
    config: SimulationConfig,
) -> tuple[list[tuple[StockoutPrediction, int, InventoryBatch]], list[tuple[StockoutPrediction, int]]]:
    """Identify P80-safe donor hubs and net-of-transit recipient clinics for one medicine."""
    donors: list[tuple[StockoutPrediction, int, InventoryBatch]] = []
    recipients: list[tuple[StockoutPrediction, int]] = []
    for fid, fac in facilities.items():
        if config.blocked_facility_id == fid or (med.cold_chain_required and not fac.cold_chain_capable):
            continue
        pred = pred_map.get((fid, med.id))
        if not pred:
            continue

        min_keep = math.ceil(max(pred.daily_burn_rate, pred.p80_daily_burn) * config.donor_min_buffer_days)
        surplus_cap = max(0, pred.current_stock - min_keep)
        if surplus_cap >= 8 and pred.batches:
            viable = [b for b in pred.batches if b.expiry_days >= 6 and b.quantity > 0]
            if viable:
                donors.append((pred, surplus_cap, viable[0]))

        inbound = sum(s.units for s in in_transit if s.to_facility_id == fid and s.medicine_id == med.id and s.status == "in_transit")
        target_stock = math.ceil(pred.daily_burn_rate * (config.safety_buffer_days + 12))
        if pred.status in ("critical", "warning") or pred.days_to_stockout < config.safety_buffer_days + 5:
            need = max(0, target_stock - (pred.current_stock + inbound))
            if need >= 5:
                recipients.append((pred, need))
    return donors, recipients


def _build_lp_constraints(
    donors: list[tuple[StockoutPrediction, int, InventoryBatch]],
    recipients: list[tuple[StockoutPrediction, int]],
) -> tuple[np.ndarray, np.ndarray]:
    """Build donor capacity and recipient demand inequality matrices for HiGHS linprog."""
    n_d, n_r = len(donors), len(recipients)
    num_vars = n_d * n_r
    a_ub: list[np.ndarray] = []
    b_ub: list[float] = []
    for i, (_, d_cap, _) in enumerate(donors):
        row = np.zeros(num_vars)
        row[i * n_r : (i + 1) * n_r] = 1.0
        a_ub.append(row)
        b_ub.append(float(d_cap))
    for j, (_, r_need) in enumerate(recipients):
        row = np.zeros(num_vars)
        for i in range(n_d):
            row[i * n_r + j] = 1.0
        a_ub.append(row)
        b_ub.append(float(r_need))
    return np.array(a_ub), np.array(b_ub)


def _solve_medicine_lp(
    med: Medicine,
    donors: list[tuple[StockoutPrediction, int, InventoryBatch]],
    recipients: list[tuple[StockoutPrediction, int]],
    facilities: dict[str, Facility],
) -> np.ndarray | None:
    """Formulate and solve the HiGHS transportation LP for one medicine."""
    n_r = len(recipients)
    c = np.zeros(len(donors) * n_r)
    bounds: list[tuple[int, int]] = []
    cold_surcharge = 1.25 if med.cold_chain_required else 0.45

    for i, (d_pred, d_cap, d_batch) in enumerate(donors):
        d_fac = facilities[d_pred.facility_id]
        for j, (r_pred, r_need) in enumerate(recipients):
            idx = i * n_r + j
            dist_km = haversine_km(d_fac, facilities[r_pred.facility_id])
            transit_hours = max(0.8, dist_km / 42.0 + 0.6)
            corridor_bad = (
                d_pred.facility_id == r_pred.facility_id
                or (transit_hours / 24.0) >= max(1, d_batch.expiry_days - 1)
                or dist_km > _MAX_CORRIDOR_KM
            )
            if corridor_bad:
                c[idx] = 1e6
                bounds.append((0, 0))
                continue
            urgency_rew = (25.0 if r_pred.status == "critical" else 14.0) + max(0.0, 12.0 - r_pred.days_to_stockout) * 1.5
            expiry_rew = 16.0 if d_pred.stranded_expiry_units > 0 or d_batch.expiry_days <= 30 else 2.0
            c[idx] = (dist_km * 0.14 + cold_surcharge) - urgency_rew - expiry_rew
            bounds.append((0, min(d_cap, r_need)))

    a_ub, b_ub = _build_lp_constraints(donors, recipients)
    res = linprog(c, A_ub=a_ub, b_ub=b_ub, bounds=bounds, method="highs")
    return res.x if res.success else None


def _format_transfer_rationale(
    med: Medicine,
    d_fac: Facility,
    r_fac: Facility,
    d_pred: StockoutPrediction,
    r_pred: StockoutPrediction,
    d_batch: InventoryBatch,
    rescued: int,
    r_days_after: float,
    d_days_after: float,
) -> tuple[str, str]:
    """Format human-readable LP rationale and counterfactual impact copy."""
    expiry_clause = (
        f" Utilizing FEFO Batch {d_batch.batch_id} (expires in {d_batch.expiry_days}d) rescues {rescued} stranded units from wastage."
        if rescued > 0
        else f" Dispatched from FEFO Batch {d_batch.batch_id} ({d_batch.expiry_days}d remaining shelf life)."
    )
    donor_cover = round(d_pred.current_stock / max(0.1, d_pred.daily_burn_rate), 1)
    rationale = (
        f"{r_fac.name} faces stockout in {r_pred.days_to_stockout} days ({r_pred.current_stock} {med.unit} at {r_pred.daily_burn_rate}/day). "
        f"{d_fac.name} holds {d_pred.current_stock} {med.unit} ({donor_cover} days supply)." + expiry_clause
    )
    counterfactual = (
        f"Without transfer: {r_fac.code} runs dry in {r_pred.days_to_stockout}d"
        + (f" and {rescued} units expire unused at {d_fac.code}." if rescued > 0 else ".")
        + f" With transfer: {r_fac.code} extends to {r_days_after}d coverage while {d_fac.code} retains {d_days_after}d buffer."
    )
    return rationale, counterfactual


def _build_transfer_proposal(
    med: Medicine,
    d_pred: StockoutPrediction,
    d_batch: InventoryBatch,
    r_pred: StockoutPrediction,
    qty: int,
    facilities: dict[str, Facility],
    config: SimulationConfig,
    transfer_decisions: dict[str, Literal["recommended", "approved", "dismissed"]],
) -> TransferProposal:
    """Create a TransferProposal with counterfactual proof and P80 safety verification."""
    d_fac, r_fac = facilities[d_pred.facility_id], facilities[r_pred.facility_id]
    dist_km = haversine_km(d_fac, r_fac)
    transit_hours = round(max(0.8, dist_km / 42.0 + 0.6), 1)
    cold_ok = (not med.cold_chain_required) or (d_fac.cold_chain_capable and r_fac.cold_chain_capable)
    rescued = min(qty, d_pred.stranded_expiry_units) if d_batch.expiry_days <= config.expiry_warning_days else 0
    r_days_after = round((r_pred.current_stock + qty) / max(0.1, r_pred.daily_burn_rate), 1)
    d_days_after = round((d_pred.current_stock - qty) / max(0.1, d_pred.daily_burn_rate), 1)
    donor_keep = math.ceil(max(d_pred.daily_burn_rate, d_pred.p80_daily_burn) * config.donor_min_buffer_days)
    pid = f"TRF-{med.id.upper()}-{d_fac.code}-{r_fac.code}"
    priority: Literal["critical", "high", "moderate"] = (
        "critical" if r_pred.days_to_stockout <= 5.0 else ("high" if r_pred.status == "warning" or rescued > 0 else "moderate")
    )
    rationale, counterfactual = _format_transfer_rationale(med, d_fac, r_fac, d_pred, r_pred, d_batch, rescued, r_days_after, d_days_after)
    return TransferProposal(
        id=pid,
        medicine_id=med.id,
        medicine_name=med.name,
        from_facility_id=d_fac.id,
        from_facility_name=d_fac.name,
        from_facility_code=d_fac.code,
        to_facility_id=r_fac.id,
        to_facility_name=r_fac.name,
        to_facility_code=r_fac.code,
        units=qty,
        batch_id=d_batch.batch_id,
        batch_expiry_days=d_batch.expiry_days,
        distance_km=dist_km,
        transit_hours=transit_hours,
        cold_chain_verified=cold_ok,
        transport_cost=round(qty * (dist_km * 0.14 + (1.25 if med.cold_chain_required else 0.45)), 2),
        expiry_units_rescued=rescued,
        value_saved=round(rescued * med.unit_cost + qty * med.unit_cost * 0.45, 2),
        recipient_stock_before=r_pred.current_stock,
        recipient_days_before=r_pred.days_to_stockout,
        recipient_days_after=r_days_after,
        donor_stock_before=d_pred.current_stock,
        donor_days_after=d_days_after,
        p80_donor_safe=(d_pred.current_stock - qty) >= donor_keep,
        priority=priority,
        rationale=rationale,
        counterfactual=counterfactual,
        status=transfer_decisions.get(pid, "recommended"),
    )


def optimize_redistribution(
    medicines: dict[str, Medicine],
    facilities: dict[str, Facility],
    pred_map: dict[tuple[str, str], StockoutPrediction],
    in_transit: list[InTransitShipment],
    transfer_decisions: dict[str, Literal["recommended", "approved", "dismissed"]],
    config: SimulationConfig,
) -> list[TransferProposal]:
    """Solve optimal inter-facility FEFO redistributions across every medicine."""
    proposals: list[TransferProposal] = []
    for med in medicines.values():
        donors, recipients = _collect_lp_candidates(med, facilities, pred_map, in_transit, config)
        if not donors or not recipients:
            continue
        solution = _solve_medicine_lp(med, donors, recipients, facilities)
        if solution is None:
            continue
        n_r = len(recipients)
        for i, (d_pred, _, d_batch) in enumerate(donors):
            for j, (r_pred, _) in enumerate(recipients):
                qty = int(round(solution[i * n_r + j]))
                if qty >= 5:
                    proposals.append(_build_transfer_proposal(med, d_pred, d_batch, r_pred, qty, facilities, config, transfer_decisions))

    proposals.sort(key=lambda t: (_PRIORITY_RANK[t.priority], -t.value_saved))
    return proposals
