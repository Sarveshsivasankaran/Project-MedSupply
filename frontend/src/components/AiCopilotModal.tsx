import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight, Check, Copy, Cpu, PaperPlaneRight, Sparkle, X } from "@phosphor-icons/react";
import { askAiCopilot } from "../engine/apiClient";
import type { AiHealthStatus, AiInferenceMode, AiSuggestedAction, DashboardSnapshot, NavTab } from "../types/supply";
import { useModalA11y } from "../utils/useModalA11y";
import { ThinkingLoader } from "./ui/affectui/ThinkingLoader";
import { LiquidButton } from "./ui/animateui/LiquidButton";
import { StatusDot } from "./ui/boardui/StatusDot";

interface CopilotTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode?: AiInferenceMode;
  model?: string;
  fallbackReason?: string | null;
  suggestedActions?: AiSuggestedAction[];
}

interface AiCopilotModalProps {
  open: boolean;
  snapshot: DashboardSnapshot;
  aiHealth: AiHealthStatus | null;
  activeTab: NavTab;
  initialPrompt?: string | null;
  onConsumeInitialPrompt?: () => void;
  onExecuteAction?: (action: AiSuggestedAction) => Promise<void> | void;
  onClose: () => void;
}

export function AiCopilotModal({
  open,
  snapshot,
  aiHealth,
  activeTab,
  initialPrompt,
  onConsumeInitialPrompt,
  onExecuteAction,
  onClose,
}: AiCopilotModalProps) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<CopilotTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [executedActions, setExecutedActions] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const dialogRef = useModalA11y<HTMLElement>(open, onClose);

  const quickPrompts = useMemo(() => {
    const topCrit = snapshot.predictions.find((p) => p.status === "critical") ?? snapshot.predictions[0];
    const topTarget = topCrit
      ? `${topCrit.facility_code} (${topCrit.medicine_name.split("(")[0].trim()})`
      : "critical wards";
    return [
      `Why is ${topTarget} at risk and what transfer resolves it?`,
      "Draft an executive transfer & replenishment memo for leadership",
      "Which expiring batches carry the highest Domino Contagion risk?",
      "Summarize our Consolidated VRP routes and 99% SLA procurement POs",
    ];
  }, [snapshot]);

  const submitQuestion = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || loading) return;
    const priorHistory = turns.slice(-6).map((t) => ({ role: t.role, content: t.content }));
    const userTurn: CopilotTurn = { id: `u-${Date.now()}`, role: "user", content: trimmed };
    setTurns((prev) => [...prev, userTurn]);
    setQuestion("");
    setLoading(true);
    try {
      const res = await askAiCopilot(trimmed, snapshot, {
        activeTab,
        history: priorHistory,
      });
      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: res.answer,
          mode: res.mode,
          model: res.model,
          fallbackReason: res.fallback_reason,
          suggestedActions: res.suggested_actions ?? [],
        },
      ]);
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: err instanceof Error ? err.message : "Failed to query AI Copilot.",
          mode: "grounded-fallback",
          model: aiHealth?.ai_model ?? "shadow-qwen",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && initialPrompt) {
      void submitQuestion(initialPrompt);
      onConsumeInitialPrompt?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPrompt]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [turns, loading]);

  const copyTurn = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            aria-hidden="true"
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />
          <motion.aside
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="ai-copilot-title"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 290, damping: 32 }}
            className="relative z-10 w-full max-w-xl bg-[#0d0f15] border-l border-white/[0.1] p-5 flex flex-col justify-between h-full focus:outline-none"
          >
            {/* Header */}
            <div className="pb-4 border-b border-white/[0.08] flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Sparkle size={16} weight="fill" className="text-teal-300" aria-hidden="true" />
                  <h2 id="ai-copilot-title" className="text-base font-semibold text-zinc-100">
                    Shadow-Qwen Clinical Supply Copilot
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-400/10 border border-teal-400/25 text-teal-300">
                    <StatusDot tone={aiHealth?.ai_configured ? "teal" : "amber"} />
                    {aiHealth?.ai_model ?? "shadow-qwen"}
                  </span>
                  <span className="text-zinc-400">
                    Grounded in {snapshot.facilities.length} facilities • Day {snapshot.workflow_metrics.current_day} • Context: {activeTab}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close AI Copilot"
                className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
              >
                <X size={18} weight="light" />
              </button>
            </div>

            {/* Conversation Stream */}
            <div ref={scrollRef} aria-live="polite" className="flex-1 overflow-y-auto py-4 space-y-3 pr-1">
              {turns.length === 0 ? (
                <div className="bezel-outer">
                  <div className="bezel-core p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-medium text-zinc-200">
                      <Cpu size={15} weight="light" className="text-teal-300" />
                      <span>Telemetry-Grounded Reasoning Engine</span>
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Every answer is anchored in live Holt-Winters forecasts, 200-path Monte Carlo FEFO quantiles,
                      Domino Contagion scores, SciPy HiGHS transfers, and dual-variance EOQ orders—with automatic offline deterministic fallback if your tailnet is disconnected.
                    </p>
                    <div className="grid grid-cols-1 gap-2 pt-1">
                      {quickPrompts.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => void submitQuestion(p)}
                          className="text-left rounded-xl border border-white/[0.07] bg-[#0b0d13] hover:border-teal-400/35 px-3 py-2.5 text-xs text-zinc-200 transition-colors cursor-pointer"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {turns.map((turn) => (
                    <div
                      key={turn.id}
                      className={
                        turn.role === "user"
                          ? "ml-8 rounded-2xl border border-teal-400/25 bg-teal-400/10 px-4 py-3 text-xs text-zinc-100"
                          : "bezel-outer"
                      }
                    >
                      {turn.role === "user" ? (
                        <p className="leading-relaxed">{turn.content}</p>
                      ) : (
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
                              onClick={() => copyTurn(turn.id, turn.content)}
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
                          {onExecuteAction && turn.suggestedActions && turn.suggestedActions.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {turn.suggestedActions.map((act) => {
                                const actionKey = `${turn.id}-${act.action_type}-${act.target_id}`;
                                const done = Boolean(executedActions[actionKey]);
                                return (
                                  <button
                                    key={actionKey}
                                    type="button"
                                    disabled={done}
                                    onClick={async () => {
                                      setExecutedActions((prev) => ({ ...prev, [actionKey]: true }));
                                      await onExecuteAction(act);
                                    }}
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
                            <p className="text-[10px] font-mono text-zinc-400 border-t border-white/[0.06] pt-2">
                              Offline fallback active ({turn.fallbackReason})
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {loading && (
                    <div className="bezel-outer">
                      <div className="bezel-core p-4">
                        <ThinkingLoader
                          phases={["Packing Live Telemetry", "Querying Shadow-Qwen", "Verifying Quantitative Facts"]}
                          done={false}
                          size="sm"
                        />
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Quick follow-up chips + Input */}
            <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
              {turns.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {quickPrompts.slice(0, 3).map((p) => (
                    <button
                      key={p}
                      type="button"
                      disabled={loading}
                      onClick={() => void submitQuestion(p)}
                      className="shrink-0 px-2.5 py-1 rounded-full border border-white/[0.08] bg-[#141720] hover:border-teal-400/35 text-[11px] text-zinc-300 cursor-pointer"
                    >
                      {p.length > 44 ? `${p.slice(0, 42)}…` : p}
                    </button>
                  ))}
                </div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitQuestion(question);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about shortages, FEFO batches, VRP transfers, or leadership memos..."
                  aria-label="Ask Shadow-Qwen Supply Copilot"
                  className="flex-1 h-10 rounded-full bg-[#141720] border border-white/[0.1] px-4 text-xs text-zinc-100 placeholder:text-zinc-400 focus:border-teal-400/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70"
                />
                <LiquidButton
                  type="submit"
                  variant="primary"
                  disabled={loading || !question.trim()}
                  className="h-10 min-h-[40px] px-4 shrink-0"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <PaperPlaneRight size={14} weight="light" /> Ask
                  </span>
                </LiquidButton>
              </form>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
