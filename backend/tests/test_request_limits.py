"""Transport limits apply before a handler can change a workspace."""

from fastapi.testclient import TestClient

from app import security
from app.main import app


def test_streamed_data_is_capped_and_valid_data_replayed(monkeypatch):
    with TestClient(app) as client:
        client.get("/api/snapshot").raise_for_status()
        monkeypatch.setattr(security, "MAX_REQUEST_BODY_BYTES", 12)
        headers = {"content-type": "application/json"}
        path = "/api/advance-day"
        valid = client.post(path, content=iter([b'{"days":', b"1}"]), headers=headers)
        assert valid.json()["workflow_metrics"]["current_day"] == 1
        oversized = client.post(path, content=iter([b'{"days":', b"     1}"]), headers=headers)
        assert oversized.status_code == 413
        assert oversized.headers["Cache-Control"] == "no-store"
        assert client.get("/api/snapshot").json()["workflow_metrics"]["current_day"] == 1


def test_rate_windows_remain_bounded_and_release_idle_clients(monkeypatch):
    security.reset_rate_limiter()
    monkeypatch.setattr(security, "_MAX_RATE_CLIENTS", 2)
    seconds = [0.0]
    monkeypatch.setattr(security.time, "monotonic", lambda: seconds[0])
    try:
        assert security.check_rate_limit("first")[0]
        seconds[0] = 10
        assert security.check_rate_limit("second")[0]
        assert not security.check_rate_limit("third")[0]
        seconds[0] = 60
        assert security.check_rate_limit("third")[0]
        assert not security.check_rate_limit("fourth")[0]
    finally:
        security.reset_rate_limiter()
