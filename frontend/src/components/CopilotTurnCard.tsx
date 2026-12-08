import { memo } from "react";
import { ArrowUpRight, Check, Copy } from "@phosphor-icons/react";
import type { AiInferenceMode, AiSuggestedAction } from "../types/supply";

export interface CopilotTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode?: AiInferenceMode;
  model?: string;
  fallbackReason?: string | null;
  suggestedActions?: AiSuggestedAction[];
}

interface CopilotTurnCardProps {
  turn: CopilotTurn;
  copiedId: string | null;
  executedActions: Record<string, boolean>;
  onCopy: (id: string, text: string) => void;
  onExecute: (actionKey: string, act: AiSuggestedAction) => Promise<void>;
}

export const CopilotTurnCard = memo(function CopilotTurnCard({
  turn,
  copiedId,
  executedActions,
  onCopy,
  onExecute,
}: CopilotTurnCardProps) {
  if (turn.role === "user") {
    return (
      <div className="ml-8 rounded-2xl border border-teal-400/25 bg-teal-400/10 px-4 py-3 text-xs text-zinc-100">
        <p className="leading-relaxed">{turn.content}</p>
      </div>
    );
  }

  return (
    <div className="bezel-outer">
      <div className="bezel-core p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
          <span
            className={
              turn.mode === "shadow-qwen"
                ? "px-2 py-0.5 rounded-full bg-teal-400/15 text-teal-300 border border-teal-400/30"
                : "px-2 py-0.5 rounded-full bg-amber-400/12 text-amber-200 border border-amber-400/25"
            }
          >
            {turn.mode === "shadow-qwen" ? `LIVE • ${turn.model}` : `FALLBACK • ${turn.model}`}
          </span>
          <button
            type="button"
            onClick={() => onCopy(turn.id, turn.content)}
            className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            {copiedId === turn.id ? (
              <>
                <Check size={12} weight="bold" className="text-emerald-300" /> Copied
              </>
            ) : (
              <>
                <Copy size={12} weight="light" /> Copy
              </>
            )}
          </button>
        </div>
        <p className="text-xs text-zinc-200 whitespace-pre-line leading-relaxed">{turn.content}</p>
        {turn.suggestedActions && turn.suggestedActions.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {turn.suggestedActions.map((act) => {
              const actionKey = `${turn.id}-${act.action_type}-${act.target_id}`;
              const done = Boolean(executedActions[actionKey]);
              return (
                <button
                  key={actionKey}
                  type="button"
                  disabled={done}
                  onClick={() => void onExecute(actionKey, act)}
                  className={
                    done
                      ? "inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-medium text-emerald-200"
                      : "inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-teal-400/12 border border-teal-400/35 hover:bg-teal-400/22 text-[11px] font-medium text-teal-200 transition-colors cursor-pointer"
                  }
                >
                  {done ? (
                    <>
                      <Check size={11} weight="bold" /> Executed
                    </>
                  ) : (
                    <>
                      {act.label} <ArrowUpRight size={11} weight="light" />
                    </>
                  )}
                </button>
              );
            })}
          </div>
        )}
        {turn.fallbackReason && turn.mode === "grounded-fallback" && (
          <p className="text-[10px] font-mono text-zinc-400 border-t border-white/[0.06] pt-2">Offline grounded synthesis</p>
        )}
      </div>
    </div>
  );
});
