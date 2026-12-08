"use client";

import * as React from "react";
import { AnimatePresence, motion, type Transition } from "motion/react";
import { cx } from "../../../utils/cx";

interface MotionHighlightContextValue {
  activeValue: string | null;
  id: string;
  className?: string;
  transition?: Transition;
}

const MotionHighlightContext = React.createContext<MotionHighlightContextValue | undefined>(undefined);

interface MotionHighlightProps {
  value?: string | null;
  className?: string;
  transition?: Transition;
  children: React.ReactNode;
  mode?: "children";
  controlledItems?: boolean;
}

export function MotionHighlight({
  value = null,
  className,
  transition = { type: "spring", stiffness: 350, damping: 35 },
  children,
}: MotionHighlightProps) {
  const id = React.useId();
  const ctx = React.useMemo(
    () => ({ activeValue: value, id, className, transition }),
    [value, id, className, transition]
  );
  return <MotionHighlightContext.Provider value={ctx}>{children}</MotionHighlightContext.Provider>;
}

interface MotionHighlightItemProps {
  value: string;
  children: React.ReactElement<{ className?: string; children?: React.ReactNode }>;
  className?: string;
  asChild?: boolean;
}

export function MotionHighlightItem({ value, children, className }: MotionHighlightItemProps) {
  const ctx = React.useContext(MotionHighlightContext);
  if (!ctx || !React.isValidElement(children)) return children;

  const isActive = ctx.activeValue === value;
  return React.cloneElement(
    children,
    {
      className: cx("relative", children.props.className),
      "data-active": isActive ? "true" : "false",
    } as Record<string, unknown>,
    <>
      <AnimatePresence initial={false}>
        {isActive && (
          <motion.span
            layoutId={`transition-background-${ctx.id}`}
            data-slot="motion-highlight"
            aria-hidden="true"
            className={cx("absolute inset-0 bg-muted z-0 pointer-events-none", ctx.className)}
            transition={ctx.transition}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
        )}
      </AnimatePresence>
      <span className={cx("relative z-[1] inline-flex items-center gap-1.5", className)}>
        {children.props.children}
      </span>
    </>
  );
}
