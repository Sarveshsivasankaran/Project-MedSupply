import { X } from "@phosphor-icons/react";
import type { StockoutPrediction } from "../types/supply";
import { useModalA11y } from "../utils/useModalA11y";

interface BatchInspectorModalProps {
  prediction: StockoutPrediction | null;
  onClose: () => void;
}

export function BatchInspectorModal({ prediction, onClose }: BatchInspectorModalProps) {
  const dialogRef = useModalA11y<HTMLDivElement>(Boolean(prediction), onClose);
  if (!prediction) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-inspector-title"
        className="relative z-10 w-full max-w-lg bezel-outer shadow-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
      >
        <div className="bezel-core p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-mono text-[11px] text-teal-300">{prediction.facility_name}</p>
              <h3 id="batch-inspector-title" className="text-base font-semibold text-zinc-50 mt-0.5">{prediction.medicine_name}</h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.07]"
              aria-label="Close batch inspector"
            >
              <X size={16} weight="light" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-xl bg-[#0b0d13] border border-white/[0.07] p-3">
              <p className="text-zinc-400">On Hand</p>
              <p className="font-mono text-base font-semibold text-zinc-100 mt-0.5">{prediction.current_stock}u</p>
            </div>
            <div className="rounded-xl bg-[#0b0d13] border border-white/[0.07] p-3">
              <p className="text-zinc-400">Runway</p>
              <p className={`font-mono text-base font-semibold mt-0.5 ${prediction.status === "critical" ? "text-rose-300" : "text-emerald-300"}`}>
                {prediction.days_to_stockout}d
              </p>
            </div>
            <div className="rounded-xl bg-[#0b0d13] border border-white/[0.07] p-3">
              <p className="text-zinc-400">Stranded Risk</p>
              <p className="font-mono text-base font-semibold text-amber-300 mt-0.5">{prediction.stranded_expiry_units}u</p>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-zinc-300 mb-2">FEFO Batch Queue (Earliest Expiry First)</p>
            {prediction.batches.length === 0 ? (
              <p className="text-xs text-rose-300 rounded-xl border border-rose-400/25 bg-rose-950/20 p-3">
                Zero active lots on shelf — immediate replenishment required.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.07] rounded-xl border border-white/[0.08] bg-[#0b0d13] overflow-hidden">
                {prediction.batches.map((b, i) => (
                  <div key={b.batch_id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-mono font-medium text-zinc-100">#{i + 1} {b.batch_id}</span>
                      <span className="text-zinc-400 ml-2 font-mono">{b.lot_number}</span>
                    </div>
                    <div className="flex items-center gap-4 font-mono">
                      <span className="text-zinc-200">{b.quantity}u</span>
                      <span className={b.expiry_days <= 30 ? "text-amber-300 font-medium" : "text-zinc-400"}>
                        {b.expiry_date} ({b.expiry_days}d)
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
