import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { MINI_DRIFT_INTERVAL_MS, SPY_REPORT_TTL_MS, UNIVERSE_SCHEMA_VERSION, WAR_DURATION_MS } from "./catalog.js";
import { allianceBonusesForPlayer, emptyDefenses, empireColonyCap, flightSecondsOneWay, fuelCostOneWay, maxColonies, resolveCombat, effectiveCombatResearch, researchUpgradeCost, researchUpgradeSeconds } from "./formulas.js";
import { advanceUniverse, playerStateTickDue } from "./world-arrival.js";
import { claimDailyChest, createAlliance, createUniverse, dailyChestView, ensureAllianceWars, ensureUniverseShape, joinUniverse, launchFleet, leaveAlliance, noteGoalMetric, playerView } from "./world.js";
import { migrateOrResetUniverse } from "./world-migrate.js";
import { colonyCapCount } from "./world-moons.js";
import { storageForPlanet } from "./world-boosts.js";
import { galaxyEventDebrisMult, galaxyEventShieldMods } from "./world-galaxy-events.js";
import { goalsView, utcWeekKey } from "./world-goals.js";
import { graduateNewbieProtection } from "./world-protection.js";
import { seasonIdFromTime } from "./world-seasons.js";
import { whatsNewViewFor } from "./release-notes.js";
import { bindTickBudget } from "./tick-budget.js";
import { installDeterministicInputs } from "./test-determinism.js";
import type { EspionageReport, UniverseState } from "./types.js";

function readUniverse(name: string): UniverseState {
  const path = fileURLToPath(
    new URL(`../../../apps/server/src/fixtures/${name}`, import.meta.url),
  );
  return JSON.parse(readFileSync(path, "utf8")) as UniverseState;
}

function saveBudget() {
  return {
    raids: 0,
    levelUps: 0,
    fleets: 50,
    driftSteps: 0,
    seedSystems: 0,
    seedMinis: 0,
    seedPirates: 0,
    lazyPlanets: true,
  };
}

function tick(universe: UniverseState, now: number): void {
  bindTickBudget(() => ({ ...saveBudget(), fleets: 0 }));
  try {
    advanceUniverse(universe, now);
  } finally {
    bindTickBudget(() => undefined);
  }
}

function runWithSaveBudget(fn: () => void): void {
  bindTickBudget(saveBudget);
  try {
    fn();
  } finally {
    bindTickBudget(() => undefined);
  }
}

function tickSnapshot(universe: UniverseState) {
  return {
    planets: universe.planets,
    fleets: universe.fleets,
    reports: universe.reports,
    spyReports: universe.spyReports,
    expeditionReports: universe.expeditionReports,
    players: universe.players,
    occupations: universe.occupations,
    debris: universe.debris,
    acsGroups: universe.acsGroups,
    pirateBases: universe.pirateBases,
    alienBases: universe.alienBases,
    seasons: universe.seasons,
    miniPlanetIds: universe.miniPlanetIds,
  };
}

