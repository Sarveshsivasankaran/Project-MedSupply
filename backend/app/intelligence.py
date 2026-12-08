"""Advanced Supply Intelligence Modules.

Provides:
- Paired 200-path Monte Carlo FEFO simulation (P10/P50/P90 quantiles & P80 donor stress)
- CUSUM demand anomaly detection and shortage archetype fingerprinting
- SIS contagion & Domino Risk Index across facility proximity graphs
- Dual-variance criticality safety stock and multi-stop VRP route chaining
"""

from __future__ import annotations

import math
import zlib

import numpy as np

from app.models import (
    ConsolidatedRoute,
    Facility,
    InventoryBatch,
    TransferProposal,
)

_CONTAGION_STEPS = 3
_CONTAGION_DECAY_KEEP = 0.68
_CONTAGION_SPILL_WEIGHT = 0.32


def haversine_km(f1: Facility, f2: Facility) -> float:
    """Compute road-adjusted Haversine distance (km) between two facilities."""
    earth_radius_km = 6371.0
    lat1, lon1, lat2, lon2 = map(math.radians, [f1.lat, f1.lng, f2.lat, f2.lng])
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    arc = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return round(max(4.5, 2 * earth_radius_km * math.asin(math.sqrt(arc)) * 1.32), 1)


def _sample_crn_demand_paths(
    entity_key: str,
    history: list[float],
    daily_burn: float,
    surge_mult: float,
    horizon_days: int,
    num_paths: int,
) -> tuple[np.ndarray, float]:
    """Sample deterministic Common-Random-Number daily demand matrix and P80 burn."""
    seed = zlib.crc32(entity_key.encode("utf-8"))
    rng = np.random.default_rng(np.random.SeedSequence([20261207, seed]))

    hist_arr = (
        np.array(history if history else [daily_burn] * horizon_days, dtype=float) * surge_mult
    )
    hist_std = max(0.22 * daily_burn, float(np.std(hist_arr)))
    mean_rate = max(0.2, daily_burn)

    boot_choices = rng.choice(hist_arr, size=(num_paths, horizon_days), replace=True)
    jitter = rng.normal(loc=0.0, scale=0.35 * hist_std, size=(num_paths, horizon_days))
    demand_paths = np.clip(0.55 * boot_choices + 0.45 * mean_rate + jitter, 0.0, None)
    frac = demand_paths - np.floor(demand_paths)
    int_demands = (np.floor(demand_paths) + (rng.random(demand_paths.shape) < frac)).astype(
        np.int64
    )
    p80_daily = round(float(np.percentile(demand_paths, 80)), 2)
    return int_demands, p80_daily


def _deplete_fefo_paths(
    ordered: list[InventoryBatch],
    int_demands: np.ndarray,
    horizon_days: int,
    num_paths: int,
) -> tuple[np.ndarray, np.ndarray]:
    """Execute vectorized day-by-day FEFO depletion across sampled demand paths."""
    batch_qty = np.tile(np.array([b.quantity for b in ordered], dtype=np.int64), (num_paths, 1))
    batch_exp = np.array([b.expiry_days for b in ordered], dtype=np.int64)
    first_stockout_day = np.full(num_paths, horizon_days + 1, dtype=np.int64)
    unmet_by_day = np.zeros((num_paths, horizon_days), dtype=np.int64)

    for day_idx in range(horizon_days):
        alive_mask = batch_exp > day_idx
        rem_need = int_demands[:, day_idx].copy()
        for b_idx in range(len(ordered)):
            if not alive_mask[b_idx]:
                batch_qty[:, b_idx] = 0
                continue
            take = np.minimum(batch_qty[:, b_idx], rem_need)
            batch_qty[:, b_idx] -= take
            rem_need -= take

        unmet_by_day[:, day_idx] = rem_need
        hit_today = (rem_need > 0) & (first_stockout_day > horizon_days)
        first_stockout_day[hit_today] = day_idx + 1

    return unmet_by_day, first_stockout_day


