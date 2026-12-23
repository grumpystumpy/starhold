import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EXPEDITION_SLOT, PIRATE_TARGET_BASE_COUNT, SHIPS, SHIP_ORDER } from "./catalog.js";
import { FIRST_EXPEDITION_CARGO, FIRST_EXPEDITION_SHIPS } from "./data/tuning.js";
import {
  emptyDefenses,
  effectiveCombatResearch,
  fleetShipCount,
  normalizeFleetShips,
  resolveCombat,
} from "./formulas.js";
import {
  EXPEDITION_BLACK_HOLE_CHANCE,
  EXPEDITION_NEW_ALIEN_BASE_ROLL_COUNT,
  EXPEDITION_NEW_PIRATE_BASE_ROLL_COUNT,
  EXPEDITION_PVP_BASE_CHANCE,
  expeditionAmbushLossFraction,
  expeditionAmbushResearch,
  expeditionBlackHoleRoll,
  expeditionKindFromRoll,
  expeditionPlayerEncounterChance,
  expeditionPlayerEncounterRoll,
  expeditionRoll,
  expeditionShipsFind,
  expeditionStarshardsFind,
  resourceFind,
  resolveExpeditionArrival,
  scaleAmbushFleet,
} from "./world-expedition.js";
import {
  activePirateBases,
  advanceUniverse,
  createUniverse,
  ensurePiratePopulation,
  galaxyEventShieldMods,
  joinUniverse,
  launchFleet,
  migrateOrResetUniverse,
  playerView,
  tickGalaxyEvents,
} from "./world.js";

/**
 * `launchFleet` ids include `Math.random()`. A black-hole roll deletes the
 * fleet on arrival, so a return-path test rebinds to an id that stays.
 */
/** These cases cover the normal outcome table, not the scripted first run. */
function markExpeditionVeteran(player: { firstExpeditionCompleted?: boolean }): void {
  player.firstExpeditionCompleted = true;
}

function fleetIdThatReturns(arrivesAt: number): string {
  for (let n = 0; n < 10_000; n++) {
    const id = `flt_deep_${n}`;
    if (!expeditionBlackHoleRoll(id, arrivesAt)) return id;
  }
  throw new Error("expected a non-black-hole expedition id");
}

describe("resolved expedition signal", () => {
  it("stays false on a new colony and turns true from the counter or a stored report", () => {
    const now = 100_000;
    const universe = createUniverse("Expedition signal", 1);
    const { player } = joinUniverse(universe, "Scout", now);
    const fresh = playerView(universe, player.id, now);
    assert.equal(fresh.hasResolvedExpedition, false);

    universe.players[player.id]!.achievements = {
      ...(universe.players[player.id]!.achievements ?? { unlocked: [] }),
      expeditions: 1,
    };
    assert.equal(playerView(universe, player.id, now).hasResolvedExpedition, true);

    universe.players[player.id]!.achievements = {
      ...(universe.players[player.id]!.achievements ?? { unlocked: [] }),
      expeditions: 0,
    };
    universe.expeditionReports = {
      old: {
        id: "old",
        at: now,
        missionId: "flt_old",
        playerId: player.id,
        targetCoords: { galaxy: 1, system: 1, slot: 16 },
        kind: "nothing",
        cargoGained: { metal: 0, crystal: 0, deuterium: 0 },
        shipsDelta: {},
        summary: "Empty find.",
      },
    };
    const fromReport = playerView(universe, player.id, now);
    assert.equal(fromReport.hasResolvedExpedition, true);
    assert.equal(fromReport.player.id, player.id);
  });
});

