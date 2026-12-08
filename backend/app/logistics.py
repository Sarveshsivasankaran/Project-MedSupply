"""Named logistics and service-level assumptions shared by the solvers.

Courier speed, road tortuosity, corridor limits, and clinical Z-scores are the
operational assumptions from the challenge statement. Solvers import them from
here so a change cannot drift between the LP, the VRP chain, and safety stock.
"""

from __future__ import annotations

COURIER_SPEED_KMH = 42.0
COURIER_HANDOFF_HOURS = 0.6
MIN_TRANSIT_HOURS = 0.8
ROAD_TORTUOSITY = 1.32
EARTH_RADIUS_KM = 6371.0
MIN_ROAD_KM = 4.5
MAX_CORRIDOR_KM = 450.0
TRANSPORT_COST_PER_KM = 0.14
COLD_CHAIN_SURCHARGE = 1.25
AMBIENT_SURCHARGE = 0.45
MIN_TRANSFER_UNITS = 5
MIN_DONOR_SURPLUS_UNITS = 8
MIN_VIABLE_EXPIRY_DAYS = 6
EXPIRY_RESCUE_WINDOW_DAYS = 30

# (Z-score, service-level percent) for dual-variance safety stock.
SERVICE_LEVELS: dict[str, tuple[float, float]] = {
    "vital": (2.33, 99.0),
    "essential": (1.65, 95.0),
    "necessary": (1.28, 90.0),
}
DEFAULT_SERVICE_LEVEL: tuple[float, float] = (1.65, 95.0)


def transit_hours(distance_km: float) -> float:
    """Ground time: distance at 42 km/h plus 0.6h hand-off, never below 0.8h."""
    return max(
        MIN_TRANSIT_HOURS, distance_km / COURIER_SPEED_KMH + COURIER_HANDOFF_HOURS
    )


def lane_blocked_by_expiry_or_range(distance_km: float, expiry_days: int) -> bool:
    """True when the lot would expire in transit or the hop exceeds 450 km."""
    hours = transit_hours(distance_km)
    return (
        (hours / 24.0) >= max(1, expiry_days - 1) or distance_km > MAX_CORRIDOR_KM
    )


def handling_surcharge(cold_chain_required: bool) -> float:
    """Per-unit handling adder: cold-chain surcharge, otherwise ambient."""
    if cold_chain_required:
        return COLD_CHAIN_SURCHARGE
    return AMBIENT_SURCHARGE


def service_level_for(criticality: str) -> tuple[float, float]:
    """Return the Z-score and percent SLA for a medicine criticality tier."""
    return SERVICE_LEVELS.get(criticality, DEFAULT_SERVICE_LEVEL)
