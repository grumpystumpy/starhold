import { fmt } from "./format";

export type StorageFillKind = "full" | "filling" | "none";

export type StorageFillState = {
  kind: StorageFillKind;
  /** Extra label text, empty for none. */
  text: string;
  isFull: boolean;
  /** True at or above the near-full threshold (default 90%). Style only. */
  isNearFull: boolean;
};

const NEAR_FULL_THRESHOLD = 0.9;
const FILL_RESOURCES = new Set(["metal", "crystal", "deuterium"]);

function fillLabel(cls: string): string {
  if (cls === "metal") return "Metal";
  if (cls === "crystal") return "Crystal";
  return "Deuterium";
}

/** 0–100, one decimal. A missing or non-positive cap is 0. */
export function storageFillPercent(amount: number, cap: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(cap) || !(cap > 0)) return 0;
  const pct = (amount / cap) * 100;
  if (!Number.isFinite(pct)) return 0;
  const clamped = Math.min(100, Math.max(0, pct));
  return Math.round(clamped * 10) / 10;
}

export function formatStoragePercent(pct: number): string {
  const rounded = Math.round(Math.min(100, Math.max(0, pct)) * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Thin bar for metal, crystal, and deuterium. Empty for every other tile. */
export function storageFillBarHtml(cls: string, amount: number, cap: number): string {
  if (!FILL_RESOURCES.has(cls)) return "";
  const shown = formatStoragePercent(storageFillPercent(amount, cap));
  const label = fillLabel(cls);
  return `<span class="res-fill" data-testid="res-fill-${cls}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${shown}" aria-label="${label} storage ${shown}%"><span class="res-fill-bar" style="width:${shown}%"></span></span>`;
}

/** Updates the bar already painted for this tile. No-op when the bar is absent. */
export function applyStorageFillBar(
  tile: ParentNode,
  cls: string,
  amount: number,
  cap: number,
): void {
  const bar = tile.querySelector<HTMLElement>(`[data-testid="res-fill-${cls}"]`);
  if (!bar) return;
  const shown = formatStoragePercent(storageFillPercent(amount, cap));
  bar.setAttribute("aria-valuenow", shown);
  bar.setAttribute("aria-label", `${fillLabel(cls)} storage ${shown}%`);
  const fill = bar.querySelector<HTMLElement>(".res-fill-bar");
  if (fill) fill.style.width = `${shown}%`;
}

/** Pure state for a resource storage tile. Used by first render, patch and local tick. */
export function storageFillState(
  amount: number,
  cap: number,
  perHour: number,
): StorageFillState {
  if (!(cap > 0)) {
    return { kind: "none", text: "", isFull: false, isNearFull: false };
  }
  const isFull = amount >= cap;
  const isNearFull = amount / cap >= NEAR_FULL_THRESHOLD;
  if (isFull) {
    return { kind: "full", text: "Full", isFull: true, isNearFull: true };
  }
  if (perHour > 0) {
    const seconds = ((cap - amount) / perHour) * 3600;
    return {
      kind: "filling",
      text: formatFullIn(seconds),
      isFull: false,
      isNearFull,
    };
  }
  return { kind: "none", text: "", isFull: false, isNearFull };
}

function formatFullIn(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "Full";
  const totalMin = Math.max(1, Math.ceil(seconds / 60));
  if (totalMin < 60) return `full in ${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (m === 0) return `full in ${h}h`;
  return `full in ${h}h ${m}m`;
}

/** CSS classes for the tile. */
export function storageTileClasses(
  base: string,
  state: StorageFillState,
): string {
  const extra: string[] = [];
  if (state.isFull) extra.push("is-full");
  if (state.isNearFull && !state.isFull) extra.push("is-near-full");
  return extra.length ? `${base} ${extra.join(" ")}` : base;
}

/** HTML for the .sub line including the state span (for testids and a11y). */
export function storageSubHtml(
  cls: string,
  perHour: number,
  cap: number,
  state: StorageFillState,
): string {
  let stateSpan = "";
  if (state.kind === "full") {
    stateSpan = `<span class="storage-state" data-testid="res-full-${cls}" aria-label="Storage full">Full</span>`;
  } else if (state.kind === "filling") {
    stateSpan = `<span class="storage-state" data-testid="res-full-in-${cls}" aria-label="${state.text}">${state.text}</span>`;
  }
  const base = `<span class="res-sub-rate">+${fmt(perHour)}/h · cap ${fmt(cap)}</span>`;
  return state.text
    ? `${base}<span class="res-sub-fill"> · ${stateSpan}</span>`
    : base;
}
