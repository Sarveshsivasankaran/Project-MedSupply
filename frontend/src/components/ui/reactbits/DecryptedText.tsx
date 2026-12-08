import { useEffect, useState } from "react";

interface DecryptedTextProps {
  text: string;
  speed?: number;
  animateOn?: "view" | "hover";
  className?: string;
}

const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-";

export default function DecryptedText({
  text,
  speed = 35,
  animateOn = "view",
  className = "",
}: DecryptedTextProps) {
  const [revealedCount, setRevealedCount] = useState(text.length);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduced) {
      const raf = window.requestAnimationFrame(() => setRevealedCount(text.length));
      return () => window.cancelAnimationFrame(raf);
    }

    let step = 0;
    const rafStart = window.requestAnimationFrame(() => setRevealedCount(0));
    const timer = window.setInterval(() => {
      step += 1;
      setRevealedCount(Math.min(text.length, step));
      setTick((t) => t + 1);
      if (step >= text.length) {
        window.clearInterval(timer);
      }
    }, Math.max(16, speed));

    return () => {
      window.cancelAnimationFrame(rafStart);
      window.clearInterval(timer);
    };
  }, [text, speed]);

  const handleHover = () => {
    if (animateOn === "hover") {
      setRevealedCount(0);
    }
  };

  const rendered = Array.from(text)
    .map((ch, idx) => {
      if (idx < revealedCount || /\s/.test(ch)) return ch;
      return CHARS[(idx * 7 + tick) % CHARS.length];
    })
    .join("");

  return (
    <span className={className} onMouseEnter={handleHover} aria-label={text}>
      <span aria-hidden="true">{rendered}</span>
    </span>
  );
}
