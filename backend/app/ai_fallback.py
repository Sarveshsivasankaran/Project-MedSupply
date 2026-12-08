"""Deterministic offline clinical supply synthesis and regex telemetry parser."""

from __future__ import annotations

import re

from app.ingestion import sanitize_csv_text
from app.models import DashboardSnapshot, InduceRow, TransferProposal


def derive_contextual_actions(
    question: str, snap: DashboardSnapshot, active_tab: str
) -> list[dict[str, str]]:
    """Derive ID-verified executable UI actions relevant to the question and active view."""
    q_lower = question.lower()
    actions: list[dict[str, str]] = []
    rec_trf = [t for t in snap.transfers if t.status == "recommended"]
    rec_po = [p for p in snap.procurements if p.status == "recommended"]

    matched_trf = next(
        (
            t
            for t in rec_trf
            if t.id.lower() in q_lower
            or t.to_facility_code.lower() in q_lower
            or t.from_facility_code.lower() in q_lower
            or t.medicine_name.split("(")[0].strip().lower() in q_lower
        ),
        rec_trf[0] if rec_trf else None,
    )
    if matched_trf:
        actions.append(
            {
                "action_type": "approve_transfer",
                "target_id": matched_trf.id,
                "label": (
                    f"Authorize {matched_trf.from_facility_code} → "
                    f"{matched_trf.to_facility_code} ({matched_trf.units}u)"
                ),
            }
        )

    po_intent = (
        any(k in q_lower for k in ("po", "procure", "order", "memo")) or active_tab == "procurement"
    )
    matched_po = next(
        (
            p
            for p in rec_po
            if p.id.lower() in q_lower
            or p.medicine_name.split("(")[0].strip().lower() in q_lower
            or p.facility_name.lower() in q_lower
        ),
        rec_po[0] if rec_po and po_intent else None,
    )
    if matched_po:
        actions.append(
            {
                "action_type": "approve_po",
                "target_id": matched_po.id,
                "label": f"Issue {matched_po.id} ({matched_po.recommended_order_units}u)",
            }
        )

    if active_tab != "workflow" and any(k in q_lower for k in ("sim", "day", "twin", "predict")):
        actions.append({"action_type": "advance_day", "target_id": "1", "label": "Simulate +1 Day"})
    elif rec_trf and active_tab != "redistribution" and len(actions) < 3:
        actions.append(
            {
                "action_type": "navigate",
                "target_id": "redistribution",
                "label": "Open Redistribution Matrix",
            }
        )
    return actions[:3]


def _fallback_memo_lines(snap: DashboardSnapshot) -> list[str]:
    """Generate offline leadership transfer and procurement authorization brief."""
    trf = [t for t in snap.transfers if t.status == "recommended"]
    po = [p for p in snap.procurements if p.status == "recommended"]
    lines = [
        f"TRANSFER & REPLENISHMENT AUTHORIZATION BRIEF (Day "
        f"{snap.workflow_metrics.current_day} • {snap.workflow_metrics.sim_date})"
    ]
    if trf:
        top = trf[0]
        lines.append(
            f"1. Priority Transfer ({top.id}): Dispatch {top.units} units of "
            f"{top.medicine_name} from {top.from_facility_code} "
            f"(Batch {top.batch_id}, expires in {top.batch_expiry_days}d) "
            f"to {top.to_facility_code}. "
            f"Extends {top.to_facility_code} coverage from {top.recipient_days_before}d "
            f"to {top.recipient_days_after}d and protects ${top.value_saved:,.2f}."
        )
    if po:
        top_po = po[0]
        lines.append(
            f"2. Procurement Action ({top_po.id}): Order {top_po.recommended_order_units} "
            f"units of {top_po.medicine_name} for {top_po.facility_name} "
            f"({top_po.service_level_pct}% SLA, lead time {top_po.lead_time_days}d, "
            f"est. ${top_po.estimated_cost:,.2f})."
        )
    lines.append(
        f"3. Projected Network Impact: {snap.impact.stockout_risk_reduction_pct}% of "
        f"at-risk site-medicine pairs have a plan, "
        f"{snap.impact.units_rescued_from_expiry} near-expiry units rescued, "
        f"${snap.impact.total_value_saved:,.2f} protected."
    )
    return lines


def _fallback_overview_lines(snap: DashboardSnapshot, q_lower: str, active_tab: str) -> list[str]:
    """Generate grounded deterministic shortage, LP transfer, and VRP routing summary."""
    crit = [p for p in snap.predictions if p.status == "critical"]
    trf = [t for t in snap.transfers if t.status == "recommended"]
    lines: list[str] = []
    if crit:
        idx = 1 if len(crit) > 1 and any(k in q_lower for k in ("second", "next", "another")) else 0
        top_c = crit[idx]
        lines.append(
            f"Highest Urgency ({active_tab.title()} Context): {top_c.facility_code} holds "
            f"{top_c.current_stock} units of {top_c.medicine_name} "
            f"({top_c.days_to_stockout}d deterministic / MC 7d risk {top_c.mc_prob_7d}%, "
            f"P10/P50/P90 = {top_c.p10_days}/{top_c.p50_days}/{top_c.p90_days}d). "
            f"Archetype: {top_c.shortage_archetype}. "
            f"Domino Contagion Score: {top_c.domino_risk_score} ({top_c.domino_tier})."
        )
    if trf:
        lines.append(
            f"Optimal LP Action: Authorize {trf[0].id} "
            f"({trf[0].from_facility_code} → {trf[0].to_facility_code}, "
            f"{trf[0].units}u, rescues {trf[0].expiry_units_rescued} expiring units, "
            f"saves ${trf[0].value_saved:,.2f})."
        )
    if snap.consolidated_routes:
        r0 = snap.consolidated_routes[0]
        lines.append(
            f"Consolidated Route {r0.id}: {r0.origin_code} → "
            f"{', '.join(r0.stops)} ({r0.total_distance_km}km, saves ${r0.cost_savings})."
        )
    if not lines:
        lines.append(
            f"Network balanced on Day {snap.workflow_metrics.current_day}: "
            f"{snap.impact.total_inventory_units} total units, 0 critical shortages."
        )
    return lines


