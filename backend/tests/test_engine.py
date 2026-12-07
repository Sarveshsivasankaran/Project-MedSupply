"""Pytest verification for Project MedSupply optimization & forecasting engine."""

from fastapi.testclient import TestClient
from app.main import app


client = TestClient(app)


def test_challenge_benchmark_matches_problem_statement():
    resp = client.get("/api/snapshot?scenario=challenge")
    assert resp.status_code == 200
    data = resp.json()

    preds = {(p["facility_id"], p["medicine_id"]): p for p in data["predictions"]}

    # Verify exact inventory table from Section 4
    assert preds[("fac-a", "med-x")]["current_stock"] == 5
    assert preds[("fac-b", "med-x")]["current_stock"] == 100
    assert preds[("fac-c", "med-x")]["current_stock"] == 20
    assert preds[("fac-a", "med-y")]["current_stock"] == 80
    assert preds[("fac-b", "med-y")]["current_stock"] == 10
    assert preds[("fac-c", "med-y")]["current_stock"] == 15
    assert preds[("fac-a", "med-z")]["current_stock"] == 20
    assert preds[("fac-b", "med-z")]["current_stock"] == 15
    assert preds[("fac-c", "med-z")]["current_stock"] == 120

    # Verify Facility A Medicine X stockout prediction (~4 days) & critical status
    fac_a_x = preds[("fac-a", "med-x")]
    assert fac_a_x["status"] == "critical"
    assert 3.0 <= fac_a_x["days_to_stockout"] <= 4.5

    # Verify Facility B Medicine X detects stranded near-expiry units
    fac_b_x = preds[("fac-b", "med-x")]
    assert fac_b_x["stranded_expiry_units"] > 0

    # Verify LP solver recommends transferring Medicine X from Facility B -> Facility A
    med_x_transfers = [
        t for t in data["transfers"]
        if t["medicine_id"] == "med-x" and t["from_facility_id"] == "fac-b" and t["to_facility_id"] == "fac-a"
    ]
    assert len(med_x_transfers) == 1
    assert med_x_transfers[0]["units"] >= 15
    assert med_x_transfers[0]["expiry_units_rescued"] > 0
    assert med_x_transfers[0]["cold_chain_verified"] is True


def test_transfer_approval_updates_inventory_live():
    client.post("/api/reset?scenario=challenge")
    snap = client.get("/api/snapshot").json()
    trf = next(t for t in snap["transfers"] if t["medicine_id"] == "med-x" and t["to_facility_id"] == "fac-a")

    res = client.post(f"/api/transfers/{trf['id']}/decision", json={"decision": "approve"})
    assert res.status_code == 200
    updated = res.json()

    preds = {(p["facility_id"], p["medicine_id"]): p for p in updated["predictions"]}
    assert preds[("fac-a", "med-x")]["current_stock"] == 5 + trf["units"]
    assert preds[("fac-b", "med-x")]["current_stock"] == 100 - trf["units"]
    assert len(updated["audit_log"]) >= 1


def test_regional_network_and_surge_simulation():
    res = client.post(
        "/api/simulate",
        json={
            "scenario_id": "regional",
            "surge_facility_id": "reg-mgh",
            "surge_pct": 60.0,
            "lead_time_delay_days": 2,
            "safety_buffer_days": 7,
            "expiry_warning_days": 30,
            "donor_min_buffer_days": 10,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert len(data["facilities"]) == 6
    assert len(data["medicines"]) == 8
    assert len(data["transfers"]) >= 3
    assert len(data["procurements"]) >= 2
