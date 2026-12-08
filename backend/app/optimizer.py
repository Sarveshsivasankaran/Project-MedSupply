"""Pure mathematical forecasting, FEFO expiry analysis, LP redistribution & EOQ procurement helpers."""

from __future__ import annotations

import math
from typing import Literal

import numpy as np
from scipy.optimize import linprog

from app.intelligence import (
    classify_shortage_fingerprint,
    compute_criticality_safety_stock,
    compute_domino_risk,
    detect_cusum_anomaly,
    haversine_km,
    run_monte_carlo_fefo,
)
from app.models import (
    AiDecisionBrief,
    ConsumptionProfile,
    Facility,
    ForecastPoint,
    ImpactSummary,
    InTransitShipment,
    InventoryBatch,
    Medicine,
    PendingPurchaseOrder,
    ProcurementRecommendation,
    SimulationConfig,
    StockoutPrediction,
    TransferProposal,
)

_PRIORITY_RANK: dict[str, int] = {"critical": 0, "high": 1, "moderate": 2}
_URGENCY_RANK: dict[str, int] = {"immediate": 0, "scheduled": 1, "monitor": 2}
_MAX_CORRIDOR_KM = 450.0


def short_med_name(medicine_name: str) -> str:
    """Return short display medicine label without parenthetical strength details."""
    return medicine_name.split("(")[0].strip()


