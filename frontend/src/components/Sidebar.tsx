import { motion } from "framer-motion";
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  FileText,
  LayoutDashboard,
  PackageCheck,
  Settings,
  ShoppingCart,
  X,
} from "lucide-react";
import type { NavTab } from "../types/supply";

interface SidebarProps {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  badges: {
    predictions: number;
    redistribution: number;
    procurement: number;
  };
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "inventory", label: "Inventory", icon: PackageCheck },
  { id: "predictions", label: "Predictions", icon: BarChart3 },
  { id: "redistribution", label: "Redistribution", icon: ArrowLeftRight },
  { id: "procurement", label: "Procurement", icon: ShoppingCart },
  { id: "reports", label: "Reports", icon: FileText },
  { id: "settings", label: "Settings", icon: Settings },
];

export function Sidebar({ activeTab, onSelect, mobileOpen, onCloseMobile, badges }: SidebarProps) {
  const getBadge = (id: NavTab): number => {
    if (id === "predictions") return badges.predictions;
    if (id === "redistribution") return badges.redistribution;
    if (id === "procurement") return badges.procurement;
    return 0;
  };

  const content = (
    <div className="flex h-full flex-col justify-between bg-[#071127]/95 px-4 py-5 border-r border-sky-400/15">
      <div>
        {/* Brand Header matching mockup */}
        <div className="flex items-center justify-between px-2 pb-6">
          <div className="flex items-center gap-3">
            <div className="relative flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-400">
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3z" className="fill-sky-400/15" />
                <path d="M5 12h3l2-3 4 6 2-3h3" stroke="#38bdf8" strokeWidth="1.8" />
              </svg>
            </div>
            <div>
              <p className="text-[15px] font-bold tracking-tight text-white leading-tight">Project</p>
              <p className="text-[15px] font-bold tracking-tight text-sky-400 leading-tight">MedSupply</p>
              <p className="text-[10px] font-medium tracking-wider uppercase text-slate-400 mt-0.5">
                Predict • Plan • Prevent
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" strokeWidth={1.75} />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="space-y-1.5" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const badgeCount = getBadge(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelect(item.id);
                  onCloseMobile();
                }}
                className={`relative w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  active
                    ? "text-white"
                    : "text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebar-active-pill"
                    transition={{ type: "spring", stiffness: 260, damping: 28 }}
                    className="absolute inset-0 rounded-xl bg-gradient-to-r from-sky-500/25 to-sky-400/10 border border-sky-400/35"
                  />
                )}
                <span className="relative z-10 flex items-center gap-3">
                  <Icon className={`h-4 w-4 ${active ? "text-sky-300" : "text-slate-400"}`} strokeWidth={1.75} />
                  <span>{item.label}</span>
                </span>
                {badgeCount > 0 && (
                  <span
                    className={`relative z-10 font-mono text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                      item.id === "predictions"
                        ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                        : "bg-sky-500/20 text-sky-300 border border-sky-400/30"
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Tagline Card matching mockup */}
      <div className="mt-6 rounded-2xl border border-sky-400/20 bg-gradient-to-b from-sky-500/10 to-slate-900/60 p-4 text-center">
        <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-sky-400/15 border border-sky-400/30 text-sky-300">
          <Activity className="h-5 w-5" strokeWidth={1.75} />
        </div>
        <p className="text-xs font-semibold text-slate-200 leading-snug">Smarter Supply.</p>
        <p className="text-xs font-semibold text-sky-300 leading-snug">Healthier Tomorrow.</p>
        <div className="mt-3 pt-2.5 border-t border-sky-400/15 flex items-center justify-center gap-1.5 text-[11px] text-emerald-300">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          <span>FEFO + LP Active</span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0">{content}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm" onClick={onCloseMobile} />
          <div className="relative z-10 w-72 max-w-[85vw] h-full">{content}</div>
        </div>
      )}
    </>
  );
}
