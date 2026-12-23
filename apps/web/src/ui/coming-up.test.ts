import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createUniverse,
  joinUniverse,
  playerView,
  type PlayerView,
} from "@starhold/game";
import { comingUpListHtml, comingUpTeaserHtml } from "./render-coming-up";
import { dashboardHtml, livePageColumnHtml } from "./render-dashboard";
import { seasonsPage } from "./render-seasons";
import { seasonAchievementsHtml } from "./render-season-achievements";

const NOW = Date.UTC(2026, 11, 23, 16, 0, 0);

function freshView(): PlayerView {
  const universe = createUniverse("Coming up ui", 1, 1, { lazySeed: true });
  const { player } = joinUniverse(universe, "Lookout", NOW);
  return playerView(universe, player.id, NOW);
}

describe("coming up and season achievements UI", () => {
  it("renders the seasons calendar soonest first with countdown targets", () => {
    const view = freshView();
    const html = seasonsPage(view, false);
    assert.match(html, /data-testid="coming-up-list"/);
    assert.match(html, /Coming up/);
    assert.match(html, /data-coming-until="/);
    const items = view.comingUp ?? [];
    assert.ok(items.length >= 4);
    const first = html.indexOf(`data-testid="coming-up-${items[0]!.id}"`);
    const second = html.indexOf(`data-testid="coming-up-${items[1]!.id}"`);
    assert.ok(first >= 0 && second > first);
  });

  it("shows season achievement tiers on the seasons page", () => {
    const view = freshView();
    const html = seasonsPage(view, false);
    assert.match(html, /data-testid="season-achievements"/);
    assert.match(html, /data-testid="season-achievement-seasonExpeditions"/);
    assert.match(html, /Lane Cadet/);
    assert.match(html, /Skin · Drift lane pennant/);
    assert.doesNotMatch(html, /Skin · drift-lane-pennant/);
    assert.match(html, /titles and planet skins only/);
    assert.match(html, /Destroy pirate or alien bases this month/);
    assert.match(seasonAchievementsHtml(view), /Tier 1/);
  });

  it("adds an overview teaser without replacing the coming-next unlock card", () => {
    const view = freshView();
    const html = dashboardHtml(
      view,
      { error: null, notice: null, busy: false },
      null,
      "overview",
    );
    assert.match(html, /data-testid="coming-next"/);
    assert.match(html, /data-testid="coming-up-teaser"/);
    assert.match(comingUpTeaserHtml(view), /Open Seasons/);
    assert.match(comingUpListHtml(view), /Daily goal reset/);
  });

  it("keeps the Coming next card and Coming up teaser on the live-update column", () => {
    const view = freshView();
    const live = livePageColumnHtml(view, false, null, "overview");
    assert.match(live, /data-testid="coming-next"/);
    assert.match(live, /data-testid="coming-up-teaser"/);
    const queues = live.indexOf("Build queues");
    const teaser = live.indexOf('data-testid="coming-up-teaser"');
    assert.ok(teaser >= 0 && queues > teaser);
  });
});
