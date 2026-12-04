import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { PUSH_SENDS_PER_INVOCATION, type PushIntent } from "@starhold/game";
import { deliverPushIntents, type PushFetch } from "./push-deliver.js";
import {
  listPushSubscriptions,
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
      endpoint: "https://push.example/device",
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
    assert.equal(calls[0]?.url, "https://push.example/device");
    assert.equal(calls[0]?.init.method, "POST");
    assert.equal(calls[0]?.init.headers.TTL, "120");
    assert.equal(calls[0]?.init.headers.Urgency, "high");
    assert.equal(calls[0]?.init.headers.Topic, "flt-1");
    assert.equal(calls[0]?.init.headers["Content-Length"], "0");
    await verifyAuth(calls[0]?.init.headers.Authorization ?? "", "https://push.example", material.publicJwk);
    const again = await deliverPushIntents([intent("p1", 1)], { fetchImpl, now: 6_000, material });
    assert.equal(again.sent, 0);
    assert.equal(calls.length, 1);
  });

  it("B7-87 deletes a subscription on 404 and 410 and does not throw on other errors", async () => {
    const material = await testMaterial();
    for (const [endpoint, status] of [
      ["https://push.example/gone", 404],
      ["https://push.example/expired", 410],
      ["https://push.example/down", 500],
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
    assert.deepEqual(left.map((row) => row.endpoint), ["https://push.example/down"]);
    assert.equal(left[0]?.failureCount, 1);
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
        endpoint: `https://push.example/d${i}`,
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
});
