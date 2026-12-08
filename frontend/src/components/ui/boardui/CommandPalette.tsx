import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowsLeftRight, ChartLineDown, MagnifyingGlass, Package, X } from "@phosphor-icons/react";
import type { DashboardSnapshot, NavTab, StockoutPrediction, TransferProposal } from "../../../types/supply";
import { useModalA11y } from "../../../utils/useModalA11y";

interface CommandPaletteProps {
  open: boolean;
  snapshot: DashboardSnapshot;
  onClose: () => void;
  onNavigate: (tab: NavTab) => void;
  onSelectTransfer: (t: TransferProposal) => void;
  onSelectPrediction: (p: StockoutPrediction) => void;
}

const NAV_COMMANDS: Array<{ id: NavTab; label: string; kind: string }> = [
  { id: "dashboard", label: "Overview Command Center", kind: "View" },
  { id: "workflow", label: "Live Workflow & Data Induction", kind: "View" },
  { id: "inventory", label: "FEFO Cross-Facility Inventory", kind: "View" },
  { id: "predictions", label: "Predictive Stockout Forecasts", kind: "View" },
  { id: "redistribution", label: "LP Transfer Optimizer", kind: "View" },
  { id: "procurement", label: "EOQ & ROP Procurement", kind: "View" },
  { id: "reports", label: "AI Intelligence & Audit Log", kind: "View" },
  { id: "settings", label: "Safety Buffer & Thresholds", kind: "View" },
];

/** BoardUI-inspired Command Palette (Cmd+K / Ctrl+K) */
export function CommandPalette({
  open,
  snapshot,
  onClose,
  onNavigate,
  onSelectTransfer,
  onSelectPrediction,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const handleClose = useCallback(() => {
    setQuery("");
    onClose();
  }, [onClose]);

  const dialogRef = useModalA11y<HTMLDivElement>(open, handleClose);

  useEffect(() => {
    if (!open) return;
    const id = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filteredNav = NAV_COMMANDS.filter((n) => !q || n.label.toLowerCase().includes(q));
    const filteredTransfers = snapshot.transfers
      .filter((t) => !q || t.medicine_name.toLowerCase().includes(q) || t.id.toLowerCase().includes(q) || t.to_facility_code.toLowerCase().includes(q))
      .slice(0, 4);
    const filteredPreds = snapshot.predictions
      .filter((p) => !q || p.medicine_name.toLowerCase().includes(q) || p.facility_code.toLowerCase().includes(q))
      .slice(0, 5);
    return { filteredNav, filteredTransfers, filteredPreds };
  }, [query, snapshot]);

  if (!open) return null;

  const hasMatches =
    results.filteredNav.length > 0 || results.filteredTransfers.length > 0 || results.filteredPreds.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4">
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={handleClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="relative z-10 w-full max-w-xl bezel-outer shadow-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
      >
        <div className="bezel-core overflow-hidden">
          <div className="flex items-center gap-3 px-4 py-3 border-b border-white/[0.07]">
            <MagnifyingGlass size={16} weight="light" className="text-zinc-400 shrink-0" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search facilities, medicines, transfers, or views"
              placeholder="Jump to facility, medicine, transfer proposal, or view..."
              className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70 rounded-md px-1"
            />
            <button
              type="button"
              onClick={handleClose}
              className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 cursor-pointer"
              aria-label="Close command palette"
            >
              <X size={15} weight="light" aria-hidden="true" />
            </button>
          </div>

          <div className="max-h-[55vh] overflow-y-auto p-2 space-y-3">
            {results.filteredNav.length > 0 && (
              <div>
                <p className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-zinc-400">Navigation</p>
                {results.filteredNav.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      onNavigate(n.id);
                      handleClose();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-zinc-200 hover:bg-white/[0.06] text-left cursor-pointer"
                  >
                    <span>{n.label}</span>
                    <span className="font-mono text-[10px] text-zinc-400">{n.kind}</span>
                  </button>
                ))}
              </div>
            )}

            {results.filteredTransfers.length > 0 && (
              <div>
                <p className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                  Redistribution Proposals
                </p>
                {results.filteredTransfers.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      onSelectTransfer(t);
                      handleClose();
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs text-zinc-200 hover:bg-white/[0.06] text-left cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <ArrowsLeftRight size={14} weight="light" className="text-teal-400 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {t.from_facility_code} → {t.to_facility_code}: {t.units}u {t.medicine_name.split("(")[0].trim()}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-teal-300 shrink-0">{t.status}</span>
                  </button>
                ))}
              </div>
            )}

            {results.filteredPreds.length > 0 && (
              <div>
                <p className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                  Facility Inventory Lots
                </p>
                {results.filteredPreds.map((p) => (
                  <button
                    key={`${p.facility_id}-${p.medicine_id}`}
                    type="button"
                    onClick={() => {
                      onSelectPrediction(p);
                      handleClose();
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs text-zinc-200 hover:bg-white/[0.06] text-left cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      {p.status === "critical" ? (
                        <ChartLineDown size={14} weight="light" className="text-rose-400 shrink-0" aria-hidden="true" />
                      ) : (
                        <Package size={14} weight="light" className="text-zinc-400 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">
                        {p.facility_code} • {p.medicine_name}
                      </span>
                    </span>
                    <span className="font-mono text-[11px] text-zinc-300 shrink-0">
                      {p.current_stock}u ({p.days_to_stockout}d)
                    </span>
                  </button>
                ))}
              </div>
            )}

            {!hasMatches && (
              <p className="px-3 py-6 text-center text-xs text-zinc-400">
                No matching views, transfers, or inventory lots for &ldquo;{query.trim()}&rdquo;.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
