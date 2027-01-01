import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { emptyFleetShips } from "./formulas.js";
import type {
  AcsGroup,
  FleetMission,
  FleetShips,
  MissionType,
  UniverseState,
} from "./types.js";
import { createMiniPlanet } from "./world-mini.js";
import { addDebris } from "./world-tick.js";
import { applyNpcRaidOnPlanet, createAlienBase, createPirateBase } from "./world-pirates.js";
import {
  advanceUniverse,
  createAlliance,
  createUniverse,
  joinUniverse,
  launchFleet,
  migrateOrResetUniverse,
} from "./world.js";
import { donateToAlliance, joinAlliance } from "./world-alliances.js";
import { graduateNewbieProtection } from "./test-graduate.js";
import {
  ALLIANCE_DONATE_ATTACK_LOCK_MS,
  ALLIANCE_DONATE_TENURE_MS,
  MAP_SYSTEMS,
} from "./catalog.js";
import { allianceDonationBlock } from "./world.js";

const TENURE_MS = 86_400_000;
const LOCK_MS = 600_000;

function readUniverse(name: string): UniverseState {
  const path = fileURLToPath(
    new URL(`../../../apps/server/src/fixtures/${name}`, import.meta.url),
  );
  return JSON.parse(readFileSync(path, "utf8")) as UniverseState;
}

function donorPair(name: string, now: number) {
  const universe = createUniverse(name, 1);
  universe.skipNpcRaids = true;
  const member = joinUniverse(universe, "Donor", now);
  const other = joinUniverse(universe, "Other", now + 1);
  assert.equal(
    createAlliance(universe, member.player.id, `${name} Pact`, "DN", "open", now).ok,
    true,
  );
  const alliance = Object.values(universe.alliances ?? {}).find((row) =>
    Boolean(row.members?.[member.player.id]),
  );
  assert.ok(alliance);
  const planet = universe.planets[member.planet.id]!;
  planet.resources = { metal: 5_000, crystal: 4_000, deuterium: 3_000 };
  planet.lastTickAt = now + 10;
  const otherPlanet = universe.planets[other.planet.id]!;
  otherPlanet.lastTickAt = now + 10;
  return { universe, member, other, alliance, planet, otherPlanet };
}

function snapshotGift(universe: UniverseState, planetId: string, allianceId: string) {
  const planet = universe.planets[planetId]!;
  const alliance = universe.alliances![allianceId]!;
  return {
    resources: { ...planet.resources },
    treasury: alliance.treasury ? { ...alliance.treasury } : undefined,
    donations: JSON.stringify(alliance.donations ?? []),
  };
}

function parkFleet(
  universe: UniverseState,
  partial: Pick<FleetMission, "id" | "ownerPlayerId" | "targetPlanetId" | "mission" | "phase"> &
    Partial<FleetMission>,
): void {
  const fleet: FleetMission = {
    originPlanetId: partial.originPlanetId ?? "origin",
    targetPlayerId: partial.targetPlayerId ?? null,
    targetCoords: partial.targetCoords ?? { galaxy: 1, system: 1, slot: 1 },
    ships: partial.ships ?? emptyFleetShips(),
    cargo: partial.cargo ?? { metal: 0, crystal: 0, deuterium: 0 },
    departedAt: partial.departedAt ?? 1,
    arrivesAt: partial.arrivesAt ?? 2,
    reportId: null,
    ...partial,
  };
  universe.fleets[fleet.id] = fleet;
}

