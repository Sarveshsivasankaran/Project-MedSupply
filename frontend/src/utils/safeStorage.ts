import type { NavTab } from "../types/supply";

const STORAGE_KEYS = {
  SOUND: "medsupply_sound_v1",
  ACTIVE_TAB: "medsupply_active_tab_v1",
} as const;

export const VALID_NAV_TABS = new Set<NavTab>([
  "dashboard",
  "workflow",
  "inventory",
  "predictions",
  "redistribution",
  "procurement",
  "reports",
  "settings",
]);

/** Safely parses JSON strings from browser storage without throwing on corruption. */
export function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadStoredSound(fallback = false): boolean {
  if (typeof window === "undefined") return fallback;
  const val = safeParse<unknown>(window.localStorage.getItem(STORAGE_KEYS.SOUND), fallback);
  return typeof val === "boolean" ? val : fallback;
}

export function saveStoredSound(enabled: boolean): void {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEYS.SOUND, JSON.stringify(Boolean(enabled)));
    } catch {
      // Ignore quota / restricted-storage errors silently
    }
  }
}

export function loadStoredTab(fallback: NavTab = "dashboard"): NavTab {
  if (typeof window === "undefined") return fallback;
  const val = safeParse<unknown>(window.localStorage.getItem(STORAGE_KEYS.ACTIVE_TAB), fallback);
  return typeof val === "string" && VALID_NAV_TABS.has(val as NavTab) ? (val as NavTab) : fallback;
}

export function saveStoredTab(tab: NavTab): void {
  if (typeof window !== "undefined" && VALID_NAV_TABS.has(tab)) {
    try {
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_TAB, JSON.stringify(tab));
    } catch {
      // Ignore quota / restricted-storage errors silently
    }
  }
}
