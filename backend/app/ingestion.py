"""CSV and structured hospital telemetry ingestion with CWE-1236 sanitization."""

from __future__ import annotations

import csv
import io
import math
import unicodedata

from app.data_seed import make_seasonal_history, sim_date_str
from app.models import (
    ConsumptionProfile,
    Facility,
    InduceDataRequest,
    InduceRow,
    InventoryBatch,
    Medicine,
)

MAX_INDUCED_ROWS = 500
_MAX_RAW_CSV_LINES = MAX_INDUCED_ROWS * 2
_FORMULA_TRIGGERS = frozenset({"=", "+", "-", "@", "\t", "\r"})


def _strip_invisible_and_controls(text: str) -> str:
    """Remove invisible format chars, C0/C1 control chars, and collapse newlines."""
    normalized = unicodedata.normalize("NFKC", text)
    cleaned_chars: list[str] = []
    for ch in normalized:
        if ch in ("\r", "\n"):
            cleaned_chars.append(" ")
        elif unicodedata.category(ch) == "Cf" or ord(ch) < 0x20 or 0x7F <= ord(ch) <= 0x9F:
            continue
        else:
            cleaned_chars.append(ch)
    return " ".join("".join(cleaned_chars).split())


def sanitize_csv_text(text: str) -> str:
    """Neutralize spreadsheet formula-injection prefixes and invisible control chars (CWE-1236)."""
    cleaned = _strip_invisible_and_controls(text).strip()
    while cleaned and cleaned[0] in _FORMULA_TRIGGERS:
        cleaned = cleaned[1:].lstrip()
    return cleaned


def _parse_finite_float(raw_value: str | float, row_num: int) -> float:
    """Parse finite float from a CSV field without leaking raw parser trace strings."""
    try:
        val = float(raw_value)
    except (ValueError, TypeError) as exc:
        raise ValueError(f"Invalid numeric value on CSV row {row_num}.") from exc
    if not math.isfinite(val):
        raise ValueError(f"Non-finite numeric value on CSV row {row_num}.")
    return val


def _parse_single_csv_row(raw: dict[str | None, str | None], row_num: int) -> InduceRow | None:
    """Normalize column aliases and convert one CSV dictionary row into an InduceRow."""
    norm = {
        str(k).strip().lower().lstrip("\ufeff").replace(" ", "_"): (v.strip() if v else "")
        for k, v in raw.items()
        if k
    }
    fac_code = sanitize_csv_text(
        norm.get("facility_code") or norm.get("facility") or norm.get("hospital") or ""
    )
    med_name = sanitize_csv_text(
        norm.get("medicine_name") or norm.get("medicine") or norm.get("drug") or ""
    )
    if not fac_code or not med_name:
        return None

    stock = int(
        _parse_finite_float(
            norm.get("current_stock") or norm.get("stock") or norm.get("quantity") or 0, row_num
        )
    )
    burn = _parse_finite_float(
        norm.get("daily_consumption") or norm.get("daily_burn") or norm.get("demand") or 1.5,
        row_num,
    )
    exp_days = int(
        _parse_finite_float(norm.get("expiry_days") or norm.get("days_to_expiry") or 60, row_num)
    )
    lead = int(
        _parse_finite_float(norm.get("lead_time_days") or norm.get("lead_time") or 4, row_num)
    )
    cost = _parse_finite_float(norm.get("unit_cost") or norm.get("cost") or 22.0, row_num)

    cold_str = (norm.get("cold_chain_required") or norm.get("cold_chain") or "false").lower()
    cold = cold_str in ("true", "1", "yes", "cold", "2-8c")
    fac_name = (
        sanitize_csv_text(norm.get("facility_name") or "") or f"{fac_code.upper()} Clinical Center"
    )

    return InduceRow(
        facility_code=fac_code.upper()[:32],
        facility_name=fac_name[:120],
        medicine_name=med_name[:120],
        current_stock=max(0, min(1_000_000, stock)),
        daily_consumption=max(0.2, min(100_000.0, burn)),
        expiry_days=max(1, min(1095, exp_days)),
        lead_time_days=max(1, min(30, lead)),
        unit_cost=max(1.0, min(100_000.0, cost)),
        cold_chain_required=cold,
    )


def parse_csv_rows(csv_text: str) -> list[InduceRow]:
    """Parse bounded CSV telemetry rows safely with DoS line caps and BOM stripping."""
    cleaned_csv = csv_text.lstrip("\ufeff").strip()
    reader = csv.DictReader(io.StringIO(cleaned_csv), strict=True)
    try:
        return _read_records(reader)
    except csv.Error as exc:
        raise ValueError("Invalid CSV. Check quoted values and delimiters.") from exc


def _read_records(reader: csv.DictReader[str]) -> list[InduceRow]:
    parsed: list[InduceRow] = []
    for row_num, raw in enumerate(reader, start=1):
        if row_num > _MAX_RAW_CSV_LINES:
            raise ValueError(f"CSV exceeds maximum line cap of {_MAX_RAW_CSV_LINES} rows.")
        row = _parse_single_csv_row(raw, row_num)
        if row is None:
            continue
        if len(parsed) >= MAX_INDUCED_ROWS:
            raise ValueError(
                f"CSV exceeds maximum supported limit of {MAX_INDUCED_ROWS} telemetry rows."
            )
        parsed.append(row)
    return parsed


