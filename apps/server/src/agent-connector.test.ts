import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import {
  hashAgentKey,
  memoryAgentKeyHashesForTests,
  memoryAgentLogsForTests,
  resetAgentStoreForTests,
  seedAgentLogForTests,
} from "./agent-keys.js";
import { MESSAGE_RETENTION_MS } from "@starhold/game";
import { resetMemoryUniverse, withUniverse } from "./store.js";
import {
  AGENT_KEY_FORBIDDEN_ROUTES,
  pathMatches,
} from "./agent-parity.js";
import {
  AGENT_STATE_SECTIONS,
  attachStateSections,
  detailSectionsFromView,
} from "./agent-reads.js";
import { compactStateFromView } from "./agent-tools.js";
import {
  advanceUniverse,
  createUniverse,
  energyFactor,
  galaxyViewFor,
  joinUniverse,
  launchFleet,
  playerView,
} from "@starhold/game";

async function signupJoin(app: ReturnType<typeof createApp>, email: string, name: string) {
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
  const view = (await join.json()) as {
    player: { id: string };
    planet: { id: string; coords: { galaxy: number; system: number; slot: number } };
  };
  await withUniverse((universe) => {
    const player = universe.players[view.player.id];
    if (!player) return;
    for (const id of new Set([...(player.planetIds ?? []), player.homePlanetId])) {
      const planet = universe.planets[id];
      if (planet) planet.buildings.aiConclave = 15;
    }
  });
  return { cookie, playerId: view.player.id, planet: view.planet };
}

async function mcp(
  app: ReturnType<typeof createApp>,
  key: string | null,
  method: string,
  params?: Record<string, unknown>,
  id = 1,
) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (key) headers.Authorization = `Bearer ${key}`;
  return app.request("/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
}

function toolPayload(body: { result?: { content?: Array<{ text?: string }> } }) {
  const text = body.result?.content?.[0]?.text ?? "{}";
  return JSON.parse(text) as Record<string, unknown>;
}

