import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createUniverse, joinUniverse } from "@starhold/game";
import { createD1Store, type D1Like, type D1RunResult, type D1Stmt } from "./d1-store.js";
import { drainDueTickles, flushPushForTests, setPushFetchForTests } from "./push-deliver.js";
import { checkPushEndpoint, insertPushOutbox, outboxFromIntent, resetPushStoreForTests, savePushSubscription } from "./push-store.js";
import { resetVapidCacheForTests, type VapidMaterial } from "./push-vapid.js";
import { migrateAll } from "./row-store.js";
import { runWithScope } from "./request-context.js";
import { resetMemoryUniverse, withUniverse } from "./store.js";

const PUSH_SQL = readFileSync(
  fileURLToPath(new URL("../../../migrations/0004_push_subscriptions.sql", import.meta.url)),
  "utf8",
);

function sqliteD1(): { db: D1Like; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  let batchTail = Promise.resolve();
  raw.exec(`CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER);`);
  const db: D1Like = {
    prepare(sql: string): D1Stmt {
      const bound: { values: unknown[] } = { values: [] };
      let stmt: ReturnType<DatabaseSync["prepare"]> | null = null;
      const compiled = () => {
        if (!stmt) stmt = raw.prepare(sql);
        return stmt;
      };
      const api: D1Stmt = {
        bind(...values: unknown[]) {
          bound.values = values;
          return api;
        },
        async first<T>() {
          const row = compiled().get(...(bound.values as never[])) as T | undefined;
          return row ?? null;
        },
        async all<T>() {
          return { results: compiled().all(...(bound.values as never[])) as T[] };
        },
        async run(): Promise<D1RunResult> {
          if (/^\s*SELECT\b/i.test(sql)) {
            return { results: compiled().all(...(bound.values as never[])) as unknown[] };
          }
          const result = compiled().run(...(bound.values as never[]));
          return { meta: { changes: Number(result.changes ?? 0) } };
        },
      };
      return api;
    },
    async batch(statements) {
      const previous = batchTail;
      let release!: () => void;
      batchTail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      raw.exec("BEGIN");
      const results: D1RunResult[] = [];
      try {
        for (const statement of statements) results.push(await statement.run());
        raw.exec("COMMIT");
        return results;
      } catch (err) {
        raw.exec("ROLLBACK");
        throw err;
      } finally {
        release();
      }
    },
  };
  return { db, raw };
}

async function testMaterial(): Promise<VapidMaterial> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const x = Buffer.from(publicJwk.x ?? "", "base64url");
  const y = Buffer.from(publicJwk.y ?? "", "base64url");
  const publicKey = Buffer.concat([Buffer.from([0x04]), x, y]).toString("base64url");
  process.env.VAPID_PRIVATE_JWK = JSON.stringify(privateJwk);
  process.env.VAPID_PUBLIC_KEY = publicKey;
  return { privateJwk, publicKey };
}

