import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  empireColonyCap,
  maxColonies,
  maxExpeditions,
} from "./formulas.js";
import type { PlanetState, PlayerState, UniverseState } from "./types.js";
import {
  captureMiniPlanet,
  createMiniPlanet,
  discoverMiniPlanet,
} from "./world-mini.js";
import {
  advanceUniverse,
  alienBaseAtCoords,
  colonyCapCount,
  createUniverse,
  galaxyViewFor,
  highscoresBoard,
  joinUniverse,
  launchFleet,
  midgameBriefingFor,
  ownedPlanetCount,
  pirateBaseAtCoords,
  setOnboardingDismissed,
} from "./world.js";

const CAP_ERROR =
  /Colony limit reached \(Stellar Cartography → 1 world per 3 levels, \d+ worlds?; mini planets do not count\)\./;

function setClass(player: PlayerState, classId: "expansionist" | null): void {
  player.playerClass = {
    classId,
    chosenAt: classId ? 1 : null,
    changeCount: 0,
    lastChangeAt: null,
  };
}

function addRegular(
  universe: UniverseState,
  playerId: string,
  home: PlanetState,
  slot: number,
): PlanetState {
  const colony: PlanetState = {
    ...structuredClone(home),
    id: `cap_reg_${playerId}_${slot}`,
    name: `Holding ${slot}`,
    coords: { galaxy: home.coords.galaxy, system: 80, slot },
    kind: "planet",
    parentPlanetId: null,
    moonId: null,
    ownerPlayerId: playerId,
    buildQueue: [],
    shipQueue: [],
    defenseQueue: [],
  };
  delete colony.flags;
  universe.planets[colony.id] = colony;
  const player = universe.players[playerId]!;
  player.planetIds.push(colony.id);
  return colony;
}

function addMoon(universe: UniverseState, playerId: string, home: PlanetState): void {
  const moon: PlanetState = {
    ...structuredClone(home),
    id: `cap_moon_${playerId}`,
    name: "Cap Moon",
    kind: "moon",
    parentPlanetId: home.id,
    moonId: null,
    ownerPlayerId: playerId,
    buildQueue: [],
    shipQueue: [],
    defenseQueue: [],
  };
  delete moon.flags;
  home.moonId = moon.id;
  universe.planets[moon.id] = moon;
  universe.players[playerId]!.planetIds.push(moon.id);
}

function emptySlots(
  universe: UniverseState,
  playerId: string,
  home: PlanetState,
  count: number,
): { galaxy: number; system: number; slot: number }[] {
  const found: { galaxy: number; system: number; slot: number }[] = [];
  for (let system = home.coords.system; system <= home.coords.system + 4; system++) {
    const galaxy = galaxyViewFor(universe, playerId, home.coords.galaxy, system);
    for (const slot of galaxy.slots) {
      if (slot.planetId) continue;
      if (pirateBaseAtCoords(universe, slot.coords)) continue;
      if (alienBaseAtCoords(universe, slot.coords)) continue;
      found.push(slot.coords);
      if (found.length >= count) return found;
    }
  }
  throw new Error(`needed ${count} empty slots, found ${found.length}`);
}

