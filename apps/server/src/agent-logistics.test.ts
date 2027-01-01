import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { LogisticsPlan, PlayerView } from "@starhold/game";
import {
  advanceUniverse,
  galaxyViewFor,
  launchFleet,
  pirateBaseAtCoords,
  alienBaseAtCoords,
} from "@starhold/game";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import { resetAgentStoreForTests } from "./agent-keys.js";
import { parseFleetLogisticsBody } from "./fleet-logistics-body.js";
import { resetMemoryUniverse, withUniverse, withUniverseRead } from "./store.js";

type ActRow = {
  i: number;
  ok: boolean;
  err?: string;
  plan?: LogisticsPlan;
  preview?: boolean;
  launched?: number;
  stale?: boolean;
};

describe("parseFleetLogisticsBody", () => {
  it("keeps the HTTP route error strings", () => {
    assert.deepEqual(parseFleetLogisticsBody({}), {
      ok: false,
      error: "playerId and mode required.",
    });
    assert.deepEqual(parseFleetLogisticsBody({ playerId: "p1", mode: "haul" }), {
      ok: false,
      error: "playerId and mode required.",
    });
    assert.deepEqual(
      parseFleetLogisticsBody({
        playerId: "p1",
        mode: "gather",
        sourcePlanetIds: [1],
      }),
      { ok: false, error: "sourcePlanetIds must be an array of planet ids." },
    );
    assert.deepEqual(
      parseFleetLogisticsBody({
        playerId: "p1",
        mode: "spread",
        destinations: [{ metal: 1 }],
      }),
      { ok: false, error: "destinations must be an array of colony amounts." },
    );
  });

  it("uses the acting commander when a player id override is set", () => {
    const parsed = parseFleetLogisticsBody(
      { playerId: "other", mode: "gather", preview: true },
      "agent-player",
    );
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.playerId, "agent-player");
    assert.equal(parsed.opts.playerId, "agent-player");
    assert.equal(parsed.preview, true);
  });
});

