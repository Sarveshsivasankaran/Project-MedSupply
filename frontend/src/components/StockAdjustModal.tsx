import { useState } from "react";
import { X } from "lucide-react";
import type { Facility, Medicine } from "../types/supply";

interface StockAdjustModalProps {
  open: boolean;
  facilities: Facility[];
  medicines: Medicine[];
  onClose: () => void;
  onSubmit: (payload: {
    facility_id: string;
    medicine_id: string;
    delta_units: number;
    expiry_days: number;
    reason: string;
  }) => void;
}

export function StockAdjustModal({ open, facilities, medicines, onClose, onSubmit }: StockAdjustModalProps) {
  const [facilityId, setFacilityId] = useState(facilities[0]?.id ?? "");
  const [medicineId, setMedicineId] = useState(medicines[0]?.id ?? "");
  const [mode, setMode] = useState<"add" | "dispense">("dispense");
  const [units, setUnits] = useState("10");
  const [expiryDays, setExpiryDays] = useState("90");
  const [reason, setReason] = useState("Ward dispensing / audit update");
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const activeFac = facilities.some((f) => f.id === facilityId) ? facilityId : facilities[0]?.id ?? "";
  const activeMed = medicines.some((m) => m.id === medicineId) ? medicineId : medicines[0]?.id ?? "";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(units);
    const exp = Number(expiryDays);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError("Enter a valid quantity greater than 0.");
      return;
    }
    if (mode === "add" && (!Number.isFinite(exp) || exp < 1 || exp > 1095)) {
      setError("Expiry days for new stock must be between 1 and 1095 days.");
      return;
    }
    setError(null);
    onSubmit({
      facility_id: activeFac,
      medicine_id: activeMed,
      delta_units: mode === "add" ? Math.round(qty) : -Math.round(qty),
      expiry_days: Math.round(exp),
      reason: reason.trim() || "Manual inventory adjustment",
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm" onClick={onClose} />
      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-md rounded-2xl border border-sky-400/30 bg-[#08132b] p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-white">Update Facility Stock Ledger</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-300">Facility</label>
          <select
            value={activeFac}
            onChange={(e) => setFacilityId(e.target.value)}
            className="w-full min-h-[42px] rounded-xl bg-slate-950 border border-slate-700 px-3 text-xs text-white"
          >
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.code} — {f.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-300">Medicine</label>
          <select
            value={activeMed}
            onChange={(e) => setMedicineId(e.target.value)}
            className="w-full min-h-[42px] rounded-xl bg-slate-950 border border-slate-700 px-3 text-xs text-white"
          >
            {medicines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode("dispense")}
            className={`min-h-[40px] rounded-xl text-xs font-semibold border ${
              mode === "dispense"
                ? "bg-rose-500/20 border-rose-400/40 text-rose-200"
                : "bg-slate-900 border-slate-700 text-slate-400"
            }`}
          >
            Log Consumption (-)
          </button>
          <button
            type="button"
            onClick={() => setMode("add")}
            className={`min-h-[40px] rounded-xl text-xs font-semibold border ${
              mode === "add"
                ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-200"
                : "bg-slate-900 border-slate-700 text-slate-400"
            }`}
          >
            Receive Stock (+)
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">Quantity (units)</label>
            <input
              type="number"
              min={1}
              value={units}
              onChange={(e) => setUnits(e.target.value)}
              className="w-full min-h-[42px] rounded-xl bg-slate-950 border border-slate-700 px-3 text-xs font-mono text-white"
            />
          </div>
          {mode === "add" && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">Shelf Life (days)</label>
              <input
                type="number"
                min={1}
                value={expiryDays}
                onChange={(e) => setExpiryDays(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-slate-950 border border-slate-700 px-3 text-xs font-mono text-white"
              />
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-slate-300">Reason / Reference</label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full min-h-[42px] rounded-xl bg-slate-950 border border-slate-700 px-3 text-xs text-white"
          />
        </div>

        {error && <p className="text-xs text-rose-300 font-medium">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="min-h-[40px] px-5 rounded-xl bg-sky-500 hover:bg-sky-400 text-xs font-bold text-slate-950"
          >
            Apply & Recalculate AI
          </button>
        </div>
      </form>
    </div>
  );
}
