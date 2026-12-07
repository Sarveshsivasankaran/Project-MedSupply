"""AI Forecasting, FEFO Expiry Detection, SciPy LP Redistribution, Digital Twin & Data Induction Engine."""

from __future__ import annotations

import csv
from datetime import datetime, timedelta
import io
import math
from typing import Optional
import numpy as np
from scipy.optimize import linprog

from app.intelligence import (
    chain_consolidated_routes,
    classify_shortage_fingerprint,
    compute_criticality_safety_stock,
    compute_domino_risk,
    detect_cusum_anomaly,
    haversine_km,
    run_monte_carlo_fefo,
)
from app.models import (
    AiDecisionBrief,
    AuditLogEntry,
    ConsolidatedRoute,
    ConsumptionProfile,
    DailyTimelinePoint,
    DashboardSnapshot,
    Facility,
    ForecastPoint,
    ImpactSummary,
    InduceDataRequest,
    InduceRow,
    InTransitShipment,
    InventoryBatch,
    Medicine,
    PendingPurchaseOrder,
    ProcurementRecommendation,
    SimulationConfig,
    StockoutPrediction,
    TransferProposal,
    WorkflowTwinMetrics,
)


def _sim_date_str(day_offset: int) -> str:
    dt = datetime(2026, 12, 7) + timedelta(days=day_offset)
    return dt.strftime("%d %b %Y")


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

    consumed_so_far = 0.0
    stranded = 0
    for b in ordered:
        max_consumable_by_exp = max(0.0, b.expiry_days * daily_burn - consumed_so_far)
        used_from_batch = min(float(b.quantity), max_consumable_by_exp)
        wasted_from_batch = max(0, int(round(b.quantity - used_from_batch)))
        stranded += wasted_from_batch
        consumed_so_far += used_from_batch

    return expiring_soon, stranded, earliest_days, earliest_date