describe("agent connector", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    resetAgentStoreForTests();
    delete process.env.STARHOLD_E2E;
  });

  it("B7-186 MCP research pays only from the active planet and rejects a different payer", async () => {
    const app = createApp();
    const { cookie, playerId, planet } = await signupJoin(app, "b7186@example.com", "ResearchPilot");
    const colonyId = "col_b7186_mcp";
    await withUniverse((universe) => {
      const player = universe.players[playerId]!;
      const home = universe.planets[planet.id]!;
      home.buildings.researchLab = 4;
      home.resources = { metal: 50_000, crystal: 50_000, deuterium: 20_000 };
      home.lastTickAt = Date.now();
      const colony = structuredClone(home);
      colony.id = colonyId;
      colony.name = "Far Holding";
      colony.coords = { ...home.coords, slot: home.coords.slot === 15 ? 14 : home.coords.slot + 1 };
      colony.buildQueue = [];
      colony.shipQueue = [];
      colony.defenseQueue = [];
      colony.moonId = null;
      universe.planets[colonyId] = colony;
      player.planetIds.push(colonyId);
      player.activePlanetId = home.id;
      player.research.energyTech = 0;
    });
    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "bot" }),
    });
    const { key } = (await created.json()) as { key: string };
    const act = async (actions: Record<string, unknown>[]) => {
      const payload = toolPayload(
        await (await mcp(app, key, "tools/call", { name: "act", arguments: { actions } })).json(),
      ) as { results: Array<{ ok: boolean; err?: string }> };
      return payload.results;
    };
    const snapshot = async () => {
      let result = { home: 0, colony: 0, queue: 0, paidFrom: "", paidCrystal: 0, active: "" };
      await withUniverse((universe) => {
        const player = universe.players[playerId]!;
        const front = player.researchQueue[0];
        result = {
          home: universe.planets[planet.id]!.resources.crystal,
          colony: universe.planets[colonyId]!.resources.crystal,
          queue: player.researchQueue.length,
          paidFrom: front?.paidFromPlanetId ?? "",
          paidCrystal: front?.paidCost?.crystal ?? 0,
          active: player.activePlanetId,
        };
      });
      return result;
    };

    for (const field of ["planet", "planetId", "paidFromPlanetId", "researchPayFromId"]) {
      const rejected = await act([{ a: "research", id: "energyTech", [field]: colonyId }]);
      assert.equal(rejected[0]?.ok, false, field);
      assert.equal(
        rejected[0]?.err,
        "Research pays from the active planet. Select the planet before starting research.",
        field,
      );
      const unchanged = await snapshot();
      assert.equal(unchanged.queue, 0, field);
      assert.ok(unchanged.home >= 50_000 && unchanged.home < 50_001, field);
      assert.equal(unchanged.colony, 50_000, field);
    }

    const started = await act([
      { a: "selectPlanet", planet: colonyId },
      { a: "research", id: "energyTech", planet: colonyId },
    ]);
    assert.equal(started[0]?.ok, true, started[0]?.err);
    assert.equal(started[1]?.ok, true, started[1]?.err);
    const after = await snapshot();
    assert.equal(after.active, colonyId);
    assert.equal(after.queue, 1);
    assert.equal(after.paidFrom, colonyId);
    assert.ok(after.paidCrystal > 0);
    assert.ok(Math.abs(after.colony - (50_000 - after.paidCrystal)) < 1);
    assert.ok(after.home >= 50_000 && after.home < 50_001);
  });

  it("creates, lists, hashes, and revokes keys; stores no plaintext", async () => {
    const app = createApp();
    const { cookie } = await signupJoin(app, "keys@example.com", "KeyPilot");
    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "Grok Bot" }),
    });
    assert.equal(created.status, 200);
    const body = (await created.json()) as { key: string; record: { id: string; prefix: string } };
    assert.equal(body.key.startsWith("shk_"), true);
    const hashes = memoryAgentKeyHashesForTests();
    assert.equal(hashes.length, 1);
    assert.equal(hashes[0], hashAgentKey(body.key));
    assert.equal(hashes[0]?.includes(body.key), false);

    const listed = await app.request("/api/account/agent-keys", { headers: { Cookie: cookie } });
    const listBody = (await listed.json()) as { keys: Array<{ id: string; prefix: string }> };
    assert.equal(listBody.keys.length, 1);
    assert.equal(JSON.stringify(listBody).includes(body.key), false);

    const revoked = await app.request("/api/account/agent-keys/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ id: body.record.id }),
    });
    assert.equal(revoked.status, 200);
  });

  it("rejects missing, bad, and revoked keys", async () => {
    const app = createApp();
    const { cookie } = await signupJoin(app, "auth@example.com", "AuthPilot");
    const missing = await mcp(app, null, "tools/list");
    assert.equal(missing.status, 401);
    const bad = await mcp(app, "shk_not_a_real_key_value", "tools/list");
    assert.equal(bad.status, 401);

    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "bot" }),
    });
    const { key, record } = (await created.json()) as { key: string; record: { id: string } };
    const ok = await mcp(app, key, "tools/list");
    assert.equal(ok.status, 200);

    await app.request("/api/account/agent-keys/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ id: record.id }),
    });
    const revoked = await mcp(app, key, "tools/list");
    assert.equal(revoked.status, 401);
  });

  it("does not let an agent key change the password", async () => {
    const app = createApp();
    const { cookie } = await signupJoin(app, "pw@example.com", "PwPilot");
    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "bot" }),
    });
    const { key } = (await created.json()) as { key: string };
    const change = await app.request("/api/account/password", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ current: "starhold-agent", next: "starhold-other" }),
    });
    assert.equal(change.status, 403);
  });

  it("rate-limits a key at 30 calls per minute", async () => {
    const app = createApp();
    const { cookie } = await signupJoin(app, "rate@example.com", "RatePilot");
    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "bot" }),
    });
    const { key } = (await created.json()) as { key: string };
    let last = 200;
    for (let i = 0; i < 31; i++) {
      const res = await mcp(app, key, "ping", {}, i + 1);
      last = res.status;
      if (i < 30) assert.equal(res.status, 200);
    }
    assert.equal(last, 429);
  });

  it("counts every call in a JSON-RPC batch against the 30/min limit", async () => {
    const app = createApp();
    const { cookie } = await signupJoin(app, "batch@example.com", "BatchPilot");
    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "bot" }),
    });
    const { key } = (await created.json()) as { key: string };
    const batch = Array.from({ length: 31 }, (_, i) => ({
      jsonrpc: "2.0",
      id: i + 1,
      method: "ping",
      params: {},
    }));
    const res = await app.request("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(batch),
    });
    assert.equal(res.status, 429);
  });

  it("rate-limits parallel requests without losing increments", async () => {
    const app = createApp();
    const { cookie } = await signupJoin(app, "parallel@example.com", "ParaPilot");
    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "bot" }),
    });
    const { key } = (await created.json()) as { key: string };
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) => mcp(app, key, "ping", {}, i + 1)),
    );
    const ok = results.filter((res) => res.status === 200).length;
    const limited = results.filter((res) => res.status === 429).length;
    assert.equal(ok, 30);
    assert.equal(limited, 10);
  });

  it("returns compact state, since/delta, options, reports, and act results", async () => {
    const app = createApp();
    const { cookie, playerId, planet } = await signupJoin(app, "play@example.com", "PlayPilot");
    await withUniverse((universe) => {
      const body = universe.planets[planet.id]!;
      body.buildings.shipyard = 2;
      body.buildings.researchLab = 1;
      body.resources = { metal: 50_000, crystal: 50_000, deuterium: 20_000 };
      body.ships.scout = 2;
      body.ships.probe = 1;
      universe.players[playerId]!.research.energyTech = 0;
    }, { playerIds: [playerId] });

    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "bot" }),
    });
    const { key } = (await created.json()) as { key: string };

    const stateRes = await mcp(app, key, "tools/call", { name: "get_state", arguments: {} });
    assert.equal(stateRes.status, 200);
    const state = toolPayload(await stateRes.json());
    assert.equal(typeof state.etag, "string");
    assert.equal(typeof (state.r as { m: number }).m, "number");
    assert.ok(state.q);

    const deltaRes = await mcp(app, key, "tools/call", {
      name: "get_state",
      arguments: { since: state.etag },
    });
    const delta = toolPayload(await deltaRes.json());
    assert.equal(delta.unchanged, true);

    const optionsRes = await mcp(app, key, "tools/call", { name: "get_options", arguments: {} });
    const options = toolPayload(await optionsRes.json());
    assert.ok(Array.isArray(options.b));
    const timed = (options.b as Array<{ id: string; sec: number }>).find((row) => row.sec > 0);
    assert.ok(timed, "building options include a non-zero upgrade time");
    assert.equal(typeof state.msg, "number");

    const reportsRes = await mcp(app, key, "tools/call", {
      name: "get_reports",
      arguments: { kind: "battle", page: 0 },
    });
    const reports = toolPayload(await reportsRes.json());
    assert.equal(reports.kind, "battle");

    const buildOk = toolPayload(
      await (
        await mcp(app, key, "tools/call", {
          name: "act",
          arguments: { actions: [{ a: "build", id: "metalMine" }] },
        })
      ).json(),
    ) as { results: Array<{ ok: boolean }> };
    assert.equal(buildOk.results[0]?.ok, true);

    const afterBuild = toolPayload(
      await (await mcp(app, key, "tools/call", { name: "get_state", arguments: {} })).json(),
    ) as { q: { b: Array<{ qid: string }> }; etag: string };
    assert.notEqual(afterBuild.etag, state.etag);
    const qid = afterBuild.q.b[0]?.qid;
    assert.ok(qid);

    const cancelOk = toolPayload(
      await (
        await mcp(app, key, "tools/call", {
          name: "act",
          arguments: { actions: [{ a: "cancel", kind: "building", itemId: qid }] },
        })
      ).json(),
    ) as { results: Array<{ ok: boolean }> };
    assert.equal(cancelOk.results[0]?.ok, true);

    const researchOk = toolPayload(
      await (
        await mcp(app, key, "tools/call", {
          name: "act",
          arguments: { actions: [{ a: "research", id: "energyTech" }] },
        })
      ).json(),
    ) as { results: Array<{ ok: boolean; err?: string }> };
    assert.equal(researchOk.results[0]?.ok, true, researchOk.results[0]?.err);

    const shipOk = toolPayload(
      await (
        await mcp(app, key, "tools/call", {
          name: "act",
          arguments: { actions: [{ a: "ship", id: "scout", n: 1 }] },
        })
      ).json(),
    ) as { results: Array<{ ok: boolean; err?: string }> };
    assert.equal(shipOk.results[0]?.ok, true, shipOk.results[0]?.err);

    const defenseOk = toolPayload(
      await (
        await mcp(app, key, "tools/call", {
          name: "act",
          arguments: { actions: [{ a: "defense", id: "laserBattery", n: 1 }] },
        })
      ).json(),
    ) as { results: Array<{ ok: boolean; err?: string }> };
    assert.equal(defenseOk.results[0]?.ok, true, defenseOk.results[0]?.err);

    const rival = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "RivalPilot" }),
    });
    assert.equal(rival.status, 200);
    const rivalView = (await rival.json()) as {
      planet: { id: string; coords: { galaxy: number; system: number; slot: number } };
    };
    const fleetOk = toolPayload(
      await (
        await mcp(app, key, "tools/call", {
          name: "act",
          arguments: {
            actions: [
              {
                a: "fleet",
                mission: "espionage",
                ships: { probe: 1 },
                targetCoords: rivalView.planet.coords,
                targetPlanetId: rivalView.planet.id,
                originPlanetId: planet.id,
              },
            ],
          },
        })
      ).json(),
    ) as { results: Array<{ ok: boolean; err?: string }> };
    assert.equal(fleetOk.results[0]?.ok, true, fleetOk.results[0]?.err);

    const invalids = toolPayload(
      await (
        await mcp(app, key, "tools/call", {
          name: "act",
          arguments: {
            actions: [
              { a: "build", id: "notABuilding" },
              { a: "research", id: "notResearch" },
              { a: "ship", id: "notShip", n: 1 },
              { a: "defense", id: "notDefense", n: 1 },
              { a: "fleet", mission: "raid", ships: {} },
              { a: "cancel", kind: "building", itemId: "missing" },
            ],
          },
        })
      ).json(),
    ) as { results: Array<{ ok: boolean; err?: string }> };
    assert.equal(invalids.results.length, 6);
    for (const row of invalids.results) {
      assert.equal(row.ok, false);
      assert.equal(typeof row.err, "string");
    }

    const logs = memoryAgentLogsForTests();
    assert.ok(logs.some((row) => row.tool === "act" && row.playerId === playerId));
  });

  it("counts only unread alerts in get_state msg", async () => {
    const app = createApp();
    const { cookie, playerId } = await signupJoin(app, "msg@example.com", "MsgPilot");
    await withUniverse((universe) => {
      const player = universe.players[playerId]!;
      player.eventLog = [
        {
          id: "evt_unread",
          kind: "fleetReturn",
          title: "Fleet returned",
          body: "Home.",
          createdAt: Date.now(),
          readAt: null,
        },
        {
          id: "evt_read",
          kind: "fleetReturn",
          title: "Older return",
          body: "Home.",
          createdAt: Date.now() - 1000,
          readAt: Date.now(),
        },
      ];
      const ships = { scout: 0 };
      universe.reports.rpt_old = {
        id: "rpt_old",
        at: Date.now() - 5000,
        missionId: "m",
        attackerPlayerId: playerId,
        defenderPlayerId: playerId,
        attackerName: player.name,
        defenderName: player.name,
        targetCoords: { galaxy: 1, system: 1, slot: 1 },
        attackerBefore: ships as never,
        attackerAfter: ships as never,
        defenderBefore: ships as never,
        defenderAfter: ships as never,
        defensesBefore: {} as never,
        defensesAfter: {} as never,
        loot: { metal: 0, crystal: 0, deuterium: 0 },
        debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
        outcome: "draw",
        rounds: 1,
        summary: "Old report",
      };
    }, { playerIds: [playerId] });
    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "bot" }),
    });
    const { key } = (await created.json()) as { key: string };
    const state = toolPayload(
      await (await mcp(app, key, "tools/call", { name: "get_state", arguments: {} })).json(),
    );
    assert.equal(state.msg, 1);
  });

  it("prunes agent action log rows older than 14 days on write", async () => {
    const app = createApp();
    const { cookie, playerId } = await signupJoin(app, "prune@example.com", "PrunePilot");
    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "bot" }),
    });
    const { key, record } = (await created.json()) as { key: string; record: { id: string } };
    const now = Date.now();
    seedAgentLogForTests({
      id: "agl_old",
      keyId: record.id,
      playerId,
      tool: "get_state",
      action: "full",
      ok: true,
      error: null,
      createdAt: now - MESSAGE_RETENTION_MS - 1_000,
    });
    const res = await mcp(app, key, "tools/call", { name: "get_state", arguments: {} });
    assert.equal(res.status, 200);
    const logs = memoryAgentLogsForTests();
    assert.equal(logs.some((row) => row.id === "agl_old"), false);
    assert.ok(logs.some((row) => row.tool === "get_state" && row.createdAt >= now - 5_000));
  });

  it("returns 403 when an agent key hits a forbidden account route", async () => {
    const app = createApp();
    const { cookie } = await signupJoin(app, "forbid@example.com", "ForbidPilot");
    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "bot" }),
    });
    const { key } = (await created.json()) as { key: string };
    for (const route of AGENT_KEY_FORBIDDEN_ROUTES) {
      const path = route.path
        .replace(":provider", "google")
        .replace(":case", "combat")
        .replace(":shareCode", "sh_none")
        .replace(":id", "none");
      const res = await app.request(path, {
        method: route.method,
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: route.method === "GET" ? undefined : JSON.stringify({}),
      });
      assert.equal(res.status, 403, `${route.method} ${path}`);
      assert.equal(pathMatches(route.path, path), true);
    }
  });

  it("lets an agent switch planets, read detail, and keep compact since", async () => {
    const app = createApp();
    const { cookie, playerId, planet } = await signupJoin(app, "parity@example.com", "ParityPilot");
    let colonyId = "";
    await withUniverse((universe) => {
      const player = universe.players[playerId]!;
      const home = universe.planets[planet.id]!;
      // B7-227: one extra world needs Stellar Cartography 3 (1 + floor(level/3)).
      player.research.astrophysics = 3;
      home.ships.colonyShip = 1;
      home.resources = { metal: 20_000, crystal: 20_000, deuterium: 20_000 };
      const galaxy = galaxyViewFor(
        universe,
        playerId,
        home.coords.galaxy,
        home.coords.system,
      );
      const empty = galaxy.slots.find((slot) => !slot.planetId);
      const launched = launchFleet(universe, {
        playerId,
        mission: "colonize",
        ships: { colonyShip: 1 },
        targetCoords: empty!.coords,
      });
      if (!launched.ok) throw new Error(launched.error);
      advanceUniverse(universe, launched.fleet.arrivesAt);
      colonyId = player.planetIds.find((id) => id !== planet.id) ?? "";
      const colony = universe.planets[colonyId]!;
      colony.resources = { metal: 20_000, crystal: 20_000, deuterium: 5_000 };
    }, { playerIds: [playerId] });
    assert.ok(colonyId);

    const created = await app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "bot" }),
    });
    const { key } = (await created.json()) as { key: string };

    const compact = toolPayload(
      await (await mcp(app, key, "tools/call", { name: "get_state", arguments: {} })).json(),
    );
    assert.equal(typeof compact.etag, "string");
    const unchanged = toolPayload(
      await (
        await mcp(app, key, "tools/call", {
          name: "get_state",
          arguments: { since: compact.etag },
        })
      ).json(),
    );
    assert.equal(unchanged.unchanged, true);

    const detail = toolPayload(
      await (
        await mcp(app, key, "tools/call", {
          name: "get_state",
          arguments: { include: ["planets", "research", "highscores", "galaxy"] },
        })
      ).json(),
    ) as {
      planets: Array<{
        id: string;
        b: Record<string, number>;
        sh: Record<string, number>;
        pr: { m: number; c: number; d: number };
      }>;
      research: { lv: Record<string, number> };
      highscores: { points: number; rank: number | null };
      galaxy: { slots: unknown[] };
    };
    assert.equal(detail.planets.length, 2);
    assert.equal(typeof detail.highscores.points, "number");
    assert.ok(Array.isArray(detail.galaxy.slots));
    assert.equal(typeof detail.research.lv.energyTech, "number");
    const homeRow = detail.planets.find((row) => row.id === planet.id);
    const colonyRow = detail.planets.find((row) => row.id === colonyId);
    assert.ok(homeRow?.pr);
    assert.ok(colonyRow?.pr);
    assert.equal(typeof homeRow?.pr.m, "number");
    assert.equal(typeof colonyRow?.pr.m, "number");
    const stateRes = await app.request(
      `/api/state?playerId=${encodeURIComponent(playerId)}`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(stateRes.status, 200);
    const playerState = (await stateRes.json()) as {
      planet: { id: string };
      economy: { productionPerHour: { metal: number; crystal: number; deuterium: number } };
    };
    const activeRow = detail.planets.find((row) => row.id === playerState.planet.id);
    assert.deepEqual(activeRow?.pr, {
      m: Math.floor(playerState.economy.productionPerHour.metal),
      c: Math.floor(playerState.economy.productionPerHour.crystal),
      d: Math.floor(playerState.economy.productionPerHour.deuterium),
    });

    const switched = toolPayload(
      await (
        await mcp(app, key, "tools/call", {
          name: "act",
          arguments: { actions: [{ a: "selectPlanet", planet: colonyId }] },
        })
      ).json(),
    ) as { results: Array<{ ok: boolean; err?: string }> };
    assert.equal(switched.results[0]?.ok, true, switched.results[0]?.err);

    const built = toolPayload(
      await (
        await mcp(app, key, "tools/call", {
          name: "act",
          arguments: { actions: [{ a: "build", id: "solarPlant", planet: colonyId }] },
        })
      ).json(),
    ) as { results: Array<{ ok: boolean; err?: string }> };
    assert.equal(built.results[0]?.ok, true, built.results[0]?.err);

    const universe = toolPayload(
      await (
        await mcp(app, key, "tools/call", {
          name: "get_view",
          arguments: { section: "universe" },
        })
      ).json(),
    ) as { players: unknown[] };
    assert.ok(universe.players.length >= 1);
  });

  it("measures opt-in sections against separate detail tools on a 4-planet save", async () => {
    const universe = createUniverse("Measure Drift", 8);
    const joined = joinUniverse(universe, "MeasurePilot", 50_000_000);
    const player = universe.players[joined.player.id]!;
    // B7-227: home + 3 colonies needs cap 4, which is Stellar Cartography 9.
    player.research.astrophysics = 9;
    const home = universe.planets[joined.planet.id]!;
    home.ships.colonyShip = 3;
    home.resources = { metal: 50_000, crystal: 50_000, deuterium: 50_000 };
    for (let i = 0; i < 3; i++) {
      const galaxy = galaxyViewFor(
        universe,
        player.id,
        home.coords.galaxy,
        home.coords.system,
      );
      const empty = galaxy.slots.find((slot) => !slot.planetId);
      assert.ok(empty);
      const launched = launchFleet(universe, {
        playerId: player.id,
        mission: "colonize",
        ships: { colonyShip: 1 },
        targetCoords: empty!.coords,
      });
      assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
      if (!launched.ok) return;
      advanceUniverse(universe, launched.fleet.arrivesAt);
    }
    assert.equal(player.planetIds.length, 4);
    const view = playerView(universe, player.id);
    const compact = compactStateFromView(view);
    const sections = attachStateSections(compact, universe, player.id, [
      ...AGENT_STATE_SECTIONS,
    ]);
    const tools: Record<string, unknown> = {};
    for (const section of AGENT_STATE_SECTIONS) {
      tools[`get_${section}`] = detailSectionsFromView(universe, player.id, [section]);
    }
    const compactBytes = Buffer.byteLength(JSON.stringify(compact));
    const sectionsBytes = Buffer.byteLength(JSON.stringify(sections));
    const toolsBytes = Buffer.byteLength(JSON.stringify(tools));
    assert.ok(compactBytes < sectionsBytes);
    assert.ok(compactBytes < toolsBytes);
    assert.equal(energyFactor(universe.planets[player.planetIds[1]!]!), 1);
    console.log(
      JSON.stringify({ compactBytes, sectionsBytes, toolsBytes, planets: 4 }),
    );
  });
});

