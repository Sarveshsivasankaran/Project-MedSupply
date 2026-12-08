import { useMemo, useState } from "react";
import { MagnifyingGlass, Snowflake, X } from "@phosphor-icons/react";
import type { DashboardSnapshot, StockoutPrediction } from "../types/supply";
import { LiquidButton } from "../components/ui/animateui/LiquidButton";
import { StatusDot } from "../components/ui/boardui/StatusDot";

interface InventoryViewProps {
  snapshot: DashboardSnapshot;
  onInspectPrediction: (pred: StockoutPrediction) => void;
  onOpenAdjust: () => void;
}

export function InventoryView({ snapshot, onInspectPrediction, onOpenAdjust }: InventoryViewProps) {
  const [query, setQuery] = useState("");
  const [facilityFilter, setFacilityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const filtered = useMemo(() => {
    return snapshot.predictions.filter((p) => {
      if (facilityFilter !== "all" && p.facility_id !== facilityFilter) return false;
      if (statusFilter === "expiring" && p.stranded_expiry_units === 0 && p.expiring_soon_units === 0) return false;
      if (statusFilter === "critical" && p.status !== "critical") return false;
      if (statusFilter === "healthy" && p.status !== "healthy") return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        return (
          p.medicine_name.toLowerCase().includes(q) ||
          p.facility_name.toLowerCase().includes(q) ||
          p.facility_code.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [snapshot.predictions, query, facilityFilter, statusFilter]);

  return (
    <div className="space-y-4">
      <div className="bezel-outer">
        <div className="bezel-core p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-sm font-semibold text-zinc-100">Facility Stock Matrix</h2>
            <LiquidButton variant="primary" showArrowPill onClick={onOpenAdjust}>
              Adjust / Receive Stock
            </LiquidButton>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs" aria-label="Facility medicine stock matrix">
              <caption className="sr-only">Cross-facility essential medicine stock and coverage runway matrix</caption>
              <thead>
                <tr className="border-b border-white/[0.08] text-zinc-400">
                  <th scope="col" className="py-2 pr-3 font-medium">Medicine</th>
                  {snapshot.facilities.map((f) => (
                    <th key={f.id} scope="col" className="py-2 px-3 text-right font-mono font-medium">
                      {f.code}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {snapshot.medicines.map((m) => (
                  <tr key={m.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-1.5 font-medium text-zinc-100">
                        <span>{m.name}</span>
                        {m.cold_chain_required && <Snowflake size={13} weight="light" className="text-teal-300" />}
                      </div>
                      <p className="text-[10px] font-mono text-zinc-400">
                        {m.atc_code} • {m.category}
                      </p>
                    </td>
                    {snapshot.facilities.map((f) => {
                      const p = snapshot.predictions.find((x) => x.facility_id === f.id && x.medicine_id === m.id);
                      if (!p) return <td key={f.id} className="py-3 px-3 text-right text-zinc-400">—</td>;
                      return (
                        <td key={f.id} className="py-3 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => onInspectPrediction(p)}
                            className={`inline-flex flex-col items-end rounded-xl px-2.5 py-1.5 border tactile-btn cursor-pointer ${
                              p.status === "critical"
                                ? "border-rose-400/35 bg-rose-500/12 text-rose-200"
                                : p.stranded_expiry_units > 0
                                ? "border-amber-400/35 bg-amber-500/12 text-amber-200"
                                : "border-white/[0.08] bg-[#0b0d13] text-zinc-100 hover:border-white/[0.18]"
                            }`}
                          >
                            <span className="font-mono font-semibold">{p.current_stock}u</span>
                            <span className="font-mono text-[10px] opacity-75">{p.days_to_stockout}d</span>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="bezel-outer">
        <div className="bezel-core p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <MagnifyingGlass size={15} weight="light" className="text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Filter inventory by medicine or facility"
                placeholder="Search medicine or facility..."
                className="w-full min-h-[40px] rounded-xl bg-[#0b0d13] border border-white/[0.08] pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-400"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter inventory by facility"
                value={facilityFilter}
                onChange={(e) => setFacilityFilter(e.target.value)}
                className="min-h-[40px] rounded-xl bg-[#0b0d13] border border-white/[0.08] px-3 text-xs text-zinc-100"
              >
                <option value="all">All Facilities</option>
                {snapshot.facilities.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.code} — {f.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter inventory by state"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="min-h-[40px] rounded-xl bg-[#0b0d13] border border-white/[0.08] px-3 text-xs text-zinc-100"
              >
                <option value="all">All States</option>
                <option value="critical">Critical Stockout Risk</option>
                <option value="expiring">Near-Expiry / Stranded</option>
                <option value="healthy">Healthy Buffer</option>
              </select>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-white/[0.07] bg-[#0b0d13] p-8 text-center">
              <p className="text-sm font-medium text-zinc-100">No inventory rows match your filters</p>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setFacilityFilter("all");
                  setStatusFilter("all");
                }}
                className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-xs font-medium text-zinc-200 cursor-pointer"
              >
                <X size={13} weight="light" /> Clear Filters
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs" aria-label="Facility stock and FEFO runway ledger">
                <caption className="sr-only">Detailed facility stock, daily burn rate, runway, and FEFO expiry ledger</caption>
                <thead>
                  <tr className="border-b border-white/[0.08] text-zinc-400">
                    <th scope="col" className="py-2 pr-3 font-medium">Medicine</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Facility</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">On Hand</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Burn/Day</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Runway</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Earliest Expiry</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Stranded</th>
                    <th scope="col" className="py-2 text-right font-medium">Lots</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filtered.map((p) => (
                    <tr key={`${p.facility_id}-${p.medicine_id}`} className="hover:bg-white/[0.025]">
                      <td className="py-2.5 pr-3 font-medium text-zinc-100">{p.medicine_name}</td>
                      <td className="py-2.5 pr-3 font-mono text-zinc-400">{p.facility_code}</td>
                      <td className="py-2.5 pr-3 text-right font-mono font-semibold text-zinc-100">{p.current_stock}u</td>
                      <td className="py-2.5 pr-3 text-right font-mono text-zinc-400">{p.daily_burn_rate}/d</td>
                      <td className={`py-2.5 pr-3 text-right font-mono font-medium ${p.status === "critical" ? "text-rose-300" : "text-emerald-300"}`}>
                        <span className="inline-flex items-center gap-1.5">
                          <StatusDot tone={p.status === "critical" ? "coral" : p.status === "warning" ? "amber" : "green"} halo={false} />
                          {p.days_to_stockout}d
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-zinc-400">{p.earliest_expiry_date}</td>
                      <td className="py-2.5 pr-3 text-right font-mono text-amber-300">
                        {p.stranded_expiry_units > 0 ? `${p.stranded_expiry_units}u` : "0u"}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectPrediction(p)}
                          className="px-2.5 py-1 rounded-full border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] text-zinc-200 font-mono text-[11px] cursor-pointer"
                        >
                          {p.batches.length} lots
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
