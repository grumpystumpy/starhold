import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  BUILDINGS,
  MINI_BUILDING_ORDER,
  MOON_BUILDING_ORDER,
  PLANET_BUILDING_ORDER,
} from "./catalog.js";
import { previewBuildingUpgrade } from "./queue-block.js";
import { graduateNewbieProtection } from "./test-graduate.js";
import type { FleetShips, PlanetState, UniverseState } from "./types.js";
import { advancePlanet } from "./world-tick.js";
import {
  SALVAGE_MIN_LOSS_VALUE,
  WRECK_FIELD_TTL_MS,
  activeWreckField,
  burnWreckField,
  maybeRecordDefenderWreck,
  salvageRecoveryPercent,
  salvageRepairSeconds,
  startWreckRepair,
} from "./world-salvage.js";
import {
  advanceUniverse,
  createUniverse,
  ensureUniverseShape,
  joinUniverse,
  launchFleet,
  migrateOrResetUniverse,
  playerView,
} from "./world.js";

function freshPlanet(): PlanetState {
  const universe = createUniverse("Salvage", 1);
  const { planet } = joinUniverse(universe, "Yard", 1_000);
  const body = universe.planets[planet.id]!;
  body.resources = { metal: 1e9, crystal: 1e9, deuterium: 1e9 };
  body.fieldsCap = 200;
  return body;
}

function ships(partial: Partial<FleetShips>): FleetShips {
  return { ...freshPlanet().ships, ...partial };
}

