import { memo } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "@phosphor-icons/react";
import type { NavTab } from "../types/supply";
import { cx } from "../utils/cx";
import { useModalA11y } from "../utils/useModalA11y";

export interface NavItemSpec {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ size?: number; weight?: "regular" | "light"; className?: string }>;
}

interface MobileNavSheetProps {
  open: boolean;
  items: NavItemSpec[];
  activeTab: NavTab;
  getBadge: (id: NavTab) => number;
  onSelect: (tab: NavTab) => void;
  onClose: () => void;
}

export const MobileNavSheet = memo(function MobileNavSheet({
  open,
  items,
  activeTab,
  getBadge,
  onSelect,
  onClose,
}: MobileNavSheetProps) {
  const drawerRef = useModalA11y<HTMLDivElement>(open, onClose);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={drawerRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label="Mobile workspace navigation"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
          className="fixed inset-0 z-50 md:hidden bg-[#090a0e]/92 backdrop-blur-2xl flex flex-col justify-between p-6 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs uppercase tracking-widest text-zinc-400">Project MedSupply</span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close navigation menu"
              className="h-11 w-11 inline-flex items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.05] text-zinc-100"
            >
              <X size={20} weight="light" />
            </button>
          </div>

          <nav aria-label="Mobile navigation" className="space-y-2 my-auto">
            {items.map((item, idx) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              const count = getBadge(item.id);
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.04 * idx, duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    onSelect(item.id);
                    onClose();
                  }}
                  className={cx(
                    "w-full min-h-[48px] flex items-center justify-between px-4 py-3 rounded-2xl text-base font-medium border",
                    active ? "bg-teal-400/12 border-teal-400/35 text-zinc-50" : "bg-white/[0.02] border-white/[0.06] text-zinc-300"
                  )}
                >
                  <span className="inline-flex items-center gap-3">
                    <Icon size={18} weight={active ? "regular" : "light"} className={active ? "text-teal-300" : "text-zinc-400"} />
                    <span>{item.label}</span>
                  </span>
                  {count > 0 && (
                    <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-white/[0.08] text-zinc-200">{count}</span>
                  )}
                </motion.button>
              );
            })}
          </nav>

          <p className="text-xs font-mono text-zinc-400 text-center">Predict • Plan • Prevent — FEFO + SciPy HiGHS LP</p>
        </motion.div>
      )}
    </AnimatePresence>
  );
});
