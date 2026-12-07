import { Package } from "lucide-react";
import type { StockoutPrediction } from "../types/supply";

interface InventoryExpiryTableProps {
  predictions: StockoutPrediction[];
  onInspectPrediction: (pred: StockoutPrediction) => void;
}

export function InventoryExpiryTable({ predictions, onInspectPrediction }: InventoryExpiryTableProps) {
  const rows = predictions.slice(0, 5);

  return (
    <div className="glass-panel rounded-2xl p-4 flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Package className="h-4 w-4 text-sky-400" strokeWidth={1.75} />
          <h2 className="text-sm font-bold text-white">Inventory & Expiry Analysis</h2>
        </div>
        <span className="text-[11px] text-slate-400">FEFO Lot Watch</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-sky-400/15 text-[11px] font-semibold text-slate-400">
              <th className="pb-2 pr-2">Medicine</th>
              <th className="pb-2 pr-2 text-right">Stock</th>
              <th className="pb-2 pr-2">Expiry (Earliest)</th>
              <th className="pb-2 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-xs">
            {rows.map((p) => {
              const badge =
                p.status === "critical"
                  ? "bg-rose-500/20 text-rose-300 border-rose-400/35"
                  : p.stranded_expiry_units > 0 || p.status === "warning"
                  ? "bg-amber-500/20 text-amber-300 border-amber-400/35"
                  : "bg-emerald-500/20 text-emerald-300 border-emerald-400/35";
              const label =
                p.status === "critical"
                  ? "Critical"
                  : p.stranded_expiry_units > 0
                  ? "Expiring"
                  : p.status === "warning"
                  ? "Low Buffer"
                  : "Healthy";

              return (
                <tr
                  key={`${p.facility_id}-${p.medicine_id}`}
                  onClick={() => onInspectPrediction(p)}
                  className="hover:bg-white/[0.03] cursor-pointer transition-colors"
                >
                  <td className="py-2.5 pr-2">
                    <p className="font-semibold text-slate-100 truncate max-w-[140px]">
                      {p.medicine_name.split("(")[0].trim()}
                    </p>
                    <p className="text-[10px] text-slate-400 font-mono">{p.facility_code}</p>
                  </td>
                  <td className={`py-2.5 pr-2 text-right font-mono font-semibold ${p.status === "critical" ? "text-rose-300" : "text-slate-200"}`}>
                    {p.current_stock} u
                  </td>
                  <td className="py-2.5 pr-2 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                    {p.earliest_expiry_date}
                  </td>
                  <td className="py-2.5 text-right">
                    <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-semibold ${badge}`}>
                      {label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
