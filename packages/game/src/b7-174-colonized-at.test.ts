import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createUniverse, joinUniverse, playerView } from "./index.js";

describe("ownedPlanets colonizedAt", () => {
  it("copies colonizedAt when present and omits it on an older homeworld", () => {
    const now = 1_700_000_000_000;
    const universe = createUniverse("Stamp", 1);
    const { player, planet } = joinUniverse(universe, "Stamp", now);
    const bare = playerView(universe, player.id, now).ownedPlanets[0]!;
    assert.equal("colonizedAt" in bare, false);

    universe.planets[planet.id]!.colonizedAt = now - 5_000;
    const stamped = playerView(universe, player.id, now).ownedPlanets[0]!;
    assert.equal(stamped.colonizedAt, now - 5_000);
  });
});
