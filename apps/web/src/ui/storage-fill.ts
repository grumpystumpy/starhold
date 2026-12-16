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
  const base = `+${fmt(perHour)}/h · cap ${fmt(cap)}`;
  return state.text ? `${base} · ${stateSpan}` : base;
}
