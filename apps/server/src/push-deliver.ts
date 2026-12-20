import { PUSH_SENDS_PER_INVOCATION, type PushIntent } from "@starhold/game";
import type { D1Like } from "./d1-store.js";
import { currentScope } from "./request-context.js";
import {
  deletePushEndpoint,
  hasDueTickle,
  insertPushOutbox,
  listDueTickles,
  markTickle,
  notePushFailure,
  notePushSuccess,
  outboxFromIntent,
  pruneExpiredPush,
  validatePushEndpoint,
  type PushOutboxRow,
} from "./push-store.js";
import { pushServiceOrigin, readVapidMaterial, vapidJwt, type VapidMaterial } from "./push-vapid.js";

export interface PushFetch {
  (input: string, init: { method: string; headers: Record<string, string> }): Promise<{ status: number }>;
}

let fetchOverride: PushFetch | null = null;
let tail: Promise<unknown> = Promise.resolve();

/** Tests inject a fetch. Production leaves this unset. */
export function setPushFetchForTests(next: PushFetch | null): void {
  fetchOverride = next;
}

/** Resolves when background tickles started so far have finished. */
export function flushPushForTests(): Promise<unknown> {
  return tail;
}

export function scheduleBackground(work: Promise<unknown>): void {
  const scope = currentScope();
  const safe = work.catch(() => undefined);
  tail = tail.then(() => safe);
  if (scope) {
    scope.background ??= [];
    scope.background.push(safe);
    return;
  }
  void safe;
}

function tickleHeaders(rows: PushOutboxRow[]): { TTL: string; Urgency: string; Topic: string } {
  let ttl = rows[0]?.ttlSec ?? 60;
  let urgency: "high" | "normal" = "normal";
  for (const row of rows) {
    if (row.ttlSec > ttl) ttl = row.ttlSec;
    if (row.urgency === "high") urgency = "high";
  }
  return {
    TTL: String(ttl),
    Urgency: urgency,
    Topic: (rows[0]?.topic || "starhold").slice(0, 32),
  };
}

/** One POST per device. `listDueTickles` is already capped at the send budget. */
function coalesceTickles(
  due: Array<{ row: PushOutboxRow; endpoint: string }>,
): Array<{ endpoint: string; rows: PushOutboxRow[] }> {
  const batches: Array<{ endpoint: string; rows: PushOutboxRow[] }> = [];
  const indexByEndpoint = new Map<string, number>();
  for (const item of due) {
    const existing = indexByEndpoint.get(item.endpoint);
    if (existing === undefined) {
      if (batches.length >= PUSH_SENDS_PER_INVOCATION) continue;
      indexByEndpoint.set(item.endpoint, batches.length);
      batches.push({ endpoint: item.endpoint, rows: [item.row] });
    } else {
      batches[existing]!.rows.push(item.row);
    }
  }
  return batches;
}

/**
 * Sends due tickles when keys exist and at least one is due.
 * No keys, or nothing due: no prune and no send.
 */
export async function drainDueTickles(
  options: { db?: D1Like; fetchImpl?: PushFetch; now?: number } = {},
): Promise<{ sent: number; skipped: number }> {
  const material = readVapidMaterial();
  if (!material) return { sent: 0, skipped: 0 };
  const now = options.now ?? Date.now();
  if (!(await hasDueTickle(options.db, now))) return { sent: 0, skipped: 0 };
  return deliverPushIntents([], { db: options.db, now, material, fetchImpl: options.fetchImpl });
}

export async function deliverPushIntents(
  intents: PushIntent[],
  options: { db?: D1Like; fetchImpl?: PushFetch; now?: number; material?: VapidMaterial | null } = {},
): Promise<{ sent: number; skipped: number }> {
  const now = options.now ?? Date.now();
  const db = options.db;
  const material = options.material === undefined ? readVapidMaterial() : options.material;
  const fetchImpl = options.fetchImpl ?? fetchOverride ?? fetch;
  if (!material) return { sent: 0, skipped: intents.length };
  let skipped = 0;
  for (const intent of intents) {
    try {
      await insertPushOutbox(db, outboxFromIntent(intent, now));
    } catch {
      skipped += 1;
    }
  }
  try {
    await pruneExpiredPush(db, now);
  } catch {
    /* a cleanup failure must not fail the tick */
  }
  let due;
  try {
    due = await listDueTickles(db, now, PUSH_SENDS_PER_INVOCATION);
  } catch {
    return { sent: 0, skipped };
  }
  let sent = 0;
  const authorizationFor = new Map<string, string>();
  for (const batch of coalesceTickles(due)) {
    if (sent >= PUSH_SENDS_PER_INVOCATION) break;
    if (!validatePushEndpoint(batch.endpoint)) {
      try {
        await deletePushEndpoint(db, batch.endpoint);
      } catch {
        /* a bad row must not fail the tick */
      }
      skipped += 1;
      continue;
    }
    const origin = pushServiceOrigin(batch.endpoint);
    if (!origin) {
      skipped += 1;
      continue;
    }
    let authorization = authorizationFor.get(origin);
    if (!authorization) {
      try {
        const jwt = await vapidJwt(origin, material, Math.floor(now / 1000));
        authorization = `vapid t=${jwt}, k=${material.publicKey}`;
        authorizationFor.set(origin, authorization);
      } catch {
        skipped += 1;
        continue;
      }
    }
    const headers = tickleHeaders(batch.rows);
    try {
      const response = await fetchImpl(batch.endpoint, {
        method: "POST",
        headers: {
          TTL: headers.TTL,
          Urgency: headers.Urgency,
          Topic: headers.Topic,
          Authorization: authorization,
          "Content-Length": "0",
        },
      });
      if (response.status === 404 || response.status === 410) {
        await deletePushEndpoint(db, batch.endpoint);
        continue;
      }
      if (response.status < 200 || response.status >= 300) {
        await notePushFailure(db, batch.endpoint);
        skipped += 1;
        continue;
      }
      for (const row of batch.rows) {
        await markTickle(db, row.dedupeKey, batch.endpoint, now);
      }
      await notePushSuccess(db, batch.endpoint, now);
      sent += 1;
    } catch {
      try {
        await notePushFailure(db, batch.endpoint);
      } catch {
        /* a push failure must not fail the tick */
      }
      skipped += 1;
    }
  }
  return { sent, skipped };
}
