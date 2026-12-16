import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { noteGoalMetric, type PlayerView } from "@starhold/game";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import { memoryUniverseForTests, resetMemoryUniverse } from "./store.js";

describe("claim all and daily chest routes", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    delete process.env.VERCEL;
    delete process.env.SESSION_SECRET;
  });

  async function signupAndJoin(email: string, name: string) {
    const app = createApp();
    const signup = await app.request("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "hunter2xx" }),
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
    return { app, cookie, view };
  }

  function finishTwoDailies(playerId: string): void {
    const universe = memoryUniverseForTests();
    assert.ok(universe);
    const player = universe!.players[playerId];
    assert.ok(player);
    const now = Date.now();
    noteGoalMetric(player!, "pirateWin", 3, now);
    noteGoalMetric(player!, "researchComplete", 1, now);
  }

  it("requires the owning session and claims ready rewards once", async () => {
    const owner = await signupAndJoin("claim-all@example.com", "ClaimAll");
    const other = await signupAndJoin("claim-all-other@example.com", "OtherAll");
    const playerId = owner.view.player.id;

    const missingPlayer = await owner.app.request("/api/claim-all-rewards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(missingPlayer.status, 400);
    assert.equal((await missingPlayer.json()).error, "playerId required.");

    const unsigned = await owner.app.request("/api/claim-all-rewards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId }),
    });
    assert.equal(unsigned.status, 401);
    assert.equal((await unsigned.json()).error, "Sign in required.");

    const stolen = await owner.app.request("/api/claim-all-rewards", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: other.cookie },
      body: JSON.stringify({ playerId }),
    });
    assert.equal(stolen.status, 403);
    assert.equal((await stolen.json()).error, "You do not own this player.");

    const primed = await owner.app.request(
      `/api/state?playerId=${encodeURIComponent(playerId)}`,
      { headers: { Cookie: owner.cookie } },
    );
    assert.equal(primed.status, 200);
    const shardsBefore = ((await primed.json()) as PlayerView).starshards ?? 0;
    finishTwoDailies(playerId);
    const claimed = await owner.app.request("/api/claim-all-rewards", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({ playerId }),
    });
    assert.equal(claimed.status, 200);
    const body = (await claimed.json()) as {
      claimed: string[];
      skipped: Array<{ id: string; reason: string }>;
      view: PlayerView;
    };
    assert.ok(body.claimed.includes("dailyPirateWins"));
    assert.ok(body.claimed.includes("dailyResearch"));
    assert.ok(body.claimed.includes("metalMine1"));
    assert.ok(body.claimed.includes("chest-25"));
    assert.equal(body.view.player.goals?.claimed.includes("dailyPirateWins"), true);
    assert.equal(body.view.player.goals?.dailyChestClaimed?.includes(25), true);
    assert.equal(body.view.starshards, shardsBefore + 40);
    const shards = body.view.starshards;

    const again = await owner.app.request("/api/claim-all-rewards", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({ playerId }),
    });
    assert.equal(again.status, 200);
    const repeat = (await again.json()) as {
      claimed: string[];
      view: PlayerView;
    };
    assert.deepEqual(repeat.claimed, []);
    assert.equal(repeat.view.starshards, shards);
  });

  it("rejects a chest claim without a session, for another player, and when it does not fit", async () => {
    const owner = await signupAndJoin("chest@example.com", "Chest");
    const other = await signupAndJoin("chest-other@example.com", "OtherChest");
    const playerId = owner.view.player.id;

    const missing = await owner.app.request("/api/claim-daily-chest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(missing.status, 400);

    const unsigned = await owner.app.request("/api/claim-daily-chest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId, milestone: 25 }),
    });
    assert.equal(unsigned.status, 401);

    const stolen = await owner.app.request("/api/claim-daily-chest", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: other.cookie },
      body: JSON.stringify({ playerId, milestone: 25 }),
    });
    assert.equal(stolen.status, 403);

    const noMilestone = await owner.app.request("/api/claim-daily-chest", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({ playerId }),
    });
    assert.equal(noMilestone.status, 400);

    const unknown = await owner.app.request("/api/claim-daily-chest", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({ playerId, milestone: 10 }),
    });
    assert.equal(unknown.status, 400);
    assert.equal((await unknown.json()).error, "Unknown milestone.");

    const early = await owner.app.request("/api/claim-daily-chest", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({ playerId, milestone: 25 }),
    });
    assert.equal(early.status, 400);
    assert.match((await early.json()).error, /not reached/);

    finishTwoDailies(playerId);
    const universe = memoryUniverseForTests();
    const planetId = owner.view.planet.id;
    const planet = universe!.planets[planetId]!;
    planet.resources.metal = 9_000_000;
    planet.resources.crystal = 9_000_000;
    planet.resources.deuterium = 9_000_000;
    const blocked = await owner.app.request("/api/claim-daily-chest", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({ playerId, milestone: 25 }),
    });
    assert.equal(blocked.status, 400);
    assert.match((await blocked.json()).error, /Not enough storage/);
    assert.equal(universe!.players[playerId]!.goals?.dailyChestClaimed, undefined);

    const live = memoryUniverseForTests()!.planets[planetId]!;
    live.resources.metal = 0;
    live.resources.crystal = 0;
    live.resources.deuterium = 0;
    const paid = await owner.app.request("/api/claim-daily-chest", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({ playerId, milestone: 25 }),
    });
    assert.equal(paid.status, 200);
    const after = (await paid.json()) as PlayerView;
    assert.equal(after.player.goals?.dailyChestClaimed?.includes(25), true);
    assert.ok(after.planet.resources.metal >= 1_000);

    const twice = await owner.app.request("/api/claim-daily-chest", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({ playerId, milestone: 25 }),
    });
    assert.equal(twice.status, 400);
    assert.match((await twice.json()).error, /already claimed/);
  });
});
