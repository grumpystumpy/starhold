import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  UNIVERSE_SCHEMA_VERSION,
  allianceBonusesForPlayer,
  allianceClassBonuses,
  createAlliance,
  createUniverse,
  fleetCargoCapacity,
  fuelCostOneWay,
  joinUniverse,
  launchFleet,
  migrateOrResetUniverse,
  normalizeFleetShips,
  playerView,
  queueBuildingUpgrade,
  queueDefenseBuild,
  queueShipBuild,
  setAllianceClass,
} from "./index.js";
import { graduateNewbieProtection } from "./world-protection.js";
import type { UniverseState } from "./types.js";

function readUniverse(name: string): UniverseState {
  const path = fileURLToPath(
    new URL(`../../../apps/server/src/fixtures/${name}`, import.meta.url),
  );
  return JSON.parse(readFileSync(path, "utf8")) as UniverseState;
}

function freeSlot(
  universe: UniverseState,
  galaxy: number,
  system: number,
): number {
  const used = new Set(
    Object.values(universe.planets)
      .filter((p) => p.coords.galaxy === galaxy && p.coords.system === system)
      .map((p) => p.coords.slot),
  );
  for (let slot = 1; slot <= 15; slot += 1) {
    if (!used.has(slot)) return slot;
  }
  throw new Error("no free slot");
}

describe("B7-149 queue head completesAt", () => {
  it("B7-149 copies completesAt onto each queue head and leaves it off when the item has none", () => {
    const now = 90_000_000;
    const universe = createUniverse("Queue heads", 1);
    const { player, planet } = joinUniverse(universe, "Builder", now);
    const body = universe.planets[planet.id]!;
    body.buildings.shipyard = 8;
    body.resources = { metal: 5_000_000, crystal: 5_000_000, deuterium: 5_000_000 };
    body.lastTickAt = now;
    assert.equal(queueBuildingUpgrade(universe, player.id, "metalMine", now).ok, true);
    assert.equal(queueShipBuild(universe, player.id, "scout", 2, now + 1).ok, true);
    assert.equal(
      queueDefenseBuild(universe, player.id, "needleTurret", 3, now + 2).ok,
      true,
    );
    const view = playerView(universe, player.id, now + 2, undefined, undefined, {
      skipUniverseTick: true,
    });
    const owned = view.ownedPlanets.find((p) => p.id === planet.id)!;
    assert.equal(owned.buildQueueHead?.buildingId, "metalMine");
    assert.equal(
      owned.buildQueueHead?.completesAt,
      universe.planets[planet.id]!.buildQueue[0]!.completesAt,
    );
    assert.equal(typeof owned.buildQueueHead?.completesAt, "number");
    assert.equal(owned.shipQueueHead?.shipId, "scout");
    assert.equal(owned.shipQueueHead?.count, 2);
    assert.equal(
      owned.shipQueueHead?.completesAt,
      universe.planets[planet.id]!.shipQueue[0]!.completesAt,
    );
    assert.equal(owned.defenseQueueHead?.defenseId, "needleTurret");
    assert.equal(owned.defenseQueueHead?.count, 3);
    assert.equal(typeof owned.defenseQueueHead?.completesAt, "number");

    const stored = universe.planets[planet.id]!.buildQueue[0]!;
    const without = { ...stored } as { completesAt?: number };
    delete without.completesAt;
    universe.planets[planet.id]!.buildQueue[0] = without as typeof stored;
    const stripped = playerView(universe, player.id, now + 2, undefined, undefined, {
      skipUniverseTick: true,
    });
    const head = stripped.ownedPlanets.find((p) => p.id === planet.id)!.buildQueueHead;
    assert.equal(head?.buildingId, "metalMine");
    assert.equal(head?.completesAt, undefined);
  });
});

