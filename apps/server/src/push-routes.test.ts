import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { PUSH_DEVICE_CAP } from "@starhold/game";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import { insertPushOutbox, outboxFromIntent, resetPushStoreForTests } from "./push-store.js";
import { resetVapidCacheForTests } from "./push-vapid.js";
import { resetMemoryUniverse } from "./store.js";

const KEYS = { p256dh: "p256dhkey", auth: "authkey12" };

async function installVapid(): Promise<void> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const x = Buffer.from(publicJwk.x ?? "", "base64url");
  const y = Buffer.from(publicJwk.y ?? "", "base64url");
  process.env.VAPID_PRIVATE_JWK = JSON.stringify(privateJwk);
  process.env.VAPID_PUBLIC_KEY = Buffer.concat([Buffer.from([0x04]), x, y]).toString("base64url");
  resetVapidCacheForTests();
}

describe("B7-87 push routes", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    resetPushStoreForTests();
    resetVapidCacheForTests();
    delete process.env.VERCEL;
    delete process.env.SESSION_SECRET;
    delete process.env.VAPID_PRIVATE_JWK;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_SUBJECT;
  });

  async function signup(email: string, name: string) {
    const app = createApp();
    const signupRes = await app.request("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "hunter2xx" }),
    });
    assert.equal(signupRes.status, 200);
    const cookie = (signupRes.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const join = await app.request("/api/auth/join", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ name }),
    });
    assert.equal(join.status, 200);
    const view = (await join.json()) as { player: { id: string } };
    return { app, cookie, playerId: view.player.id, email };
  }

  async function login(app: ReturnType<typeof createApp>, email: string) {
    const res = await app.request("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "hunter2xx" }),
    });
    assert.equal(res.status, 200);
    return (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  }

  it("B7-87 requires a session and reports keys missing as disabled", async () => {
    const app = createApp();
    for (const path of ["/api/push/config", "/api/push/pending"]) {
      const res = await app.request(path);
      assert.equal(res.status, 401);
      assert.equal((await res.json()).error, "Sign in required.");
    }
    for (const path of ["/api/push/subscribe", "/api/push/unsubscribe"]) {
      const res = await app.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/wp/a", keys: KEYS }),
      });
      assert.equal(res.status, 401);
    }
    const player = await signup("push-off@example.com", "Quiet");
    const config = await player.app.request("/api/push/config", { headers: { Cookie: player.cookie } });
    assert.equal(config.status, 200);
    assert.deepEqual(await config.json(), { enabled: false, publicKey: null });
    const rejected = await player.app.request("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: player.cookie },
      body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/wp/a", keys: KEYS }),
    });
    assert.equal(rejected.status, 503);
    assert.match((await rejected.json()).error, /push keys/);
  });

  it("B7-87 keeps rows to the signed-in commander and caps devices", async () => {
    await installVapid();
    const a = await signup("push-a@example.com", "Alpha");
    const b = await signup("push-b@example.com", "Beta");
    const http = await a.app.request("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: a.cookie },
      body: JSON.stringify({ endpoint: "http://fcm.googleapis.com/wp/nope", keys: KEYS }),
    });
    assert.equal(http.status, 400);
    const huge = await a.app.request("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: a.cookie },
      body: JSON.stringify({ endpoint: `https://fcm.googleapis.com/wp/${"a".repeat(2100)}`, keys: KEYS }),
    });
    assert.equal(huge.status, 400);
    const shortKey = await a.app.request("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: a.cookie },
      body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/wp/short", keys: { p256dh: "abc", auth: KEYS.auth } }),
    });
    assert.equal(shortKey.status, 400);
    const evil = await a.app.request("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: a.cookie },
      body: JSON.stringify({ endpoint: "https://evil.example/hook", keys: KEYS }),
    });
    assert.equal(evil.status, 400);
    assert.match((await evil.json()).error, /known browser push service/);

    for (let i = 0; i < PUSH_DEVICE_CAP; i += 1) {
      const saved = await a.app.request("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: a.cookie },
        body: JSON.stringify({ endpoint: `https://fcm.googleapis.com/wp/a${i}`, keys: KEYS }),
      });
      assert.equal(saved.status, 200);
    }
    const extra = await a.app.request("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: a.cookie },
      body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/wp/extra", keys: KEYS }),
    });
    assert.equal(extra.status, 400);
    assert.match((await extra.json()).error, /4/);

    const stolen = await b.app.request("/api/push/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: b.cookie },
      body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/wp/a0" }),
    });
    assert.equal(stolen.status, 404);
    const taken = await b.app.request("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: b.cookie },
      body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/wp/a0", keys: KEYS }),
    });
    assert.equal(taken.status, 400);

    await insertPushOutbox(undefined, outboxFromIntent({
      dedupeKey: `${a.playerId}:fleet-return:flt-home`,
      playerId: a.playerId,
      kind: "fleet-return",
      title: "Fleet returned",
      body: "Your fleet is back at Alpha homeworld.",
      ttlSec: 3600,
      urgency: "normal",
      topic: "flt-home",
    }, Date.now()));
    const pending = await a.app.request("/api/push/pending", { headers: { Cookie: a.cookie } });
    assert.equal(pending.status, 200);
    const alerts = ((await pending.json()) as { alerts: Array<{ title: string }> }).alerts;
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0]?.title, "Fleet returned");
    const hidden = await b.app.request("/api/push/pending", { headers: { Cookie: b.cookie } });
    assert.deepEqual(((await hidden.json()) as { alerts: unknown[] }).alerts, []);
  });

  it("B7-87 logout removes only that device", async () => {
    await installVapid();
    const a = await signup("push-out@example.com", "Leaver");
    for (const endpoint of ["https://fcm.googleapis.com/wp/phone", "https://fcm.googleapis.com/wp/desk"]) {
      const saved = await a.app.request("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: a.cookie },
        body: JSON.stringify({ endpoint, keys: KEYS }),
      });
      assert.equal(saved.status, 200);
    }
    const loggedOut = await a.app.request("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: a.cookie },
      body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/wp/phone" }),
    });
    assert.equal(loggedOut.status, 200);
    const again = await login(a.app, a.email);
    const b = await signup("push-other@example.com", "Other");
    const freed = await b.app.request("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: b.cookie },
      body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/wp/phone", keys: KEYS }),
    });
    assert.equal(freed.status, 200);
    const kept = await b.app.request("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: b.cookie },
      body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/wp/desk", keys: KEYS }),
    });
    assert.equal(kept.status, 400);
    const still = await a.app.request("/api/push/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: again },
      body: JSON.stringify({ endpoint: "https://fcm.googleapis.com/wp/desk" }),
    });
    assert.equal(still.status, 200);
  });
});
