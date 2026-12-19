import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EXPEDITION_SLOT } from "./catalog.js";
import type { ShipId } from "./types.js";
import { normalizeFleetShips } from "./formulas.js";
import {
  advanceUniverse,
  batchScanSystem,
  createUniverse,
  deleteFleetPreset,
  ensureUniverseShape,
  joinUniverse,
  launchMaxExpeditions,
  listFleetPresets,
  playerView,
  saveFleetPreset,
  tryFormMoon,
} from "./world.js";

describe("fleet presets + batch galaxy actions", () => {
  it("seeds built-in presets on join / ensure", () => {
    const universe = createUniverse("Preset Drift", 8);
    const a = joinUniverse(universe, "Preset Pilot", 150_000_000);
    const presets = listFleetPresets(a.player);
    assert.equal(presets.length >= 5, true);
    assert.deepEqual(
      presets.filter((p) => p.builtIn).map((p) => p.name),
      [
        "Expedition",
        "Raid",
        "Moon Destruction",
        "Mini Planet Capture",
        "Mini Planet Destruction",
      ],
    );
    ensureUniverseShape(universe);
    assert.equal(
      universe.players[a.player.id].fleetPresets?.some(
        (p) => p.id === "expedition",
      ),
      true,
    );
  });

  it("saves custom presets and edits built-in ship counts", () => {
    const universe = createUniverse("Custom Drift", 8);
    const a = joinUniverse(universe, "Customist", 150_100_000);

    const edited = saveFleetPreset(universe, a.player.id, {
      id: "expedition",
      name: "ignored",
      ships: { scout: 5, hauler: 2 },
    });
    assert.equal(edited.ok, true);
    if (!edited.ok) return;
    const exp = edited.presets.find((p) => p.id === "expedition");
    assert.equal(exp?.name, "Expedition");
    assert.equal(exp?.ships.scout, 5);
    assert.equal(exp?.ships.hauler, 2);

    const custom = saveFleetPreset(universe, a.player.id, {
      name: "Night Raid",
      ships: { bomber: 3, interceptor: 20 },
    });
    assert.equal(custom.ok, true);
    if (!custom.ok) return;
    const night = custom.presets.find((p) => p.name === "Night Raid");
    assert.ok(night);
    assert.equal(night?.builtIn, false);

    const delBuiltin = deleteFleetPreset(universe, a.player.id, "raid");
    assert.equal(delBuiltin.ok, false);

    const del = deleteFleetPreset(universe, a.player.id, night!.id);
    assert.equal(del.ok, true);
    if (!del.ok) return;
    assert.equal(
      del.presets.some((p) => p.id === night!.id),
      false,
    );
  });

  it("launchMaxExpeditions splits every ship type evenly across free expedition slots (leftovers to first slots)", () => {
    const universe = createUniverse("Max Exp Drift", 8);
    const a = joinUniverse(universe, "MaxExp", 150_200_000);
    const player = universe.players[a.player.id];
    player.research.astrophysics = 2; // 3 expedition slots
    player.research.computerTech = 5; // plenty of fleet slots
    // 10 cargo (hauler) + 3 fighters (interceptor) over 3 slots -> cargo 4/3/3, fighters 1/1/1
    universe.planets[a.planet.id].ships.hauler = 10;
    universe.planets[a.planet.id].ships.interceptor = 3;
    universe.planets[a.planet.id].resources.deuterium = 50_000;

    const batch = launchMaxExpeditions(universe, {
      playerId: a.player.id,
      now: 150_200_100,
    });
    assert.equal(batch.ok, true);
    if (!batch.ok) return;
    assert.equal(batch.launched.length, 3);
    assert.equal(
      batch.launched.every((f) => f.mission === "expedition"),
      true,
    );
    assert.equal(
      batch.launched.every((f) => f.targetCoords.slot === EXPEDITION_SLOT),
      true,
    );
    assert.deepEqual(
      batch.launched[0].ships,
      normalizeFleetShips({ hauler: 4, interceptor: 1 }),
    );
    assert.deepEqual(
      batch.launched[1].ships,
      normalizeFleetShips({ hauler: 3, interceptor: 1 }),
    );
    assert.deepEqual(
      batch.launched[2].ships,
      normalizeFleetShips({ hauler: 3, interceptor: 1 }),
    );
    assert.equal(universe.planets[a.planet.id].ships.hauler, 0);
    assert.equal(universe.planets[a.planet.id].ships.interceptor, 0);

    const again = launchMaxExpeditions(universe, {
      playerId: a.player.id,
      now: 150_200_200,
    });
    assert.equal(again.ok, false);
  });

  it("launchMaxExpeditions uses explicit preset/ships when provided by caller", () => {
    const universe = createUniverse("Max Exp Explicit Drift", 8);
    const a = joinUniverse(universe, "MaxExpExplicit", 150_250_000);
    const player = universe.players[a.player.id];
    player.research.astrophysics = 2; // 3 expedition slots
    player.research.computerTech = 5; // plenty of fleet slots
    universe.planets[a.planet.id].ships.scout = 20;
    universe.planets[a.planet.id].ships.hauler = 10;
    universe.planets[a.planet.id].resources.deuterium = 50_000;

    const batch = launchMaxExpeditions(universe, {
      playerId: a.player.id,
      ships: { scout: 2, hauler: 1 },
      now: 150_250_100,
    });
    assert.equal(batch.ok, true);
    if (!batch.ok) return;
    assert.equal(batch.launched.length, 3);
    assert.deepEqual(
      batch.launched[0].ships,
      normalizeFleetShips({ scout: 2, hauler: 1 }),
    );
    assert.deepEqual(
      batch.launched[1].ships,
      normalizeFleetShips({ scout: 2, hauler: 1 }),
    );
    assert.deepEqual(
      batch.launched[2].ships,
      normalizeFleetShips({ scout: 2, hauler: 1 }),
    );
    assert.equal(universe.planets[a.planet.id].ships.scout, 14);
    assert.equal(universe.planets[a.planet.id].ships.hauler, 7);
  });

  it("launchMaxExpeditions shipTypes splits only those hulls and leaves the rest in orbit", () => {
    const universe = createUniverse("Quick Exp Drift", 8);
    const a = joinUniverse(universe, "QuickExp", 150_260_000);
    const player = universe.players[a.player.id];
    player.research.astrophysics = 2;
    player.research.computerTech = 5;
    const origin = universe.planets[a.planet.id];
    origin.ships.hauler = 10;
    origin.ships.interceptor = 3;
    origin.ships.scout = 7;
    origin.ships.helioBuoy = 4;
    origin.resources.deuterium = 50_000;

    const batch = launchMaxExpeditions(universe, {
      playerId: a.player.id,
      shipTypes: ["hauler", "interceptor", "helioBuoy", "not-a-ship" as ShipId],
      now: 150_260_100,
    });
    assert.equal(batch.ok, true);
    if (!batch.ok) return;
    assert.equal(batch.launched.length, 3);
    assert.equal(
      batch.launched.every((f) => f.targetCoords.slot === EXPEDITION_SLOT),
      true,
    );
    assert.deepEqual(
      batch.launched[0].ships,
      normalizeFleetShips({ hauler: 4, interceptor: 1 }),
    );
    assert.deepEqual(
      batch.launched[1].ships,
      normalizeFleetShips({ hauler: 3, interceptor: 1 }),
    );
    assert.deepEqual(
      batch.launched[2].ships,
      normalizeFleetShips({ hauler: 3, interceptor: 1 }),
    );
    const left = universe.planets[a.planet.id]!;
    assert.equal(left.ships.hauler, 0);
    assert.equal(left.ships.interceptor, 0);
    assert.equal(left.ships.scout, 7);
    assert.equal(left.ships.helioBuoy, 4);
  });

  it("launchMaxExpeditions rejects an empty shipTypes list instead of sending every ship", () => {
    const universe = createUniverse("Quick Exp Empty", 8);
    const a = joinUniverse(universe, "QuickEmpty", 150_270_000);
    const player = universe.players[a.player.id];
    player.research.astrophysics = 2;
    player.research.computerTech = 5;
    const origin = universe.planets[a.planet.id];
    origin.ships.hauler = 6;
    origin.resources.deuterium = 50_000;

    const empty = launchMaxExpeditions(universe, {
      playerId: a.player.id,
      shipTypes: [],
      now: 150_270_100,
    });
    assert.equal(empty.ok, false);
    if (empty.ok) return;
    assert.equal(
      empty.error,
      "Select at least one ship type for quick-send expeditions.",
    );
    assert.equal(universe.planets[a.planet.id]!.ships.hauler, 6);
    assert.equal(Object.keys(universe.fleets).length, 0);

    const stationaryOnly = launchMaxExpeditions(universe, {
      playerId: a.player.id,
      shipTypes: ["helioBuoy"],
      now: 150_270_200,
    });
    assert.equal(stationaryOnly.ok, false);
    if (stationaryOnly.ok) return;
    assert.equal(
      stationaryOnly.error,
      "Select at least one ship type for quick-send expeditions.",
    );
    assert.equal(universe.planets[a.planet.id]!.ships.hauler, 6);
  });

  it("launchMaxExpeditions shipTypes errors when none of the selection is in orbit or no slot is free", () => {
    const universe = createUniverse("Quick Exp Miss", 8);
    const a = joinUniverse(universe, "QuickMiss", 150_280_000);
    const player = universe.players[a.player.id];
    player.research.astrophysics = 0;
    player.research.computerTech = 0;
    const origin = universe.planets[a.planet.id];
    origin.ships.hauler = 4;
    origin.ships.scout = 2;
    origin.resources.deuterium = 50_000;

    const missing = launchMaxExpeditions(universe, {
      playerId: a.player.id,
      shipTypes: ["interceptor"],
      now: 150_280_100,
    });
    assert.equal(missing.ok, false);
    if (missing.ok) return;
    assert.equal(
      missing.error,
      "None of the selected ship types are in orbit on this planet.",
    );
    assert.equal(universe.planets[a.planet.id]!.ships.hauler, 4);
    assert.equal(universe.planets[a.planet.id]!.ships.scout, 2);

    const sent = launchMaxExpeditions(universe, {
      playerId: a.player.id,
      shipTypes: ["scout"],
      now: 150_280_200,
    });
    assert.equal(sent.ok, true);
    if (!sent.ok) return;
    assert.equal(sent.launched.length, 1);
    assert.equal(universe.planets[a.planet.id]!.ships.scout, 0);
    assert.equal(universe.planets[a.planet.id]!.ships.hauler, 4);

    const full = launchMaxExpeditions(universe, {
      playerId: a.player.id,
      shipTypes: ["hauler"],
      now: 150_280_300,
    });
    assert.equal(full.ok, false);
    if (full.ok) return;
    assert.match(full.error, /limit reached/);
    assert.equal(universe.planets[a.planet.id]!.ships.hauler, 4);
  });

  it("launchMaxExpeditions keeps explicit ships when shipTypes is also set", () => {
    const universe = createUniverse("Quick Exp Ships Win", 8);
    const a = joinUniverse(universe, "QuickShips", 150_290_000);
    const player = universe.players[a.player.id];
    player.research.astrophysics = 1;
    player.research.computerTech = 5;
    const origin = universe.planets[a.planet.id];
    origin.ships.scout = 6;
    origin.ships.hauler = 9;
    origin.resources.deuterium = 50_000;

    const batch = launchMaxExpeditions(universe, {
      playerId: a.player.id,
      ships: { scout: 2 },
      shipTypes: ["hauler"],
      now: 150_290_100,
    });
    assert.equal(batch.ok, true);
    if (!batch.ok) return;
    assert.equal(batch.launched.length, 2);
    assert.equal(batch.launched[0].ships.scout, 2);
    assert.equal(batch.launched[0].ships.hauler ?? 0, 0);
    assert.equal(universe.planets[a.planet.id]!.ships.scout, 2);
    assert.equal(universe.planets[a.planet.id]!.ships.hauler, 9);
  });

  it("batchScanSystem probes every foreign-owned body in the system", () => {
    const universe = createUniverse("Scan Drift", 8);
    const a = joinUniverse(universe, "Scanner", 150_300_000);
    const b = joinUniverse(universe, "TargetA", 150_300_100);
    const c = joinUniverse(universe, "TargetB", 150_300_200);

    // Place B and C in A's system on different slots.
    const home = universe.planets[a.planet.id];
    universe.planets[b.planet.id].coords = {
      galaxy: home.coords.galaxy,
      system: home.coords.system,
      slot: Math.min(15, home.coords.slot === 2 ? 3 : 2),
    };
    universe.planets[c.planet.id].coords = {
      galaxy: home.coords.galaxy,
      system: home.coords.system,
      slot: Math.min(15, home.coords.slot === 4 ? 5 : 4),
    };

    universe.players[a.player.id].research.computerTech = 5;
    universe.planets[a.planet.id].ships.probe = 5;
    universe.planets[a.planet.id].resources.deuterium = 5_000;

    const batch = batchScanSystem(universe, {
      playerId: a.player.id,
      galaxy: home.coords.galaxy,
      system: home.coords.system,
      now: 150_300_300,
    });
    assert.equal(batch.ok, true);
    if (!batch.ok) return;
    assert.equal(batch.launched.length, 2);
    assert.equal(
      batch.launched.every((f) => f.mission === "espionage"),
      true,
    );
    assert.equal(universe.planets[a.planet.id].ships.probe, 3);

    for (const fleet of batch.launched) {
      advanceUniverse(universe, fleet.arrivesAt);
    }
    const view = playerView(universe, a.player.id, 150_400_000);
    assert.ok(view.spyReports.length >= 2);
  });

  it("batchScanSystem probes foreign planets and mini planets in the system while skipping foreign moons", () => {
    const universe = createUniverse("Batch Scan Moon Exclusion", 8);
    const a = joinUniverse(universe, "Scanner", 180_000_000);
    const b = joinUniverse(universe, "TargetB", 180_000_100);

    const home = universe.planets[a.planet.id];
    const targetPlanet = universe.planets[b.planet.id];
    targetPlanet.coords = {
      galaxy: home.coords.galaxy,
      system: home.coords.system,
      slot: 2,
    };

    const targetMoon = tryFormMoon(
      universe,
      targetPlanet,
      { metal: 5_000_000, crystal: 0, deuterium: 0 },
      "seed_moon_scan",
      180_000_150,
    );
    const moonId = targetMoon?.id ?? "b_moon_id";
    if (!targetMoon) {
      universe.planets[moonId] = {
        id: moonId,
        name: "B Moon",
        ownerPlayerId: b.player.id,
        coords: targetPlanet.coords,
        kind: "moon",
        parentPlanetId: targetPlanet.id,
        resources: { metal: 0, crystal: 0, deuterium: 0 },
        buildings: {},
        ships: {},
        defenses: {},
        buildQueue: [],
        shipQueue: [],
        defenseQueue: [],
        lastTickAt: 180_000_150,
        moonId: null,
      };
      targetPlanet.moonId = moonId;
      b.player.planetIds.push(moonId);
    }

    const miniId = "b_mini_id";
    universe.planets[miniId] = {
      id: miniId,
      name: "B Mini",
      ownerPlayerId: b.player.id,
      coords: {
        galaxy: home.coords.galaxy,
        system: home.coords.system,
        slot: 22,
      },
      kind: "planet",
      flags: { mini: true, miniKind: "standard" },
      resources: { metal: 0, crystal: 0, deuterium: 0 },
      buildings: {},
      ships: {},
      defenses: {},
      buildQueue: [],
      shipQueue: [],
      defenseQueue: [],
      lastTickAt: 180_000_150,
      moonId: null,
      parentPlanetId: null,
    };

    universe.players[a.player.id].research.computerTech = 5;
    universe.planets[a.planet.id].ships.probe = 10;
    universe.planets[a.planet.id].resources.deuterium = 10_000;

    const batch = batchScanSystem(universe, {
      playerId: a.player.id,
      galaxy: home.coords.galaxy,
      system: home.coords.system,
      now: 180_000_200,
    });

    assert.equal(batch.ok, true);
    if (!batch.ok) return;
    assert.equal(batch.launched.length, 2);
    const scannedTargetIds = batch.launched.map((f) => f.targetPlanetId);
    assert.ok(scannedTargetIds.includes(targetPlanet.id));
    assert.ok(scannedTargetIds.includes(miniId));
    assert.equal(scannedTargetIds.includes(moonId), false);
  });
});
