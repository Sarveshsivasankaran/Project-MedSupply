import { memo } from "react";
import { Package } from "@phosphor-icons/react";
import type { StockoutPrediction } from "../types/supply";
import { StatusDot } from "./ui/boardui/StatusDot";

interface InventoryExpiryTableProps {
  predictions: StockoutPrediction[];
  onInspectPrediction: (pred: StockoutPrediction) => void;
}

export const InventoryExpiryTable = memo(function InventoryExpiryTable({
  predictions,
  onInspectPrediction,
}: InventoryExpiryTableProps) {
  const rows = predictions.slice(0, 6);

  return (
    <div className="bezel-outer h-full">
      <div className="bezel-core h-full p-5 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Package size={16} weight="light" className="text-teal-300" />
            <h2 className="text-sm font-semibold tracking-tight text-zinc-100">FEFO Lot Watch</h2>
          </div>
          <span className="font-mono text-[11px] text-zinc-400">Earliest Expiry</span>
        </div>

        <div className="overflow-x-auto flex-1">
          <table className="w-full text-left border-collapse" aria-label="FEFO lot expiry watchlist">
            <caption className="sr-only">FEFO earliest-expiry lot watchlist across monitored clinical facilities</caption>
            <thead>
              <tr className="border-b border-white/[0.08] text-[11px] font-medium text-zinc-400">
                <th scope="col" className="pb-2 pr-2">Medicine</th>
                <th scope="col" className="pb-2 pr-2 text-right">On Hand</th>
                <th scope="col" className="pb-2 pr-2">Expiry</th>
                <th scope="col" className="pb-2 text-right">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {rows.map((p) => {
                const tone =
                  p.status === "critical"
                    ? "coral"
                    : p.stranded_expiry_units > 0 || p.status === "warning"
                    ? "amber"
                    : "green";
                const label =
                  p.status === "critical"
                    ? "Critical"
                    : p.stranded_expiry_units > 0
                    ? "Stranded"
                    : p.status === "warning"
                    ? "Low"
                    : "Healthy";

                return (
                  <tr
                    key={`${p.facility_id}-${p.medicine_id}`}
                    className="hover:bg-white/[0.03] transition-colors"
                  >
                    <td className="py-2.5 pr-2">
                      <button
                        type="button"
                        onClick={() => onInspectPrediction(p)}
                        aria-label={`Inspect lots for ${p.medicine_name} at ${p.facility_code}`}
                        className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70 rounded"
                      >
                        <p className="font-medium text-zinc-100 truncate max-w-[130px]">
                          {p.medicine_name.split("(")[0].trim()}
                        </p>
                        <p className="text-[10px] font-mono text-zinc-400">{p.facility_code}</p>
                      </button>
                    </td>
                    <td className="py-2.5 pr-2 text-right font-mono font-medium text-zinc-200 whitespace-nowrap">
                      {p.current_stock}u
                    </td>
                    <td className="py-2.5 pr-2 font-mono text-[11px] text-zinc-400 whitespace-nowrap">
                      {p.earliest_expiry_date}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-zinc-200">
                        <StatusDot tone={tone} halo={false} />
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
    </div>
  );
});