describe("push alert once", () => {
  beforeEach(() => {
    resetPushStoreForTests();
    resetVapidCacheForTests();
    resetMemoryUniverse();
    setPushFetchForTests(null);
    delete process.env.VAPID_PRIVATE_JWK;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_SUBJECT;
  });

  it("accepts production push services and rejects other https hosts", () => {
    const allowed = [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://fcm.googleapis.com/wp/abc",
      "https://android.googleapis.com/gcm/send/abc",
      "https://jmt17.google.com/wp/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/device-token",
      "https://api.push.apple.com/device-token",
      "https://wns2-pn1p.notify.windows.com/w/?token=abc",
      "https://notify.windows.com/w/abc",
    ];
    for (const endpoint of allowed) {
      const checked = checkPushEndpoint(endpoint);
      assert.equal("endpoint" in checked, true, endpoint);
    }
    const rejected = [
      "https://evil.example/hook",
      "https://fcm.googleapis.com.evil.com/wp/abc",
      "https://notfcm.googleapis.com/wp/abc",
      "https://updates-autopush.stage.mozaws.net/wpush/v2/abc",
      "https://updates-autopush.dev.mozaws.net/wpush/v2/abc",
      "http://fcm.googleapis.com/wp/abc",
      "https://user:pass@fcm.googleapis.com/wp/abc",
      "https://fcm.googleapis.com:8443/wp/abc",
    ];
    for (const endpoint of rejected) {
      const checked = checkPushEndpoint(endpoint);
      assert.equal("error" in checked, true, endpoint);
    }
  });

  it("does not send or prune when keys are missing or nothing is due", async () => {
    await savePushSubscription(undefined, {
      endpoint: "https://fcm.googleapis.com/wp/device",
      playerId: "p1",
      p256dh: "p256dhkey",
      auth: "authkey12",
      createdAt: 1,
      lastSuccessAt: null,
      failureCount: 0,
    });
    await insertPushOutbox(undefined, outboxFromIntent({
      dedupeKey: "p1:fleet-return:flt",
      playerId: "p1",
      kind: "fleet-return",
      title: "Fleet returned",
      body: "Your fleet is back at Home.",
      ttlSec: 3600,
      urgency: "normal",
      topic: "flt",
    }, 5_000));
    let calls = 0;
    const locked = await drainDueTickles({
      now: 5_000,
      fetchImpl: async () => {
        calls += 1;
        return { status: 201 };
      },
    });
    assert.equal(locked.sent, 0);
    assert.equal(calls, 0);
    await testMaterial();
    const sent = await drainDueTickles({
      now: 5_000,
      fetchImpl: async () => {
        calls += 1;
        return { status: 201 };
      },
    });
    assert.equal(sent.sent, 1);
    assert.equal(calls, 1);
    const idle = await drainDueTickles({
      now: 6_000,
      fetchImpl: async () => {
        calls += 1;
        return { status: 201 };
      },
    });
    assert.equal(idle.sent, 0);
    assert.equal(calls, 1);
  });

  it("drains a due tickle on an npc cron that does not create a new alert", async () => {
    const { db, raw } = sqliteD1();
    const universe = createUniverse("Push", 1, 1, { lazySeed: true });
    const joined = joinUniverse(universe, "Quiet", 1_700_000_000_000);
    await migrateAll(db, universe);
    raw.exec(PUSH_SQL);
    const store = createD1Store(db);
    await runWithScope({ kv: store, db, mode: "d1", method: "POST", cpuMs: 0 }, () =>
      withUniverse(() => undefined, { npc: true }),
    );
    await flushPushForTests();
    const endpoint = "https://fcm.googleapis.com/wp/cron-device";
    const saved = await savePushSubscription(db, {
      endpoint,
      playerId: joined.player.id,
      p256dh: "p256dhkey",
      auth: "authkey12",
      createdAt: 1,
      lastSuccessAt: null,
      failureCount: 0,
    });
    assert.equal(saved.ok, true);
    const inserted = await insertPushOutbox(db, outboxFromIntent({
      dedupeKey: `${joined.player.id}:fleet-return:home`,
      playerId: joined.player.id,
      kind: "fleet-return",
      title: "Fleet returned",
      body: "Your fleet is back at Home.",
      ttlSec: 3600,
      urgency: "normal",
      topic: "home",
    }, Date.now()));
    assert.equal(inserted, true);
    await testMaterial();
    const calls: string[] = [];
    setPushFetchForTests(async (url) => {
      calls.push(url);
      return { status: 201 };
    });
    await runWithScope({ kv: store, db, mode: "d1", method: "POST", cpuMs: 0 }, () =>
      withUniverse(() => undefined, { npc: true }),
    );
    await flushPushForTests();
    assert.deepEqual(calls, [endpoint]);
    await runWithScope({ kv: store, db, mode: "d1", method: "POST", cpuMs: 0 }, () =>
      withUniverse(() => undefined, { npc: true }),
    );
    await flushPushForTests();
    assert.deepEqual(calls, [endpoint]);
  });
});