describe("B7-142 alliance donate tenure", () => {
  it("B7-142 rejects a donation until 24h after joinedAt, including the founder", () => {
    const now = 5_000_000;
    const { universe, member, alliance, planet } = donorPair("Tenure", now);
    assert.equal(alliance.members[member.player.id]!.role, "founder");
    assert.equal(ALLIANCE_DONATE_TENURE_MS, TENURE_MS);
    assert.equal(ALLIANCE_DONATE_ATTACK_LOCK_MS, LOCK_MS);
    const before = snapshotGift(universe, planet.id, alliance.id);

    const early = donateToAlliance(
      universe,
      member.player.id,
      planet.id,
      { metal: 10, crystal: 0, deuterium: 0 },
      now + TENURE_MS - 1,
    );
    assert.equal(early.ok, false);
    if (!early.ok) {
      assert.match(early.error, /remaining/i);
      assert.match(early.error, /1s/);
      assert.equal(
        allianceDonationBlock(
          universe,
          planet,
          alliance.members[member.player.id]?.joinedAt,
          now + TENURE_MS - 1,
        ),
        early.error,
      );
    }
    assert.deepEqual(snapshotGift(universe, planet.id, alliance.id), before);

    const exact = donateToAlliance(
      universe,
      member.player.id,
      planet.id,
      { metal: 10, crystal: 0, deuterium: 0 },
      now + TENURE_MS,
    );
    assert.equal(exact.ok, true, exact.ok ? "" : exact.error);

    const ninety = donorPair("Tenure ninety", now);
    ninety.alliance.members[ninety.member.player.id]!.joinedAt =
      now + 20 - (TENURE_MS - 90 * 60 * 1000);
    const waited = donateToAlliance(
      ninety.universe,
      ninety.member.player.id,
      ninety.planet.id,
      { metal: 10, crystal: 0, deuterium: 0 },
      now + 20,
    );
    assert.equal(waited.ok, false);
    if (!waited.ok) assert.match(waited.error, /1h, 30m/);
  });

  it("B7-142 treats a missing or non-finite joinedAt as already eligible", () => {
    const now = 6_000_000;
    const missing = donorPair("Old join", now);
    delete missing.alliance.members[missing.member.player.id]!.joinedAt;
    const ok = donateToAlliance(
      missing.universe,
      missing.member.player.id,
      missing.planet.id,
      { metal: 8, crystal: 0, deuterium: 0 },
      now + 30,
    );
    assert.equal(ok.ok, true, ok.ok ? "" : ok.error);

    const bad = donorPair("Bad join", now);
    bad.alliance.members[bad.member.player.id]!.joinedAt = Number.NaN;
    const still = donateToAlliance(
      bad.universe,
      bad.member.player.id,
      bad.planet.id,
      { metal: 8, crystal: 0, deuterium: 0 },
      now + 30,
    );
    assert.equal(still.ok, true, still.ok ? "" : still.error);
  });
});

