import type { Context, Hono } from "hono";
import { getAccountById, getSession } from "./accounts.js";
import { readSessionId } from "./cookies.js";
import { currentScope } from "./request-context.js";
import { readVapidMaterial } from "./push-vapid.js";
import {
  checkPushEndpoint,
  deletePushSubscription,
  listPendingPush,
  savePushSubscription,
  validatePushEndpoint,
  validatePushKey,
} from "./push-store.js";

function isResponse(value: string | Response): value is Response {
  return typeof value !== "string";
}

async function sessionPlayerId(c: Context): Promise<string | Response> {
  const sessionId = readSessionId(c);
  if (!sessionId) return c.json({ error: "Sign in required." }, 401);
  const session = await getSession(sessionId);
  if (!session) return c.json({ error: "Sign in required." }, 401);
  const account = await getAccountById(session.accountId);
  if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
  return account.playerId;
}

export function mountPushRoutes(app: Hono): void {
  app.get("/api/push/config", async (c) => {
    const playerId = await sessionPlayerId(c);
    if (isResponse(playerId)) return playerId;
    const material = readVapidMaterial();
    if (!material) return c.json({ enabled: false, publicKey: null });
    return c.json({ enabled: true, publicKey: material.publicKey });
  });

  app.post("/api/push/subscribe", async (c) => {
    const playerId = await sessionPlayerId(c);
    if (isResponse(playerId)) return playerId;
    if (!readVapidMaterial()) {
      return c.json({ error: "Push alerts are off until this universe has push keys." }, 503);
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      endpoint?: string;
      keys?: { p256dh?: string; auth?: string };
    };
    const checked = checkPushEndpoint(body.endpoint ?? "");
    const endpoint = "endpoint" in checked ? checked.endpoint : null;
    const p256dh = validatePushKey(body.keys?.p256dh);
    const auth = validatePushKey(body.keys?.auth);
    if (!endpoint || !p256dh || !auth) {
      if (checked && "error" in checked && checked.error === "host" && p256dh && auth) {
        return c.json({ error: "Push endpoint is not a known browser push service." }, 400);
      }
      return c.json({ error: "A https push subscription is required." }, 400);
    }
    const saved = await savePushSubscription(currentScope()?.db, {
      endpoint,
      playerId,
      p256dh,
      auth,
      createdAt: Date.now(),
      lastSuccessAt: null,
      failureCount: 0,
    });
    if (!saved.ok) return c.json({ error: saved.error }, 400);
    return c.json({ ok: true });
  });

  app.post("/api/push/unsubscribe", async (c) => {
    const playerId = await sessionPlayerId(c);
    if (isResponse(playerId)) return playerId;
    const body = (await c.req.json().catch(() => ({}))) as { endpoint?: string };
    const endpoint = validatePushEndpoint(body.endpoint ?? "");
    if (!endpoint) return c.json({ error: "A https push subscription is required." }, 400);
    const removed = await deletePushSubscription(currentScope()?.db, playerId, endpoint);
    if (!removed) return c.json({ error: "Subscription not found." }, 404);
    return c.json({ ok: true });
  });

  app.get("/api/push/pending", async (c) => {
    const playerId = await sessionPlayerId(c);
    if (isResponse(playerId)) return playerId;
    const alerts = await listPendingPush(currentScope()?.db, playerId, Date.now());
    return c.json({
      alerts: alerts.map((row) => ({
        dedupeKey: row.dedupeKey,
        title: row.title,
        body: row.body,
        url: "/",
      })),
    });
  });
}
