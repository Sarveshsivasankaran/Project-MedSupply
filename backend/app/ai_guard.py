"""SSRF validation helpers, Shadow API configuration, circuit-breaker, and LLM context builders."""

from __future__ import annotations

import ipaddress
import os
import threading
import time
import urllib.parse
from pathlib import Path
from typing import Any

from app.models import DashboardSnapshot
from app.security import sanitize_control_chars

_BACKOFF_LOCK = threading.Lock()
_UNREACHABLE_UNTIL: dict[tuple[str, str], float] = {}
_UNREACHABLE_REASON: dict[tuple[str, str], str] = {}
_UNREACHABLE_TTL_SEC = 30.0
_TAILSCALE_CGNAT = ipaddress.ip_network("100.64.0.0/10")

_BLOCKED_HOSTNAMES = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "ip6-localhost",
        "ip6-loopback",
        "metadata.google.internal",
        "metadata.goog",
        "metadata",
    }
)


def reset_shadow_backoff() -> None:
    """Clear negative reachability circuit-breaker cache."""
    with _BACKOFF_LOCK:
        _UNREACHABLE_UNTIL.clear()
        _UNREACHABLE_REASON.clear()


def check_backoff(cache_key: tuple[str, str]) -> str | None:
    """Return active circuit-breaker reason if endpoint is currently backed off."""
    with _BACKOFF_LOCK:
        if _UNREACHABLE_UNTIL.get(cache_key, 0.0) > time.monotonic():
            return _UNREACHABLE_REASON.get(cache_key, "Shadow API backoff active")
    return None


def record_unreachable(cache_key: tuple[str, str], reason: str) -> None:
    """Store short-lived negative circuit-breaker timestamp after network failure."""
    with _BACKOFF_LOCK:
        _UNREACHABLE_UNTIL[cache_key] = time.monotonic() + _UNREACHABLE_TTL_SEC
        _UNREACHABLE_REASON[cache_key] = reason


def clear_unreachable(cache_key: tuple[str, str]) -> None:
    """Clear circuit-breaker state after a successful Shadow API completion."""
    with _BACKOFF_LOCK:
        _UNREACHABLE_UNTIL.pop(cache_key, None)
        _UNREACHABLE_REASON.pop(cache_key, None)


def _load_env_file() -> None:
    """Load key=value pairs from project root `.env` or `backend/.env` without extra deps."""
    candidates = [
        Path(__file__).resolve().parents[2] / ".env",
        Path(__file__).resolve().parents[1] / ".env",
    ]
    for env_path in candidates:
        if not env_path.is_file():
            continue
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            k, v = key.strip(), val.strip().strip('"').strip("'")
            if k and k not in os.environ:
                os.environ[k] = v


def get_shadow_config() -> tuple[str, str, str]:
    """Return stripped `(base_url, model, api_key)` Shadow API configuration from env."""
    _load_env_file()
    base_url = os.getenv("SHADOW_API_BASE_URL", "").strip().rstrip("/")
    model = os.getenv("SHADOW_API_MODEL", "shadow-qwen").strip()
    api_key = os.getenv("SHADOW_API_KEY", "").strip()
    return base_url, model, api_key


def is_forbidden_ip_host(host: str, *, allow_tailscale_cgnat: bool = False) -> bool:
    """Reject literal loopback, link-local, metadata, private, and integer/hex IP hosts."""
    if host.startswith("0x") or host.isdigit():
        return True
    try:
        ip_obj = ipaddress.ip_address(host)
    except ValueError:
        return False
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped:
        ip_obj = ip_obj.ipv4_mapped
    if str(ip_obj).startswith("100.100."):
        return True
    if (
        allow_tailscale_cgnat
        and isinstance(ip_obj, ipaddress.IPv4Address)
        and ip_obj in _TAILSCALE_CGNAT
    ):
        return False
    return bool(
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_reserved
        or ip_obj.is_multicast
        or ip_obj.is_unspecified
    )


def parse_safe_https_host(url: str) -> str | None:
    """Validate strict HTTPS scheme without credentials/query/internal names and return host."""
    if not url or any(ch in url for ch in ("\r", "\n", "\x00")):
        return None
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower().rstrip(".")
    if parsed.scheme != "https" or not parsed.netloc or not host:
        return None
    if parsed.username or parsed.password or parsed.params or parsed.query or parsed.fragment:
        return None
    if (
        host in _BLOCKED_HOSTNAMES
        or host.endswith((".local", ".internal"))
        or is_forbidden_ip_host(host)
    ):
        return None
    return host


def build_snapshot_context(snap: DashboardSnapshot) -> dict[str, Any]:
    """Assemble compact telemetry JSON payload from DashboardSnapshot for LLM reasoning."""
    wm = snap.workflow_metrics
    return {
        "scenario": snap.scenario_name,
        "simulation_day": wm.current_day,
        "sim_date": wm.sim_date,
        "impact": snap.impact.model_dump(),
        "twin_comparison": {
            "baseline_stockouts": wm.baseline_stockout_events,
            "baseline_missed_doses": wm.baseline_missed_doses,
            "baseline_expired_units": wm.baseline_expired_units,
            "ai_stockouts": wm.ai_stockout_events,
            "ai_missed_doses": wm.ai_missed_doses,
            "ai_expired_units": wm.ai_expired_units,
        },
        "critical_and_warning_items": [
            {
                "facility": p.facility_code,
                "medicine": p.medicine_name,
                "stock": p.current_stock,
                "daily_burn": p.daily_burn_rate,
                "days_to_stockout": p.days_to_stockout,
                "mc_prob_7d": p.mc_prob_7d,
                "p10_p50_p90": [p.p10_days, p.p50_days, p.p90_days],
                "stranded_expiry": p.stranded_expiry_units,
                "fingerprint": p.shortage_archetype,
                "domino_risk": p.domino_risk_score,
            }
            for p in snap.predictions[:10]
        ],
        "recommended_transfers": [
            {
                "id": t.id,
                "from": t.from_facility_code,
                "to": t.to_facility_code,
                "medicine": t.medicine_name,
                "units": t.units,
                "batch": t.batch_id,
                "expiry_days": t.batch_expiry_days,
                "rescued_units": t.expiry_units_rescued,
                "value_saved": t.value_saved,
                "status": t.status,
            }
            for t in snap.transfers[:8]
        ],
        "consolidated_routes": [r.model_dump() for r in snap.consolidated_routes[:4]],
        "procurement_orders": [
            {
                "id": po.id,
                "facility": po.facility_name,
                "medicine": po.medicine_name,
                "order_units": po.recommended_order_units,
                "rop": po.reorder_point,
                "service_level_pct": po.service_level_pct,
                "lead_time_days": po.lead_time_days,
                "cost": po.estimated_cost,
                "status": po.status,
            }
            for po in snap.procurements[:6]
        ],
    }


def build_cache_fingerprint(
    snap: DashboardSnapshot, active_tab: str, question: str, model: str
) -> dict[str, Any]:
    """Create canonical hash key components capturing live inventory state and user prompt."""
    wm = snap.workflow_metrics
    return {
        "scenario": snap.scenario_id,
        "day": wm.current_day,
        "units": snap.impact.total_inventory_units,
        "cfg": snap.config.model_dump(),
        "trf": [(t.id, t.status, t.units) for t in snap.transfers],
        "po": [(p.id, p.status, p.recommended_order_units) for p in snap.procurements],
        "tab": active_tab,
        "model": model,
        "q": sanitize_control_chars(question, 1200),
    }