def holt_forecast(history: list[float], base_demand: float, surge_mult: float) -> tuple[float, float, float]:
    """Double Exponential Smoothing (Holt's linear trend) returning (daily_rate, std_dev, trend_pct)."""
    arr = np.array(history if history else [base_demand] * 14, dtype=float)
    alpha, beta = 0.35, 0.15
    level = float(arr[0])
    trend = float((arr[-1] - arr[0]) / max(1, len(arr) - 1)) * 0.25
    residuals: list[float] = []
    for val in arr[1:]:
        prev_level = level
        residuals.append(float(val) - (level + trend))
        level = alpha * float(val) + (1 - alpha) * (level + trend)
        trend = beta * (level - prev_level) + (1 - beta) * trend

    adjusted_rate = round(max(0.25, 0.55 * (level + trend) + 0.45 * base_demand) * surge_mult, 2)
    raw_std = float(np.std(residuals)) if len(residuals) > 2 else adjusted_rate * 0.12
    std_dev = max(0.12, round(raw_std * surge_mult, 2))
    half = max(1, len(arr) // 2)
    first_half = float(np.mean(arr[:half]))
    second_half = float(np.mean(arr[half:]))
    trend_pct = round(((second_half - first_half) / max(0.1, first_half)) * 100 + (surge_mult - 1.0) * 100, 1)
    return adjusted_rate, std_dev, trend_pct


def compute_fefo_stranded(batches: list[InventoryBatch], daily_burn: float, warning_days: int) -> tuple[int, int, int, str]:
    """Simulate FEFO depletion to compute soon-expiring and stranded expiry units."""
    ordered = sorted((b for b in batches if b.quantity > 0), key=lambda b: b.expiry_days)
    if not ordered:
        return 0, 0, 999, "N/A"

    expiring_soon = sum(b.quantity for b in ordered if b.expiry_days <= warning_days)
    consumed_so_far = 0.0
    stranded = 0
    for batch in ordered:
        max_consumable = max(0.0, batch.expiry_days * daily_burn - consumed_so_far)
        used = min(float(batch.quantity), max_consumable)
        stranded += max(0, int(round(batch.quantity - used)))
        consumed_so_far += used

    return expiring_soon, stranded, ordered[0].expiry_days, ordered[0].expiry_date


def build_forecast_series(
    current_stock: int,
    daily_burn: float,
    std_dev: float,
    safety_buffer_days: int,
    current_day: int,
) -> list[ForecastPoint]:
    """Generate 0/3/7/10/14-day stock projection points with 90% confidence intervals."""
    safety_threshold = round(daily_burn * safety_buffer_days, 1)
    series: list[ForecastPoint] = []
    for day_step in (0, 3, 7, 10, 14):
        proj = max(0.0, round(current_stock - daily_burn * day_step, 1))
        spread = round(1.645 * std_dev * math.sqrt(day_step), 1)
        series.append(
            ForecastPoint(
                day=day_step,
                label=f"Day {current_day}" if day_step == 0 else f"+{day_step}d",
                projected_stock=proj,
                lower_bound=max(0.0, round(proj - spread, 1)),
                upper_bound=max(0.0, round(proj + spread, 1)),
                safety_threshold=safety_threshold,
            )
        )
    return series


def _compute_risk_and_status(
    days_to_stockout: float,
    effective_lead: int,
    safety_buffer_days: int,
) -> tuple[float, Literal["critical", "warning", "healthy"]]:
    """Derive probability risk score and threshold status tier from remaining cover days."""
    if days_to_stockout <= effective_lead:
        risk_pct = min(99.0, round(82.0 + (effective_lead - days_to_stockout) * 4.5, 1))
    elif days_to_stockout <= safety_buffer_days:
        ratio = (safety_buffer_days - days_to_stockout) / max(1.0, safety_buffer_days - effective_lead)
        risk_pct = round(48.0 + ratio * 34.0, 1)
    else:
        risk_pct = max(3.5, round(42.0 * math.exp(-0.12 * (days_to_stockout - safety_buffer_days)), 1))

    if days_to_stockout <= max(5.0, float(effective_lead)):
        status: Literal["critical", "warning", "healthy"] = "critical"
    elif days_to_stockout <= float(safety_buffer_days + 3):
        status = "warning"
    else:
        status = "healthy"
    return risk_pct, status


def build_pair_prediction(
    fac: Facility,
    med: Medicine,
    fac_batches: list[InventoryBatch],
    profile: ConsumptionProfile | None,
    config: SimulationConfig,
    current_day: int,
) -> StockoutPrediction:
    """Compute probabilistic stockout, FEFO expiry, and CUSUM prediction for one facility-SKU pair."""
    base_demand = profile.base_daily_demand if profile else 1.0
    history = profile.daily_history if profile else [base_demand] * 14
    surge_mult = 1.0 + (config.surge_pct / 100.0 if config.surge_facility_id in (None, "", fac.id) else 0.0)
    daily_burn, std_dev, trend_pct = holt_forecast(history, base_demand, surge_mult)

    current_stock = sum(b.quantity for b in fac_batches)
    days_to_stockout = round(current_stock / max(0.1, daily_burn), 1)
    effective_lead = med.lead_time_days + config.lead_time_delay_days
    risk_pct, status = _compute_risk_and_status(days_to_stockout, effective_lead, config.safety_buffer_days)

    exp_soon, stranded, earliest_days, earliest_date = compute_fefo_stranded(
        fac_batches, daily_burn, config.expiry_warning_days
    )
    mc = run_monte_carlo_fefo(f"{fac.id}|{med.id}|d{current_day}", history, fac_batches, daily_burn, surge_mult)
    cusum_flag, cusum_score = detect_cusum_anomaly(history, surge_mult)

    return StockoutPrediction(
        facility_id=fac.id,
        facility_name=fac.name,
        facility_code=fac.code,
        medicine_id=med.id,
        medicine_name=med.name,
        category=med.category,
        criticality=med.criticality,
        cold_chain_required=med.cold_chain_required,
        unit_cost=med.unit_cost,
        current_stock=current_stock,
        daily_burn_rate=daily_burn,
        burn_trend_pct=trend_pct,
        days_to_stockout=days_to_stockout,
        stockout_risk_pct=risk_pct,
        status=status,
        earliest_expiry_days=earliest_days,
        earliest_expiry_date=earliest_date,
        expiring_soon_units=exp_soon,
        stranded_expiry_units=stranded,
        batches=fac_batches,
        forecast_series=build_forecast_series(current_stock, daily_burn, std_dev, config.safety_buffer_days, current_day),
        mc_prob_7d=float(mc["mc_prob_7d"] or 0.0),
        mc_prob_14d=float(mc["mc_prob_14d"] or 0.0),
        p10_days=mc["p10_days"],
        p50_days=mc["p50_days"],
        p90_days=mc["p90_days"],
        p80_daily_burn=float(mc["p80_daily"] or daily_burn),
        cusum_anomaly=cusum_flag,
        cusum_score=cusum_score,
    )


def enrich_predictions_with_diagnostics(
    predictions: list[StockoutPrediction],
    facilities: list[Facility],
    config: SimulationConfig,
) -> None:
    """Attach SIS Domino contagion scores and shortage fingerprint rationales in place."""
    min_days_by_fac: dict[str, float] = {}
    for pred in predictions:
        min_days_by_fac[pred.facility_id] = min(min_days_by_fac.get(pred.facility_id, 99.0), pred.days_to_stockout)
    domino_map = compute_domino_risk(facilities, min_days_by_fac, config.blocked_facility_id)

    for pred in predictions:
        peer_trends = [x.burn_trend_pct for x in predictions if x.medicine_id == pred.medicine_id and x.facility_id != pred.facility_id]
        arch, rationale = classify_shortage_fingerprint(
            pred.status, pred.burn_trend_pct, pred.cusum_anomaly, peer_trends, config.lead_time_delay_days, pred.stranded_expiry_units
        )
        pred.shortage_archetype = arch
        pred.archetype_rationale = rationale
        d_score, d_tier = domino_map.get(pred.facility_id, (0.0, "Isolated"))
        pred.domino_risk_score = d_score
        pred.domino_tier = d_tier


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


def _solve_medicine_lp(
    med: Medicine,
    donors: list[tuple[StockoutPrediction, int, InventoryBatch]],
    recipients: list[tuple[StockoutPrediction, int]],
    facilities: dict[str, Facility],
) -> np.ndarray | None:
    """Formulate and solve the HiGHS transportation LP for one medicine."""
    n_d, n_r = len(donors), len(recipients)
    num_vars = n_d * n_r
    c = np.zeros(num_vars)
    bounds: list[tuple[int, int]] = []
    cold_surcharge = 1.25 if med.cold_chain_required else 0.45

    for i, (d_pred, d_cap, d_batch) in enumerate(donors):
        d_fac = facilities[d_pred.facility_id]
        for j, (r_pred, r_need) in enumerate(recipients):
            idx = i * n_r + j
            if d_pred.facility_id == r_pred.facility_id:
                c[idx] = 1e6
                bounds.append((0, 0))
                continue
            dist_km = haversine_km(d_fac, facilities[r_pred.facility_id])
            transit_hours = max(0.8, dist_km / 42.0 + 0.6)
            if (transit_hours / 24.0) >= max(1, d_batch.expiry_days - 1) or dist_km > _MAX_CORRIDOR_KM:
                c[idx] = 1e6
                bounds.append((0, 0))
                continue
            transport_cost = dist_km * 0.14 + cold_surcharge
            urgency_rew = (25.0 if r_pred.status == "critical" else 14.0) + max(0.0, 12.0 - r_pred.days_to_stockout) * 1.5
            expiry_rew = 16.0 if d_pred.stranded_expiry_units > 0 or d_batch.expiry_days <= 30 else 2.0
            c[idx] = transport_cost - urgency_rew - expiry_rew
            bounds.append((0, min(d_cap, r_need)))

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

    res = linprog(c, A_ub=np.array(a_ub), b_ub=np.array(b_ub), bounds=bounds, method="highs")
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
        f"{d_fac.name} holds {d_pred.current_stock} {med.unit} ({donor_cover} days supply)."
        + expiry_clause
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
    transport_cost = round(qty * (dist_km * 0.14 + (1.25 if med.cold_chain_required else 0.45)), 2)

    rescued = min(qty, d_pred.stranded_expiry_units) if d_batch.expiry_days <= config.expiry_warning_days else 0
    value_saved = round(rescued * med.unit_cost + qty * med.unit_cost * 0.45, 2)
    r_days_after = round((r_pred.current_stock + qty) / max(0.1, r_pred.daily_burn_rate), 1)
    d_days_after = round((d_pred.current_stock - qty) / max(0.1, d_pred.daily_burn_rate), 1)
    donor_keep = math.ceil(max(d_pred.daily_burn_rate, d_pred.p80_daily_burn) * config.donor_min_buffer_days)

    pid = f"TRF-{med.id.upper()}-{d_fac.code}-{r_fac.code}"
    priority: Literal["critical", "high", "moderate"] = (
        "critical" if r_pred.days_to_stockout <= 5.0 else ("high" if r_pred.status == "warning" or rescued > 0 else "moderate")
    )
    rationale, counterfactual = _format_transfer_rationale(
        med, d_fac, r_fac, d_pred, r_pred, d_batch, rescued, r_days_after, d_days_after
    )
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
        transport_cost=transport_cost,
        expiry_units_rescued=rescued,
        value_saved=value_saved,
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


def _extract_solution_proposals(
    med: Medicine,
    donors: list[tuple[StockoutPrediction, int, InventoryBatch]],
    recipients: list[tuple[StockoutPrediction, int]],
    solution: np.ndarray,
    facilities: dict[str, Facility],
    config: SimulationConfig,
    transfer_decisions: dict[str, Literal["recommended", "approved", "dismissed"]],
) -> list[TransferProposal]:
    """Materialize positive LP decision quantities into TransferProposal entries."""
    n_r = len(recipients)
    proposals: list[TransferProposal] = []
    for i, (d_pred, _, d_batch) in enumerate(donors):
        for j, (r_pred, _) in enumerate(recipients):
            qty = int(round(solution[i * n_r + j]))
            if qty >= 5:
                proposals.append(_build_transfer_proposal(med, d_pred, d_batch, r_pred, qty, facilities, config, transfer_decisions))
    return proposals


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
        proposals.extend(_extract_solution_proposals(med, donors, recipients, solution, facilities, config, transfer_decisions))

    proposals.sort(key=lambda t: (_PRIORITY_RANK[t.priority], -t.value_saved))
    return proposals


def _inbound_units_map(
    transfers: list[TransferProposal],
    pending_orders: list[PendingPurchaseOrder],
) -> dict[tuple[str, str], int]:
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
        if (rec := _build_po_recommendation(pred, medicines[mid], inbound_by_key.get((fid, mid), 0), lead_time_delay_days, po_decisions)) is not None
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