describe("B7-227 colony cap", () => {
  it("is 1 + floor(level/3), keeps bonuses, and ignores minis and moons", () => {
    const universe = createUniverse("Cap Table", 1, 1, {
      lazySeed: true,
      now: 1_700_000_000_000,
    });
    const joined = joinUniverse(universe, "Cartographer", 1_700_000_000_000);
    const player = universe.players[joined.player.id]!;
    const home = universe.planets[joined.planet.id]!;
    setOnboardingDismissed(universe, player.id, true);

    assert.equal(maxColonies(-4), 1);
    assert.equal(maxColonies(0), 1);
    assert.equal(maxExpeditions(-4), 1);
    assert.equal(maxExpeditions(0), 1);

    for (let i = 0; i < 8; i++) {
      const mini = createMiniPlanet(universe.seed ?? universe.id, 3, 10, 20 + i, 1_700_000_000_000);
      mini.ownerPlayerId = player.id;
      universe.planets[mini.id] = mini;
      if (!universe.miniPlanetIds) universe.miniPlanetIds = [];
      universe.miniPlanetIds.push(mini.id);
      player.planetIds.push(mini.id);
    }
    addMoon(universe, player.id, home);

    // Prototype: highscores and the extra-colony card still count minis.
    // The colony slot count does not, and a moon changes neither.
    assert.equal(colonyCapCount(universe, player.id), 1);
    assert.equal(ownedPlanetCount(universe, player.id), 9);
    assert.equal(
      highscoresBoard(universe).find((row) => row.playerId === player.id)?.planetCount,
      9,
    );
    const briefing = midgameBriefingFor(universe, player);
    assert.equal(briefing?.find((card) => card.id === "extraColony")?.completed, true);

    const beforeMoreMinis = colonyCapCount(universe, player.id);
    for (let i = 0; i < 20; i++) {
      const mini = createMiniPlanet(universe.seed ?? universe.id, 4, 11, 20 + (i % 10), 1_700_000_000_000, "standard");
      // Distinct systems so ids do not collide.
      mini.coords = { galaxy: 4, system: 12 + i, slot: 21 };
      mini.id = `mini:4:${12 + i}:21`;
      mini.ownerPlayerId = player.id;
      universe.planets[mini.id] = mini;
      universe.miniPlanetIds!.push(mini.id);
      player.planetIds.push(mini.id);
    }
    assert.equal(colonyCapCount(universe, player.id), beforeMoreMinis);
    assert.equal(ownedPlanetCount(universe, player.id), 29);

    addRegular(universe, player.id, home, 2);
    addRegular(universe, player.id, home, 3);
    assert.equal(colonyCapCount(universe, player.id), 3);
    assert.equal(ownedPlanetCount(universe, player.id), 31);

    for (let level = 0; level <= 30; level++) {
      for (const expansionist of [false, true]) {
        for (const beacon of [false, true]) {
          player.research.astrophysics = level;
          setClass(player, expansionist ? "expansionist" : null);
          home.ships.frontierBeacon = beacon ? 1 : 0;
          const base = 1 + Math.floor(level / 3);
          assert.equal(maxColonies(level), base);
          assert.equal(maxExpeditions(level), 1 + level);
          assert.equal(
            empireColonyCap(player, universe, maxColonies),
            base + (expansionist ? 2 : 0) + (beacon ? 1 : 0),
          );
          assert.equal(colonyCapCount(universe, player.id), 3);
        }
      }
    }
  });

  it("allows a regular colony under the cap and refuses one at or above it", () => {
    const universe = createUniverse("Cap Launch", 8, 8, {
      lazySeed: true,
      now: 1_810_000_000_000,
    });
    universe.skipNpcRaids = true;
    const joined = joinUniverse(universe, "Founder", 1_810_000_000_000);
    const player = universe.players[joined.player.id]!;
    const home = universe.planets[joined.planet.id]!;
    // B7-227: one extra world needs Stellar Cartography 3 (cap 2).
    player.research.astrophysics = 3;
    player.research.computerTech = 4;
    home.ships.colonyShip = 3;
    home.resources.deuterium = 80_000;
    assert.equal(empireColonyCap(player, universe, maxColonies), 2);
    assert.equal(colonyCapCount(universe, player.id), 1);

    const [first, second] = emptySlots(universe, player.id, home, 2);
    const below = launchFleet(universe, {
      playerId: player.id,
      mission: "colonize",
      targetCoords: first,
      ships: { colonyShip: 1 },
      now: 1_810_000_100,
    });
    assert.equal(below.ok, true, below.ok ? "" : below.error);
    if (!below.ok) return;
    advanceUniverse(universe, below.fleet.arrivesAt);
    assert.equal(colonyCapCount(universe, player.id), 2);
    assert.equal(player.planetIds.length, 2);

    home.ships.colonyShip = 1;
    home.resources.deuterium = 80_000;
    const atCap = launchFleet(universe, {
      playerId: player.id,
      mission: "colonize",
      targetCoords: second,
      ships: { colonyShip: 1 },
      now: below.fleet.arrivesAt + 10,
    });
    assert.equal(atCap.ok, false);
    if (atCap.ok) return;
    assert.match(atCap.error, CAP_ERROR);
    assert.match(atCap.error, /2 worlds/);
    assert.equal(colonyCapCount(universe, player.id), 2);

    const kept = [...player.planetIds];
    const mines = Object.fromEntries(
      kept.map((id) => [id, universe.planets[id]!.buildings.metalMine]),
    );
    addRegular(universe, player.id, home, 6);
    addRegular(universe, player.id, home, 7);
    assert.ok(colonyCapCount(universe, player.id) > empireColonyCap(player, universe, maxColonies));
    const [third] = emptySlots(universe, player.id, home, 1);
    home.ships.colonyShip = 1;
    const over = launchFleet(universe, {
      playerId: player.id,
      mission: "colonize",
      targetCoords: third,
      ships: { colonyShip: 1 },
      now: below.fleet.arrivesAt + 20,
    });
    assert.equal(over.ok, false);
    if (!over.ok) assert.match(over.error, CAP_ERROR);
    for (const id of kept) {
      assert.equal(universe.planets[id]!.buildings.metalMine, mines[id]);
      assert.equal(player.planetIds.includes(id), true);
    }
  });

  it("colonizes and captures minis while over the regular cap", () => {
    const universe = createUniverse("Cap Mini", 8, 8, {
      lazySeed: true,
      now: 1_820_000_000_000,
    });
    universe.skipNpcRaids = true;
    const joined = joinUniverse(universe, "Drifter", 1_820_000_000_000);
    const foe = joinUniverse(universe, "Holder", 1_820_000_000_001);
    const player = universe.players[joined.player.id]!;
    const home = universe.planets[joined.planet.id]!;
    player.research.astrophysics = 0;
    player.research.computerTech = 4;
    addRegular(universe, player.id, home, 4);
    assert.ok(colonyCapCount(universe, player.id) > empireColonyCap(player, universe, maxColonies));
    const regulars = colonyCapCount(universe, player.id);

    const mini = createMiniPlanet(universe.seed ?? universe.id, home.coords.galaxy, 60, 22, 1_820_000_000_000);
    universe.planets[mini.id] = mini;
    if (!universe.miniPlanetIds) universe.miniPlanetIds = [];
    universe.miniPlanetIds.push(mini.id);
    discoverMiniPlanet(universe, player.id, mini.id, 1_820_000_000_000);
    home.ships.colonyShip = 1;
    home.resources.deuterium = 80_000;
    const claimed = launchFleet(universe, {
      playerId: player.id,
      mission: "colonize",
      targetCoords: { ...mini.coords },
      ships: { colonyShip: 1 },
      now: 1_820_000_100,
    });
    assert.equal(claimed.ok, true, claimed.ok ? "" : claimed.error);
    if (!claimed.ok) return;
    advanceUniverse(universe, claimed.fleet.arrivesAt);
    assert.equal(universe.planets[mini.id]!.ownerPlayerId, player.id);
    assert.equal(colonyCapCount(universe, player.id), regulars);

    const prize = createMiniPlanet(
      universe.seed ?? universe.id,
      home.coords.galaxy,
      61,
      23,
      1_820_000_000_000,
      "standard",
    );
    prize.ownerPlayerId = foe.player.id;
    prize.buildings.metalMine = 4;
    prize.resources = { metal: 900, crystal: 800, deuterium: 700 };
    universe.planets[prize.id] = prize;
    universe.miniPlanetIds.push(prize.id);
    foe.player.planetIds.push(prize.id);
    const captured = captureMiniPlanet(universe, player.id, prize, undefined, claimed.fleet.arrivesAt);
    assert.equal(captured.ok, true);
    assert.equal(prize.ownerPlayerId, player.id);
    assert.equal(prize.buildings.metalMine, 4);
    assert.equal(prize.resources.crystal, 800);
    assert.equal(colonyCapCount(universe, player.id), regulars);

    const fortress = createMiniPlanet(
      universe.seed ?? universe.id,
      home.coords.galaxy,
      62,
      24,
      1_820_000_000_000,
      "fortress",
    );
    fortress.ownerPlayerId = player.id;
    universe.planets[fortress.id] = fortress;
    universe.miniPlanetIds.push(fortress.id);
    player.planetIds.push(fortress.id);
    const second = createMiniPlanet(
      universe.seed ?? universe.id,
      home.coords.galaxy,
      63,
      25,
      1_820_000_000_000,
      "fortress",
    );
    second.ownerPlayerId = foe.player.id;
    universe.planets[second.id] = second;
    const blocked = captureMiniPlanet(universe, player.id, second);
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.match(blocked.error, /Moving Fortress/);
    assert.equal(colonyCapCount(universe, player.id), regulars);
  });

  it("does not let two in-flight regular colonies both exceed the cap", () => {
    const universe = createUniverse("Cap Race", 8, 8, {
      lazySeed: true,
      now: 1_830_000_000_000,
    });
    universe.skipNpcRaids = true;
    const joined = joinUniverse(universe, "Racer", 1_830_000_000_000);
    const player = universe.players[joined.player.id]!;
    const home = universe.planets[joined.planet.id]!;
    player.research.astrophysics = 3;
    player.research.computerTech = 4;
    home.ships.colonyShip = 2;
    home.resources.deuterium = 80_000;
    const [a, b] = emptySlots(universe, player.id, home, 2);
    const now = 1_830_000_100;
    const first = launchFleet(universe, {
      playerId: player.id,
      mission: "colonize",
      targetCoords: a,
      ships: { colonyShip: 1 },
      now,
    });
    const second = launchFleet(universe, {
      playerId: player.id,
      mission: "colonize",
      targetCoords: b,
      ships: { colonyShip: 1 },
      now,
    });
    assert.equal(first.ok, true, first.ok ? "" : first.error);
    assert.equal(second.ok, true, second.ok ? "" : second.error);
    if (!first.ok || !second.ok) return;
    const when = Math.max(first.fleet.arrivesAt, second.fleet.arrivesAt);
    advanceUniverse(universe, when);
    assert.equal(colonyCapCount(universe, player.id), 2);
    assert.equal(player.planetIds.length, 2);
    const returning = Object.values(universe.fleets).filter(
      (fleet) => fleet.ownerPlayerId === player.id && fleet.mission === "colonize",
    );
    assert.equal(returning.length, 1);
    assert.equal(returning[0]!.phase, "returning");
    assert.ok((returning[0]!.ships.colonyShip ?? 0) >= 1);
  });
});
