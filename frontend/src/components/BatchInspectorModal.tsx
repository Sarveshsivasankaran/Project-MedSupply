import { X } from "lucide-react";
import type { StockoutPrediction } from "../types/supply";

interface BatchInspectorModalProps {
  prediction: StockoutPrediction | null;
  onClose: () => void;
}

export function BatchInspectorModal({ prediction, onClose }: BatchInspectorModalProps) {
  if (!prediction) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg rounded-2xl border border-sky-400/30 bg-[#08132b] p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] text-sky-400">{prediction.facility_name}</p>
            <h3 className="text-base font-bold text-white mt-0.5">{prediction.medicine_name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Close batch inspector"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
            <p className="text-slate-400">Total Stock</p>
            <p className="font-mono text-base font-bold text-white mt-0.5">{prediction.current_stock} u</p>
          </div>
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
            <p className="text-slate-400">Days Remaining</p>
            <p className={`font-mono text-base font-bold mt-0.5 ${prediction.status === "critical" ? "text-rose-300" : "text-emerald-300"}`}>
              {prediction.days_to_stockout}d
            </p>
          </div>
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
            <p className="text-slate-400">Stranded Expiry</p>
            <p className="font-mono text-base font-bold text-amber-300 mt-0.5">{prediction.stranded_expiry_units} u</p>
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold text-slate-200 mb-2">FEFO Batch Queue (Dispatched Earliest Expiry First)</p>
          {prediction.batches.length === 0 ? (
            <p className="text-xs text-rose-300 rounded-xl border border-rose-400/25 bg-rose-950/20 p-3">
              Zero active lots on shelf — immediate replenishment required.
            </p>
          ) : (
            <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/50 overflow-hidden">
              {prediction.batches.map((b, i) => (
                <div key={b.batch_id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-mono font-semibold text-white">#{i + 1} {b.batch_id}</span>
                    <span className="text-slate-400 ml-2 font-mono">{b.lot_number}</span>
                  </div>
                  <div className="flex items-center gap-4 font-mono">
                    <span className="text-slate-200">{b.quantity} u</span>
                    <span className={b.expiry_days <= 30 ? "text-amber-300 font-semibold" : "text-slate-400"}>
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
  );
}
