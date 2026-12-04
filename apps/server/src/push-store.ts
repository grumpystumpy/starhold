import { PUSH_DEVICE_CAP, type PushIntent } from "@starhold/game";
import type { D1Like } from "./d1-store.js";

export const PUSH_ENDPOINT_MAX = 2000;
export const PUSH_KEY_MAX = 200;

export interface PushSubscriptionRow {
  endpoint: string;
  playerId: string;
  p256dh: string;
  auth: string;
  createdAt: number;
  lastSuccessAt: number | null;
  failureCount: number;
}

export interface PushOutboxRow {
  dedupeKey: string;
  playerId: string;
  kind: string;
  title: string;
  body: string;
  ttlSec: number;
  urgency: "high" | "normal";
  topic: string;
  createdAt: number;
}

const memorySubs: PushSubscriptionRow[] = [];
const memoryOutbox: PushOutboxRow[] = [];
const memoryTickles = new Set<string>();

export function resetPushStoreForTests(): void {
  memorySubs.length = 0;
  memoryOutbox.length = 0;
  memoryTickles.clear();
}

export function validatePushEndpoint(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const endpoint = raw.trim();
  if (endpoint.length < 12 || endpoint.length > PUSH_ENDPOINT_MAX) return null;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  return endpoint;
}

export function validatePushKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const key = raw.trim();
  if (key.length < 8 || key.length > PUSH_KEY_MAX) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(key)) return null;
  return key;
}

function tickleId(dedupeKey: string, endpoint: string): string {
  return `${dedupeKey}\n${endpoint}`;
}

export async function listPushSubscriptions(
  db: D1Like | undefined,
  playerId: string,
): Promise<PushSubscriptionRow[]> {
  if (!db) return memorySubs.filter((row) => row.playerId === playerId);
  const result = await db
    .prepare(
      `SELECT endpoint, player_id, p256dh, auth, created_at, last_success_at, failure_count
       FROM push_subscriptions WHERE player_id = ?`,
    )
    .bind(playerId)
    .all<{
      endpoint: string;
      player_id: string;
      p256dh: string;
      auth: string;
      created_at: number;
      last_success_at: number | null;
      failure_count: number;
    }>();
  return (result.results ?? []).map((row) => ({
    endpoint: row.endpoint,
    playerId: row.player_id,
    p256dh: row.p256dh,
    auth: row.auth,
    createdAt: row.created_at,
    lastSuccessAt: row.last_success_at,
    failureCount: row.failure_count,
  }));
}

export async function listAllPushSubscriptions(db: D1Like | undefined): Promise<PushSubscriptionRow[]> {
  if (!db) return [...memorySubs];
  const result = await db
    .prepare(
      `SELECT endpoint, player_id, p256dh, auth, created_at, last_success_at, failure_count
       FROM push_subscriptions`,
    )
    .all<{
      endpoint: string;
      player_id: string;
      p256dh: string;
      auth: string;
      created_at: number;
      last_success_at: number | null;
      failure_count: number;
    }>();
  return (result.results ?? []).map((row) => ({
    endpoint: row.endpoint,
    playerId: row.player_id,
    p256dh: row.p256dh,
    auth: row.auth,
    createdAt: row.created_at,
    lastSuccessAt: row.last_success_at,
    failureCount: row.failure_count,
  }));
}

export async function savePushSubscription(
  db: D1Like | undefined,
  row: PushSubscriptionRow,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const existing = db
    ? await listPushSubscriptions(db, row.playerId)
    : memorySubs.filter((item) => item.playerId === row.playerId);
  const replacing = existing.some((item) => item.endpoint === row.endpoint);
  if (!replacing && existing.length >= PUSH_DEVICE_CAP) {
    return { ok: false, error: `Push alerts allow ${PUSH_DEVICE_CAP} devices.` };
  }
  if (!db) {
    const index = memorySubs.findIndex((item) => item.endpoint === row.endpoint);
    if (index >= 0) {
      if (memorySubs[index]!.playerId !== row.playerId) {
        return { ok: false, error: "That device is already registered." };
      }
      memorySubs[index] = row;
    } else {
      memorySubs.push(row);
    }
    return { ok: true };
  }
  const owner = await db
    .prepare("SELECT player_id FROM push_subscriptions WHERE endpoint = ?")
    .bind(row.endpoint)
    .first<{ player_id: string }>();
  if (owner && owner.player_id !== row.playerId) {
    return { ok: false, error: "That device is already registered." };
  }
  await db
    .prepare(
      `INSERT INTO push_subscriptions
        (endpoint, player_id, p256dh, auth, created_at, last_success_at, failure_count)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         player_id = excluded.player_id`,
    )
    .bind(row.endpoint, row.playerId, row.p256dh, row.auth, row.createdAt, row.lastSuccessAt, row.failureCount)
    .run();
  return { ok: true };
}

