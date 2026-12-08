"""Regression coverage for the public demo's browser and inventory boundaries."""

from collections import Counter

import pytest
from fastapi.testclient import TestClient

from app.data_seed import get_challenge_dataset, sim_date_str
from app.engine import SupplyIntelligenceEngine
from app.main import app
from app.optimizer_lp import _build_lp_constraints


def test_sessions_keep_edits_and_resets_private():
    with TestClient(app, base_url="https://testserver") as a, TestClient(app, base_url="https://testserver") as b:
        initial = a.get("/api/snapshot")
        cookie = initial.headers["set-cookie"].lower()
        assert all(flag in cookie for flag in ("httponly", "secure", "samesite=strict", "path=/api"))
        a.post("/api/advance-day", json={"days": 2}).raise_for_status()
        assert b.get("/api/snapshot").json()["workflow_metrics"]["current_day"] == 0
        b.post("/api/reset?scenario=regional").raise_for_status()
        assert a.get("/api/health").json()["scenario"] == "challenge"
        assert a.get("/api/snapshot").json()["workflow_metrics"]["current_day"] == 2
        assert a.cookies.get("medsupply_workspace") != b.cookies.get("medsupply_workspace")


def test_expired_session_must_reload_before_mutating(monkeypatch):
    with TestClient(app) as client:
        client.get("/api/snapshot").raise_for_status()
        monkeypatch.setattr("app.workspaces._IDLE_SECONDS", 0)
        response = client.post("/api/advance-day", json={"days": 3})
        assert response.status_code == 409
        assert client.get("/api/snapshot").json()["workflow_metrics"]["current_day"] == 0


def test_constraint_storage_grows_by_two_entries_per_route():
    matrix, caps = _build_lp_constraints([(None, 12, None)] * 40, [(None, 6)] * 32)
    assert matrix.shape == (72, 1280)
    assert matrix.nnz == 2560
    assert caps.tolist() == [12] * 40 + [6] * 32


@pytest.mark.parametrize("overnight", [False, True])
def test_only_assigned_lot_moves_and_retains_its_calendar_expiry(overnight):
    facilities, medicines, batches, demand = get_challenge_dataset()
    donor = next(b for b in batches if b.batch_id == "BX-B01")
    # Plenty of total stock, but the oldest lot is already too short-dated to dispatch.
    donor.expiry_days = 2
    donor.expiry_date = sim_date_str(2)
    if overnight:
        next(f for f in facilities if f.id == "fac-b").lat += 0.8
    engine = SupplyIntelligenceEngine("challenge", "Lot test", facilities, medicines, batches, demand)
    snap = engine.analyze()
    transfer = next(t for t in snap.transfers if t.medicine_id == "med-x" and t.to_facility_id == "fac-a")
    assert transfer.batch_id == "BX-B02"
    original = next(b for b in batches if b.batch_id == transfer.batch_id)
    units_before = sum(b.quantity for b in engine.batches)
    updated = engine.apply_transfer_decision(transfer.id, "approve")
    assert engine.apply_transfer_decision(transfer.id, "approve").in_transit == updated.in_transit
    source = next(b for b in engine.batches if b.batch_id == transfer.batch_id)
    assert source.quantity == original.quantity - transfer.units
    assert next(b for b in engine.batches if b.batch_id == donor.batch_id).quantity == donor.quantity
    shipment = updated.in_transit[0]
    assert shipment.eta_days == int(overnight)
    travelling = sum(s.units for s in updated.in_transit if s.status == "in_transit")
    assert sum(b.quantity for b in engine.batches) + travelling == units_before
    if overnight:
        engine.advance_days()
    receipt = next(b for b in engine.batches if b.batch_id == f"{source.batch_id}-{shipment.id}")
    assert receipt.expiry_date == original.expiry_date
    assert receipt.expiry_days == original.expiry_days - int(overnight)
    assert receipt.lot_number == original.lot_number


def test_whole_plan_respects_lot_availability_and_shared_donor_reserve():
    import math

    facilities, medicines, batches, demand = get_challenge_dataset()
    engine = SupplyIntelligenceEngine("challenge", "Joint plan", facilities, medicines, batches, demand)
    snap = engine.analyze()
    lot_units = Counter()
    outbound = Counter()
    rescued = Counter()
    for t in snap.transfers:
        lot_units[t.batch_id] += t.units
        outbound[t.from_facility_id, t.medicine_id] += t.units
        rescued[t.from_facility_id, t.medicine_id] += t.expiry_units_rescued
    assert len({t.id for t in snap.transfers}) == len(snap.transfers)
    assert all(lot_units[b.batch_id] <= b.quantity for b in batches)
    for p in snap.predictions:
        key = (p.facility_id, p.medicine_id)
        limit = p.current_stock - math.ceil(max(p.p80_daily_burn, p.daily_burn_rate) * engine.config.donor_min_buffer_days)
        assert outbound[key] <= max(limit, 0)
        assert rescued[key] <= p.stranded_expiry_units