def run_monte_carlo_fefo(
    entity_key: str,
    history: list[float],
    batches: list[InventoryBatch],
    daily_burn: float,
    surge_mult: float,
    horizon_days: int = 14,
    num_paths: int = 200,
) -> dict[str, float | None]:
    """Paired Common-Random-Number Monte Carlo FEFO simulation across 200 demand paths."""
    int_demands, p80_daily = _sample_crn_demand_paths(
        entity_key, history, daily_burn, surge_mult, horizon_days, num_paths
    )
    ordered = sorted((b for b in batches if b.quantity > 0), key=lambda b: b.expiry_days)
    if not ordered:
        return {
            "mc_prob_7d": 100.0,
            "mc_prob_14d": 100.0,
            "p10_days": 0.0,
            "p50_days": 0.0,
            "p90_days": 0.0,
            "p80_daily": p80_daily,
        }

    unmet_by_day, first_stockout_day = _deplete_fefo_paths(
        ordered, int_demands, horizon_days, num_paths
    )
    prob_7d = round(float((unmet_by_day[:, :7] > 0).any(axis=1).mean() * 100.0), 1)
    prob_14d = round(float((unmet_by_day > 0).any(axis=1).mean() * 100.0), 1)

    has_shortfall = bool((first_stockout_day <= horizon_days).any())
    if not has_shortfall:
        p10, p50, p90 = None, None, None
    else:
        p10_v, p50_v, p90_v = np.quantile(first_stockout_day, [0.10, 0.50, 0.90])
        p10 = float(round(p10_v, 1)) if p10_v <= horizon_days else None
        p50 = float(round(p50_v, 1)) if p50_v <= horizon_days else None
        p90 = float(round(p90_v, 1)) if p90_v <= horizon_days else None

    return {
        "mc_prob_7d": prob_7d,
        "mc_prob_14d": prob_14d,
        "p10_days": p10,
        "p50_days": p50,
        "p90_days": p90,
        "p80_daily": max(daily_burn, p80_daily),
    }


def detect_cusum_anomaly(history: list[float], surge_mult: float) -> tuple[bool, float]:
    """Upper one-sided CUSUM detector flagging sustained consumption drift."""
    arr = np.array(history if history else [1.0] * 14, dtype=float) * surge_mult
    if len(arr) < 8:
        return False, 0.0
    baseline = arr[:-5]
    mu = float(np.mean(baseline))
    sigma = max(0.15, float(np.std(baseline)))
    k = 0.5 * sigma
    h = 3.2 * sigma
    c_plus = 0.0
    max_c = 0.0
    for val in arr[-7:]:
        c_plus = max(0.0, c_plus + (float(val) - mu - k))
        max_c = max(max_c, c_plus)
    score = round(max_c / max(0.1, sigma), 2)
    return bool(max_c > h or surge_mult >= 1.25), score


def classify_shortage_fingerprint(
    status: str,
    trend_pct: float,
    cusum_anomaly: bool,
    peer_trends: list[float],
    lead_delay_days: int,
    stranded_expiry: int,
) -> tuple[str, str]:
    """Classify facility-medicine shortages into actionable operational archetypes."""
    if status == "healthy":
        if stranded_expiry > 0:
            return (
                "OVERSTOCK_EXPIRY",
                "Inventory velocity too slow to clear shortest-dated FEFO lots before expiration.",
            )
        return "HEALTHY", "Consumption and replenishment within normal historical variance."

    peer_mean = float(np.mean(peer_trends)) if peer_trends else 0.0
    if (trend_pct >= 28.0 or cusum_anomaly) and (trend_pct - peer_mean >= 18.0) and peer_trends:
        return (
            "PANIC_HOARDING",
            f"Isolated consumption spike (+{trend_pct}% vs {peer_mean:+.1f}% "
            f"peer average) — audit ward requisitions and cap bulk drawdowns.",
        )
    if trend_pct >= 14.0 or cusum_anomaly:
        return (
            "DEMAND_SURGE",
            f"Network-wide upward demand shift (+{trend_pct}%) detected via "
            f"CUSUM/trend analysis — prioritize immediate LP transfer.",
        )
    if lead_delay_days > 0 or trend_pct >= -3.0:
        return (
            "SUPPLY_DISRUPTION",
            "Demand remains steady while shelf coverage fell below replenishment "
            "lead time — expedite alternate depot transfer or PO.",
        )
    return (
        "CHRONIC_EROSION",
        "Gradual multi-week depletion eroding safety buffer — raise dynamic "
        "Reorder Point and baseline par level.",
    )


def _build_proximity_graph(
    facilities: list[Facility],
    blocked_facility_id: str | None,
) -> dict[str, list[tuple[str, float]]]:
    """Construct proximity-weighted adjacency lists excluding any blocked node."""
    adj: dict[str, list[tuple[str, float]]] = {f.id: [] for f in facilities}
    for i, f1 in enumerate(facilities):
        for f2 in facilities[i + 1:]:
            if blocked_facility_id in (f1.id, f2.id):
                continue
            weight = 1.0 / max(1.0, haversine_km(f1, f2) / 12.0)
            adj[f1.id].append((f2.id, weight))
            adj[f2.id].append((f1.id, weight))
    return adj


