import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Info, X } from "lucide-react";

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
          initial={{ opacity: 0, y: 20, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.96 }}
          transition={{ type: "spring", stiffness: 260, damping: 24 }}
          className="fixed bottom-5 right-5 z-50 max-w-md rounded-2xl border border-emerald-400/35 bg-[#091a32]/95 px-4 py-3 shadow-2xl backdrop-blur-md flex items-center gap-3"
          role="status"
          aria-live="polite"
        >
          {tone === "success" ? (
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" strokeWidth={1.75} />
          ) : (
            <Info className="h-5 w-5 shrink-0 text-sky-400" strokeWidth={1.75} />
          )}
          <p className="text-xs sm:text-sm font-medium text-slate-100 flex-1">{message}</p>
          <button
            type="button"
            onClick={onDismiss}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
