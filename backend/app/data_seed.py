"""Seed datasets for Challenge Benchmark (3x3) and Metro Regional Network (6x10)."""

from __future__ import annotations

from datetime import datetime, timedelta
import math
from app.models import ConsumptionProfile, Facility, InventoryBatch, Medicine


def _expiry_date_str(days_from_now: int) -> str:
    dt = datetime(2026, 12, 7) + timedelta(days=days_from_now)
    return dt.strftime("%d %b %Y")


def _make_history(base: float, trend_per_day: float = 0.0, amplitude: float = 0.12, phase: float = 0.0) -> list[float]:
    history: list[float] = []
    for i in range(30):
        seasonal = 1.0 + amplitude * math.sin((i + phase) * 2 * math.pi / 7.0)
        val = max(0.2, round((base + trend_per_day * (i - 15)) * seasonal, 2))
        history.append(val)
    return history


def get_challenge_dataset() -> tuple[list[Facility], list[Medicine], list[InventoryBatch], list[ConsumptionProfile]]:
    """Exact Challenge Section 4 scenario: Facilities A, B, C & Medicines X, Y, Z."""
    facilities = [
        Facility(
            id="fac-a",
            name="Facility A (Metro Acute Care)",
            code="FAC-A",
            facility_type="Acute Hospital",
            region="Central District",
            lat=40.73,
            lng=-73.99,
            map_x=22,
            map_y=64,
            cold_chain_capable=True,
            capacity_units=1200,
        ),
        Facility(
            id="fac-b",
            name="Facility B (North Regional Hub)",
            code="FAC-B",
            facility_type="Regional Depot",
            region="North Corridor",
            lat=40.82,
            lng=-73.92,
            map_x=66,
            map_y=26,
            cold_chain_capable=True,
            capacity_units=3000,
        ),
        Facility(
            id="fac-c",
            name="Facility C (East Community Clinic)",
            code="FAC-C",
            facility_type="Community Hospital",
            region="East Sector",
            lat=40.75,
            lng=-73.82,
            map_x=78,
            map_y=70,
            cold_chain_capable=True,
            capacity_units=1500,
        ),
    ]

    medicines = [
        Medicine(
            id="med-x",
            name="Medicine X (Insulin Glargine 100U)",
            generic_name="Insulin Glargine",
            atc_code="A10AE04",
            category="Endocrinology • Cold Chain",
            unit="vials",
            unit_cost=42.0,
            cold_chain_required=True,
            criticality="vital",
            lead_time_days=5,
            min_order_qty=50,
            holding_cost_per_unit_day=0.18,
        ),
        Medicine(
            id="med-y",
            name="Medicine Y (Ceftriaxone 1g IV)",
            generic_name="Ceftriaxone Sodium",
            atc_code="J01DD04",
            category="Antimicrobial • Critical Care",
            unit="vials",
            unit_cost=18.5,
            cold_chain_required=False,
            criticality="vital",
            lead_time_days=3,
            min_order_qty=100,
            holding_cost_per_unit_day=0.07,
        ),
        Medicine(
            id="med-z",
            name="Medicine Z (Epinephrine 1mg/mL)",
            generic_name="Epinephrine",
            atc_code="C01CA24",
            category="Emergency • Resuscitation",
            unit="ampoules",
            unit_cost=14.0,
            cold_chain_required=False,
            criticality="vital",
            lead_time_days=4,
            min_order_qty=40,
            holding_cost_per_unit_day=0.06,
        ),
    ]

    # Exact quantities from the Challenge table:
    # Med X: Fac A = 5, Fac B = 100, Fac C = 20
    # Med Y: Fac A = 80, Fac B = 10, Fac C = 15
    # Med Z: Fac A = 20, Fac B = 15, Fac C = 120
    batches = [
        # Medicine X
        InventoryBatch(batch_id="BX-A01", facility_id="fac-a", medicine_id="med-x", quantity=5, expiry_days=14, expiry_date=_expiry_date_str(14), lot_number="LOT-X881"),
        InventoryBatch(batch_id="BX-B01", facility_id="fac-b", medicine_id="med-x", quantity=45, expiry_days=16, expiry_date=_expiry_date_str(16), lot_number="LOT-X702"),
        InventoryBatch(batch_id="BX-B02", facility_id="fac-b", medicine_id="med-x", quantity=55, expiry_days=118, expiry_date=_expiry_date_str(118), lot_number="LOT-X914"),
        InventoryBatch(batch_id="BX-C01", facility_id="fac-c", medicine_id="med-x", quantity=20, expiry_days=68, expiry_date=_expiry_date_str(68), lot_number="LOT-X840"),
        # Medicine Y
        InventoryBatch(batch_id="BY-A01", facility_id="fac-a", medicine_id="med-y", quantity=35, expiry_days=21, expiry_date=_expiry_date_str(21), lot_number="LOT-Y401"),
        InventoryBatch(batch_id="BY-A02", facility_id="fac-a", medicine_id="med-y", quantity=45, expiry_days=135, expiry_date=_expiry_date_str(135), lot_number="LOT-Y519"),
        InventoryBatch(batch_id="BY-B01", facility_id="fac-b", medicine_id="med-y", quantity=10, expiry_days=48, expiry_date=_expiry_date_str(48), lot_number="LOT-Y470"),
        InventoryBatch(batch_id="BY-C01", facility_id="fac-c", medicine_id="med-y", quantity=15, expiry_days=55, expiry_date=_expiry_date_str(55), lot_number="LOT-Y488"),
        # Medicine Z
        InventoryBatch(batch_id="BZ-A01", facility_id="fac-a", medicine_id="med-z", quantity=20, expiry_days=72, expiry_date=_expiry_date_str(72), lot_number="LOT-Z210"),
        InventoryBatch(batch_id="BZ-B01", facility_id="fac-b", medicine_id="med-z", quantity=15, expiry_days=60, expiry_date=_expiry_date_str(60), lot_number="LOT-Z215"),
        InventoryBatch(batch_id="BZ-C01", facility_id="fac-c", medicine_id="med-z", quantity=50, expiry_days=24, expiry_date=_expiry_date_str(24), lot_number="LOT-Z118"),
        InventoryBatch(batch_id="BZ-C02", facility_id="fac-c", medicine_id="med-z", quantity=70, expiry_days=150, expiry_date=_expiry_date_str(150), lot_number="LOT-Z309"),
    ]

    consumption = [
        # Medicine X: Fac A burns ~1.25/day (5 / 1.25 = 4.0 days!), Fac B burns ~1.8/day (so 45 units expiring in 16d > 28.8 consumed -> stranded!)
        ConsumptionProfile(facility_id="fac-a", medicine_id="med-x", base_daily_demand=1.25, daily_history=_make_history(1.15, 0.014, 0.08, 1.0)),
        ConsumptionProfile(facility_id="fac-b", medicine_id="med-x", base_daily_demand=1.80, daily_history=_make_history(1.80, 0.0, 0.09, 2.0)),
        ConsumptionProfile(facility_id="fac-c", medicine_id="med-x", base_daily_demand=1.10, daily_history=_make_history(1.10, 0.005, 0.07, 0.5)),
        # Medicine Y: Fac A has 80 (burn 1.1 -> surplus), Fac B has 10 (burn 2.1 -> 4.7d critical!), Fac C has 15 (burn 2.4 -> 6.2d!)
        ConsumptionProfile(facility_id="fac-a", medicine_id="med-y", base_daily_demand=1.10, daily_history=_make_history(1.10, -0.005, 0.08, 1.5)),
        ConsumptionProfile(facility_id="fac-b", medicine_id="med-y", base_daily_demand=2.10, daily_history=_make_history(1.95, 0.018, 0.10, 0.2)),
        ConsumptionProfile(facility_id="fac-c", medicine_id="med-y", base_daily_demand=2.40, daily_history=_make_history(2.25, 0.020, 0.11, 3.0)),
        # Medicine Z: Fac C has 120 (burn 1.5 -> surplus), Fac B has 15 (burn 2.0 -> 7.5d), Fac A has 20 (burn 1.4 -> 14d)
        ConsumptionProfile(facility_id="fac-a", medicine_id="med-z", base_daily_demand=1.40, daily_history=_make_history(1.40, 0.0, 0.09, 2.2)),
        ConsumptionProfile(facility_id="fac-b", medicine_id="fac-z", base_daily_demand=2.00, daily_history=_make_history(1.90, 0.015, 0.09, 1.1)),
        ConsumptionProfile(facility_id="fac-c", medicine_id="med-z", base_daily_demand=1.50, daily_history=_make_history(1.50, -0.004, 0.08, 0.4)),
    ]

    return facilities, medicines, batches, consumption


