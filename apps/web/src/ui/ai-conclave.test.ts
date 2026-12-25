import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createUniverse,
  joinUniverse,
  playerView,
  queueResearch,
  type PlanetState,
} from "@starhold/game";
import { fmtCost, fmtEta } from "./format";
import { researchRow } from "./render-chrome-rows";
import { resetResearchPayFrom } from "./research-pay";

function stock(planet: PlanetState, now: number): void {
  planet.resources = { metal: 9e12, crystal: 9e12, deuterium: 9e12 };
  planet.fieldsCap = 400;
  planet.lastTickAt = now;
}

describe("AI Conclave research rows", () => {
  it("shows the cost and time that are charged, and leaves moons out of the link", () => {
    const now = Date.now();
    const universe = createUniverse("Conclave rows", 1);
    const { player } = joinUniverse(universe, "Rows", now);
    const owner = universe.players[player.id]!;
    const home = universe.planets[owner.activePlanetId]!;
    stock(home, now);
    home.buildings.researchLab = 4;
    home.buildings.aiConclave = 3;
    const colony = structuredClone(home);
    colony.id = "colony-conclave";
    colony.name = "Colony";
    colony.coords = { ...home.coords, system: home.coords.system + 3 };
    colony.buildings = { ...home.buildings, researchLab: 9, aiConclave: 6 };
    universe.planets[colony.id] = colony;
    owner.planetIds.push(colony.id);
    const moon = structuredClone(home);
    moon.id = "moon-conclave";
    moon.kind = "moon";
    moon.name = "Moon";
    moon.parentPlanetId = home.id;
    moon.buildings = { ...home.buildings, researchLab: 40, aiConclave: 40 };
    universe.planets[moon.id] = moon;
    owner.planetIds.push(moon.id);
    owner.research.researchNetwork = 1;

    const chargedUniverse = structuredClone(universe);
    const charged = queueResearch(chargedUniverse, owner.id, "energyTech", now);
    assert.equal(charged.ok, true, charged.ok ? "" : charged.error);
    const item = chargedUniverse.players[owner.id]!.researchQueue[0]!;

    resetResearchPayFrom();
    const view = playerView(universe, owner.id, now, undefined, undefined, {
      skipUniverseTick: true,
    });
    assert.equal(view.ownedPlanets.find((body) => body.id === home.id)?.aiConclave, 3);
    assert.equal(view.ownedPlanets.find((body) => body.id === colony.id)?.aiConclave, 6);
    assert.equal(view.ownedPlanets.find((body) => body.id === moon.id)?.aiConclave, 40);
    const row = researchRow("energyTech", view, false);
    const cost = fmtCost(item.paidCost).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const time = fmtEta(item.workSeconds).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(row, new RegExp(cost));
    assert.match(row, new RegExp(time));
    assert.equal(/\b(connector|MCP|agent|hidden gate|api key)\b/i.test(row), false);
  });
});
