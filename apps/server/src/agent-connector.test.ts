import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import {
  hashAgentKey,
  memoryAgentKeyHashesForTests,
  memoryAgentLogsForTests,
  resetAgentStoreForTests,
} from "./agent-keys.js";
import { resetMemoryUniverse, withUniverse } from "./store.js";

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
    assert.equal(change.status, 401);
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
});
