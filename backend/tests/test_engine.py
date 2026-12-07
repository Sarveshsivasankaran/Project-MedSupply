"""Pytest verification for Project MedSupply optimization, multi-day simulation, and data induction."""

from fastapi.testclient import TestClient
from app.main import app


client = TestClient(app)


def test_challenge_benchmark_matches_problem_statement():
    client.post("/api/reset?scenario=challenge")
    resp = client.get("/api/snapshot?scenario=challenge")
    assert resp.status_code == 200
    data = resp.json()

    preds = {(p["facility_id"], p["medicine_id"]): p for p in data["predictions"]}

    assert preds[("fac-a", "med-x")]["current_stock"] == 5
    assert preds[("fac-b", "med-x")]["current_stock"] == 100
    assert preds[("fac-c", "med-x")]["current_stock"] == 20
    assert preds[("fac-a", "med-y")]["current_stock"] == 80
    assert preds[("fac-b", "med-y")]["current_stock"] == 10
    assert preds[("fac-c", "med-y")]["current_stock"] == 15
    assert preds[("fac-a", "med-z")]["current_stock"] == 20
    assert preds[("fac-b", "med-z")]["current_stock"] == 15
    assert preds[("fac-c", "med-z")]["current_stock"] == 120

    fac_a_x = preds[("fac-a", "med-x")]
    assert fac_a_x["status"] == "critical"
    assert 3.0 <= fac_a_x["days_to_stockout"] <= 4.5

    fac_b_x = preds[("fac-b", "med-x")]
    assert fac_b_x["stranded_expiry_units"] > 0

    med_x_transfers = [
        t for t in data["transfers"]
        if t["medicine_id"] == "med-x" and t["from_facility_id"] == "fac-b" and t["to_facility_id"] == "fac-a"
    ]
    assert len(med_x_transfers) == 1
    assert med_x_transfers[0]["units"] >= 15
    assert med_x_transfers[0]["expiry_units_rescued"] > 0
    assert med_x_transfers[0]["cold_chain_verified"] is True


def test_transfer_approval_and_multi_day_digital_twin_prevents_stockout():
    client.post("/api/reset?scenario=challenge")
    snap = client.get("/api/snapshot").json()
    trf = next(t for t in snap["transfers"] if t["medicine_id"] == "med-x" and t["to_facility_id"] == "fac-a")

    res = client.post(f"/api/transfers/{trf['id']}/decision", json={"decision": "approve"})
    assert res.status_code == 200
    updated = res.json()

    preds = {(p["facility_id"], p["medicine_id"]): p for p in updated["predictions"]}
    assert preds[("fac-a", "med-x")]["current_stock"] == 5 + trf["units"]
    assert preds[("fac-b", "med-x")]["current_stock"] == 100 - trf["units"]

    # Advance 17 days: unmitigated baseline experiences stockout + expired stock, while AI-managed avoids Medicine X stockout
    adv = client.post("/api/advance-day", json={"days": 17})
    assert adv.status_code == 200
    after = adv.json()
    wm = after["workflow_metrics"]
    assert wm["current_day"] == 17
    assert wm["baseline_stockout_events"] > wm["ai_stockout_events"]
    assert wm["baseline_expired_units"] > wm["ai_expired_units"]


def test_induce_real_csv_data_workflow():
    csv_payload = """facility_code,facility_name,medicine_name,current_stock,daily_consumption,expiry_days,lead_time_days,unit_cost,cold_chain
HOSP-NORTH,North Memorial ICU,Heparin 5000U,6,3.0,40,5,25,false
HOSP-SOUTH,South General Depot,Heparin 5000U,140,2.5,14,5,25,false
HOSP-EAST,East Clinic,Heparin 5000U,25,1.8,90,5,25,false"""
    res = client.post("/api/induce", json={"dataset_name": "Induced EHR Feed", "csv_text": csv_payload})
    assert res.status_code == 200
    data = res.json()
    assert data["scenario_id"] == "induced"
    assert len(data["facilities"]) == 3
    assert len(data["transfers"]) >= 1
    assert data["transfers"][0]["from_facility_code"] == "HOSP-SOUTH"
    assert data["transfers"][0]["to_facility_code"] == "HOSP-NORTH"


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


def test_shelfwatch_monte_carlo_fingerprinter_domino_and_vrp_chaining():
    client.post("/api/reset?scenario=challenge")
    snap = client.get("/api/snapshot?scenario=challenge").json()
    preds = {(p["facility_id"], p["medicine_id"]): p for p in snap["predictions"]}

    fac_a_x = preds[("fac-a", "med-x")]
    assert fac_a_x["mc_prob_7d"] >= 75.0
    assert fac_a_x["p50_days"] is not None
    assert fac_a_x["p80_daily_burn"] >= fac_a_x["daily_burn_rate"]
    assert fac_a_x["shortage_archetype"] in ("DEMAND_SURGE", "SUPPLY_DISRUPTION", "PANIC_HOARDING", "CHRONIC_EROSION")
    assert fac_a_x["domino_risk_score"] > 30.0

    # Consolidated VRP route chains Facility A's 2 outbound Medicine Y transfers (to FAC-B and FAC-C)
    routes = snap["consolidated_routes"]
    assert len(routes) >= 1
    fac_a_route = next((r for r in routes if r["origin_code"] == "FAC-A"), None)
    assert fac_a_route is not None
    assert len(fac_a_route["stops"]) >= 2
    assert fac_a_route["cost_savings"] > 0

    # Dual-variance safety stock on vital procurement uses 99% service level (Z=2.33)
    assert len(snap["procurements"]) >= 1
    assert snap["procurements"][0]["service_level_pct"] == 99.0
    assert snap["procurements"][0]["safety_stock"] > 0

