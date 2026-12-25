import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AI_CONCLAVE_COST_CAP,
  AI_CONCLAVE_COST_PER_LEVEL,
  AI_CONCLAVE_MANUFACTURE_REQ,
  AI_CONCLAVE_NANO_REQ,
  AI_CONCLAVE_TIME_CAP,
  AI_CONCLAVE_TIME_PER_LEVEL,
  BUILDINGS,
  MINI_BUILDING_ORDER,
  MOON_BUILDING_ORDER,
  PLANET_BUILDING_ORDER,
  RESEARCH,
  aiConclaveCostFactor,
  aiConclaveTimeFactor,
  buildingAllowedOn,
  buildingUpgradeCost,
  buildingUpgradeSeconds,
  chargedResearchSeconds,
  createUniverse,
  joinUniverse,
  linkedAiConclaveLevel,
  previewBuildingUpgrade,
  queueBuildingUpgrade,
  queueResearch,
  researchUpgradeCost,
  researchUpgradeSeconds,
  type PlanetState,
  type PlayerState,
  type UniverseState,
} from "./index.js";

function freshWorld(name: string, now: number) {
  const universe = createUniverse(name, 1);
  const { player } = joinUniverse(universe, name, now);
  const owner = universe.players[player.id]!;
  const planet = universe.planets[owner.activePlanetId]!;
  planet.resources = { metal: 1e15, crystal: 1e15, deuterium: 1e15 };
  planet.fieldsCap = 400;
  planet.lastTickAt = now;
  planet.buildings.shipyard = 10;
  planet.buildings.researchLab = 1;
  return { universe, player: owner, planet, now };
}

function addBody(
  universe: UniverseState,
  player: PlayerState,
  template: PlanetState,
  id: string,
  conclave: number,
  kind: PlanetState["kind"] = "planet",
): PlanetState {
  const body = structuredClone(template);
  body.id = id;
  body.name = id;
  body.kind = kind;
  body.parentPlanetId = kind === "moon" ? template.id : null;
  body.moonId = null;
  body.coords = {
    ...template.coords,
    system: template.coords.system + player.planetIds.length,
  };
  body.buildings.aiConclave = conclave;
  body.lastTickAt = template.lastTickAt;
  universe.planets[id] = body;
  player.planetIds.push(id);
  return body;
}

