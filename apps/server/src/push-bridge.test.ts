import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  graduateNewbieProtection,
  joinUniverse,
  launchFleet,
  PUSH_SENDS_PER_INVOCATION,
} from "@starhold/game";
import { flushPushForTests, setPushFetchForTests, type PushFetch } from "./push-deliver.js";
import { commitPush, dropPush, watchPush } from "./push-bridge.js";
import { listPushSubscriptions, resetPushStoreForTests, savePushSubscription } from "./push-store.js";
import { resetVapidCacheForTests } from "./push-vapid.js";
import { resetMemoryUniverse, withUniverse } from "./store.js";

describe("B7-87 push commit", () => {
  afterEach(() => {
    setPushFetchForTests(null);
    resetPushStoreForTests();
    resetVapidCacheForTests();
    resetMemoryUniverse();
    delete process.env.VAPID_PRIVATE_JWK;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_SUBJECT;
  });

  it("B7-87 sends only after the universe save commits", async () => {
    resetMemoryUniverse();
    resetPushStoreForTests();
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
    const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const x = Buffer.from(publicJwk.x ?? "", "base64url");
    const y = Buffer.from(publicJwk.y ?? "", "base64url");
    process.env.VAPID_PRIVATE_JWK = JSON.stringify(privateJwk);
    process.env.VAPID_PUBLIC_KEY = Buffer.concat([Buffer.from([0x04]), x, y]).toString("base64url");
    const calls: string[] = [];
    setPushFetchForTests(async (url) => {
      calls.push(url);
      return { status: 201 };
    });
    const ready = await withUniverse((universe) => {
      const now = 50_000_000;
      const attacker = joinUniverse(universe, "Raider", now);
      const defender = joinUniverse(universe, "Victim", now + 1);
      graduateNewbieProtection(universe, universe.players[attacker.player.id]!);
      graduateNewbieProtection(universe, universe.players[defender.player.id]!);
      const origin = universe.planets[attacker.planet.id]!;
      origin.ships.scout = 4;
      origin.resources.deuterium = 50_000;
      return { attackerId: attacker.player.id, defenderId: defender.player.id, planetId: defender.planet.id, now };
    });
    assert.deepEqual(calls, []);
    await savePushSubscription(undefined, {
      endpoint: "https://fcm.googleapis.com/wp/defender",
      playerId: ready.defenderId,
      p256dh: "p256dhkey",
      auth: "authkey12",
      createdAt: 1,
      lastSuccessAt: null,
      failureCount: 0,
    });
    await withUniverse((universe) => {
      const launched = launchFleet(
        universe,
        ready.attackerId,
        ready.planetId,
        "raid",
        { scout: 1 },
        ready.now,
      );
      assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
    });
    await flushPushForTests();
    assert.deepEqual(calls, ["https://fcm.googleapis.com/wp/defender"]);
    calls.length = 0;
    await withUniverse((universe) => universe.players[ready.attackerId]?.name);
    await flushPushForTests();
    assert.deepEqual(calls, []);
  });

  it("B7-87 drops a baseline that was not saved", () => {
    let sent = false;
    setPushFetchForTests(async () => {
      sent = true;
      return { status: 201 };
    });
    const universe = { fleets: {}, players: {}, planets: {}, reports: {} } as Parameters<typeof watchPush>[0];
    watchPush(universe);
    dropPush(universe);
    commitPush(universe, 1);
    assert.equal(sent, false);
  });

  it("B7-87 a later commit sends the capped tickle once", async () => {
    const calls: string[] = [];
    await armPush(async (url) => {
      calls.push(url);
      return { status: 201 };
    });
    const total = PUSH_SENDS_PER_INVOCATION + 1;
    const ready = await withUniverse((universe) => {
      const now = 80_000_000;
      const pairs = [];
      for (let i = 0; i < total; i += 1) {
        const attacker = joinUniverse(universe, `Raider ${i}`, now + i);
        const defender = joinUniverse(universe, `Victim ${i}`, now + 1_000 + i);
        graduateNewbieProtection(universe, universe.players[attacker.player.id]!);
        graduateNewbieProtection(universe, universe.players[defender.player.id]!);
        const origin = universe.planets[attacker.planet.id]!;
        origin.ships.scout = 2;
        origin.resources.deuterium = 50_000;
        pairs.push({
          attackerId: attacker.player.id,
          planetId: defender.planet.id,
          endpoint: `https://fcm.googleapis.com/wp/v${i}`,
          defenderId: defender.player.id,
        });
      }
      return { pairs, now };
    });
    await flushPushForTests();
    for (const pair of ready.pairs) await subscribe(pair.defenderId, pair.endpoint);
    await withUniverse((universe) => {
      for (const pair of ready.pairs) {
        const launched = launchFleet(universe, pair.attackerId, pair.planetId, "raid", { scout: 1 }, ready.now);
        assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
      }
    });
    await flushPushForTests();
    assert.equal(calls.length, PUSH_SENDS_PER_INVOCATION);
    calls.length = 0;
    await withUniverse((universe) => universe.players[ready.pairs[0]!.attackerId]?.name);
    await flushPushForTests();
    assert.equal(calls.length, 1);
    calls.length = 0;
    await withUniverse((universe) => universe.players[ready.pairs[0]!.attackerId]?.name);
    await flushPushForTests();
    assert.equal(calls.length, 0);
  });

  it("B7-87 retries a failed tickle on a later commit and drops a gone subscription", async () => {
    const calls: string[] = [];
    let mode: "fail" | "ok" = "fail";
    await armPush(async (url) => {
      calls.push(url);
      if (mode === "ok") return { status: 201 };
      if (url.endsWith("/gone")) return { status: 404 };
      if (url.endsWith("/expired")) return { status: 410 };
      return { status: 500 };
    });
    const ready = await withUniverse((universe) => {
      const now = 90_000_000;
      const pairs = [];
      for (const [i, endpoint] of ["https://fcm.googleapis.com/wp/gone", "https://fcm.googleapis.com/wp/expired", "https://fcm.googleapis.com/wp/down"].entries()) {
        const attacker = joinUniverse(universe, `Hit ${i}`, now + i);
        const defender = joinUniverse(universe, `Home ${i}`, now + 50 + i);
        graduateNewbieProtection(universe, universe.players[attacker.player.id]!);
        graduateNewbieProtection(universe, universe.players[defender.player.id]!);
        const origin = universe.planets[attacker.planet.id]!;
        origin.ships.scout = 2;
        origin.resources.deuterium = 50_000;
        pairs.push({ attackerId: attacker.player.id, defenderId: defender.player.id, planetId: defender.planet.id, endpoint });
      }
      return { pairs, now };
    });
    await flushPushForTests();
    for (const pair of ready.pairs) await subscribe(pair.defenderId, pair.endpoint);
    await withUniverse((universe) => {
      for (const pair of ready.pairs) {
        const launched = launchFleet(universe, pair.attackerId, pair.planetId, "raid", { scout: 1 }, ready.now);
        assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
      }
    });
    await flushPushForTests();
    const left = await listPushSubscriptions(undefined, ready.pairs[2]!.defenderId);
    assert.deepEqual(left.map((row) => row.endpoint), ["https://fcm.googleapis.com/wp/down"]);
    assert.equal(left[0]?.failureCount, 1);
    assert.equal((await listPushSubscriptions(undefined, ready.pairs[0]!.defenderId)).length, 0);
    assert.equal((await listPushSubscriptions(undefined, ready.pairs[1]!.defenderId)).length, 0);
    calls.length = 0;
    mode = "ok";
    await withUniverse((universe) => universe.players[ready.pairs[0]!.attackerId]?.name);
    await flushPushForTests();
    assert.deepEqual(calls, ["https://fcm.googleapis.com/wp/down"]);
    calls.length = 0;
    await withUniverse((universe) => universe.players[ready.pairs[0]!.attackerId]?.name);
    await flushPushForTests();
    assert.deepEqual(calls, []);
  });
});

async function armPush(fetchImpl: PushFetch): Promise<void> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const x = Buffer.from(publicJwk.x ?? "", "base64url");
  const y = Buffer.from(publicJwk.y ?? "", "base64url");
  process.env.VAPID_PRIVATE_JWK = JSON.stringify(privateJwk);
  process.env.VAPID_PUBLIC_KEY = Buffer.concat([Buffer.from([0x04]), x, y]).toString("base64url");
  setPushFetchForTests(fetchImpl);
}

async function subscribe(playerId: string, endpoint: string): Promise<void> {
  const saved = await savePushSubscription(undefined, {
    endpoint,
    playerId,
    p256dh: "p256dhkey",
    auth: "authkey12",
    createdAt: 1,
    lastSuccessAt: null,
    failureCount: 0,
  });
  assert.equal(saved.ok, true);
}
