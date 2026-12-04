import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  graduateNewbieProtection,
  joinUniverse,
  launchFleet,
} from "@starhold/game";
import { flushPushForTests, setPushFetchForTests } from "./push-deliver.js";
import { commitPush, dropPush, watchPush } from "./push-bridge.js";
import { resetPushStoreForTests, savePushSubscription } from "./push-store.js";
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
      endpoint: "https://push.example/defender",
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
    assert.deepEqual(calls, ["https://push.example/defender"]);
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
});