describe("AI Conclave connector gate", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    resetAgentStoreForTests();
    delete process.env.STARHOLD_E2E;
  });

  async function joinLocked(email: string, name: string) {
    const app = createApp();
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
    const view = (await join.json()) as { player: { id: string } };
    return { app, cookie, playerId: view.player.id };
  }

  async function setConclave(playerId: string, level: number | undefined): Promise<void> {
    await withUniverse((universe) => {
      const player = universe.players[playerId];
      if (!player) throw new Error("missing player");
      for (const id of new Set([...(player.planetIds ?? []), player.homePlanetId])) {
        const planet = universe.planets[id];
        if (!planet) continue;
        if (level == null) delete planet.buildings.aiConclave;
        else planet.buildings.aiConclave = level;
      }
    });
  }

  async function giveOwnedMini(playerId: string, level: number): Promise<void> {
    await withUniverse((universe) => {
      const player = universe.players[playerId];
      if (!player) throw new Error("missing player");
      const miniId = (universe.miniPlanetIds ?? []).find((id) => universe.planets[id]);
      if (!miniId) throw new Error("seeded mini missing");
      const mini = universe.planets[miniId]!;
      mini.ownerPlayerId = playerId;
      if (!player.planetIds.includes(mini.id)) player.planetIds.push(mini.id);
      mini.buildings.aiConclave = level;
    });
  }

  async function postKey(
    app: ReturnType<typeof createApp>,
    cookie: string,
    extra: Record<string, unknown> = {},
  ) {
    return app.request("/api/account/agent-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ label: "bot", ...extra }),
    });
  }

  it("refuses a new key below AI Conclave 15 and reports available false", async () => {
    const { app, cookie, playerId } = await joinLocked("locked@example.com", "Locked");
    await setConclave(playerId, undefined);
    const before = memoryAgentKeyHashesForTests().length;
    const created = await postKey(app, cookie, { aiConclave: 15, enable: true, level: 15 });
    assert.equal(created.status, 403);
    const body = (await created.json()) as { error: string };
    assert.equal(body.error, "Agent keys are not available.");
    assert.doesNotMatch(body.error, /conclave/i);
    assert.doesNotMatch(body.error, /unlock/i);
    assert.doesNotMatch(body.error, /level/i);
    assert.equal(memoryAgentKeyHashesForTests().length, before);
    const listed = await app.request("/api/account/agent-keys", { headers: { Cookie: cookie } });
    const list = (await listed.json()) as { keys: unknown[]; available: boolean };
    assert.equal(list.available, false);
    assert.equal(list.keys.length, 0);
  });

  it("lets a commander at AI Conclave 15 create and list a key", async () => {
    const { app, cookie, playerId } = await joinLocked("open@example.com", "Open");
    await setConclave(playerId, 15);
    const created = await postKey(app, cookie);
    assert.equal(created.status, 200);
    const listed = await app.request("/api/account/agent-keys", { headers: { Cookie: cookie } });
    const list = (await listed.json()) as { keys: unknown[]; available: boolean };
    assert.equal(list.available, true);
    assert.equal(list.keys.length, 1);
  });

  it("unlocks the connector from a mini planet at level 15", async () => {
    const { app, cookie, playerId } = await joinLocked("mini@example.com", "Mini");
    await setConclave(playerId, 0);
    await giveOwnedMini(playerId, 15);
    const created = await postKey(app, cookie);
    assert.equal(created.status, 200);
  });

  it("stays locked when every owned body is AI Conclave 14", async () => {
    const { app, cookie, playerId } = await joinLocked("fourteen@example.com", "Fourteen");
    await setConclave(playerId, 14);
    await giveOwnedMini(playerId, 14);
    const created = await postKey(app, cookie);
    assert.equal(created.status, 403);
    const listed = await app.request("/api/account/agent-keys", { headers: { Cookie: cookie } });
    const list = (await listed.json()) as { available: boolean };
    assert.equal(list.available, false);
  });

  it("keeps a key minted before the unlock working on /mcp and revocable while locked", async () => {
    const { app, cookie, playerId } = await joinLocked("prior@example.com", "Prior");
    await setConclave(playerId, 15);
    const created = await postKey(app, cookie);
    assert.equal(created.status, 200);
    const { key, record } = (await created.json()) as { key: string; record: { id: string } };
    await setConclave(playerId, undefined);
    const listed = await app.request("/api/account/agent-keys", { headers: { Cookie: cookie } });
    const list = (await listed.json()) as { keys: Array<{ id: string }>; available: boolean };
    assert.equal(list.available, false);
    assert.equal(list.keys.some((row) => row.id === record.id), true);
    const mcpRes = await mcp(app, key, "tools/list");
    assert.equal(mcpRes.status, 200);
    const revoked = await app.request("/api/account/agent-keys/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ id: record.id }),
    });
    assert.equal(revoked.status, 200);
    const again = await postKey(app, cookie);
    assert.equal(again.status, 403);
    assert.equal(memoryAgentKeyHashesForTests().length, 1);
  });
  async function withOpenPlayers<T>(value: string | undefined, run: () => Promise<T>): Promise<T> {
    const saved = process.env.STARHOLD_CONNECTOR_OPEN_PLAYERS;
    if (value === undefined) delete process.env.STARHOLD_CONNECTOR_OPEN_PLAYERS;
    else process.env.STARHOLD_CONNECTOR_OPEN_PLAYERS = value;
    try {
      return await run();
    } finally {
      if (saved === undefined) delete process.env.STARHOLD_CONNECTOR_OPEN_PLAYERS;
      else process.env.STARHOLD_CONNECTOR_OPEN_PLAYERS = saved;
    }
  }

  it("keeps a player below AI Conclave 15 locked when the open-players switch is unset", async () => {
    const { app, cookie, playerId } = await joinLocked("switch-unset@example.com", "SwitchUnset");
    await setConclave(playerId, 0);
    await withOpenPlayers(undefined, async () => {
      const created = await postKey(app, cookie);
      assert.equal(created.status, 403);
      const body = (await created.json()) as { error: string };
      assert.equal(body.error, "Agent keys are not available.");
      const listed = await app.request("/api/account/agent-keys", { headers: { Cookie: cookie } });
      const list = (await listed.json()) as { available: boolean };
      assert.equal(list.available, false);
    });
  });

  it("lets a listed player below AI Conclave 15 create a key", async () => {
    const { app, cookie, playerId } = await joinLocked("switch-listed@example.com", "SwitchListed");
    await setConclave(playerId, 0);
    await withOpenPlayers(playerId, async () => {
      const listed = await app.request("/api/account/agent-keys", { headers: { Cookie: cookie } });
      const list = (await listed.json()) as { available: boolean };
      assert.equal(list.available, true);
      const created = await postKey(app, cookie);
      assert.equal(created.status, 200);
    });
  });

  it("keeps an unlisted player locked with the same refusal when other players are listed", async () => {
    const { app, cookie, playerId } = await joinLocked("switch-unlisted@example.com", "SwitchUnlisted");
    await setConclave(playerId, 0);
    await withOpenPlayers("someone-else," + playerId + "-suffix,prefix-" + playerId, async () => {
      const created = await postKey(app, cookie);
      assert.equal(created.status, 403);
      const body = (await created.json()) as { error: string };
      assert.equal(body.error, "Agent keys are not available.");
      assert.doesNotMatch(body.error, /conclave|unlock|level|switch|open/i);
      const listed = await app.request("/api/account/agent-keys", { headers: { Cookie: cookie } });
      const list = (await listed.json()) as { keys: unknown[]; available: boolean };
      assert.equal(list.available, false);
      assert.equal(list.keys.length, 0);
    });
  });

  it("ignores whitespace and empty entries in the open-players switch", async () => {
    const { app, cookie, playerId } = await joinLocked("switch-space@example.com", "SwitchSpace");
    await setConclave(playerId, 0);
    await withOpenPlayers(" other ,  " + playerId + " , , ", async () => {
      const created = await postKey(app, cookie);
      assert.equal(created.status, 200);
    });
    await withOpenPlayers("  , ,", async () => {
      const listed = await app.request("/api/account/agent-keys", { headers: { Cookie: cookie } });
      const list = (await listed.json()) as { available: boolean };
      assert.equal(list.available, false);
      const again = await postKey(app, cookie);
      assert.equal(again.status, 403);
    });
  });

});
