import type { PlayerView } from "@starhold/game";

export type QueueClock = {
  startedAt?: number | null;
  completesAt?: number | null;
  durationMs?: number | null;
};

/** 0–100, one decimal, clamped. Missing clocks stay at 0. */
export function queueProgressPercent(now: number, clock: QueueClock): number {
  if (!Number.isFinite(now)) return 0;
  const completes = clock.completesAt;
  if (completes == null || !Number.isFinite(completes)) return 0;
  let start = clock.startedAt;
  if (start == null || !Number.isFinite(start)) {
    const duration = clock.durationMs;
    if (duration == null || !Number.isFinite(duration) || !(duration > 0)) return 0;
    start = completes - duration;
  }
  if (!(completes > start)) return now >= completes ? 100 : 0;
  const raw = ((now - start) / (completes - start)) * 100;
  if (!Number.isFinite(raw)) return 0;
  const clamped = Math.min(100, Math.max(0, raw));
  return Math.round(clamped * 10) / 10;
}

export function formatQueuePercent(pct: number): string {
  const rounded = Math.round(Math.min(100, Math.max(0, pct)) * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function clockWindow(clock: QueueClock): boolean {
  if (clock.completesAt == null || !Number.isFinite(clock.completesAt)) return false;
  if (clock.startedAt != null && Number.isFinite(clock.startedAt)) return true;
  return clock.durationMs != null && Number.isFinite(clock.durationMs) && clock.durationMs > 0;
}

/** Empty when the row has no start and no duration. */
export function queueProgressHtml(now: number, clock: QueueClock): string {
  if (!clockWindow(clock)) return "";
  const pct = queueProgressPercent(now, clock);
  const shown = formatQueuePercent(pct);
  const started =
    clock.startedAt != null && Number.isFinite(clock.startedAt)
      ? ` data-queue-started="${clock.startedAt}"`
      : "";
  const duration =
    clock.durationMs != null && Number.isFinite(clock.durationMs) && clock.durationMs > 0
      ? ` data-queue-duration="${clock.durationMs}"`
      : "";
  return `<span class="queue-progress" data-queue-progress data-testid="queue-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${shown}" aria-label="Queue progress ${shown}%"${started} data-queue-completes="${clock.completesAt}"${duration}><span class="queue-progress-fill" style="width:${shown}%"></span></span>`;
}

type ClockItem = {
  completesAt?: number;
  startedAt?: number | null;
  workSeconds?: number;
};

function clockFromItem(item: ClockItem): QueueClock {
  const duration =
    typeof item.workSeconds === "number" && item.workSeconds > 0
      ? item.workSeconds * 1000
      : null;
  return {
    startedAt: item.startedAt ?? null,
    completesAt: typeof item.completesAt === "number" ? item.completesAt : null,
    durationMs: duration,
  };
}

/** Clocks for the open colony's build, ship, and defense queues. Keyed `planetId:completesAt`. */
export function colonyQueueClocks(view: PlayerView): Map<string, QueueClock> {
  const clocks = new Map<string, QueueClock>();
  const planet = view.planet;
  if (!planet?.id) return clocks;
  const rows: ClockItem[] = [
    ...(planet.buildQueue ?? []),
    ...(planet.shipQueue ?? []),
    ...(planet.defenseQueue ?? []),
  ];
  for (const item of rows) {
    if (typeof item.completesAt !== "number") continue;
    clocks.set(`${planet.id}:${item.completesAt}`, clockFromItem(item));
  }
  return clocks;
}

export function researchQueueClock(
  item: ClockItem | null | undefined,
): QueueClock | null {
  if (!item || typeof item.completesAt !== "number") return null;
  return clockFromItem(item);
}
