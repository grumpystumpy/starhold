import {
  POLL_DUE_SOON_MS,
  POLL_INTERVAL_MS,
  POLL_INTERVAL_QUIET_MS,
  SEED_RETRY_MS,
  type PlayerView,
} from "@starhold/game";

function dueSoon(times: number[], now: number): boolean {
  const horizon = now + POLL_DUE_SOON_MS;
  for (const at of times) {
    if (Number.isFinite(at) && at > 0 && at <= horizon) return true;
  }
  return false;
}

/**
 * 90s when nothing of this player's is due soon. 30s when a fleet, build,
 * research job, or visible hostile inbound finishes inside that window.
 * Seeding keeps a short retry so the map fills across requests.
 */
export function pollDelayFor(
  view: PlayerView | null | undefined,
  now = Date.now(),
): number {
  if (!view) return POLL_INTERVAL_MS;
  if (view.seedPending) return SEED_RETRY_MS;
  const times: number[] = [];
  for (const fleet of view.fleets ?? []) times.push(fleet.arrivesAt);
  for (const fleet of view.hostileInbound ?? []) times.push(fleet.arrivesAt);
  for (const item of view.planet?.buildQueue ?? []) times.push(item.completesAt);
  for (const item of view.planet?.shipQueue ?? []) times.push(item.completesAt);
  for (const item of view.planet?.defenseQueue ?? []) times.push(item.completesAt);
  for (const item of view.player?.researchQueue ?? []) times.push(item.completesAt);
  return dueSoon(times, now) ? POLL_INTERVAL_MS : POLL_INTERVAL_QUIET_MS;
}
