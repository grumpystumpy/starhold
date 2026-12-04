import { PUSH_SENDS_PER_INVOCATION, type PushIntent } from "@starhold/game";
import type { D1Like } from "./d1-store.js";
import { currentScope } from "./request-context.js";
import {
  deletePushEndpoint,
  insertPushOutbox,
  listAllPushSubscriptions,
  markTickle,
  notePushFailure,
  notePushSuccess,
  outboxFromIntent,
  tickleSeen,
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
  if (!material || intents.length === 0) return { sent: 0, skipped: intents.length };
  const subs = await listAllPushSubscriptions(db);
  let sent = 0;
  let skipped = 0;
  const authorizationFor = new Map<string, string>();
  for (const intent of intents) {
    try {
      await insertPushOutbox(db, outboxFromIntent(intent, now));
    } catch {
      skipped += 1;
      continue;
    }
    const targets = subs.filter((row) => row.playerId === intent.playerId);
    for (const sub of targets) {
      if (sent >= PUSH_SENDS_PER_INVOCATION) {
        skipped += 1;
        continue;
      }
      let seen = false;
      try {
        seen = await tickleSeen(db, intent.dedupeKey, sub.endpoint);
      } catch {
        skipped += 1;
        continue;
      }
      if (seen) {
        skipped += 1;
        continue;
      }
      const origin = pushServiceOrigin(sub.endpoint);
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
        const response = await fetchImpl(sub.endpoint, {
          method: "POST",
          headers: {
            TTL: String(intent.ttlSec),
            Urgency: intent.urgency,
            Topic: intent.topic,
            Authorization: authorization,
            "Content-Length": "0",
          },
        });
        if (response.status === 404 || response.status === 410) {
          await deletePushEndpoint(db, sub.endpoint);
          continue;
        }
        if (response.status < 200 || response.status >= 300) {
          await notePushFailure(db, sub.endpoint);
          skipped += 1;
          continue;
        }
        await markTickle(db, intent.dedupeKey, sub.endpoint, now);
        await notePushSuccess(db, sub.endpoint, now);
        sent += 1;
      } catch {
        try {
          await notePushFailure(db, sub.endpoint);
        } catch {
          /* a push failure must not fail the tick */
        }
        skipped += 1;
      }
    }
  }
  return { sent, skipped };
}
