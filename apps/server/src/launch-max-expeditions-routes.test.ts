import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { EXPEDITION_SLOT, type PlayerView } from "@starhold/game";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import { resetMemoryUniverse, withUniverse } from "./store.js";

describe("POST /api/launch-max-expeditions shipTypes", () => {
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

  it("rejects shipTypes that is not an array of strings", async () => {
    const app = createApp();
    const response = await app.request("/api/launch-max-expeditions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: "nobody", shipTypes: "hauler" }),
    });
    assert.equal(response.status, 400);
    const body = (await response.json()) as { error?: string };
    assert.equal(body.error, "shipTypes must be an array of ship ids.");

    const mixed = await app.request("/api/launch-max-expeditions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: "nobody", shipTypes: ["hauler", 2] }),
    });
    assert.equal(mixed.status, 400);
    const mixedBody = (await mixed.json()) as { error?: string };
    assert.equal(mixedBody.error, "shipTypes must be an array of ship ids.");
  });

  it("splits only the selected ship types and leaves the rest in orbit", async () => {
    const app = createApp();
    const joined = await join(app, "QuickRoute");
    await withUniverse((universe) => {
      const player = universe.players[joined.player.id]!;
      player.research.astrophysics = 2;
      player.research.computerTech = 5;
      const planet = universe.planets[joined.planet.id]!;
      planet.ships.hauler = 10;
      planet.ships.scout = 6;
      planet.ships.helioBuoy = 3;
      planet.resources.deuterium = 50_000;
    });

    const response = await app.request("/api/launch-max-expeditions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: joined.player.id,
        originPlanetId: joined.planet.id,
        shipTypes: ["hauler", "helioBuoy", "not-a-ship"],
      }),
    });
    const view = (await response.json()) as PlayerView & { error?: string };
    assert.equal(response.status, 200, view.error ?? "");
    const expeditions = view.fleets.filter((fleet) => fleet.mission === "expedition");
    assert.equal(expeditions.length, 3);
    assert.equal(
      expeditions.every((fleet) => fleet.targetCoords.slot === EXPEDITION_SLOT),
      true,
    );
    assert.deepEqual(
      expeditions.map((fleet) => fleet.ships.hauler),
      [4, 3, 3],
    );
    assert.equal(expeditions.every((fleet) => (fleet.ships.scout ?? 0) === 0), true);
    assert.equal(view.planet.ships.hauler ?? 0, 0);
    assert.equal(view.planet.ships.scout ?? 0, 6);
    assert.equal(view.planet.ships.helioBuoy ?? 0, 3);
  });

  it("rejects an empty shipTypes list and does not launch", async () => {
    const app = createApp();
    const joined = await join(app, "QuickEmpty");
    await withUniverse((universe) => {
      const player = universe.players[joined.player.id]!;
      player.research.astrophysics = 2;
      player.research.computerTech = 5;
      const planet = universe.planets[joined.planet.id]!;
      planet.ships.hauler = 8;
      planet.resources.deuterium = 50_000;
    });

    const response = await app.request("/api/launch-max-expeditions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: joined.player.id,
        shipTypes: [],
      }),
    });
    const body = (await response.json()) as { error?: string };
    assert.equal(response.status, 400);
    assert.equal(
      body.error,
      "Select at least one ship type for quick-send expeditions.",
    );

    const state = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
    );
    const view = (await state.json()) as PlayerView;
    assert.equal(view.fleets.length, 0);
    assert.equal(view.planet.ships.hauler ?? 0, 8);
  });

  it("still splits every movable hull when shipTypes is omitted", async () => {
    const app = createApp();
    const joined = await join(app, "QuickOmit");
    await withUniverse((universe) => {
      const player = universe.players[joined.player.id]!;
      player.research.astrophysics = 1;
      player.research.computerTech = 5;
      const planet = universe.planets[joined.planet.id]!;
      planet.ships.hauler = 4;
      planet.ships.scout = 2;
      planet.ships.helioBuoy = 5;
      planet.resources.deuterium = 50_000;
    });

    const response = await app.request("/api/launch-max-expeditions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: joined.player.id }),
    });
    const view = (await response.json()) as PlayerView & { error?: string };
    assert.equal(response.status, 200, view.error ?? "");
    assert.equal(view.fleets.length, 2);
    assert.equal(
      view.fleets.reduce((sum, fleet) => sum + (fleet.ships.hauler ?? 0), 0),
      4,
    );
    assert.equal(
      view.fleets.reduce((sum, fleet) => sum + (fleet.ships.scout ?? 0), 0),
      2,
    );
    assert.equal(view.planet.ships.helioBuoy ?? 0, 5);
    assert.equal(view.planet.ships.hauler ?? 0, 0);
    assert.equal(view.planet.ships.scout ?? 0, 0);
  });
});
