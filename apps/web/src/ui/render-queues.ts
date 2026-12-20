import {
  BUILDINGS,
  DEFENSES,
  RESEARCH,
  SHIPS,
  type PlayerView,
} from "@starhold/game";
import { fmt, fmtEta, remainingSeconds } from "./format";
import { queueProgressHtml, type QueueClock } from "./queue-progress";
import { escapeHtml } from "./render-escape";

function etaSpan(completesAt: number, now: number, clock: QueueClock): string {
  const secs = remainingSeconds(completesAt, now);
  return `<span class="eta" data-eta-until="${completesAt}" data-testid="eta">${fmtEta(secs)}</span>${queueProgressHtml(now, clock)}`;
}

function reorderControls(
  kind: "building" | "ship" | "defense" | "research",
  id: string,
  index: number,
  length: number,
): string {
  if (length < 3 || index < 1) return "";
  const safeId = escapeHtml(id);
  const up =
    index > 1
      ? `<button type="button" class="btn ghost queue-reorder" data-queue-reorder="${kind}" data-queue-item="${safeId}" data-queue-dir="up" data-testid="reorder-${kind}-${safeId}-up">Up</button>`
      : "";
  const down =
    index < length - 1
      ? `<button type="button" class="btn ghost queue-reorder" data-queue-reorder="${kind}" data-queue-item="${safeId}" data-queue-dir="down" data-testid="reorder-${kind}-${safeId}-down">Down</button>`
      : "";
  return `${up}${down}`;
}

function queueActions(
  kind: "building" | "ship" | "defense" | "research",
  id: string,
  index: number,
  length: number,
  cancelTestId: string,
): string {
  return `<span class="queue-actions">${reorderControls(kind, id, index, length)}<button type="button" class="btn ghost queue-cancel" data-queue-cancel="${kind}" data-queue-item="${escapeHtml(id)}" data-testid="${cancelTestId}">Cancel</button></span>`;
}

function queueItemEta(
  item: {
    completesAt: number;
    remainingSeconds?: number;
    startedAt: number | null;
    workSeconds?: number;
  },
  index: number,
  now: number,
  cursorMs: { value: number },
): string {
  if (index === 0 && item.startedAt != null) {
    cursorMs.value = Math.max(cursorMs.value, item.completesAt);
    const duration =
      typeof item.workSeconds === "number" && item.workSeconds > 0
        ? item.workSeconds * 1000
        : null;
    return etaSpan(item.completesAt, now, {
      startedAt: item.startedAt,
      completesAt: item.completesAt,
      durationMs: duration,
    });
  }
  const secs =
    item.remainingSeconds ??
    Math.max(1, Math.ceil((item.completesAt - cursorMs.value) / 1000));
  const until = cursorMs.value + secs * 1000;
  cursorMs.value = until;
  return etaSpan(until, now, {
    startedAt: null,
    completesAt: until,
    durationMs: secs * 1000,
  });
}

export function buildQueueHtml(
  planet: PlayerView["planet"],
  now: number,
): string {
  const queue = planet.buildQueue ?? [];
  if (queue.length === 0) return "";
  const cursor = { value: now };
  const rows = queue
    .map((q, i) => {
      const name = BUILDINGS[q.buildingId]?.name ?? q.buildingId;
      return `<li class="queue-item" data-testid="build-queue-item" data-queue-id="${escapeHtml(q.id)}">
        <span>${i === 0 ? "Building" : "Queued"} ${escapeHtml(name)} → L${fmt(q.targetLevel)} · ${queueItemEta(q, i, now, cursor)} left</span>
        ${queueActions("building", q.id, i, queue.length, `cancel-build-${escapeHtml(q.id)}`)}
      </li>`;
    })
    .join("");
  return `<div class="queue queue-list" data-testid="build-queue"><ol>${rows}</ol></div>`;
}

export function shipQueueHtml(
  planet: PlayerView["planet"],
  now: number,
): string {
  const queue = planet.shipQueue ?? [];
  if (queue.length === 0) return "";
  const cursor = { value: now };
  const rows = queue
    .map((q, i) => {
      const name = SHIPS[q.shipId]?.name ?? q.shipId;
      return `<li class="queue-item" data-testid="ship-queue-item" data-queue-id="${escapeHtml(q.id)}">
        <span>${i === 0 ? "Assembling" : "Queued"} ${fmt(q.count)}× ${escapeHtml(name)} · ${queueItemEta(q, i, now, cursor)} left</span>
        ${queueActions("ship", q.id, i, queue.length, `cancel-ship-${escapeHtml(q.id)}`)}
      </li>`;
    })
    .join("");
  return `<div class="queue queue-list" data-testid="ship-queue"><ol>${rows}</ol></div>`;
}

export function defenseQueueHtml(
  planet: PlayerView["planet"],
  now: number,
): string {
  const queue = planet.defenseQueue ?? [];
  if (queue.length === 0) return "";
  const cursor = { value: now };
  const rows = queue
    .map((q, i) => {
      const name = DEFENSES[q.defenseId]?.name ?? q.defenseId;
      return `<li class="queue-item" data-testid="defense-queue-item" data-queue-id="${escapeHtml(q.id)}">
        <span>${i === 0 ? "Building" : "Queued"} ${fmt(q.count)}× ${escapeHtml(name)} · ${queueItemEta(q, i, now, cursor)} left</span>
        ${queueActions("defense", q.id, i, queue.length, `cancel-defense-${escapeHtml(q.id)}`)}
      </li>`;
    })
    .join("");
  return `<div class="queue queue-list" data-testid="defense-queue"><ol>${rows}</ol></div>`;
}

export function researchQueueHtml(
  player: PlayerView["player"],
  now: number,
): string {
  const queue = player.researchQueue ?? [];
  if (queue.length === 0) return "";
  const cursor = { value: now };
  const rows = queue
    .map((q, i) => {
      const name = RESEARCH[q.researchId]?.name ?? q.researchId;
      return `<li class="queue-item" data-testid="research-queue-item" data-queue-id="${escapeHtml(q.id)}">
        <span>${i === 0 ? "Researching" : "Queued"} ${escapeHtml(name)} → L${fmt(q.targetLevel)} · ${queueItemEta(q, i, now, cursor)} left</span>
        ${queueActions("research", q.id, i, queue.length, `cancel-research-${escapeHtml(q.id)}`)}
      </li>`;
    })
    .join("");
  return `<div class="queue queue-list" data-testid="research-queue"><ol>${rows}</ol></div>`;
}

/** Compact queue strip for Overview. */
export function overviewQueuesHtml(view: PlayerView): string {
  const { planet, player, now } = view;
  const parts = [
    buildQueueHtml(planet, now),
    shipQueueHtml(planet, now),
    defenseQueueHtml(planet, now),
    researchQueueHtml(player, now),
  ].filter(Boolean);
  if (parts.length === 0) {
    return `<p class="hint" data-testid="queues-empty">No active construction or research.</p>`;
  }
  return `<div class="queue-strip" data-testid="queues-overview">${parts.join("")}</div>`;
}
