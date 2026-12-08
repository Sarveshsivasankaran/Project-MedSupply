"""Stateful AI Supply Intelligence Engine, Digital Twin & Decision Handlers."""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional

from app.data_seed import sim_date_str
from app.ingestion import parse_csv_rows, prepare_induced_dataset, sanitize_csv_text
from app.intelligence import chain_consolidated_routes
from app.models import (
    AuditLogEntry,
    ConsumptionProfile,
    DailyTimelinePoint,
    DashboardSnapshot,
    Facility,
    InTransitShipment,
    InduceDataRequest,
    InventoryBatch,
    Medicine,
    PendingPurchaseOrder,
    SimulationConfig,
    StockoutPrediction,
    TransferProposal,
    WorkflowTwinMetrics,
)
from app.optimizer import (
    build_pair_prediction,
    compute_impact,
    enrich_predictions_with_diagnostics,
    generate_ai_briefs,
    optimize_redistribution,
    plan_procurement,
    short_med_name,
)

_sim_date_str = sim_date_str
_sanitize_csv_text = sanitize_csv_text
_parse_csv_rows = parse_csv_rows


class SupplyIntelligenceEngine:
    """Stateful simulation, digital twin, and LP optimization orchestrator."""

    def __init__(
        self,
        scenario_id: Literal["challenge", "regional", "induced"],
        scenario_name: str,
        facilities: list[Facility],
        medicines: list[Medicine],
        batches: list[InventoryBatch],
        consumption: list[ConsumptionProfile],
        config: Optional[SimulationConfig] = None,
        induction_summary: Optional[str] = None,
    ) -> None:
        """Initialize AI-managed and unmitigated baseline twin state from scenario inputs."""
        self.scenario_id: Literal["challenge", "regional", "induced"] = scenario_id
        self.scenario_name = scenario_name
        self.facilities = {f.id: f for f in facilities}
        self.medicines = {m.id: m for m in medicines}
        self.batches = [b.model_copy() for b in batches]
        self.baseline_batches = [b.model_copy() for b in batches]
        self.consumption = {(c.facility_id, c.medicine_id): c for c in consumption}
        self.config = config or SimulationConfig(scenario_id=scenario_id)
        self.induction_summary = induction_summary

        self.transfer_decisions: dict[str, Literal["recommended", "approved", "dismissed"]] = {}
        self.po_decisions: dict[str, Literal["recommended", "ordered", "dismissed"]] = {}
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
        total_initial = sum(b.quantity for b in self.batches)
        self.timeline: list[DailyTimelinePoint] = [
            DailyTimelinePoint(
                day=0,
                label="Day 0",
                ai_total_stock=total_initial,
                baseline_total_stock=total_initial,
                ai_stockouts=0,
                baseline_stockouts=0,
                ai_expired_units=0,
                baseline_expired_units=0,
            )
        ]
        if induction_summary:
            self._record_audit("data_induced", "Real-World Dataset Induced", induction_summary)

    def _record_audit(
        self,
        action_type: Literal[
            "transfer_approved",
            "transfer_delivered",
            "transfer_dismissed",
            "po_placed",
            "po_received",
            "stock_adjusted",
            "simulation_updated",
            "day_advanced",
            "stockout_event",
            "expiry_waste",
            "data_induced",
        ],
        title: str,
        details: str,
        value_impact: float = 0.0,
    ) -> None:
        """Append a chronological audit entry to the engine workflow log."""
        self.audit_log.append(
            AuditLogEntry(
                id=f"AUD-{len(self.audit_log) + 1:03d}",
                timestamp=f"Day {self.current_day}",
                action_type=action_type,
                title=title,
                details=details,
                value_impact=value_impact,
            )
        )

    def _deduct_fefo_batches(
        self,
        batch_pool: list[InventoryBatch],
        facility_id: str,
        medicine_id: str,
        units_needed: int,
    ) -> tuple[int, str]:
        """Deduct units greedily in ascending expiry order; return (remaining_unmet, earliest_date)."""
        ordered = sorted(
            (b for b in batch_pool if b.facility_id == facility_id and b.medicine_id == medicine_id and b.quantity > 0),
            key=lambda b: b.expiry_days,
        )
        earliest_date = ordered[0].expiry_date if ordered else sim_date_str(self.current_day + 30)
        remaining = max(0, units_needed)
        for batch in ordered:
            if remaining <= 0:
                break
            take = min(batch.quantity, remaining)
            batch.quantity -= take
            remaining -= take
        return remaining, earliest_date

    def _build_twin_metrics(self) -> WorkflowTwinMetrics:
        """Build summary digital-twin metrics contrasting AI orchestration vs baseline."""
        return WorkflowTwinMetrics(
            current_day=self.current_day,
            sim_date=sim_date_str(self.current_day),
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

    def analyze(self) -> DashboardSnapshot:
        """Compute cached full-network predictions, LP transfers, VRP routes, EOQ orders & KPIs."""
        cache_key = (self._state_version, self.config.model_dump_json())
        if self._cached_key == cache_key and self._cached_snapshot is not None:
            return self._cached_snapshot

        predictions: list[StockoutPrediction] = []
        pred_map: dict[tuple[str, str], StockoutPrediction] = {}
        for fid, fac in self.facilities.items():
            for mid, med in self.medicines.items():
                fac_batches = sorted(
                    (b for b in self.batches if b.facility_id == fid and b.medicine_id == mid and b.quantity > 0),
                    key=lambda b: b.expiry_days,
                )
                profile = self.consumption.get((fid, mid))
                if not fac_batches and not profile:
                    continue
                pred = build_pair_prediction(fac, med, fac_batches, profile, self.config, self.current_day)
                predictions.append(pred)
                pred_map[(fid, mid)] = pred

        enrich_predictions_with_diagnostics(predictions, list(self.facilities.values()), self.config)
        transfers = optimize_redistribution(
            self.medicines, self.facilities, pred_map, self.in_transit, self.transfer_decisions, self.config
        )
        cold_map = {m.id: m.cold_chain_required for m in self.medicines.values()}
        routes = chain_consolidated_routes(transfers, self.facilities, cold_map)
        procurements = plan_procurement(
            self.medicines, pred_map, transfers, self.pending_orders, self.po_decisions, self.config.lead_time_delay_days
        )
        ai_briefs = generate_ai_briefs(predictions, transfers, procurements)
        impact = compute_impact(self.medicines, self.facilities, self.batches, predictions, transfers, procurements)
        predictions.sort(key=lambda p: (p.days_to_stockout, -p.stranded_expiry_units))

        snapshot = DashboardSnapshot(
            scenario_id=self.scenario_id,
            scenario_name=self.scenario_name,
            generated_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            config=self.config,
            facilities=list(self.facilities.values()),
            medicines=list(self.medicines.values()),
            predictions=predictions,
            transfers=transfers,
            consolidated_routes=routes,
            procurements=procurements,
            ai_briefs=ai_briefs,
            impact=impact,
            audit_log=list(reversed(self.audit_log[-30:])),
            in_transit=list(reversed(self.in_transit)),
            pending_orders=list(reversed(self.pending_orders)),
            workflow_metrics=self._build_twin_metrics(),
            induction_summary=self.induction_summary,
        )
        self._cached_key = cache_key
        self._cached_snapshot = snapshot
        return snapshot

    def _execute_transfer_approval(self, target: TransferProposal) -> None:
        """Deduct donor FEFO batches and dispatch same-day or in-transit transfer shipment."""
        unmet, moved_date = self._deduct_fefo_batches(
            self.batches, target.from_facility_id, target.medicine_id, target.units
        )
        moved = target.units - unmet
        eta_days = 0 if target.transit_hours <= 2.5 else 1
        self.in_transit.append(
            InTransitShipment(
                id=f"SHP-{len(self.in_transit) + 1:03d}",
                transfer_id=target.id,
                medicine_id=target.medicine_id,
                medicine_name=target.medicine_name,
                from_facility_code=target.from_facility_code,
                to_facility_id=target.to_facility_id,
                to_facility_code=target.to_facility_code,
                units=moved,
                batch_id=target.batch_id,
                batch_expiry_days=target.batch_expiry_days,
                eta_days=eta_days,
                days_remaining=eta_days,
                status="delivered" if eta_days == 0 else "in_transit",
            )
        )
        if eta_days == 0 and moved > 0:
            self.batches.append(
                InventoryBatch(
                    batch_id=f"{target.batch_id}-TRF",
                    facility_id=target.to_facility_id,
                    medicine_id=target.medicine_id,
                    quantity=moved,
                    expiry_days=target.batch_expiry_days,
                    expiry_date=moved_date,
                    lot_number=f"TRF-{target.from_facility_code}",
                )
            )
        self.transfer_decisions[target.id] = "approved"
        delivery_note = "Same-day delivered" if eta_days == 0 else f"In transit, ETA {eta_days}d"
        self._record_audit(
            "transfer_approved",
            f"Authorized Transfer: {moved} {short_med_name(target.medicine_name)}",
            f"{target.from_facility_code} → {target.to_facility_code} ({delivery_note})",
            value_impact=target.value_saved,
        )

    def apply_transfer_decision(self, transfer_id: str, decision: Literal["approve", "dismiss"]) -> DashboardSnapshot:
        """Approve or dismiss a proposed inter-facility LP redistribution order."""
        snap = self.analyze()
        target = next((t for t in snap.transfers if t.id == transfer_id), None)
        if not target:
            raise ValueError(f"Transfer proposal '{transfer_id}' not found")

        if decision == "approve" and target.status != "approved":
            self._execute_transfer_approval(target)
        elif decision == "dismiss" and target.status != "dismissed":
            self.transfer_decisions[transfer_id] = "dismissed"
            self._record_audit(
                "transfer_dismissed",
                f"Deferred Transfer {transfer_id}",
                f"{target.from_facility_code} → {target.to_facility_code}",
            )
        self._state_version += 1
        return self.analyze()

    def apply_procurement_decision(self, po_id: str, decision: Literal["approve", "dismiss"]) -> DashboardSnapshot:
        """Issue or dismiss a recommended supplier purchase order idempotently."""
        snap = self.analyze()
        target = next((p for p in snap.procurements if p.id == po_id), None)
        if not target:
            raise ValueError(f"Procurement order '{po_id}' not found")

        if decision == "approve" and target.status != "ordered":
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
            self._record_audit(
                "po_placed",
                f"Placed PO: {target.recommended_order_units} units {short_med_name(target.medicine_name)}",
                f"Supplier dispatch to {target.facility_name} (ETA {target.lead_time_days}d)",
                value_impact=target.estimated_cost,
            )
        elif decision == "dismiss":
            self.po_decisions[po_id] = "dismissed"
        self._state_version += 1
        return self.analyze()

    def adjust_stock(
        self,
        facility_id: str,
        medicine_id: str,
        delta_units: int,
        expiry_days: int,
        reason: str,
    ) -> DashboardSnapshot:
        """Apply a manual stock receipt or FEFO drawdown symmetrically across both twins."""
        if facility_id not in self.facilities or medicine_id not in self.medicines:
            raise ValueError("Invalid facility_id or medicine_id")
        if delta_units >= 0:
            exp_date = sim_date_str(self.current_day + expiry_days)
            for prefix, pool in (("ADJ", self.batches), ("ADJ-B", self.baseline_batches)):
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
            for pool in (self.batches, self.baseline_batches):
                self._deduct_fefo_batches(pool, facility_id, medicine_id, abs(delta_units))

        med_label = short_med_name(self.medicines[medicine_id].name)
        fac_code = self.facilities[facility_id].code
        sign = "+" if delta_units >= 0 else ""
        self._record_audit("stock_adjusted", f"Inventory {sign}{delta_units} {med_label} @ {fac_code}", reason)
        self._state_version += 1
        return self.analyze()

    def _age_and_expire_batches(self, batch_pool: list[InventoryBatch], is_baseline: bool) -> tuple[int, float]:
        """Decrement batch shelf-lives by 1 day and tally expired waste."""
        expired_units = 0
        waste_value = 0.0
        for batch in batch_pool:
            if batch.quantity <= 0:
                continue
            batch.expiry_days -= 1
            if batch.expiry_days > 0:
                continue
            med = self.medicines.get(batch.medicine_id)
            cost = med.unit_cost if med else 20.0
            expired_units += batch.quantity
            waste_value += batch.quantity * cost
            if not is_baseline:
                self._record_audit(
                    "expiry_waste",
                    f"Lot Expired: {batch.batch_id} ({batch.quantity}u)",
                    f"{self.facilities[batch.facility_id].code} • {med.name if med else batch.medicine_id}",
                    value_impact=round(batch.quantity * cost, 2),
                )
            batch.quantity = 0
        return expired_units, waste_value

    def _consume_one_day(self, batch_pool: list[InventoryBatch], is_baseline: bool) -> tuple[int, float, int, float]:
        """Simulate one day of expiration and FEFO consumption across one twin pool."""
        expired_units, waste_value = self._age_and_expire_batches(batch_pool, is_baseline)
        stockout_events = 0
        missed_doses = 0.0
        for (fid, mid), profile in self.consumption.items():
            surge_mult = 1.0 + (
                self.config.surge_pct / 100.0 if self.config.surge_facility_id in (None, "", fid) else 0.0
            )
            daily_need = max(1, int(round(profile.base_daily_demand * surge_mult)))
            unmet, _ = self._deduct_fefo_batches(batch_pool, fid, mid, daily_need)
            if unmet > 0:
                stockout_events += 1
                missed_doses += unmet
                if not is_baseline:
                    med = self.medicines[mid]
                    self._record_audit(
                        "stockout_event",
                        f"Stockout @ {self.facilities[fid].code}: {short_med_name(med.name)}",
                        f"{unmet} {med.unit} unmet clinical demand",
                    )
        return stockout_events, missed_doses, expired_units, waste_value

    def _deliver_arriving_shipments(self) -> None:
        """Advance in-transit shipments by 1 day and credit arrived FEFO batches."""
        for shp in self.in_transit:
            if shp.status != "in_transit":
                continue
            shp.days_remaining = max(0, shp.days_remaining - 1)
            if shp.days_remaining > 0:
                continue
            shp.status = "delivered"
            rem_expiry = max(2, shp.batch_expiry_days - max(1, shp.eta_days))
            self.batches.append(
                InventoryBatch(
                    batch_id=f"{shp.batch_id}-DEL",
                    facility_id=shp.to_facility_id,
                    medicine_id=shp.medicine_id,
                    quantity=shp.units,
                    expiry_days=rem_expiry,
                    expiry_date=sim_date_str(self.current_day + rem_expiry),
                    lot_number=f"TRF-{shp.from_facility_code}",
                )
            )
            self._record_audit(
                "transfer_delivered",
                f"Transfer Delivered: {shp.units}u {short_med_name(shp.medicine_name)}",
                f"{shp.from_facility_code} → {shp.to_facility_code}",
            )

    def _receive_arriving_orders(self) -> None:
        """Advance open supplier POs by 1 day and credit fresh batches upon arrival."""
        for ord_item in self.pending_orders:
            if ord_item.status != "ordered":
                continue
            ord_item.days_remaining = max(0, ord_item.days_remaining - 1)
            if ord_item.days_remaining > 0:
                continue
            ord_item.status = "received"
            self.batches.append(
                InventoryBatch(
                    batch_id=f"PO-{ord_item.id}",
                    facility_id=ord_item.facility_id,
                    medicine_id=ord_item.medicine_id,
                    quantity=ord_item.units,
                    expiry_days=180,
                    expiry_date=sim_date_str(self.current_day + 180),
                    lot_number=ord_item.po_id,
                )
            )
            self._record_audit(
                "po_received",
                f"Supplier Order Received: {ord_item.units}u {short_med_name(ord_item.medicine_name)}",
                f"Stocked at {ord_item.facility_code} ({ord_item.po_id})",
                value_impact=ord_item.estimated_cost,
            )

    def advance_days(self, days: int = 1) -> DashboardSnapshot:
        """Step the simulation forward by `days` across AI-managed and baseline twin pools."""
        for _ in range(days):
            self.current_day += 1
            self._deliver_arriving_shipments()
            self._receive_arriving_orders()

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


def build_engine_from_induced_data(req: InduceDataRequest) -> SupplyIntelligenceEngine:
    """Ingest real-world CSV or JSON telemetry rows and instantiate a fresh engine."""
    title, facilities, medicines, batches, consumption, summary = prepare_induced_dataset(req)
    return SupplyIntelligenceEngine(
        "induced",
        title,
        facilities,
        medicines,
        batches,
        consumption,
        SimulationConfig(scenario_id="induced"),
        induction_summary=summary,
    )
