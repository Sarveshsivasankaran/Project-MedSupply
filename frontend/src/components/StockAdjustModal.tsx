import { useState } from "react";
import { X } from "@phosphor-icons/react";
import type { Facility, Medicine } from "../types/supply";
import { useModalA11y } from "../utils/useModalA11y";
import { LiquidButton } from "./ui/animateui/LiquidButton";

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
  const dialogRef = useModalA11y<HTMLFormElement>(open, onClose);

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
      <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <form
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-adjust-title"
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-md bezel-outer shadow-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
      >
        <div className="bezel-core p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 id="stock-adjust-title" className="text-base font-semibold text-zinc-50">Update Facility Stock Ledger</h3>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.07]"
              aria-label="Close modal"
            >
              <X size={16} weight="light" />
            </button>
          </div>

          <div className="space-y-2">
            <label htmlFor="adjust-fac-select" className="block text-xs font-medium text-zinc-300">Facility</label>
            <select
              id="adjust-fac-select"
              value={activeFac}
              onChange={(e) => setFacilityId(e.target.value)}
              className="w-full min-h-[40px] rounded-xl bg-[#0b0d13] border border-white/[0.09] px-3 text-xs text-zinc-100"
            >
              {facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.code} — {f.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor="adjust-med-select" className="block text-xs font-medium text-zinc-300">Medicine</label>
            <select
              id="adjust-med-select"
              value={activeMed}
              onChange={(e) => setMedicineId(e.target.value)}
              className="w-full min-h-[40px] rounded-xl bg-[#0b0d13] border border-white/[0.09] px-3 text-xs text-zinc-100"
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
              aria-pressed={mode === "dispense"}
              onClick={() => setMode("dispense")}
              className={`min-h-[38px] rounded-xl text-xs font-medium border tactile-btn cursor-pointer ${
                mode === "dispense"
                  ? "bg-rose-500/15 border-rose-400/35 text-rose-200"
                  : "bg-[#0b0d13] border-white/[0.08] text-zinc-400"
              }`}
            >
              Log Consumption (-)
            </button>
            <button
              type="button"
              aria-pressed={mode === "add"}
              onClick={() => setMode("add")}
              className={`min-h-[38px] rounded-xl text-xs font-medium border tactile-btn cursor-pointer ${
                mode === "add"
                  ? "bg-teal-400/15 border-teal-400/35 text-teal-200"
                  : "bg-[#0b0d13] border-white/[0.08] text-zinc-400"
              }`}
            >
              Receive Stock (+)
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="adjust-units-input" className="block text-xs font-medium text-zinc-300">Quantity (units)</label>
              <input
                id="adjust-units-input"
                type="number"
                min={1}
                value={units}
                onChange={(e) => setUnits(e.target.value)}
                className="w-full min-h-[40px] rounded-xl bg-[#0b0d13] border border-white/[0.09] px-3 text-xs font-mono text-zinc-100"
              />
            </div>
            {mode === "add" && (
              <div className="space-y-1.5">
                <label htmlFor="adjust-expiry-input" className="block text-xs font-medium text-zinc-300">Shelf Life (days)</label>
                <input
                  id="adjust-expiry-input"
                  type="number"
                  min={1}
                  value={expiryDays}
                  onChange={(e) => setExpiryDays(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-[#0b0d13] border border-white/[0.09] px-3 text-xs font-mono text-zinc-100"
                />
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="adjust-reason-input" className="block text-xs font-medium text-zinc-300">Reason / Reference</label>
            <input
              id="adjust-reason-input"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full min-h-[40px] rounded-xl bg-[#0b0d13] border border-white/[0.09] px-3 text-xs text-zinc-100"
            />
          </div>

          {error && <p role="alert" className="text-xs text-rose-300 font-medium">{error}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <LiquidButton variant="ghost" onClick={onClose}>
              Cancel
            </LiquidButton>
            <LiquidButton type="submit" variant="primary" showArrowPill>
              Apply & Recalculate
            </LiquidButton>
          </div>
        </div>
      </form>
    </div>
  );
}