def synthesize_offline_copilot(question: str, snap: DashboardSnapshot, active_tab: str) -> str:
    """Synthesize deterministic copilot narrative tailored to question intent and workspace view."""
    q_lower = question.lower()
    if any(k in q_lower for k in ("memo", "executive", "leadership", "draft")):
        return "\n\n".join(_fallback_memo_lines(snap))
    if active_tab == "procurement" or any(k in q_lower for k in ("procure", "eoq", "order")):
        po = [p for p in snap.procurements if p.status == "recommended"]
        if not po:
            return (
                "All active procurement orders are balanced against current ROP "
                "thresholds and inbound LP transfers."
            )
        return "\n\n".join(
            f"Procurement Priority ({item.id}): {item.facility_name} requires "
            f"{item.recommended_order_units}u of {item.medicine_name} "
            f"(ROP {item.reorder_point}u, {item.service_level_pct}% SLA, "
            f"inbound offset {item.inbound_transfer_units}u, "
            f"est. ${item.estimated_cost:,.2f})."
            for item in po[:2]
        )
    return "\n\n".join(_fallback_overview_lines(snap, q_lower, active_tab))


def fallback_transfer_brief(trf: TransferProposal) -> str:
    """Format offline audit-ready transfer authorization memo when external LLM is unavailable."""
    return (
        f"• Clinical Urgency: {trf.to_facility_code} has {trf.recipient_days_before}d "
        f"supply remaining ({trf.recipient_stock_before}u); "
        f"transferring {trf.units}u extends coverage to {trf.recipient_days_after}d.\n"
        f"• FEFO & Donor Safety: Dispatches earliest-expiry Batch {trf.batch_id} "
        f"({trf.batch_expiry_days}d), rescuing {trf.expiry_units_rescued} "
        f"units from expiry while {trf.from_facility_code} maintains a P80-safe "
        f"{trf.donor_days_after}d reserve.\n"
        f"• Logistics & Value: {trf.distance_km}km ({trf.transit_hours}h), cold-chain "
        f"verified={trf.cold_chain_verified}, protecting ${trf.value_saved:,.2f}."
    )


def regex_parse_telemetry_lines(raw_text: str) -> list[InduceRow]:
    """Extract sanitized, bounded InduceRow records deterministically via regex patterns."""
    rows: list[InduceRow] = []
    for idx, line in enumerate(line.strip() for line in raw_text.splitlines() if line.strip()):
        stock_match = re.search(
            r"(\d+)\s*(?:units?|vials?|pens?|ampoules?|packs?|left|in stock)", line, re.I
        )
        if not stock_match:
            continue
        fac_match = re.search(
            r"\b([A-Z]{2,8}[-_][A-Z0-9]{1,8}|Facility\s+[A-Z]|ICU[-_\s]\w+"
            r"|Depot[-_\s]\w+|Clinic[-_\s]\w+)\b",
            line,
            re.I,
        )
        burn_match = re.search(
            r"(\d+(?:\.\d+)?)\s*(?:units?|vials?|pens?|ampoules?|doses?|packs?)?"
            r"\s*(?:/\s*day|per\s+day|daily|a\s+day)",
            line,
            re.I,
        )
        exp_match = re.search(r"exp(?:ir\w*)?(?:\s+in)?\s*(\d+)\s*d", line, re.I)
        med_match = re.search(
            r"(?:of|for)\s+([A-Za-z0-9\-\s]{3,32}?)(?:\s+(?:left|in\s+stock|exp"
            r"|burn|daily|at|with)|[,;.]|$)",
            line,
            re.I,
        )
        raw_fac = fac_match.group(1).upper().replace(" ", "-") if fac_match else f"FAC-{idx + 1}"
        fac_code = (sanitize_csv_text(raw_fac) or f"FAC-{idx + 1}")[:14]
        med_name = (
            sanitize_csv_text(
                med_match.group(1).strip().title() if med_match else "Essential Medicine"
            )
            or "Essential Medicine"
        )
        cold = any(k in line.lower() for k in ("insulin", "oxytocin", "cold", "2-8"))
        rows.append(
            InduceRow(
                facility_code=fac_code,
                facility_name=f"{fac_code} Clinical Unit",
                medicine_name=med_name[:120],
                current_stock=max(0, min(1_000_000, int(stock_match.group(1)))),
                daily_consumption=max(
                    0.2, min(100_000.0, float(burn_match.group(1)) if burn_match else 2.0)
                ),
                expiry_days=max(1, min(1095, int(exp_match.group(1)) if exp_match else 45)),
                lead_time_days=4,
                unit_cost=28.0 if cold else 18.0,
                cold_chain_required=cold,
            )
        )
    return rows
