// @vitest-environment happy-dom
import { useState } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BenchoTactileSlider } from "../ui/bencho/BenchoTactileSlider";
import { DecisionInbox, type Decision } from "../ui/affectui/DecisionInbox";
import { FacilityNetworkMap } from "../FacilityNetworkMap";
import { InventoryExpiryTable } from "../InventoryExpiryTable";
import { StockoutForecastChart } from "../StockoutForecastChart";
import { DigitalTwinChart } from "../workflow/DigitalTwinChart";
import { LocalSupplyEngine } from "../../engine/localEngine";
import { useModalA11y } from "../../utils/useModalA11y";

const origAnimate = HTMLElement.prototype.animate;

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "animate", {
    value: undefined,
    configurable: true,
    writable: true,
  });
});

afterAll(() => {
  Object.defineProperty(HTMLElement.prototype, "animate", {
    value: origAnimate,
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function TestDialog({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false);
  const dialogRef = useModalA11y<HTMLDivElement>(open, () => {
    setOpen(false);
    onClose();
  });

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Launch Dialog
      </button>
      {open && (
        <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Sample Modal" tabIndex={-1}>
          <button type="button" data-testid="first-btn">
            First
          </button>
          <button type="button" data-testid="last-btn" onClick={() => setOpen(false)}>
            Last
          </button>
        </div>
      )}
    </div>
  );
}

describe("DecisionInbox Accessibility & Interaction", () => {
  const items: Decision[] = [
    {
      id: "trf:T-1",
      title: "Authorize transfer",
      detail: "FAC-B -> FAC-A 20u",
      primary: "Approve",
      secondary: "Inspect",
      secondaryKeepsOpen: true,
    },
    {
      id: "po:PO-1",
      title: "Folded procurement",
      detail: "Order 50u",
      primary: "Order",
      secondary: "Defer",
      collapsed: true,
    },
  ];

  it("sets aria-expanded and inert on folded rows and honors secondaryKeepsOpen", () => {
    const onDecide = vi.fn();
    render(<DecisionInbox decisions={items} onDecide={onDecide} />);

    const foldedTrigger = screen.getByRole("button", { name: "Folded procurement" });
    expect(foldedTrigger.getAttribute("aria-expanded")).toBe("false");

    const foldedBody = foldedTrigger.nextElementSibling as HTMLElement | null;
    expect(foldedBody?.hasAttribute("inert")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Inspect" }));
    expect(onDecide).toHaveBeenCalledWith(expect.objectContaining({ id: "trf:T-1" }), "secondary");
    expect(screen.getByRole("button", { name: "Approve" })).toBeDefined();

    fireEvent.click(foldedTrigger);
    expect(screen.getByRole("button", { name: "Order" })).toBeDefined();
  });

  it("confirms answered row via status and hides it after timer", () => {
    vi.useFakeTimers();
    const onDecide = vi.fn();
    const { container } = render(<DecisionInbox decisions={[items[0]]} onDecide={onDecide} />);

    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(onDecide).toHaveBeenCalledWith(expect.objectContaining({ id: "trf:T-1" }), "primary");
    expect(screen.getByRole("status").textContent).toContain("Approve");

    act(() => {
      vi.advanceTimersByTime(1150);
    });
    const row = container.querySelector(".ui-dic__row");
    expect(row?.hasAttribute("inert")).toBe(true);
  });
});

describe("useModalA11y Keyboard Navigation", () => {
  it("handles Escape, Tab/Shift+Tab trapping, and focus restoration", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<TestDialog onClose={onClose} />);

    const launchBtn = screen.getByRole("button", { name: "Launch Dialog" });
    launchBtn.focus();
    fireEvent.click(launchBtn);
    act(() => {
      vi.advanceTimersByTime(25);
    });

    const first = screen.getByTestId("first-btn");
    const last = screen.getByTestId("last-btn");
    Object.defineProperty(first, "offsetParent", { value: document.body, configurable: true });
    Object.defineProperty(last, "offsetParent", { value: document.body, configurable: true });

    last.focus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => {
      vi.runAllTimers();
    });
    expect(document.activeElement).toBe(launchBtn);
  });
});

describe("BenchoTactileSlider Keyboard A11y", () => {
  it("supports Home, End, ArrowRight, PageDown, and custom prefix", () => {
    const onChange = vi.fn();
    render(
      <BenchoTactileSlider
        label="Recipient Safety Buffer Horizon"
        value={7}
        min={3}
        max={21}
        step={1}
        prefix=""
        suffix="d"
        onChange={onChange}
      />
    );

    expect(screen.getByText("7d")).toBeDefined();
    const slider = screen.getByRole("slider", { name: "Recipient Safety Buffer Horizon" });
    expect(slider.getAttribute("aria-valuetext")).toBe("7d");

    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith(8);

    fireEvent.keyDown(slider, { key: "Home" });
    expect(onChange).toHaveBeenCalledWith(3);

    fireEvent.keyDown(slider, { key: "End" });
    expect(onChange).toHaveBeenCalledWith(21);

    fireEvent.keyDown(slider, { key: "PageDown" });
    expect(onChange).toHaveBeenCalledWith(5);

    fireEvent.keyDown(slider, { key: "PageUp" });
    expect(onChange).toHaveBeenCalledWith(9);
  });
});

describe("WCAG 2.2 AA SVG Twins & Table Captions", () => {
  it("renders sr-only twins for network map, stockout forecast, twin chart, and caption on FEFO table", () => {
    const snap = new LocalSupplyEngine("challenge").analyze();
    const { container } = render(
      <>
        <FacilityNetworkMap facilities={snap.facilities} predictions={snap.predictions} transfers={snap.transfers} />
        <StockoutForecastChart predictions={snap.predictions} facilities={snap.facilities} />
        <DigitalTwinChart metrics={snap.workflow_metrics} />
        <InventoryExpiryTable predictions={snap.predictions} onInspectPrediction={() => {}} />
      </>
    );

    const netTwin = screen.getByLabelText("Facility supply network topology summary");
    expect(netTwin.className).toContain("sr-only");

    const chartTwin = screen.getByLabelText("14-day stockout forecast summary");
    expect(chartTwin.className).toContain("sr-only");

    const twinSvg = container.querySelector('svg[role="presentation"]');
    expect(twinSvg?.getAttribute("aria-hidden")).toBe("true");

    const caption = container.querySelector("table caption.sr-only");
    expect(caption?.textContent).toContain("FEFO");
  });
});
