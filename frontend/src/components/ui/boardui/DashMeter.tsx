import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Meter as AriaMeter, Label } from "react-aria-components";
import { cx } from "../../../utils/cx";

export interface DashMeterProps {
  label: string;
  value: number;
  maxValue?: number;
  valueLabel?: string;
  tone?: "teal" | "emerald" | "amber" | "coral";
  height?: number;
  className?: string;
}

const DASH = 4;
const DASH_GAP = 4;
const POINTER_AWAY = "-9999";

const TONE_FILL: Record<NonNullable<DashMeterProps["tone"]>, string> = {
  teal: "#2dd4bf",
  emerald: "#34d399",
  amber: "#fbbf24",
  coral: "#f87171",
};

/** BoardUI Rising-Dashes Meter (React Aria role="meter" + pointer-reactive dash elevation) */
export function DashMeter({
  label,
  value,
  maxValue = 100,
  valueLabel,
  tone = "teal",
  height = 16,
  className,
}: DashMeterProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [dashCenters, setDashCenters] = useState<number[]>([]);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pct = Math.min(100, Math.max(0, (value / Math.max(1, maxValue)) * 100));

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w < DASH) return;
      const count = Math.max(1, Math.floor((w + DASH_GAP) / (DASH + DASH_GAP)));
      const gap = count > 1 ? (w - count * DASH) / (count - 1) : 0;
      const centers = Array.from({ length: count }, (_, i) => i * (DASH + gap) + DASH / 2);
      setDashCenters(centers);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || dashCenters.length === 0) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    el.style.setProperty("--pointer", `${x}`);
    let best = 0;
    let bestDist = Infinity;
    dashCenters.forEach((c, idx) => {
      const d = Math.abs(c - x);
      if (d < bestDist) {
        bestDist = d;
        best = idx;
      }
    });
    setHoverIdx(best);
  };

  const onPointerLeave = () => {
    ref.current?.style.setProperty("--pointer", POINTER_AWAY);
    setHoverIdx(null);
  };

  const activeCount = pct <= 0 ? 0 : Math.max(1, Math.round((pct / 100) * dashCenters.length));
  const hoverDisplay =
    hoverIdx !== null && dashCenters.length > 0
      ? `${Math.round(((hoverIdx + 1) / dashCenters.length) * maxValue)} / ${maxValue}`
      : valueLabel ?? `${Math.round(pct)}%`;

  return (
    <AriaMeter value={value} maxValue={maxValue} className={cx("w-full space-y-1.5", className)}>
      <div className="flex items-center justify-between text-[11px]">
        <Label className="text-zinc-400 font-medium">{label}</Label>
        <span className="font-mono text-zinc-200 font-medium">{hoverDisplay}</span>
      </div>
      <div
        ref={ref}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        style={{ "--pointer": POINTER_AWAY, height: `${height + 6}px` } as CSSProperties}
        className="relative flex items-end justify-between w-full cursor-crosshair select-none pt-1.5"
      >
        {dashCenters.map((center, idx) => {
          const lit = idx < activeCount;
          return (
            <span
              key={idx}
              style={
                {
                  "--dash": `${center}`,
                  width: `${DASH}px`,
                  height: `${height}px`,
                  backgroundColor: lit ? TONE_FILL[tone] : "rgba(255,255,255,0.1)",
                  transformOrigin: "bottom center",
                  transform:
                    "scaleY(calc(1 + 0.45 * pow(max(0, 1 - abs(var(--pointer) - var(--dash)) / 42), 2)))",
                  transition: "background-color 140ms ease, transform 90ms ease-out",
                } as CSSProperties
              }
              className="rounded-full shrink-0"
            />
          );
        })}
      </div>
    </AriaMeter>
  );
}
