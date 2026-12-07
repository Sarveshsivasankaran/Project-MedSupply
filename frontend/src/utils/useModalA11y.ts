import { useEffect, useRef } from "react";

/**
 * Shared WCAG 2.1 AA modal/drawer accessibility hook:
 * - Closes on Escape key without losing saved trigger across parent re-renders
 * - Moves initial focus inside dialog container when opened
 * - Restores focus cleanly back to triggering element when closed
 */
export function useModalA11y<T extends HTMLElement>(isOpen: boolean, onClose: () => void) {
  const containerRef = useRef<T | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousFocusRef.current = trigger;

    const timer = window.setTimeout(() => {
      if (containerRef.current && !containerRef.current.contains(document.activeElement)) {
        containerRef.current.focus();
      }
    }, 20);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
      const restoreTarget = previousFocusRef.current;
      previousFocusRef.current = null;
      window.requestAnimationFrame(() => {
        if (restoreTarget && document.body.contains(restoreTarget)) {
          restoreTarget.focus();
        } else {
          document.getElementById("main-content")?.focus();
        }
      });
    };
  }, [isOpen]);

  return containerRef;
}