describe("cross-version save fixtures", () => {
  it("loads a pre-row-save universe without resetting progress", () => {
    const raw = readUniverse("pre-row-save.json");
    assert.equal(raw.schemaVersion, 2);
    const planetId = "plnt_fixture_row";
    const playerId = "plyr_fixture_row";
    const rawPlanet = raw.planets[planetId]!;
    assert.equal(Array.isArray(rawPlanet.buildQueue), false);
    assert.equal(Array.isArray(raw.players[playerId]!.researchQueue), false);

    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    assert.equal(raw.invites, undefined);
    assert.equal(loaded.universe.invites, undefined);
    assert.equal(loaded.universe.id, "uni_fixture_pre_row");
    assert.equal(loaded.universe.schemaVersion, UNIVERSE_SCHEMA_VERSION);

    const planet = loaded.universe.planets[planetId]!;
    const player = loaded.universe.players[playerId]!;
    assert.equal(planet.resources.metal, 123456);
    assert.equal(planet.resources.crystal, 23456);
    assert.equal(planet.resources.deuterium, 3456);
    assert.equal(planet.buildings.metalMine, 7);
    assert.equal(planet.buildings.crystalMine, 4);
    assert.equal(player.research.energyTech, 3);
    assert.equal(player.whatsNewDismissedReleaseId, undefined);
    assert.equal(loaded.universe.fleets.flt_fixture_outbound!.ships.scout, 4);
    assert.equal(loaded.universe.fleets.flt_fixture_outbound!.phase, "outbound");
    assert.equal(planet.buildQueue[0]?.id, "q_fixture_metal");
    assert.equal(planet.buildQueue[0]?.buildingId, "metalMine");
    assert.equal(player.researchQueue[0]?.id, "q_fixture_energy");
    assert.equal(player.researchQueue[0]?.researchId, "energyTech");
    assert.equal(player.onboarding, undefined);

    tick(loaded.universe, planet.lastTickAt + 1000);
    const after = loaded.universe.planets[planetId]!;
    assert.ok(after.resources.metal >= 123456);
    assert.equal(after.buildings.metalMine, 7);
    assert.equal(after.buildQueue[0]?.id, "q_fixture_metal");
    assert.equal(loaded.universe.fleets.flt_fixture_outbound!.ships.scout, 4);
    assert.equal(loaded.universe.players[playerId]!.research.energyTech, 3);
  });

  // B7-189: doubled base storage only grows caps; an old save keeps every resource.
  it("B7-189 keeps every resource of an old save and doubles its storage caps", () => {
    const raw = readUniverse("pre-row-save.json");
    const planetId = "plnt_fixture_row";
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    const planet = loaded.universe.planets[planetId]!;
    assert.equal(planet.resources.metal, 123456);
    assert.equal(planet.resources.crystal, 23456);
    assert.equal(planet.resources.deuterium, 3456);
    const caps = storageForPlanet(loaded.universe, planet, planet.lastTickAt);
    assert.equal(planet.buildings.metalStorage ?? 0, 0);
    assert.ok(caps.metal >= 60_000);
    assert.equal(caps.metal % 60_000, 0);
    tick(loaded.universe, planet.lastTickAt + 1000);
    const after = loaded.universe.planets[planetId]!;
    assert.ok(after.resources.metal >= 123456);
    assert.ok(after.resources.crystal >= 23456);
    assert.ok(after.resources.deuterium >= 3456);
    const view = playerView(loaded.universe, "plyr_fixture_row", planet.lastTickAt + 1000);
    assert.ok(view.economy.storage.metal >= 60_000);
  });

  it("B7-190 keeps an old save without AI Conclave and does not bump the schema", () => {
    const raw = readUniverse("pre-row-save.json");
    const planetId = "plnt_fixture_row";
    const playerId = "plyr_fixture_row";
    assert.equal(raw.planets[planetId]!.buildings.aiConclave, undefined);
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    assert.equal(loaded.universe.schemaVersion, UNIVERSE_SCHEMA_VERSION);
    const planet = loaded.universe.planets[planetId]!;
    const player = loaded.universe.players[playerId]!;
    assert.equal(planet.resources.metal, 123456);
    assert.equal(planet.buildings.metalMine, 7);
    assert.equal(planet.buildings.aiConclave, undefined);
    assert.equal(player.research.energyTech, 3);
    ensureUniverseShape(loaded.universe);
    const shaped = loaded.universe.planets[planetId]!;
    assert.equal(shaped.buildings.aiConclave, undefined);
    assert.equal(shaped.buildings.metalMine, 7);
    assert.equal(shaped.resources.metal, 123456);
    assert.equal(loaded.universe.schemaVersion, UNIVERSE_SCHEMA_VERSION);
    const lab = shaped.buildings.researchLab ?? 0;
    const level = player.research.energyTech ?? 0;
    assert.deepEqual(
      researchUpgradeCost("energyTech", level, lab, shaped.buildings.aiConclave ?? 0),
      researchUpgradeCost("energyTech", level, lab, 0),
    );
    assert.equal(
      researchUpgradeSeconds("energyTech", level, lab, shaped.buildings.aiConclave ?? 0),
      researchUpgradeSeconds("energyTech", level, lab, 0),
    );
  });

  it("B7-149 keeps an old save and shows ship and defense queue heads without a schema bump", () => {
    const raw = readUniverse("pre-row-save.json");
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    assert.equal(loaded.universe.schemaVersion, UNIVERSE_SCHEMA_VERSION);
    const planet = loaded.universe.planets.plnt_fixture_row!;
    const beforeMetal = planet.resources.metal;
    assert.equal(beforeMetal, 123456);
    assert.equal(planet.buildings.metalMine, 7);
    const t = planet.lastTickAt;
    planet.shipQueue.push({
      id: "q_fixture_ship",
      kind: "ship",
      shipId: "scout",
      count: 2,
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
      enqueuedAt: t,
      workSeconds: 80,
      startedAt: t,
      completesAt: t + 80_000,
      unitSeconds: 20,
      paidCost: { metal: 800, crystal: 0, deuterium: 0 },
    });
    const view = playerView(loaded.universe, "plyr_fixture_row", t, undefined, undefined, {
      skipUniverseTick: true,
    });
    const owned = view.ownedPlanets.find((body) => body.id === "plnt_fixture_row")!;
    assert.equal(owned.buildQueueHead?.buildingId, "metalMine");
    assert.equal(owned.buildQueueHead?.completesAt, planet.buildQueue[0]?.completesAt);
    assert.equal(owned.shipQueueHead?.completesAt, t + 100_000);
    assert.equal(owned.defenseQueueHead?.completesAt, t + 80_000);
    assert.equal(loaded.universe.planets.plnt_fixture_row!.resources.metal, 123456);
    assert.equal(loaded.universe.planets.plnt_fixture_row!.buildings.metalMine, 7);
    assert.equal(loaded.universe.schemaVersion, UNIVERSE_SCHEMA_VERSION);
  });

  it("loads a pre-onboarding pre-boss save without resetting progress", () => {
    const raw = readUniverse("pre-onboarding-boss-save.json");
    assert.equal(raw.schemaVersion, 4);
    assert.equal(raw.pirateBossBaseId, undefined);
    assert.equal(raw.pirateBossActiveUntil, undefined);
    assert.equal(raw.pirateBossNextSpawnAt, undefined);
    const planetId = "plnt_fixture_boss";
    const playerId = "plyr_fixture_boss";
    assert.equal(raw.players[playerId]!.onboarding, undefined);

    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    assert.equal(loaded.universe.pirateBossBaseId, undefined);
    assert.equal(loaded.universe.pirateBossActiveUntil, undefined);
    assert.equal(loaded.universe.pirateBossNextSpawnAt, undefined);
    assert.equal(loaded.universe.fleets.flt_pre_boss!.ships.hauler, 9);
    assert.equal(loaded.universe.fleets.flt_pre_boss!.phase, "outbound");
    assert.equal(loaded.universe.id, "uni_fixture_pre_boss");
    assert.equal(loaded.universe.schemaVersion, UNIVERSE_SCHEMA_VERSION);

    const planet = loaded.universe.planets[planetId]!;
    const player = loaded.universe.players[playerId]!;
    assert.equal(planet.resources.metal, 777001);
    assert.equal(planet.resources.crystal, 88002);
    assert.equal(planet.resources.deuterium, 9903);
    assert.equal(planet.buildings.metalMine, 3);
    assert.equal(planet.buildings.crystalMine, 5);
    assert.equal(player.research.energyTech, 1);
    assert.equal(player.research.weaponsTech, 2);
    assert.equal(player.onboarding, undefined);
    assert.equal(player.whatsNewDismissedReleaseId, undefined);
    assert.ok(whatsNewViewFor(player));
    assert.equal(player.whatsNewDismissedReleaseId, undefined);
    assert.equal(loaded.universe.fleets.flt_pre_boss!.ships.hauler, 9);
    assert.equal(loaded.universe.fleets.flt_pre_boss!.phase, "outbound");
    assert.equal(planet.buildQueue[0]?.id, "q_pre_boss_lab");
    assert.equal(planet.buildQueue[0]?.buildingId, "researchLab");

    tick(loaded.universe, planet.lastTickAt + 1000);
    const after = loaded.universe.planets[planetId]!;
    assert.ok(after.resources.metal >= 777001);
    assert.equal(after.buildings.crystalMine, 5);
    assert.equal(after.buildQueue[0]?.id, "q_pre_boss_lab");
    assert.equal(loaded.universe.fleets.flt_pre_boss!.ships.hauler, 9);
    assert.equal(loaded.universe.players[playerId]!.research.weaponsTech, 2);
    assert.equal(loaded.universe.players[playerId]!.onboarding, undefined);
    assert.equal(
      loaded.universe.players[playerId]!.whatsNewDismissedReleaseId,
      undefined,
    );
  });

  it("loads a pre-what's-new in-flight save from main without resetting progress", () => {
    const path = fileURLToPath(
      new URL("./fixtures/pre-whats-new-inflight.json", import.meta.url),
    );
    const raw = JSON.parse(readFileSync(path, "utf8")) as UniverseState;
    const fleetId = Object.keys(raw.fleets)[0];
    assert.ok(fleetId);
    const savedFleet = raw.fleets[fleetId]!;
    const ownerId = savedFleet.ownerPlayerId;
    const ownerBefore = raw.players[ownerId]!;
    assert.equal(ownerBefore.whatsNewDismissedReleaseId, undefined);
    assert.equal(ownerBefore.onboarding, undefined);
    assert.equal(savedFleet.mission, "deploy");
    assert.equal(savedFleet.phase, "outbound");
    assert.equal(savedFleet.ships.scout, 1);
    const homeId = ownerBefore.homePlanetId;
    const metalBefore = raw.planets[homeId]!.resources.metal;

    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    assert.equal(loaded.universe.schemaVersion, UNIVERSE_SCHEMA_VERSION);
    const fleet = loaded.universe.fleets[fleetId];
    assert.ok(fleet);
    assert.equal(fleet.mission, "deploy");
    assert.equal(fleet.phase, "outbound");
    assert.equal(fleet.ships.scout, 1);
    assert.equal(fleet.arrivesAt, savedFleet.arrivesAt);
    assert.equal(fleet.ownerPlayerId, ownerId);
    const owner = loaded.universe.players[ownerId]!;
    assert.equal(owner.name, "Hold");
    assert.equal(owner.onboarding, undefined);
    assert.equal(owner.whatsNewDismissedReleaseId, undefined);
    const home = loaded.universe.planets[homeId]!;
    assert.equal(home.resources.metal, metalBefore);
    assert.equal(home.buildings.metalMine, raw.planets[homeId]!.buildings.metalMine);
    assert.ok(whatsNewViewFor(owner)?.releaseId);
    assert.equal(owner.whatsNewDismissedReleaseId, undefined);

    tick(loaded.universe, home.lastTickAt + 1000);
    assert.equal(loaded.universe.fleets[fleetId]!.ships.scout, 1);
    assert.equal(loaded.universe.fleets[fleetId]!.phase, "outbound");
    assert.ok(loaded.universe.planets[homeId]!.resources.metal >= metalBefore);
    assert.equal(
      loaded.universe.players[ownerId]!.whatsNewDismissedReleaseId,
      undefined,
    );
    assert.equal(loaded.universe.players[ownerId]!.onboarding, undefined);
  });

  it("keeps an old in-flight save through a state view (didReset false)", () => {
    const path = fileURLToPath(
      new URL("./fixtures/pre-whats-new-inflight.json", import.meta.url),
    );
    const raw = JSON.parse(readFileSync(path, "utf8")) as UniverseState;
    const fleetId = Object.keys(raw.fleets)[0]!;
    const savedFleet = raw.fleets[fleetId]!;
    const ownerId = savedFleet.ownerPlayerId;
    const homeId = raw.players[ownerId]!.homePlanetId;
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    const quietAt = loaded.universe.planets[homeId]!.lastTickAt + 1000;
    assert.ok(savedFleet.arrivesAt > quietAt);

    runWithSaveBudget(() => {
      const due = playerStateTickDue(loaded.universe, ownerId, quietAt);
      playerView(loaded.universe, ownerId, quietAt, undefined, undefined, {
        skipUniverseTick: !due,
      });
    });

    assert.equal(loaded.didReset, false);
    assert.equal(loaded.universe.players[ownerId]!.name, "Hold");
    assert.equal(loaded.universe.fleets[fleetId]!.mission, "deploy");
    assert.equal(loaded.universe.fleets[fleetId]!.phase, "outbound");
    assert.equal(loaded.universe.fleets[fleetId]!.ships.scout, 1);
    assert.equal(
      loaded.universe.planets[homeId]!.buildings.metalMine,
      raw.planets[homeId]!.buildings.metalMine,
    );
    assert.ok(loaded.universe.planets[homeId]!.resources.metal > 1000);

    const arrived = structuredClone(loaded.universe);
    const full = structuredClone(loaded.universe);
    const at = savedFleet.arrivesAt;
    runWithSaveBudget(() => {
      assert.equal(playerStateTickDue(arrived, ownerId, at), true);
      const restoreDue = installDeterministicInputs(5, at);
      playerView(arrived, ownerId, at, undefined, undefined, {
        skipUniverseTick: !playerStateTickDue(arrived, ownerId, at),
      });
      restoreDue();
      const restoreFull = installDeterministicInputs(5, at);
      playerView(full, ownerId, at);
      restoreFull();
    });
    assert.deepEqual(tickSnapshot(arrived), tickSnapshot(full));
    assert.equal(loaded.didReset, false);
    assert.equal(loaded.universe.players[ownerId]!.name, "Hold");
  });

  it("loads an old alliance with no treasury, donations, or research", () => {
    const restore = installDeterministicInputs(0x138, 9_000_000);
    try {
      const now = 9_000_000;
      const universe = createUniverse("old-alliance-fields", 1);
      const member = joinUniverse(universe, "OldAlly", now);
      const rival = joinUniverse(universe, "OldRival", now + 1);
      graduateNewbieProtection(universe, rival.player);
      assert.equal(
        createAlliance(universe, member.player.id, "Old Pact", "OLD", "open", now).ok,
        true,
      );
      const allianceId = member.player.allianceId!;
      const record = universe.alliances![allianceId]!;
      delete record.treasury;
      delete record.donations;
      delete record.research;
      const loaded = migrateOrResetUniverse(structuredClone(universe));
      assert.equal(loaded.didReset, false);
      const alliance = loaded.universe.alliances![allianceId]!;
      assert.equal(alliance.treasury, undefined);
      assert.equal(alliance.donations, undefined);
      assert.equal(alliance.research, undefined);
      const bonuses = allianceBonusesForPlayer(
        loaded.universe,
        member.player.id,
        now + 5,
      );
      assert.equal(bonuses.shipWeapon, 1);
      assert.equal(bonuses.shipShield, 1);
      assert.equal(bonuses.fleetSpeed, 1);
      assert.equal(bonuses.shipArmor, 1);
      assert.equal(bonuses.cargoMult, 1);
      assert.equal(bonuses.fuelMult, 1);

      const origin = loaded.universe.planets[member.planet.id]!;
      const target = loaded.universe.planets[rival.planet.id]!;
      origin.coords = { galaxy: 3, system: 3, slot: 3 };
      target.coords = { galaxy: 3, system: 3, slot: 6 };
      origin.ships.scout = 1;
      origin.resources.deuterium = 20_000;
      origin.lastTickAt = now + 5;
      target.lastTickAt = now + 5;
      target.ships.scout = 1;
      const deut = origin.resources.deuterium;
      const launched = launchFleet(
        loaded.universe,
        member.player.id,
        target.id,
        "raid",
        { scout: 1 },
        now + 5,
      );
      assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
      if (!launched.ok) return;
      const expectedFuel = fuelCostOneWay(origin.coords, target.coords, { scout: 1 }, 1);
      const expectedSeconds = flightSecondsOneWay(
        origin.coords,
        target.coords,
        { scout: 1 },
        loaded.universe.fleetSpeed,
        0,
        undefined,
        0,
      );
      assert.equal(deut - loaded.universe.planets[origin.id]!.resources.deuterium, expectedFuel);
      assert.equal(
        (launched.fleet.arrivesAt - launched.fleet.departedAt) / 1000,
        expectedSeconds,
      );
      const atkBefore = { ...launched.fleet.ships };
      const defBefore = { ...target.ships };
      const defensesBefore = { ...(target.defenses ?? emptyDefenses()) };
      advanceUniverse(loaded.universe, launched.fleet.arrivesAt);
      const report = Object.values(loaded.universe.reports).find(
        (row) => row.missionId === launched.fleet.id,
      );
      assert.ok(report);
      const shields = galaxyEventShieldMods(
        loaded.universe,
        target.coords,
        launched.fleet.arrivesAt,
        1,
        1,
      );
      const expected = resolveCombat(
        atkBefore,
        defBefore,
        defensesBefore,
        effectiveCombatResearch(loaded.universe.players[member.player.id]),
        effectiveCombatResearch(loaded.universe.players[rival.player.id]),
        {
          defensePower: 1,
          attackMult: 1,
          defenseSlot: target.coords.slot,
          seed: `${launched.fleet.id}:${launched.fleet.arrivesAt}`,
          attackerShieldMult: shields.attackerShieldMult,
          defenderShieldMult: shields.defenderShieldMult,
          attackerArmorMult: 1,
          defenderArmorMult: 1,
          attackerHullMult: 1,
          defenderHullMult: 1,
          attackerWeaponMult: 1,
          defenderWeaponMult: 1,
          defenderDefenseStatMult: 1,
          defenderUnitStatMult: 1,
          debrisMult: galaxyEventDebrisMult(
            loaded.universe,
            target.coords,
            launched.fleet.arrivesAt,
          ),
        },
      );
      assert.deepEqual(report!.attackerAfter, expected.attackerAfter);
      assert.deepEqual(report!.defenderAfter, expected.defenderAfter);
    } finally {
      restore();
    }
  });

  it("B7-227 keeps planets over the new colony cap, plus minis, across reload and tick", () => {
    const raw = readUniverse("pre-row-save.json");
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    const universe = loaded.universe;
    const playerId = "plyr_fixture_row";
    const homeId = "plnt_fixture_row";
    const player = universe.players[playerId]!;
    const home = universe.planets[homeId]!;
    assert.equal(player.research.astrophysics ?? 0, 0);
    assert.equal(empireColonyCap(player, universe, maxColonies), 1);
    const now = home.lastTickAt;
    const template = home.buildQueue[0];
    assert.ok(template);

    const bodies: { id: string; mini: boolean }[] = [
      { id: "plnt_overcap_0", mini: false },
      { id: "plnt_overcap_1", mini: false },
      { id: "mini:1:40:20", mini: true },
      { id: "mini:1:40:21", mini: true },
      { id: "mini:1:41:22", mini: true },
    ];
    for (const [index, spec] of bodies.entries()) {
      const body = structuredClone(home);
      body.id = spec.id;
      body.name = spec.mini ? `Held Mini ${index}` : `Over Cap ${index}`;
      body.coords = spec.mini
        ? { galaxy: 1, system: 40 + (index - 2), slot: 20 + (index - 2) }
        : { galaxy: 1, system: 12, slot: 3 + index };
      body.kind = "planet";
      body.parentPlanetId = null;
      body.moonId = null;
      body.ownerPlayerId = playerId;
      body.flags = spec.mini
        ? { mini: true, miniKind: index === 4 ? "ironwater" : "standard" }
        : undefined;
      body.resources = { metal: 8000 + index, crystal: 700 + index, deuterium: 60 + index };
      body.buildings = { ...body.buildings, metalMine: 3 + index, crystalMine: 2 };
      body.lastTickAt = now;
      body.colonizedAt = now - 5_000;
      body.lastDriftAt = now;
      const queue = structuredClone(template);
      queue.id = `q_keep_${index}`;
      queue.workSeconds = 100_000;
      queue.startedAt = now;
      queue.completesAt = now + 100_000_000;
      body.buildQueue = [queue];
      body.shipQueue = [];
      body.defenseQueue = [];
      universe.planets[spec.id] = body;
      player.planetIds.push(spec.id);
      if (spec.mini) {
        if (!universe.miniPlanetIds) universe.miniPlanetIds = [];
        universe.miniPlanetIds.push(spec.id);
      }
    }
    assert.equal(colonyCapCount(universe, playerId), 3);
    assert.ok(colonyCapCount(universe, playerId) > empireColonyCap(player, universe, maxColonies));

    const ids = [homeId, ...bodies.map((spec) => spec.id)];
    const before = Object.fromEntries(
      ids.map((id) => {
        const body = universe.planets[id]!;
        return [
          id,
          {
            name: body.name,
            coords: { ...body.coords },
            kind: body.kind,
            mini: Boolean(body.flags?.mini),
            miniKind: body.flags?.miniKind ?? null,
            metalMine: body.buildings.metalMine,
            crystalMine: body.buildings.crystalMine ?? 0,
            queue: body.buildQueue[0]?.id ?? null,
            owner: body.ownerPlayerId,
            metal: body.resources.metal,
            crystal: body.resources.crystal,
            deuterium: body.resources.deuterium,
          },
        ];
      }),
    );
    const energy = player.research.energyTech;
    const researchQueue = player.researchQueue[0]?.id;

    const again = migrateOrResetUniverse(structuredClone(universe));
    assert.equal(again.didReset, false);
    assert.equal(again.universe.schemaVersion, UNIVERSE_SCHEMA_VERSION);
    tick(again.universe, now + 1000);
    const reloaded = again.universe;
    const rePlayer = reloaded.players[playerId]!;
    assert.deepEqual(rePlayer.planetIds, player.planetIds);
    assert.equal(rePlayer.research.energyTech, energy);
    assert.equal(rePlayer.researchQueue[0]?.id, researchQueue);
    assert.equal(colonyCapCount(reloaded, playerId), 3);
    for (const id of ids) {
      const body = reloaded.planets[id];
      const snap = before[id]!;
      assert.ok(body, id);
      assert.equal(body.name, snap.name);
      assert.deepEqual(body.coords, snap.coords);
      assert.equal(body.kind, snap.kind);
      assert.equal(Boolean(body.flags?.mini), snap.mini);
      assert.equal(body.flags?.miniKind ?? null, snap.miniKind);
      assert.equal(body.buildings.metalMine, snap.metalMine);
      assert.equal(body.buildings.crystalMine ?? 0, snap.crystalMine);
      assert.equal(body.buildQueue[0]?.id ?? null, snap.queue);
      assert.equal(body.ownerPlayerId, snap.owner);
      assert.ok(body.resources.metal >= snap.metal);
      assert.ok(body.resources.crystal >= snap.crystal);
      assert.ok(body.resources.deuterium >= snap.deuterium);
    }
  });
});