describe("salvage yard", () => {
  it("is an orbital building on planets, moons, and minis", () => {
    assert.equal(BUILDINGS.salvageYard.name, "Salvage Yard");
    assert.equal(BUILDINGS.salvageYard.maxLevel, 11);
    assert.ok(PLANET_BUILDING_ORDER.includes("salvageYard"));
    assert.ok(MOON_BUILDING_ORDER.includes("salvageYard"));
    assert.ok(MINI_BUILDING_ORDER.includes("salvageYard"));
    assert.equal(salvageRecoveryPercent(0), 0);
    assert.equal(salvageRecoveryPercent(1), 15);
    assert.equal(salvageRecoveryPercent(2), 17);
    assert.equal(salvageRecoveryPercent(11), 35);
    assert.equal(salvageRecoveryPercent(12), 35);

    const universe = createUniverse("Salvage moon", 1);
    const { player, planet } = joinUniverse(universe, "Moon", 2_000);
    const moon = universe.planets[planet.id]!;
    moon.kind = "moon";
    moon.resources = { metal: 1e9, crystal: 1e9, deuterium: 1e9 };
    const preview = previewBuildingUpgrade(moon, player, "salvageYard", 3_000);
    assert.equal(preview.ok, true, preview.ok ? "" : preview.error);
  });

  it("files one wreck at 15% and ignores tiny or probe-only losses", () => {
    const planet = freshPlanet();
    planet.buildings.salvageYard = 1;
    const now = 10_000_000;
    const before = ships({ interceptor: 20, probe: 40, scout: 2 });
    const after = ships({ interceptor: 0, probe: 0, scout: 0 });
    assert.equal(maybeRecordDefenderWreck(planet, before, after, now), true);
    assert.equal(planet.wreckField?.ships.interceptor, 3);
    assert.equal(planet.wreckField?.ships.probe, undefined);
    assert.equal(planet.wreckField?.ships.scout, undefined);
    assert.equal(planet.wreckField?.createdAt, now);
    assert.equal(planet.wreckField?.expiresAt, now + WRECK_FIELD_TTL_MS);
    assert.equal(planet.wreckField?.repair, undefined);

    const quiet = freshPlanet();
    quiet.buildings.salvageYard = 1;
    const probes = ships({ probe: 80 });
    assert.equal(
      maybeRecordDefenderWreck(quiet, probes, ships({}), now),
      false,
    );
    assert.equal(quiet.wreckField, undefined);

    const small = freshPlanet();
    small.buildings.salvageYard = 1;
    const scouts = ships({ scout: 8 });
    const scoutValue = 8 * (220 + 80);
    assert.ok(scoutValue < SALVAGE_MIN_LOSS_VALUE);
    assert.equal(maybeRecordDefenderWreck(small, scouts, ships({}), now), false);
    assert.equal(small.wreckField, undefined);

    const unbuilt = freshPlanet();
    unbuilt.buildings.salvageYard = 0;
    assert.equal(maybeRecordDefenderWreck(unbuilt, before, after, now), false);
    assert.equal(unbuilt.wreckField, undefined);

    const roundedAway = freshPlanet();
    roundedAway.buildings.salvageYard = 1;
    const three = ships({ cruiser: 3 });
    assert.equal(maybeRecordDefenderWreck(roundedAway, three, ships({}), now), false);
  });

  it("merges a second wreck and will not stack onto a running repair", () => {
    const planet = freshPlanet();
    planet.buildings.salvageYard = 1;
    const now = 20_000_000;
    const before = ships({ interceptor: 20 });
    const after = ships({ interceptor: 0 });
    maybeRecordDefenderWreck(planet, before, after, now);
    const expiresAt = planet.wreckField!.expiresAt;
    maybeRecordDefenderWreck(planet, before, after, now + 5_000);
    assert.equal(planet.wreckField?.ships.interceptor, 6);
    assert.equal(planet.wreckField?.expiresAt, expiresAt);
    assert.equal(planet.wreckField?.createdAt, now);

    const universe = createUniverse("Salvage repair lock", 1);
    const { planet: home } = joinUniverse(universe, "Lock", now);
    const body = universe.planets[home.id]!;
    body.buildings.salvageYard = 1;
    body.ships = ships({ interceptor: 4 });
    maybeRecordDefenderWreck(body, before, after, now);
    const locked = startWreckRepair(universe, body.ownerPlayerId, now + 1_000, body.id);
    assert.equal(locked.ok, true, locked.ok ? "" : locked.error);
    const during = body.wreckField!.ships.interceptor;
    assert.equal(maybeRecordDefenderWreck(body, before, after, now + 2_000), false);
    assert.equal(body.wreckField?.ships.interceptor, during);
    assert.ok(body.wreckField?.repair);
  });

  it("starts a repair, returns the hulls when it finishes, and clears the field", () => {
    const universe = createUniverse("Salvage finish", 1);
    const now = 30_000_000;
    const { planet } = joinUniverse(universe, "Finish", now);
    const body = universe.planets[planet.id]!;
    body.buildings.salvageYard = 1;
    body.ships.interceptor = 2;
    maybeRecordDefenderWreck(
      body,
      ships({ interceptor: 20 }),
      ships({ interceptor: 0 }),
      now,
    );
    assert.equal(body.wreckField?.ships.interceptor, 3);
    const level1 = salvageRepairSeconds({ interceptor: 3 }, 1);
    const level11 = salvageRepairSeconds({ interceptor: 3 }, 11);
    assert.ok(level11 < level1);

    const started = startWreckRepair(universe, body.ownerPlayerId, now, body.id);
    assert.equal(started.ok, true, started.ok ? "" : started.error);
    const completesAt = body.wreckField!.repair!.completesAt;
    assert.equal(completesAt, now + level1 * 1000);
    const early = advancePlanet(body, 1, completesAt - 1, 0);
    assert.equal(early.ships.interceptor, 2);
    assert.ok(early.wreckField?.repair);

    const done = advancePlanet(early, 1, completesAt, 0);
    assert.equal(done.ships.interceptor, 5);
    assert.equal(done.wreckField, undefined);

    const again = startWreckRepair(universe, body.ownerPlayerId, completesAt, body.id);
    assert.equal(again.ok, false);
  });

  it("hides a wreck after 72 hours and still lets the player burn it", () => {
    const universe = createUniverse("Salvage expire", 1);
    const now = 40_000_000;
    const { player, planet } = joinUniverse(universe, "Expire", now);
    const body = universe.planets[planet.id]!;
    body.buildings.salvageYard = 1;
    maybeRecordDefenderWreck(
      body,
      ships({ interceptor: 20 }),
      ships({}),
      now,
    );
    const expiresAt = body.wreckField!.expiresAt;
    assert.equal(expiresAt - now, WRECK_FIELD_TTL_MS);
    assert.ok(activeWreckField(body, expiresAt - 1));
    assert.equal(activeWreckField(body, expiresAt), null);

    const late = startWreckRepair(universe, player.id, expiresAt, body.id);
    assert.equal(late.ok, false);
    if (!late.ok) assert.match(late.error, /No wreck/);
    assert.ok(body.wreckField);
    const advanced = advancePlanet(body, 1, expiresAt + 60_000, 0);
    assert.equal(advanced.wreckField?.ships.interceptor, 3);
    assert.equal(advanced.ships.interceptor, body.ships.interceptor);

    const view = playerView(universe, player.id, expiresAt);
    assert.equal(view.planet.wreckField, undefined);
    const stored = universe.planets[body.id]!;
    assert.ok(stored.wreckField);

    const burned = burnWreckField(universe, player.id, expiresAt, body.id);
    assert.equal(burned.ok, true, burned.ok ? "" : burned.error);
    assert.equal(universe.planets[body.id]!.wreckField, undefined);
    const again = burnWreckField(universe, player.id, expiresAt, body.id);
    assert.equal(again.ok, false);
  });

  it("clears an in-progress repair without returning the ships", () => {
    const universe = createUniverse("Salvage burn", 1);
    const now = 50_000_000;
    const { player, planet } = joinUniverse(universe, "Burn", now);
    const body = universe.planets[planet.id]!;
    body.buildings.salvageYard = 5;
    body.ships.interceptor = 1;
    maybeRecordDefenderWreck(
      body,
      ships({ interceptor: 20 }),
      ships({}),
      now,
    );
    const started = startWreckRepair(universe, player.id, now, body.id);
    assert.equal(started.ok, true, started.ok ? "" : started.error);
    const burned = burnWreckField(universe, player.id, now + 1_000, body.id);
    assert.equal(burned.ok, true, burned.ok ? "" : burned.error);
    assert.equal(body.wreckField, undefined);
    assert.equal(body.ships.interceptor, 1);
  });

  it("loads a legacy save with no yard level and no wreck field", () => {
    const universe = createUniverse("Salvage legacy", 1);
    const now = 60_000_000;
    const { planet } = joinUniverse(universe, "Legacy", now);
    const body = universe.planets[planet.id]!;
    body.buildings.metalMine = 4;
    body.ships.hauler = 2;
    const saved = JSON.parse(JSON.stringify(universe)) as UniverseState;
    delete saved.planets[body.id]!.buildings.salvageYard;
    delete saved.planets[body.id]!.wreckField;
    const loaded = migrateOrResetUniverse(saved);
    assert.equal(loaded.didReset, false);
    const kept = loaded.universe.planets[body.id]!;
    assert.equal(kept.buildings.metalMine, 4);
    assert.equal(kept.ships.hauler, 2);
    assert.equal(kept.buildings.salvageYard, undefined);
    assert.equal(kept.wreckField, undefined);
    ensureUniverseShape(loaded.universe);
    assert.equal(loaded.universe.planets[body.id]!.buildings.salvageYard, undefined);
    assert.equal(loaded.universe.planets[body.id]!.wreckField, undefined);
    const view = playerView(loaded.universe, kept.ownerPlayerId, now + 1);
    assert.equal(view.planet.buildings.metalMine, 4);
    assert.equal(view.planet.wreckField, undefined);

    const rawPath = fileURLToPath(
      new URL("../../../apps/server/src/fixtures/pre-row-save.json", import.meta.url),
    );
    const fixture = JSON.parse(readFileSync(rawPath, "utf8")) as UniverseState;
    const fixtureId = "plnt_fixture_row";
    assert.equal(fixture.planets[fixtureId]!.buildings.salvageYard, undefined);
    assert.equal(fixture.planets[fixtureId]!.wreckField, undefined);
    const migrated = migrateOrResetUniverse(structuredClone(fixture));
    assert.equal(migrated.didReset, false);
    assert.equal(migrated.universe.planets[fixtureId]!.wreckField, undefined);
    assert.equal(
      migrated.universe.planets[fixtureId]!.buildings.salvageYard,
      undefined,
    );
    assert.equal(
      migrated.universe.planets[fixtureId]!.buildings.metalMine,
      fixture.planets[fixtureId]!.buildings.metalMine,
    );
  });

  it("records a wreck when a raid destroys a defended yard", () => {
    const universe = createUniverse("Salvage raid", 1);
    const now = 70_000_000;
    const attacker = joinUniverse(universe, "Raider", now);
    const defender = joinUniverse(universe, "Defender", now + 1);
    graduateNewbieProtection(universe, universe.players[attacker.player.id]!);
    graduateNewbieProtection(universe, universe.players[defender.player.id]!);
    const home = universe.planets[attacker.planet.id]!;
    const target = universe.planets[defender.planet.id]!;
    home.ships.cruiser = 80;
    home.resources.deuterium = 50_000;
    target.buildings.salvageYard = 1;
    target.ships.interceptor = 20;
    target.lastTickAt = now + 10;
    const launch = launchFleet(universe, {
      playerId: attacker.player.id,
      mission: "raid",
      targetPlanetId: target.id,
      ships: { cruiser: 80 },
      now: now + 10,
    });
    assert.equal(launch.ok, true, launch.ok ? "" : launch.error);
    if (!launch.ok) return;
    advanceUniverse(universe, launch.fleet.arrivesAt);
    const wreck = universe.planets[target.id]!.wreckField;
    assert.ok(wreck, "raid should file a wreck");
    assert.equal(wreck?.expiresAt, launch.fleet.arrivesAt + WRECK_FIELD_TTL_MS);
    assert.ok((wreck?.ships.interceptor ?? 0) >= 1);
    assert.equal(wreck?.ships.probe, undefined);
    assert.equal(wreck?.repair, undefined);
  });
});
