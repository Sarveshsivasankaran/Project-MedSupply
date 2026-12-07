import { ArrowUpRight } from "@phosphor-icons/react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "../../../utils/cx";

export interface LiquidButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  variant?: "primary" | "ghost" | "danger";
  showArrowPill?: boolean;
}

/**
 * Animate UI liquid tactile button + Leonxlnx/taste-skill Button-in-Button trailing icon architecture
 */
export function LiquidButton({
  children,
  variant = "primary",
  showArrowPill = false,
  className,
  ...props
}: LiquidButtonProps) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        "group relative inline-flex items-center justify-center gap-2.5 overflow-hidden rounded-full font-medium text-xs whitespace-nowrap select-none cursor-pointer",
        "transition-[transform,background-color,border-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] disabled:opacity-50 disabled:cursor-not-allowed",
        showArrowPill ? "pl-4 pr-1.5 py-1.5 min-h-[38px]" : "px-4 py-2 min-h-[38px]",
        variant === "primary" &&
          "bg-teal-400 text-[#090a0e] hover:bg-teal-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]",
        variant === "ghost" &&
          "bg-white/[0.04] text-zinc-200 border border-white/[0.1] hover:bg-white/[0.08] hover:border-white/[0.18]",
        variant === "danger" &&
          "bg-rose-500/15 text-rose-200 border border-rose-400/30 hover:bg-rose-500/25",
        className
      )}
    >
      {/* Subtle sheen sweep */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/20 to-transparent transition-transform duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:translate-x-full"
      />
      <span className="relative z-10">{children}</span>
      {showArrowPill && (
        <span
          className={cx(
            "relative z-10 inline-flex h-6 w-6 items-center justify-center rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:scale-105",
            variant === "primary" ? "bg-[#090a0e]/15 text-[#090a0e]" : "bg-white/[0.08] text-zinc-200"
          )}
        >
          <ArrowUpRight size={13} weight="regular" />
        </span>
      )}
    </button>
  );
}
