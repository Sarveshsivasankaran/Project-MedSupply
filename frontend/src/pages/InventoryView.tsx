import { useMemo, useState } from "react";
import { Search, Snowflake, X } from "lucide-react";
import type { DashboardSnapshot, StockoutPrediction } from "../types/supply";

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
      {/* Facility x Medicine Matrix Overview */}
      <div className="glass-panel rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-sm font-bold text-white">Cross-Facility Stock Visibility Matrix</h2>
            <p className="text-xs text-slate-400">Live inventory distribution across all connected healthcare facilities.</p>
          </div>
          <button
            type="button"
            onClick={onOpenAdjust}
            className="min-h-[38px] px-3.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-xs font-bold text-slate-950"
          >
            + Adjust / Receive Stock
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-sky-400/20 text-slate-400">
                <th className="py-2 pr-3 font-semibold">Medicine</th>
                {snapshot.facilities.map((f) => (
                  <th key={f.id} className="py-2 px-3 text-right font-mono font-semibold">
                    {f.code}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {snapshot.medicines.map((m) => (
                <tr key={m.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-100">
                      <span>{m.name}</span>
                      {m.cold_chain_required && <Snowflake className="h-3.5 w-3.5 text-sky-300" />}
                    </div>
                    <p className="text-[10px] text-slate-400">{m.category}</p>
                  </td>
                  {snapshot.facilities.map((f) => {
                    const p = snapshot.predictions.find((x) => x.facility_id === f.id && x.medicine_id === m.id);
                    if (!p) return <td key={f.id} className="py-2.5 px-3 text-right text-slate-500">—</td>;
                    return (
                      <td key={f.id} className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectPrediction(p)}
                          className={`inline-flex flex-col items-end rounded-lg px-2 py-1 border transition hover:scale-[1.03] ${
                            p.status === "critical"
                              ? "border-rose-400/35 bg-rose-500/15 text-rose-200"
                              : p.stranded_expiry_units > 0
                              ? "border-amber-400/35 bg-amber-500/15 text-amber-200"
                              : "border-slate-700/80 bg-slate-900/60 text-slate-100"
                          }`}
                        >
                          <span className="font-mono font-bold">{p.current_stock} u</span>
                          <span className="font-mono text-[10px] opacity-80">{p.days_to_stockout}d</span>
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

      {/* Detailed FEFO Batch Ledger */}
      <div className="glass-panel rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search medicine or facility..."
              className="w-full min-h-[40px] rounded-xl bg-slate-950/80 border border-slate-700 pl-9 pr-3 text-xs text-white"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={facilityFilter}
              onChange={(e) => setFacilityFilter(e.target.value)}
              className="min-h-[40px] rounded-xl bg-slate-950/80 border border-slate-700 px-3 text-xs text-white"
            >
              <option value="all">All Facilities</option>
              {snapshot.facilities.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.code} — {f.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-[40px] rounded-xl bg-slate-950/80 border border-slate-700 px-3 text-xs text-white"
            >
              <option value="all">All Statuses</option>
              <option value="critical">Critical Stockout Risk</option>
              <option value="expiring">Near-Expiry / Stranded</option>
              <option value="healthy">Healthy Buffer</option>
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-8 text-center">
            <p className="text-sm font-semibold text-white">No inventory rows match your filters</p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setFacilityFilter("all");
                setStatusFilter("all");
              }}
              className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/20 border border-sky-400/35 text-xs font-semibold text-sky-200"
            >
              <X className="h-3.5 w-3.5" /> Clear Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-sky-400/15 text-slate-400">
                  <th className="py-2 pr-3">Medicine</th>
                  <th className="py-2 pr-3">Facility</th>
                  <th className="py-2 pr-3 text-right">Stock</th>
                  <th className="py-2 pr-3 text-right">Burn/Day</th>
                  <th className="py-2 pr-3 text-right">Runway</th>
                  <th className="py-2 pr-3">Earliest Expiry</th>
                  <th className="py-2 pr-3 text-right">Stranded Risk</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filtered.map((p) => (
                  <tr key={`${p.facility_id}-${p.medicine_id}`} className="hover:bg-white/[0.03]">
                    <td className="py-2.5 pr-3 font-semibold text-white">{p.medicine_name}</td>
                    <td className="py-2.5 pr-3 text-slate-300 font-mono">{p.facility_code}</td>
                    <td className="py-2.5 pr-3 text-right font-mono font-bold text-white">{p.current_stock} u</td>
                    <td className="py-2.5 pr-3 text-right font-mono text-slate-300">{p.daily_burn_rate}/d</td>
                    <td className={`py-2.5 pr-3 text-right font-mono font-semibold ${p.status === "critical" ? "text-rose-300" : "text-emerald-300"}`}>
                      {p.days_to_stockout}d
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-300">{p.earliest_expiry_date}</td>
                    <td className="py-2.5 pr-3 text-right font-mono text-amber-300">
                      {p.stranded_expiry_units > 0 ? `${p.stranded_expiry_units} u` : "0 u"}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onInspectPrediction(p)}
                        className="px-2.5 py-1 rounded-lg border border-sky-400/25 bg-sky-500/10 hover:bg-sky-500/25 text-sky-200 font-semibold"
                      >
                        FEFO Lots ({p.batches.length})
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
  );
}