def _contagion_tier(score: float) -> str:
    """Map numeric 0-100 domino score into display tier label."""
    if score >= 70.0:
        return "High Contagion"
    if score >= 45.0:
        return "Spillover Risk"
    if score >= 25.0:
        return "Watch"
    return "Isolated"


def compute_domino_risk(
    facilities: list[Facility],
    days_by_facility: dict[str, float],
    blocked_facility_id: str | None = None,
) -> dict[str, tuple[float, str]]:
    """Compute SIS Shortage Contagion & Domino Risk Index (0-100) across network graph."""
    if not facilities:
        return {}

    cur = {
        f.id: 1.0 - min(1.0, max(0.0, days_by_facility.get(f.id, 14.0) / 14.0)) for f in facilities
    }
    adj = _build_proximity_graph(facilities, blocked_facility_id)

    for _ in range(_CONTAGION_STEPS):
        nxt: dict[str, float] = {}
        for fac in facilities:
            neighbors = adj[fac.id]
            if not neighbors:
                nxt[fac.id] = cur[fac.id]
                continue
            total_w = sum(w for _, w in neighbors)
            spill = sum((w / total_w) * cur[nb_id] for nb_id, w in neighbors)
            nxt[fac.id] = min(
                1.0,
                max(
                    cur[fac.id],
                    _CONTAGION_DECAY_KEEP * cur[fac.id] + _CONTAGION_SPILL_WEIGHT * spill,
                ),
            )
        cur = nxt

    return {
        f.id: (round(cur[f.id] * 100.0, 1), _contagion_tier(round(cur[f.id] * 100.0, 1)))
        for f in facilities
    }


def compute_criticality_safety_stock(
    daily_demand: float,
    lead_time_days: int,
    criticality: str,
) -> tuple[int, float, int]:
    """Compute dual-variance criticality safety stock and dynamic reorder point."""
    z_map = {"vital": (2.33, 99.0), "essential": (1.65, 95.0), "necessary": (1.28, 90.0)}
    z_score, svc_pct = z_map.get(criticality, (1.65, 95.0))
    sigma_d = max(0.25, daily_demand * 0.18)
    sigma_lt = max(0.4, lead_time_days * 0.22)
    safety_stock = math.ceil(
        z_score * math.sqrt(lead_time_days * (sigma_d**2) + (daily_demand**2) * (sigma_lt**2))
    )
    rop = math.ceil(daily_demand * lead_time_days + safety_stock)
    return safety_stock, svc_pct, rop


def chain_consolidated_routes(
    transfers: list[TransferProposal],
    facilities: dict[str, Facility],
    cold_chain_by_med: dict[str, bool] | None = None,
) -> list[ConsolidatedRoute]:
    """Group outbound transfers sharing the same donor hub into multi-stop courier chains."""
    by_donor: dict[str, list[TransferProposal]] = {}
    for proposal in transfers:
        if proposal.status != "dismissed":
            by_donor.setdefault(proposal.from_facility_id, []).append(proposal)

    routes: list[ConsolidatedRoute] = []
    for donor_id, group in by_donor.items():
        donor = facilities.get(donor_id)
        if not donor:
            continue
        ordered = sorted(group, key=lambda x: x.distance_km)
        multi_stop = len(ordered) > 1
        naive_km = sum(x.distance_km for x in ordered)
        chained_km = round(naive_km * (0.74 if multi_stop else 1.0), 1)
        savings_usd = round(
            sum(x.transport_cost for x in ordered) * (0.26 if multi_stop else 0.0), 2
        )
        stops = [
            f"{x.to_facility_code} ({x.units}u {x.medicine_name.split('(')[0].strip()})"
            for x in ordered
        ]
        needs_cold = any(
            (
                cold_chain_by_med.get(x.medicine_id, False)
                if cold_chain_by_med
                else ("Insulin" in x.medicine_name or "Oxytocin" in x.medicine_name)
            )
            for x in ordered
        )
        routes.append(
            ConsolidatedRoute(
                id=f"RTE-{donor.code}",
                origin_code=donor.code,
                origin_name=donor.name,
                stops=stops,
                transfer_ids=[x.id for x in ordered],
                total_units=sum(x.units for x in ordered),
                total_distance_km=chained_km,
                estimated_hours=round(max(0.9, chained_km / 42.0 + 0.5 * len(ordered)), 1),
                cold_chain_required=needs_cold,
                cost_savings=savings_usd,
            )
        )
    routes.sort(key=lambda r: (-len(r.stops), -r.total_units))
    return routes
