import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ToggleButton as AriaToggleButton,
  ToggleButtonGroup as AriaToggleButtonGroup,
  type ToggleButtonGroupProps as AriaToggleButtonGroupProps,
  type ToggleButtonProps as AriaToggleButtonProps,
} from "react-aria-components";
import { cx } from "../../../utils/cx";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface SegmentedControlProps
  extends Omit<AriaToggleButtonGroupProps, "selectionMode" | "disallowEmptySelection"> {
  children?: ReactNode;
}

type Thumb = { left: number; top: number; width: number; height: number };

/** BoardUI React-Aria SegmentedControl with ResizeObserver sliding pill */
export function SegmentedControl({ className, children, ...props }: SegmentedControlProps) {
  const innerRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<Thumb | null>(null);

  useIsomorphicLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const measure = () => {
      const selected = el.querySelector<HTMLElement>("[data-selected]");
      if (selected) {
        setThumb({
          left: selected.offsetLeft,
          top: selected.offsetTop,
          width: selected.offsetWidth,
          height: selected.offsetHeight,
        });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const observeItems = () => el.querySelectorAll("button").forEach((item) => ro.observe(item));
    observeItems();
    const mo = new MutationObserver(() => {
      observeItems();
      measure();
    });
    mo.observe(el, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
      attributeFilter: ["data-selected"],
    });
    return () => {
      mo.disconnect();
      ro.disconnect();
    };
  }, []);

  return (
    <AriaToggleButtonGroup
      ref={innerRef}
      selectionMode="single"
      disallowEmptySelection
      {...props}
      className={(state) =>
        cx(
          "relative inline-flex items-center gap-0.5 rounded-xl bg-[#0b0d13] border border-white/[0.08] p-1",
          typeof className === "function" ? className(state) : className
        )
      }
    >
      {thumb && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-0 top-0 rounded-lg bg-[#1c212d] border border-white/[0.1] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-[transform,width,height] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]"
          style={{
            transform: `translate(${thumb.left}px, ${thumb.top}px)`,
            width: thumb.width,
            height: thumb.height,
          }}
        />
      )}
      {children}
    </AriaToggleButtonGroup>
  );
}

export interface SegmentedControlItemProps extends Omit<AriaToggleButtonProps, "children"> {
  children?: ReactNode;
}

export function SegmentedControlItem({ className, children, ...props }: SegmentedControlItemProps) {
  return (
    <AriaToggleButton
      {...props}
      className={(state) =>
        cx(
          "relative z-10 inline-flex min-h-[34px] cursor-pointer items-center justify-center rounded-lg px-3 py-1 text-xs font-medium whitespace-nowrap select-none",
          "transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-teal-400",
          state.isSelected ? "text-zinc-50" : "text-zinc-400 hover:text-zinc-200",
          state.isDisabled && "cursor-not-allowed opacity-50",
          typeof className === "function" ? className(state) : className
        )
      }
    >
      {children}
    </AriaToggleButton>
  );
}
