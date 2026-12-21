import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createUniverse, joinUniverse, playerView, type PlayerTradeList } from "@starhold/game";
import { setMarketBook } from "./market-panel";
import { goalsPageHtml } from "./render-goals";
import { pageHtml } from "./render-pages";
import { shopPageHtml } from "./render-shop";

describe("colonies pack UI", () => {
  it("shows colony relocation only on a non-home planet and zeroes the logbook", () => {
    const universe = createUniverse("Relocate UI", 1, 1, { lazySeed: true });
    const joined = joinUniverse(universe, "Viewer", 170_000_000);
    const home = playerView(universe, joined.player.id, 170_000_000);
    const homeHtml = pageHtml("overview", home, false, null);
    assert.doesNotMatch(homeHtml, /data-testid="colony-relocate"/);

    const colony = structuredClone(home.planet);
    colony.id = "col_ui";
    colony.name = "Far Reach";
    colony.kind = "planet";
    home.player.planetIds = [...home.player.planetIds, colony.id];
    home.planet = colony;
    const colonyHtml = pageHtml("overview", home, false, null);
    assert.match(colonyHtml, /data-testid="colony-relocate"/);
    assert.match(colonyHtml, /data-testid="colony-relocate-cost"/);
    assert.match(colonyHtml, /20,000 deuterium/);
    assert.match(colonyHtml, /data-testid="colony-relocate-submit"/);

    const goals = goalsPageHtml(home, false, "UTC");
    assert.match(goals, /data-testid="expedition-logbook"/);
    assert.match(goals, /data-testid="logbook-total">Expeditions 0/);
    assert.match(goals, /data-testid="logbook-modules">Modules found 0/);
    assert.match(goals, /data-testid="logbook-best-haul">Best haul 0/);
  });

  it("renders a supply pledge with a Fill button on the market tab", () => {
    const universe = createUniverse("Pledge UI", 1, 1, { lazySeed: true });
    const joined = joinUniverse(universe, "Pledger", 170_000_000);
    const view = playerView(universe, joined.player.id, 170_000_000);
    const book: PlayerTradeList = {
      callerPlayerId: joined.player.id,
      feePercent: 10,
      minAmount: 1000,
      maxOpenPerPlayer: 3,
      dailyCap: 1_000_000,
      dailyUsed: 0,
      newbie: false,
      openOwn: 1,
      offers: [
        {
          id: "trd_pledge",
          posterPlayerId: "other",
          posterName: "Other",
          planetId: "plnt_other",
          offerResource: "crystal",
          offerAmount: 4_000,
          requestResource: "metal",
          requestAmount: 10_000,
          createdAt: view.now,
          expiresAt: view.now + 48 * 60 * 60 * 1000,
          acceptorReceives: 3_600,
          posterReceives: 9_000,
          kind: "pledge",
          own: false,
          acceptBlock: null,
          cancelBlock: "Only the poster can cancel this offer.",
        },
      ],
    };
    setMarketBook(book);
    const html = shopPageHtml(view, false, "market");
    assert.match(html, /data-testid="market-pledge-form"/);
    assert.match(html, /data-testid="market-pledge-post"/);
    assert.match(html, /data-testid="market-offer-trd_pledge"/);
    assert.match(html, /data-testid="market-fill-trd_pledge"/);
    assert.match(html, /needs 10k metal, offering 4k crystal/);
    assert.match(html, />Fill</);
  });
});
