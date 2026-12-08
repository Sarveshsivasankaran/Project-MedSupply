import { useCallback, useEffect, useRef, useState } from "react";
import { playBenchoTick } from "../components/ui/bencho/sound";
import {
  adjustInventory,
  advanceSimulationDays,
  decideProcurement,
  decideTransfer,
  fetchHealthStatus,
  fetchSnapshot,
  induceRealData,
  parseAndInduceText,
  resetScenario,
  updateSimulation,
} from "../engine/apiClient";
import type {
  AiHealthStatus,
  AiSuggestedAction,
  DashboardSnapshot,
  NavTab,
  ScenarioId,
  SimulationConfig,
} from "../types/supply";

import { VALID_NAV_TABS } from "../utils/safeStorage";

interface UseSupplyWorkspaceOptions {
  soundEnabled: boolean;
  onSelectTab: (tab: NavTab) => void;
  onCloseCopilot: () => void;
}

export function useSupplyWorkspace({
  soundEnabled,
  onSelectTab,
  onCloseCopilot,
}: UseSupplyWorkspaceOptions) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [aiHealth, setAiHealth] = useState<AiHealthStatus | null>(null);
  const [engineMode, setEngineMode] = useState<"fastapi" | "local">("local");
  const [computing, setComputing] = useState(true);
  const [autoPlaying, setAutoPlaying] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const simDebounceRef = useRef<number | null>(null);
  const timersRef = useRef<Set<number>>(new Set());
  const requestSeqRef = useRef(0);

  const scheduleTimer = useCallback((fn: () => void, delayMs: number) => {
    const id = window.setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, delayMs);
    timersRef.current.add(id);
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      if (simDebounceRef.current !== null) {
        window.clearTimeout(simDebounceRef.current);
      }
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    };
  }, []);

  const notify = useCallback(
    (msg: string) => {
      setToast(msg);
      scheduleTimer(() => setToast((cur) => (cur === msg ? null : cur)), 4200);
    },
    [scheduleTimer]
  );

  const settleComputing = useCallback(
    (delayMs = 400) => {
      scheduleTimer(() => setComputing(false), delayMs);
    },
    [scheduleTimer]
  );

  useEffect(() => {
    let alive = true;
    fetchSnapshot("challenge")
      .then((res) => {
        if (!alive) return;
        setSnapshot(res.snapshot);
        setEngineMode(res.mode);
      })
      .finally(() => {
        if (alive) settleComputing(500);
      });

    fetchHealthStatus().then((res) => {
      if (!alive || !res) return;
      setAiHealth({
        status: res.status,
        engine: res.engine,
        scenario: res.scenario,
        ai_configured: Boolean(res.ai_configured),
        ai_model: res.ai_model ?? "shadow-qwen",
      });
    });

    return () => {
      alive = false;
    };
  }, [settleComputing]);

  useEffect(() => {
    if (!autoPlaying) return;
    let alive = true;
    let inFlight = false;
    const timer = window.setInterval(async () => {
      if (!alive || inFlight) return;
      inFlight = true;
      try {
        const res = await advanceSimulationDays(1);
        if (!alive) return;
        setSnapshot(res.snapshot);
        setEngineMode(res.mode);
        if (res.snapshot.workflow_metrics.current_day >= 18) {
          setAutoPlaying(false);
          notify("Completed 18-day closed-loop workflow simulation.");
        }
      } finally {
        inFlight = false;
      }
    }, 900);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [autoPlaying, notify]);

  const handleSwitchScenario = useCallback(
    async (scenario: ScenarioId) => {
      const reqId = ++requestSeqRef.current;
      setAutoPlaying(false);
      playBenchoTick(soundEnabled, 740);
      setComputing(true);
      try {
        const res = await fetchSnapshot(scenario);
        if (reqId !== requestSeqRef.current) return;
        setSnapshot(res.snapshot);
        setEngineMode(res.mode);
        notify(
          scenario === "challenge"
            ? "Loaded 3-Facility Challenge Benchmark (Medicines X, Y, Z)."
            : "Loaded Metro Regional Network (6 Facilities, 8 WHO EML Medicines)."
        );
      } finally {
        if (reqId === requestSeqRef.current) settleComputing(450);
      }
    },
    [notify, settleComputing, soundEnabled]
  );

  const handleSimulationChange = useCallback(
    (next: SimulationConfig) => {
      setSnapshot((prev) => (prev ? { ...prev, config: next } : prev));
      if (simDebounceRef.current !== null) {
        window.clearTimeout(simDebounceRef.current);
      }
      simDebounceRef.current = window.setTimeout(async () => {
        const reqId = ++requestSeqRef.current;
        setComputing(true);
        try {
          const res = await updateSimulation(next);
          if (reqId !== requestSeqRef.current) return;
          setSnapshot(res.snapshot);
          setEngineMode(res.mode);
        } finally {
          if (reqId === requestSeqRef.current) settleComputing(300);
        }
      }, 80);
    },
    [settleComputing]
  );

  const handleReset = useCallback(async () => {
    const reqId = ++requestSeqRef.current;
    setAutoPlaying(false);
    playBenchoTick(soundEnabled, 520);
    const scenario = snapshot?.scenario_id ?? "challenge";
    setComputing(true);
    try {
      const res = await resetScenario(scenario);
      if (reqId !== requestSeqRef.current) return;
      setSnapshot(res.snapshot);
      setEngineMode(res.mode);
      notify("Simulation reset to Day 0 baseline.");
    } finally {
      if (reqId === requestSeqRef.current) settleComputing(400);
    }
  }, [notify, settleComputing, snapshot?.scenario_id, soundEnabled]);

  const handleAdvanceDays = useCallback(
    async (days: number) => {
      playBenchoTick(soundEnabled, 680);
      const res = await advanceSimulationDays(days);
      setSnapshot(res.snapshot);
      setEngineMode(res.mode);
      notify(`Advanced simulation +${days} day${days > 1 ? "s" : ""} (Day ${res.snapshot.workflow_metrics.current_day}).`);
    },
    [notify, soundEnabled]
  );

  const handleInduceData = useCallback(
    async (datasetName: string, csvText: string) => {
      setAutoPlaying(false);
      setComputing(true);
      try {
        const res = await induceRealData({ dataset_name: datasetName, csv_text: csvText });
        setSnapshot(res.snapshot);
        setEngineMode(res.mode);
        notify(`Induced "${datasetName}" — ${res.snapshot.transfers.length} LP transfers generated.`);
      } finally {
        settleComputing(450);
      }
    },
    [notify, settleComputing]
  );

  const handleInduceAiText = useCallback(
    async (datasetName: string, rawText: string) => {
      setAutoPlaying(false);
      setComputing(true);
      try {
        const res = await parseAndInduceText({
          dataset_name: datasetName,
          raw_text: rawText,
          induce_immediately: true,
        });
        if (res.snapshot) {
          setSnapshot(res.snapshot);
          setEngineMode("fastapi");
          notify(`AI parsed ${res.parsed_rows.length} rows (${res.mode}) and solved ${res.snapshot.transfers.length} LP transfers.`);
        }
        return { count: res.parsed_rows.length, mode: res.mode, model: res.model };
      } finally {
        settleComputing(400);
      }
    },
    [notify, settleComputing]
  );

  const handleRunGuidedAutopilot = useCallback(async () => {
    if (!snapshot) return;
    setAutoPlaying(false);
    setComputing(true);
    try {
      let current = snapshot;
      for (let day = 0; day < 14; day++) {
        for (const trf of current.transfers.filter((t) => t.status === "recommended")) {
          const r = await decideTransfer(trf.id, "approve");
          current = r.snapshot;
        }
        for (const po of current.procurements.filter((p) => p.status === "recommended")) {
          const r = await decideProcurement(po.id, "approve");
          current = r.snapshot;
        }
        const adv = await advanceSimulationDays(1);
        current = adv.snapshot;
        setEngineMode(adv.mode);
      }
      setSnapshot(current);
      notify(
        `Closed-loop 14-day AI autopilot complete: ${current.workflow_metrics.baseline_stockout_events} baseline outages vs ${current.workflow_metrics.ai_stockout_events} AI outages.`
      );
    } finally {
      setComputing(false);
    }
  }, [notify, snapshot]);

  const handleTransferDecision = useCallback(
    async (id: string, decision: "approve" | "dismiss") => {
      playBenchoTick(soundEnabled, decision === "approve" ? 860 : 480);
      const res = await decideTransfer(id, decision);
      setSnapshot(res.snapshot);
      setEngineMode(res.mode);
      notify(decision === "approve" ? `Authorized transfer ${id} and updated facility ledgers.` : `Deferred proposal ${id}.`);
    },
    [notify, soundEnabled]
  );

  const handleProcurementDecision = useCallback(
    async (id: string, decision: "approve" | "dismiss") => {
      playBenchoTick(soundEnabled, decision === "approve" ? 840 : 480);
      const res = await decideProcurement(id, decision);
      setSnapshot(res.snapshot);
      setEngineMode(res.mode);
      notify(decision === "approve" ? `Purchase order ${id} dispatched to supplier.` : `Dismissed ${id}.`);
    },
    [notify, soundEnabled]
  );

  const handleAdjustStock = useCallback(
    async (payload: { facility_id: string; medicine_id: string; delta_units: number; expiry_days: number; reason: string }) => {
      playBenchoTick(soundEnabled, 780);
      const res = await adjustInventory(payload);
      setSnapshot(res.snapshot);
      setEngineMode(res.mode);
      notify("Stock ledger updated and AI forecasts recalculated.");
    },
    [notify, soundEnabled]
  );

  const handleCopilotAction = useCallback(
    async (action: AiSuggestedAction) => {
      if (action.action_type === "approve_transfer") {
        await handleTransferDecision(action.target_id, "approve");
      } else if (action.action_type === "approve_po") {
        await handleProcurementDecision(action.target_id, "approve");
      } else if (action.action_type === "advance_day") {
        await handleAdvanceDays(Math.max(1, Number(action.target_id) || 1));
      } else if (action.action_type === "navigate" && VALID_NAV_TABS.has(action.target_id as NavTab)) {
        onSelectTab(action.target_id as NavTab);
        onCloseCopilot();
      }
    },
    [handleAdvanceDays, handleProcurementDecision, handleTransferDecision, onCloseCopilot, onSelectTab]
  );

  const dismissToast = useCallback(() => setToast(null), []);

  return {
    snapshot,
    aiHealth,
    engineMode,
    computing,
    autoPlaying,
    setAutoPlaying,
    toast,
    dismissToast,
    handleSwitchScenario,
    handleSimulationChange,
    handleReset,
    handleAdvanceDays,
    handleInduceData,
    handleInduceAiText,
    handleRunGuidedAutopilot,
    handleTransferDecision,
    handleProcurementDecision,
    handleAdjustStock,
    handleCopilotAction,
  };
}
