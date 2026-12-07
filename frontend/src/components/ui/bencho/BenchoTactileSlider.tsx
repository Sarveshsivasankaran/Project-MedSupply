import { useEffect, useRef, useState } from "react";
import { playBenchoTick } from "./sound";

interface BenchoTactileSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  soundEnabled?: boolean;
  onChange: (value: number) => void;
}

/**
 * Bencho frame-rate-independent damped spring scrub slider (`dt` in 60ths of a second).
 */
export function BenchoTactileSlider({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = "",
  soundEnabled = false,
  onChange,
}: BenchoTactileSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [visualPct, setVisualPct] = useState(((value - min) / Math.max(1, max - min)) * 100);
  const targetPct = ((value - min) / Math.max(1, max - min)) * 100;
  const velRef = useRef(0);
  const curRef = useRef(visualPct);

  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      curRef.current = targetPct;
      setVisualPct(targetPct);
      return;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(2.5, (now - last) / 16.6667);
      last = now;
      const force = (targetPct - curRef.current) * 0.22;
      velRef.current = (velRef.current + force * dt) * Math.pow(0.72, dt);
      curRef.current += velRef.current * dt;
      if (Math.abs(targetPct - curRef.current) < 0.05 && Math.abs(velRef.current) < 0.05) {
        curRef.current = targetPct;
        velRef.current = 0;
        setVisualPct(targetPct);
        return;
      }
      setVisualPct(curRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [targetPct]);

  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const raw = min + ratio * (max - min);
    const snapped = Math.round(raw / step) * step;
    if (snapped !== value) {
      playBenchoTick(soundEnabled, 520 + ratio * 240);
      onChange(snapped);
    }
  };

  return (
    <div className="space-y-2 select-none">
      <div className="flex items-center justify-between text-xs">
        <span className="text-zinc-300 font-medium">{label}</span>
        <span className="font-mono font-semibold text-teal-300">
          +{value}
          {suffix}
        </span>
      </div>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowUp") onChange(Math.min(max, value + step));
          if (e.key === "ArrowLeft" || e.key === "ArrowDown") onChange(Math.max(min, value - step));
        }}
        onPointerDown={(e) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) updateFromClientX(e.clientX);
        }}
        className="relative h-8 rounded-xl bg-[#0b0d13] border border-white/[0.08] overflow-hidden cursor-ew-resize flex items-center px-1"
      >
        <div
          className="h-6 rounded-lg bg-teal-400/20 border-r-2 border-teal-400 transition-colors"
          style={{ width: `${Math.max(4, visualPct)}%` }}
        />
        <span className="pointer-events-none absolute right-2.5 font-mono text-[10px] text-zinc-500">
          drag
        </span>
      </div>
    </div>
  );
}