describe("B7-143 alliance donate attack lockout", () => {
  function eligible(name: string, now: number) {
    const row = donorPair(name, now);
    row.alliance.members[row.member.player.id]!.joinedAt = now - TENURE_MS;
    return row;
  }

  it("B7-143 blocks donation for 10 minutes after lastAttackedAt and not a millisecond longer", () => {
    const now = 7_000_000;
    const row = eligible("Lock", now);
    row.planet.lastAttackedAt = now + 40 - (LOCK_MS - 1);
    const before = snapshotGift(row.universe, row.planet.id, row.alliance.id);
    const blocked = donateToAlliance(
      row.universe,
      row.member.player.id,
      row.planet.id,
      { metal: 10, crystal: 0, deuterium: 0 },
      now + 40,
    );
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.match(blocked.error, /planet recently attacked or under attack/i);
      assert.doesNotMatch(blocked.error, /raid|inbound|fleet|fortress/i);
    }
    assert.deepEqual(snapshotGift(row.universe, row.planet.id, row.alliance.id), before);

    const open = eligible("Lock open", now);
    open.planet.lastAttackedAt = now + 40 - LOCK_MS;
    const allowed = donateToAlliance(
      open.universe,
      open.member.player.id,
      open.planet.id,
      { metal: 10, crystal: 0, deuterium: 0 },
      now + 40,
    );
    assert.equal(allowed.ok, true, allowed.ok ? "" : allowed.error);
  });

  it("B7-143 blocks an inbound hostile fleet, including holding ACS, and ignores peaceful fleets", () => {
    const now = 8_000_000;
    const row = eligible("Inbound", now);
    const hostile: MissionType[] = ["raid", "occupy", "pirateRaid", "alienRaid"];
    for (const mission of hostile) {
      const sample = eligible(`In ${mission}`, now);
      parkFleet(sample.universe, {
        id: `flt-${mission}`,
        ownerPlayerId: mission.startsWith("pirate") || mission.startsWith("alien")
          ? "npc_pirates"
          : sample.other.player.id,
        targetPlanetId: sample.planet.id,
        targetPlayerId: sample.member.player.id,
        mission,
        phase: "outbound",
        originPirateBaseId: mission === "pirateRaid" ? "pir_1" : undefined,
      });
      const denied = donateToAlliance(
        sample.universe,
        sample.member.player.id,
        sample.planet.id,
        { metal: 4, crystal: 0, deuterium: 0 },
        now + 50,
      );
      assert.equal(denied.ok, false, mission);
      if (!denied.ok) {
        assert.match(denied.error, /planet recently attacked or under attack/i);
      }
      assert.equal(sample.planet.resources.metal, 5_000);
    }

    parkFleet(row.universe, {
      id: "flt-hold",
      ownerPlayerId: row.other.player.id,
      targetPlanetId: row.planet.id,
      mission: "raid",
      phase: "holding",
      acsGroupId: "acs_hold",
    });
    const group: AcsGroup = {
      id: "acs_hold",
      allianceId: "ally_other",
      leaderPlayerId: row.other.player.id,
      mission: "raid",
      targetCoords: { ...row.planet.coords },
      targetPlanetId: row.planet.id,
      targetPlayerId: row.member.player.id,
      fleetIds: ["flt-hold"],
      createdAt: now,
      joinClosesAt: now + 1,
      resolvesAt: now + 60_000,
      status: "locked",
    };
    row.universe.acsGroups = { [group.id]: group };
    const holding = donateToAlliance(
      row.universe,
      row.member.player.id,
      row.planet.id,
      { metal: 4, crystal: 0, deuterium: 0 },
      now + 50,
    );
    assert.equal(holding.ok, false);
    delete row.universe.fleets["flt-hold"];

    const peaceful: MissionType[] = ["espionage", "transport", "harvest", "deploy"];
    for (const mission of peaceful) {
      parkFleet(row.universe, {
        id: `flt-${mission}`,
        ownerPlayerId: row.other.player.id,
        targetPlanetId: row.planet.id,
        mission,
        phase: "outbound",
      });
    }
    parkFleet(row.universe, {
      id: "flt-return",
      ownerPlayerId: row.other.player.id,
      targetPlanetId: row.planet.id,
      mission: "raid",
      phase: "returning",
    });
    parkFleet(row.universe, {
      id: "flt-own",
      ownerPlayerId: row.member.player.id,
      targetPlanetId: row.planet.id,
      mission: "raid",
      phase: "outbound",
    });
    const cancelled: AcsGroup = {
      id: "acs_empty",
      allianceId: "ally_other",
      leaderPlayerId: row.other.player.id,
      mission: "raid",
      targetCoords: { ...row.planet.coords },
      targetPlanetId: row.planet.id,
      targetPlayerId: row.member.player.id,
      fleetIds: [],
      createdAt: now,
      joinClosesAt: now,
      resolvesAt: null,
      status: "cancelled",
    };
    row.universe.acsGroups.acs_empty = cancelled;
    const allowed = donateToAlliance(
      row.universe,
      row.member.player.id,
      row.planet.id,
      { metal: 4, crystal: 0, deuterium: 0 },
      now + 50,
    );
    assert.equal(allowed.ok, true, allowed.ok ? "" : allowed.error);
  });

  it("B7-143 keeps the lock on the attacked planet only", () => {
    const now = 8_500_000;
    const row = eligible("Per planet", now);
    const colonyId = "plnt_donate_colony";
    row.universe.planets[colonyId] = {
      ...structuredClone(row.planet),
      id: colonyId,
      name: "Colony",
      coords: { galaxy: 1, system: 1, slot: 6 },
      resources: { metal: 800, crystal: 0, deuterium: 0 },
      lastTickAt: now + 10,
    };
    delete row.universe.planets[colonyId]!.lastAttackedAt;
    row.member.player.planetIds.push(colonyId);
    row.planet.lastAttackedAt = now + 60 - 1_000;
    parkFleet(row.universe, {
      id: "flt-a",
      ownerPlayerId: row.other.player.id,
      targetPlanetId: row.planet.id,
      mission: "raid",
      phase: "outbound",
    });
    const fromHome = donateToAlliance(
      row.universe,
      row.member.player.id,
      row.planet.id,
      { metal: 10, crystal: 0, deuterium: 0 },
      now + 60,
    );
    assert.equal(fromHome.ok, false);
    const fromColony = donateToAlliance(
      row.universe,
      row.member.player.id,
      colonyId,
      { metal: 10, crystal: 0, deuterium: 0 },
      now + 60,
    );
    assert.equal(fromColony.ok, true, fromColony.ok ? "" : fromColony.error);
    assert.equal(row.universe.planets[colonyId]!.resources.metal, 790);
    assert.equal(row.planet.resources.metal, 5_000);
  });

  function arrivedRaid(name: string, ships: Partial<FleetShips> = { interceptor: 30 }) {
    const now = 9_000_000;
    const universe = createUniverse(name, 1);
    universe.skipNpcRaids = true;
    const attacker = joinUniverse(universe, "Raider", now);
    const defender = joinUniverse(universe, "Defender", now + 1);
    graduateNewbieProtection(universe, defender.player);
    const home = universe.planets[attacker.planet.id]!;
    const target = universe.planets[defender.planet.id]!;
    home.ships = emptyFleetShips();
    Object.assign(home.ships, ships);
    home.resources.deuterium = 80_000;
    home.lastTickAt = now + 5;
    target.lastTickAt = now + 5;
    target.ships = emptyFleetShips();
    target.defenses = { ...target.defenses };
    const launch = launchFleet(universe, {
      playerId: attacker.player.id,
      mission: "raid",
      ships,
      targetPlanetId: target.id,
      now: now + 5,
    });
    assert.equal(launch.ok, true, launch.ok ? "" : launch.error);
    if (!launch.ok) throw new Error(launch.error);
    advanceUniverse(universe, launch.fleet.arrivesAt);
    return { universe, target, when: launch.fleet.arrivesAt };
  }

  it("B7-143 stamps lastAttackedAt when a player raid resolves", () => {
    const { universe, target, when } = arrivedRaid("Stamp raid");
    assert.equal(universe.planets[target.id]!.lastAttackedAt, when);
  });

  it("B7-143 stamps lastAttackedAt when an occupied mini is fought and not when it is empty", () => {
    const now = 9_100_000;
    const universe = createUniverse("Stamp occupy", 1);
    universe.skipNpcRaids = true;
    const attacker = joinUniverse(universe, "Occ", now);
    const defender = joinUniverse(universe, "Hold", now + 1);
    graduateNewbieProtection(universe, defender.player);
    const mini = createMiniPlanet(universe.seed ?? universe.id, 1, 2, 20, now, "standard");
    mini.ownerPlayerId = defender.player.id;
    defender.player.planetIds.push(mini.id);
    mini.ships = emptyFleetShips();
    mini.lastTickAt = now + 5;
    universe.planets[mini.id] = mini;
    universe.miniPlanetIds = [mini.id];
    const home = universe.planets[attacker.planet.id]!;
    home.ships = emptyFleetShips();
    home.ships.swarmMothership = 1;
    home.ships.interceptor = 40;
    home.resources.deuterium = 80_000;
    home.lastTickAt = now + 5;
    const launch = launchFleet(universe, {
      playerId: attacker.player.id,
      mission: "occupy",
      ships: { swarmMothership: 1, interceptor: 40 },
      targetPlanetId: mini.id,
      now: now + 5,
    });
    assert.equal(launch.ok, true, launch.ok ? "" : launch.error);
    if (!launch.ok) return;
    advanceUniverse(universe, launch.fleet.arrivesAt);
    assert.equal(universe.planets[mini.id]!.lastAttackedAt, launch.fleet.arrivesAt);

    const empty = createUniverse("Stamp empty occupy", 1);
    empty.skipNpcRaids = true;
    const pilot = joinUniverse(empty, "Empty", now);
    const bare = createMiniPlanet(empty.seed ?? empty.id, 1, 3, 20, now, "standard");
    bare.lastTickAt = now + 5;
    empty.planets[bare.id] = bare;
    empty.miniPlanetIds = [bare.id];
    const origin = empty.planets[pilot.planet.id]!;
    origin.ships = emptyFleetShips();
    origin.ships.swarmMothership = 1;
    origin.resources.deuterium = 80_000;
    origin.lastTickAt = now + 5;
    const quiet = launchFleet(empty, {
      playerId: pilot.player.id,
      mission: "occupy",
      ships: { swarmMothership: 1 },
      targetPlanetId: bare.id,
      now: now + 5,
    });
    assert.equal(quiet.ok, true, quiet.ok ? "" : quiet.error);
    if (!quiet.ok) return;
    advanceUniverse(empty, quiet.fleet.arrivesAt);
    assert.equal(empty.planets[bare.id]!.lastAttackedAt, undefined);
  });

  it("B7-143 stamps lastAttackedAt when a Joint Strike raid resolves", () => {
    const now = 9_200_000;
    const universe = createUniverse("Stamp acs", 1);
    universe.skipNpcRaids = true;
    const leader = joinUniverse(universe, "Lead", now);
    const wing = joinUniverse(universe, "Wing", now + 1);
    const defender = joinUniverse(universe, "Mark", now + 2);
    graduateNewbieProtection(universe, defender.player);
    assert.equal(
      createAlliance(universe, leader.player.id, "Strike", "ST", "open", now).ok,
      true,
    );
    const allianceId = leader.player.allianceId!;
    assert.equal(
      joinAlliance(universe, wing.player.id, { allianceId }, now + 3).ok,
      true,
    );
    for (const id of [leader.planet.id, wing.planet.id]) {
      const body = universe.planets[id]!;
      body.ships = emptyFleetShips();
      body.ships.interceptor = 20;
      body.resources.deuterium = 80_000;
      body.lastTickAt = now + 5;
    }
    const target = universe.planets[defender.planet.id]!;
    target.ships = emptyFleetShips();
    target.lastTickAt = now + 5;
    const lead = launchFleet(universe, {
      playerId: leader.player.id,
      mission: "raid",
      ships: { interceptor: 10 },
      targetPlanetId: target.id,
      openAcs: true,
      now: now + 5,
    });
    assert.equal(lead.ok, true, lead.ok ? "" : lead.error);
    if (!lead.ok) return;
    const join = launchFleet(universe, {
      playerId: wing.player.id,
      mission: "raid",
      ships: { interceptor: 10 },
      targetPlanetId: target.id,
      acsGroupId: lead.fleet.acsGroupId!,
      now: now + 6,
    });
    assert.equal(join.ok, true, join.ok ? "" : join.error);
    if (!join.ok) return;
    const firstAt = Math.min(lead.fleet.arrivesAt, join.fleet.arrivesAt);
    advanceUniverse(universe, firstAt);
    const holding = Object.values(universe.fleets).some(
      (fleet) => fleet.acsGroupId === lead.fleet.acsGroupId && fleet.phase === "holding",
    );
    assert.equal(holding, true);
    assert.equal(universe.planets[target.id]!.lastAttackedAt, undefined);
    const resolveAt = Math.max(lead.fleet.arrivesAt, join.fleet.arrivesAt);
    advanceUniverse(universe, resolveAt + 1);
    const report = Object.values(universe.reports ?? {}).find(
      (row) => row.defenderPlayerId === defender.player.id,
    );
    assert.ok(report, "joint strike wrote a combat report");
    assert.equal(universe.planets[target.id]!.lastAttackedAt, report.at);
  });

  it("B7-143 stamps lastAttackedAt for an NPC pirate raid and an NPC alien raid", () => {
    const NOW = 1_700_000_000_000;
    const universe = createUniverse("Stamp pirate", 1, 1, { lazySeed: true });
    universe.skipPirateTopUp = true;
    universe.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    const { player, planet } = joinUniverse(universe, "Hit", NOW);
    graduateNewbieProtection(universe, player);
    const body = universe.planets[planet.id]!;
    body.ships = emptyFleetShips();
    body.resources = { metal: 0, crystal: 0, deuterium: 0 };
    body.lastTickAt = NOW;
    const base = createPirateBase(
      universe.seed ?? universe.id,
      body.coords.galaxy,
      Math.min(MAP_SYSTEMS, body.coords.system + 1),
      2,
      NOW,
      0,
    );
    base.ships = { ...emptyFleetShips(), interceptor: 12 };
    universe.pirateBases = { [base.id]: base };
    applyNpcRaidOnPlanet(universe, base, body, NOW, "pirate", () => {});
    assert.equal(body.lastAttackedAt, NOW);

    const alienUniverse = createUniverse("Stamp alien", 1, 1, { lazySeed: true });
    const alienJoin = joinUniverse(alienUniverse, "AlienHit", NOW);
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
    alien.ships = { ...emptyFleetShips(), interceptor: 12 };
    alien.buildupEndsAt = NOW - 1;
    alienUniverse.alienBases = { [alien.id]: alien };
    applyNpcRaidOnPlanet(alienUniverse, alien, alienPlanet, NOW, "alien", () => {});
    assert.equal(alienPlanet.lastAttackedAt, NOW);
  });

  it("B7-143 does not stamp espionage, transport, deploy, harvest, colonize, expedition, or vacation", () => {
    const now = 9_400_000;
    const universe = createUniverse("No stamp", 1, 1, { now: 1_700_000_000_000 });
    universe.skipNpcRaids = true;
    const player = joinUniverse(universe, "Quiet", now);
    const foe = joinUniverse(universe, "Far", now + 1);
    graduateNewbieProtection(universe, foe.player);
    // B7-227: home + seeded colony + one colonize needs cap 3 (Stellar Cartography 6).
    player.player.research.astrophysics = 6;
    player.player.research.computerTech = 6;
    const home = universe.planets[player.planet.id]!;
    const away = universe.planets[foe.planet.id]!;
    home.coords = { galaxy: 1, system: 4, slot: 4 };
    away.coords = { galaxy: 1, system: 4, slot: 8 };
    home.ships = emptyFleetShips();
    home.ships.probe = 2;
    home.ships.hauler = 2;
    home.ships.recycler = 1;
    home.ships.colonyShip = 1;
    home.resources = { metal: 50_000, crystal: 50_000, deuterium: 80_000 };
    home.lastTickAt = now + 5;
    away.lastTickAt = now + 5;
    away.ships = emptyFleetShips();

    const spy = launchFleet(universe, {
      playerId: player.player.id,
      mission: "espionage",
      ships: { probe: 1 },
      targetPlanetId: away.id,
      now: now + 5,
    });
    assert.equal(spy.ok, true, spy.ok ? "" : spy.error);
    if (!spy.ok) return;
    advanceUniverse(universe, spy.fleet.arrivesAt);
    assert.equal(universe.planets[away.id]!.lastAttackedAt, undefined);
    universe.fleets = {};

    const colonyId = "plnt_quiet_colony";
    universe.planets[colonyId] = {
      ...structuredClone(home),
      id: colonyId,
      name: "Away",
      coords: { galaxy: 1, system: 4, slot: 5 },
      ships: emptyFleetShips(),
      resources: { metal: 0, crystal: 0, deuterium: 0 },
      lastTickAt: spy.fleet.arrivesAt,
    };
    player.player.planetIds.push(colonyId);
    home.ships.hauler = 1;
    home.lastTickAt = spy.fleet.arrivesAt;
    const haul = launchFleet(universe, {
      playerId: player.player.id,
      mission: "transport",
      ships: { hauler: 1 },
      targetPlanetId: colonyId,
      cargo: { metal: 10, crystal: 0, deuterium: 0 },
      now: spy.fleet.arrivesAt,
      originPlanetId: home.id,
    });
    assert.equal(haul.ok, true, haul.ok ? "" : haul.error);
    if (!haul.ok) return;
    advanceUniverse(universe, haul.fleet.arrivesAt);
    assert.equal(universe.planets[colonyId]!.lastAttackedAt, undefined);

    home.ships.hauler = 1;
    home.lastTickAt = haul.fleet.arrivesAt;
    const deploy = launchFleet(universe, {
      playerId: player.player.id,
      mission: "deploy",
      ships: { hauler: 1 },
      targetPlanetId: away.id,
      now: haul.fleet.arrivesAt,
      originPlanetId: home.id,
    });
    assert.equal(deploy.ok, true, deploy.ok ? "" : deploy.error);
    if (!deploy.ok) return;
    advanceUniverse(universe, deploy.fleet.arrivesAt);
    assert.equal(universe.planets[away.id]!.lastAttackedAt, undefined);

    addDebris(universe, { galaxy: 1, system: 4, slot: 16 }, { metal: 100, crystal: 40, deuterium: 0 });
    home.ships.recycler = 1;
    home.lastTickAt = deploy.fleet.arrivesAt;
    const harvest = launchFleet(universe, {
      playerId: player.player.id,
      mission: "harvest",
      ships: { recycler: 1 },
      targetCoords: { galaxy: 1, system: 4, slot: 16 },
      now: deploy.fleet.arrivesAt,
      originPlanetId: home.id,
    });
    assert.equal(harvest.ok, true, harvest.ok ? "" : harvest.error);
    if (!harvest.ok) return;
    advanceUniverse(universe, harvest.fleet.arrivesAt);
    assert.equal(universe.planets[home.id]!.lastAttackedAt, undefined);
    universe.fleets = {};

    home.ships.colonyShip = 1;
    home.lastTickAt = harvest.fleet.arrivesAt;
    const colonize = launchFleet(universe, {
      playerId: player.player.id,
      mission: "colonize",
      ships: { colonyShip: 1 },
      targetCoords: { galaxy: 1, system: 5, slot: 3 },
      now: harvest.fleet.arrivesAt,
      originPlanetId: home.id,
    });
    assert.equal(colonize.ok, true, colonize.ok ? "" : colonize.error);
    if (!colonize.ok) return;
    advanceUniverse(universe, colonize.fleet.arrivesAt);
    assert.equal(universe.planets[home.id]!.lastAttackedAt, undefined);
    universe.fleets = {};

    home.ships.hauler = 1;
    home.lastTickAt = colonize.fleet.arrivesAt;
    const expedition = launchFleet(universe, {
      playerId: player.player.id,
      mission: "expedition",
      ships: { hauler: 1 },
      targetCoords: { galaxy: 1, system: 4, slot: 16 },
      now: colonize.fleet.arrivesAt,
      originPlanetId: home.id,
    });
    assert.equal(expedition.ok, true, expedition.ok ? "" : expedition.error);
    if (!expedition.ok) return;
    advanceUniverse(universe, expedition.fleet.arrivesAt);
    assert.equal(universe.planets[home.id]!.lastAttackedAt, undefined);

    const vac = createUniverse("Vacation stamp", 1);
    vac.skipNpcRaids = true;
    const raider = joinUniverse(vac, "Vacation raider", now);
    const sleeper = joinUniverse(vac, "Sleeper", now + 1);
    graduateNewbieProtection(vac, sleeper.player);
    const from = vac.planets[raider.planet.id]!;
    const bed = vac.planets[sleeper.planet.id]!;
    from.ships = emptyFleetShips();
    from.ships.interceptor = 20;
    from.resources.deuterium = 80_000;
    from.lastTickAt = now + 20;
    bed.lastTickAt = now + 20;
    bed.ships = emptyFleetShips();
    const hit = launchFleet(vac, {
      playerId: raider.player.id,
      mission: "raid",
      ships: { interceptor: 10 },
      targetPlanetId: bed.id,
      now: now + 20,
    });
    assert.equal(hit.ok, true, hit.ok ? "" : hit.error);
    if (!hit.ok) return;
    sleeper.player.vacationMode = { startedAt: hit.fleet.departedAt };
    advanceUniverse(vac, hit.fleet.arrivesAt);
    assert.equal(hit.fleet.reportId, null);
    assert.equal(vac.planets[bed.id]!.lastAttackedAt, undefined);
  });

  it("B7-143 old save without lastAttackedAt or joinedAt still donates", () => {
    const raw = readUniverse("pre-row-save.json");
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    const universe = loaded.universe;
    const planetId = "plnt_fixture_row";
    const playerId = "plyr_fixture_row";
    const planet = universe.planets[planetId]!;
    const player = universe.players[playerId]!;
    assert.equal(planet.resources.metal, 123456);
    assert.equal(planet.buildings.metalMine, 7);
    assert.equal(player.research.energyTech, 3);
    assert.equal(planet.lastAttackedAt, undefined);
    assert.equal(
      createAlliance(universe, playerId, "Old Vault", "OV", "open", planet.lastTickAt).ok,
      true,
    );
    const alliance = universe.alliances![player.allianceId!]!;
    delete alliance.members[playerId]!.joinedAt;
    planet.resources.metal = 123456;
    const paid = donateToAlliance(
      universe,
      playerId,
      planetId,
      { metal: 10, crystal: 0, deuterium: 0 },
      planet.lastTickAt,
    );
    assert.equal(paid.ok, true, paid.ok ? "" : paid.error);
    assert.equal(planet.resources.metal, 123446);
    assert.equal(planet.buildings.metalMine, 7);
    assert.equal(player.research.energyTech, 3);
    assert.equal(alliance.treasury?.metal, 10);
  });
});
