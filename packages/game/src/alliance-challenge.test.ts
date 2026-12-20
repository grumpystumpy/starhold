import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { emptyDefenses, emptyFleetShips } from "./formulas.js";
import type { FleetMission, UniverseState } from "./types.js";
import { resolveFleetArrival } from "./world-arrival.js";
import {
  ALLIANCE_CHALLENGE_CATALOG,
  allianceChallengeViewFor,
  challengeKindForWeek,
  createAlliance,
  createAlienBase,
  createPirateBase,
  createUniverse,
  ensureAllianceChallenge,
  ensureUniverseShape,
  joinAlliance,
  joinUniverse,
  leaveAlliance,
  migrateOrResetUniverse,
  nextUtcWeekStart,
  noteAllianceChallenge,
  playerView,
  resolveAlienRaidArrival,
  resolveExpeditionArrival,
  resolvePirateRaidArrival,
  scaleChallengeTarget,
  settleAllianceChallengeClaim,
  utcWeekKey,
} from "./world.js";

const WED = Date.UTC(2026, 9, 14, 15, 0, 0);
const NEXT_MON = Date.UTC(2026, 9, 19, 0, 0, 0);

function quiet(name: string) {
  const universe = createUniverse(name, 1, 1, { lazySeed: true });
  if (universe.seedCursor) universe.seedCursor.done = true;
  universe.skipNpcRaids = true;
  universe.skipPirateTopUp = true;
  return universe;
}

function raidFleet(
  playerId: string,
  originId: string,
  base: { id: string; coords: { galaxy: number; system: number; slot: number } },
  mission: "pirateRaid" | "alienRaid",
  now: number,
): FleetMission {
  return {
    id: `hit-${base.id}`,
    ownerPlayerId: playerId,
    originPlanetId: originId,
    targetPlanetId: null,
    targetPlayerId: null,
    targetCoords: { ...base.coords },
    targetPirateBaseId: mission === "pirateRaid" ? base.id : null,
    targetAlienBaseId: mission === "alienRaid" ? base.id : null,
    mission,
    ships: { ...emptyFleetShips(), cruiser: 40 },
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    departedAt: now,
    arrivesAt: now,
    phase: "outbound",
    reportId: null,
  };
}

