import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { MAP_SYSTEMS, SHIP_ORDER, SHIPS } from "./catalog.js";
import {
  allianceBonusesForPlayer,
  coordDistance,
  emptyFleetShips,
  fleetShipCount,
  fuelCostOneWay,
  shipCost,
  validateSwarmCarry,
} from "./formulas.js";
import type { Coordinates, FleetShips, Resources, UniverseState } from "./types.js";
import {
  applyNpcRaidOnPlanet,
  createAlliance,
  createAlienBase,
  createPirateBase,
  createUniverse,
  joinUniverse,
  launchFleet,
  migrateOrResetUniverse,
  tickPirates,
} from "./world.js";
import { graduateNewbieProtection } from "./test-graduate.js";

/**
 * Ship build costs on main 81db922d51b14f93d4b2497b86f4eac5a0f281e5.
 * Computed with shipCost(id, 1) before FLEET_FUEL_COST_MULT existed.
 */
const SHIP_COST_AT_81DB922: Record<string, Resources> = {
  scout: { metal: 220, crystal: 80, deuterium: 0 },
  hauler: { metal: 480, crystal: 480, deuterium: 0 },
  fastCargo: { metal: 900, crystal: 900, deuterium: 0 },
  bulkCargo: { metal: 1800, crystal: 1200, deuterium: 0 },
  interceptor: { metal: 900, crystal: 250, deuterium: 0 },
  cruiser: { metal: 2400, crystal: 1000, deuterium: 200 },
  bomber: { metal: 3200, crystal: 1800, deuterium: 400 },
  probe: { metal: 0, crystal: 100, deuterium: 0 },
  recycler: { metal: 400, crystal: 200, deuterium: 100 },
  colonyShip: { metal: 800, crystal: 800, deuterium: 200 },
  helioBuoy: { metal: 0, crystal: 2000, deuterium: 500 },
  keelSovereign: { metal: 40000, crystal: 20000, deuterium: 10000 },
  rakeCorsair: { metal: 30000, crystal: 40000, deuterium: 15000 },
  anvilDread: { metal: 60000, crystal: 25000, deuterium: 20000 },
  wardbreaker: { metal: 50000, crystal: 35000, deuterium: 20000 },
  vaultScout: { metal: 2000, crystal: 4000, deuterium: 1000 },
  astrolabeWing: { metal: 3000, crystal: 5000, deuterium: 1500 },
  spoilSkimmer: { metal: 4000, crystal: 2000, deuterium: 2000 },
  lineDrummer: { metal: 5000, crystal: 4000, deuterium: 1000 },
  veinAnchor: { metal: 5000, crystal: 2500, deuterium: 0 },
  gridStake: { metal: 4000, crystal: 4000, deuterium: 500 },
  foundationArk: { metal: 10000, crystal: 10000, deuterium: 5000 },
  frontierBeacon: { metal: 8000, crystal: 6000, deuterium: 4000 },
  voidforgeTitan: { metal: 1500000, crystal: 1200000, deuterium: 400000 },
  worldEater: { metal: 8000000, crystal: 6500000, deuterium: 2500000 },
  swarmDrone: { metal: 50, crystal: 20, deuterium: 0 },
  swarmHarvester: { metal: 100, crystal: 75, deuterium: 25 },
  swarmMothership: { metal: 2500000, crystal: 2000000, deuterium: 750000 },
};

function unroundedFuel(
  origin: Coordinates,
  target: Coordinates,
  ships: Partial<FleetShips>,
): number {
  const distance = Math.max(1, coordDistance(origin, target));
  let fuel = 0;
  for (const id of SHIP_ORDER) {
    fuel += (ships[id] ?? 0) * SHIPS[id].fuelPerDistance * distance;
  }
  return fuel;
}

/** Approved order: one ceil after the product. Floor stays 1. */
function singleCeil(raw: number, fuelMult: number): number {
  const mult = fuelMult > 0 ? fuelMult : 1;
  return Math.max(1, Math.ceil(raw * 0.25 * mult));
}

/** Alternate: ceil the unscaled sum, then multiply. */
function ceilThenMultiply(raw: number, fuelMult: number): number {
  const mult = fuelMult > 0 ? fuelMult : 1;
  return Math.max(1, Math.ceil(Math.ceil(raw) * 0.25 * mult));
}

