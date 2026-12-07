import type { HTMLAttributes } from "react";
import { cx } from "../../../utils/cx";

export type StatusDotTone = "green" | "amber" | "coral" | "teal";

export interface StatusDotProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: StatusDotTone;
  halo?: boolean;
  pulse?: boolean;
}

const HALO_MAP: Record<StatusDotTone, string> = {
  green: "bg-emerald-400/15",
  amber: "bg-amber-400/15",
  coral: "bg-rose-400/15",
  teal: "bg-teal-400/15",
};

const DOT_MAP: Record<StatusDotTone, string> = {
  green: "bg-emerald-400",
  amber: "bg-amber-400",
  coral: "bg-rose-400",
  teal: "bg-teal-400",
};

/** BoardUI StatusDot adapted for Obsidian clinical surfaces */
export function StatusDot({
  tone = "green",
  halo = true,
  pulse = false,
  className,
  ...props
}: StatusDotProps) {
  if (!halo) {
    return (
      <span
        aria-hidden
        className={cx("inline-block size-1.5 shrink-0 rounded-full", DOT_MAP[tone], className)}
        {...props}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cx(
        "relative inline-flex size-3 shrink-0 items-center justify-center rounded-full",
        HALO_MAP[tone],
        className
      )}
      {...props}
    >
      {pulse && (
        <span className={cx("absolute inset-0 rounded-full animate-ping opacity-40", HALO_MAP[tone])} />
      )}
      <span className={cx("relative size-1.5 rounded-full", DOT_MAP[tone])} />
    </span>
  );
}
