import { PUSH_SENDS_PER_INVOCATION, type PushIntent } from "@starhold/game";
import type { D1Like } from "./d1-store.js";
import { currentScope } from "./request-context.js";
import {
  deletePushEndpoint,
  insertPushOutbox,
  listDueTickles,
  markTickle,
  notePushFailure,
  notePushSuccess,
  outboxFromIntent,
  pruneExpiredPush,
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
  for (const item of due) {
    if (sent >= PUSH_SENDS_PER_INVOCATION) break;
    const origin = pushServiceOrigin(item.endpoint);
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
    try {
      const response = await fetchImpl(item.endpoint, {
        method: "POST",
        headers: {
          TTL: String(item.row.ttlSec),
          Urgency: item.row.urgency,
          Topic: item.row.topic,
          Authorization: authorization,
          "Content-Length": "0",
        },
      });
      if (response.status === 404 || response.status === 410) {
        await deletePushEndpoint(db, item.endpoint);
        continue;
      }
      if (response.status < 200 || response.status >= 300) {
        await notePushFailure(db, item.endpoint);
        skipped += 1;
        continue;
      }
      await markTickle(db, item.row.dedupeKey, item.endpoint, now);
      await notePushSuccess(db, item.endpoint, now);
      sent += 1;
    } catch {
      try {
        await notePushFailure(db, item.endpoint);
      } catch {
        /* a push failure must not fail the tick */
      }
      skipped += 1;
    }
  }
  return { sent, skipped };
}
