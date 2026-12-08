"""Holt-Winters exponential smoothing, FEFO expiry calculation, and prediction builders."""

from __future__ import annotations

import math
from typing import Literal

import numpy as np

from app.intelligence import (
    classify_shortage_fingerprint,
    compute_domino_risk,
    detect_cusum_anomaly,
    run_monte_carlo_fefo,
)
from app.models import (
    ConsumptionProfile,
    Facility,
    ForecastPoint,
    InventoryBatch,
    Medicine,
    SimulationConfig,
    StockoutPrediction,
)


def short_med_name(medicine_name: str) -> str:
    """Return short display medicine label without parenthetical strength details."""
    return medicine_name.split("(")[0].strip()


def holt_forecast(
    history: list[float], base_demand: float, surge_mult: float
) -> tuple[float, float, float]:
    """Double Exponential Smoothing (Holt's linear trend).

    Returns `(daily_rate, std_dev, trend_pct)`.
    """
    arr = np.array(history if history else [base_demand] * 14, dtype=float)
    alpha, beta = 0.35, 0.15
    level = float(arr[0])
    trend = float((arr[-1] - arr[0]) / max(1, len(arr) - 1)) * 0.25
    residuals: list[float] = []
    for val in arr[1:]:
        prev_level = level
        residuals.append(float(val) - (level + trend))
        level = alpha * float(val) + (1 - alpha) * (level + trend)
        trend = beta * (level - prev_level) + (1 - beta) * trend

    adjusted_rate = round(max(0.25, 0.55 * (level + trend) + 0.45 * base_demand) * surge_mult, 2)
    raw_std = float(np.std(residuals)) if len(residuals) > 2 else adjusted_rate * 0.12
    std_dev = max(0.12, round(raw_std * surge_mult, 2))
    half = max(1, len(arr) // 2)
    first_half = float(np.mean(arr[:half]))
    second_half = float(np.mean(arr[half:]))
    trend_pct = round(
        ((second_half - first_half) / max(0.1, first_half)) * 100 + (surge_mult - 1.0) * 100, 1
    )
    return adjusted_rate, std_dev, trend_pct


def stranded_by_lot(ordered: list[InventoryBatch], daily_burn: float) -> dict[str, int]:
    """Forecast unused units by lot with earlier expiries consuming demand first."""
    consumed = 0.0
    stranded = {}
    for batch in ordered:
        used = min(batch.quantity, max(0.0, batch.expiry_days * daily_burn - consumed))
        stranded[batch.batch_id] = round(batch.quantity - used)
        consumed += used
    return stranded


def compute_fefo_stranded(
    batches: list[InventoryBatch], daily_burn: float, warning_days: int
) -> tuple[int, int, int, str]:
    """Simulate FEFO depletion to compute soon-expiring and stranded expiry units."""
    ordered = sorted((b for b in batches if b.quantity > 0), key=lambda b: b.expiry_days)
    if not ordered:
        return 0, 0, 999, "N/A"
    expiring_soon = sum(b.quantity for b in ordered if b.expiry_days <= warning_days)
    stranded = sum(stranded_by_lot(ordered, daily_burn).values())
    return expiring_soon, stranded, ordered[0].expiry_days, ordered[0].expiry_date


def build_forecast_series(
    current_stock: int,
    daily_burn: float,
    std_dev: float,
    safety_buffer_days: int,
    current_day: int,
) -> list[ForecastPoint]:
    """Generate 0/3/7/10/14-day stock projection points with 90% confidence intervals."""
    safety_threshold = round(daily_burn * safety_buffer_days, 1)
    series: list[ForecastPoint] = []
    for day_step in (0, 3, 7, 10, 14):
        proj = max(0.0, round(current_stock - daily_burn * day_step, 1))
        spread = round(1.645 * std_dev * math.sqrt(day_step), 1)
        series.append(
            ForecastPoint(
                day=day_step,
                label=f"Day {current_day}" if not day_step else f"+{day_step}d",
                projected_stock=proj,
                lower_bound=max(0.0, round(proj - spread, 1)),
                upper_bound=max(0.0, round(proj + spread, 1)),
                safety_threshold=safety_threshold,
            )
        )
    return series


def compute_risk_and_status(
    days_to_stockout: float,
    effective_lead: int,
    safety_buffer_days: int,
) -> tuple[float, Literal["critical", "warning", "healthy"]]:
    """Derive probability risk score and threshold status tier from remaining cover days."""
    if days_to_stockout <= effective_lead:
        risk_pct = min(99.0, round(82.0 + (effective_lead - days_to_stockout) * 4.5, 1))
    elif days_to_stockout <= safety_buffer_days:
        ratio = (safety_buffer_days - days_to_stockout) / max(
            1.0, safety_buffer_days - effective_lead
        )
        risk_pct = round(48.0 + ratio * 34.0, 1)
    else:
        risk_pct = max(
            3.5, round(42.0 * math.exp(-0.12 * (days_to_stockout - safety_buffer_days)), 1)
        )

    if days_to_stockout <= max(5.0, float(effective_lead)):
        status: Literal["critical", "warning", "healthy"] = "critical"
    elif days_to_stockout <= float(safety_buffer_days + 3):
        status = "warning"
    else:
        status = "healthy"
    return risk_pct, status


def build_pair_prediction(
    fac: Facility,
    med: Medicine,
    fac_batches: list[InventoryBatch],
    profile: ConsumptionProfile | None,
    config: SimulationConfig,
    current_day: int,
) -> StockoutPrediction:
    """Compute probabilistic stockout, FEFO expiry, and CUSUM
    prediction for one facility-SKU pair."""
    base_demand = profile.base_daily_demand if profile else 1.0
    history = profile.daily_history if profile else [base_demand] * 14
    surge_mult = 1.0 + (
        config.surge_pct / 100.0 if config.surge_facility_id in (None, "", fac.id) else 0.0
    )
    daily_burn, std_dev, trend_pct = holt_forecast(history, base_demand, surge_mult)

    current_stock = sum(b.quantity for b in fac_batches)
    days_to_stockout = round(current_stock / max(0.1, daily_burn), 1)
    risk_pct, status = compute_risk_and_status(
        days_to_stockout,
        med.lead_time_days + config.lead_time_delay_days,
        config.safety_buffer_days,
    )
    exp_soon, stranded, earliest_days, earliest_date = compute_fefo_stranded(
        fac_batches, daily_burn, config.expiry_warning_days
    )
    mc = run_monte_carlo_fefo(
        f"{fac.id}|{med.id}|d{current_day}", history, fac_batches, daily_burn, surge_mult
    )
    cusum_flag, cusum_score = detect_cusum_anomaly(history, surge_mult)

    return StockoutPrediction(
        facility_id=fac.id,
        facility_name=fac.name,
        facility_code=fac.code,
        medicine_id=med.id,
        medicine_name=med.name,
        category=med.category,
        criticality=med.criticality,
        cold_chain_required=med.cold_chain_required,
        unit_cost=med.unit_cost,
        current_stock=current_stock,
        daily_burn_rate=daily_burn,
        burn_trend_pct=trend_pct,
        days_to_stockout=days_to_stockout,
        stockout_risk_pct=risk_pct,
        status=status,
        earliest_expiry_days=earliest_days,
        earliest_expiry_date=earliest_date,
        expiring_soon_units=exp_soon,
        stranded_expiry_units=stranded,
        batches=fac_batches,
        forecast_series=build_forecast_series(
            current_stock, daily_burn, std_dev, config.safety_buffer_days, current_day
        ),
        mc_prob_7d=float(mc["mc_prob_7d"] or 0.0),
        mc_prob_14d=float(mc["mc_prob_14d"] or 0.0),
        p10_days=mc["p10_days"],
        p50_days=mc["p50_days"],
        p90_days=mc["p90_days"],
        p80_daily_burn=float(mc["p80_daily"] or daily_burn),
        cusum_anomaly=cusum_flag,
        cusum_score=cusum_score,
    )


def enrich_predictions_with_diagnostics(
    predictions: list[StockoutPrediction],
    facilities: list[Facility],
    config: SimulationConfig,
) -> None:
    """Attach SIS Domino contagion scores and shortage fingerprint rationales in place."""
    min_days_by_fac: dict[str, float] = {}
    for pred in predictions:
        min_days_by_fac[pred.facility_id] = min(
            min_days_by_fac.get(pred.facility_id, 99.0), pred.days_to_stockout
        )
    domino_map = compute_domino_risk(facilities, min_days_by_fac, config.blocked_facility_id)

    for pred in predictions:
        peer_trends = [
            x.burn_trend_pct
            for x in predictions
            if x.medicine_id == pred.medicine_id and x.facility_id != pred.facility_id
        ]
        arch, rationale = classify_shortage_fingerprint(
            pred.status,
            pred.burn_trend_pct,
            pred.cusum_anomaly,
            peer_trends,
            config.lead_time_delay_days,
            pred.stranded_expiry_units,
        )
        pred.shortage_archetype = arch
        pred.archetype_rationale = rationale
        d_score, d_tier = domino_map.get(pred.facility_id, (0.0, "Isolated"))
        pred.domino_risk_score = d_score
        pred.domino_tier = d_tier