describe("B7-149 hostileInbound targets", () => {
  it("B7-149 targetPlanetId is the moon id and the mini id; empty slots are null; NPC raids are absent", () => {
    const now = 120_000_000;
    const universe = createUniverse("Inbound targets", 1);
    const attacker = joinUniverse(universe, "Raider", now);
    const defender = joinUniverse(universe, "Victim", now + 1);
    const defenderPlayer = universe.players[defender.player.id]!;
    graduateNewbieProtection(universe, defenderPlayer);
    const home = universe.planets[defender.planet.id]!;
    const moon = structuredClone(home);
    moon.id = `${home.id}-moon`;
    moon.kind = "moon";
    moon.name = "Luna";
    moon.parentPlanetId = home.id;
    moon.moonId = null;
    home.moonId = moon.id;
    universe.planets[moon.id] = moon;
    defenderPlayer.planetIds.push(moon.id);

    const mini = structuredClone(home);
    mini.id = `${home.id}-mini`;
    mini.kind = "planet";
    mini.name = "Drift";
    mini.moonId = null;
    mini.parentPlanetId = null;
    mini.flags = { mini: true, miniKind: "standard" };
    mini.coords = {
      galaxy: home.coords.galaxy,
      system: home.coords.system,
      slot: freeSlot(universe, home.coords.galaxy, home.coords.system),
    };
    universe.planets[mini.id] = mini;
    defenderPlayer.planetIds.push(mini.id);

    const attackerPlayer = universe.players[attacker.player.id]!;
    attackerPlayer.research.computerTech = 2;
    const origin = universe.planets[attacker.planet.id]!;
    origin.ships.scout = 4;
    origin.ships.probe = 2;
    origin.resources.deuterium = 100_000;
    origin.lastTickAt = now + 10;

    const raid = launchFleet(
      universe,
      attacker.player.id,
      moon.id,
      "raid",
      { scout: 1 },
      now + 10,
    );
    assert.equal(raid.ok, true, raid.ok ? "" : raid.error);
    const scan = launchFleet(
      universe,
      attacker.player.id,
      mini.id,
      "espionage",
      { probe: 1 },
      now + 11,
    );
    assert.equal(scan.ok, true, scan.ok ? "" : scan.error);

    const emptyAttempt = launchFleet(universe, {
      playerId: attacker.player.id,
      targetPlanetId: "missing-slot",
      mission: "raid",
      ships: { scout: 1 },
      now: now + 12,
    });
    assert.equal(emptyAttempt.ok, false);

    if (!raid.ok) return;
    const empty = structuredClone(universe.fleets[raid.fleet.id]!);
    empty.id = "empty-slot";
    empty.targetPlanetId = null;
    empty.mission = "raid";
    empty.arrivesAt = now + 500_000;
    universe.fleets[empty.id] = empty;

    const pirate = structuredClone(empty);
    pirate.id = "npc-pirate";
    pirate.mission = "pirateRaid";
    pirate.ownerPlayerId = "npc_pirates";
    pirate.targetPlanetId = home.id;
    pirate.targetPlayerId = defender.player.id;
    universe.fleets[pirate.id] = pirate;

    const alien = structuredClone(empty);
    alien.id = "npc-alien";
    alien.mission = "alienRaid";
    alien.ownerPlayerId = "npc_aliens";
    alien.targetPlanetId = home.id;
    alien.targetPlayerId = defender.player.id;
    universe.fleets[alien.id] = alien;

    const view = playerView(universe, defender.player.id, now + 12, undefined, undefined, {
      skipUniverseTick: true,
    });
    const inbound = view.hostileInbound;
    assert.ok(
      inbound.some((fleet) => fleet.mission === "raid" && fleet.targetPlanetId === moon.id),
    );
    assert.ok(
      inbound.some(
        (fleet) => fleet.mission === "espionage" && fleet.targetPlanetId === mini.id,
      ),
    );
    const blank = inbound.find((fleet) => fleet.id === "empty-slot");
    assert.ok(blank);
    assert.equal(blank.targetPlanetId, null);
    assert.equal(
      view.ownedPlanets.some((body) => body.id === blank.targetPlanetId),
      false,
    );
    assert.equal(
      inbound.some(
        (fleet) => fleet.mission === "pirateRaid" || fleet.mission === "alienRaid",
      ),
      false,
    );
    assert.equal(view.ownedPlanets.some((body) => body.isMoon && body.id === moon.id), true);
    assert.equal(view.ownedPlanets.some((body) => body.isMini && body.id === mini.id), true);
    const moonCoords = view.ownedPlanets.find((body) => body.id === moon.id)!.coords;
    const homeCoords = view.ownedPlanets.find((body) => body.id === home.id)!.coords;
    assert.deepEqual(moonCoords, homeCoords);
  });
});