describe("weekly alliance challenges", () => {
  it("rotates by ISO week and freezes a scaled target", () => {
    assert.equal(challengeKindForWeek("2026-W42"), challengeKindForWeek("2026-W42"));
    const kinds = new Set(
      ["2026-W40", "2026-W41", "2026-W42", "2026-W43", "2026-W44", "2026-W45"].map(
        challengeKindForWeek,
      ),
    );
    assert.ok(kinds.size >= 2);
    assert.equal(scaleChallengeTarget(10, 1, "pirateBases"), 5);
    assert.equal(scaleChallengeTarget(10, 6, "pirateBases"), 10);
    assert.equal(scaleChallengeTarget(10, 8, "pirateBases"), 15);
    assert.equal(scaleChallengeTarget(10, 13, "pirateBases"), 20);
    assert.equal(scaleChallengeTarget(500_000, 1, "debris"), 250_000);
    assert.equal(scaleChallengeTarget(5, 1, "alienBases"), 3);
    assert.equal(nextUtcWeekStart(WED), NEXT_MON);
    assert.equal(nextUtcWeekStart(Date.UTC(2026, 9, 12, 0, 0, 0)), NEXT_MON);

    const universe = quiet("scale");
    const founder = joinUniverse(universe, "Solo", WED);
    assert.equal(
      createAlliance(universe, founder.player.id, "Small", "sm", "open", WED).ok,
      true,
    );
    const alliance = universe.alliances![founder.player.allianceId!]!;
    const opened = ensureAllianceChallenge(alliance, WED);
    const frozen = opened.target;
    const recruit = joinUniverse(universe, "Extra", WED + 1);
    assert.equal(
      joinAlliance(universe, recruit.player.id, { allianceId: alliance.id }, WED + 2).ok,
      true,
    );
    assert.equal(ensureAllianceChallenge(alliance, WED).target, frozen);
    assert.equal(opened.memberCountAtOpen, 1);
  });

  it("attributes pirate, alien, expedition, and debris progress to the member who did it", () => {
    const universe = quiet("credit");
    const hunter = joinUniverse(universe, "Hunter", WED);
    const other = joinUniverse(universe, "Other", WED + 1);
    assert.equal(
      createAlliance(universe, hunter.player.id, "Credit", "crd", "open", WED).ok,
      true,
    );
    const allianceId = hunter.player.allianceId!;
    assert.equal(
      joinAlliance(universe, other.player.id, { allianceId }, WED + 2).ok,
      true,
    );
    const alliance = universe.alliances![allianceId]!;
    const weekKey = utcWeekKey(WED);
    const pirate = createPirateBase(
      universe.seed ?? universe.id,
      hunter.planet.coords.galaxy,
      hunter.planet.coords.system + 1,
      3,
      WED,
      1,
    );
    pirate.ships = emptyFleetShips();
    pirate.defenses = emptyDefenses();
    universe.pirateBases![pirate.id] = pirate;
    alliance.weeklyChallenge = {
      weekKey,
      kind: "pirateBases",
      target: 2,
      progress: 0,
      contributions: {},
      claimedBy: {},
      memberCountAtOpen: 2,
    };
    resolvePirateRaidArrival(
      universe,
      raidFleet(hunter.player.id, hunter.planet.id, pirate, "pirateRaid", WED),
      WED,
    );
    assert.equal(alliance.weeklyChallenge?.contributions[hunter.player.id], 1);
    assert.equal(alliance.weeklyChallenge?.contributions[other.player.id], undefined);
    noteAllianceChallenge(universe, other.player.id, "expeditions", 1, WED);
    assert.equal(alliance.weeklyChallenge?.progress, 1);

    alliance.weeklyChallenge = {
      weekKey,
      kind: "alienBases",
      target: 1,
      progress: 0,
      contributions: {},
      claimedBy: {},
    };
    const alien = createAlienBase(
      universe,
      hunter.planet.coords.galaxy,
      hunter.planet.coords.system + 2,
      4,
      WED,
      hunter.player.id,
      1,
    );
    alien.ships = emptyFleetShips();
    alien.defenses = emptyDefenses();
    alien.buildupEndsAt = WED;
    universe.alienBases![alien.id] = alien;
    resolveAlienRaidArrival(
      universe,
      raidFleet(hunter.player.id, hunter.planet.id, alien, "alienRaid", WED),
      WED,
    );
    assert.equal(alliance.weeklyChallenge?.contributions[hunter.player.id], 1);
    assert.equal(alien.destroyedAt, WED);

    alliance.weeklyChallenge = {
      weekKey,
      kind: "expeditions",
      target: 1,
      progress: 0,
      contributions: {},
      claimedBy: {},
    };
    resolveExpeditionArrival(
      universe,
      {
        id: "xpd-credit",
        ownerPlayerId: hunter.player.id,
        originPlanetId: hunter.planet.id,
        targetPlanetId: null,
        targetPlayerId: null,
        targetCoords: {
          galaxy: hunter.planet.coords.galaxy,
          system: hunter.planet.coords.system,
          slot: 16,
        },
        mission: "expedition",
        ships: { ...emptyFleetShips(), scout: 1 },
        cargo: { metal: 0, crystal: 0, deuterium: 0 },
        departedAt: WED,
        arrivesAt: WED,
        phase: "outbound",
        reportId: null,
      },
      WED,
    );
    assert.equal(alliance.weeklyChallenge?.contributions[hunter.player.id], 1);

    alliance.weeklyChallenge = {
      weekKey,
      kind: "debris",
      target: 100,
      progress: 0,
      contributions: {},
      claimedBy: {},
    };
    const debrisCoords = {
      galaxy: hunter.planet.coords.galaxy,
      system: hunter.planet.coords.system,
      slot: 16,
    };
    universe.debris[`${debrisCoords.galaxy}:${debrisCoords.system}:${debrisCoords.slot}`] = {
      coords: debrisCoords,
      metal: 4_000,
      crystal: 1_000,
    };
    const harvest: FleetMission = {
      id: "harvest-credit",
      ownerPlayerId: hunter.player.id,
      originPlanetId: hunter.planet.id,
      targetPlanetId: null,
      targetPlayerId: null,
      targetCoords: debrisCoords,
      mission: "harvest",
      ships: { ...emptyFleetShips(), recycler: 1 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: WED,
      arrivesAt: WED,
      phase: "outbound",
      reportId: null,
    };
    universe.fleets[harvest.id] = harvest;
    resolveFleetArrival(universe, harvest, WED);
    const hauled = harvest.cargo.metal + harvest.cargo.crystal;
    assert.ok(hauled > 0);
    assert.equal(alliance.weeklyChallenge?.contributions[hunter.player.id], hauled);
    const outsider = joinUniverse(universe, "Lone", WED + 3);
    noteAllianceChallenge(universe, outsider.player.id, "debris", 50, WED);
    assert.equal(alliance.weeklyChallenge?.contributions[outsider.player.id], undefined);
  });

  it("pays once, blocks leave-and-rejoin and a second alliance, and drops last week on rollover", () => {
    const universe = quiet("claim");
    const founder = joinUniverse(universe, "Founder", WED);
    const wing = joinUniverse(universe, "Wing", WED + 1);
    assert.equal(
      createAlliance(universe, founder.player.id, "Claim", "clm", "open", WED).ok,
      true,
    );
    const allianceId = founder.player.allianceId!;
    assert.equal(
      joinAlliance(universe, wing.player.id, { allianceId }, WED + 2).ok,
      true,
    );
    const alliance = universe.alliances![allianceId]!;
    alliance.weeklyChallenge = {
      weekKey: utcWeekKey(WED),
      kind: "expeditions",
      target: 1,
      progress: 1,
      contributions: { [wing.player.id]: 1 },
      claimedBy: {},
      memberCountAtOpen: 2,
    };
    const before = wing.player.starshards ?? 0;
    const first = settleAllianceChallengeClaim(universe, wing.player.id, WED);
    assert.equal(first.ok, true);
    assert.equal(
      wing.player.starshards,
      before + ALLIANCE_CHALLENGE_CATALOG.expeditions.reward.starshards,
    );
    const again = settleAllianceChallengeClaim(universe, wing.player.id, WED);
    assert.equal(again.ok, false);
    if (!again.ok) assert.match(again.error, /Already claimed/);
    assert.equal(
      wing.player.starshards,
      before + ALLIANCE_CHALLENGE_CATALOG.expeditions.reward.starshards,
    );

    assert.equal(leaveAlliance(universe, wing.player.id, WED + 3).ok, true);
    assert.equal(
      joinAlliance(universe, wing.player.id, { allianceId }, WED + 4).ok,
      true,
    );
    const rejoined = settleAllianceChallengeClaim(universe, wing.player.id, WED + 5);
    assert.equal(rejoined.ok, false);
    if (!rejoined.ok) assert.match(rejoined.error, /Already claimed/);
    assert.equal(
      wing.player.starshards,
      before + ALLIANCE_CHALLENGE_CATALOG.expeditions.reward.starshards,
    );

    assert.equal(leaveAlliance(universe, wing.player.id, WED + 6).ok, true);
    assert.equal(
      createAlliance(universe, wing.player.id, "Second", "sec", "open", WED + 7).ok,
      true,
    );
    const second = universe.alliances![wing.player.allianceId!]!;
    second.weeklyChallenge = {
      weekKey: utcWeekKey(WED),
      kind: "expeditions",
      target: 1,
      progress: 5,
      contributions: { [wing.player.id]: 5 },
      claimedBy: {},
    };
    const hopped = settleAllianceChallengeClaim(universe, wing.player.id, WED + 8);
    assert.equal(hopped.ok, false);
    if (!hopped.ok) assert.match(hopped.error, /Already claimed/);

    const fresh = quiet("rollover");
    const solo = joinUniverse(fresh, "Late", WED);
    assert.equal(
      createAlliance(fresh, solo.player.id, "Late", "lte", "open", WED).ok,
      true,
    );
    const late = fresh.alliances![solo.player.allianceId!]!;
    late.weeklyChallenge = {
      weekKey: utcWeekKey(Date.UTC(2026, 9, 11, 12, 0, 0)),
      kind: "pirateBases",
      target: 1,
      progress: 9,
      contributions: { [solo.player.id]: 9 },
      claimedBy: {},
    };
    const shards = solo.player.starshards ?? 0;
    const rolled = settleAllianceChallengeClaim(fresh, solo.player.id, WED);
    assert.equal(rolled.ok, false);
    if (!rolled.ok) assert.match(rolled.error, /not finished|contributed/);
    assert.equal(late.weeklyChallenge?.weekKey, utcWeekKey(WED));
    assert.equal(late.weeklyChallenge?.progress, 0);
    assert.equal(solo.player.starshards ?? 0, shards);

    const view = allianceChallengeViewFor(fresh, late, solo.player.id, WED);
    assert.equal(view.canClaim, false);
    assert.equal(view.resetsAt, NEXT_MON);
    const leech = settleAllianceChallengeClaim(fresh, solo.player.id, WED);
    assert.equal(leech.ok, false);
  });
});

describe("old saves without challenge or bounty fields", () => {
  it("loads an in-flight main save and does not invent the fields until a view", () => {
    const path = fileURLToPath(
      new URL("./fixtures/in-flight-fleet-save.json", import.meta.url),
    );
    const before = JSON.parse(readFileSync(path, "utf8")) as UniverseState;
    const fleetId = Object.keys(before.fleets)[0]!;
    const loaded = migrateOrResetUniverse(structuredClone(before));
    assert.equal(loaded.didReset, false);
    ensureUniverseShape(loaded.universe);
    const ownerId = loaded.universe.fleets[fleetId]!.ownerPlayerId;
    assert.equal(loaded.universe.players[ownerId]?.bountyBoard, undefined);
    assert.equal(loaded.universe.players[ownerId]?.allianceChallengeClaimedWeek, undefined);
    for (const alliance of Object.values(loaded.universe.alliances ?? {})) {
      assert.equal(alliance.weeklyChallenge, undefined);
    }
    assert.equal(loaded.universe.fleets[fleetId]?.ships.scout, 1);
    const departedAt = loaded.universe.fleets[fleetId]!.departedAt;
    const view = playerView(loaded.universe, ownerId, departedAt);
    assert.ok(view.bountyBoard);
    assert.equal(loaded.universe.fleets[fleetId]?.mission, "deploy");
    assert.equal(view.alliance, null);
  });
});
