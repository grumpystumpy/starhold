import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  MAINTENANCE_INTERVAL_MS,
  PIRATE_MAX_OVERDUE_RAIDS_PER_BASE,
  PIRATE_MAX_OVERDUE_RAIDS_PER_PLANET,
  PIRATE_RAID_PERIOD_MS,
} from "./data/tuning.js";
import { emptyDefenses, emptyFleetShips } from "./formulas.js";
import { installDeterministicInputs } from "./test-determinism.js";
import type { FleetMission, PirateBase, PlanetState, UniverseState } from "./types.js";
import {
  activePirateBases,
  advanceUniverse,
  createUniverse,
  disbandCappedOverduePirateRaids,
  graduateNewbieProtection,
  joinUniverse,
  pickRaidTarget,
  rollNextRaidAt,
  tickPirates,
} from "./world.js";

let restoreInputs: (() => void) | undefined;
beforeEach(() => {
  restoreInputs = installDeterministicInputs(0x50495241, 1_700_000_000_000);
});
afterEach(() => {
  restoreInputs?.();
  restoreInputs = undefined;
});

function stage(name: string): {
  universe: UniverseState;
  planet: PlanetState;
  now: number;
} {
  const now = 1_700_000_000_000;
  const universe = createUniverse(name, 8, 8, { lazySeed: true });
  if (universe.seedCursor) universe.seedCursor.done = true;
  universe.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
  universe.skipNpcRaids = true;
  universe.skipPirateTopUp = true;
  universe.pirateBases = {};
  universe.alienBases = {};
  const { player } = joinUniverse(universe, "Defender", now - 10 * 86_400_000);
  player.createdAt = now - 10 * 86_400_000;
  graduateNewbieProtection(universe, player);
  const planet = universe.planets[player.homePlanetId]!;
  planet.ships = { ...emptyFleetShips(), scout: 8 };
  planet.defenses = emptyDefenses();
  planet.resources = { metal: 80_000, crystal: 40_000, deuterium: 20_000 };
  return { universe, planet, now };
}

function parkBase(universe: UniverseState, slot: number, now: number): PirateBase {
  const home = Object.values(universe.planets).find((planet) => planet.ownerPlayerId);
  const baseId = `pir:cap:${slot}`;
  const base = {
    id: baseId,
    coords: {
      galaxy: home?.coords.galaxy ?? 1,
      system: Math.min(499, (home?.coords.system ?? 1) + 1),
      slot,
    },
    name: baseId,
    tier: 1,
    level: 1,
    ships: { ...emptyFleetShips(), scout: 20 },
    defenses: emptyDefenses(),
    resources: { metal: 0, crystal: 0, deuterium: 0 },
    techs: { weapon: 0, shield: 0, armor: 0 },
    lastGrewAt: now,
    lastRaidAt: now,
    nextRaidAt: now + 86_400_000,
    lastFreeSpawnAt: now,
    destroyedAt: null,
    coalitionId: baseId,
    splitDone: false,
  } as PirateBase;
  universe.pirateBases = universe.pirateBases ?? {};
  universe.pirateBases[base.id] = base;
  return base;
}

function raid(
  id: string,
  baseId: string,
  planet: PlanetState,
  arrivesAt: number,
  patch: Partial<FleetMission> = {},
): FleetMission {
  return {
    id,
    ownerPlayerId: "npc_pirates",
    originPlanetId: baseId,
    originPirateBaseId: baseId,
    targetPlanetId: planet.id,
    targetPlayerId: planet.ownerPlayerId,
    targetCoords: { ...planet.coords },
    mission: "raid",
    ships: { ...emptyFleetShips(), scout: 2 },
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    departedAt: arrivesAt - 1_000,
    arrivesAt,
    phase: "outbound",
    reportId: null,
    ...patch,
  };
}

function reportText(universe: UniverseState): string {
  return JSON.stringify(universe.reports ?? {});
}