describe("B7-147 alliance ship cost agreement", () => {
  it("B7-147 page allianceClassBonuses.shipCost matches allianceBonusesForPlayer with research", () => {
    const now = 130_000_000;
    const universe = createUniverse("Ship cost", 1);
    const { player } = joinUniverse(universe, "Admiral", now);
    const created = createAlliance(universe, player.id, "Destroyers", "DST", "open", now);
    assert.equal(created.ok, true, created.ok ? "" : created.error);
    const set = setAllianceClass(universe, player.id, "destroyer", now + 1);
    assert.equal(set.ok, true, set.ok ? "" : set.error);
    const before = allianceBonusesForPlayer(universe, player.id, now + 1).shipCost;
    const alliance = universe.alliances![universe.players[player.id]!.allianceId!]!;
    alliance.research = { allianceWeapons: 10, allianceShields: 4, allianceFuel: 3 };
    const page = allianceClassBonuses("destroyer").shipCost;
    const after = allianceBonusesForPlayer(universe, player.id, now + 2).shipCost;
    assert.equal(page, 0.95);
    assert.equal(before, page);
    assert.equal(after, page);
  });
});

describe("B7-147 fuel and cargo versus launchFleet", () => {
  it("B7-147 a client-allowed cargo plan launches with deuterium never below zero", () => {
    const now = 140_000_000;
    const universe = createUniverse("Cargo ok", 1);
    const { player, planet } = joinUniverse(universe, "Hauler", now);
    const home = universe.planets[planet.id]!;
    const colony = structuredClone(home);
    colony.id = `${home.id}-col`;
    colony.name = "Colony";
    colony.moonId = null;
    colony.coords = {
      galaxy: home.coords.galaxy,
      system: home.coords.system,
      slot: freeSlot(universe, home.coords.galaxy, home.coords.system),
    };
    universe.planets[colony.id] = colony;
    universe.players[player.id]!.planetIds.push(colony.id);
    home.ships.hauler = 2;
    const ships = normalizeFleetShips({ hauler: 2 });
    const fuel = fuelCostOneWay(home.coords, colony.coords, ships);
    const cap = fleetCargoCapacity(ships, 0);
    const stock = { metal: 100, crystal: 40, deuterium: fuel + 15 };
    home.resources = { ...stock };
    home.lastTickAt = now + 5;
    const reserve = fuel;
    let left = cap;
    const take = (have: number, hold: number) => {
      const n = Math.max(0, Math.min(left, Math.max(0, have - hold)));
      left -= n;
      return n;
    };
    const cargo = {
      metal: take(stock.metal, 0),
      crystal: take(stock.crystal, 0),
      deuterium: take(stock.deuterium, reserve),
    };
    assert.ok(stock.deuterium - cargo.deuterium >= fuel);
    const launched = launchFleet(universe, {
      playerId: player.id,
      targetPlanetId: colony.id,
      mission: "transport",
      ships: { hauler: 2 },
      cargo,
      now: now + 5,
    });
    assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
    assert.ok(universe.planets[home.id]!.resources.deuterium >= 0);
  });

  it("B7-147 a client-blocked deut cargo plan is rejected or leaves negative deuterium", () => {
    const now = 150_000_000;
    const universe = createUniverse("Cargo neg", 1);
    const { player, planet } = joinUniverse(universe, "Short", now);
    const home = universe.planets[planet.id]!;
    const colony = structuredClone(home);
    colony.id = `${home.id}-col`;
    colony.name = "Away";
    colony.moonId = null;
    colony.coords = {
      galaxy: home.coords.galaxy,
      system: home.coords.system,
      slot: freeSlot(universe, home.coords.galaxy, home.coords.system),
    };
    universe.planets[colony.id] = colony;
    universe.players[player.id]!.planetIds.push(colony.id);
    home.ships.hauler = 10;
    const ships = normalizeFleetShips({ hauler: 10 });
    const fuel = fuelCostOneWay(home.coords, colony.coords, ships);
    assert.ok(fuel >= 2);
    const stockDeut = fuel;
    const cargoDeut = Math.max(1, fuel - 1);
    home.resources = { metal: 0, crystal: 0, deuterium: stockDeut };
    home.lastTickAt = now + 5;
    const clientAllows = stockDeut - cargoDeut >= fuel;
    assert.equal(clientAllows, false);
    const launched = launchFleet(universe, {
      playerId: player.id,
      targetPlanetId: colony.id,
      mission: "transport",
      ships: { hauler: 10 },
      cargo: { deuterium: cargoDeut },
      now: now + 5,
    });
    if (launched.ok) {
      const left = universe.planets[home.id]!.resources.deuterium;
      assert.ok(left < 0, `server deuterium ${left} fuel ${fuel} cargo ${cargoDeut}`);
    } else {
      assert.equal(launched.ok, false);
    }
  });
});

