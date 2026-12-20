import { BUILDINGS, DEFENSES, RESEARCH, SHIPS, type PlayerView } from "@starhold/game";
import { escapeAttr, escapeHtml } from "./render-escape";

export type QueueFinishKind = "building" | "ship" | "defense" | "research";

export interface QueueSnap {
  key: string;
  kind: QueueFinishKind;
  id: string;
  label: string;
  completesAt: number;
}

export function queueSnapsFromView(view: PlayerView): QueueSnap[] {
  const snaps: QueueSnap[] = [];
  for (const item of view.planet?.buildQueue ?? []) {
    const name = BUILDINGS[item.buildingId]?.name ?? item.buildingId;
    snaps.push({
      key: `building:${item.id}`,
      kind: "building",
      id: item.id,
      label: `${name} L${item.targetLevel}`,
      completesAt: item.completesAt,
    });
  }
  for (const item of view.planet?.shipQueue ?? []) {
    const name = SHIPS[item.shipId]?.name ?? item.shipId;
    snaps.push({
      key: `ship:${item.id}`,
      kind: "ship",
      id: item.id,
      label: `${item.count} ${name}`,
      completesAt: item.completesAt,
    });
  }
  for (const item of view.planet?.defenseQueue ?? []) {
    const name = DEFENSES[item.defenseId]?.name ?? item.defenseId;
    snaps.push({
      key: `defense:${item.id}`,
      kind: "defense",
      id: item.id,
      label: `${item.count} ${name}`,
      completesAt: item.completesAt,
    });
  }
  for (const item of view.player?.researchQueue ?? []) {
    const name = RESEARCH[item.researchId]?.name ?? item.researchId;
    snaps.push({
      key: `research:${item.id}`,
      kind: "research",
      id: item.id,
      label: `${name} L${item.targetLevel}`,
      completesAt: item.completesAt,
    });
  }
  return snaps;
}

/**
 * Items present last paint and gone now, whose clock had already run out.
 * A cancel of a future item is not a finish. The first paint only sets a baseline.
 */
export function diffQueueCompletions(
  previous: readonly QueueSnap[] | null,
  next: readonly QueueSnap[],
  now: number,
): QueueSnap[] {
  if (!previous) return [];
  const live = new Set(next.map((item) => item.key));
  return previous.filter(
    (item) => !live.has(item.key) && Number.isFinite(item.completesAt) && item.completesAt <= now,
  );
}

export function queueFinishLiveHtml(
  finishes: readonly QueueSnap[],
  reducedMotion: boolean,
): string {
  if (finishes.length === 0) return "";
  const motion = reducedMotion ? " is-static" : "";
  const rows = finishes
    .map((item) => {
      const kind = escapeAttr(item.kind);
      return `<p class="queue-finish${motion}" data-testid="queue-finish" data-queue-finish-kind="${kind}"><span class="queue-finish-pop" data-testid="queue-finish-pop">+1</span><span class="queue-finish-label">${escapeHtml(item.label)} complete</span></p>`;
    })
    .join("");
  return `<div class="queue-finish-live" data-testid="queue-finish-live" aria-live="polite">${rows}</div>`;
}

let previous: QueueSnap[] | null = null;

export function forgetQueueFinishBaseline(): void {
  previous = null;
}

export function resetQueueFinishesForTests(): void {
  previous = null;
}

export function observeQueueFinishes(view: PlayerView, now = view.now): QueueSnap[] {
  const next = queueSnapsFromView(view);
  const done = diffQueueCompletions(previous, next, now);
  previous = next;
  return done;
}
