// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useSupplyWorkspace } from "../useSupplyWorkspace";

const origFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = origFetch;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useSupplyWorkspace Hook Lifecycle & Actions", () => {
  it("hydrates scenario, executes workflow operations, validates tab routing, and cleans timers", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("offline"));
    const onSelectTab = vi.fn();
    const onCloseCopilot = vi.fn();

    const { result, unmount } = renderHook(() =>
      useSupplyWorkspace({ soundEnabled: false, onSelectTab, onCloseCopilot })
    );

    await waitFor(() => {
      expect(result.current.snapshot).not.toBeNull();
    });

    await act(async () => {
      await result.current.handleSwitchScenario("regional");
    });
    expect(result.current.snapshot?.scenario_id).toBe("regional");

    await act(async () => {
      await result.current.handleReset();
    });
    expect(result.current.snapshot?.workflow_metrics.current_day).toBe(0);

    await act(async () => {
      await result.current.handleAdvanceDays(2);
    });
    expect(result.current.snapshot?.workflow_metrics.current_day).toBe(2);

    const firstTrf = result.current.snapshot?.transfers[0]?.id ?? "";
    await act(async () => {
      await result.current.handleTransferDecision(firstTrf, "approve");
    });
    expect(result.current.toast).toContain("Authorized transfer");

    const firstPo = result.current.snapshot?.procurements[0]?.id ?? "";
    await act(async () => {
      await result.current.handleProcurementDecision(firstPo, "dismiss");
    });
    expect(result.current.toast).toContain("Dismissed");

    await act(async () => {
      await result.current.handleAdjustStock({
        facility_id: result.current.snapshot!.facilities[0].id,
        medicine_id: result.current.snapshot!.medicines[0].id,
        delta_units: 15,
        expiry_days: 90,
        reason: "Hook test adjustment",
      });
    });
    expect(result.current.toast).toContain("Stock ledger updated");

    await act(async () => {
      await result.current.handleInduceData(
        "Induced Hook CSV",
        "facility_code,medicine_name,current_stock,daily_consumption,expiry_days\nICU-1,Heparin,3,2,50\nDEP-1,Heparin,95,2,18"
      );
    });
    expect(result.current.snapshot?.scenario_id).toBe("induced");

    await act(async () => {
      await result.current.handleCopilotAction({
        action_type: "navigate",
        target_id: "nonexistent-tab",
        label: "Bad",
      });
    });
    expect(onSelectTab).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.handleCopilotAction({
        action_type: "navigate",
        target_id: "inventory",
        label: "Open Inventory",
      });
    });
    expect(onSelectTab).toHaveBeenCalledWith("inventory");
    expect(onCloseCopilot).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.handleCopilotAction({
        action_type: "advance_day",
        target_id: "1",
        label: "+1d",
      });
    });

    await act(async () => {
      await result.current.handleRunGuidedAutopilot();
    });
    expect(result.current.snapshot?.workflow_metrics.current_day).toBeGreaterThanOrEqual(14);

    act(() => {
      result.current.dismissToast();
    });
    expect(result.current.toast).toBeNull();

    unmount();
  });

  it("handles debounced simulation config changes and autoPlay ticks cleanly", async () => {
    vi.useFakeTimers();
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("offline"));
    const onSelectTab = vi.fn();
    const onCloseCopilot = vi.fn();

    const { result } = renderHook(() =>
      useSupplyWorkspace({ soundEnabled: false, onSelectTab, onCloseCopilot })
    );

    await act(async () => {
      await Promise.resolve();
      vi.advanceTimersByTime(600);
      await Promise.resolve();
    });
    expect(result.current.snapshot).not.toBeNull();

    act(() => {
      result.current.handleSimulationChange({
        ...result.current.snapshot!.config,
        surge_pct: 40,
      });
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
    });
    expect(result.current.snapshot?.config.surge_pct).toBe(40);

    act(() => {
      result.current.setAutoPlaying(true);
    });
    await act(async () => {
      vi.advanceTimersByTime(950);
      await Promise.resolve();
    });
    act(() => {
      result.current.setAutoPlaying(false);
    });
    expect(result.current.snapshot!.workflow_metrics.current_day).toBeGreaterThanOrEqual(1);
  });
});
