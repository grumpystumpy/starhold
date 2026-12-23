import type { ComingUpItem, PlayerView } from "@starhold/game";
import { formatBossCountdown } from "./season-boss";
import { escapeHtml } from "./render-escape";

function countdownLine(item: ComingUpItem, now: number): string {
  const left = formatBossCountdown(item.at, now);
  return `${left}`;
}

function itemHtml(item: ComingUpItem, now: number): string {
  const detail = item.detail
    ? `<span class="hint"> · ${escapeHtml(item.detail)}</span>`
    : "";
  return `<li data-testid="coming-up-${escapeHtml(item.id)}" data-coming-kind="${escapeHtml(item.kind)}">
    <span>${escapeHtml(item.label)}${detail}</span>
    <span data-coming-until="${item.at}" data-testid="coming-up-when-${escapeHtml(item.id)}">${escapeHtml(countdownLine(item, now))}</span>
  </li>`;
}

/** Full upcoming list for the Seasons page. */
export function comingUpListHtml(view: PlayerView): string {
  const items = view.comingUp ?? [];
  if (items.length === 0) return "";
  return `<section class="coming-up" data-testid="coming-up-list">
    <h3>Coming up</h3>
    <p class="hint">Times use your local clock. Soonest first.</p>
    <ol class="season-list">${items.map((item) => itemHtml(item, view.now)).join("")}</ol>
  </section>`;
}

/** Short Overview teaser. Leaves the unlock "Coming next" card alone. */
export function comingUpTeaserHtml(view: PlayerView): string {
  const items = (view.comingUp ?? []).slice(0, 2);
  if (items.length === 0) return "";
  return `<div class="coming-next-card coming-up-teaser" data-testid="coming-up-teaser">
    <p class="coming-next-kicker">Coming up</p>
    <ol class="season-list">${items.map((item) => itemHtml(item, view.now)).join("")}</ol>
    <a class="coming-next-jump" href="/seasons" data-nav="seasons" data-testid="coming-up-open">Open Seasons</a>
  </div>`;
}
