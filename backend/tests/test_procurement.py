"""Verify lead-time decisions and supplier receipts through the public API."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.procurement import Receipt, project_supply

CASES = json.loads((Path(__file__).resolve().parents[2] / "fixtures/procurement-lead-time.json").read_text())


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_lead_time_projection(case):
    lots = [Receipt(**lot) for lot in case["lots"]]
    assert list(project_supply(lots, case["demand"], case["lead"])) == case["expected"]


def test_transfer_offer_does_not_mask_shortage():
    with TestClient(app) as client:
        snapshot = client.get("/api/snapshot").json()
        pair = next(p for p in snapshot["procurements"] if p["id"] == "PO-MED-X-FAC-A")
        assert pair["proposed_transfer_units"] == 21
        assert pair["inbound_transfer_units"] == 0
        transfer = next(
            t for t in snapshot["transfers"] if t["medicine_id"] == "med-x" and t["to_facility_id"] == "fac-a"
        )
        updated = client.post(f"/api/transfers/{transfer['id']}/decision", json={"decision": "approve"})
        updated.raise_for_status()
        stock = next(
            p
            for p in updated.json()["predictions"]
            if p["medicine_id"] == "med-x" and p["facility_id"] == "fac-a"
        )
        assert stock["current_stock"] == pair["current_stock"] + 21


def test_received_order_can_be_replenished_again_without_replaying_the_old_order():
    with TestClient(app) as client:

        def decide(order_id, action):
            response = client.post(f"/api/procurements/{order_id}/decision", json={"decision": action})
            response.raise_for_status()
            return response.json()

        snap = client.post(
            "/api/induce",
            json={
                "rows": [
                    {
                        "facility_code": "A",
                        "medicine_name": "Supply X",
                        "current_stock": 0,
                        "daily_consumption": 200,
                        "lead_time_days": 2,
                    }
                ]
            },
        ).json()
        first = snap["procurements"][0]
        assert first["first_uncovered_day"] == 1
        assert first["pre_delivery_shortfall_units"] > 0
        issued = decide(first["id"], "approve")["pending_orders"]
        assert decide(first["id"], "dismiss")["pending_orders"] == issued
        assert decide(first["id"], "approve")["pending_orders"] == issued
        after = client.post("/api/advance-day", json={"days": 30}).json()
        assert after["pending_orders"][0]["status"] == "received"
        second = after["procurements"][0]
        assert second["id"] == first["id"] + "-R2"
        assert len(decide(first["id"], "approve")["pending_orders"]) == 1
        assert len(decide(second["id"], "approve")["pending_orders"]) == 2


def test_multiline_csv_is_one_inventory_record():
    with TestClient(app) as client:
        csv = 'facility,facility_name,drug,stock\r\nA,"North, ICU\r\nUnit","Supply ""X""",3.9'
        snapshot = client.post("/api/induce", json={"csv_text": csv}).json()
        assert snapshot["facilities"][0]["name"] == "North, ICU Unit"
        assert snapshot["medicines"][0]["name"] == 'Supply "X"'
        assert snapshot["impact"]["total_inventory_units"] == 3
        invalid = client.post("/api/induce", json={"csv_text": 'facility,drug\nA,"unfinished'})
        assert invalid.status_code == 400
        assert client.get("/api/snapshot").json()["impact"]["total_inventory_units"] == 3