describe("overdue pirate raid caps", () => {
  it("resolves the oldest overdue raid from a base and disbands the other three", () => {
    assert.equal(PIRATE_MAX_OVERDUE_RAIDS_PER_BASE, 1);
    const { universe, planet, now } = stage("base-cap");
    const base = parkBase(universe, 8, now);
    const shipsBefore = { ...base.ships };
    const overdue = now - MAINTENANCE_INTERVAL_MS - 60_000;
    const ids = ["raid-a", "raid-b", "raid-c", "raid-d"];
    ids.forEach((id, index) => {
      universe.fleets[id] = raid(id, base.id, planet, overdue + index * 1_000);
    });
    universe.capOverduePirateRaids = true;
    advanceUniverse(universe, now);
    const text = reportText(universe);
    assert.equal(text.includes("raid-a"), true);
    for (const id of ["raid-b", "raid-c", "raid-d"]) {
      assert.equal(universe.fleets[id], undefined);
      assert.equal(text.includes(id), false);
    }
    assert.equal(Object.keys(universe.reports ?? {}).length, 1);
    assert.deepEqual(base.ships, shipsBefore);
  });

  it("keeps one overdue raid and one raid that is not overdue", () => {
    const { universe, planet, now } = stage("not-overdue");
    const base = parkBase(universe, 8, now);
    const overdueAt = now - MAINTENANCE_INTERVAL_MS - 1;
    const edgeAt = now - MAINTENANCE_INTERVAL_MS;
    universe.fleets["overdue-one"] = raid("overdue-one", base.id, planet, overdueAt);
    universe.fleets["edge-one"] = raid("edge-one", base.id, planet, edgeAt);
    const removed = disbandCappedOverduePirateRaids(universe, now);
    assert.equal(removed.removed, 0);
    assert.ok(universe.fleets["overdue-one"]);
    assert.ok(universe.fleets["edge-one"]);
  });

  it("does not launch catch-up from a capped base, and still advances nextRaidAt", () => {
    const now = 1_700_000_000_000;
    const universe = createUniverse("Catch-up base cap", 8);
    universe.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    const { player } = joinUniverse(universe, "Defender", now - 10 * 86_400_000);
    player.createdAt = now - 10 * 86_400_000;
    graduateNewbieProtection(universe, player);
    const planet = universe.planets[player.homePlanetId]!;
    const base = activePirateBases(universe).find((entry) => !entry.seasonalBoss)!;
    const far = now + 10 * PIRATE_RAID_PERIOD_MS;
    for (const other of Object.values(universe.pirateBases ?? {})) {
      if (other.id === base.id) continue;
      other.nextRaidAt = far;
      other.coalitionId = base.coalitionId;
    }
    for (const alien of Object.values(universe.alienBases ?? {})) {
      alien.nextRaidAt = far;
      alien.coalitionId = base.coalitionId;
    }
    base.nextRaidAt = now;
    base.ships = { ...base.ships, scout: (base.ships.scout ?? 0) + 30 };
    universe.fleets["already-overdue"] = raid(
      "already-overdue",
      base.id,
      planet,
      now - MAINTENANCE_INTERVAL_MS - 5_000,
    );
    delete universe.skipNpcRaids;
    const before = Object.keys(universe.fleets).length;
    tickPirates(universe, now);
    assert.equal(Object.keys(universe.fleets).length, before);
    assert.equal(base.nextRaidAt, rollNextRaidAt(base.id, now, PIRATE_RAID_PERIOD_MS));
    assert.ok(base.nextRaidAt > now);
  });

  it("still blocks a capped base when the NPC raid index does not list that fleet", () => {
    const now = 1_700_000_000_000;
    const universe = createUniverse("Catch-up index", 8);
    universe.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    const { player } = joinUniverse(universe, "Defender", now - 10 * 86_400_000);
    player.createdAt = now - 10 * 86_400_000;
    graduateNewbieProtection(universe, player);
    const planet = universe.planets[player.homePlanetId]!;
    const base = activePirateBases(universe).find((entry) => !entry.seasonalBoss)!;
    const far = now + 10 * PIRATE_RAID_PERIOD_MS;
    for (const other of Object.values(universe.pirateBases ?? {})) {
      if (other.id === base.id) continue;
      other.nextRaidAt = far;
      other.coalitionId = base.coalitionId;
    }
    for (const alien of Object.values(universe.alienBases ?? {})) {
      alien.nextRaidAt = far;
      alien.coalitionId = base.coalitionId;
    }
    base.nextRaidAt = now;
    base.ships = { ...base.ships, scout: (base.ships.scout ?? 0) + 30 };
    universe.fleets["already-overdue"] = raid(
      "already-overdue",
      base.id,
      planet,
      now - MAINTENANCE_INTERVAL_MS - 5_000,
    );
    // The */10 job keeps this thin list and does not load fleet documents.
    // A raid already in memory, or launched earlier in this catch-up, still counts.
    universe.pirateRaidCapRows = [];
    delete universe.skipNpcRaids;
    const before = Object.keys(universe.fleets).length;
    tickPirates(universe, now);
    assert.equal(Object.keys(universe.fleets).length, before);
    assert.equal(base.nextRaidAt, rollNextRaidAt(base.id, now, PIRATE_RAID_PERIOD_MS));
    assert.ok(base.nextRaidAt > now);
  });

  it("resolves the three oldest overdue raids on a planet and disbands the other two", () => {
    assert.equal(PIRATE_MAX_OVERDUE_RAIDS_PER_PLANET, 3);
    const { universe, planet, now } = stage("planet-cap");
    const overdue = now - MAINTENANCE_INTERVAL_MS - 60_000;
    const kept = ["p0", "p1", "p2"];
    const dropped = ["p3", "p4"];
    [...kept, ...dropped].forEach((id, index) => {
      const base = parkBase(universe, 8 + index, now);
      universe.fleets[id] = raid(id, base.id, planet, overdue + index * 1_000);
    });
    universe.capOverduePirateRaids = true;
    advanceUniverse(universe, now);
    const text = reportText(universe);
    assert.equal(Object.keys(universe.reports ?? {}).length, 3);
    for (const id of kept) assert.equal(text.includes(id), true);
    for (const id of dropped) {
      assert.equal(universe.fleets[id], undefined);
      assert.equal(text.includes(id), false);
    }
  });

  it("does not launch catch-up at a capped planet, and still advances nextRaidAt", () => {
    const now = 1_700_000_000_000;
    const universe = createUniverse("Catch-up planet cap", 8);
    universe.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    const { player } = joinUniverse(universe, "Defender", now - 10 * 86_400_000);
    player.createdAt = now - 10 * 86_400_000;
    graduateNewbieProtection(universe, player);
    const planet = universe.planets[player.homePlanetId]!;
    const base = activePirateBases(universe).find((entry) => !entry.seasonalBoss)!;
    const far = now + 10 * PIRATE_RAID_PERIOD_MS;
    for (const other of Object.values(universe.pirateBases ?? {})) {
      if (other.id === base.id) continue;
      other.nextRaidAt = far;
      other.coalitionId = base.coalitionId;
    }
    for (const alien of Object.values(universe.alienBases ?? {})) {
      alien.nextRaidAt = far;
      alien.coalitionId = base.coalitionId;
    }
    base.nextRaidAt = now;
    base.ships = { ...base.ships, scout: (base.ships.scout ?? 0) + 30 };
    // Same slot as the colony so the distance roll cannot reject the only planet.
    base.coords = { ...planet.coords };
    delete universe.skipNpcRaids;
    const open = structuredClone(universe);
    const overdue = now - MAINTENANCE_INTERVAL_MS - 5_000;
    for (let index = 0; index < PIRATE_MAX_OVERDUE_RAIDS_PER_PLANET; index += 1) {
      const id = `planet-cap-${index}`;
      universe.fleets[id] = raid(id, `other-base-${index}`, planet, overdue + index);
    }
    tickPirates(open, now);
    const control = Object.values(open.fleets).filter(
      (fleet) => fleet.ownerPlayerId === "npc_pirates" && fleet.departedAt === now,
    );
    assert.equal(control.length, 1);
    assert.equal(control[0]!.targetPlanetId, planet.id);
    tickPirates(universe, now);
    const launched = Object.values(universe.fleets).filter(
      (fleet) => fleet.ownerPlayerId === "npc_pirates" && fleet.departedAt === now,
    );
    assert.equal(launched.length, 0);
    assert.equal(base.nextRaidAt, rollNextRaidAt(base.id, now, PIRATE_RAID_PERIOD_MS));
    assert.equal(open.pirateBases![base.id]!.nextRaidAt, base.nextRaidAt);
  });

  it("applies the per-base cap before the per-planet cap", () => {
    const { universe, planet, now } = stage("both-caps");
    const overdue = now - MAINTENANCE_INTERVAL_MS - 120_000;
    const stacked = parkBase(universe, 8, now);
    for (let index = 0; index < 4; index += 1) {
      const id = `stack-${index}`;
      universe.fleets[id] = raid(id, stacked.id, planet, overdue + index * 1_000);
    }
    const singles = [10, 11, 12].map((slot, index) => {
      const base = parkBase(universe, slot, now);
      const id = `single-${index}`;
      universe.fleets[id] = raid(id, base.id, planet, overdue + 10_000 + index * 1_000);
      return id;
    });
    universe.capOverduePirateRaids = true;
    advanceUniverse(universe, now);
    const text = reportText(universe);
    assert.equal(text.includes("stack-0"), true);
    assert.equal(text.includes(singles[0]!), true);
    assert.equal(text.includes(singles[1]!), true);
    assert.equal(text.includes(singles[2]!), false);
    for (const id of ["stack-1", "stack-2", "stack-3", singles[2]!]) {
      assert.equal(text.includes(id), false);
      assert.equal(universe.fleets[id], undefined);
    }
    assert.equal(Object.keys(universe.reports ?? {}).length, 3);
  });

  it("leaves player fleets, alien raids, and returning pirate fleets in place", () => {
    const { universe, planet, now } = stage("untouched");
    const base = parkBase(universe, 8, now);
    const overdue = now - MAINTENANCE_INTERVAL_MS - 10_000;
    const player = planet.ownerPlayerId;
    universe.fleets["player-old"] = raid("player-old", planet.id, planet, overdue, {
      ownerPlayerId: player,
      originPlanetId: planet.id,
      originPirateBaseId: undefined,
      mission: "deploy",
      ships: { ...emptyFleetShips(), scout: 1 },
    });
    universe.fleets["alien-old"] = raid("alien-old", "alien-base", planet, overdue, {
      ownerPlayerId: "npc_aliens",
    });
    universe.fleets["pirate-return"] = raid("pirate-return", base.id, planet, overdue, {
      phase: "returning",
    });
    universe.fleets["pirate-live"] = raid("pirate-live", base.id, planet, overdue);
    const removed = disbandCappedOverduePirateRaids(universe, now);
    assert.equal(removed.removed, 0);
    for (const id of ["player-old", "alien-old", "pirate-return", "pirate-live"]) {
      assert.ok(universe.fleets[id], id);
    }
  });

  it("still launches at the planet the roll already chose when a different planet is capped", () => {
    const now = 1_700_000_000_000;
    const universe = createUniverse("Uncapped roll", 8);
    universe.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    const first = joinUniverse(universe, "Defender", now - 10 * 86_400_000);
    const second = joinUniverse(universe, "Neighbor", now - 10 * 86_400_000);
    for (const player of [first.player, second.player]) {
      player.createdAt = now - 10 * 86_400_000;
      graduateNewbieProtection(universe, player);
    }
    const base = activePirateBases(universe).find((entry) => !entry.seasonalBoss)!;
    const far = now + 10 * PIRATE_RAID_PERIOD_MS;
    for (const other of Object.values(universe.pirateBases ?? {})) {
      if (other.id === base.id) continue;
      other.nextRaidAt = far;
      other.coalitionId = base.coalitionId;
    }
    for (const alien of Object.values(universe.alienBases ?? {})) {
      alien.nextRaidAt = far;
      alien.coalitionId = base.coalitionId;
    }
    base.nextRaidAt = now;
    base.ships = { ...base.ships, scout: (base.ships.scout ?? 0) + 40 };
    const home = universe.planets[first.player.homePlanetId]!;
    base.coords = { ...home.coords };
    const picked = pickRaidTarget(universe, base, now, "pirate");
    assert.equal(picked?.kind, "planet");
    const chosen = picked && picked.kind === "planet" ? picked.planet : null;
    assert.ok(chosen);
    const otherPlanet = [first, second]
      .map((joined) => universe.planets[joined.player.homePlanetId]!)
      .find((planet) => planet.id !== chosen!.id)!;
    const overdue = now - MAINTENANCE_INTERVAL_MS - 5_000;
    for (let index = 0; index < PIRATE_MAX_OVERDUE_RAIDS_PER_PLANET; index += 1) {
      universe.fleets[`other-planet-${index}`] = raid(
        `other-planet-${index}`,
        `far-base-${index}`,
        otherPlanet,
        overdue + index,
      );
    }
    delete universe.skipNpcRaids;
    tickPirates(universe, now);
    const launched = Object.values(universe.fleets).filter(
      (fleet) => fleet.ownerPlayerId === "npc_pirates" && fleet.departedAt === now,
    );
    assert.equal(launched.length, 1);
    assert.equal(launched[0]!.targetPlanetId, chosen!.id);
  });
});
