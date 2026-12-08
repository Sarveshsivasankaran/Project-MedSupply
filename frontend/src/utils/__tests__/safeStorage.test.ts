// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { loadStoredSound, loadStoredTab, safeParse, saveStoredSound, saveStoredTab } from "../safeStorage";

describe("safeStorage Defensive Persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("recovers cleanly from malformed or invalid-type JSON in localStorage", () => {
    expect(safeParse("{broken", "fallback")).toBe("fallback");
    expect(safeParse(null, 42)).toBe(42);

    window.localStorage.setItem("medsupply_sound_v1", "{bad-json");
    window.localStorage.setItem("medsupply_active_tab_v1", JSON.stringify("invalid-tab-id"));
    expect(loadStoredSound(false)).toBe(false);
    expect(loadStoredTab("dashboard")).toBe("dashboard");

    window.localStorage.setItem("medsupply_sound_v1", JSON.stringify("not-bool"));
    expect(loadStoredSound(true)).toBe(true);
  });

  it("persists and reloads valid sound and navigation preferences", () => {
    saveStoredSound(true);
    saveStoredTab("workflow");
    expect(loadStoredSound(false)).toBe(true);
    expect(loadStoredTab("dashboard")).toBe("workflow");
  });
});
