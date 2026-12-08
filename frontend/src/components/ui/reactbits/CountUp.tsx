import { useEffect, useRef, useState, type CSSProperties } from "react";

interface CountUpProps {
  to: number;
  from?: number;
  duration?: number;
  className?: string;
  style?: CSSProperties;
  separator?: string;
  prefix?: string;
  suffix?: string;
  decimals?: number;
}

function formatNumber(val: number, decimals: number, separator: string, prefix: string, suffix: string): string {
  const fixed = val.toFixed(decimals);
  const [intPart, decPart] = fixed.split(".");
  const grouped = separator ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, separator) : intPart;
  return `${prefix}${decPart ? `${grouped}.${decPart}` : grouped}${suffix}`;
}

export default function CountUp({
  to,
  from = 0,
  duration = 0.7,
  className = "",
  style,
  separator = "",
  prefix = "",
  suffix = "",
  decimals = 0,
}: CountUpProps) {
  const [current, setCurrent] = useState(to);
  const prevTargetRef = useRef(from);

  useEffect(() => {
    const startVal = prevTargetRef.current;
    prevTargetRef.current = to;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduced || duration <= 0) {
      const raf = window.requestAnimationFrame(() => setCurrent(to));
      return () => window.cancelAnimationFrame(raf);
    }

    const totalMs = Math.max(120, duration * 1000);
    const startTime = performance.now();
    let rafId = 0;

    const frame = (now: number) => {
      const progress = Math.min(1, (now - startTime) / totalMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setCurrent(startVal + (to - startVal) * eased);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(frame);
      }
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [to, duration]);

  return (
    <span className={`tabular-nums ${className}`} style={style}>
      {formatNumber(current, decimals, separator, prefix, suffix)}
    </span>
  );
}