export async function deletePushSubscription(
  db: D1Like | undefined,
  playerId: string,
  endpoint: string,
): Promise<boolean> {
  if (!db) {
    const index = memorySubs.findIndex((row) => row.endpoint === endpoint && row.playerId === playerId);
    if (index < 0) return false;
    memorySubs.splice(index, 1);
    return true;
  }
  const result = await db
    .prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND player_id = ?")
    .bind(endpoint, playerId)
    .run();
  return (result.meta?.changes ?? 0) > 0;
}

export async function deletePushEndpoint(db: D1Like | undefined, endpoint: string): Promise<void> {
  if (!db) {
    const index = memorySubs.findIndex((row) => row.endpoint === endpoint);
    if (index >= 0) memorySubs.splice(index, 1);
    return;
  }
  await db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(endpoint).run();
}

export async function notePushFailure(db: D1Like | undefined, endpoint: string): Promise<void> {
  if (!db) {
    const row = memorySubs.find((item) => item.endpoint === endpoint);
    if (row) row.failureCount += 1;
    return;
  }
  await db
    .prepare("UPDATE push_subscriptions SET failure_count = failure_count + 1 WHERE endpoint = ?")
    .bind(endpoint)
    .run();
}

export async function notePushSuccess(db: D1Like | undefined, endpoint: string, now: number): Promise<void> {
  if (!db) {
    const row = memorySubs.find((item) => item.endpoint === endpoint);
    if (row) row.lastSuccessAt = now;
    return;
  }
  await db
    .prepare("UPDATE push_subscriptions SET last_success_at = ?, failure_count = 0 WHERE endpoint = ?")
    .bind(now, endpoint)
    .run();
}

/** Returns true when this dedupe key was new. */
export async function insertPushOutbox(
  db: D1Like | undefined,
  row: PushOutboxRow,
): Promise<boolean> {
  if (!db) {
    if (memoryOutbox.some((item) => item.dedupeKey === row.dedupeKey)) return false;
    memoryOutbox.push(row);
    return true;
  }
  const result = await db
    .prepare(
      `INSERT INTO push_alert_outbox
        (dedupe_key, player_id, kind, title, body, ttl_sec, urgency, topic, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(dedupe_key) DO NOTHING`,
    )
    .bind(
      row.dedupeKey,
      row.playerId,
      row.kind,
      row.title,
      row.body,
      row.ttlSec,
      row.urgency,
      row.topic,
      row.createdAt,
    )
    .run();
  return (result.meta?.changes ?? 0) > 0;
}

export async function listPendingPush(
  db: D1Like | undefined,
  playerId: string,
  now: number,
): Promise<PushOutboxRow[]> {
  const fresh = (row: PushOutboxRow) => now - row.createdAt <= row.ttlSec * 1000;
  if (!db) return memoryOutbox.filter((row) => row.playerId === playerId && fresh(row)).slice(0, 10);
  const result = await db
    .prepare(
      `SELECT dedupe_key, player_id, kind, title, body, ttl_sec, urgency, topic, created_at
       FROM push_alert_outbox
       WHERE player_id = ? AND created_at >= ?
       ORDER BY created_at ASC
       LIMIT 10`,
    )
    .bind(playerId, now - 7 * 24 * 3600 * 1000)
    .all<{
      dedupe_key: string;
      player_id: string;
      kind: string;
      title: string;
      body: string;
      ttl_sec: number;
      urgency: string;
      topic: string;
      created_at: number;
    }>();
  return (result.results ?? [])
    .map((row) => ({
      dedupeKey: row.dedupe_key,
      playerId: row.player_id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      ttlSec: row.ttl_sec,
      urgency: row.urgency === "high" ? "high" as const : "normal" as const,
      topic: row.topic,
      createdAt: row.created_at,
    }))
    .filter(fresh);
}

export async function tickleSeen(
  db: D1Like | undefined,
  dedupeKey: string,
  endpoint: string,
): Promise<boolean> {
  if (!db) return memoryTickles.has(tickleId(dedupeKey, endpoint));
  const row = await db
    .prepare("SELECT dedupe_key FROM push_alert_tickle WHERE dedupe_key = ? AND endpoint = ?")
    .bind(dedupeKey, endpoint)
    .first<{ dedupe_key: string }>();
  return Boolean(row);
}

export async function markTickle(
  db: D1Like | undefined,
  dedupeKey: string,
  endpoint: string,
  now: number,
): Promise<void> {
  if (!db) {
    memoryTickles.add(tickleId(dedupeKey, endpoint));
    return;
  }
  await db
    .prepare(
      `INSERT INTO push_alert_tickle (dedupe_key, endpoint, created_at)
       VALUES (?, ?, ?)
       ON CONFLICT(dedupe_key, endpoint) DO NOTHING`,
    )
    .bind(dedupeKey, endpoint, now)
    .run();
}

export function outboxFromIntent(intent: PushIntent, now: number): PushOutboxRow {
  return {
    dedupeKey: intent.dedupeKey,
    playerId: intent.playerId,
    kind: intent.kind,
    title: intent.title,
    body: intent.body,
    ttlSec: intent.ttlSec,
    urgency: intent.urgency,
    topic: intent.topic,
    createdAt: now,
  };
}
