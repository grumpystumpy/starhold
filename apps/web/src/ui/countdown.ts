import { queueProgressPercent, formatQueuePercent } from "./queue-progress";
import { applyStorageFillBar, storageFillState, storageSubHtml } from "./storage-fill";
import { session } from "../session";
import { fmtAffordableDuration } from "./affordable";
import { writeExactResource } from "./exact-resources";
import { fmt, fmtEta, remainingSeconds } from "./format";

let timer: number | undefined;
let visibilityHandler: (() => void) | null = null;

function paintLocalResources(now: number): void {
  const view = session.view;
  if (!view) return;
  const hours = Math.max(0, now - view.now) / 3_600_000;
  const rates = view.economy.productionPerHour;
  const caps = view.economy.storage;
  const base = view.planet.resources;
  const shown = {
    metal: Math.min(caps.metal, base.metal + rates.metal * hours),
    crystal: Math.min(caps.crystal, base.crystal + rates.crystal * hours),
    deuterium: Math.min(
      caps.deuterium,
      base.deuterium + rates.deuterium * hours,
    ),
  };
  for (const cls of ["metal", "crystal", "deuterium"] as const) {
    const tile = document.querySelector<HTMLElement>(`[data-testid="res-${cls}"]`);
    if (!tile) continue;
    const value = tile.querySelector(".value");
    if (value) value.textContent = fmt(shown[cls]);
    writeExactResource(document, cls, shown[cls], caps[cls], rates[cls]);
    const amount = shown[cls];
    const cap = caps[cls];
    const perHour = rates[cls];
    const state = storageFillState(amount, cap, perHour);
    tile.classList.toggle("is-full", state.isFull);
    tile.classList.toggle("is-near-full", state.isNearFull && !state.isFull);
    const sub = tile.querySelector(".sub");
    if (sub) sub.innerHTML = storageSubHtml(cls, perHour, cap, state);
    applyStorageFillBar(tile, cls, amount, cap);
  }
}

function readClock(value: string | undefined): number | null {
  if (value == null || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function paintQueueProgress(now: number): void {
  document.querySelectorAll<HTMLElement>("[data-queue-progress]").forEach((el) => {
    const pct = queueProgressPercent(now, {
      startedAt: readClock(el.dataset.queueStarted),
      completesAt: readClock(el.dataset.queueCompletes),
      durationMs: readClock(el.dataset.queueDuration),
    });
    const shown = formatQueuePercent(pct);
    el.setAttribute("aria-valuenow", shown);
    el.setAttribute("aria-label", `Queue progress ${shown}%`);
    const fill = el.querySelector<HTMLElement>(".queue-progress-fill");
    if (fill) fill.style.width = `${shown}%`;
  });
}

/**
 * ETAs and resource stocks advance from the last server snapshot.
 * This timer never calls the network. A hidden tab does not keep ticking.
 */
export function paintCountdown(now = Date.now()): void {
  document.querySelectorAll<HTMLElement>("[data-eta-until]").forEach((el) => {
    const until = Number(el.dataset.etaUntil);
    if (!Number.isFinite(until)) return;
    el.textContent = fmtEta(remainingSeconds(until, now));
  });
  document.querySelectorAll<HTMLElement>("[data-coming-until]").forEach((el) => {
    const until = Number(el.dataset.comingUntil);
    if (!Number.isFinite(until)) return;
    const secs = remainingSeconds(until, now);
    const local = new Date(until).toLocaleString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    el.textContent = secs <= 0 ? `Now · ${local}` : `${local} · ${fmtEta(secs)}`;
  });
  document.querySelectorAll<HTMLElement>("[data-local-until]").forEach((el) => {
    const until = Number(el.dataset.localUntil);
    if (!Number.isFinite(until)) return;
    const secs = remainingSeconds(until, now);
    const local = new Date(until).toLocaleString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    el.textContent = secs <= 0 ? "Resetting…" : `Resets ${local} · ${fmtEta(secs)}`;
  });
  document.querySelectorAll<HTMLElement>("[data-afford-until]").forEach((el) => {
    const until = Number(el.dataset.affordUntil);
    if (!Number.isFinite(until)) return;
    const remainingMs = until - now;
    el.textContent =
      remainingMs > 0
        ? `Affordable in ${fmtAffordableDuration(remainingMs / 1000)}`
        : "Affordable soon";
  });
  document.querySelectorAll<HTMLElement>("[data-wreck-expires]").forEach((el) => {
    if (el.dataset.wreckRepair === "1") return;
    const until = Number(el.dataset.wreckExpires);
    if (Number.isFinite(until) && until <= now) el.hidden = true;
  });
  paintLocalResources(now);
  paintQueueProgress(now);
}

function startInterval(): void {
  if (timer !== undefined) return;
  timer = window.setInterval(() => paintCountdown(), 250);
}

function stopInterval(): void {
  if (timer === undefined) return;
  window.clearInterval(timer);
  timer = undefined;
}

function onVisibilityChange(): void {
  if (document.visibilityState === "hidden") {
    stopInterval();
    return;
  }
  paintCountdown();
  startInterval();
}

export function startCountdownTick(): void {
  if (!visibilityHandler && typeof document.addEventListener === "function") {
    visibilityHandler = onVisibilityChange;
    document.addEventListener("visibilitychange", visibilityHandler);
  }
  if (document.visibilityState === "hidden") {
    stopInterval();
    return;
  }
  startInterval();
}

/** Drop the interval and the visibility listener. Used by tests and teardown. */
export function stopCountdownTick(): void {
  stopInterval();
  if (visibilityHandler && typeof document.removeEventListener === "function") {
    document.removeEventListener("visibilitychange", visibilityHandler);
  }
  visibilityHandler = null;
}