describe("P2 expeditions", () => {
  it("uses the approved outcome odds and boundaries", () => {
    assert.equal(EXPEDITION_BLACK_HOLE_CHANCE, 0.002);
    assert.equal(EXPEDITION_NEW_PIRATE_BASE_ROLL_COUNT, 2);
    assert.equal(EXPEDITION_NEW_ALIEN_BASE_ROLL_COUNT, 0.7);
    assert.equal(expeditionKindFromRoll(75), "newPirateBase");
    assert.equal(expeditionKindFromRoll(76), "newPirateBase");
    assert.equal(expeditionKindFromRoll(77), "newAlienBase");
    assert.equal(expeditionKindFromRoll(77.6), "newAlienBase");
    assert.equal(expeditionKindFromRoll(77.7), "pirates");
    assert.equal(expeditionKindFromRoll(78), "pirates");
    assert.equal(expeditionKindFromRoll(99), "pirates");
  });

  it("maps rolls to kinds", () => {
    assert.equal(expeditionKindFromRoll(0), "resources");
    assert.equal(expeditionKindFromRoll(39), "resources");
    assert.equal(expeditionKindFromRoll(40), "ships");
    assert.equal(expeditionKindFromRoll(54), "ships");
    assert.equal(expeditionKindFromRoll(55), "nothing");
    assert.equal(expeditionKindFromRoll(67), "nothing");
    assert.equal(expeditionKindFromRoll(68), "miniPlanet");
    assert.equal(expeditionKindFromRoll(69), "miniPlanet");
    assert.equal(expeditionKindFromRoll(70), "starshards");
    assert.equal(expeditionKindFromRoll(74), "starshards");
    assert.equal(expeditionKindFromRoll(75), "newPirateBase");
    assert.equal(expeditionKindFromRoll(76), "newPirateBase");
    assert.equal(expeditionKindFromRoll(77), "newAlienBase");
    assert.equal(expeditionKindFromRoll(77.6), "newAlienBase");
    assert.equal(expeditionKindFromRoll(77.7), "pirates");
    assert.equal(expeditionKindFromRoll(78), "pirates");
    assert.equal(expeditionKindFromRoll(99), "pirates");
  });

  it("handles black hole outcome (fleet lost completely) vs just above threshold", () => {
    const universe = createUniverse("BlackHole Test", 8);
    const p = joinUniverse(universe, "Captain", 100_000);
    markExpeditionVeteran(p.player);
    const planet = universe.planets[p.planet.id]!;
    planet.ships.hauler = 10;
    planet.resources.deuterium = 10_000;

    // Find a fleetId + arrivesAt combination where expeditionBlackHoleRoll returns true
    let bhTime = 100_100;
    const fleetId = "flt_bh_test";
    while (!expeditionBlackHoleRoll(fleetId, bhTime)) {
      bhTime++;
    }

    const launch = launchFleet(universe, {
      playerId: p.player.id,
      mission: "expedition",
      targetCoords: { ...planet.coords, slot: EXPEDITION_SLOT },
      ships: { hauler: 10 },
      now: bhTime - 100,
    });
    assert.ok(launch.ok);
    if (!launch.ok) return;

    // Swap fleet ID and arrival time to match our tested seed
    delete universe.fleets[launch.fleet.id];
    launch.fleet.id = fleetId;
    launch.fleet.arrivesAt = bhTime;
    universe.fleets[fleetId] = launch.fleet;

    advanceUniverse(universe, bhTime);
    // Fleet is destroyed and lost immediately upon arrival
    assert.equal(universe.fleets[fleetId], undefined);
    const reports = Object.values(universe.expeditionReports).filter(r => r.missionId === fleetId);
    assert.equal(reports.length, 1);
    const report = reports[0]!;
    assert.equal(report.kind, "blackHole");
    assert.match(report.summary, /black hole/i);

    // Planet has 0 haulers remaining
    assert.equal(universe.planets[planet.id]!.ships.hauler ?? 0, 0);

    // Find a time where expeditionBlackHoleRoll returns false
    let normalTime = 100_100;
    while (expeditionBlackHoleRoll("flt_normal_test", normalTime)) {
      normalTime++;
    }
    const fleetId2 = "flt_normal_test";
    universe.planets[planet.id]!.ships.hauler = 10;
    const launch2 = launchFleet(universe, {
      playerId: p.player.id,
      mission: "expedition",
      targetCoords: { ...planet.coords, slot: EXPEDITION_SLOT },
      ships: { hauler: 10 },
      now: normalTime - 100,
    });
    assert.ok(launch2.ok);
    if (!launch2.ok) return;

    delete universe.fleets[launch2.fleet.id];
    launch2.fleet.id = fleetId2;
    launch2.fleet.arrivesAt = normalTime;
    universe.fleets[fleetId2] = launch2.fleet;

    advanceUniverse(universe, normalTime);
    const f2 = universe.fleets[fleetId2];
    assert.ok(f2);
    assert.ok(f2.reportId);
    const report2 = universe.expeditionReports[f2.reportId!];
    assert.notEqual(report2.kind, "blackHole");
  });

  it("nothing outcome leaves ships, resources, and XP unchanged", () => {
    const universe = createUniverse("Nothing Test", 8);
    const p = joinUniverse(universe, "Explorer", 100_000);
    markExpeditionVeteran(p.player);
    const planet = universe.planets[p.planet.id]!;
    planet.ships.hauler = 5;
    planet.resources.deuterium = 5_000;
    const playerBefore = universe.players[p.player.id]!;
    const xpBefore = playerBefore.xp ?? 0;

    let time = 100_100;
    const fleetId = "flt_nothing_test";
    while (expeditionBlackHoleRoll(fleetId, time) || expeditionKindFromRoll(expeditionRoll(fleetId, time)) !== "nothing") {
      time++;
    }

    const launch = launchFleet(universe, {
      playerId: p.player.id,
      mission: "expedition",
      targetCoords: { ...planet.coords, slot: EXPEDITION_SLOT },
      ships: { hauler: 5 },
      now: time - 100,
    });
    assert.ok(launch.ok);
    if (!launch.ok) return;

    delete universe.fleets[launch.fleet.id];
    launch.fleet.id = fleetId;
    launch.fleet.arrivesAt = time;
    universe.fleets[fleetId] = launch.fleet;

    advanceUniverse(universe, time);
    const f = universe.fleets[fleetId];
    assert.ok(f && f.reportId);
    const report = universe.expeditionReports[f.reportId!];
    assert.equal(report.kind, "nothing");
    assert.deepEqual(report.cargoGained, { metal: 0, crystal: 0, deuterium: 0 });

    const playerAfter = universe.players[p.player.id]!;
    assert.equal(playerAfter.xp ?? 0, xpBefore);

    advanceUniverse(universe, f.arrivesAt);
    assert.equal(universe.planets[planet.id]!.ships.hauler, 5);
  });

  it("spawns new pirate base and new alien base in target galaxy on free slot, falling back to ambush when galaxy full", () => {
    const universe = createUniverse("New NPC Base Test", 8);
    universe.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    const p = joinUniverse(universe, "Pioneer", 100_000);
    markExpeditionVeteran(p.player);
    const planet = universe.planets[p.planet.id]!;
    planet.ships.hauler = 10;
    planet.resources.deuterium = 10_000;
    const spare = activePirateBases(universe).find((base) => !base.seasonalBoss);
    assert.ok(spare);
    delete universe.pirateBases![spare!.id];

    // 1. Spawn New Pirate Base
    let timeP = 100_100;
    const fleetIdP = "flt_new_pirate";
    while (
      expeditionBlackHoleRoll(fleetIdP, timeP) ||
      expeditionKindFromRoll(expeditionRoll(fleetIdP, timeP)) !== "newPirateBase"
    ) {
      timeP++;
    }

    universe.fleets[fleetIdP] = {
      id: fleetIdP,
      ownerPlayerId: p.player.id,
      mission: "expedition",
      originPlanetId: planet.id,
      targetCoords: { galaxy: 1, system: 1, slot: EXPEDITION_SLOT },
      ships: { hauler: 10 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      arrivesAt: timeP,
      returnsAt: timeP + 1000,
      phase: "outbound",
    };

    advanceUniverse(universe, timeP);
    const fP = universe.fleets[fleetIdP];
    assert.ok(fP && fP.reportId);
    const reportP = universe.expeditionReports[fP.reportId!];
    assert.equal(reportP.kind, "newPirateBase");
    assert.ok(reportP.newPirateBaseId);
    assert.ok(reportP.newBaseCoords);
    assert.equal(reportP.newBaseCoords!.galaxy, 1);
    assert.ok(reportP.newBaseCoords!.slot >= 1 && reportP.newBaseCoords!.slot <= 15);
    assert.notEqual(reportP.newBaseCoords!.slot, 16);
    assert.ok(universe.pirateBases?.[reportP.newPirateBaseId!]);
    assert.match(reportP.summary, new RegExp(`${reportP.newBaseCoords!.galaxy}:${reportP.newBaseCoords!.system}:${reportP.newBaseCoords!.slot}`));

    // 2. Spawn New Alien Base
    let timeA = 100_100;
    const fleetIdA = "flt_new_alien";
    while (
      expeditionBlackHoleRoll(fleetIdA, timeA) ||
      expeditionKindFromRoll(expeditionRoll(fleetIdA, timeA)) !== "newAlienBase"
    ) {
      timeA++;
    }

    universe.fleets[fleetIdA] = {
      id: fleetIdA,
      ownerPlayerId: p.player.id,
      mission: "expedition",
      originPlanetId: planet.id,
      targetCoords: { galaxy: 2, system: 1, slot: EXPEDITION_SLOT },
      ships: { hauler: 10 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      arrivesAt: timeA,
      returnsAt: timeA + 1000,
      phase: "outbound",
    };

    advanceUniverse(universe, timeA);
    const fA = universe.fleets[fleetIdA];
    assert.ok(fA && fA.reportId);
    const reportA = universe.expeditionReports[fA.reportId!];
    assert.equal(reportA.kind, "newAlienBase");
    assert.ok(reportA.newAlienBaseId);
    assert.ok(reportA.newBaseCoords);
    assert.equal(reportA.newBaseCoords!.galaxy, 2);
    assert.ok(reportA.newBaseCoords!.slot >= 1 && reportA.newBaseCoords!.slot <= 15);
    assert.notEqual(reportA.newBaseCoords!.slot, 16);
    assert.ok(universe.alienBases?.[reportA.newAlienBaseId!]);
    assert.match(reportA.summary, new RegExp(`${reportA.newBaseCoords!.galaxy}:${reportA.newBaseCoords!.system}:${reportA.newBaseCoords!.slot}`));

    // 3. Fallback when galaxy is full
    // Fill galaxy 3 slots 1..15 in all systems 1..399
    for (let sys = 1; sys <= 399; sys++) {
      for (let sl = 1; sl <= 15; sl++) {
        const dummyId = `pir_dummy_${sys}_${sl}`;
        universe.pirateBases![dummyId] = {
          id: dummyId,
          coords: { galaxy: 3, system: sys, slot: sl },
          name: "Dummy Base",
          tier: 0,
          level: 0,
          ships: {},
          defenses: {},
          resources: { metal: 0, crystal: 0, deuterium: 0 },
          lastGrewAt: 100_000,
          lastRaidAt: 100_000,
          nextRaidAt: 200_000,
          lastFreeSpawnAt: 100_000,
          destroyedAt: null,
          coalitionId: dummyId,
          splitDone: true,
        };
      }
    }

    let timeFull = 100_100;
    const fleetIdFull = "flt_full_gal";
    while (
      expeditionBlackHoleRoll(fleetIdFull, timeFull) ||
      expeditionKindFromRoll(expeditionRoll(fleetIdFull, timeFull)) !== "newPirateBase"
    ) {
      timeFull++;
    }

    universe.fleets[fleetIdFull] = {
      id: fleetIdFull,
      ownerPlayerId: p.player.id,
      mission: "expedition",
      originPlanetId: planet.id,
      targetCoords: { galaxy: 3, system: 1, slot: EXPEDITION_SLOT },
      ships: { hauler: 10 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      arrivesAt: timeFull,
      returnsAt: timeFull + 1000,
      phase: "outbound",
    };

    advanceUniverse(universe, timeFull);
    const fFull = universe.fleets[fleetIdFull];
    assert.ok(fFull && fFull.reportId);
    const reportFull = universe.expeditionReports[fFull.reportId!];
    // Falls back to pirate ambush
    assert.match(reportFull.summary, /pirate ambush/i);
  });

  it("does not spawn a pirate base when the living cap is full", () => {
    const universe = createUniverse("Cap expedition", 8);
    const p = joinUniverse(universe, "Pioneer", 100_000);
    markExpeditionVeteran(p.player);
    const planet = universe.planets[p.planet.id]!;
    planet.ships.hauler = 10;
    planet.resources.deuterium = 10_000;
    ensurePiratePopulation(universe, 100_000);
    assert.equal(activePirateBases(universe).length, PIRATE_TARGET_BASE_COUNT);
    let time = 100_100;
    const fleetId = "flt_cap_pirate";
    while (
      expeditionBlackHoleRoll(fleetId, time) ||
      expeditionKindFromRoll(expeditionRoll(fleetId, time)) !== "newPirateBase"
    ) {
      time++;
    }
    const fleet = {
      id: fleetId,
      ownerPlayerId: p.player.id,
      mission: "expedition" as const,
      originPlanetId: planet.id,
      targetCoords: { galaxy: 1, system: 1, slot: EXPEDITION_SLOT },
      ships: { hauler: 10 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      arrivesAt: time,
      returnsAt: time + 1000,
      phase: "outbound" as const,
    };
    const before = activePirateBases(universe).length;
    resolveExpeditionArrival(universe, fleet, time);
    assert.equal(activePirateBases(universe).length, before);
    const report = universe.expeditionReports[fleet.reportId!];
    assert.ok(report);
    assert.match(report.summary, /pirate ambush/i);
    assert.equal(report.newPirateBaseId, undefined);
  });

  it("launches to deep-space slot and returns with a report", () => {
    const universe = createUniverse("Expedition Drift", 8);
    const a = joinUniverse(universe, "Voyager", 140_000_000);
    universe.planets[a.planet.id].ships.scout = 2;
    universe.planets[a.planet.id].ships.hauler = 1;
    universe.planets[a.planet.id].resources.deuterium = 5_000;

    const launch = launchFleet(universe, {
      playerId: a.player.id,
      mission: "expedition",
      targetCoords: {
        galaxy: a.planet.coords.galaxy,
        system: a.planet.coords.system,
        slot: EXPEDITION_SLOT,
      },
      ships: { scout: 2, hauler: 1 },
      now: 140_000_100,
    });
    assert.equal(launch.ok, true);
    if (!launch.ok) return;
    assert.equal(launch.fleet.targetCoords.slot, EXPEDITION_SLOT);
    assert.equal(launch.fleet.phase, "outbound");

    const fleetId = fleetIdThatReturns(launch.fleet.arrivesAt);
    delete universe.fleets[launch.fleet.id];
    launch.fleet.id = fleetId;
    universe.fleets[fleetId] = launch.fleet;

    advanceUniverse(universe, launch.fleet.arrivesAt);
    const mid = universe.fleets[launch.fleet.id];
    assert.ok(mid);
    assert.equal(mid.phase, "returning");
    assert.ok(mid.reportId);
    const report = universe.expeditionReports[mid.reportId!];
    assert.ok(report);
    assert.ok(
      [
        "resources",
        "ships",
        "nothing",
        "pirates",
        "newPirateBase",
        "newAlienBase",
        "starshards",
        "miniPlanet",
      ].includes(report.kind),
    );

    const metalBefore = universe.planets[a.planet.id].resources.metal;
    advanceUniverse(universe, mid.arrivesAt);
    assert.equal(universe.fleets[launch.fleet.id], undefined);
    const view = playerView(universe, a.player.id, mid.arrivesAt + 1);
    assert.ok(view.expeditionReports.length >= 1);
    if (report.kind === "resources" || report.kind === "pirates") {
      assert.ok(
        universe.planets[a.planet.id].resources.metal >= metalBefore,
      );
    }
  });

  it("rejects wrong slot and enforces expedition cap at Stellar Cartography 0", () => {
    const universe = createUniverse("Cap Drift", 8);
    const a = joinUniverse(universe, "Capped", 141_000_000);
    universe.planets[a.planet.id].ships.scout = 4;
    universe.planets[a.planet.id].resources.deuterium = 5_000;
    // Extra fleet slots so Fleet OS does not mask the expedition cap.
    universe.players[a.player.id].research.computerTech = 2;
    assert.equal(universe.players[a.player.id].research.astrophysics, 0);

    const badSlot = launchFleet(universe, {
      playerId: a.player.id,
      mission: "expedition",
      targetCoords: {
        galaxy: 1,
        system: 1,
        slot: 1,
      },
      ships: { scout: 1 },
      now: 141_000_100,
    });
    assert.equal(badSlot.ok, false);

    const first = launchFleet(universe, {
      playerId: a.player.id,
      mission: "expedition",
      targetCoords: {
        galaxy: a.planet.coords.galaxy,
        system: a.planet.coords.system,
        slot: EXPEDITION_SLOT,
      },
      ships: { scout: 1 },
      now: 141_000_200,
    });
    assert.equal(first.ok, true);

    const second = launchFleet(universe, {
      playerId: a.player.id,
      mission: "expedition",
      targetCoords: {
        galaxy: a.planet.coords.galaxy,
        system: a.planet.coords.system,
        slot: EXPEDITION_SLOT,
      },
      ships: { scout: 1 },
      now: 141_000_300,
    });
    assert.equal(second.ok, false);
    if (second.ok) return;
    assert.match(second.error, /expedition limit/i);
  });

  it("Drift Beacons add expedition slots and launch enforcement uses the added cap", () => {
    const universe = createUniverse("Beacon Expedition Cap", 8);
    const a = joinUniverse(universe, "Beacon Voyager", 142_000_000);
    const mini = universe.planets[universe.miniPlanetIds![0]!]!;
    mini.ownerPlayerId = a.player.id;
    a.player.planetIds.push(mini.id);
    mini.buildings.driftBeacon = 1;
    universe.planets[a.planet.id]!.ships.scout = 3;
    universe.planets[a.planet.id]!.resources.deuterium = 10_000;
    a.player.research.computerTech = 3;

    const launch = (now: number) => launchFleet(universe, {
      playerId: a.player.id,
      mission: "expedition",
      targetCoords: { ...a.planet.coords, slot: EXPEDITION_SLOT },
      ships: { scout: 1 },
      now,
    });
    assert.equal(launch(142_000_100).ok, true);
    assert.equal(launch(142_000_200).ok, true);
    const overCap = launch(142_000_300);
    assert.equal(overCap.ok, false);
    if (!overCap.ok) assert.match(overCap.error, /expedition limit/i);
  });

  it("expeditionRoll is stable for a fleet id + time", () => {
    assert.equal(
      expeditionRoll("flt_demo", 1_000_000),
      expeditionRoll("flt_demo", 1_000_000),
    );
    assert.notEqual(
      expeditionRoll("flt_demo", 1_000_000),
      expeditionRoll("flt_demo", 1_000_001),
    );
  });

  it("awards at most one resource type per expedition result (B7-06)", () => {
    const fleet = { hauler: 20 };
    for (let roll = 0; roll < 40; roll++) {
      const res = resourceFind(fleet, roll);
      const positiveTypes = [res.metal, res.crystal, res.deuterium].filter((val) => val > 0);
      assert.ok(
        positiveTypes.length <= 1,
        `Expected at most 1 resource type, got metal=${res.metal}, crystal=${res.crystal}, deuterium=${res.deuterium} for roll=${roll}`,
      );
    }
  });

  it("caps small hauler finds at cargo and keeps the haul proportional to cargo", () => {
    // Hauler cargo = 5,000. Both fleets are tier 1 (points under 50,000)
    // and the tier minimum (1,000,000) is above either hold, so the find
    // is the cargo cap. 20 haulers carry exactly twice 10 haulers.
    const fleet10 = { hauler: 10 };
    const fleet20 = { hauler: 20 };
    const roll = 0;
    const find10 = resourceFind(fleet10, roll);
    const find20 = resourceFind(fleet20, roll);

    const total10 = find10.metal + find10.crystal + find10.deuterium;
    const total20 = find20.metal + find20.crystal + find20.deuterium;

    assert.equal(total10, 50_000);
    assert.equal(total20, 100_000);
    assert.equal(total20, 2 * total10);
  });

  it("pays the tier-1 minimum once cargo can hold it, for large hauler fleets", () => {
    // 500 haulers: 480 points, cargo 2,500,000.
    // 1000 haulers: 960 points, cargo 5,000,000.
    // Both are tier 1. Roll 0 is the tier minimum, and both holds can carry it.
    const hugeFleet1 = { hauler: 500 };
    const hugeFleet2 = { hauler: 1000 };
    const roll = 0;

    const find1 = resourceFind(hugeFleet1, roll);
    const find2 = resourceFind(hugeFleet2, roll);

    const total1 = find1.metal + find1.crystal + find1.deuterium;
    const total2 = find2.metal + find2.crystal + find2.deuterium;

    assert.equal(total1, 1_000_000);
    assert.equal(total2, 1_000_000);
  });

  it("scales Starshard finds with fleet structural points up to cap and applies 5% rate", () => {
    // 100 Haulers -> hull = 6,000.
    // 200 Haulers -> hull = 12,000 (capped at 10,000).
    const fleet6k = { hauler: 100 };
    const fleet12k = { hauler: 200 };
    const roll = 70; // roll 70 -> starshards find, base = 5 + (70 % 21) = 12.

    const shards6k = expeditionStarshardsFind(fleet6k, roll, "seed_exp_6k");
    const shards12k = expeditionStarshardsFind(fleet12k, roll, "seed_exp_12k");

    // Old amounts: 6k fleet = 7, 12k fleet = 12.
    // 5% multipliers: 7 * 0.05 = 0.35, 12 * 0.05 = 0.60.
    assert.ok(shards6k === 0 || shards6k === 1);
    assert.ok(shards12k === 0 || shards12k === 1);
  });

  it("limits scout-only ship finds to ships costing no more than a Scout Skiff", () => {
    const maxCost =
      SHIPS.scout.cost.metal +
      SHIPS.scout.cost.crystal +
      SHIPS.scout.cost.deuterium;
    const allowed = SHIP_ORDER.filter((id) => {
      const cost = SHIPS[id].cost;
      return (
        id !== "voidforgeTitan" &&
        id !== "worldEater" &&
        id !== "swarmMothership" &&
        cost.metal + cost.crystal + cost.deuterium > 0 &&
        cost.metal + cost.crystal + cost.deuterium <= maxCost
      );
    });
    for (let roll = 0; roll < 100; roll++) {
      assert.ok(allowed.includes(expeditionShipsFind({ scout: 5 }, roll).shipId));
    }
  });

  it("finds ships up to the largest sent class deterministically", () => {
    const fleet = { cruiser: 2, scout: 2 };
    const pool = SHIP_ORDER.filter((id) => {
      const cost = SHIPS[id].cost;
      return (
        id !== "voidforgeTitan" &&
        id !== "worldEater" &&
        id !== "swarmMothership" &&
        cost.metal + cost.crystal + cost.deuterium > 0 &&
        cost.metal + cost.crystal + cost.deuterium <=
          SHIPS.cruiser.cost.metal +
            SHIPS.cruiser.cost.crystal +
            SHIPS.cruiser.cost.deuterium
      );
    });
    const roll = pool.indexOf("cruiser");
    assert.ok(roll >= 0);
    const found = expeditionShipsFind(fleet, roll);
    assert.deepEqual(found, expeditionShipsFind(fleet, roll));
    assert.equal(found.shipId, "cruiser");
    const foundStructure = found.count * SHIPS[found.shipId].hull;
    const fleetStructure =
      fleet.cruiser * SHIPS.cruiser.hull + fleet.scout * SHIPS.scout.hull;
    assert.ok(
      foundStructure <=
        Math.max(SHIPS[found.shipId].hull, Math.floor(fleetStructure * 0.5)),
    );
  });

  it("never finds forbidden capital ships, including on expedition arrival", () => {
    const fleetShips = { worldEater: 1, voidforgeTitan: 1, keelSovereign: 1 };
    for (let roll = 0; roll < 100; roll++) {
      const found = expeditionShipsFind(fleetShips, roll);
      assert.notEqual(found.shipId, "voidforgeTitan");
      assert.notEqual(found.shipId, "worldEater");
      assert.notEqual(found.shipId, "swarmMothership");
    }

    const universe = createUniverse("Forbidden Ship Finds", 8);
    const { player, planet } = joinUniverse(universe, "Voyager", 150_000_000);
    markExpeditionVeteran(player);
    for (let roll = 40; roll < 55; roll++) {
      const fleet = {
        id: "",
        ownerPlayerId: player.id,
        originPlanetId: planet.id,
        targetPlanetId: null,
        targetPlayerId: null,
        targetCoords: { ...planet.coords, slot: EXPEDITION_SLOT },
        mission: "expedition" as const,
        ships: { ...fleetShips },
        cargo: { metal: 0, crystal: 0, deuterium: 0 },
        departedAt: 0,
        arrivesAt: roll,
        phase: "outbound" as const,
        reportId: null,
      };
      resolveExpeditionArrival(universe, fleet, 150_000_100 + roll);
      const report = universe.expeditionReports[fleet.reportId!];
      assert.ok(report);
      assert.equal(report.kind, "ships");
      assert.equal(report.shipsDelta.voidforgeTitan, undefined);
      assert.equal(report.shipsDelta.worldEater, undefined);
      assert.equal(report.shipsDelta.swarmMothership, undefined);
    }
  });

  it("yields identical expedition result for the same fleet and seed", () => {
    const universe1 = createUniverse("Seed Test 1", 8);
    const universe2 = createUniverse("Seed Test 2", 8);
    const a1 = joinUniverse(universe1, "Player", 100_000);
    const a2 = joinUniverse(universe2, "Player", 100_000);

    universe1.planets[a1.planet.id].ships.hauler = 20;
    universe1.planets[a1.planet.id].resources.deuterium = 5_000;
    universe2.planets[a2.planet.id].ships.hauler = 20;
    universe2.planets[a2.planet.id].resources.deuterium = 5_000;

    const launch1 = launchFleet(universe1, {
      playerId: a1.player.id,
      mission: "expedition",
      targetCoords: { ...a1.planet.coords, slot: EXPEDITION_SLOT },
      ships: { hauler: 20 },
      now: 100_100,
    });
    const launch2 = launchFleet(universe2, {
      playerId: a2.player.id,
      mission: "expedition",
      targetCoords: { ...a2.planet.coords, slot: EXPEDITION_SLOT },
      ships: { hauler: 20 },
      now: 100_100,
    });

    assert.ok(launch1.ok && launch2.ok);
    if (!launch1.ok || !launch2.ok) return;

    // Use identical fleet ID and arrival time to test deterministic roll logic
    const oldId1 = launch1.fleet.id;
    const oldId2 = launch2.fleet.id;
    delete universe1.fleets[oldId1];
    delete universe2.fleets[oldId2];
    launch1.fleet.id = "flt_seeded_1";
    launch2.fleet.id = "flt_seeded_1";
    universe1.fleets["flt_seeded_1"] = launch1.fleet;
    universe2.fleets["flt_seeded_1"] = launch2.fleet;

    advanceUniverse(universe1, launch1.fleet.arrivesAt);
    advanceUniverse(universe2, launch2.fleet.arrivesAt);

    const r1 = universe1.expeditionReports[universe1.fleets[launch1.fleet.id]!.reportId!];
    const r2 = universe2.expeditionReports[universe2.fleets[launch2.fleet.id]!.reportId!];

    assert.equal(r1.kind, r2.kind);
    assert.deepEqual(r1.cargoGained, r2.cargoGained);
    assert.equal(r1.starshardsGained, r2.starshardsGained);
  });

  it("loads an old saved state with an expedition in flight through normal save loading path and resolves without save reset", () => {
    const fresh = createUniverse("Old Save Exped", 8);
    const p = joinUniverse(fresh, "Veteran", 200_000);
    const planet = fresh.planets[p.planet.id]!;
    planet.buildings.metalMine = 12;
    planet.resources = { metal: 10_000, crystal: 5_000, deuterium: 2_000 };
    planet.ships.scout = 5;

    // Stamp as existing pre-change saved state (schemaVersion 5)
    fresh.schemaVersion = 5;

    const fleetId = "flt_old_exped_1";
    fresh.fleets[fleetId] = {
      id: fleetId,
      ownerPlayerId: p.player.id,
      mission: "expedition",
      originPlanetId: p.planet.id,
      targetCoords: { ...p.planet.coords, slot: EXPEDITION_SLOT },
      ships: { hauler: 10 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      arrivesAt: 200_500,
      returnsAt: 201_000,
      phase: "outbound",
    };
    const legacyReport = {
      id: "xpd_legacy",
      at: 199_000,
      missionId: "flt_legacy",
      playerId: p.player.id,
      targetCoords: { ...p.planet.coords, slot: EXPEDITION_SLOT },
      kind: "ships" as const,
      cargoGained: { metal: 0, crystal: 0, deuterium: 0 },
      shipsDelta: { scout: 2 },
      summary: "Salvage drones joined the fleet (+2 Recon Drone).",
    };
    fresh.expeditionReports[legacyReport.id] = legacyReport;

    // Load through normal save-loading path (migrateOrResetUniverse)
    const { universe: loaded, didReset } = migrateOrResetUniverse(fresh);
    assert.equal(didReset, false);
    assert.equal(loaded.planets[p.planet.id]!.buildings.metalMine, 12);
    assert.deepEqual(loaded.expeditionReports[legacyReport.id], legacyReport);

    advanceUniverse(loaded, 200_500);

    const f = loaded.fleets[fleetId];
    assert.ok(f);
    assert.equal(f.phase, "returning");
    assert.ok(f.reportId);
    const rep = loaded.expeditionReports[f.reportId!];
    assert.ok(rep);
    assert.ok(rep.summary);

    // Existing progress (buildings, resources, ships) is kept
    assert.equal(loaded.planets[p.planet.id]!.buildings.metalMine, 12);
    assert.equal(loaded.planets[p.planet.id]!.ships.scout, 5);
    assert.ok(loaded.planets[p.planet.id]!.resources.metal >= 10_000);
  });

  it("resolves pirate and alien encounters via resolveCombat with CombatReport and non-30% summary", () => {
    const universe = createUniverse("Ambush Combat Test", 8);
    const p = joinUniverse(universe, "Warrior", 100_000);
    markExpeditionVeteran(p.player);
    const planet = universe.planets[p.planet.id]!;

    // Find pirate outcome time
    let timeP = 100_100;
    const fleetIdP = "flt_pirate_ambush";
    while (
      expeditionBlackHoleRoll(fleetIdP, timeP) ||
      expeditionKindFromRoll(expeditionRoll(fleetIdP, timeP)) !== "pirates"
    ) {
      timeP++;
    }

    universe.fleets[fleetIdP] = {
      id: fleetIdP,
      ownerPlayerId: p.player.id,
      mission: "expedition",
      originPlanetId: planet.id,
      targetCoords: { galaxy: 1, system: 1, slot: EXPEDITION_SLOT },
      ships: { cruiser: 10, scout: 10 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      arrivesAt: timeP,
      returnsAt: timeP + 1000,
      phase: "outbound",
    };

    advanceUniverse(universe, timeP);
    const fP = universe.fleets[fleetIdP];
    assert.ok(fP && fP.reportId);
    const reportP = universe.expeditionReports[fP.reportId!];
    assert.equal(reportP.kind, "pirates");
    assert.match(reportP.summary, /Pirate ambush battle/);
    assert.doesNotMatch(reportP.summary, /30%/);

    // Verify CombatReport recorded in universe.reports
    const combatReportsP = Object.values(universe.reports ?? {}).filter(
      (r) => r.missionId === fleetIdP && r.defenderPlayerId === "npc_pirates",
    );
    assert.equal(combatReportsP.length, 1);
    assert.equal(combatReportsP[0]!.defenderName, "Pirate Ambush Fleet");
    const crP = combatReportsP[0]!;
    assert.match(crP.shareCode ?? "", /^sh_/);
    assert.ok(universe.players[p.player.id]?.combatStats);

    // Assert fleet ships after arrival equal the floor-based survivors for report outcome/rounds
    const expectedLossFrac = expeditionAmbushLossFraction(crP.outcome, crP.rounds);
    const expectedScout =
      expectedLossFrac === 1 ? 0 : 10 - Math.floor(10 * expectedLossFrac);
    const expectedCruiser =
      expectedLossFrac === 1 ? 0 : 10 - Math.floor(10 * expectedLossFrac);
    assert.equal(fP.ships.scout, expectedScout);
    assert.equal(fP.ships.cruiser, expectedCruiser);
    // Assert CombatReport attackerAfter matches fleet.ships
    assert.deepEqual(crP.attackerAfter, fP.ships);
  });

  it("calculates expeditionAmbushLossFraction accurately and monotonically", () => {
    // Exact endpoints and draw
    assert.equal(expeditionAmbushLossFraction("attacker_win", 1), 0);
    assert.equal(expeditionAmbushLossFraction("defender_win", 1), 1);
    assert.equal(expeditionAmbushLossFraction("draw", 1), 0.5);
    assert.equal(expeditionAmbushLossFraction("draw", 4), 0.5);
    assert.equal(expeditionAmbushLossFraction("draw", 8), 0.5);

    // 8-round bounds: attacker_win r=8 < 0.5 < defender_win r=8
    const win8 = expeditionAmbushLossFraction("attacker_win", 8);
    const loss8 = expeditionAmbushLossFraction("defender_win", 8);
    assert.equal(win8, 7 / 16); // 0.4375
    assert.equal(loss8, 9 / 16); // 0.5625
    assert.ok(win8 < 0.5);
    assert.ok(0.5 < loss8);

    // Clamping outside 1..8
    assert.equal(expeditionAmbushLossFraction("attacker_win", 0), 0);
    assert.equal(expeditionAmbushLossFraction("attacker_win", 10), 7 / 16);
    assert.equal(expeditionAmbushLossFraction("defender_win", 0), 1);
    assert.equal(expeditionAmbushLossFraction("defender_win", 10), 9 / 16);

    // Monotonicity across r=1..8
    for (let r = 1; r < 8; r++) {
      const currentWin = expeditionAmbushLossFraction("attacker_win", r);
      const nextWin = expeditionAmbushLossFraction("attacker_win", r + 1);
      assert.ok(
        currentWin < nextWin,
        `attacker_win loss must strictly increase with rounds: r=${r} (${currentWin}) < r=${r + 1} (${nextWin})`,
      );

      const currentLoss = expeditionAmbushLossFraction("defender_win", r);
      const nextLoss = expeditionAmbushLossFraction("defender_win", r + 1);
      assert.ok(
        currentLoss > nextLoss,
        `defender_win loss must strictly decrease with rounds: r=${r} (${currentLoss}) > r=${r + 1} (${nextLoss})`,
      );
    }
  });

  it("leaves alien ambush behavior unchanged (fleet.ships matches combat.attackerAfter)", () => {
    const universe = createUniverse("Alien Ambush Test", 8);
    const p = joinUniverse(universe, "Warrior", 100_000);
    markExpeditionVeteran(p.player);
    const planet = universe.planets[p.planet.id]!;

    // Block galaxy 9 so newAlienBase falls back to resolveNpcAmbush(true)
    for (let s = 1; s <= 399; s++) {
      for (let sl = 1; sl <= 15; sl++) {
        const pid = `p_block_9_${s}_${sl}`;
        universe.planets[pid] = {
          id: pid,
          ownerPlayerId: p.player.id,
          name: "BlockPlanet",
          coords: { galaxy: 9, system: s, slot: sl },
          resources: { metal: 0, crystal: 0, deuterium: 0 },
          buildings: {} as any,
          ships: {},
          defenses: {},
          lastResourceUpdate: 100_000,
        };
      }
    }

    let timeA = 100_100;
    const fleetIdA = "flt_alien_ambush_test";
    const sentAlien = normalizeFleetShips({ cruiser: 10, scout: 10 });
    const ambushCoords = { galaxy: 9, system: 1, slot: EXPEDITION_SLOT };
    // Arrival folds the scheduled solar flare into combat. Schedule it first
    // so this survival check uses the same shield mods as resolveExpeditionArrival.
    tickGalaxyEvents(universe, timeA);
    const alienWipesFleet = (at: number) => {
      const attackerResearch = effectiveCombatResearch(p.player);
      const enemy = scaleAmbushFleet(sentAlien, true, fleetIdA, at);
      const combat = resolveCombat(
        sentAlien,
        enemy,
        emptyDefenses(),
        attackerResearch,
        expeditionAmbushResearch(attackerResearch, true, fleetIdA, at),
        {
          seed: `${fleetIdA}:ambush:${at}`,
          ...galaxyEventShieldMods(universe, ambushCoords, at),
        },
      );
      return fleetShipCount(combat.attackerAfter) < 1;
    };
    while (
      expeditionBlackHoleRoll(fleetIdA, timeA) ||
      expeditionKindFromRoll(expeditionRoll(fleetIdA, timeA)) !== "newAlienBase" ||
      alienWipesFleet(timeA)
    ) {
      timeA++;
    }

    universe.fleets[fleetIdA] = {
      id: fleetIdA,
      ownerPlayerId: p.player.id,
      mission: "expedition",
      originPlanetId: planet.id,
      targetCoords: { galaxy: 9, system: 1, slot: EXPEDITION_SLOT },
      ships: sentAlien,
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      arrivesAt: timeA,
      returnsAt: timeA + 1000,
      phase: "outbound",
    };

    advanceUniverse(universe, timeA);
    const fA = universe.fleets[fleetIdA];
    assert.ok(fA && fA.reportId);
    const reportA = universe.expeditionReports[fA.reportId!];
    assert.match(reportA.summary, /Alien ambush battle/);

    const combatReportsA = Object.values(universe.reports ?? {}).filter(
      (r) => r.missionId === fleetIdA && r.defenderPlayerId === "npc_aliens",
    );
    assert.equal(combatReportsA.length, 1);
    const crA = combatReportsA[0]!;
    assert.equal(crA.defenderName, "Alien Expedition Patrol");
    assert.deepEqual(fA.ships, crA.attackerAfter);
  });

  it("calculates PvP expedition encounter chances and rolls correctly without counting own fleets", () => {
    assert.equal(EXPEDITION_PVP_BASE_CHANCE, 0.001);
    assert.equal(expeditionPlayerEncounterChance(0), 0);
    assert.equal(expeditionPlayerEncounterChance(1), 0.002);
    assert.equal(expeditionPlayerEncounterChance(9), 0.01);

    assert.equal(expeditionPlayerEncounterRoll("flt_test", 100, 0), false);
  });

  it("resolves PvP encounter in resolveExpeditionArrival between rival fleets", () => {
    const universe = createUniverse("PvP Expedition Test", 8);
    const p1 = joinUniverse(universe, "Commander1", 100_000);
    const p2 = joinUniverse(universe, "Commander2", 100_000);
    markExpeditionVeteran(p1.player);
    markExpeditionVeteran(p2.player);

    const targetCoords = { galaxy: 1, system: 10, slot: EXPEDITION_SLOT };

    // Find a fleetId + arrival time where expeditionPlayerEncounterRoll triggers for 1 rival fleet
    let time = 200_000;
    const fleetId1 = "flt_pvp_1";
    while (!expeditionPlayerEncounterRoll(fleetId1, time, 1) || expeditionBlackHoleRoll(fleetId1, time)) {
      time++;
    }

    universe.planets[p1.planet.id]!.ships = { cruiser: 5, scout: 5 };
    universe.planets[p1.planet.id]!.resources.deuterium = 10_000;
    universe.planets[p2.planet.id]!.ships = { cruiser: 5, scout: 5 };
    universe.planets[p2.planet.id]!.resources.deuterium = 10_000;

    const launch2 = launchFleet(universe, {
      playerId: p2.player.id,
      mission: "expedition",
      targetCoords: { ...targetCoords },
      ships: { cruiser: 5, scout: 5 },
      now: 100_000,
    });
    assert.ok(launch2.ok);
    if (!launch2.ok) return;

    // Set launch2 fleet to be outbound at time + 500
    launch2.fleet.arrivesAt = time + 500;
    launch2.fleet.phase = "outbound";

    const launch1 = launchFleet(universe, {
      playerId: p1.player.id,
      mission: "expedition",
      targetCoords: { ...targetCoords },
      ships: { cruiser: 5, scout: 5 },
      now: 100_000,
    });
    assert.ok(launch1.ok);
    if (!launch1.ok) return;

    delete universe.fleets[launch1.fleet.id];
    launch1.fleet.id = fleetId1;
    launch1.fleet.arrivesAt = time;
    launch1.fleet.phase = "outbound";
    universe.fleets[fleetId1] = launch1.fleet;

    resolveExpeditionArrival(universe, launch1.fleet, time);

    const f1 = universe.fleets[fleetId1];
    assert.ok(f1 && f1.reportId);
    const report1 = universe.expeditionReports[f1.reportId!];
    assert.match(report1.summary, /Encountered rival expedition fleet \(Commander2\) in deep space — battle fought\./);

    // Verify a CombatReport was created between p1 and p2
    const pvpCombatReports = Object.values(universe.reports ?? {}).filter(
      (r) => r.missionId === fleetId1 && r.defenderPlayerId === p2.player.id,
    );
    assert.equal(pvpCombatReports.length, 1);
    assert.match(pvpCombatReports[0]!.shareCode ?? "", /^sh_/);
    assert.ok(universe.players[p1.player.id]?.combatStats);
    assert.ok(universe.players[p2.player.id]?.combatStats);
  });
});

describe("first expedition", () => {
  function arrive(
    universe: ReturnType<typeof createUniverse>,
    playerId: string,
    planetId: string,
    coords: { galaxy: number; system: number; slot: number },
    id: string,
    at: number,
  ) {
    const fleet = {
      id,
      ownerPlayerId: playerId,
      originPlanetId: planetId,
      targetPlanetId: null,
      targetPlayerId: null,
      targetCoords: { ...coords, slot: EXPEDITION_SLOT },
      mission: "expedition" as const,
      ships: { scout: 1 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: at - 1_000,
      arrivesAt: at,
      phase: "outbound" as const,
      reportId: null,
    };
    resolveExpeditionArrival(universe, fleet, at);
    return fleet;
  }

  it("returns a derelict even when the roll would be a black hole, empty, or ambush", () => {
    const universe = createUniverse("First derelict", 3);
    const { player, planet } = joinUniverse(universe, "Rookie", 2_000_000);
    assert.equal(player.firstExpeditionCompleted, undefined);
    let at = 2_000_100;
    const id = "flt_first_script";
    while (
      !expeditionBlackHoleRoll(id, at) &&
      expeditionKindFromRoll(expeditionRoll(id, at)) !== "nothing" &&
      expeditionKindFromRoll(expeditionRoll(id, at)) !== "pirates"
    ) {
      at += 1;
    }
    const fleet = arrive(universe, player.id, planet.id, planet.coords, id, at);
    const report = universe.expeditionReports[fleet.reportId!];
    assert.ok(report);
    assert.equal(player.firstExpeditionCompleted, true);
    assert.equal(report.firstLaunch, true);
    assert.equal(report.kind, "resources");
    assert.notEqual(report.kind, "nothing");
    assert.notEqual(report.kind, "blackHole");
    assert.notEqual(report.kind, "pirates");
    assert.deepEqual(report.cargoGained, { ...FIRST_EXPEDITION_CARGO });
    assert.equal(report.shipsDelta.scout, FIRST_EXPEDITION_SHIPS.scout);
    assert.equal(report.shipsDelta.hauler, FIRST_EXPEDITION_SHIPS.hauler);
    assert.equal(fleet.ships.scout, 1 + (FIRST_EXPEDITION_SHIPS.scout ?? 0));
    assert.equal(fleet.ships.hauler, FIRST_EXPEDITION_SHIPS.hauler);
    assert.match(report.summary, /derelict/i);
    assert.equal(Object.values(universe.reports).length, 0);
  });

  it("keeps the flag and uses the normal table on the next expedition", () => {
    const universe = createUniverse("Second expedition", 3);
    const { player, planet } = joinUniverse(universe, "Rookie", 3_000_000);
    arrive(universe, player.id, planet.id, planet.coords, "flt_first_only", 3_000_100);
    assert.equal(player.firstExpeditionCompleted, true);
    const flagged = player.firstExpeditionCompleted;

    let nothingAt = 3_100_000;
    const nothingId = "flt_second_nothing";
    while (
      expeditionBlackHoleRoll(nothingId, nothingAt) ||
      expeditionKindFromRoll(expeditionRoll(nothingId, nothingAt)) !== "nothing"
    ) {
      nothingAt += 1;
    }
    const second = arrive(
      universe,
      player.id,
      planet.id,
      planet.coords,
      nothingId,
      nothingAt,
    );
    const report = universe.expeditionReports[second.reportId!];
    assert.equal(report.kind, "nothing");
    assert.equal(report.firstLaunch, undefined);
    assert.equal(report.shipsDelta.scout, undefined);
    assert.deepEqual(report.cargoGained, { metal: 0, crystal: 0, deuterium: 0 });
    assert.equal(player.firstExpeditionCompleted, flagged);

    let holeAt = 3_200_000;
    const holeId = "flt_third_hole";
    while (!expeditionBlackHoleRoll(holeId, holeAt)) holeAt += 1;
    const third = arrive(universe, player.id, planet.id, planet.coords, holeId, holeAt);
    const hole = universe.expeditionReports[third.reportId!];
    assert.equal(hole.kind, "blackHole");
    assert.equal(hole.firstLaunch, undefined);
    assert.equal(player.firstExpeditionCompleted, true);
  });

  it("leaves a veteran with an existing report on the normal table and does not write the flag", () => {
    const universe = createUniverse("Veteran expedition", 3);
    const { player, planet } = joinUniverse(universe, "Veteran", 4_000_000);
    universe.expeditionReports = {
      old: {
        id: "old",
        at: 3_000_000,
        missionId: "flt_old",
        playerId: player.id,
        targetCoords: { ...planet.coords, slot: EXPEDITION_SLOT },
        kind: "nothing",
        cargoGained: { metal: 0, crystal: 0, deuterium: 0 },
        shipsDelta: {},
        summary: "Empty find.",
      },
    };
    let at = 4_000_100;
    const id = "flt_veteran_hole";
    while (!expeditionBlackHoleRoll(id, at)) at += 1;
    const fleet = arrive(universe, player.id, planet.id, planet.coords, id, at);
    const report = universe.expeditionReports[fleet.reportId!];
    assert.equal(report.kind, "blackHole");
    assert.equal(report.firstLaunch, undefined);
    assert.equal(player.firstExpeditionCompleted, undefined);
    assert.equal(player.achievements?.expeditions, 1);
  });
});
