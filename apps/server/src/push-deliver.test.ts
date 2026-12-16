import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { PUSH_SENDS_PER_INVOCATION, type PushIntent } from "@starhold/game";
import { deliverPushIntents, type PushFetch } from "./push-deliver.js";
import {
  insertPushOutbox,
  listPendingPush,
  listPushSubscriptions,
  outboxFromIntent,
  resetPushStoreForTests,
  savePushSubscription,
} from "./push-store.js";
import { resetVapidCacheForTests, type VapidMaterial } from "./push-vapid.js";

function intent(playerId: string, n: number): PushIntent {
  return {
    dedupeKey: `${playerId}:hostile-inbound:flt-${n}`,
    playerId,
    kind: "hostile-inbound",
    title: "Hostile fleet inbound",
    body: "Home. Arrives 2026-12-04 05:00 UTC.",
    ttlSec: 120,
    urgency: "high",
    topic: `flt-${n}`,
  };
}

async function testMaterial(): Promise<VapidMaterial & { publicJwk: JsonWebKey }> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const x = Buffer.from(publicJwk.x ?? "", "base64url");
  const y = Buffer.from(publicJwk.y ?? "", "base64url");
  const publicKey = Buffer.concat([Buffer.from([0x04]), x, y]).toString("base64url");
  return { privateJwk, publicKey, publicJwk, subject: "mailto:push@example.com" };
}

async function verifyAuth(authorization: string, audience: string, publicJwk: JsonWebKey): Promise<void> {
  const match = /^vapid t=([^,]+), k=(.+)$/.exec(authorization);
  assert.ok(match);
  const token = match[1] ?? "";
  const [h, p, s] = token.split(".");
  assert.equal(Boolean(h && p && s), true);
  const claims = JSON.parse(Buffer.from(p!, "base64url").toString("utf8")) as { aud?: string; exp?: number; sub?: string };
  assert.equal(claims.aud, audience);
  assert.equal(claims.sub, "mailto:push@example.com");
  assert.equal(typeof claims.exp, "number");
  const key = await crypto.subtle.importKey(
    "jwk",
    publicJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    Buffer.from(s!, "base64url"),
    new TextEncoder().encode(`${h}.${p}`),
  );
  assert.equal(ok, true);
}