def get_regional_dataset() -> tuple[list[Facility], list[Medicine], list[InventoryBatch], list[ConsumptionProfile]]:
    """Extended 6-Facility, 8-WHO-Essential-Medicine Regional Network."""
    facilities = [
        Facility(id="reg-mgh", name="Metro General Hospital", code="MGH-01", facility_type="Tertiary Trauma", region="Downtown Core", lat=40.71, lng=-74.01, map_x=24, map_y=62, cold_chain_capable=True, capacity_units=6000),
        Facility(id="reg-sjh", name="St. Jude Regional Hub", code="SJH-02", facility_type="Central Depot", region="North Valley", lat=40.84, lng=-73.91, map_x=62, map_y=22, cold_chain_capable=True, capacity_units=12000),
        Facility(id="reg-vcc", name="Valley Community Clinic", code="VCC-03", facility_type="District Clinic", region="West Basin", lat=40.77, lng=-74.12, map_x=15, map_y=31, cold_chain_capable=True, capacity_units=2400),
        Facility(id="reg-ntc", name="Northside Cardiac Center", code="NTC-04", facility_type="Specialty ICU", region="Upper East", lat=40.80, lng=-73.81, map_x=82, map_y=36, cold_chain_capable=True, capacity_units=3800),
        Facility(id="reg-cdd", name="Coastal District Dispensary", code="CDD-05", facility_type="Rural Clinic", region="Harbor South", lat=40.62, lng=-73.94, map_x=46, map_y=82, cold_chain_capable=False, capacity_units=1800),
        Facility(id="reg-hpc", name="Highland Pediatric Care", code="HPC-06", facility_type="Maternal & Pediatric", region="East Ridge", lat=40.72, lng=-73.79, map_x=84, map_y=72, cold_chain_capable=True, capacity_units=3200),
    ]

    medicines = [
        Medicine(id="eml-ins", name="Insulin Glargine 100U/mL", generic_name="Insulin Glargine", atc_code="A10AE04", category="Endocrinology • Cold Chain", unit="pens", unit_cost=38.0, cold_chain_required=True, criticality="vital", lead_time_days=5, min_order_qty=60, holding_cost_per_unit_day=0.16),
        Medicine(id="eml-oxy", name="Oxytocin 10 IU/mL", generic_name="Oxytocin", atc_code="H01BB02", category="Maternal Health • Cold Chain", unit="ampoules", unit_cost=9.5, cold_chain_required=True, criticality="vital", lead_time_days=4, min_order_qty=80, holding_cost_per_unit_day=0.05),
        Medicine(id="eml-cef", name="Ceftriaxone 1g IV", generic_name="Ceftriaxone", atc_code="J01DD04", category="Antibiotic • ICU", unit="vials", unit_cost=16.0, cold_chain_required=False, criticality="vital", lead_time_days=3, min_order_qty=120, holding_cost_per_unit_day=0.06),
        Medicine(id="eml-epi", name="Epinephrine 1mg/mL", generic_name="Epinephrine", atc_code="C01CA24", category="Emergency • Anaphylaxis", unit="ampoules", unit_cost=14.5, cold_chain_required=False, criticality="vital", lead_time_days=4, min_order_qty=50, holding_cost_per_unit_day=0.06),
        Medicine(id="eml-hep", name="Heparin Sodium 5000 IU", generic_name="Heparin", atc_code="B01AB01", category="Anticoagulant • Surgery", unit="vials", unit_cost=22.0, cold_chain_required=False, criticality="vital", lead_time_days=5, min_order_qty=60, holding_cost_per_unit_day=0.09),
        Medicine(id="eml-van", name="Vancomycin 500mg IV", generic_name="Vancomycin", atc_code="J01XA01", category="Reserve Antibiotic", unit="vials", unit_cost=29.0, cold_chain_required=False, criticality="essential", lead_time_days=6, min_order_qty=40, holding_cost_per_unit_day=0.11),
        Medicine(id="eml-sal", name="Salbutamol 100mcg Inhaler", generic_name="Salbutamol", atc_code="R03AC02", category="Respiratory", unit="inhalers", unit_cost=11.0, cold_chain_required=False, criticality="essential", lead_time_days=3, min_order_qty=100, holding_cost_per_unit_day=0.04),
        Medicine(id="eml-amx", name="Amoxicillin-Clavulanate 625mg", generic_name="Co-amoxiclav", atc_code="J01CR02", category="Broad-Spectrum Oral", unit="packs", unit_cost=8.2, cold_chain_required=False, criticality="essential", lead_time_days=3, min_order_qty=150, holding_cost_per_unit_day=0.03),
    ]

    # Curated batch matrix with realistic surpluses, impending stockouts, and stranded near-expiry lots
    raw_batches = [
        # Insulin (cold chain)
        ("INS-M1", "reg-mgh", "eml-ins", 14, 28, "L-IN101"),
        ("INS-S1", "reg-sjh", "eml-ins", 90, 17, "L-IN082"),
        ("INS-S2", "reg-sjh", "eml-ins", 140, 140, "L-IN205"),
        ("INS-V1", "reg-vcc", "eml-ins", 48, 85, "L-IN154"),
        ("INS-N1", "reg-ntc", "eml-ins", 22, 62, "L-IN160"),
        ("INS-H1", "reg-hpc", "eml-ins", 36, 95, "L-IN172"),
        # Oxytocin (cold chain - vital for HPC maternal)
        ("OXY-H1", "reg-hpc", "eml-oxy", 18, 22, "L-OX301"),
        ("OXY-S1", "reg-sjh", "eml-oxy", 110, 19, "L-OX270"),
        ("OXY-S2", "reg-sjh", "eml-oxy", 130, 110, "L-OX355"),
        ("OXY-M1", "reg-mgh", "eml-oxy", 55, 74, "L-OX312"),
        # Ceftriaxone
        ("CEF-M1", "reg-mgh", "eml-cef", 24, 38, "L-CF410"),
        ("CEF-C1", "reg-cdd", "eml-cef", 12, 42, "L-CF415"),
        ("CEF-N1", "reg-ntc", "eml-cef", 180, 21, "L-CF390"),
        ("CEF-S1", "reg-sjh", "eml-cef", 160, 125, "L-CF501"),
        ("CEF-V1", "reg-vcc", "eml-cef", 60, 90, "L-CF480"),
        # Epinephrine
        ("EPI-V1", "reg-vcc", "eml-epi", 9, 45, "L-EP110"),
        ("EPI-M1", "reg-mgh", "eml-epi", 85, 88, "L-EP142"),
        ("EPI-S1", "reg-sjh", "eml-epi", 120, 25, "L-EP099"),
        ("EPI-N1", "reg-ntc", "eml-epi", 45, 70, "L-EP130"),
        ("EPI-C1", "reg-cdd", "eml-epi", 28, 65, "L-EP128"),
        # Heparin
        ("HEP-N1", "reg-ntc", "eml-hep", 15, 34, "L-HP602"),
        ("HEP-M1", "reg-mgh", "eml-hep", 95, 20, "L-HP580"),
        ("HEP-S1", "reg-sjh", "eml-hep", 110, 130, "L-HP710"),
        # Vancomycin
        ("VAN-M1", "reg-mgh", "eml-van", 16, 40, "L-VN801"),
        ("VAN-S1", "reg-sjh", "eml-van", 75, 23, "L-VN775"),
        ("VAN-N1", "reg-ntc", "eml-van", 55, 92, "L-VN820"),
        # Salbutamol
        ("SAL-C1", "reg-cdd", "eml-sal", 18, 50, "L-SB201"),
        ("SAL-H1", "reg-hpc", "eml-sal", 140, 26, "L-SB185"),
        ("SAL-V1", "reg-vcc", "eml-sal", 70, 110, "L-SB240"),
        # Amoxicillin
        ("AMX-V1", "reg-vcc", "eml-amx", 40, 58, "L-AM901"),
        ("AMX-C1", "reg-cdd", "eml-amx", 22, 44, "L-AM905"),
        ("AMX-S1", "reg-sjh", "eml-amx", 260, 29, "L-AM850"),
        ("AMX-H1", "reg-hpc", "eml-amx", 120, 120, "L-AM930"),
    ]

    batches = [
        InventoryBatch(
            batch_id=bid,
            facility_id=fid,
            medicine_id=mid,
            quantity=qty,
            expiry_days=exp,
            expiry_date=_expiry_date_str(exp),
            lot_number=lot,
        )
        for bid, fid, mid, qty, exp, lot in raw_batches
    ]

    demands = {
        ("reg-mgh", "eml-ins"): 4.2,   # 14 / 4.2 = 3.3d CRITICAL
        ("reg-sjh", "eml-ins"): 2.8,   # 90 exp in 17d -> 42 stranded!
        ("reg-vcc", "eml-ins"): 1.6,
        ("reg-ntc", "eml-ins"): 1.5,
        ("reg-hpc", "eml-ins"): 1.4,
        ("reg-hpc", "eml-oxy"): 4.8,   # 18 / 4.8 = 3.8d CRITICAL
        ("reg-sjh", "eml-oxy"): 2.2,   # 110 exp in 19d -> 68 stranded!
        ("reg-mgh", "eml-oxy"): 2.0,
        ("reg-mgh", "eml-cef"): 5.5,   # 24 / 5.5 = 4.4d CRITICAL
        ("reg-cdd", "eml-cef"): 2.8,   # 12 / 2.8 = 4.3d CRITICAL
        ("reg-ntc", "eml-cef"): 3.2,   # 180 exp in 21d -> 112 stranded!
        ("reg-sjh", "eml-cef"): 3.0,
        ("reg-vcc", "eml-cef"): 1.8,
        ("reg-vcc", "eml-epi"): 2.6,   # 9 / 2.6 = 3.5d CRITICAL
        ("reg-mgh", "eml-epi"): 2.4,
        ("reg-sjh", "eml-epi"): 2.0,   # 120 exp in 25d -> 70 stranded!
        ("reg-ntc", "eml-epi"): 1.9,
        ("reg-cdd", "eml-epi"): 1.2,
        ("reg-ntc", "eml-hep"): 3.9,   # 15 / 3.9 = 3.8d CRITICAL
        ("reg-mgh", "eml-hep"): 2.1,   # 95 exp in 20d -> 53 stranded!
        ("reg-sjh", "eml-hep"): 2.0,
        ("reg-mgh", "eml-van"): 3.2,   # 16 / 3.2 = 5.0d CRITICAL
        ("reg-sjh", "eml-van"): 1.5,
        ("reg-ntc", "eml-van"): 1.8,
        ("reg-cdd", "eml-sal"): 3.4,   # 18 / 3.4 = 5.3d WARNING/CRITICAL
        ("reg-hpc", "eml-sal"): 2.2,   # 140 exp in 26d -> 82 stranded!
        ("reg-vcc", "eml-sal"): 2.1,
        ("reg-vcc", "eml-amx"): 3.5,
        ("reg-cdd", "eml-amx"): 4.2,   # 22 / 4.2 = 5.2d
        ("reg-sjh", "eml-amx"): 4.0,   # 260 exp in 29d -> 144 stranded!
        ("reg-hpc", "eml-amx"): 3.0,
    }

    consumption = [
        ConsumptionProfile(
            facility_id=fid,
            medicine_id=mid,
            base_daily_demand=rate,
            daily_history=_make_history(rate, 0.012 if rate > 3.0 else 0.0, 0.1, idx * 0.7),
        )
        for idx, ((fid, mid), rate) in enumerate(demands.items())
    ]

    return facilities, medicines, batches, consumption
