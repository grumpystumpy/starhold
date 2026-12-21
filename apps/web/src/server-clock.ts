/**
 * Offset between this browser's clock and the last `/api/state` clock.
 * Fleet `arrivesAt` is a server timestamp. Scheduling from raw `Date.now()`
 * fires early when the browser is ahead, and the fleet never resolves.
 * No save field: the offset comes from the response `now` (or the Date header).
 */
let offsetMs = 0;

export function noteServerClock(serverNowMs: number, clientNow = Date.now()): void {
  if (!Number.isFinite(serverNowMs) || serverNowMs <= 0) return;
  if (!Number.isFinite(clientNow)) return;
  offsetMs = serverNowMs - clientNow;
}

export function serverNow(clientNow = Date.now()): number {
  return clientNow + offsetMs;
}

export function resetServerClockForTests(): void {
  offsetMs = 0;
}
