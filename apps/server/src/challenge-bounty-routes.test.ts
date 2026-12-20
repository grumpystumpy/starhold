import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { utcDayKey, utcWeekKey } from "@starhold/game";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import { memoryUniverseForTests, resetMemoryUniverse } from "./store.js";

describe("alliance challenge and bounty claim routes", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    delete process.env.VERCEL;
    delete process.env.SESSION_SECRET;
  });

  async function join(name: string): Promise<string> {
    const app = createApp();
    const res = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { player: { id: string } };
    return body.player.id;
  }

  function quiet() {
    const universe = memoryUniverseForTests();
    assert.ok(universe);
    universe.skipNpcRaids = true;
    universe.skipPirateTopUp = true;
  }

  it("rejects a missing body and a second claim, including after leave and rejoin", async () => {
    const app = createApp();
    const missing = await app.request("/api/alliance/challenge/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(missing.status, 400);

    const founderId = await join("RouteFounder");
    const wingId = await join("RouteWing");
    quiet();
    const created = await app.request("/api/alliance/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: founderId,
        name: "Route Guard",
        tag: "rg",
      }),
    });
    assert.equal(created.status, 200);
    const createdBody = (await created.json()) as {
      alliance: { id: string };
      player: { starshards?: number };
    };
    const joined = await app.request("/api/alliance/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: wingId, allianceId: createdBody.alliance.id }),
    });
    assert.equal(joined.status, 200);

    const universe = memoryUniverseForTests();
    assert.ok(universe);
    quiet();
    const now = Date.now();
    const alliance = universe.alliances?.[createdBody.alliance.id];
    assert.ok(alliance);
    alliance.weeklyChallenge = {
      weekKey: utcWeekKey(now),
      kind: "expeditions",
      target: 1,
      progress: 1,
      contributions: { [wingId]: 1 },
      claimedBy: {},
      memberCountAtOpen: 2,
    };
    const before = universe.players[wingId]?.starshards ?? 0;
    const early = await app.request("/api/alliance/challenge/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: founderId }),
    });
    assert.equal(early.status, 400);

    const claimed = await app.request("/api/alliance/challenge/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: wingId }),
    });
    assert.equal(claimed.status, 200);
    const claimedBody = (await claimed.json()) as {
      player: { starshards?: number };
      alliance: { weeklyChallenge?: { claimed: boolean } };
    };
    assert.equal(claimedBody.alliance.weeklyChallenge?.claimed, true);
    assert.ok((claimedBody.player.starshards ?? 0) > before);

    const duplicate = await app.request("/api/alliance/challenge/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: wingId }),
    });
    assert.equal(duplicate.status, 400);
    const shards = memoryUniverseForTests()?.players[wingId]?.starshards ?? 0;

    const left = await app.request("/api/alliance/leave", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: wingId }),
    });
    assert.equal(left.status, 200);
    const back = await app.request("/api/alliance/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: wingId, allianceId: createdBody.alliance.id }),
    });
    assert.equal(back.status, 200);
    const farmed = await app.request("/api/alliance/challenge/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: wingId }),
    });
    assert.equal(farmed.status, 400);
    assert.equal(memoryUniverseForTests()?.players[wingId]?.starshards ?? 0, shards);
  });

  it("pays a cleared bounty once and refuses a rolled-off day", async () => {
    const app = createApp();
    const bad = await app.request("/api/bounty/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: "missing" }),
    });
    assert.equal(bad.status, 400);

    const playerId = await join("BountyRoute");
    const universe = memoryUniverseForTests();
    assert.ok(universe);
    quiet();
    const now = Date.now();
    const player = universe.players[playerId]!;
    const before = player.starshards ?? 0;
    player.bountyBoard = {
      dayKey: utcDayKey(now),
      slots: [
        {
          slot: 0,
          kind: "pirate",
          baseId: "pirate-test",
          name: "Test Raiders",
          coords: { galaxy: 1, system: 1, slot: 4 },
          tier: 1,
          threat: "low",
          bonus: { starshards: 20, metal: 100, crystal: 40, deuterium: 10 },
        },
      ],
      completed: { "0": now },
      claimed: {},
    };
    const claimed = await app.request("/api/bounty/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId, slot: 0 }),
    });
    assert.equal(claimed.status, 200);
    const body = (await claimed.json()) as {
      player: { starshards?: number };
      bountyBoard?: { slots: Array<{ claimed: boolean }> };
    };
    assert.equal(body.bountyBoard?.slots[0]?.claimed, true);
    assert.equal((body.player.starshards ?? 0) - before, 20);
    const shards = body.player.starshards ?? 0;

    const duplicate = await app.request("/api/bounty/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId, slot: 0 }),
    });
    assert.equal(duplicate.status, 400);
    assert.equal(memoryUniverseForTests()?.players[playerId]?.starshards ?? 0, shards);

    const live = memoryUniverseForTests()!;
    live.players[playerId]!.bountyBoard = {
      dayKey: "2000-01-01",
      slots: [
        {
          slot: 0,
          kind: "pirate",
          baseId: "old",
          name: "Old",
          coords: { galaxy: 1, system: 1, slot: 4 },
          tier: 1,
          threat: "low",
          bonus: { starshards: 99, metal: 1, crystal: 1, deuterium: 1 },
        },
      ],
      completed: { "0": now },
      claimed: {},
    };
    const rolled = await app.request("/api/bounty/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId, slot: 0 }),
    });
    assert.equal(rolled.status, 400);
    assert.equal(memoryUniverseForTests()?.players[playerId]?.starshards ?? 0, shards);
    assert.notEqual(
      memoryUniverseForTests()?.players[playerId]?.bountyBoard?.dayKey,
      "2000-01-01",
    );
  });
});
