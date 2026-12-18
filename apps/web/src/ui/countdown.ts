import { session } from "../session";
import { fmtAffordableDuration } from "./affordable";
import { writeExactResource } from "./exact-resources";
import { fmt, fmtEta, remainingSeconds } from "./format";

let timer: number | undefined;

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
    const value = document.querySelector(
      `[data-testid="res-${cls}"] .value`,
    );
    if (value) value.textContent = fmt(shown[cls]);
    writeExactResource(document, cls, shown[cls], caps[cls], rates[cls]);
  }
}

/**
 * ETAs and resource stocks advance from the last server snapshot.
 * This timer never calls the network.
 */
let visibilityHandler: (() => void) | null = null;

function paintCountdown(now = Date.now()): void {
  document.querySelectorAll<HTMLElement>("[data-eta-until]").forEach((el) => {
    const until = Number(el.dataset.etaUntil);
    if (!Number.isFinite(until)) return;
    const remainingMs = until - now;
    el.textContent =
      remainingMs <= 0
        ? "Ready"
        : fmtDuration(Math.ceil(remainingMs / 1000));
  });
  document.querySelectorAll<HTMLElement>("[data-afford-until]").forEach((el) => {
    const until = Number(el.dataset.affordUntil);
    if (!Number.isFinite(until)) return;
    const remainingMs = until - now;
    el.textContent =
      remainingMs <= 0
        ? "Affordable"
        : `Affordable in ${fmtAffordableDuration(remainingMs / 1000)}`;
  });
  paintLocalResources(now);
}

export function startCountdownTick(): void {
  if (timer !== undefined) return;
  if (document.visibilityState === "hidden") {
    // Do not start while hidden; visibility handler will start it.
  } else {
    timer = window.setInterval(() => paintCountdown(), 250);
  }
  if (!visibilityHandler) {
    visibilityHandler = () => {
      if (document.visibilityState === "hidden") {
        if (timer !== undefined) {
          window.clearInterval(timer);
          timer = undefined;
        }
      } else {
        paintCountdown();
        if (timer === undefined) {
          timer = window.setInterval(() => paintCountdown(), 250);
        }
      }
    };
    document.addEventListener("visibilitychange", visibilityHandler);
  }