describe("B7-149 old save queues", () => {
  it("B7-149 loads a pre-row save, keeps progress, and renders queue heads without a schema bump", () => {
    const raw = readUniverse("pre-row-save.json");
    assert.equal(raw.schemaVersion, 2);
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    assert.equal(loaded.universe.schemaVersion, UNIVERSE_SCHEMA_VERSION);
    const planetId = "plnt_fixture_row";
    const playerId = "plyr_fixture_row";
    const planet = loaded.universe.planets[planetId]!;
    assert.equal(planet.resources.metal, 123456);
    assert.equal(planet.buildings.metalMine, 7);
    assert.equal(planet.buildQueue[0]?.id, "q_fixture_metal");
    assert.equal(planet.buildQueue[0]?.completesAt, 1_700_003_600_000);
    const t = planet.lastTickAt;
    planet.shipQueue.push({
      id: "q_fixture_ship",
      kind: "ship",
      shipId: "scout",
      count: 2,
      orderedCount: 2,
      enqueuedAt: t,
      workSeconds: 100,
      startedAt: t,
      completesAt: t + 100_000,
      unitSeconds: 50,
      paidCost: { metal: 440, crystal: 160, deuterium: 0 },
    });
    planet.defenseQueue.push({
      id: "q_fixture_def",
      kind: "defense",
      defenseId: "needleTurret",
      count: 4,
      orderedCount: 4,
      enqueuedAt: t,
      workSeconds: 80,
      startedAt: t,
      completesAt: t + 80_000,
      unitSeconds: 20,
      paidCost: { metal: 800, crystal: 0, deuterium: 0 },
    });
    const view = playerView(
      loaded.universe,
      playerId,
      t,
      undefined,
      undefined,
      { skipUniverseTick: true },
    );
    const owned = view.ownedPlanets.find((body) => body.id === planetId)!;
    assert.equal(owned.buildQueueHead?.buildingId, "metalMine");
    assert.equal(owned.buildQueueHead?.completesAt, planet.buildQueue[0]?.completesAt);
    assert.equal(owned.shipQueueHead?.shipId, "scout");
    assert.equal(owned.shipQueueHead?.count, 2);
    assert.equal(owned.shipQueueHead?.completesAt, t + 100_000);
    assert.equal(owned.defenseQueueHead?.defenseId, "needleTurret");
    assert.equal(owned.defenseQueueHead?.count, 4);
    assert.equal(owned.defenseQueueHead?.completesAt, t + 80_000);
    assert.equal(loaded.universe.planets[planetId]!.resources.metal, 123456);
    assert.equal(loaded.universe.schemaVersion, UNIVERSE_SCHEMA_VERSION);
  });
});
