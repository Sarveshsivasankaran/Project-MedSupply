import { AlertTriangle, ArrowLeftRight, ShoppingBag, Sparkles } from "lucide-react";
import type { AiDecisionBrief, NavTab } from "../types/supply";

interface AiRecommendationsPanelProps {
  briefs: AiDecisionBrief[];
  onTakeAction: (brief: AiDecisionBrief) => void;
  onNavigate: (tab: NavTab) => void;
}

export function AiRecommendationsPanel({ briefs, onTakeAction, onNavigate }: AiRecommendationsPanelProps) {
  const stylesByCategory = {
    stockout: {
      border: "border-rose-400/30 bg-rose-950/20",
      icon: AlertTriangle,
      iconColor: "text-rose-400",
      btn: "bg-rose-500 hover:bg-rose-400 text-white",
      cta: "Take Action",
    },
    redistribution: {
      border: "border-emerald-400/30 bg-emerald-950/20",
      icon: ArrowLeftRight,
      iconColor: "text-emerald-400",
      btn: "bg-emerald-500 hover:bg-emerald-400 text-slate-950",
      cta: "View Plan",
    },
    procurement: {
      border: "border-sky-400/30 bg-sky-950/20",
      icon: ShoppingBag,
      iconColor: "text-sky-400",
      btn: "bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 border border-sky-400/35",
      cta: "Review",
    },
    expiry: {
      border: "border-amber-400/30 bg-amber-950/20",
      icon: AlertTriangle,
      iconColor: "text-amber-400",
      btn: "bg-amber-500 hover:bg-amber-400 text-slate-950",
      cta: "Inspect",
    },
  };

  return (
    <div className="glass-panel rounded-2xl p-4 flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-sky-400" strokeWidth={1.75} />
          <h2 className="text-sm font-bold text-white">AI Recommendations</h2>
        </div>
        <button
          type="button"
          onClick={() => onNavigate("reports")}
          className="text-[11px] font-semibold text-sky-300 hover:text-sky-200"
        >
          Explain All
        </button>
      </div>

      {briefs.length === 0 ? (
        <div className="rounded-xl border border-emerald-400/25 bg-emerald-950/15 p-5 text-center">
          <p className="text-sm font-semibold text-emerald-200">All Supply Risks Mitigated</p>
          <p className="text-xs text-slate-400 mt-1">
            No pending stockout or expiry interventions required under current thresholds.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {briefs.slice(0, 3).map((b) => {
            const cfg = stylesByCategory[b.category];
            const Icon = cfg.icon;
            return (
              <div
                key={b.id}
                className={`rounded-xl border p-3 flex items-center justify-between gap-3 ${cfg.border}`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${cfg.iconColor}`} strokeWidth={1.75} />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">{b.title}</p>
                    <p className="text-[11px] text-slate-300 line-clamp-2 leading-snug mt-0.5">{b.summary}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onTakeAction(b)}
                  className={`shrink-0 min-h-[34px] px-3 py-1.5 rounded-lg text-[11px] font-semibold transition active:scale-[0.97] ${cfg.btn}`}
                >
                  {cfg.cta}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