function readUniverse(name: string): UniverseState {
  const path = fileURLToPath(
    new URL(`../../../apps/server/src/fixtures/${name}`, import.meta.url),
  );
  return JSON.parse(readFileSync(path, "utf8")) as UniverseState;
}

describe("B7-140 player flight fuel", () => {
  it("B7-140 multiplies player flight deuterium by 0.25 and stacks with alliance fuel", async () => {
    const origin = { galaxy: 1, system: 2, slot: 3 };
    const target = { galaxy: 1, system: 2, slot: 8 };
    assert.equal(coordDistance(origin, target), 5);
    const haulers = { hauler: 4 };
    const raw = unroundedFuel(origin, target, haulers);
    assert.equal(raw, 16);

    assert.equal(fuelCostOneWay(origin, target, haulers, 1), singleCeil(raw, 1));
    assert.equal(fuelCostOneWay(origin, target, haulers, 0), singleCeil(raw, 1));
    assert.equal(fuelCostOneWay(origin, target, haulers, -2), singleCeil(raw, 1));

    const allianceMult = 1 / 1.2;
    assert.equal(
      fuelCostOneWay(origin, target, haulers, allianceMult),
      singleCeil(raw, allianceMult),
    );
    const defeatedMult = 1 / 1.15;
    assert.equal(
      fuelCostOneWay(origin, target, haulers, defeatedMult),
      singleCeil(raw, defeatedMult),
    );

    const skimmerOrigin = { galaxy: 2, system: 1, slot: 1 };
    const skimmerTarget = { galaxy: 2, system: 1, slot: 4 };
    const skimmers = { spoilSkimmer: 2 };
    const skimmerRaw = unroundedFuel(skimmerOrigin, skimmerTarget, skimmers);
    assert.equal(skimmerRaw, 9);
    assert.equal(
      fuelCostOneWay(skimmerOrigin, skimmerTarget, skimmers),
      singleCeil(skimmerRaw, 1),
    );

    const probeRaw = unroundedFuel(
      { galaxy: 1, system: 1, slot: 1 },
      { galaxy: 1, system: 1, slot: 2 },
      { probe: 1 },
    );
    assert.ok(probeRaw > 0 && probeRaw < 1);
    assert.equal(
      fuelCostOneWay(
        { galaxy: 1, system: 1, slot: 1 },
        { galaxy: 1, system: 1, slot: 2 },
        { probe: 1 },
      ),
      1,
    );

    const fractional = unroundedFuel(
      { galaxy: 4, system: 4, slot: 1 },
      { galaxy: 4, system: 4, slot: 2 },
      { scout: 21 },
    );
    assert.equal(fractional, 4.2);
    assert.equal(singleCeil(fractional, allianceMult), 1);
    assert.equal(ceilThenMultiply(fractional, allianceMult), 2);
    assert.equal(
      fuelCostOneWay(
        { galaxy: 4, system: 4, slot: 1 },
        { galaxy: 4, system: 4, slot: 2 },
        { scout: 21 },
        allianceMult,
      ),
      singleCeil(fractional, allianceMult),
    );

    const now = 8_100_000;
    const universe = createUniverse("b7-140-fuel", 1);
    const pilot = joinUniverse(universe, "Pilot", now);
    const foe = joinUniverse(universe, "Foe", now + 1);
    assert.equal(
      createAlliance(universe, pilot.player.id, "Fuel", "FUL", "open", now).ok,
      true,
    );
    const alliance = Object.values(universe.alliances ?? {}).find((row) =>
      Boolean(row.members?.[pilot.player.id]),
    );
    assert.ok(alliance);
    alliance.research = { allianceFuel: 10 };
    const home = universe.planets[pilot.planet.id]!;
    const away = universe.planets[foe.planet.id]!;
    home.coords = origin;
    away.coords = target;
    home.lastTickAt = now + 10;
    away.lastTickAt = now + 10;
    home.resources = { metal: 2_000_000, crystal: 2_000_000, deuterium: 2_000_000 };
    home.ships = emptyFleetShips();
    home.ships.hauler = 4;
    const ally = allianceBonusesForPlayer(universe, pilot.player.id, now + 10);
    assert.ok(Math.abs(ally.fuelMult - allianceMult) < 1e-12);
    const deutBefore = home.resources.deuterium;
    const launched = launchFleet(
      universe,
      pilot.player.id,
      away.id,
      "deploy",
      haulers,
      now + 10,
    );
    assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
    if (!launched.ok) return;
    const paid = deutBefore - universe.planets[home.id]!.resources.deuterium;
    assert.equal(paid, singleCeil(raw, ally.fuelMult));
    assert.equal(paid, fuelCostOneWay(origin, target, haulers, ally.fuelMult));

    alliance.warAftermath = { defeatedUntil: now + 100_000 };
    const penalised = allianceBonusesForPlayer(universe, pilot.player.id, now + 20);
    assert.ok(Math.abs(penalised.fuelMult - defeatedMult) < 1e-12);
    assert.equal(
      fuelCostOneWay(origin, target, haulers, penalised.fuelMult),
      singleCeil(raw, defeatedMult),
    );

    const catalog = await import("./catalog.js");
    const tuning = await import("./data/tuning.js");
    assert.equal(tuning.FLEET_FUEL_COST_MULT, 0.25);
    assert.equal(catalog.FLEET_FUEL_COST_MULT, 0.25);
  });

  it("B7-140 NPC pirate and alien raids do not pay fuelCostOneWay", () => {
    const NOW = 1_700_000_000_000;
    const universe = createUniverse("b7-140-npc", 1, 1, { lazySeed: true });
    universe.skipPirateTopUp = true;
    universe.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    universe.seedCursor = { at: 0, pirates: 0, done: true };
    const { player, planet } = joinUniverse(universe, "Defender", NOW - 10 * 86_400_000);
    player.createdAt = NOW - 10 * 86_400_000;
    player.attackedPiratesAt = NOW - 1000;
    graduateNewbieProtection(universe, player);
    const body = universe.planets[planet.id]!;
    body.buildings = {
      metalMine: 20,
      crystalMine: 20,
      solarPlant: 20,
      metalStorage: 20,
      crystalStorage: 20,
      deutTank: 20,
    };
    body.ships = emptyFleetShips();
    body.ships.scout = 6;
    body.resources = { metal: 80_000, crystal: 40_000, deuterium: 20_000 };
    body.lastTickAt = NOW;
    const base = createPirateBase(
      universe.seed ?? universe.id,
      body.coords.galaxy,
      Math.min(MAP_SYSTEMS, body.coords.system + 1),
      2,
      NOW,
      0,
    );
    base.ships = { ...emptyFleetShips(), scout: 30, interceptor: 12 };
    base.nextRaidAt = NOW;
    base.lastGrewAt = NOW;
    base.lastFreeSpawnAt = NOW;
    universe.pirateBases = { [base.id]: base };
    universe.alienBases = {};
    delete universe.skipNpcRaids;
    const planetDeut = body.resources.deuterium;
    const baseDeut = base.resources.deuterium;
    tickPirates(universe, NOW);
    const fleet = Object.values(universe.fleets).find(
      (row) => row.ownerPlayerId === "npc_pirates" && row.targetPlayerId === player.id,
    );
    assert.ok(fleet);
    assert.equal(fleet.originPirateBaseId, base.id);
    assert.equal(fleet.phase, "outbound");
    assert.equal(fleet.cargo.deuterium, 0);
    const quoted = fuelCostOneWay(base.coords, body.coords, fleet.ships);
    assert.ok(quoted >= 1, `pirate fuel quote ${quoted}`);
    assert.equal(fleetShipCount(fleet.ships) > 0, true);
    assert.equal(universe.planets[body.id]!.resources.deuterium, planetDeut);
    assert.equal(base.resources.deuterium, baseDeut);

    const alienUniverse = createUniverse("b7-140-alien", 1, 1, { lazySeed: true });
    alienUniverse.skipPirateTopUp = true;
    alienUniverse.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    const alienJoin = joinUniverse(alienUniverse, "AlienDefender", NOW);
    graduateNewbieProtection(alienUniverse, alienJoin.player);
    const alienPlanet = alienUniverse.planets[alienJoin.planet.id]!;
    alienPlanet.ships = emptyFleetShips();
    alienPlanet.resources = { metal: 0, crystal: 0, deuterium: 0 };
    alienPlanet.lastTickAt = NOW;
    const alien = createAlienBase(
      alienUniverse,
      alienPlanet.coords.galaxy,
      Math.min(MAP_SYSTEMS, alienPlanet.coords.system + 1),
      3,
      NOW,
      alienJoin.player.id,
      0,
    );
    alien.ships = { ...emptyFleetShips(), interceptor: 20 };
    alien.buildupEndsAt = NOW - 1;
    alienUniverse.alienBases = { [alien.id]: alien };
    const alienDeut = alien.resources.deuterium;
    applyNpcRaidOnPlanet(alienUniverse, alien, alienPlanet, NOW, "alien", () => {});
    const report = Object.values(alienUniverse.reports ?? {}).find(
      (entry) => entry.missionId === alien.id,
    );
    assert.ok(report);
    const alienQuote = fuelCostOneWay(
      alien.coords,
      alienPlanet.coords,
      report.attackerBefore,
    );
    assert.ok(alienQuote >= 1, `alien fuel quote ${alienQuote}`);
    assert.equal(alienPlanet.resources.deuterium, 0);
    assert.equal(alien.resources.deuterium, alienDeut);
    assert.equal(
      Object.values(alienUniverse.fleets).some((row) => row.cargo.deuterium < 0),
      false,
    );
  });

  it("B7-140 ship build costs stay at the 81db922 snapshot", () => {
    assert.deepEqual(
      [...SHIP_ORDER].sort(),
      Object.keys(SHIP_COST_AT_81DB922).sort(),
    );
    for (const id of SHIP_ORDER) {
      const one = SHIP_COST_AT_81DB922[id]!;
      assert.deepEqual(shipCost(id, 1), one, id);
      assert.deepEqual(shipCost(id, 3), {
        metal: one.metal * 3,
        crystal: one.crystal * 3,
        deuterium: one.deuterium * 3,
      });
    }
  });

  it("B7-140 single-ceil prototype never returns 0 and is monotonic versus ceil-then-multiply", () => {
    assert.equal(singleCeil(4.2, 1 / 1.2), 1);
    assert.equal(ceilThenMultiply(4.2, 1 / 1.2), 2);
    assert.equal(singleCeil(0, 1), 1);
    assert.equal(ceilThenMultiply(0, 1), 1);

    const pers = [0, 0.05, 0.2, 0.8, 1, 1.5, 2, 4, 5];
    const mults = [1, 1 / 1.2, 1 / 1.15];
    let rows = 0;
    let disagreements = 0;
    let minSingle = Number.POSITIVE_INFINITY;
    for (const per of pers) {
      for (const mult of mults) {
        for (let count = 0; count <= 40; count++) {
          let previousDistance = 0;
          for (let distance = 1; distance <= 40; distance++) {
            const raw = count * per * distance;
            const single = singleCeil(raw, mult);
            const other = ceilThenMultiply(raw, mult);
            rows += 1;
            if (single !== other) disagreements += 1;
            assert.ok(single >= 1, `single ${single} raw ${raw}`);
            assert.ok(other >= 1, `ceil-then ${other} raw ${raw}`);
            assert.equal(Number.isInteger(single), true);
            if (single < minSingle) minSingle = single;
            assert.ok(single >= previousDistance);
            previousDistance = single;
          }
        }
        for (let distance = 1; distance <= 40; distance++) {
          let previousCount = 0;
          for (let count = 0; count <= 40; count++) {
            const single = singleCeil(count * per * distance, mult);
            assert.ok(single >= previousCount);
            previousCount = single;
          }
        }
      }
    }
    assert.ok(disagreements > 0);
    assert.equal(minSingle, 1);
    console.log(
      `B7-140 ceil experiment rows=${rows} disagreements=${disagreements} minSingle=${minSingle} example raw=4.2 mult=${1 / 1.2} single=${singleCeil(4.2, 1 / 1.2)} ceilThen=${ceilThenMultiply(4.2, 1 / 1.2)}`,
    );
  });

  it("B7-140 old save loads, keeps progress, and pays discounted fuel", () => {
    const raw = readUniverse("pre-row-save.json");
    const planetId = "plnt_fixture_row";
    const playerId = "plyr_fixture_row";
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    const universe = loaded.universe;
    const planet = universe.planets[planetId]!;
    const player = universe.players[playerId]!;
    assert.equal(planet.resources.metal, 123456);
    assert.equal(planet.resources.crystal, 23456);
    assert.equal(planet.resources.deuterium, 3456);
    assert.equal(planet.buildings.metalMine, 7);
    assert.equal(player.research.energyTech, 3);
    assert.equal(player.research.computerTech, 0);
    assert.equal(universe.fleets.flt_fixture_outbound!.ships.scout, 4);
    assert.equal(universe.fleets.flt_fixture_outbound!.phase, "outbound");

    const target = { galaxy: planet.coords.galaxy, system: planet.coords.system, slot: 6 };
    assert.equal(coordDistance(planet.coords, target), 2);
    const ships = { hauler: 4 };
    const fuelRaw = unroundedFuel(planet.coords, target, ships);
    const quoted = fuelCostOneWay(planet.coords, target, ships, 1);
    assert.equal(quoted, singleCeil(fuelRaw, 1));
    const before = planet.resources.deuterium;
    planet.ships.hauler = 4;
    planet.lastTickAt = planet.lastTickAt;
    const launched = launchFleet(universe, {
      playerId,
      mission: "deploy",
      ships,
      targetPlanetId: planetId,
      originPlanetId: planetId,
      now: planet.lastTickAt,
    });
    assert.equal(launched.ok, false);
    if (!launched.ok) assert.match(launched.error, /Fleet slot/);
    assert.equal(planet.resources.deuterium, before);
    assert.equal(planet.resources.metal, 123456);
    assert.equal(planet.buildings.metalMine, 7);
    assert.equal(player.research.energyTech, 3);
    assert.equal(universe.fleets.flt_fixture_outbound!.ships.scout, 4);
  });
});

