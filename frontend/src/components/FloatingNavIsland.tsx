import { memo, useCallback, useState } from "react";
import {
  ArrowsLeftRight,
  ChartLine,
  Command,
  Gear,
  Heartbeat,
  List,
  Package,
  PlayCircle,
  Plus,
  ShoppingBag,
  SlidersHorizontal,
  SpeakerHigh,
  SpeakerSlash,
  Sparkle,
  X,
} from "@phosphor-icons/react";
import type { NavTab } from "../types/supply";
import { cx } from "../utils/cx";
import { MotionHighlight, MotionHighlightItem } from "./ui/animateui/MotionHighlight";
import { LiquidButton } from "./ui/animateui/LiquidButton";
import { StatusDot } from "./ui/boardui/StatusDot";
import { MobileNavSheet, type NavItemSpec } from "./MobileNavSheet";

interface FloatingNavIslandProps {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
  engineMode: "fastapi" | "local";
  showSimulator: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onToggleSimulator: () => void;
  onOpenCommandPalette: () => void;
  onOpenAdjustModal: () => void;
  onOpenCopilot: () => void;
  badges: {
    predictions: number;
    redistribution: number;
    procurement: number;
  };
}

const NAV_ITEMS: NavItemSpec[] = [
  { id: "dashboard", label: "Overview", icon: Heartbeat },
  { id: "workflow", label: "Workflow", icon: PlayCircle },
  { id: "inventory", label: "Inventory", icon: Package },
  { id: "predictions", label: "Forecasts", icon: ChartLine },
  { id: "redistribution", label: "Redistribute", icon: ArrowsLeftRight },
  { id: "procurement", label: "Procure", icon: ShoppingBag },
  { id: "reports", label: "Intelligence", icon: Sparkle },
  { id: "settings", label: "Thresholds", icon: Gear },
];

