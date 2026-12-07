import { AnimatePresence, motion } from "motion/react";
import { CheckCircle, Info, X } from "@phosphor-icons/react";

interface ToastBannerProps {
  message: string | null;
  tone?: "success" | "info";
  onDismiss: () => void;
}

export function ToastBanner({ message, tone = "success", onDismiss }: ToastBannerProps) {
  return (
    <AnimatePresence>
      {message && (
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.96 }}
          transition={{ type: "spring", stiffness: 280, damping: 26 }}
          className="fixed bottom-5 right-5 z-50 max-w-md liquid-island rounded-2xl px-4 py-3 flex items-center gap-3"
          role="status"
          aria-live="polite"
        >
          {tone === "success" ? (
            <CheckCircle size={18} weight="light" className="shrink-0 text-emerald-400" />
          ) : (
            <Info size={18} weight="light" className="shrink-0 text-teal-300" />
          )}
          <p className="text-xs sm:text-sm font-medium text-zinc-100 flex-1">{message}</p>
          <button
            type="button"
            onClick={onDismiss}
            className="p-1 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.08]"
            aria-label="Dismiss notification"
          >
            <X size={15} weight="light" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
