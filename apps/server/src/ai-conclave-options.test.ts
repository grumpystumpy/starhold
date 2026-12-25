import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createUniverse,
  joinUniverse,
  queueResearch,
  type PlanetState,
} from "@starhold/game";
import { getAgentOptions } from "./agent-tools.js";

function stock(planet: PlanetState, now: number): void {
  planet.resources = { metal: 9e12, crystal: 9e12, deuterium: 9e12 };
  planet.fieldsCap = 400;
  planet.lastTickAt = now;
}

describe("AI Conclave connector preview", () => {
  it("shows the research cost and time that are charged", () => {
    const now = Date.now();
    const universe = createUniverse("Conclave options", 1);
    const { player } = joinUniverse(universe, "Options", now);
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
    owner.research.researchNetwork = 1;

    const chargedUniverse = structuredClone(universe);
    const charged = queueResearch(chargedUniverse, owner.id, "energyTech", now);
    assert.equal(charged.ok, true, charged.ok ? "" : charged.error);
    const item = chargedUniverse.players[owner.id]!.researchQueue[0]!;

    const options = getAgentOptions(universe, owner.id, { all: true });
    const research = options.research as Array<{
      id: string;
      c: { m: number; c: number; d: number };
      sec: number;
    }>;
    const row = research.find((entry) => entry.id === "energyTech");
    assert.ok(row);
    assert.deepEqual(row.c, {
      m: item.paidCost.metal,
      c: item.paidCost.crystal,
      d: item.paidCost.deuterium,
    });
    assert.equal(row.sec, item.workSeconds);
  });
});