describe("B7-139 swarm fuel", () => {
  it("B7-139 swarm drone and harvester add no fuel and a swarm-only map floors at 1", () => {
    assert.equal(SHIPS.swarmDrone.fuelPerDistance, 0);
    assert.equal(SHIPS.swarmHarvester.fuelPerDistance, 0);
    assert.equal(SHIPS.swarmMothership.fuelPerDistance, 2);

    const origin = { galaxy: 3, system: 3, slot: 3 };
    const target = { galaxy: 3, system: 4, slot: 9 };
    const alone = fuelCostOneWay(origin, target, { swarmMothership: 1 });
    for (const drones of [0, 1, 17, 400]) {
      for (const harvesters of [0, 2, 80]) {
        assert.equal(
          fuelCostOneWay(origin, target, {
            swarmMothership: 1,
            swarmDrone: drones,
            swarmHarvester: harvesters,
          }),
          alone,
        );
      }
    }
    assert.equal(
      fuelCostOneWay(origin, target, { swarmDrone: 12, swarmHarvester: 4 }),
      1,
    );
    assert.equal(fuelCostOneWay(origin, target, { swarmDrone: 1 }), 1);
    assert.equal(validateSwarmCarry({ swarmDrone: 3, swarmHarvester: 1 }, 0).ok, false);
    const carried = validateSwarmCarry(
      { swarmMothership: 1, swarmDrone: 3, swarmHarvester: 1 },
      0,
    );
    assert.equal(carried.ok, true);

    const now = 9_100_000;
    const universe = createUniverse("b7-139-swarm", 1);
    const pilot = joinUniverse(universe, "Swarm", now);
    const foe = joinUniverse(universe, "Other", now + 1);
    const home = universe.planets[pilot.planet.id]!;
    home.coords = origin;
    universe.planets[foe.planet.id]!.coords = target;
    home.lastTickAt = now + 5;
    universe.planets[foe.planet.id]!.lastTickAt = now + 5;
    home.resources.deuterium = 50_000;
    home.ships = emptyFleetShips();
    home.ships.swarmDrone = 6;
    const deut = home.resources.deuterium;
    const blocked = launchFleet(
      universe,
      pilot.player.id,
      foe.planet.id,
      "deploy",
      { swarmDrone: 6 },
      now + 5,
    );
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.match(blocked.error, /Mothership/);
    assert.equal(home.resources.deuterium, deut);
    assert.equal(home.ships.swarmDrone, 6);
  });
});