def _normalize_induced_rows(req: InduceDataRequest) -> list[InduceRow]:
    """Sanitize structured rows and append parsed CSV rows within batch limits."""
    rows = [
        r.model_copy(
            update={
                "facility_code": (sanitize_csv_text(r.facility_code) or "FAC-IND").upper()[:32],
                "facility_name": sanitize_csv_text(r.facility_name or "") or None,
                "medicine_name": (sanitize_csv_text(r.medicine_name) or "Essential Medicine")[:120],
            }
        )
        for r in (req.rows or [])
    ]
    if req.csv_text and req.csv_text.strip():
        rows.extend(parse_csv_rows(req.csv_text))
    if len(rows) > MAX_INDUCED_ROWS:
        raise ValueError(f"Telemetry induction limited to {MAX_INDUCED_ROWS} rows per batch.")
    if not rows:
        raise ValueError(
            "No valid rows found. Include columns: facility_code, medicine_name, "
            "current_stock, daily_consumption, expiry_days"
        )
    return rows


def _build_induced_facilities(rows: list[InduceRow]) -> tuple[list[Facility], dict[str, str]]:
    """Construct evenly spaced facility graph nodes from distinct telemetry facility codes."""
    first_by_code: dict[str, InduceRow] = {}
    for row in rows:
        first_by_code.setdefault(row.facility_code.upper(), row)
    n_f = max(1, len(first_by_code))
    facilities: list[Facility] = []
    for idx, (code, row_match) in enumerate(first_by_code.items()):
        angle = (2 * math.pi * idx) / n_f - math.pi / 2
        facilities.append(
            Facility(
                id=f"ind-{code.lower().replace(' ', '-')}",
                name=row_match.facility_name or f"{code} Medical Center",
                code=code,
                facility_type="Induced Facility",
                region="Ingested Network",
                lat=round(40.70 + 0.08 * math.sin(angle), 4),
                lng=round(-73.95 + 0.10 * math.cos(angle), 4),
                map_x=round(50 + 32 * math.cos(angle), 1),
                map_y=round(50 + 30 * math.sin(angle), 1),
                cold_chain_capable=True,
                capacity_units=5000,
            )
        )
    return facilities, {f.code: f.id for f in facilities}


def _build_induced_medicines(rows: list[InduceRow]) -> tuple[list[Medicine], dict[str, str]]:
    """Construct medicine catalog entities and cold-chain metadata from induced rows."""
    first_by_name: dict[str, InduceRow] = {}
    for row in rows:
        first_by_name.setdefault(row.medicine_name, row)
    medicines: list[Medicine] = []
    med_id_by_name: dict[str, str] = {}
    for idx, (mname, sample) in enumerate(first_by_name.items()):
        mid = f"ind-med-{idx + 1}"
        med_id_by_name[mname] = mid
        medicines.append(
            Medicine(
                id=mid,
                name=mname,
                generic_name=mname.split("(")[0].strip(),
                atc_code=f"IND-{idx + 1:03d}",
                category="Cold Chain" if sample.cold_chain_required else "Essential Supply",
                unit="units",
                unit_cost=sample.unit_cost,
                cold_chain_required=sample.cold_chain_required,
                criticality="vital",
                lead_time_days=sample.lead_time_days,
                min_order_qty=30,
                holding_cost_per_unit_day=round(max(0.04, sample.unit_cost * 0.004), 3),
            )
        )
    return medicines, med_id_by_name


def _build_induced_inventory(
    rows: list[InduceRow],
    fac_id_by_code: dict[str, str],
    med_id_by_name: dict[str, str],
) -> tuple[list[InventoryBatch], list[ConsumptionProfile]]:
    """Create initial FEFO batches and synthetic consumption histories from induced rows."""
    batches: list[InventoryBatch] = []
    burn_by_pair: dict[tuple[str, str], float] = {}
    for idx, row in enumerate(rows):
        fid = fac_id_by_code[row.facility_code.upper()]
        mid = med_id_by_name[row.medicine_name]
        batches.append(
            InventoryBatch(
                batch_id=f"IND-{idx + 1:03d}",
                facility_id=fid,
                medicine_id=mid,
                quantity=row.current_stock,
                expiry_days=row.expiry_days,
                expiry_date=sim_date_str(row.expiry_days),
                lot_number=f"CSV-{row.facility_code.upper()}-{idx + 1}",
            )
        )
        burn_by_pair[(fid, mid)] = row.daily_consumption

    consumption = [
        ConsumptionProfile(
            facility_id=fid,
            medicine_id=mid,
            base_daily_demand=burn,
            daily_history=make_seasonal_history(burn, amplitude=0.08),
        )
        for (fid, mid), burn in burn_by_pair.items()
    ]
    return batches, consumption


def prepare_induced_dataset(
    req: InduceDataRequest,
) -> tuple[
    str, list[Facility], list[Medicine], list[InventoryBatch], list[ConsumptionProfile], str
]:
    """Validate and convert an InduceDataRequest into domain entities ready for simulation."""
    rows = _normalize_induced_rows(req)
    facilities, fac_id_by_code = _build_induced_facilities(rows)
    medicines, med_id_by_name = _build_induced_medicines(rows)
    batches, consumption = _build_induced_inventory(rows, fac_id_by_code, med_id_by_name)
    safe_name = sanitize_csv_text(req.dataset_name) or "Induced Real-World Hospital Telemetry"
    scenario_title = f"{safe_name} ({len(facilities)} Facilities • {len(medicines)} Medicines)"
    summary = (
        f"Ingested {len(rows)} telemetry records across {len(facilities)} "
        f"facilities and {len(medicines)} medicines."
    )
    return scenario_title, facilities, medicines, batches, consumption, summary
