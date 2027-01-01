import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EVENT_LOG_MAX } from "./catalog.js";
import {
  advanceUniverse,
  createUniverse,
  galaxyViewFor,
  joinUniverse,
  launchFleet,
  pirateBaseAtCoords,
  alienBaseAtCoords,
  playerView,
  pushEventLog,
} from "./world.js";

function foundColony(
  universe: ReturnType<typeof createUniverse>,
  playerId: string,
  homeId: string,
  now: number,
): string {
  const player = universe.players[playerId]!;
  // B7-227: one extra world needs Stellar Cartography 3 (1 + floor(level/3)).
  player.research.astrophysics = Math.max(player.research.astrophysics ?? 0, 3);
  const home = universe.planets[homeId]!;
  home.ships.colonyShip = (home.ships.colonyShip ?? 0) + 1;
  home.resources.deuterium += 8_000;
  const galaxy = galaxyViewFor(
    universe,
    playerId,
    home.coords.galaxy,
    home.coords.system,
  );
  const empty = galaxy.slots.find(
    (slot) =>
      !slot.planetId &&
      !pirateBaseAtCoords(universe, slot.coords) &&
      !alienBaseAtCoords(universe, slot.coords),
  );
  assert.ok(empty);
  const launch = launchFleet(universe, {
    playerId,
    mission: "colonize",
    targetCoords: empty!.coords,
    ships: { colonyShip: 1 },
    originPlanetId: homeId,
    now,
  });
  assert.equal(launch.ok, true);
  if (!launch.ok) throw new Error(launch.error);
  advanceUniverse(universe, launch.fleet.arrivesAt);
  const colonyId = universe.players[playerId]!.planetIds.find((id) => id !== homeId);
  assert.ok(colonyId);
  return colonyId!;
}

describe("B7-173 delivery messages", () => {
  it("writes exactly one delivery entry with the unloaded amounts", () => {
    const universe = createUniverse("Delivery Drift", 6);
    const joined = joinUniverse(universe, "Porter", 300_000_000);
    const colonyId = foundColony(
      universe,
      joined.player.id,
      joined.planet.id,
      300_000_100,
    );
    const home = universe.planets[joined.planet.id]!;
    home.ships.hauler = 2;
    home.resources = { metal: 20_000, crystal: 10_000, deuterium: 8_000 };
    const before = (universe.players[joined.player.id]!.eventLog ?? []).length;

    const launch = launchFleet(universe, {
      playerId: joined.player.id,
      mission: "transport",
      originPlanetId: home.id,
      targetPlanetId: colonyId,
      ships: { hauler: 2 },
      cargo: { metal: 1_200, crystal: 340, deuterium: 50 },
      now: 300_200_000,
    });
    assert.equal(launch.ok, true);
    if (!launch.ok) return;
    advanceUniverse(universe, launch.fleet.arrivesAt);

    const log = universe.players[joined.player.id]!.eventLog ?? [];
    const deliveries = log.filter((entry) => entry.kind === "delivery");
    assert.equal(deliveries.length, 1);
    assert.equal(log.length, before + 1);
    const entry = deliveries[0]!;
    const colony = universe.planets[colonyId]!;
    assert.match(entry.title, new RegExp(`Delivery arrived at ${colony.name}`));
    assert.match(
      entry.title,
      new RegExp(
        `\\[${colony.coords.galaxy}:${colony.coords.system}:${colony.coords.slot}\\]`,
      ),
    );
    assert.match(entry.body, /1,200 metal/);
    assert.match(entry.body, /340 crystal/);
    assert.match(entry.body, /50 deuterium/);
    assert.match(entry.body, new RegExp(home.name));
    assert.equal(entry.meta?.metal, 1_200);
    assert.equal(entry.readAt, null);

    const view = playerView(universe, joined.player.id, launch.fleet.arrivesAt);
    assert.equal(
      (view.player.eventLog ?? []).some((row) => row.kind === "delivery"),
      true,
    );
  });

  it("writes no delivery entry when the transport cannot unload", () => {
    const universe = createUniverse("Miss Drift", 6);
    const joined = joinUniverse(universe, "Miss", 310_000_000);
    const colonyId = foundColony(
      universe,
      joined.player.id,
      joined.planet.id,
      310_000_100,
    );
    const home = universe.planets[joined.planet.id]!;
    home.ships.hauler = 1;
    home.resources.deuterium = 8_000;
    home.resources.metal = 5_000;
    const launch = launchFleet(universe, {
      playerId: joined.player.id,
      mission: "transport",
      originPlanetId: home.id,
      targetPlanetId: colonyId,
      ships: { hauler: 1 },
      cargo: { metal: 100, crystal: 0, deuterium: 0 },
      now: 310_200_000,
    });
    assert.equal(launch.ok, true);
    if (!launch.ok) return;
    universe.planets[colonyId]!.ownerPlayerId = null;
    advanceUniverse(universe, launch.fleet.arrivesAt);
    const deliveries = (universe.players[joined.player.id]!.eventLog ?? []).filter(
      (entry) => entry.kind === "delivery",
    );
    assert.equal(deliveries.length, 0);
  });

  it("keeps the event log capped after a delivery", () => {
    const universe = createUniverse("Cap Delivery", 6);
    const joined = joinUniverse(universe, "Cap", 320_000_000);
    const colonyId = foundColony(
      universe,
      joined.player.id,
      joined.planet.id,
      320_000_100,
    );
    const player = universe.players[joined.player.id]!;
    for (let i = 0; i < EVENT_LOG_MAX; i++) {
      pushEventLog(player, {
        kind: "fleetReturn",
        title: `n${i}`,
        body: "returned",
        createdAt: 320_000_200 + i,
      });
    }
    const home = universe.planets[joined.planet.id]!;
    home.ships.hauler = 1;
    home.resources = { metal: 8_000, crystal: 1_000, deuterium: 8_000 };
    const launch = launchFleet(universe, {
      playerId: joined.player.id,
      mission: "transport",
      originPlanetId: home.id,
      targetPlanetId: colonyId,
      ships: { hauler: 1 },
      cargo: { metal: 10, crystal: 0, deuterium: 0 },
      now: 320_200_000,
    });
    assert.equal(launch.ok, true);
    if (!launch.ok) return;
    advanceUniverse(universe, launch.fleet.arrivesAt);
    assert.equal(player.eventLog?.length, EVENT_LOG_MAX);
    assert.equal(player.eventLog?.at(-1)?.kind, "delivery");
  });
});
