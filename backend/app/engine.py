"""Stateful AI Supply Intelligence Engine, Digital Twin, and cached optimization facade."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime
from typing import Literal

from app.cache import LruPayloadCache, payload_digest
from app.data_seed import sim_date_str
from app.ingestion import parse_csv_rows, prepare_induced_dataset, sanitize_csv_text
from app.intelligence import chain_consolidated_routes
from app.models import (
    AuditLogEntry,
    ConsumptionProfile,
    DailyTimelinePoint,
    DashboardSnapshot,
    Facility,
    InduceDataRequest,
    InTransitShipment,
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
from app.twin_simulator import (
    apply_stock_adjustment_pools,
    consume_one_day,
    deliver_arriving_shipments,
    receive_arriving_orders,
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
        config: SimulationConfig | None = None,
        induction_summary: str | None = None,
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
        self._snapshot_cache = LruPayloadCache(max_entries=16)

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
        cache_key = payload_digest({"v": self._state_version, "cfg": self.config.model_dump()})
        if isinstance(cached := self._snapshot_cache.get(cache_key), DashboardSnapshot):
            return cached

        predictions: list[StockoutPrediction] = []
        pred_map: dict[tuple[str, str], StockoutPrediction] = {}
        stock_by_pair: dict[tuple[str, str], list[InventoryBatch]] = defaultdict(list)
        for batch in self.batches:
            if batch.quantity > 0:
                stock_by_pair[(batch.facility_id, batch.medicine_id)].append(batch)
        for fid, fac in self.facilities.items():
            for mid, med in self.medicines.items():
                fac_batches = sorted(
                    stock_by_pair.get((fid, mid), []),
                    key=lambda b: b.expiry_days,
                )
                profile = self.consumption.get((fid, mid))
                if not fac_batches and not profile:
                    continue
                pred = build_pair_prediction(
                    fac, med, fac_batches, profile, self.config, self.current_day
                )
                predictions.append(pred)
                pred_map[(fid, mid)] = pred

        enrich_predictions_with_diagnostics(
            predictions, list(self.facilities.values()), self.config
        )
        transfers = optimize_redistribution(
            self.medicines,
            self.facilities,
            pred_map,
            self.in_transit,
            self.transfer_decisions,
            self.config,
        )
        routes = chain_consolidated_routes(
            transfers,
            self.facilities,
            {m.id: m.cold_chain_required for m in self.medicines.values()},
        )
        procurements = plan_procurement(
            self.medicines,
            pred_map,
            transfers,
            self.pending_orders,
            self.po_decisions,
            self.config.lead_time_delay_days,
            self.in_transit,
        )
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
            ai_briefs=generate_ai_briefs(predictions, transfers, procurements),
            impact=compute_impact(
                self.medicines, self.facilities, self.batches, predictions, transfers, procurements
            ),
            audit_log=list(reversed(self.audit_log[-30:])),
            in_transit=list(reversed(self.in_transit)),
            pending_orders=list(reversed(self.pending_orders)),
            workflow_metrics=self._build_twin_metrics(),
            induction_summary=self.induction_summary,
        )
        self._snapshot_cache.set(cache_key, snapshot)
        return snapshot

    def _execute_transfer_approval(self, target: TransferProposal) -> None:
        """Deduct donor FEFO batches and dispatch same-day or in-transit transfer shipment."""
        batch = next(
            (
                b
                for b in self.batches
                if b.batch_id == target.batch_id
                and b.facility_id == target.from_facility_id
                and b.medicine_id == target.medicine_id
            ),
            None,
        )
        if batch is None or batch.quantity < target.units:
            raise ValueError("Assigned lot has insufficient stock")
        moved = target.units
        batch.quantity -= moved
        moved_date = batch.expiry_date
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
                lot_number=batch.lot_number,
                days_remaining=eta_days,
                status="delivered" if not eta_days else "in_transit",
            )
        )
        if not eta_days and moved > 0:
            self.batches.append(
                InventoryBatch(
                    batch_id=f"{target.batch_id}-{self.in_transit[-1].id}",
                    facility_id=target.to_facility_id,
                    medicine_id=target.medicine_id,
                    quantity=moved,
                    expiry_days=target.batch_expiry_days,
                    expiry_date=moved_date,
                    lot_number=batch.lot_number,
                )
            )
        self.transfer_decisions[target.id] = "approved"
        note = "Same-day delivered" if not eta_days else f"In transit, ETA {eta_days}d"
        self._record_audit(
            "transfer_approved",
            f"Authorized Transfer: {moved} {short_med_name(target.medicine_name)}",
            f"{target.from_facility_code} → {target.to_facility_code} ({note})",
            value_impact=target.value_saved,
        )

    def apply_transfer_decision(
        self, transfer_id: str, decision: Literal["approve", "dismiss"]
    ) -> DashboardSnapshot:
        """Approve or dismiss a proposed inter-facility LP redistribution order."""
        snap = self.analyze()
        if self.transfer_decisions.get(transfer_id) == "approved":
            return snap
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

    def apply_procurement_decision(
        self, po_id: str, decision: Literal["approve", "dismiss"]
    ) -> DashboardSnapshot:
        """Issue or dismiss a recommended supplier purchase order idempotently."""
        snap = self.analyze()
        if any(order.po_id == po_id for order in self.pending_orders):
            return snap
        target = next((p for p in snap.procurements if p.id == po_id), None)
        if not target:
            raise ValueError(f"Procurement order '{po_id}' not found")
        if decision == "approve" and target.status != "ordered":
            self.po_decisions[po_id] = "ordered"
            self.pending_orders.append(
                PendingPurchaseOrder(
                    id=f"ORD-{len(self.pending_orders) + 1:03d}",
                    po_id=po_id,
                    medicine_id=target.medicine_id,
                    medicine_name=target.medicine_name,
                    facility_id=target.facility_id,
                    facility_code=self.facilities[target.facility_id].code,
                    units=target.recommended_order_units,
                    eta_days=target.lead_time_days,
                    days_remaining=target.lead_time_days,
                    estimated_cost=target.estimated_cost,
                    status="ordered",
                )
            )
            self._record_audit(
                "po_placed",
                f"Placed PO: {target.recommended_order_units} units "
                f"{short_med_name(target.medicine_name)}",
                f"Supplier dispatch to {target.facility_name} (ETA {target.lead_time_days}d)",
                value_impact=target.estimated_cost,
            )
        elif decision == "dismiss":
            self.po_decisions[po_id] = "dismissed"
        self._state_version += 1
        return self.analyze()

    def adjust_stock(
        self, facility_id: str, medicine_id: str, delta_units: int, expiry_days: int, reason: str
    ) -> DashboardSnapshot:
        """Apply a manual stock receipt or FEFO drawdown symmetrically across both twins."""
        if facility_id not in self.facilities or medicine_id not in self.medicines:
            raise ValueError("Invalid facility_id or medicine_id")
        apply_stock_adjustment_pools(
            (self.batches, self.baseline_batches),
            facility_id,
            medicine_id,
            delta_units,
            expiry_days,
            self.current_day,
        )
        sign = "+" if delta_units >= 0 else ""
        self._record_audit(
            "stock_adjusted",
            f"Inventory {sign}{delta_units} {short_med_name(self.medicines[medicine_id].name)} "
            f"@ {self.facilities[facility_id].code}",
            reason,
        )
        self._state_version += 1
        return self.analyze()

    def advance_days(self, days: int = 1) -> DashboardSnapshot:
        """Step the simulation forward by `days` across AI-managed and baseline twin pools."""
        for _ in range(days):
            self.current_day += 1
            deliver_arriving_shipments(
                self.in_transit, self.batches, self.current_day, self._record_audit
            )
            receive_arriving_orders(
                self.pending_orders, self.batches, self.current_day, self._record_audit
            )

            ai_stk, ai_miss, ai_exp, ai_wval = consume_one_day(
                self.batches,
                self.consumption,
                self.medicines,
                self.facilities,
                self.config,
                self.current_day,
                False,
                self._record_audit,
            )
            base_stk, base_miss, base_exp, base_wval = consume_one_day(
                self.baseline_batches,
                self.consumption,
                self.medicines,
                self.facilities,
                self.config,
                self.current_day,
                True,
                self._record_audit,
            )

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