export const FloatingNavIsland = memo(function FloatingNavIsland({
  activeTab,
  onSelect,
  engineMode,
  showSimulator,
  soundEnabled,
  onToggleSound,
  onToggleSimulator,
  onOpenCommandPalette,
  onOpenAdjustModal,
  onOpenCopilot,
  badges,
}: FloatingNavIslandProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMobile = useCallback(() => setMobileOpen(false), []);

  const getBadge = useCallback(
    (id: NavTab) => {
      if (id === "predictions") return badges.predictions;
      if (id === "redistribution") return badges.redistribution;
      if (id === "procurement") return badges.procurement;
      return 0;
    },
    [badges.predictions, badges.procurement, badges.redistribution]
  );

  return (
    <>
      <header className="sticky top-3 z-40 px-3 sm:px-6 max-w-[1520px] mx-auto">
        <nav
          aria-label="Primary workspace navigation"
          className="liquid-island rounded-full px-2.5 py-1.5 flex items-center justify-between gap-1.5"
        >
          {/* Brand Mark */}
          <div className="flex items-center gap-2 pl-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onSelect("dashboard")}
              aria-label="Project MedSupply — Go to Overview"
              className="flex items-center gap-2 cursor-pointer group"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-400/12 border border-teal-400/30 text-teal-300 transition-transform duration-200 group-hover:scale-105">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3z" />
                </svg>
              </span>
              <span className="hidden sm:inline-flex flex-col text-left leading-none">
                <span className="text-xs font-semibold tracking-tight text-zinc-100">MedSupply</span>
                <span className="text-[10px] font-mono text-zinc-400 mt-0.5">
                  {engineMode === "fastapi" ? "HiGHS LP" : "Local AI"}
                </span>
              </span>
            </button>
            <StatusDot tone="teal" pulse className="hidden 2xl:inline-flex" title="Optimization Engine Active" />
          </div>

          {/* Unified Responsive MotionHighlight Navigation Pills (Tablet + Desktop) */}
          <div className="hidden md:flex items-center min-w-0 overflow-x-auto">
            <MotionHighlight
              mode="children"
              controlledItems
              value={activeTab}
              className="rounded-full bg-white/[0.08] border border-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
            >
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                const count = getBadge(item.id);
                return (
                  <MotionHighlightItem key={item.id} value={item.id} asChild>
                    <button
                      type="button"
                      aria-current={active ? "page" : undefined}
                      onClick={() => onSelect(item.id)}
                      className={cx(
                        "relative inline-flex items-center gap-1 2xl:gap-1.5 px-1.5 lg:px-2 2xl:px-3 py-1.5 rounded-full text-[11px] 2xl:text-xs font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0",
                        active ? "text-zinc-50" : "text-zinc-400 hover:text-zinc-200"
                      )}
                    >
                      <Icon size={14} weight={active ? "regular" : "light"} className={cx("hidden xl:inline-flex", active ? "text-teal-300" : "")} />
                      <span>{item.label}</span>
                      {count > 0 && (
                        <span
                          className={cx(
                            "hidden xl:inline-flex font-mono text-[10px] px-1.5 py-0.2 rounded-full",
                            item.id === "predictions"
                              ? "bg-rose-400/15 text-rose-300"
                              : "bg-teal-400/15 text-teal-300"
                          )}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  </MotionHighlightItem>
                );
              })}
            </MotionHighlight>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              aria-label="Open Command Palette (Ctrl+K)"
              className="hidden 2xl:inline-flex items-center gap-1 h-8 px-2 rounded-full bg-white/[0.04] border border-white/[0.08] text-[11px] font-mono text-zinc-300 hover:bg-white/[0.08] tactile-btn cursor-pointer"
              title="Open Command Palette (Ctrl+K)"
            >
              <Command size={12} weight="light" />
              <span className="hidden 2xl:inline">K</span>
            </button>

            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundEnabled ? "Mute tactile audio" : "Enable tactile audio"}
              title="Bencho tactile audio feedback"
              className={cx(
                "hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors tactile-btn cursor-pointer",
                soundEnabled
                  ? "bg-teal-400/15 border-teal-400/30 text-teal-300"
                  : "bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-zinc-200"
              )}
            >
              {soundEnabled ? <SpeakerHigh size={14} weight="light" /> : <SpeakerSlash size={14} weight="light" />}
            </button>

            <button
              type="button"
              onClick={onOpenCopilot}
              aria-label="Open Shadow-Qwen AI Supply Copilot"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-xs font-medium border border-teal-400/30 bg-teal-400/12 text-teal-200 hover:bg-teal-400/20 tactile-btn cursor-pointer whitespace-nowrap"
              title="Open Shadow-Qwen AI Supply Copilot"
            >
              <Sparkle size={13} weight="light" aria-hidden="true" />
              <span className="hidden sm:inline">Ask AI</span>
            </button>

            <button
              type="button"
              onClick={onToggleSimulator}
              aria-label={showSimulator ? "Hide What-If simulator" : "Show What-If simulator"}
              aria-pressed={showSimulator}
              className={cx(
                "inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-xs font-medium border tactile-btn cursor-pointer whitespace-nowrap",
                showSimulator
                  ? "bg-amber-400/15 border-amber-400/35 text-amber-200"
                  : "bg-white/[0.04] border-white/[0.08] text-zinc-200 hover:bg-white/[0.08]"
              )}
            >
              <SlidersHorizontal size={13} weight="light" aria-hidden="true" />
              <span className="hidden sm:inline">What-If</span>
            </button>

            <LiquidButton variant="primary" onClick={onOpenAdjustModal} aria-label="Log stock adjustment or CSV data" className="min-h-[32px] h-8 px-3">
              <span className="inline-flex items-center gap-1">
                <Plus size={12} weight="bold" aria-hidden="true" />
                <span className="hidden sm:inline">Log Stock</span>
              </span>
            </LiquidButton>

            {/* Mobile Hamburger Morph */}
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
              className="md:hidden inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.1] bg-white/[0.04] text-zinc-100"
            >
              {mobileOpen ? <X size={18} weight="light" /> : <List size={18} weight="light" />}
            </button>
          </div>
        </nav>
      </header>

      <MobileNavSheet
        open={mobileOpen}
        items={NAV_ITEMS}
        activeTab={activeTab}
        getBadge={getBadge}
        onSelect={onSelect}
        onClose={closeMobile}
      />
    </>
  );
});