describe("quiet state tick", () => {
  it("skips when nothing is due, runs when a fleet or swarm is due, and matches a full tick", () => {
    const now = 1_700_000_000_000;
    const restoreClock = installDeterministicInputs(3, now);
    const universe = createUniverse("Quiet state", 8, 8, { lazySeed: true });
    universe.seedCursor = { at: 0, ranks: [], pirates: 0, done: true };
    universe.skipNpcRaids = true;
    universe.skipPirateTopUp = true;
    universe.pirateBossNextSpawnAt = now + 86_400_000;
    const defender = joinUniverse(universe, "Defender", now);
    const attacker = joinUniverse(universe, "Attacker", now);
    advanceUniverse(universe, now);
    restoreClock();

    const quietAt = now + 1000;
    assert.equal(playerStateTickDue(universe, defender.player.id, quietAt), false);

    const planetId = defender.planet.id;
    const home = universe.planets[planetId]!;
    home.lastTickAt = now - 3_600_000;
    home.resources = { metal: 0, crystal: 0, deuterium: 0 };
    const produced = structuredClone(universe);
    playerView(universe, defender.player.id, quietAt, undefined, undefined, {
      skipUniverseTick: true,
    });
    advanceUniverse(produced, quietAt);
    const refreshed = universe.planets[planetId]!;
    assert.ok(refreshed.resources.metal > 0);
    assert.deepEqual(refreshed.resources, produced.planets[planetId]!.resources);
    assert.deepEqual(refreshed.buildings, produced.planets[planetId]!.buildings);
    assert.equal(Object.keys(universe.reports).length, 0);

    refreshed.flags = { ...(refreshed.flags ?? {}), mini: true };
    universe.miniPlanetIds = [...(universe.miniPlanetIds ?? []), planetId];
    refreshed.lastDriftAt = quietAt;
    assert.equal(playerStateTickDue(universe, defender.player.id, quietAt), false);
    refreshed.lastDriftAt = quietAt - MINI_DRIFT_INTERVAL_MS;
    assert.equal(playerStateTickDue(universe, defender.player.id, quietAt), true);
    refreshed.lastDriftAt = quietAt;
    refreshed.flags = { ...(refreshed.flags ?? {}), mini: false };

    graduateNewbieProtection(universe, universe.players[defender.player.id]!);
    universe.planets[attacker.planet.id]!.ships.scout = 1;
    universe.planets[attacker.planet.id]!.resources.deuterium = 50_000;
    const launch = launchFleet(
      universe,
      attacker.player.id,
      defender.planet.id,
      "raid",
      { scout: 1 },
      quietAt,
    );
    assert.equal(launch.ok, true, launch.ok ? "" : launch.error);
    if (!launch.ok) return;
    const fleet = universe.fleets[launch.fleet.id]!;
    fleet.arrivesAt = quietAt + 3_600_000;
    fleet.swarmProduce = { remaining: 4, unitSeconds: 10, progressAt: quietAt - 10_000 };
    assert.equal(playerStateTickDue(universe, defender.player.id, quietAt), true);
    const warned = playerView(universe, defender.player.id, quietAt);
    assert.ok(warned.hostileInbound.some((row) => row.id === fleet.id));
    fleet.swarmProduce = null;
    assert.equal(playerStateTickDue(universe, defender.player.id, quietAt), false);
    fleet.arrivesAt = quietAt;
    assert.equal(playerStateTickDue(universe, defender.player.id, quietAt), true);

    const dueView = structuredClone(universe);
    const fullView = structuredClone(universe);
    const restoreDue = installDeterministicInputs(9, quietAt);
    playerView(dueView, defender.player.id, quietAt, undefined, undefined, {
      skipUniverseTick: !playerStateTickDue(dueView, defender.player.id, quietAt),
    });
    restoreDue();
    const restoreFull = installDeterministicInputs(9, quietAt);
    playerView(fullView, defender.player.id, quietAt);
    restoreFull();
    assert.deepEqual(tickSnapshot(dueView), tickSnapshot(fullView));
    assert.ok(Object.keys(dueView.reports).length >= 1);
    assert.equal(
      Object.values(dueView.fleets).some(
        (row) => row.id === fleet.id && row.phase === "outbound",
      ),
      false,
    );

    const spy: EspionageReport = {
      id: "spy_old",
      at: quietAt - SPY_REPORT_TTL_MS - 1,
      missionId: "mission_old",
      spyPlayerId: defender.player.id,
      targetPlayerId: attacker.player.id,
      targetName: "Attacker",
      targetCoords: universe.planets[attacker.planet.id]!.coords,
      detail: 1,
      resources: null,
      buildings: null,
      ships: null,
      defenses: null,
      research: null,
      summary: "old scan",
    };
    const quietSpy = structuredClone(fullView);
    quietSpy.spyReports[spy.id] = { ...spy, at: quietAt };
    assert.equal(playerStateTickDue(quietSpy, defender.player.id, quietAt), false);
    quietSpy.spyReports[spy.id] = spy;
    assert.equal(playerStateTickDue(quietSpy, defender.player.id, quietAt), true);
    assert.equal(quietSpy.players[defender.player.id]!.season?.seasonId, seasonIdFromTime(quietAt));
  });

  it("loads a main save with no weekly goal fields and keeps the in-flight fleet", () => {
    const path = fileURLToPath(
      new URL("./fixtures/pre-weekly-goals-inflight.json", import.meta.url),
    );
    const raw = JSON.parse(readFileSync(path, "utf8")) as UniverseState;
    const fleetId = Object.keys(raw.fleets)[0];
    assert.ok(fleetId);
    const savedFleet = raw.fleets[fleetId]!;
    const ownerId = savedFleet.ownerPlayerId;
    const ownerBefore = raw.players[ownerId]!;
    assert.equal(ownerBefore.goals?.weeklyKey, undefined);
    assert.equal(ownerBefore.goals?.progress.weeklyPirateWins, undefined);
    assert.equal(ownerBefore.goals?.progress.weeklyBuildingUpgrades, undefined);
    assert.equal(ownerBefore.goals?.progress.weeklyResearch, undefined);
    assert.equal(ownerBefore.goals?.progress.weeklyShips, undefined);
    assert.equal(ownerBefore.goals?.progress.dailyPirateWins, 2);
    assert.equal(savedFleet.mission, "deploy");
    assert.equal(savedFleet.phase, "outbound");
    assert.equal(savedFleet.ships.scout, 1);
    const homeId = ownerBefore.homePlanetId;
    const metalBefore = raw.planets[homeId]!.resources.metal;
    const mineBefore = raw.planets[homeId]!.buildings.metalMine;

    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    assert.equal(loaded.universe.schemaVersion, UNIVERSE_SCHEMA_VERSION);
    const fleet = loaded.universe.fleets[fleetId];
    assert.ok(fleet);
    assert.equal(fleet.mission, "deploy");
    assert.equal(fleet.phase, "outbound");
    assert.equal(fleet.ships.scout, 1);
    assert.equal(fleet.arrivesAt, savedFleet.arrivesAt);
    assert.equal(fleet.ownerPlayerId, ownerId);
    const owner = loaded.universe.players[ownerId]!;
    assert.equal(owner.name, "Hold");
    assert.equal(owner.goals?.weeklyKey, undefined);
    const home = loaded.universe.planets[homeId]!;
    assert.equal(home.resources.metal, metalBefore);
    assert.equal(home.buildings.metalMine, mineBefore);

    const now = savedFleet.departedAt;
    const goals = goalsView(owner, now);
    assert.equal(owner.goals?.weeklyKey, utcWeekKey(now));
    assert.equal(owner.goals?.progress.dailyPirateWins, 2);
    assert.equal(owner.goals?.progress.dailyBuildingUpgrades, 1);
    for (const goal of goals) {
      if (goal.cadence !== "weekly") continue;
      assert.equal(goal.progress, 0, goal.id);
      assert.equal(goal.claimed, false, goal.id);
    }
    assert.equal(owner.goals?.progress.weeklyBuildingUpgrades, undefined);
    assert.equal(loaded.universe.fleets[fleetId]!.ships.scout, 1);

    tick(loaded.universe, home.lastTickAt + 1000);
    assert.equal(loaded.universe.fleets[fleetId]!.mission, "deploy");
    assert.equal(loaded.universe.fleets[fleetId]!.phase, "outbound");
    assert.equal(loaded.universe.fleets[fleetId]!.ships.scout, 1);
    assert.ok(loaded.universe.planets[homeId]!.resources.metal >= metalBefore);
    assert.equal(loaded.universe.planets[homeId]!.buildings.metalMine, mineBefore);
  });

  it("adopts legacy war tags and loads an alliance with none of the war fields", () => {
    const now = 9_500_000;
    const universe = createUniverse("old-war-fields", 1);
    const alpha = joinUniverse(universe, "OldWarA", now);
    const beta = joinUniverse(universe, "OldWarB", now + 1);
    const gamma = joinUniverse(universe, "OldWarC", now + 2);
    assert.equal(createAlliance(universe, alpha.player.id, "Old War A", "owa", "open", now).ok, true);
    assert.equal(createAlliance(universe, beta.player.id, "Old War B", "owb", "open", now + 1).ok, true);
    assert.equal(createAlliance(universe, gamma.player.id, "Old War C", "owc", "open", now + 2).ok, true);
    const alphaId = alpha.player.allianceId!;
    const betaId = beta.player.allianceId!;
    const gammaId = gamma.player.allianceId!;
    const link = (left: string, right: string, since: number) => {
      const row = {
        allianceId: right,
        kind: "war" as const,
        status: "active" as const,
        initiatedBy: alphaId,
        since,
      };
      const back = { ...row, allianceId: left };
      const leftAlliance = universe.alliances![left]!;
      const rightAlliance = universe.alliances![right]!;
      leftAlliance.relations = [...(leftAlliance.relations ?? []), row];
      rightAlliance.relations = [...(rightAlliance.relations ?? []), back];
    };
    link(alphaId, betaId, now - 5_000);
    link(alphaId, gammaId, now - 1_000);
    delete universe.wars;
    for (const id of [alphaId, betaId, gammaId]) {
      const record = universe.alliances![id]!;
      delete record.warAftermath;
      delete record.pastWars;
      delete record.warCapital;
      delete record.warCapitalVacated;
      delete record.treasury;
      delete record.research;
    }
    const loaded = migrateOrResetUniverse(structuredClone(universe));
    assert.equal(loaded.didReset, false);
    assert.equal(loaded.universe.wars, undefined);
    const loadedAlpha = loaded.universe.alliances![alphaId]!;
    assert.equal(loadedAlpha.warAftermath, undefined);
    assert.equal(loadedAlpha.pastWars, undefined);
    assert.equal(loadedAlpha.warCapital, undefined);
    const bonuses = allianceBonusesForPlayer(loaded.universe, alpha.player.id, now + 5);
    assert.equal(bonuses.shipWeapon, 1);
    assert.equal(bonuses.fleetSpeed, 1);
    assert.equal(bonuses.cargoMult, 1);
    assert.equal(bonuses.fuelMult, 1);
    ensureAllianceWars(loaded.universe, now + 10);
    const wars = Object.values(loaded.universe.wars ?? {});
    assert.equal(wars.length, 1);
    assert.equal(wars[0]!.startedAt, now - 5_000);
    assert.equal(wars[0]!.endsAt, now + 10 + WAR_DURATION_MS);
    assert.equal(
      loaded.universe.alliances![alphaId]!.relations?.some((row) => row.allianceId === betaId),
      true,
    );
    assert.equal(
      loaded.universe.alliances![gammaId]!.pastWars?.[0]?.result,
      "tie",
    );
    assert.equal(loaded.universe.alliances![gammaId]!.warAftermath, undefined);
    assert.equal(loaded.universe.alliances![gammaId]!.pastWars?.[0]?.spoils, undefined);
    assert.equal(
      loaded.universe.players[gamma.player.id]!.eventLog?.some((row) => row.kind === "warEnded") ?? false,
      false,
    );
    const quiet = allianceBonusesForPlayer(loaded.universe, beta.player.id, now + 10);
    assert.equal(quiet.shipWeapon, 1);
    assert.equal(quiet.shipArmor, 1);
    const locked = leaveAlliance(loaded.universe, alpha.player.id, now + 20);
    assert.equal(locked.ok, false);
    if (!locked.ok) assert.match(locked.error, /Membership is locked by war until /);
    assert.equal(loaded.universe.alliances![gammaId]!.warAftermath, undefined);
  });

  it("loads goals with no daily chest field and can claim a chest", () => {
    const path = fileURLToPath(
      new URL("./fixtures/pre-weekly-goals-inflight.json", import.meta.url),
    );
    const raw = JSON.parse(readFileSync(path, "utf8")) as UniverseState;
    const fleetId = Object.keys(raw.fleets)[0];
    assert.ok(fleetId);
    const savedFleet = raw.fleets[fleetId]!;
    const ownerId = savedFleet.ownerPlayerId;
    const ownerBefore = raw.players[ownerId]!;
    assert.equal(ownerBefore.goals?.dailyChestClaimed, undefined);
    assert.equal(ownerBefore.goals?.progress.dailyPirateWins, 2);
    assert.equal(savedFleet.ships.scout, 1);

    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    const owner = loaded.universe.players[ownerId]!;
    assert.equal(owner.goals?.dailyChestClaimed, undefined);
    assert.equal(owner.goals?.progress.dailyPirateWins, 2);
    assert.equal(owner.goals?.progress.dailyBuildingUpgrades, 1);
    assert.equal(loaded.universe.fleets[fleetId]!.ships.scout, 1);
    assert.equal(loaded.universe.fleets[fleetId]!.phase, "outbound");

    const now = savedFleet.departedAt;
    noteGoalMetric(owner, "pirateWin", 1, now);
    noteGoalMetric(owner, "researchComplete", 1, now);
    noteGoalMetric(owner, "expedition", 5, now);
    noteGoalMetric(owner, "buildingUpgrade", 3, now);
    const chest = dailyChestView(owner, now);
    assert.equal(owner.goals?.dailyChestClaimed, undefined);
    assert.equal(chest.points, 80);
    assert.equal(chest.milestones.find((row) => row.points === 75)?.state, "ready");
    const home = loaded.universe.planets[owner.homePlanetId]!;
    const metalBefore = home.resources.metal;
    const deutBefore = home.resources.deuterium;
    const claimed = claimDailyChest(loaded.universe, ownerId, 75, now);
    assert.equal(claimed.ok, true);
    assert.deepEqual(owner.goals?.dailyChestClaimed, [75]);
    assert.equal(owner.starshards, 15);
    assert.equal(owner.goals?.progress.dailyPirateWins, 3);
    assert.equal(home.resources.metal, metalBefore);
    assert.equal(home.resources.deuterium, deutBefore);
    assert.equal(loaded.universe.fleets[fleetId]!.ships.scout, 1);
    assert.equal(loaded.universe.fleets[fleetId]!.phase, "outbound");
    assert.equal(loaded.universe.fleets[fleetId]!.arrivesAt, savedFleet.arrivesAt);
  });
});
