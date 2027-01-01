import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { PlayerView } from "@starhold/game";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import { resetMemoryUniverse, withUniverse } from "./store.js";
import {
  advanceUniverse,
  galaxyViewFor,
  launchFleet,
  pirateBaseAtCoords,
  alienBaseAtCoords,
} from "@starhold/game";

describe("POST /api/fleet/logistics", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
  });

  async function join(app: ReturnType<typeof createApp>, name: string): Promise<PlayerView> {
    const response = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    assert.equal(response.status, 200);
    return (await response.json()) as PlayerView;
  }

  it("previews without launching and confirm launches the previewed flights", async () => {
    const app = createApp();
    const joined = await join(app, "RouteGather");
    let colonyId = "";
    await withUniverse((universe) => {
      const player = universe.players[joined.player.id]!;
      // B7-227: one extra world needs Stellar Cartography 3 (1 + floor(level/3)).
      player.research.astrophysics = 3;
      player.research.computerTech = 4;
      const home = universe.planets[joined.planet.id]!;
      home.ships.colonyShip = 1;
      home.resources.deuterium = 20_000;
      const galaxy = galaxyViewFor(
        universe,
        player.id,
        home.coords.galaxy,
        home.coords.system,
      );
      const empty = galaxy.slots.find(
        (slot) =>
          !slot.planetId &&
          !pirateBaseAtCoords(universe, slot.coords) &&
          !alienBaseAtCoords(universe, slot.coords),
      );
      const launch = launchFleet(universe, {
        playerId: player.id,
        mission: "colonize",
        targetCoords: empty!.coords,
        ships: { colonyShip: 1 },
        originPlanetId: home.id,
        now: Date.now(),
      });
      if (!launch.ok) throw new Error(launch.error);
      advanceUniverse(universe, launch.fleet.arrivesAt);
      colonyId = universe.players[player.id]!.planetIds.find((id) => id !== home.id)!;
      const liveHome = universe.planets[joined.planet.id]!;
      liveHome.ships.hauler = 2;
      liveHome.resources = { metal: 20_000, crystal: 8_000, deuterium: 8_000 };
    });

    const preview = await app.request("/api/fleet/logistics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: joined.player.id,
        mode: "gather",
        preview: true,
        destPlanetId: colonyId,
        sourcePlanetIds: [joined.planet.id],
      }),
    });
    const previewBody = (await preview.json()) as {
      preview?: boolean;
      plan?: { planKey: string; totals: { flights: number } };
      error?: string;
    };
    assert.equal(preview.status, 200, previewBody.error ?? "");
    assert.equal(previewBody.preview, true);
    assert.equal(previewBody.plan?.totals.flights, 1);

    const stateAfterPreview = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
    );
    const viewAfterPreview = (await stateAfterPreview.json()) as PlayerView;
    assert.equal(viewAfterPreview.fleets.filter((fleet) => fleet.mission === "transport").length, 0);

    const confirm = await app.request("/api/fleet/logistics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: joined.player.id,
        mode: "gather",
        preview: false,
        planKey: previewBody.plan!.planKey,
        destPlanetId: colonyId,
        sourcePlanetIds: [joined.planet.id],
      }),
    });
    const confirmBody = (await confirm.json()) as PlayerView & {
      error?: string;
      logistics?: { launched: number };
    };
    assert.equal(confirm.status, 200, confirmBody.error ?? "");
    assert.equal(confirmBody.logistics?.launched, 1);
    assert.equal(
      confirmBody.fleets.filter((fleet) => fleet.mission === "transport").length,
      1,
    );

    const again = await app.request("/api/fleet/logistics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: joined.player.id,
        mode: "gather",
        preview: false,
        planKey: previewBody.plan!.planKey,
        destPlanetId: colonyId,
        sourcePlanetIds: [joined.planet.id],
      }),
    });
    const againBody = (await again.json()) as { error?: string; stale?: boolean; fleets?: unknown };
    assert.equal(againBody.stale === true || Boolean(againBody.error), true);
    const stateAfterAgain = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
    );
    const viewAfterAgain = (await stateAfterAgain.json()) as PlayerView;
    assert.equal(
      viewAfterAgain.fleets.filter((fleet) => fleet.mission === "transport").length,
      1,
    );
  });

  it("even-splits to exactly one destination", async () => {
    const app = createApp();
    const joined = await join(app, "RouteEvenOne");
    let colonyId = "";
    await withUniverse((universe) => {
      const player = universe.players[joined.player.id]!;
      // B7-227: one extra world needs Stellar Cartography 3 (1 + floor(level/3)).
      player.research.astrophysics = 3;
      player.research.computerTech = 4;
      const home = universe.planets[joined.planet.id]!;
      home.ships.colonyShip = 1;
      home.resources.deuterium = 20_000;
      const galaxy = galaxyViewFor(
        universe,
        player.id,
        home.coords.galaxy,
        home.coords.system,
      );
      const empty = galaxy.slots.find(
        (slot) =>
          !slot.planetId &&
          !pirateBaseAtCoords(universe, slot.coords) &&
          !alienBaseAtCoords(universe, slot.coords),
      );
      const launch = launchFleet(universe, {
        playerId: player.id,
        mission: "colonize",
        targetCoords: empty!.coords,
        ships: { colonyShip: 1 },
        originPlanetId: home.id,
        now: Date.now(),
      });
      if (!launch.ok) throw new Error(launch.error);
      advanceUniverse(universe, launch.fleet.arrivesAt);
      colonyId = universe.players[player.id]!.planetIds.find((id) => id !== home.id)!;
      const liveHome = universe.planets[joined.planet.id]!;
      liveHome.ships.hauler = 4;
      liveHome.ships.bulkCargo = 1;
      liveHome.resources = { metal: 20_000, crystal: 8_000, deuterium: 8_000 };
    });

    const preview = await app.request("/api/fleet/logistics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: joined.player.id,
        mode: "spread",
        preview: true,
        splitEvenly: true,
        sourcePlanetId: joined.planet.id,
        destinations: [{ planetId: colonyId }],
      }),
    });
    const previewBody = (await preview.json()) as {
      preview?: boolean;
      plan?: {
        planKey: string;
        totals: { flights: number; fuel: number; deuterium: number };
        lines: Array<{ fuel: number; cargo: { deuterium: number }; skipReason?: string }>;
      };
      error?: string;
    };
    assert.equal(preview.status, 200, previewBody.error ?? "");
    assert.equal(previewBody.plan?.totals.flights, 1);
    assert.ok((previewBody.plan?.lines[0]?.fuel ?? 0) > 0);
    assert.equal(previewBody.plan?.lines[0]?.skipReason, undefined);

    const confirm = await app.request("/api/fleet/logistics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: joined.player.id,
        mode: "spread",
        preview: false,
        splitEvenly: true,
        planKey: previewBody.plan!.planKey,
        sourcePlanetId: joined.planet.id,
        destinations: [{ planetId: colonyId }],
      }),
    });
    const confirmBody = (await confirm.json()) as PlayerView & {
      error?: string;
      logistics?: { launched: number };
    };
    assert.equal(confirm.status, 200, confirmBody.error ?? "");
    assert.equal(confirmBody.logistics?.launched, 1);
  });
});