def _build_forecast_series(current_stock: int, daily_burn: float, std_dev: float, safety_buffer_days: int, current_day: int) -> list[ForecastPoint]:
    horizon = [0, 3, 7, 10, 14]
    safety_threshold = round(daily_burn * safety_buffer_days, 1)
    series: list[ForecastPoint] = []
    for d in horizon:
        proj = max(0.0, round(current_stock - daily_burn * d, 1))
        spread = round(1.645 * std_dev * math.sqrt(max(0, d)), 1)
        lower = max(0.0, round(proj - spread, 1))
        upper = max(0.0, round(proj + spread, 1))
        label = f"Day {current_day}" if d == 0 else f"+{d}d"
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
    """Stateful simulation, digital twin, and optimization engine backing the REST API."""

    def __init__(
        self,
        scenario_id: str,
        scenario_name: str,
        facilities: list[Facility],
        medicines: list[Medicine],
        batches: list[InventoryBatch],
        consumption: list[ConsumptionProfile],
        config: Optional[SimulationConfig] = None,
        induction_summary: Optional[str] = None,
    ) -> None:
        self.scenario_id = scenario_id
        self.scenario_name = scenario_name
        self.facilities = {f.id: f for f in facilities}
        self.medicines = {m.id: m for m in medicines}
        self.batches = [b.model_copy() for b in batches]
        # Parallel unmitigated baseline twin (never receives transfers or POs)
        self.baseline_batches = [b.model_copy() for b in batches]
        self.consumption = {(c.facility_id, c.medicine_id): c for c in consumption}
        self.config = config or SimulationConfig(scenario_id=scenario_id)  # type: ignore[arg-type]
        self.induction_summary = induction_summary

        self.transfer_decisions: dict[str, str] = {}
        self.po_decisions: dict[str, str] = {}
        self.audit_log: list[AuditLogEntry] = []
        self.in_transit: list[InTransitShipment] = []
        self.pending_orders: list[PendingPurchaseOrder] = []
        self._state_version = 0
        self._cached_key: tuple[int, str] | None = None
        self._cached_snapshot: DashboardSnapshot | None = None

        self.current_day = 0
        self.ai_stockout_events = 0
        self.baseline_stockout_events = 0
        self.ai_missed_doses = 0.0
        self.baseline_missed_doses = 0.0
        self.ai_expired_units = 0
        self.baseline_expired_units = 0
        self.ai_waste_value = 0.0
        self.baseline_waste_value = 0.0
        self.timeline: list[DailyTimelinePoint] = [
            DailyTimelinePoint(
                day=0,
                label="Day 0",
                ai_total_stock=sum(b.quantity for b in self.batches),
                baseline_total_stock=sum(b.quantity for b in self.baseline_batches),
                ai_stockouts=0,
                baseline_stockouts=0,
                ai_expired_units=0,
                baseline_expired_units=0,
            )
        ]

        if induction_summary:
            self.audit_log.append(
                AuditLogEntry(
                    id="AUD-001",
                    timestamp="Day 0",
                    action_type="data_induced",
                    title="Real-World Dataset Induced",
                    details=induction_summary,
                )
            )

    def _effective_burn(self, fid: str, mid: str) -> tuple[float, float, float]:
        profile = self.consumption.get((fid, mid))
        base_demand = profile.base_daily_demand if profile else 1.0
        history = profile.daily_history if profile else [base_demand] * 14
        surge_mult = 1.0 + (self.config.surge_pct / 100.0 if self.config.surge_facility_id in (None, "", fid) else 0.0)
        return _holt_forecast(history, base_demand, surge_mult)

    def analyze(self) -> DashboardSnapshot:
        cache_key = (self._state_version, self.config.model_dump_json())
        if self._cached_key == cache_key and self._cached_snapshot is not None:
            return self._cached_snapshot

        predictions: list[StockoutPrediction] = []
        pred_map: dict[tuple[str, str], StockoutPrediction] = {}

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
                daily_burn, std_dev, trend_pct = self._effective_burn(fid, mid)
                days_to_stockout = round(current_stock / max(0.1, daily_burn), 1)
                effective_lead = med.lead_time_days + self.config.lead_time_delay_days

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
                profile_hist = profile.daily_history if profile else [daily_burn] * 14
                surge_mult = 1.0 + (self.config.surge_pct / 100.0 if self.config.surge_facility_id in (None, "", fid) else 0.0)
                mc = run_monte_carlo_fefo(
                    f"{fid}|{mid}|d{self.current_day}",
                    profile_hist,
                    fac_batches,
                    daily_burn,
                    surge_mult,
                )
                cusum_flag, cusum_score = detect_cusum_anomaly(profile_hist, surge_mult)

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
                    forecast_series=_build_forecast_series(current_stock, daily_burn, std_dev, self.config.safety_buffer_days, self.current_day),
                    mc_prob_7d=mc["mc_prob_7d"],
                    mc_prob_14d=mc["mc_prob_14d"],
                    p10_days=mc["p10_days"],
                    p50_days=mc["p50_days"],
                    p90_days=mc["p90_days"],
                    p80_daily_burn=mc["p80_daily"],
                    cusum_anomaly=cusum_flag,
                    cusum_score=cusum_score,
                )
                predictions.append(pred)
                pred_map[(fid, mid)] = pred

        # Enrich predictions with Shortage Fingerprinting & SIS Domino Contagion Index
        min_days_by_fac: dict[str, float] = {}
        for p in predictions:
            cur_min = min_days_by_fac.get(p.facility_id, 99.0)
            min_days_by_fac[p.facility_id] = min(cur_min, p.days_to_stockout)
        domino_map = compute_domino_risk(list(self.facilities.values()), min_days_by_fac, self.config.blocked_facility_id)

        for p in predictions:
            peer_trends = [x.burn_trend_pct for x in predictions if x.medicine_id == p.medicine_id and x.facility_id != p.facility_id]
            arch, arch_reason = classify_shortage_fingerprint(
                p.status,
                p.burn_trend_pct,
                p.cusum_anomaly,
                peer_trends,
                self.config.lead_time_delay_days,
                p.stranded_expiry_units,
            )
            p.shortage_archetype = arch
            p.archetype_rationale = arch_reason
            d_score, d_tier = domino_map.get(p.facility_id, (0.0, "Isolated"))
            p.domino_risk_score = d_score
            p.domino_tier = d_tier

        transfers = self._optimize_redistribution(pred_map)
        consolidated_routes = chain_consolidated_routes(transfers, self.facilities)
        procurements = self._plan_procurement(pred_map, transfers)
        ai_briefs = self._generate_ai_briefs(predictions, transfers, procurements)
        impact = self._compute_impact(predictions, transfers, procurements)

        predictions.sort(key=lambda p: (p.days_to_stockout, -p.stranded_expiry_units))

        twin_metrics = WorkflowTwinMetrics(
            current_day=self.current_day,
            sim_date=_sim_date_str(self.current_day),
            ai_stockout_events=self.ai_stockout_events,
            baseline_stockout_events=self.baseline_stockout_events,
            ai_missed_doses=round(self.ai_missed_doses, 1),
            baseline_missed_doses=round(self.baseline_missed_doses, 1),
            ai_expired_units=self.ai_expired_units,
            baseline_expired_units=self.baseline_expired_units,
            ai_waste_value=round(self.ai_waste_value, 2),
            baseline_waste_value=round(self.baseline_waste_value, 2),
            in_transit_count=sum(1 for s in self.in_transit if s.status == "in_transit"),
            delivered_count=sum(1 for s in self.in_transit if s.status == "delivered"),
            pending_po_count=sum(1 for o in self.pending_orders if o.status == "ordered"),
            received_po_count=sum(1 for o in self.pending_orders if o.status == "received"),
            timeline=self.timeline,
        )

        snapshot = DashboardSnapshot(
            scenario_id=self.scenario_id,
            scenario_name=self.scenario_name,
            generated_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            config=self.config,
            facilities=list(self.facilities.values()),
            medicines=list(self.medicines.values()),
            predictions=predictions,
            transfers=transfers,
            consolidated_routes=consolidated_routes,
            procurements=procurements,
            ai_briefs=ai_briefs,
            impact=impact,
            audit_log=list(reversed(self.audit_log[-30:])),
            in_transit=list(reversed(self.in_transit)),
            pending_orders=list(reversed(self.pending_orders)),
            workflow_metrics=twin_metrics,
            induction_summary=self.induction_summary,
        )
        self._cached_key = cache_key
        self._cached_snapshot = snapshot
        return snapshot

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

                # P80 Stress-Tested Donor Reserve Check (inspired by ShelfWatch planner.py)
                p80_rate = max(pred.daily_burn_rate, pred.p80_daily_burn)
                min_keep = math.ceil(p80_rate * self.config.donor_min_buffer_days)
                surplus_cap = max(0, pred.current_stock - min_keep)
                if surplus_cap >= 8 and pred.batches:
                    viable_batches = [b for b in pred.batches if b.expiry_days >= 6 and b.quantity > 0]
                    if viable_batches:
                        donors.append((pred, surplus_cap, viable_batches[0]))

                # Consider already in-transit units to avoid duplicate recommendations
                inbound_transit = sum(
                    s.units for s in self.in_transit
                    if s.to_facility_id == fid and s.medicine_id == mid and s.status == "in_transit"
                )
                target_stock = math.ceil(pred.daily_burn_rate * (self.config.safety_buffer_days + 12))
                if pred.status in ("critical", "warning") or pred.days_to_stockout < self.config.safety_buffer_days + 5:
                    need = max(0, target_stock - (pred.current_stock + inbound_transit))
                    if need >= 5:
                        recipients.append((pred, need))

            if not donors or not recipients:
                continue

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
                    dist_km = haversine_km(d_fac, r_fac)
                    transit_hours = max(0.8, dist_km / 42.0 + 0.6)
                    if (transit_hours / 24.0) >= max(1, d_batch.expiry_days - 1) or dist_km > 450.0:
                        c[idx] = 1e6
                        bounds.append((0, 0))
                        continue
                    transport_per_unit = (dist_km * 0.14) + (1.25 if med.cold_chain_required else 0.45)
                    urgency_reward = (25.0 if r_pred.status == "critical" else 14.0) + max(0.0, 12.0 - r_pred.days_to_stockout) * 1.5
                    expiry_reward = 16.0 if d_pred.stranded_expiry_units > 0 or d_batch.expiry_days <= 30 else 2.0
                    c[idx] = transport_per_unit - urgency_reward - expiry_reward
                    bounds.append((0, min(d_cap, r_need)))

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
                    dist_km = haversine_km(d_fac, r_fac)
                    transit_hours = round(max(0.8, dist_km / 42.0 + 0.6), 1)
                    cold_ok = (not med.cold_chain_required) or (d_fac.cold_chain_capable and r_fac.cold_chain_capable)
                    transport_cost = round(qty * ((dist_km * 0.14) + (1.25 if med.cold_chain_required else 0.45)), 2)

                    rescued = min(qty, d_pred.stranded_expiry_units) if d_batch.expiry_days <= self.config.expiry_warning_days else 0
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
                            p80_donor_safe=(d_pred.current_stock - qty) >= math.ceil(max(d_pred.daily_burn_rate, d_pred.p80_daily_burn) * self.config.donor_min_buffer_days),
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
        for o in self.pending_orders:
            if o.status == "ordered":
                key = (o.facility_id, o.medicine_id)
                inbound_by_key[key] = inbound_by_key.get(key, 0) + o.units

        for (fid, mid), pred in pred_map.items():
            med = self.medicines[mid]
            inbound = inbound_by_key.get((fid, mid), 0)
            effective_stock = pred.current_stock + inbound
            eff_lead = med.lead_time_days + self.config.lead_time_delay_days

            # Dual-Variance Criticality Safety Stock (SS = Z * sqrt(LT*sigma_D^2 + D^2*sigma_LT^2))
            safety_stock, svc_pct, rop = compute_criticality_safety_stock(
                pred.daily_burn_rate, eff_lead, med.criticality
            )

            annual_demand = pred.daily_burn_rate * 365.0
            annual_holding = max(0.5, med.holding_cost_per_unit_day * 365.0)
            eoq = max(med.min_order_qty, int(round(math.sqrt((2.0 * annual_demand * 45.0) / annual_holding))))
            eoq = int(math.ceil(eoq / 10.0) * 10)

            if effective_stock <= rop or pred.status != "healthy":
                deficit_to_target = max(0, rop + int(pred.daily_burn_rate * 14) - effective_stock)
                order_qty = max(med.min_order_qty, eoq, int(math.ceil(deficit_to_target / 10.0) * 10))
                urgency = "immediate" if effective_stock <= pred.daily_burn_rate * (eff_lead + 3) else "scheduled"
                poid = f"PO-{med.id.upper()}-{pred.facility_code}"
                status = self.po_decisions.get(poid, "recommended")

                rationale = (
                    f"Effective inventory ({pred.current_stock} on-hand + {inbound} inbound = {effective_stock} {med.unit}) "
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
                        safety_stock=safety_stock,
                        service_level_pct=svc_pct,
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
            remaining = target.units
            donor_batches = sorted(
                [b for b in self.batches if b.facility_id == target.from_facility_id and b.medicine_id == target.medicine_id and b.quantity > 0],
                key=lambda b: b.expiry_days,
            )
            moved_expiry = target.batch_expiry_days
            moved_date = donor_batches[0].expiry_date if donor_batches else _sim_date_str(self.current_day + target.batch_expiry_days)
            for b in donor_batches:
                if remaining <= 0:
                    break
                take = min(b.quantity, remaining)
                b.quantity -= take
                remaining -= take
            moved = target.units - remaining
            eta_days = 0 if target.transit_hours <= 2.5 else 1

            shipment = InTransitShipment(
                id=f"SHP-{len(self.in_transit) + 1:03d}",
                transfer_id=transfer_id,
                medicine_id=target.medicine_id,
                medicine_name=target.medicine_name,
                from_facility_code=target.from_facility_code,
                to_facility_id=target.to_facility_id,
                to_facility_code=target.to_facility_code,
                units=moved,
                batch_id=target.batch_id,
                batch_expiry_days=moved_expiry,
                eta_days=eta_days,
                days_remaining=eta_days,
                status="delivered" if eta_days == 0 else "in_transit",
            )
            self.in_transit.append(shipment)

            if eta_days == 0 and moved > 0:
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
                    timestamp=f"Day {self.current_day}",
                    action_type="transfer_approved",
                    title=f"Authorized Transfer: {moved} {target.medicine_name.split('(')[0].strip()}",
                    details=f"{target.from_facility_code} → {target.to_facility_code} ({'Same-day delivered' if eta_days == 0 else f'In transit, ETA {eta_days}d'})",
                    value_impact=target.value_saved,
                )
            )
        elif decision == "dismiss":
            self.transfer_decisions[transfer_id] = "dismissed"
            self.audit_log.append(
                AuditLogEntry(
                    id=f"AUD-{len(self.audit_log)+1:03d}",
                    timestamp=f"Day {self.current_day}",
                    action_type="transfer_dismissed",
                    title=f"Deferred Transfer {transfer_id}",
                    details=f"{target.from_facility_code} → {target.to_facility_code}",
                )
            )
        self._state_version += 1
        return self.analyze()

    def apply_procurement_decision(self, po_id: str, decision: str) -> DashboardSnapshot:
        snap = self.analyze()
        target = next((p for p in snap.procurements if p.id == po_id), None)
        if not target:
            raise ValueError(f"Procurement order '{po_id}' not found")
        if decision == "approve":
            self.po_decisions[po_id] = "ordered"
            fac = self.facilities[target.facility_id]
            self.pending_orders.append(
                PendingPurchaseOrder(
                    id=f"ORD-{len(self.pending_orders) + 1:03d}",
                    po_id=po_id,
                    medicine_id=target.medicine_id,
                    medicine_name=target.medicine_name,
                    facility_id=target.facility_id,
                    facility_code=fac.code,
                    units=target.recommended_order_units,
                    eta_days=target.lead_time_days,
                    days_remaining=target.lead_time_days,
                    estimated_cost=target.estimated_cost,
                    status="ordered",
                )
            )
            self.audit_log.append(
                AuditLogEntry(
                    id=f"AUD-{len(self.audit_log)+1:03d}",
                    timestamp=f"Day {self.current_day}",
                    action_type="po_placed",
                    title=f"Placed PO: {target.recommended_order_units} units {target.medicine_name.split('(')[0].strip()}",
                    details=f"Supplier dispatch to {target.facility_name} (ETA {target.lead_time_days}d)",
                    value_impact=target.estimated_cost,
                )
            )
        else:
            self.po_decisions[po_id] = "dismissed"
        self._state_version += 1
        return self.analyze()

    def adjust_stock(self, facility_id: str, medicine_id: str, delta_units: int, expiry_days: int, reason: str) -> DashboardSnapshot:
        if facility_id not in self.facilities or medicine_id not in self.medicines:
            raise ValueError("Invalid facility_id or medicine_id")
        if delta_units >= 0:
            exp_date = _sim_date_str(self.current_day + expiry_days)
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
            self.baseline_batches.append(
                InventoryBatch(
                    batch_id=f"ADJ-B-{len(self.baseline_batches)+1:03d}",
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
            for batch_pool in (self.batches, self.baseline_batches):
                rem = to_remove
                fac_batches = sorted(
                    [b for b in batch_pool if b.facility_id == facility_id and b.medicine_id == medicine_id and b.quantity > 0],
                    key=lambda b: b.expiry_days,
                )
                for b in fac_batches:
                    if rem <= 0:
                        break
                    take = min(b.quantity, rem)
                    b.quantity -= take
                    rem -= take

        med_name = self.medicines[medicine_id].name.split("(")[0].strip()
        fac_code = self.facilities[facility_id].code
        self.audit_log.append(
            AuditLogEntry(
                id=f"AUD-{len(self.audit_log)+1:03d}",
                timestamp=f"Day {self.current_day}",
                action_type="stock_adjusted",
                title=f"Inventory {'+' if delta_units >= 0 else ''}{delta_units} {med_name} @ {fac_code}",
                details=reason,
            )
        )
        self._state_version += 1
        return self.analyze()

    def _consume_one_day(self, batch_pool: list[InventoryBatch], is_baseline: bool) -> tuple[int, float, int, float]:
        """Simulate 1 day of FEFO consumption + expiry across all (facility, medicine) pairs."""
        stockout_events = 0
        missed_doses = 0.0
        expired_units = 0
        waste_value = 0.0

        # 1. Age all batches by 1 day and remove expired stock
        for b in batch_pool:
            if b.quantity <= 0:
                continue
            b.expiry_days -= 1
            if b.expiry_days <= 0:
                med = self.medicines.get(b.medicine_id)
                cost = med.unit_cost if med else 20.0
                expired_units += b.quantity
                waste_value += b.quantity * cost
                if not is_baseline:
                    self.audit_log.append(
                        AuditLogEntry(
                            id=f"AUD-{len(self.audit_log)+1:03d}",
                            timestamp=f"Day {self.current_day}",
                            action_type="expiry_waste",
                            title=f"Lot Expired: {b.batch_id} ({b.quantity}u)",
                            details=f"{self.facilities[b.facility_id].code} • {med.name if med else b.medicine_id}",
                            value_impact=round(b.quantity * cost, 2),
                        )
                    )
                b.quantity = 0

        # 2. FEFO daily consumption per facility & medicine
        for fid, fac in self.facilities.items():
            for mid, med in self.medicines.items():
                if (fid, mid) not in self.consumption:
                    continue
                burn, _, _ = self._effective_burn(fid, mid)
                need = max(1, int(round(burn)))
                fac_batches = sorted(
                    [b for b in batch_pool if b.facility_id == fid and b.medicine_id == mid and b.quantity > 0],
                    key=lambda b: b.expiry_days,
                )
                rem = need
                for b in fac_batches:
                    if rem <= 0:
                        break
                    take = min(b.quantity, rem)
                    b.quantity -= take
                    rem -= take
                if rem > 0:
                    stockout_events += 1
                    missed_doses += rem
                    if not is_baseline:
                        self.audit_log.append(
                            AuditLogEntry(
                                id=f"AUD-{len(self.audit_log)+1:03d}",
                                timestamp=f"Day {self.current_day}",
                                action_type="stockout_event",
                                title=f"Stockout @ {fac.code}: {med.name.split('(')[0].strip()}",
                                details=f"{rem} {med.unit} unmet clinical demand",
                            )
                        )

        return stockout_events, missed_doses, expired_units, waste_value

    def advance_days(self, days: int = 1) -> DashboardSnapshot:
        """Step the simulation forward by `days`, processing deliveries, POs, FEFO burn, and Digital Twin comparison."""
        for _ in range(days):
            self.current_day += 1

            # 1. Deliver in-transit transfers arriving today
            for shp in self.in_transit:
                if shp.status == "in_transit":
                    shp.days_remaining = max(0, shp.days_remaining - 1)
                    if shp.days_remaining == 0:
                        shp.status = "delivered"
                        self.batches.append(
                            InventoryBatch(
                                batch_id=f"{shp.batch_id}-DEL",
                                facility_id=shp.to_facility_id,
                                medicine_id=shp.medicine_id,
                                quantity=shp.units,
                                expiry_days=max(2, shp.batch_expiry_days - self.current_day),
                                expiry_date=_sim_date_str(max(2, shp.batch_expiry_days)),
                                lot_number=f"TRF-{shp.from_facility_code}",
                            )
                        )
                        self.audit_log.append(
                            AuditLogEntry(
                                id=f"AUD-{len(self.audit_log)+1:03d}",
                                timestamp=f"Day {self.current_day}",
                                action_type="transfer_delivered",
                                title=f"Transfer Delivered: {shp.units}u {shp.medicine_name.split('(')[0].strip()}",
                                details=f"{shp.from_facility_code} → {shp.to_facility_code}",
                            )
                        )

            # 2. Receive POs arriving today
            for ord_item in self.pending_orders:
                if ord_item.status == "ordered":
                    ord_item.days_remaining = max(0, ord_item.days_remaining - 1)
                    if ord_item.days_remaining == 0:
                        ord_item.status = "received"
                        self.batches.append(
                            InventoryBatch(
                                batch_id=f"PO-{ord_item.id}",
                                facility_id=ord_item.facility_id,
                                medicine_id=ord_item.medicine_id,
                                quantity=ord_item.units,
                                expiry_days=180,
                                expiry_date=_sim_date_str(self.current_day + 180),
                                lot_number=ord_item.po_id,
                            )
                        )
                        self.audit_log.append(
                            AuditLogEntry(
                                id=f"AUD-{len(self.audit_log)+1:03d}",
                                timestamp=f"Day {self.current_day}",
                                action_type="po_received",
                                title=f"Supplier Order Received: {ord_item.units}u {ord_item.medicine_name.split('(')[0].strip()}",
                                details=f"Stocked at {ord_item.facility_code} ({ord_item.po_id})",
                                value_impact=ord_item.estimated_cost,
                            )
                        )

            # 3. Simulate 1 day of FEFO consumption + expiry for BOTH AI-Managed and Unmitigated Baseline Twin
            ai_stk, ai_miss, ai_exp, ai_wval = self._consume_one_day(self.batches, is_baseline=False)
            base_stk, base_miss, base_exp, base_wval = self._consume_one_day(self.baseline_batches, is_baseline=True)

            self.ai_stockout_events += ai_stk
            self.ai_missed_doses += ai_miss
            self.ai_expired_units += ai_exp
            self.ai_waste_value += ai_wval

            self.baseline_stockout_events += base_stk
            self.baseline_missed_doses += base_miss
            self.baseline_expired_units += base_exp
            self.baseline_waste_value += base_wval

            self.timeline.append(
                DailyTimelinePoint(
                    day=self.current_day,
                    label=f"Day {self.current_day}",
                    ai_total_stock=sum(b.quantity for b in self.batches),
                    baseline_total_stock=sum(b.quantity for b in self.baseline_batches),
                    ai_stockouts=self.ai_stockout_events,
                    baseline_stockouts=self.baseline_stockout_events,
                    ai_expired_units=self.ai_expired_units,
                    baseline_expired_units=self.baseline_expired_units,
                )
            )

        self._state_version += 1
        return self.analyze()


_MAX_INDUCED_ROWS = 500


def _sanitize_csv_text(text: str) -> str:
    """Neutralize spreadsheet formula-injection prefixes (CWE-1236)."""
    cleaned = text.strip()
    while cleaned and cleaned[0] in ("=", "+", "-", "@", "\t", "\r"):
        cleaned = cleaned[1:].lstrip()
    return cleaned


def _parse_csv_rows(csv_text: str) -> list[InduceRow]:
    reader = csv.DictReader(io.StringIO(csv_text.strip()))
    parsed: list[InduceRow] = []
    for row_num, raw in enumerate(reader, start=1):
        if len(parsed) >= _MAX_INDUCED_ROWS:
            raise ValueError(f"CSV exceeds maximum supported limit of {_MAX_INDUCED_ROWS} telemetry rows.")
        norm = {str(k).strip().lower().replace(" ", "_"): (v.strip() if v else "") for k, v in raw.items() if k}
        fac_code = _sanitize_csv_text(norm.get("facility_code") or norm.get("facility") or norm.get("hospital") or "")
        med_name = _sanitize_csv_text(norm.get("medicine_name") or norm.get("medicine") or norm.get("drug") or "")
        if not fac_code or not med_name:
            continue
        try:
            stock = int(float(norm.get("current_stock") or norm.get("stock") or norm.get("quantity") or 0))
            burn = float(norm.get("daily_consumption") or norm.get("daily_burn") or norm.get("demand") or 1.5)
            exp_days = int(float(norm.get("expiry_days") or norm.get("days_to_expiry") or 60))
            lead = int(float(norm.get("lead_time_days") or norm.get("lead_time") or 4))
            cost = float(norm.get("unit_cost") or norm.get("cost") or 22.0)
        except (ValueError, TypeError) as exc:
            raise ValueError(f"Malformed numeric value on CSV row {row_num}: {exc}") from exc
        cold_str = (norm.get("cold_chain_required") or norm.get("cold_chain") or "false").lower()
        cold = cold_str in ("true", "1", "yes", "cold", "2-8c")
        fac_name_clean = _sanitize_csv_text(norm.get("facility_name") or "") or f"{fac_code.upper()} Clinical Center"
        parsed.append(
            InduceRow(
                facility_code=fac_code.upper()[:32],
                facility_name=fac_name_clean[:120],
                medicine_name=med_name[:120],
                current_stock=max(0, min(1_000_000, stock)),
                daily_consumption=max(0.2, min(100_000.0, burn)),
                expiry_days=max(1, min(1095, exp_days)),
                lead_time_days=max(1, min(30, lead)),
                unit_cost=max(1.0, min(100_000.0, cost)),
                cold_chain_required=cold,
            )
        )
    return parsed


def build_engine_from_induced_data(req: InduceDataRequest) -> SupplyIntelligenceEngine:
    """Ingest real-world CSV or JSON telemetry rows and build a live optimization engine."""
    rows = [
        r.model_copy(
            update={
                "facility_code": (_sanitize_csv_text(r.facility_code) or "FAC-IND").upper()[:32],
                "facility_name": _sanitize_csv_text(r.facility_name or "") or None,
                "medicine_name": (_sanitize_csv_text(r.medicine_name) or "Essential Medicine")[:120],
            }
        )
        for r in (req.rows or [])
    ]
    if req.csv_text and req.csv_text.strip():
        rows.extend(_parse_csv_rows(req.csv_text))
    if len(rows) > _MAX_INDUCED_ROWS:
        raise ValueError(f"Telemetry induction limited to {_MAX_INDUCED_ROWS} rows per batch.")
    if not rows:
        raise ValueError("No valid rows found. Include columns: facility_code, medicine_name, current_stock, daily_consumption, expiry_days")

    fac_codes = list(dict.fromkeys(r.facility_code.upper() for r in rows))
    med_names = list(dict.fromkeys(r.medicine_name for r in rows))

    facilities: list[Facility] = []
    n_f = max(1, len(fac_codes))
    for i, code in enumerate(fac_codes):
        angle = (2 * math.pi * i) / n_f - math.pi / 2
        row_match = next(r for r in rows if r.facility_code.upper() == code)
        fid = f"ind-{code.lower().replace(' ', '-')}"
        facilities.append(
            Facility(
                id=fid,
                name=row_match.facility_name or f"{code} Medical Center",
                code=code,
                facility_type="Induced Facility",
                region="Ingested Network",
                lat=round(40.70 + 0.08 * math.sin(angle), 4),
                lng=round(-73.95 + 0.10 * math.cos(angle), 4),
                map_x=round(50 + 32 * math.cos(angle), 1),
                map_y=round(50 + 30 * math.sin(angle), 1),
                cold_chain_capable=True,
                capacity_units=5000,
            )
        )

    fac_id_by_code = {f.code: f.id for f in facilities}

    medicines: list[Medicine] = []
    med_id_by_name: dict[str, str] = {}
    for idx, mname in enumerate(med_names):
        mid = f"ind-med-{idx + 1}"
        med_id_by_name[mname] = mid
        sample = next(r for r in rows if r.medicine_name == mname)
        medicines.append(
            Medicine(
                id=mid,
                name=mname,
                generic_name=mname.split("(")[0].strip(),
                atc_code=f"IND-{idx + 1:03d}",
                category="Cold Chain" if sample.cold_chain_required else "Essential Supply",
                unit="units",
                unit_cost=sample.unit_cost,
                cold_chain_required=sample.cold_chain_required,
                criticality="vital",
                lead_time_days=sample.lead_time_days,
                min_order_qty=30,
                holding_cost_per_unit_day=round(max(0.04, sample.unit_cost * 0.004), 3),
            )
        )

    batches: list[InventoryBatch] = []
    burn_by_pair: dict[tuple[str, str], float] = {}
    for idx, r in enumerate(rows):
        fid = fac_id_by_code[r.facility_code.upper()]
        mid = med_id_by_name[r.medicine_name]
        batches.append(
            InventoryBatch(
                batch_id=f"IND-{idx + 1:03d}",
                facility_id=fid,
                medicine_id=mid,
                quantity=r.current_stock,
                expiry_days=r.expiry_days,
                expiry_date=_sim_date_str(r.expiry_days),
                lot_number=f"CSV-{r.facility_code.upper()}-{idx + 1}",
            )
        )
        burn_by_pair[(fid, mid)] = r.daily_consumption

    consumption: list[ConsumptionProfile] = []
    for (fid, mid), burn in burn_by_pair.items():
        history = [
            max(0.2, round(burn * (1.0 + 0.08 * math.sin(d * 2 * math.pi / 7.0)), 2))
            for d in range(30)
        ]
        consumption.append(
            ConsumptionProfile(
                facility_id=fid,
                medicine_id=mid,
                base_daily_demand=burn,
                daily_history=history,
            )
        )

    summary = f"Ingested {len(rows)} telemetry records across {len(facilities)} facilities and {len(medicines)} medicines."
    cfg = SimulationConfig(scenario_id="induced")
    return SupplyIntelligenceEngine(
        "induced",
        f"{req.dataset_name} ({len(facilities)} Facilities • {len(medicines)} Medicines)",
        facilities,
        medicines,
        batches,
        consumption,
        cfg,
        induction_summary=summary,
    )
