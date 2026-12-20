import "../test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  SHIPS,
  createUniverse,
  joinUniverse,
  playerView,
  type PlayerView,
} from "@starhold/game";
import { session } from "../session";
import {
  comingNextCardHtml,
  dashboardHtml,
  firstLaunchBannerHtml,
} from "./render-dashboard";

const NOW = Date.UTC(2026, 10, 8, 16, 0, 0);

function freshView(): PlayerView {
  const universe = createUniverse("Coming next", 1);
  const { player } = joinUniverse(universe, "Rookie", NOW);
  return playerView(universe, player.id, NOW);
}

describe("coming next card", () => {
  it("renders the early unlock on the overview used at desktop and phone widths", () => {
    const view = freshView();
    const html = dashboardHtml(
      view,
      { error: null, notice: null, busy: false },
      null,
      "overview",
    );
    assert.match(html, /data-testid="coming-next"/);
    assert.match(html, new RegExp(SHIPS.colonyShip.name));
    assert.match(html, /data-testid="coming-next-progress"/);
    assert.match(html, /aria-valuenow="0"/);
    assert.match(html, /data-testid="coming-next-missing"/);
    assert.match(html, /Shipyard level 2/);
    assert.match(html, /data-testid="coming-next-jump"/);
    assert.match(html, /data-nav="shipyard"/);
    assert.match(html, /Open Shipyard/);
    const card = comingNextCardHtml(view);
    assert.equal(card.includes("style=\"width:"), true);
    assert.doesNotMatch(card, /width:\s*\d{3,}px/);
  });

  it("renders a late unlock and a first-expedition story on the same overview", () => {
    const view = freshView();
    view.nextUnlock = {
      id: "ship:worldEater",
      name: SHIPS.worldEater.name,
      flavor: SHIPS.worldEater.description,
      progressPercent: 98,
      prerequisites: [
        { label: "Shipyard level 15", met: false, have: 14, need: 15 },
      ],
      targetNavPage: "shipyard",
    };
    view.firstExpeditionCard = {
      reportId: "x1",
      summary: "First expedition — a silent derelict opened its hold.",
      cargo: { metal: 2000, crystal: 1200, deuterium: 400 },
      ships: [
        { name: "Recon Drone", count: 2 },
        { name: "Mining Freighter", count: 1 },
      ],
    };
    const html = dashboardHtml(
      view,
      { error: null, notice: null, busy: false },
      null,
      "overview",
    );
    assert.match(html, /data-coming-next-id="ship:worldEater"/);
    assert.match(html, /98%/);
    assert.match(html, /data-testid="first-expedition-card"/);
    assert.match(html, /data-testid="first-expedition-open"/);
    assert.match(html, /data-nav="messages"/);
    const queues = html.indexOf("Build queues");
    const card = html.indexOf('data-testid="coming-next"');
    const story = html.indexOf('data-testid="first-expedition-card"');
    assert.ok(story >= 0 && card > story && queues > card);
  });

  it("shows the lift-off banner only while the launch window is open", () => {
    const previous = session.firstLaunchUntil;
    session.firstLaunchUntil = 5_000;
    try {
      const shown = firstLaunchBannerHtml(4_999);
      assert.match(shown, /data-testid="first-launch-banner"/);
      assert.match(shown, /First launch/);
      assert.match(shown, /<svg/);
      assert.equal(firstLaunchBannerHtml(5_000), "");
    } finally {
      session.firstLaunchUntil = previous;
    }
  });

  it("keeps the phone rules in CSS for 390px and reduced motion", () => {
    const css = readFileSync(
      fileURLToPath(new URL("./styles-panels.css", import.meta.url)),
      "utf8",
    );
    assert.match(css, /@media \(max-width: 640px\)/);
    assert.match(css, /min-height: 44px/);
    assert.match(css, /max-width: 100%/);
    assert.match(css, /width: min\(28rem, calc\(100vw - 1\.5rem\)\)/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(css, /animation: none/);
    assert.match(css, /first-launch-lift 1\.2s/);
  });
});