describe("B7-87 push sender", () => {
  beforeEach(() => {
    resetPushStoreForTests();
    resetVapidCacheForTests();
    delete process.env.VAPID_PRIVATE_JWK;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_SUBJECT;
  });

  it("B7-87 sends a tickle with TTL, Urgency, Topic, and a verifiable VAPID JWT", async () => {
    const material = await testMaterial();
    await savePushSubscription(undefined, {
      endpoint: "https://fcm.googleapis.com/wp/device",
      playerId: "p1",
      p256dh: "p256dhkey",
      auth: "authkey12",
      createdAt: 1,
      lastSuccessAt: null,
      failureCount: 0,
    });
    const calls: Array<{ url: string; init: { method: string; headers: Record<string, string> } }> = [];
    const fetchImpl: PushFetch = async (url, init) => {
      calls.push({ url, init });
      return { status: 201 };
    };
    const result = await deliverPushIntents([intent("p1", 1)], { fetchImpl, now: 5_000, material });
    assert.equal(result.sent, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://fcm.googleapis.com/wp/device");
    assert.equal(calls[0]?.init.method, "POST");
    assert.equal(calls[0]?.init.headers.TTL, "120");
    assert.equal(calls[0]?.init.headers.Urgency, "high");
    assert.equal(calls[0]?.init.headers.Topic, "flt-1");
    assert.equal(calls[0]?.init.headers["Content-Length"], "0");
    await verifyAuth(calls[0]?.init.headers.Authorization ?? "", "https://fcm.googleapis.com", material.publicJwk);
    const again = await deliverPushIntents([intent("p1", 1)], { fetchImpl, now: 6_000, material });
    assert.equal(again.sent, 0);
    assert.equal(calls.length, 1);
  });

  it("B7-87 deletes a subscription on 404 and 410 and does not throw on other errors", async () => {
    const material = await testMaterial();
    for (const [endpoint, status] of [
      ["https://fcm.googleapis.com/wp/gone", 404],
      ["https://fcm.googleapis.com/wp/expired", 410],
      ["https://fcm.googleapis.com/wp/down", 500],
    ] as const) {
      await savePushSubscription(undefined, {
        endpoint,
        playerId: "p1",
        p256dh: "p256dhkey",
        auth: "authkey12",
        createdAt: 1,
        lastSuccessAt: null,
        failureCount: 0,
      });
      const result = await deliverPushIntents([intent("p1", endpoint.length)], {
        now: 5_000,
        material,
        fetchImpl: async () => ({ status }),
      });
      assert.equal(result.sent, 0);
    }
    const left = await listPushSubscriptions(undefined, "p1");
    assert.deepEqual(left.map((row) => row.endpoint), ["https://fcm.googleapis.com/wp/down"]);
    // gone and down share a dedupe key. Coalesce sends one tickle, so one failure is recorded.
    assert.equal(left[0]?.failureCount, 1);
    const retried = await deliverPushIntents([], {
      now: 5_000,
      material,
      fetchImpl: async () => ({ status: 500 }),
    });
    assert.equal(retried.sent, 0);
    const afterRetry = await listPushSubscriptions(undefined, "p1");
    assert.equal(afterRetry[0]?.failureCount, 2);
    const recovered = await deliverPushIntents([], {
      now: 6_000,
      material,
      fetchImpl: async () => ({ status: 201 }),
    });
    assert.equal(recovered.sent, 1);
    const done = await deliverPushIntents([], {
      now: 7_000,
      material,
      fetchImpl: async () => ({ status: 201 }),
    });
    assert.equal(done.sent, 0);
    const thrown = await deliverPushIntents([intent("p1", 9)], {
      now: 5_000,
      material,
      fetchImpl: async () => {
        throw new Error("network");
      },
    });
    assert.equal(thrown.sent, 0);
  });

  it("B7-87 caps one invocation and finishes the rest on the next", async () => {
    const material = await testMaterial();
    const total = PUSH_SENDS_PER_INVOCATION + 1;
    const intents = [];
    for (let i = 0; i < total; i += 1) {
      const playerId = `p${i}`;
      await savePushSubscription(undefined, {
        endpoint: `https://fcm.googleapis.com/wp/d${i}`,
        playerId,
        p256dh: "p256dhkey",
        auth: "authkey12",
        createdAt: 1,
        lastSuccessAt: null,
        failureCount: 0,
      });
      intents.push(intent(playerId, i));
    }
    let sent = 0;
    const fetchImpl: PushFetch = async () => {
      sent += 1;
      return { status: 201 };
    };
    const first = await deliverPushIntents(intents, { fetchImpl, now: 5_000, material });
    assert.equal(first.sent, PUSH_SENDS_PER_INVOCATION);
    assert.equal(sent, PUSH_SENDS_PER_INVOCATION);
    const second = await deliverPushIntents(intents, { fetchImpl, now: 6_000, material });
    assert.equal(second.sent, 1);
    const third = await deliverPushIntents(intents, { fetchImpl, now: 7_000, material });
    assert.equal(third.sent, 0);
    assert.equal(sent, total);
  });

  it("B7-87 does nothing when the signing key is missing", async () => {
    let called = 0;
    const result = await deliverPushIntents([intent("p1", 1)], {
      now: 1,
      material: null,
      fetchImpl: async () => {
        called += 1;
        return { status: 201 };
      },
    });
    assert.equal(result.sent, 0);
    assert.equal(called, 0);
  });

  it("B7-87 does not send an alert past its TTL", async () => {
    const material = await testMaterial();
    await savePushSubscription(undefined, {
      endpoint: "https://fcm.googleapis.com/wp/late",
      playerId: "p1",
      p256dh: "p256dhkey",
      auth: "authkey12",
      createdAt: 1,
      lastSuccessAt: null,
      failureCount: 0,
    });
    const stale = intent("p1", 4);
    await insertPushOutbox(undefined, { ...outboxFromIntent(stale, 1_000), ttlSec: 30, createdAt: 1_000 });
    let calls = 0;
    const result = await deliverPushIntents([stale], {
      now: 1_000 + 31_000,
      material,
      fetchImpl: async () => {
        calls += 1;
        return { status: 201 };
      },
    });
    assert.equal(result.sent, 0);
    assert.equal(calls, 0);
  });

  it("B7-87 pending returns the newest unexpired alerts first", async () => {
    const now = 1_000_000;
    const playerId = "p1";
    await insertPushOutbox(undefined, {
      ...outboxFromIntent(intent(playerId, 0), now - 500_000),
      dedupeKey: "expired",
      ttlSec: 30,
      createdAt: now - 500_000,
    });
    for (let i = 0; i < 12; i += 1) {
      await insertPushOutbox(undefined, {
        ...outboxFromIntent(intent(playerId, i + 1), now - (12 - i) * 1_000),
        dedupeKey: `k${i}`,
        ttlSec: 3600,
        createdAt: now - (12 - i) * 1_000,
      });
    }
    const rows = await listPendingPush(undefined, playerId, now);
    assert.equal(rows.length, 10);
    assert.equal(rows[0]?.dedupeKey, "k11");
    assert.equal(rows.some((row) => row.dedupeKey === "k0"), false);
    assert.equal(rows.some((row) => row.dedupeKey === "expired"), false);
    for (let i = 1; i < rows.length; i += 1) {
      assert.ok(rows[i - 1]!.createdAt >= rows[i]!.createdAt);
    }
    const source = readFileSync(fileURLToPath(new URL("./push-store.ts", import.meta.url)), "utf8");
    const query = source.slice(source.indexOf("FROM push_alert_outbox"));
    assert.match(query, /ttl_sec \* 1000/);
    assert.match(query, /ORDER BY created_at DESC/);
  });

  it("B7-87 one tickle per device for 1, 2, and 3 queued alerts", async () => {
    const material = await testMaterial();
    const endpoint = "https://fcm.googleapis.com/wp/coalesce";
    await savePushSubscription(undefined, {
      endpoint,
      playerId: "p1",
      p256dh: "p256dhkey",
      auth: "authkey12",
      createdAt: 1,
      lastSuccessAt: null,
      failureCount: 0,
    });
    const other = "https://updates.push.services.mozilla.com/wpush/v2/other";
    await savePushSubscription(undefined, {
      endpoint: other,
      playerId: "p2",
      p256dh: "p256dhkey",
      auth: "authkey12",
      createdAt: 1,
      lastSuccessAt: null,
      failureCount: 0,
    });
    for (const count of [1, 2, 3]) {
      resetPushStoreForTests();
      await savePushSubscription(undefined, {
        endpoint,
        playerId: "p1",
        p256dh: "p256dhkey",
        auth: "authkey12",
        createdAt: 1,
        lastSuccessAt: null,
        failureCount: 0,
      });
      const calls: string[] = [];
      const intents = [];
      for (let i = 0; i < count; i += 1) intents.push(intent("p1", i + count * 10));
      const result = await deliverPushIntents(intents, {
        now: 5_000,
        material,
        fetchImpl: async (url) => {
          calls.push(url);
          return { status: 201 };
        },
      });
      assert.equal(result.sent, 1, `count ${count}`);
      assert.deepEqual(calls, [endpoint]);
    }
    resetPushStoreForTests();
    await savePushSubscription(undefined, {
      endpoint,
      playerId: "p1",
      p256dh: "p256dhkey",
      auth: "authkey12",
      createdAt: 1,
      lastSuccessAt: null,
      failureCount: 0,
    });
    await savePushSubscription(undefined, {
      endpoint: other,
      playerId: "p2",
      p256dh: "p256dhkey",
      auth: "authkey12",
      createdAt: 1,
      lastSuccessAt: null,
      failureCount: 0,
    });
    const calls: string[] = [];
    const result = await deliverPushIntents([intent("p1", 1), intent("p2", 2)], {
      now: 8_000,
      material,
      fetchImpl: async (url) => {
        calls.push(url);
        return { status: 201 };
      },
    });
    assert.equal(result.sent, 2);
    assert.equal(calls.length, 2);
    assert.equal(new Set(calls).size, 2);
  });

  it("B7-87 does not post a tickle to a host that is not a browser push service", async () => {
    const material = await testMaterial();
    await savePushSubscription(undefined, {
      endpoint: "https://evil.example/hook",
      playerId: "p1",
      p256dh: "p256dhkey",
      auth: "authkey12",
      createdAt: 1,
      lastSuccessAt: null,
      failureCount: 0,
    });
    let calls = 0;
    const result = await deliverPushIntents([intent("p1", 3)], {
      now: 5_000,
      material,
      fetchImpl: async () => {
        calls += 1;
        return { status: 201 };
      },
    });
    assert.equal(result.sent, 0);
    assert.equal(calls, 0);
    assert.deepEqual(await listPushSubscriptions(undefined, "p1"), []);
  });
});