describe("agent connector logistics", () => {
  const realNow = Date.now;
  let frozenNow = 1_800_000_000_000;

  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    resetAgentStoreForTests();
    frozenNow = 1_800_000_000_000;
    Date.now = () => frozenNow;
  });

  afterEach(() => {
    Date.now = realNow;
  });

  async function signupJoin(
    app: ReturnType<typeof createApp>,
    email: string,
    name: string,
  ) {
    const signup = await app.request("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "starhold-agent" }),
    });
    assert.equal(signup.status, 200);
    const cookie = (signup.headers.get("set-cookie") ?? "").split(";")[0]!;
    const join = await app.request("/api/auth/join", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ name }),
    });
    assert.equal(join.status, 200);
    const view = (await join.json()) as PlayerView;
    await withUniverse((universe) => {
      const player = universe.players[view.player.id];
      if (!player) return;
      const home = universe.planets[player.homePlanetId];
      if (home) home.buildings.aiConclave = 15;
    });
    return { cookie, playerId: view.player.id, planetId: view.planet.id };
  }

  async function mintKey(
    app: ReturnType<typeof createApp>,
    cookie: string,
  ): Promise<string> {
    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "logistics-bot" }),
    });
    assert.equal(created.status, 200);
    return ((await created.json()) as { key: string }).key;
  }

  async function mcpAct(
    app: ReturnType<typeof createApp>,
    key: string,
    actions: unknown[],
  ): Promise<ActRow> {
    const res = await app.request("/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "act", arguments: { actions } },
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      result?: { content?: Array<{ text?: string }> };
    };
    const payload = JSON.parse(body.result?.content?.[0]?.text ?? "{}") as {
      results?: ActRow[];
      error?: string;
    };
    assert.ok(payload.results?.[0], payload.error ?? "missing act result");
    return payload.results![0]!;
  }

  async function foundColony(
    playerId: string,
    homeId: string,
  ): Promise<string> {
    let colonyId = "";
    await withUniverse((universe) => {
      const player = universe.players[playerId]!;
      // B7-227: one extra world needs Stellar Cartography 3 (1 + floor(level/3)).
      player.research.astrophysics = 3;
      player.research.computerTech = 4;
      const home = universe.planets[homeId]!;
      home.ships.colonyShip = 1;
      home.resources.deuterium = 20_000;
      home.buildings.metalMine = 0;
      home.buildings.crystalMine = 0;
      home.buildings.deutSynth = 0;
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
      frozenNow = launch.fleet.arrivesAt + 10;
    });
    return colonyId;
  }

  async function stockHome(
    homeId: string,
    ships: { hauler?: number; bulkCargo?: number },
    resources = { metal: 20_000, crystal: 8_000, deuterium: 8_000 },
  ): Promise<void> {
    await withUniverse((universe) => {
      const home = universe.planets[homeId]!;
      home.ships.hauler = ships.hauler ?? 0;
      home.ships.bulkCargo = ships.bulkCargo ?? 0;
      home.buildings.metalMine = 0;
      home.buildings.crystalMine = 0;
      home.buildings.deutSynth = 0;
      home.lastTickAt = Date.now();
      home.resources = { ...resources };
    });
  }

  async function snapshotEmpire(playerId: string) {
    return withUniverseRead((universe) => {
      const player = universe.players[playerId]!;
      const planets = player.planetIds.map((id) => {
        const planet = universe.planets[id]!;
        return {
          id,
          hauler: planet.ships.hauler ?? 0,
          bulkCargo: planet.ships.bulkCargo ?? 0,
          metal: Math.floor(planet.resources.metal),
          crystal: Math.floor(planet.resources.crystal),
          deuterium: Math.floor(planet.resources.deuterium),
        };
      });
      const fleets = Object.values(universe.fleets)
        .filter((fleet) => fleet.ownerPlayerId === playerId)
        .map((fleet) => ({
          mission: fleet.mission,
          originPlanetId: fleet.originPlanetId,
          targetPlanetId: fleet.targetPlanetId,
          ships: { ...fleet.ships },
          cargo: { ...fleet.cargo },
        }));
      return { planets, fleets };
    });
  }

  async function seedGather(
    app: ReturnType<typeof createApp>,
    email: string,
    name: string,
  ) {
    const joined = await signupJoin(app, email, name);
    const colonyId = await foundColony(joined.playerId, joined.planetId);
    await stockHome(joined.planetId, { hauler: 2 });
    const key = await mintKey(app, joined.cookie);
    return { ...joined, colonyId, key };
  }

  it("matches the HTTP preview plan and confirm mutation", async () => {
    const app = createApp();
    const httpSeed = await seedGather(app, "http-diff@example.com", "HttpDiff");
    const gatherBody = {
      playerId: httpSeed.playerId,
      mode: "gather" as const,
      destPlanetId: httpSeed.colonyId,
      sourcePlanetIds: [httpSeed.planetId],
    };

    const httpPreviewRes = await app.request("/api/fleet/logistics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...gatherBody, preview: true }),
    });
    const httpPreview = (await httpPreviewRes.json()) as {
      preview?: boolean;
      plan?: LogisticsPlan;
      error?: string;
    };
    assert.equal(httpPreviewRes.status, 200, httpPreview.error ?? "");
    assert.ok(httpPreview.plan);

    const agentPreview = await mcpAct(app, httpSeed.key, [
      {
        a: "logistics",
        mode: "gather",
        preview: true,
        destPlanetId: httpSeed.colonyId,
        sourcePlanetIds: [httpSeed.planetId],
      },
    ]);
    assert.equal(agentPreview.ok, true, agentPreview.err);
    assert.equal(agentPreview.preview, true);
    assert.deepEqual(agentPreview.plan, httpPreview.plan);
    assert.equal(agentPreview.plan?.planKey, httpPreview.plan?.planKey);

    const afterPreview = await snapshotEmpire(httpSeed.playerId);
    assert.equal(
      afterPreview.fleets.filter((fleet) => fleet.mission === "transport").length,
      0,
    );

    const httpConfirmRes = await app.request("/api/fleet/logistics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...gatherBody,
        preview: false,
        planKey: httpPreview.plan!.planKey,
      }),
    });
    const httpConfirm = (await httpConfirmRes.json()) as PlayerView & {
      error?: string;
      logistics?: { launched: number; plan: LogisticsPlan };
    };
    assert.equal(httpConfirmRes.status, 200, httpConfirm.error ?? "");
    assert.equal(httpConfirm.logistics?.launched, 1);
    const httpAfter = await snapshotEmpire(httpSeed.playerId);

    resetMemoryAccounts();
    resetMemoryUniverse();
    resetAgentStoreForTests();
    frozenNow = 1_800_000_000_000;
    const agentSeed = await seedGather(app, "agent-diff@example.com", "AgentDiff");
    const agentConfirmPreview = await mcpAct(app, agentSeed.key, [
      {
        a: "logistics",
        mode: "gather",
        preview: true,
        destPlanetId: agentSeed.colonyId,
        sourcePlanetIds: [agentSeed.planetId],
      },
    ]);
    assert.equal(agentConfirmPreview.ok, true, agentConfirmPreview.err);
    const agentConfirm = await mcpAct(app, agentSeed.key, [
      {
        a: "logistics",
        mode: "gather",
        preview: false,
        planKey: agentConfirmPreview.plan!.planKey,
        destPlanetId: agentSeed.colonyId,
        sourcePlanetIds: [agentSeed.planetId],
      },
    ]);
    assert.equal(agentConfirm.ok, true, agentConfirm.err);
    assert.equal(agentConfirm.launched, 1);
    assert.equal(agentConfirm.plan?.planKey, agentConfirmPreview.plan?.planKey);
    const agentAfter = await snapshotEmpire(agentSeed.playerId);

    const normalize = (snap: Awaited<ReturnType<typeof snapshotEmpire>>) => ({
      planets: snap.planets
        .map((row) => ({
          hauler: row.hauler,
          bulkCargo: row.bulkCargo,
          metal: row.metal,
          crystal: row.crystal,
          deuterium: row.deuterium,
        }))
        .sort((a, b) => a.hauler - b.hauler || a.metal - b.metal),
      fleets: snap.fleets
        .map((fleet) => ({
          mission: fleet.mission,
          hauler: fleet.ships.hauler ?? 0,
          cargo: fleet.cargo,
        }))
        .sort((a, b) => a.hauler - b.hauler),
    });
    assert.deepEqual(normalize(agentAfter), normalize(httpAfter));
  });

  it("previews without launching, confirms with planKey, and rejects a stale or repeated confirm", async () => {
    const app = createApp();
    const seed = await seedGather(app, "flow@example.com", "FlowPilot");
    const preview = await mcpAct(app, seed.key, [
      {
        a: "logistics",
        mode: "gather",
        preview: true,
        destPlanetId: seed.colonyId,
        sourcePlanetIds: [seed.planetId],
      },
    ]);
    assert.equal(preview.ok, true, preview.err);
    assert.equal(preview.plan?.totals.flights, 1);
    const afterPreview = await snapshotEmpire(seed.playerId);
    assert.equal(
      afterPreview.fleets.filter((fleet) => fleet.mission === "transport").length,
      0,
    );
    assert.equal(afterPreview.planets.find((row) => row.id === seed.planetId)?.hauler, 2);

    await stockHome(seed.planetId, { hauler: 1 });
    const stale = await mcpAct(app, seed.key, [
      {
        a: "logistics",
        mode: "gather",
        preview: false,
        planKey: preview.plan!.planKey,
        destPlanetId: seed.colonyId,
        sourcePlanetIds: [seed.planetId],
      },
    ]);
    assert.equal(stale.ok, false);
    assert.equal(stale.stale, true);
    assert.ok(stale.plan);
    assert.notEqual(stale.plan?.planKey, preview.plan?.planKey);
    const afterStale = await snapshotEmpire(seed.playerId);
    assert.equal(
      afterStale.fleets.filter((fleet) => fleet.mission === "transport").length,
      0,
    );

    const fresh = await mcpAct(app, seed.key, [
      {
        a: "logistics",
        mode: "gather",
        preview: true,
        destPlanetId: seed.colonyId,
        sourcePlanetIds: [seed.planetId],
      },
    ]);
    const confirm = await mcpAct(app, seed.key, [
      {
        a: "logistics",
        mode: "gather",
        preview: false,
        planKey: fresh.plan!.planKey,
        destPlanetId: seed.colonyId,
        sourcePlanetIds: [seed.planetId],
      },
    ]);
    assert.equal(confirm.ok, true, confirm.err);
    assert.equal(confirm.launched, 1);
    assert.ok(confirm.plan);

    const again = await mcpAct(app, seed.key, [
      {
        a: "logistics",
        mode: "gather",
        preview: false,
        planKey: fresh.plan!.planKey,
        destPlanetId: seed.colonyId,
        sourcePlanetIds: [seed.planetId],
      },
    ]);
    assert.equal(again.ok, false);
    const afterAgain = await snapshotEmpire(seed.playerId);
    assert.equal(
      afterAgain.fleets.filter((fleet) => fleet.mission === "transport").length,
      1,
    );
  });

  it("refuses missing cargo, missing fuel, unowned colonies, bad mode, and malformed destinations", async () => {
    const app = createApp();
    const seed = await seedGather(app, "refuse@example.com", "RefusePilot");
    const rival = await signupJoin(app, "rival@example.com", "RivalHold");

    await stockHome(seed.planetId, { hauler: 0 });
    const noCargo = await mcpAct(app, seed.key, [
      {
        a: "logistics",
        mode: "gather",
        preview: true,
        destPlanetId: seed.colonyId,
        sourcePlanetIds: [seed.planetId],
      },
    ]);
    assert.equal(noCargo.ok, false);
    assert.match(noCargo.err ?? "", /cargo ships/i);

    await stockHome(
      seed.planetId,
      { hauler: 2 },
      { metal: 20_000, crystal: 8_000, deuterium: 0 },
    );
    const noFuel = await mcpAct(app, seed.key, [
      {
        a: "logistics",
        mode: "spread",
        preview: true,
        sourcePlanetId: seed.planetId,
        destinations: [{ planetId: seed.colonyId, metal: 100, crystal: 0, deuterium: 0 }],
      },
    ]);
    assert.equal(noFuel.ok, false);
    assert.match(noFuel.err ?? "", /Not enough deuterium for fuel/);

    await stockHome(seed.planetId, { hauler: 2 });
    const unowned = await mcpAct(app, seed.key, [
      {
        a: "logistics",
        mode: "gather",
        preview: true,
        destPlanetId: rival.planetId,
        sourcePlanetIds: [seed.planetId],
      },
    ]);
    assert.equal(unowned.ok, false);
    assert.match(unowned.err ?? "", /do not own/);

    const badMode = await mcpAct(app, seed.key, [
      { a: "logistics", mode: "haul", preview: true },
    ]);
    assert.equal(badMode.ok, false);
    assert.equal(badMode.err, "playerId and mode required.");

    const malformed = await mcpAct(app, seed.key, [
      {
        a: "logistics",
        mode: "spread",
        preview: true,
        sourcePlanetId: seed.planetId,
        destinations: [{ metal: 10 }],
      },
    ]);
    assert.equal(malformed.ok, false);
    assert.equal(malformed.err, "destinations must be an array of colony amounts.");
  });

  it("even-split spread conserves source resources", async () => {
    const app = createApp();
    const joined = await signupJoin(app, "even@example.com", "EvenPilot");
    const colonyA = await foundColony(joined.playerId, joined.planetId);
    let colonyB = "";
    await withUniverse((universe) => {
      const player = universe.players[joined.playerId]!;
      // B7-227: a second extra world needs cap 3 (Stellar Cartography 6).
      player.research.astrophysics = 6;
      const home = universe.planets[joined.planetId]!;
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
      colonyB = universe.players[player.id]!.planetIds.find(
        (id) => id !== joined.planetId && id !== colonyA,
      )!;
      frozenNow = launch.fleet.arrivesAt + 10;
    });
    await stockHome(joined.planetId, { hauler: 4, bulkCargo: 1 });
    const key = await mintKey(app, joined.cookie);
    const before = await snapshotEmpire(joined.playerId);
    const homeBefore = before.planets.find((row) => row.id === joined.planetId)!;

    const preview = await mcpAct(app, key, [
      {
        a: "logistics",
        mode: "spread",
        preview: true,
        splitEvenly: true,
        sourcePlanetId: joined.planetId,
        destinations: [{ planetId: colonyA }, { planetId: colonyB }],
      },
    ]);
    assert.equal(preview.ok, true, preview.err);
    assert.ok((preview.plan?.totals.flights ?? 0) >= 1);

    const confirm = await mcpAct(app, key, [
      {
        a: "logistics",
        mode: "spread",
        preview: false,
        splitEvenly: true,
        planKey: preview.plan!.planKey,
        sourcePlanetId: joined.planetId,
        destinations: [{ planetId: colonyA }, { planetId: colonyB }],
      },
    ]);
    assert.equal(confirm.ok, true, confirm.err);
    const after = await snapshotEmpire(joined.playerId);
    const homeAfter = after.planets.find((row) => row.id === joined.planetId)!;
    const plan = confirm.plan!;
    assert.equal(homeBefore.metal, homeAfter.metal + plan.totals.metal);
    assert.equal(homeBefore.crystal, homeAfter.crystal + plan.totals.crystal);
    assert.equal(
      homeBefore.deuterium,
      homeAfter.deuterium + plan.totals.deuterium + plan.totals.fuel,
    );
  });
});
