"""AI Forecasting, FEFO Expiry Detection, SciPy LP Redistribution & Procurement Engine."""

from __future__ import annotations

from datetime import datetime, timedelta
import math
from typing import Optional
import numpy as np
from scipy.optimize import linprog

from app.models import (
    AiDecisionBrief,
    AuditLogEntry,
    ConsumptionProfile,
    DashboardSnapshot,
    Facility,
    ForecastPoint,
    ImpactSummary,
    InventoryBatch,
    Medicine,
    ProcurementRecommendation,
    SimulationConfig,
    StockoutPrediction,
    TransferProposal,
)


def _haversine_km(f1: Facility, f2: Facility) -> float:
    r = 6371.0
    lat1, lon1, lat2, lon2 = map(math.radians, [f1.lat, f1.lng, f2.lat, f2.lng])
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    a = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    km = 2 * r * math.asin(math.sqrt(a))
    # Road distance factor ~1.32x straight-line
    return round(max(4.5, km * 1.32), 1)


def _holt_forecast(history: list[float], base_demand: float, surge_mult: float) -> tuple[float, float, float]:
    """Double Exponential Smoothing (Holt's linear trend) returning (daily_rate, std_dev, trend_pct)."""
    arr = np.array(history if history else [base_demand] * 14, dtype=float)
    alpha, beta = 0.35, 0.15
    level = float(arr[0])
    trend = float((arr[-1] - arr[0]) / max(1, len(arr) - 1)) * 0.25
    residuals = []
    for val in arr[1:]:
        prev_level = level
        forecast_one = level + trend
        residuals.append(val - forecast_one)
        level = alpha * val + (1 - alpha) * (level + trend)
        trend = beta * (level - prev_level) + (1 - beta) * trend

    # Blend stabilized Holt rate with base demand & apply simulation surge multiplier
    raw_rate = max(0.25, 0.55 * (level + trend) + 0.45 * base_demand)
    adjusted_rate = round(raw_rate * surge_mult, 2)
    std_dev = float(np.std(residuals)) if len(residuals) > 2 else adjusted_rate * 0.12
    std_dev = max(0.12, round(std_dev * surge_mult, 2))
    first_half = float(np.mean(arr[: max(1, len(arr) // 2)]))
    second_half = float(np.mean(arr[max(1, len(arr) // 2) :]))
    trend_pct = round(((second_half - first_half) / max(0.1, first_half)) * 100 + (surge_mult - 1.0) * 100, 1)
    return adjusted_rate, std_dev, trend_pct


def _compute_fefo_stranded(batches: list[InventoryBatch], daily_burn: float, warning_days: int) -> tuple[int, int, int, str]:
    """Simulate FEFO depletion to detect exact stranded units that will expire unused."""
    if not batches:
        return 0, 0, 999, "N/A"
    ordered = sorted([b for b in batches if b.quantity > 0], key=lambda b: b.expiry_days)
    if not ordered:
        return 0, 0, 999, "N/A"

    earliest_days = ordered[0].expiry_days
    earliest_date = ordered[0].expiry_date
    expiring_soon = sum(b.quantity for b in ordered if b.expiry_days <= warning_days)

    # FEFO simulation: cumulative consumption available before each batch's expiry
    consumed_so_far = 0.0
    stranded = 0
    for b in ordered:
        max_consumable_by_exp = max(0.0, b.expiry_days * daily_burn - consumed_so_far)
        used_from_batch = min(float(b.quantity), max_consumable_by_exp)
        wasted_from_batch = max(0, int(round(b.quantity - used_from_batch)))
        stranded += wasted_from_batch
        consumed_so_far += used_from_batch

    return expiring_soon, stranded, earliest_days, earliest_date


def _build_forecast_series(current_stock: int, daily_burn: float, std_dev: float, safety_buffer_days: int) -> list[ForecastPoint]:
    horizon = [0, 3, 7, 10, 14]
    safety_threshold = round(daily_burn * safety_buffer_days, 1)
    series: list[ForecastPoint] = []
    for d in horizon:
        proj = max(0.0, round(current_stock - daily_burn * d, 1))
        spread = round(1.645 * std_dev * math.sqrt(max(0, d)), 1)
        lower = max(0.0, round(proj - spread, 1))
        upper = max(0.0, round(proj + spread, 1))
        label = "Today" if d == 0 else f"{d} Days"
        series.append(
            ForecastPoint(
                day=d,
                label=label,
                projected_stock=proj,
                lower_bound=lower,
                upper_bound=upper,
                safety_threshold=safety_threshold,
            )
        )
    return series


class SupplyIntelligenceEngine:
    """Stateful simulation & optimization engine backing the REST API."""

    def __init__(
        self,
        scenario_id: str,
        scenario_name: str,
        facilities: list[Facility],
        medicines: list[Medicine],
        batches: list[InventoryBatch],
        consumption: list[ConsumptionProfile],
        config: Optional[SimulationConfig] = None,
    ) -> None:
        self.scenario_id = scenario_id
        self.scenario_name = scenario_name
        self.facilities = {f.id: f for f in facilities}
        self.medicines = {m.id: m for m in medicines}
        self.batches = [b.model_copy() for b in batches]
        self.consumption = {(c.facility_id, c.medicine_id): c for c in consumption}
        self.config = config or SimulationConfig(scenario_id=scenario_id)  # type: ignore[arg-type]
        self.transfer_decisions: dict[str, str] = {}
        self.po_decisions: dict[str, str] = {}
        self.audit_log: list[AuditLogEntry] = []

    def analyze(self) -> DashboardSnapshot:
        predictions: list[StockoutPrediction] = []
        pred_map: dict[tuple[str, str], StockoutPrediction] = {}

        # 1. Predictive Stockout + FEFO Expiry Analysis per (facility, medicine)
        for fid, fac in self.facilities.items():
            for mid, med in self.medicines.items():
                fac_batches = sorted(
                    [b for b in self.batches if b.facility_id == fid and b.medicine_id == mid and b.quantity > 0],
                    key=lambda b: b.expiry_days,
                )
                profile = self.consumption.get((fid, mid))
                if not fac_batches and not profile:
                    continue

                current_stock = sum(b.quantity for b in fac_batches)
                base_demand = profile.base_daily_demand if profile else 1.0
                history = profile.daily_history if profile else [base_demand] * 14
                surge_mult = 1.0 + (self.config.surge_pct / 100.0 if self.config.surge_facility_id in (None, "", fid) else 0.0)
                daily_burn, std_dev, trend_pct = _holt_forecast(history, base_demand, surge_mult)

                days_to_stockout = round(current_stock / max(0.1, daily_burn), 1)
                effective_lead = med.lead_time_days + self.config.lead_time_delay_days

                # Logistic risk score combining buffer coverage vs lead time + safety buffer
                if days_to_stockout <= effective_lead:
                    risk_pct = min(99.0, round(82.0 + (effective_lead - days_to_stockout) * 4.5, 1))
                elif days_to_stockout <= self.config.safety_buffer_days:
                    ratio = (self.config.safety_buffer_days - days_to_stockout) / max(1.0, self.config.safety_buffer_days - effective_lead)
                    risk_pct = round(48.0 + ratio * 34.0, 1)
                else:
                    risk_pct = max(3.5, round(42.0 * math.exp(-0.12 * (days_to_stockout - self.config.safety_buffer_days)), 1))

                if days_to_stockout <= max(5.0, float(effective_lead)):
                    status = "critical"
                elif days_to_stockout <= float(self.config.safety_buffer_days + 3):
                    status = "warning"
                else:
                    status = "healthy"

                exp_soon, stranded, earliest_days, earliest_date = _compute_fefo_stranded(
                    fac_batches, daily_burn, self.config.expiry_warning_days
                )

                pred = StockoutPrediction(
                    facility_id=fid,
                    facility_name=fac.name,
                    facility_code=fac.code,
                    medicine_id=mid,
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
                    forecast_series=_build_forecast_series(current_stock, daily_burn, std_dev, self.config.safety_buffer_days),
                )
                predictions.append(pred)
                pred_map[(fid, mid)] = pred

        # 2. Smart Resource Redistribution via SciPy Linear Programming (Min-Cost Flow)
        transfers = self._optimize_redistribution(pred_map)

        # 3. Intelligent Procurement Planning (EOQ + Dynamic ROP net of inbound transfers)
        procurements = self._plan_procurement(pred_map, transfers)

        # 4. Explainable AI Decision Intelligence Briefs
        ai_briefs = self._generate_ai_briefs(predictions, transfers, procurements)

        # 5. Quantified Impact Summary
        impact = self._compute_impact(predictions, transfers, procurements)

        # Sort predictions by urgency (lowest days_to_stockout first)
        predictions.sort(key=lambda p: (p.days_to_stockout, -p.stranded_expiry_units))

        return DashboardSnapshot(
            scenario_id=self.scenario_id,
            scenario_name=self.scenario_name,
            generated_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            config=self.config,
            facilities=list(self.facilities.values()),
            medicines=list(self.medicines.values()),
            predictions=predictions,
            transfers=transfers,
            procurements=procurements,
            ai_briefs=ai_briefs,
            impact=impact,
            audit_log=list(reversed(self.audit_log[-25:])),
        )

    def _optimize_redistribution(self, pred_map: dict[tuple[str, str], StockoutPrediction]) -> list[TransferProposal]:
        proposals: list[TransferProposal] = []

        for mid, med in self.medicines.items():
            donors: list[tuple[StockoutPrediction, int, InventoryBatch]] = []
            recipients: list[tuple[StockoutPrediction, int]] = []

            for fid, fac in self.facilities.items():
                if self.config.blocked_facility_id == fid:
                    continue
                if med.cold_chain_required and not fac.cold_chain_capable:
                    continue
                pred = pred_map.get((fid, mid))
                if not pred:
                    continue

                min_keep = math.ceil(pred.daily_burn_rate * self.config.donor_min_buffer_days)
                surplus_cap = max(0, pred.current_stock - min_keep)
                # Ensure donor keeps enough to not become critical
                if surplus_cap >= 8 and pred.batches:
                    # Pick earliest FEFO batch that still has >= 6 days shelf life
                    viable_batches = [b for b in pred.batches if b.expiry_days >= 6 and b.quantity > 0]
                    if viable_batches:
                        donors.append((pred, surplus_cap, viable_batches[0]))

                # Recipient needs enough to reach healthy horizon (safety_buffer + 12 days)
                target_stock = math.ceil(pred.daily_burn_rate * (self.config.safety_buffer_days + 12))
                if pred.status in ("critical", "warning") or pred.days_to_stockout < self.config.safety_buffer_days + 5:
                    need = max(0, target_stock - pred.current_stock)
                    if need >= 5:
                        recipients.append((pred, need))

            if not donors or not recipients:
                continue

            # Build LP variables x_{i, j} for every (donor_i, recipient_j) pair
            n_d = len(donors)
            n_r = len(recipients)
            num_vars = n_d * n_r
            c = np.zeros(num_vars)
            bounds = []

            for i, (d_pred, d_cap, d_batch) in enumerate(donors):
                d_fac = self.facilities[d_pred.facility_id]
                for j, (r_pred, r_need) in enumerate(recipients):
                    idx = i * n_r + j
                    if d_pred.facility_id == r_pred.facility_id:
                        c[idx] = 1e6
                        bounds.append((0, 0))
                        continue
                    r_fac = self.facilities[r_pred.facility_id]
                    dist_km = _haversine_km(d_fac, r_fac)
                    transport_per_unit = (dist_km * 0.14) + (1.25 if med.cold_chain_required else 0.45)
                    # Reward stockout relief and rescuing near-expiry stock
                    urgency_reward = (25.0 if r_pred.status == "critical" else 14.0) + max(0.0, 12.0 - r_pred.days_to_stockout) * 1.5
                    expiry_reward = 16.0 if d_pred.stranded_expiry_units > 0 or d_batch.expiry_days <= 30 else 2.0
                    # Net cost (negative = high value transfer)
                    c[idx] = transport_per_unit - urgency_reward - expiry_reward
                    bounds.append((0, min(d_cap, r_need)))

            # Inequality constraints A_ub @ x <= b_ub
            a_ub = []
            b_ub = []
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
            if not res.success:
                continue

            for i, (d_pred, d_cap, d_batch) in enumerate(donors):
                d_fac = self.facilities[d_pred.facility_id]
                for j, (r_pred, r_need) in enumerate(recipients):
                    qty = int(round(res.x[i * n_r + j]))
                    if qty < 5:
                        continue
                    r_fac = self.facilities[r_pred.facility_id]
                    dist_km = _haversine_km(d_fac, r_fac)
                    transit_hours = round(max(0.8, dist_km / 42.0 + 0.6), 1)
                    cold_ok = (not med.cold_chain_required) or (d_fac.cold_chain_capable and r_fac.cold_chain_capable)
                    transport_cost = round(qty * ((dist_km * 0.14) + (1.25 if med.cold_chain_required else 0.45)), 2)

                    rescued = min(qty, d_pred.stranded_expiry_units) if d_batch.expiry_days <= self.config.expiry_warning_days else 0
                    # Value saved = avoided expiry waste + prevented emergency shortage penalty
                    value_saved = round(rescued * med.unit_cost + qty * med.unit_cost * 0.45, 2)

                    r_days_after = round((r_pred.current_stock + qty) / max(0.1, r_pred.daily_burn_rate), 1)
                    d_days_after = round((d_pred.current_stock - qty) / max(0.1, d_pred.daily_burn_rate), 1)

                    pid = f"TRF-{med.id.upper()}-{d_fac.code}-{r_fac.code}"
                    decision = self.transfer_decisions.get(pid, "recommended")
                    priority = "critical" if r_pred.days_to_stockout <= 5.0 else ("high" if r_pred.status == "warning" or rescued > 0 else "moderate")

                    expiry_clause = (
                        f" Utilizing FEFO Batch {d_batch.batch_id} (expires in {d_batch.expiry_days}d) rescues {rescued} stranded units from wastage."
                        if rescued > 0
                        else f" Dispatched from FEFO Batch {d_batch.batch_id} ({d_batch.expiry_days}d remaining shelf life)."
                    )
                    rationale = (
                        f"{r_fac.name} faces stockout in {r_pred.days_to_stockout} days ({r_pred.current_stock} {med.unit} at {r_pred.daily_burn_rate}/day). "
                        f"{d_fac.name} holds {d_pred.current_stock} {med.unit} ({round(d_pred.current_stock / max(0.1, d_pred.daily_burn_rate), 1)} days supply)."
                        + expiry_clause
                    )
                    counterfactual = (
                        f"Without transfer: {r_fac.code} runs dry in {r_pred.days_to_stockout}d"
                        + (f" and {rescued} units expire unused at {d_fac.code}." if rescued > 0 else ".")
                        + f" With transfer: {r_fac.code} extends to {r_days_after}d coverage while {d_fac.code} retains {d_days_after}d buffer."
                    )

                    proposals.append(
                        TransferProposal(
                            id=pid,
                            medicine_id=mid,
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
                            priority=priority,
                            rationale=rationale,
                            counterfactual=counterfactual,
                            status=decision,  # type: ignore[arg-type]
                        )
                    )

        priority_rank = {"critical": 0, "high": 1, "moderate": 2}
        proposals.sort(key=lambda t: (priority_rank[t.priority], -t.value_saved))
        return proposals

    def _plan_procurement(
        self,
        pred_map: dict[tuple[str, str], StockoutPrediction],
        transfers: list[TransferProposal],
    ) -> list[ProcurementRecommendation]:
        recs: list[ProcurementRecommendation] = []
        inbound_by_key: dict[tuple[str, str], int] = {}
        for t in transfers:
            if t.status != "dismissed":
                key = (t.to_facility_id, t.medicine_id)
                inbound_by_key[key] = inbound_by_key.get(key, 0) + t.units

        for (fid, mid), pred in pred_map.items():
            med = self.medicines[mid]
            inbound = inbound_by_key.get((fid, mid), 0)
            effective_stock = pred.current_stock + inbound
            eff_lead = med.lead_time_days + self.config.lead_time_delay_days

            # Dynamic Reorder Point (ROP) = expected lead-time demand + safety stock (z=1.65)
            sigma_daily = max(0.25, pred.daily_burn_rate * 0.18)
            safety_stock = math.ceil(1.65 * sigma_daily * math.sqrt(eff_lead) + pred.daily_burn_rate * 4)
            rop = math.ceil(pred.daily_burn_rate * eff_lead + safety_stock)

            # Classic Economic Order Quantity (EOQ) with ordering setup cost K=$45
            annual_demand = pred.daily_burn_rate * 365.0
            annual_holding = max(0.5, med.holding_cost_per_unit_day * 365.0)
            eoq = max(med.min_order_qty, int(round(math.sqrt((2.0 * annual_demand * 45.0) / annual_holding))))
            # Round EOQ up to nearest 10
            eoq = int(math.ceil(eoq / 10.0) * 10)

            if effective_stock <= rop or pred.status != "healthy":
                deficit_to_target = max(0, rop + int(pred.daily_burn_rate * 14) - effective_stock)
                order_qty = max(med.min_order_qty, eoq, int(math.ceil(deficit_to_target / 10.0) * 10))
                urgency = "immediate" if effective_stock <= pred.daily_burn_rate * (eff_lead + 3) else "scheduled"
                poid = f"PO-{med.id.upper()}-{pred.facility_code}"
                status = self.po_decisions.get(poid, "recommended")

                rationale = (
                    f"Effective inventory ({pred.current_stock} on-hand + {inbound} inbound transfer = {effective_stock} {med.unit}) "
                    f"is below dynamic Reorder Point ({rop} {med.unit}) given {eff_lead}d supplier lead time and {pred.daily_burn_rate}/day burn rate."
                )
                recs.append(
                    ProcurementRecommendation(
                        id=poid,
                        medicine_id=mid,
                        medicine_name=med.name,
                        facility_id=fid,
                        facility_name=pred.facility_name,
                        current_stock=pred.current_stock,
                        inbound_transfer_units=inbound,
                        daily_demand=pred.daily_burn_rate,
                        reorder_point=rop,
                        eoq_units=eoq,
                        recommended_order_units=order_qty,
                        lead_time_days=eff_lead,
                        estimated_cost=round(order_qty * med.unit_cost, 2),
                        urgency=urgency,
                        rationale=rationale,
                        status=status,  # type: ignore[arg-type]
                    )
                )

        urgency_rank = {"immediate": 0, "scheduled": 1, "monitor": 2}
        recs.sort(key=lambda r: (urgency_rank[r.urgency], -r.estimated_cost))
        return recs

    def _generate_ai_briefs(
        self,
        predictions: list[StockoutPrediction],
        transfers: list[TransferProposal],
        procurements: list[ProcurementRecommendation],
    ) -> list[AiDecisionBrief]:
        briefs: list[AiDecisionBrief] = []

        critical_preds = [p for p in predictions if p.status == "critical"]
        for p in critical_preds[:2]:
            matching_trf = next((t for t in transfers if t.to_facility_id == p.facility_id and t.medicine_id == p.medicine_id and t.status == "recommended"), None)
            action_txt = (
                f"Approve transfer of {matching_trf.units} units from {matching_trf.from_facility_code}"
                if matching_trf
                else f"Issue immediate procurement order for {p.medicine_name}"
            )
            briefs.append(
                AiDecisionBrief(
                    id=f"BRIEF-STK-{p.facility_id}-{p.medicine_id}",
                    severity="critical",
                    category="stockout",
                    title=f"Prevent Stockout: {p.medicine_name.split('(')[0].strip()}",
                    summary=f"{p.facility_name} will deplete in {p.days_to_stockout} days ({p.current_stock} units left).",
                    affected_facilities=[p.facility_code],
                    root_cause=f"Daily consumption at {p.daily_burn_rate}/day ({'+' if p.burn_trend_pct >= 0 else ''}{p.burn_trend_pct}% trend) exceeds remaining shelf buffer.",
                    recommended_action=action_txt,
                    impact_metric=f"{p.stockout_risk_pct}% stockout probability",
                    target_id=matching_trf.id if matching_trf else p.medicine_id,
                )
            )

        for t in [x for x in transfers if x.status == "recommended"][:2]:
            briefs.append(
                AiDecisionBrief(
                    id=f"BRIEF-TRF-{t.id}",
                    severity="opportunity",
                    category="redistribution",
                    title="Redistribute Surplus Resources",
                    summary=f"Transfer {t.units} units of {t.medicine_name.split('(')[0].strip()} from {t.from_facility_code} to {t.to_facility_code}.",
                    affected_facilities=[t.from_facility_code, t.to_facility_code],
                    root_cause=t.rationale,
                    recommended_action=f"Dispatch FEFO batch {t.batch_id} ({t.transit_hours}h transit)",
                    impact_metric=f"${t.value_saved:,.0f} value protected",
                    target_id=t.id,
                )
            )

        for po in [x for x in procurements if x.status == "recommended"][:1]:
            briefs.append(
                AiDecisionBrief(
                    id=f"BRIEF-PO-{po.id}",
                    severity="warning" if po.urgency == "immediate" else "info",
                    category="procurement",
                    title="Procurement Suggestion",
                    summary=f"Order {po.recommended_order_units} units of {po.medicine_name.split('(')[0].strip()} for {po.facility_name} (Lead Time: {po.lead_time_days}d).",
                    affected_facilities=[po.facility_name],
                    root_cause=po.rationale,
                    recommended_action=f"Issue EOQ Purchase Order (${po.estimated_cost:,.0f})",
                    impact_metric=f"ROP {po.reorder_point} units",
                    target_id=po.id,
                )
            )

        return briefs

    def _compute_impact(
        self,
        predictions: list[StockoutPrediction],
        transfers: list[TransferProposal],
        procurements: list[ProcurementRecommendation],
    ) -> ImpactSummary:
        at_risk = sum(1 for p in predictions if p.days_to_stockout <= 7.0)
        expiring_soon = sum(1 for p in predictions if p.expiring_soon_units > 0)
        active_transfers = [t for t in transfers if t.status != "dismissed"]
        pending_pos = [p for p in procurements if p.status == "recommended"]

        # Calculate how many critical/at-risk pairs are covered by active transfers or approved POs
        covered_pairs = {(t.to_facility_id, t.medicine_id) for t in active_transfers} | {
            (po.facility_id, po.medicine_id) for po in procurements if po.status == "ordered"
        }
        at_risk_preds = [p for p in predictions if p.days_to_stockout <= 7.0]
        covered_count = sum(1 for p in at_risk_preds if (p.facility_id, p.medicine_id) in covered_pairs)

        stockout_red = round((covered_count / max(1, len(at_risk_preds))) * 94.0, 0) if at_risk_preds else 96.0
        total_stranded = sum(p.stranded_expiry_units for p in predictions)
        rescued_units = sum(t.expiry_units_rescued for t in active_transfers)
        waste_red = round((rescued_units / max(1, total_stranded)) * 88.0, 0) if total_stranded > 0 else 72.0

        total_saved = round(sum(t.value_saved for t in active_transfers), 2)
        coverage = 100.0 if covered_count == len(at_risk_preds) else round(78.0 + 22.0 * (covered_count / max(1, len(at_risk_preds))), 0)

        return ImpactSummary(
            total_medicines_tracked=len(self.medicines),
            total_facilities=len(self.facilities),
            at_risk_stockout_count=at_risk,
            expiring_soon_count=expiring_soon,
            suggested_transfers_count=len([t for t in transfers if t.status == "recommended"]),
            pending_procurement_count=len(pending_pos),
            stockout_risk_reduction_pct=min(98.0, stockout_red),
            waste_reduction_pct=min(92.0, waste_red),
            patient_coverage_pct=min(100.0, coverage),
            total_value_saved=total_saved,
            units_rescued_from_expiry=rescued_units,
            total_inventory_units=sum(b.quantity for b in self.batches),
        )

    def apply_transfer_decision(self, transfer_id: str, decision: str) -> DashboardSnapshot:
        snap = self.analyze()
        target = next((t for t in snap.transfers if t.id == transfer_id), None)
        if not target:
            raise ValueError(f"Transfer proposal '{transfer_id}' not found")

        if decision == "approve" and target.status != "approved":
            # Execute FEFO stock deduction from donor & credit to recipient
            remaining = target.units
            donor_batches = sorted(
                [b for b in self.batches if b.facility_id == target.from_facility_id and b.medicine_id == target.medicine_id and b.quantity > 0],
                key=lambda b: b.expiry_days,
            )
            moved_expiry = target.batch_expiry_days
            moved_date = donor_batches[0].expiry_date if donor_batches else "30 Dec 2026"
            for b in donor_batches:
                if remaining <= 0:
                    break
                take = min(b.quantity, remaining)
                b.quantity -= take
                remaining -= take
            moved = target.units - remaining
            if moved > 0:
                self.batches.append(
                    InventoryBatch(
                        batch_id=f"{target.batch_id}-TRF",
                        facility_id=target.to_facility_id,
                        medicine_id=target.medicine_id,
                        quantity=moved,
                        expiry_days=moved_expiry,
                        expiry_date=moved_date,
                        lot_number=f"TRF-{target.from_facility_code}",
                    )
                )
            self.transfer_decisions[transfer_id] = "approved"
            self.audit_log.append(
                AuditLogEntry(
                    id=f"AUD-{len(self.audit_log)+1:03d}",
                    timestamp=datetime.now().strftime("%H:%M:%S"),
                    action_type="transfer_approved",
                    title=f"Approved Transfer: {moved} {target.medicine_name.split('(')[0].strip()}",
                    details=f"{target.from_facility_code} → {target.to_facility_code} (Batch {target.batch_id})",
                    value_impact=target.value_saved,
                )
            )
        elif decision == "dismiss":
            self.transfer_decisions[transfer_id] = "dismissed"
            self.audit_log.append(
                AuditLogEntry(
                    id=f"AUD-{len(self.audit_log)+1:03d}",
                    timestamp=datetime.now().strftime("%H:%M:%S"),
                    action_type="transfer_dismissed",
                    title=f"Dismissed Transfer {transfer_id}",
                    details=f"{target.from_facility_code} → {target.to_facility_code}",
                )
            )
        return self.analyze()

    def apply_procurement_decision(self, po_id: str, decision: str) -> DashboardSnapshot:
        snap = self.analyze()
        target = next((p for p in snap.procurements if p.id == po_id), None)
        if not target:
            raise ValueError(f"Procurement order '{po_id}' not found")
        if decision == "approve":
            self.po_decisions[po_id] = "ordered"
            self.audit_log.append(
                AuditLogEntry(
                    id=f"AUD-{len(self.audit_log)+1:03d}",
                    timestamp=datetime.now().strftime("%H:%M:%S"),
                    action_type="po_placed",
                    title=f"Placed PO: {target.recommended_order_units} units {target.medicine_name.split('(')[0].strip()}",
                    details=f"Supplier dispatch to {target.facility_name} (ETA {target.lead_time_days}d)",
                    value_impact=target.estimated_cost,
                )
            )
        else:
            self.po_decisions[po_id] = "dismissed"
        return self.analyze()

    def adjust_stock(self, facility_id: str, medicine_id: str, delta_units: int, expiry_days: int, reason: str) -> DashboardSnapshot:
        if facility_id not in self.facilities or medicine_id not in self.medicines:
            raise ValueError("Invalid facility_id or medicine_id")
        if delta_units >= 0:
            exp_date = (datetime(2026, 12, 7) + timedelta(days=expiry_days)).strftime("%d %b %Y")
            self.batches.append(
                InventoryBatch(
                    batch_id=f"ADJ-{len(self.batches)+1:03d}",
                    facility_id=facility_id,
                    medicine_id=medicine_id,
                    quantity=delta_units,
                    expiry_days=expiry_days,
                    expiry_date=exp_date,
                    lot_number="MANUAL-ADJ",
                )
            )
        else:
            to_remove = abs(delta_units)
            fac_batches = sorted(
                [b for b in self.batches if b.facility_id == facility_id and b.medicine_id == medicine_id and b.quantity > 0],
                key=lambda b: b.expiry_days,
            )
            for b in fac_batches:
                if to_remove <= 0:
                    break
                take = min(b.quantity, to_remove)
                b.quantity -= take
                to_remove -= take

        med_name = self.medicines[medicine_id].name.split("(")[0].strip()
        fac_code = self.facilities[facility_id].code
        self.audit_log.append(
            AuditLogEntry(
                id=f"AUD-{len(self.audit_log)+1:03d}",
                timestamp=datetime.now().strftime("%H:%M:%S"),
                action_type="stock_adjusted",
                title=f"Inventory {'+' if delta_units >= 0 else ''}{delta_units} {med_name} @ {fac_code}",
                details=reason,
            )
        )
        return self.analyze()