describe("AI Conclave", () => {
  it("uses 5% time and 1% cost per level", () => {
    assert.equal(AI_CONCLAVE_TIME_PER_LEVEL, 0.05);
    assert.equal(AI_CONCLAVE_COST_PER_LEVEL, 0.01);
    assert.equal(aiConclaveTimeFactor(0), 1);
    assert.equal(aiConclaveCostFactor(0), 1);
    assert.equal(aiConclaveTimeFactor(-3), 1);
    assert.equal(aiConclaveCostFactor(0.9), 1);
    for (const level of [1, 4, 10, 14]) {
      assert.equal(aiConclaveTimeFactor(level), 1 - 0.05 * level);
      assert.equal(aiConclaveCostFactor(level), 1 - 0.01 * level);
    }
  });

  it("caps time at 75% and cost at 25%", () => {
    assert.equal(AI_CONCLAVE_TIME_CAP, 0.75);
    assert.equal(AI_CONCLAVE_COST_CAP, 0.25);
    assert.equal(aiConclaveTimeFactor(15), 0.25);
    assert.equal(aiConclaveTimeFactor(16), 0.25);
    assert.equal(aiConclaveTimeFactor(30), 0.25);
    assert.equal(aiConclaveCostFactor(25), 0.75);
    assert.equal(aiConclaveCostFactor(26), 0.75);
    assert.equal(aiConclaveCostFactor(40), 0.75);
  });

  it("multiplies with the lab instead of replacing it", () => {
    const def = RESEARCH.energyTech;
    const lab = 10;
    const conclave = 10;
    const labFactor = 1 - 0.01 * lab;
    const growth = Math.pow(def.costGrowth, 2);
    const cost = researchUpgradeCost("energyTech", 2, lab, conclave);
    assert.deepEqual(cost, {
      metal: Math.floor(def.baseCost.metal * growth * labFactor * 0.9),
      crystal: Math.floor(def.baseCost.crystal * growth * labFactor * 0.9),
      deuterium: Math.floor(def.baseCost.deuterium * growth * labFactor * 0.9),
    });
    assert.notDeepEqual(cost, researchUpgradeCost("energyTech", 2, lab, 0));
    const seconds = researchUpgradeSeconds("energyTech", 2, lab, conclave);
    assert.equal(
      seconds,
      Math.max(
        1,
        Math.floor(
          def.baseResearchSeconds *
            growth *
            Math.pow(0.97, lab) *
            aiConclaveTimeFactor(conclave),
        ),
      ),
    );
    assert.ok(seconds < researchUpgradeSeconds("energyTech", 2, lab, 0));
  });

  it("catalog curve is the base cost, growth 2.5, and build time", () => {
    assert.equal(BUILDINGS.aiConclave.costGrowth, 2.5);
    assert.deepEqual(BUILDINGS.aiConclave.baseCost, {
      metal: 2_000_000,
      crystal: 1_000_000,
      deuterium: 400_000,
    });
    assert.equal(BUILDINGS.aiConclave.baseBuildSeconds, 7_200);
    assert.deepEqual(buildingUpgradeCost("aiConclave", 0), BUILDINGS.aiConclave.baseCost);
    assert.equal(buildingUpgradeSeconds("aiConclave", 0), 7_200);
    assert.equal(buildingUpgradeSeconds("aiConclave", 4), 7_200 * 2.5 ** 4);
  });

  it("requires Nano Production 15 and Manufacture Line 15, including moons and minis", () => {
    assert.equal(AI_CONCLAVE_NANO_REQ, 15);
    assert.equal(AI_CONCLAVE_MANUFACTURE_REQ, 15);
    assert.equal(PLANET_BUILDING_ORDER.includes("aiConclave"), true);
    assert.equal(MINI_BUILDING_ORDER.includes("aiConclave"), true);
    assert.equal(MOON_BUILDING_ORDER.includes("aiConclave"), false);

    const { universe, player, planet, now } = freshWorld("Conclave req", 8_000_000);
    planet.buildings.chronoLathe = 14;
    planet.buildings.rigFoundry = 15;
    const lowNano = previewBuildingUpgrade(planet, player, "aiConclave", now);
    assert.equal(lowNano.ok, false);
    assert.match(lowNano.ok ? "" : lowNano.error, /Nano Production level 15/);

    planet.buildings.chronoLathe = 15;
    planet.buildings.rigFoundry = 14;
    const lowLine = previewBuildingUpgrade(planet, player, "aiConclave", now);
    assert.equal(lowLine.ok, false);
    assert.match(lowLine.ok ? "" : lowLine.error, /Manufacture Line level 15/);

    planet.buildings.rigFoundry = 15;
    const queued = queueBuildingUpgrade(universe, player.id, "aiConclave", now);
    assert.equal(queued.ok, true, queued.ok ? "" : queued.error);

    const moonWorld = freshWorld("Conclave moon", 8_100_000);
    moonWorld.planet.kind = "moon";
    moonWorld.planet.buildings.chronoLathe = 15;
    moonWorld.planet.buildings.rigFoundry = 15;
    assert.equal(buildingAllowedOn(moonWorld.planet, "aiConclave"), false);
    const moonBlocked = queueBuildingUpgrade(
      moonWorld.universe,
      moonWorld.player.id,
      "aiConclave",
      moonWorld.now,
    );
    assert.equal(moonBlocked.ok, false);
    assert.match(moonBlocked.ok ? "" : moonBlocked.error, /cannot be built on a moon/);

    const miniWorld = freshWorld("Conclave mini", 8_200_000);
    miniWorld.planet.flags = { mini: true };
    miniWorld.planet.buildings.chronoLathe = 14;
    miniWorld.planet.buildings.rigFoundry = 15;
    const miniLow = previewBuildingUpgrade(
      miniWorld.planet,
      miniWorld.player,
      "aiConclave",
      miniWorld.now,
    );
    assert.equal(miniLow.ok, false);
    assert.match(miniLow.ok ? "" : miniLow.error, /Nano Production level 15/);
    miniWorld.planet.buildings.chronoLathe = 15;
    const miniOk = queueBuildingUpgrade(
      miniWorld.universe,
      miniWorld.player.id,
      "aiConclave",
      miniWorld.now,
    );
    assert.equal(miniOk.ok, true, miniOk.ok ? "" : miniOk.error);
  });

  it("links Conclave levels like Research Network and keeps cost on the paying world", () => {
    const { universe, player, planet, now } = freshWorld("Conclave net", 8_300_000);
    planet.buildings.aiConclave = 3;
    planet.buildings.researchLab = 2;
    const high = addBody(universe, player, planet, "colony-high", 8);
    high.buildings.researchLab = 1;
    const mid = addBody(universe, player, planet, "colony-mid", 5);
    mid.buildings.researchLab = 1;
    const moon = addBody(universe, player, planet, "moon-high", 40, "moon");
    moon.buildings.researchLab = 1;
    player.research.researchNetwork = 0;

    assert.equal(linkedAiConclaveLevel(universe, player, planet), 3);
    const local = queueResearch(universe, player.id, "energyTech", now);
    assert.equal(local.ok, true);
    assert.deepEqual(
      player.researchQueue[0]!.paidCost,
      researchUpgradeCost("energyTech", 0, 2, 3),
    );
    assert.equal(
      player.researchQueue[0]!.workSeconds,
      chargedResearchSeconds(universe, player, "energyTech", 0, 2, 3, now),
    );

    player.researchQueue = [];
    planet.resources = { metal: 1e15, crystal: 1e15, deuterium: 1e15 };
    player.research.researchNetwork = 1;
    assert.equal(linkedAiConclaveLevel(universe, player, planet), 13);
    const linked = queueResearch(universe, player.id, "energyTech", now + 1);
    assert.equal(linked.ok, true);
    assert.deepEqual(
      player.researchQueue[0]!.paidCost,
      researchUpgradeCost("energyTech", 0, 2, 3),
    );
    assert.notDeepEqual(
      player.researchQueue[0]!.paidCost,
      researchUpgradeCost("energyTech", 0, 2, 13),
    );
    assert.equal(
      player.researchQueue[0]!.workSeconds,
      chargedResearchSeconds(universe, player, "energyTech", 0, 3, 13, now + 1),
    );
  });

  it("does not reveal a connector gate in player-facing text", () => {
    const { player, planet, now } = freshWorld("Conclave copy", 8_400_000);
    planet.kind = "moon";
    const moon = previewBuildingUpgrade(planet, player, "aiConclave", now);
    planet.kind = "planet";
    planet.buildings.chronoLathe = 1;
    planet.buildings.rigFoundry = 1;
    const req = previewBuildingUpgrade(planet, player, "aiConclave", now);
    const lines = [
      BUILDINGS.aiConclave.name,
      BUILDINGS.aiConclave.description,
      moon.ok ? "" : moon.error,
      req.ok ? "" : req.error,
    ];
    const hidden = /\b(connector|MCP|agent|hidden gate|api key)\b/i;
    for (const line of lines) {
      assert.equal(hidden.test(line), false, line);
    }
    assert.match(BUILDINGS.aiConclave.description, /5%/);
    assert.match(BUILDINGS.aiConclave.description, /1%/);
    assert.match(BUILDINGS.aiConclave.description, /Nano Production 15/);
    assert.match(BUILDINGS.aiConclave.description, /Manufacture Line 15/);
  });
});
