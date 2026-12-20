import type { PlayerView } from "@starhold/game";

type Body = PlayerView["ownedPlanets"][number];

/** Idle when the build queue is empty. Ship/defense queues do not count. */
export function isBuildIdle(body: { buildQueueHead?: Body["buildQueueHead"] | null }): boolean {
  return body.buildQueueHead == null;
}

export function idleMarkerHtml(body: { buildQueueHead?: Body["buildQueueHead"] | null }): string {
  if (!isBuildIdle(body)) return "";
  return `<span class="idle-marker" data-testid="idle-marker" aria-label="Idle — nothing building"><span class="idle-dot" aria-hidden="true"></span>Idle</span>`;
}
