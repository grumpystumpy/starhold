import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createUniverse, joinUniverse, playerView, type PlayerView } from "@starhold/game";
import { pageHtml } from "./render-pages";

function view(): PlayerView {
  const now = 1_700_000_000_000;
  const universe = createUniverse("Lazy", 1);
  const joined = joinUniverse(universe, "Lazy", now);
  return playerView(universe, joined.player.id, now);
}

describe("lazy occasional pages", () => {
  it("shows a loading fallback, then the real page after the chunk loads", async () => {
    Object.assign(globalThis.window, {
      location: { pathname: "/shop", search: "" },
    });
    const current = view();
    assert.match(pageHtml("simulator", current, false, null), /Loading simulator/);
    assert.match(pageHtml("seasons", current, false, null), /Loading seasons/);
    assert.match(pageHtml("alliances", current, false, null), /Loading alliances/);
    assert.match(pageHtml("shop", current, false, null), /Loading shop/);
    assert.doesNotMatch(pageHtml("overview", current, false, null), /Loading /);

    await Promise.all([
      import("./render-combat-sim"),
      import("./render-seasons"),
      import("./render-alliances"),
      import("./render-shop"),
    ]);

    assert.match(pageHtml("simulator", current, false, null), /data-testid="combat-sim"/);
    assert.match(pageHtml("seasons", current, false, null), /data-testid="seasons-panel"/);
    assert.match(pageHtml("alliances", current, false, null), /data-testid="alliances-panel"/);
    assert.match(pageHtml("shop", current, false, null), /data-testid="shop-panel"/);
    assert.match(pageHtml("shop", current, false, null), /data-testid="shop-tab-officers"/);
  });
});
