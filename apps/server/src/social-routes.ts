import type { Context, Hono } from "hono";
import {
  acceptFriend,
  blockCommanderByName,
  cancelFriendRequest,
  declineFriend,
  friendsSnapshot,
  removeFriend,
  requestFriend,
  setCommanderBlocked,
  socialPlayerIds,
} from "@starhold/game";
import { getAccountById, getSession } from "./accounts.js";
import { commanderIdsByName } from "./commander-mail.js";
import { readSessionId } from "./cookies.js";
import { currentScope } from "./request-context.js";
import { withUniverse, withUniverseRead } from "./store.js";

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

export function mountSocialRoutes(app: Hono): void {
  app.get("/api/friends", async (c) => {
    const playerId = await sessionPlayerId(c);
    if (isResponse(playerId)) return playerId;
    const ids = await withUniverseRead((universe) => {
      const player = universe.players[playerId];
      if (!player) return null;
      return socialPlayerIds(player);
    }, { playerIds: [playerId] });
    if (!ids) return c.json({ error: "Unknown player." }, 400);
    return withUniverseRead((universe) => {
      const result = friendsSnapshot(universe, playerId);
      if (!result.ok) return c.json({ error: result.error }, 400);
      const { ok: _ok, ...body } = result;
      return c.json(body);
    }, { playerIds: ids });
  });

  app.post("/api/friends/request", async (c) => {
    const playerId = await sessionPlayerId(c);
    if (isResponse(playerId)) return playerId;
    const body = (await c.req.json().catch(() => ({}))) as { name?: string };
    if (typeof body.name !== "string") return c.json({ error: "name required." }, 400);
    const db = currentScope()?.db;
    const named = await commanderIdsByName(db, body.name);
    return withUniverse((universe) => {
      const result = requestFriend(universe, playerId, body.name ?? "");
      if (!result.ok) return c.json({ error: result.error }, 400);
      const snap = friendsSnapshot(universe, playerId);
      if (!snap.ok) return c.json({ error: snap.error }, 400);
      const { ok: _ok, ...payload } = snap;
      return c.json(payload);
    }, { playerIds: [...new Set([playerId, ...(named ?? [])])] });
  });

  app.post("/api/friends/accept", async (c) => {
    const playerId = await sessionPlayerId(c);
    if (isResponse(playerId)) return playerId;
    const body = (await c.req.json().catch(() => ({}))) as { playerId?: string };
    if (typeof body.playerId !== "string" || !body.playerId) {
      return c.json({ error: "playerId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = acceptFriend(universe, playerId, body.playerId ?? "");
      if (!result.ok) return c.json({ error: result.error }, 400);
      const snap = friendsSnapshot(universe, playerId);
      if (!snap.ok) return c.json({ error: snap.error }, 400);
      const { ok: _ok, ...payload } = snap;
      return c.json(payload);
    }, { playerIds: [playerId, body.playerId] });
  });

  app.post("/api/friends/decline", async (c) => {
    const playerId = await sessionPlayerId(c);
    if (isResponse(playerId)) return playerId;
    const body = (await c.req.json().catch(() => ({}))) as { playerId?: string };
    if (typeof body.playerId !== "string" || !body.playerId) {
      return c.json({ error: "playerId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = declineFriend(universe, playerId, body.playerId ?? "");
      if (!result.ok) return c.json({ error: result.error }, 400);
      const snap = friendsSnapshot(universe, playerId);
      if (!snap.ok) return c.json({ error: snap.error }, 400);
      const { ok: _ok, ...payload } = snap;
      return c.json(payload);
    }, { playerIds: [playerId, body.playerId] });
  });

  app.post("/api/friends/cancel", async (c) => {
    const playerId = await sessionPlayerId(c);
    if (isResponse(playerId)) return playerId;
    const body = (await c.req.json().catch(() => ({}))) as { playerId?: string };
    if (typeof body.playerId !== "string" || !body.playerId) {
      return c.json({ error: "playerId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = cancelFriendRequest(universe, playerId, body.playerId ?? "");
      if (!result.ok) return c.json({ error: result.error }, 400);
      const snap = friendsSnapshot(universe, playerId);
      if (!snap.ok) return c.json({ error: snap.error }, 400);
      const { ok: _ok, ...payload } = snap;
      return c.json(payload);
    }, { playerIds: [playerId, body.playerId] });
  });

  app.post("/api/friends/remove", async (c) => {
    const playerId = await sessionPlayerId(c);
    if (isResponse(playerId)) return playerId;
    const body = (await c.req.json().catch(() => ({}))) as { playerId?: string };
    if (typeof body.playerId !== "string" || !body.playerId) {
      return c.json({ error: "playerId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = removeFriend(universe, playerId, body.playerId ?? "");
      if (!result.ok) return c.json({ error: result.error }, 400);
      const snap = friendsSnapshot(universe, playerId);
      if (!snap.ok) return c.json({ error: snap.error }, 400);
      const { ok: _ok, ...payload } = snap;
      return c.json(payload);
    }, { playerIds: [playerId, body.playerId] });
  });

  app.get("/api/blocks", async (c) => {
    const playerId = await sessionPlayerId(c);
    if (isResponse(playerId)) return playerId;
    const ids = await withUniverseRead((universe) => {
      const player = universe.players[playerId];
      if (!player) return null;
      return socialPlayerIds(player);
    }, { playerIds: [playerId] });
    if (!ids) return c.json({ error: "Unknown player." }, 400);
    return withUniverseRead((universe) => {
      const result = friendsSnapshot(universe, playerId);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json({ blocked: result.blocked });
    }, { playerIds: ids });
  });

  app.post("/api/blocks", async (c) => {
    const playerId = await sessionPlayerId(c);
    if (isResponse(playerId)) return playerId;
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      name?: string;
      blocked?: boolean;
    };
    if (typeof body.blocked !== "boolean") {
      return c.json({ error: "blocked required." }, 400);
    }
    const db = currentScope()?.db;
    const named =
      typeof body.name === "string" ? await commanderIdsByName(db, body.name) : null;
    const otherId = typeof body.playerId === "string" ? body.playerId : "";
    const playerIds = [...new Set([playerId, otherId, ...(named ?? [])].filter(Boolean))];
    return withUniverse((universe) => {
      const result =
        typeof body.name === "string"
          ? blockCommanderByName(universe, playerId, body.name, body.blocked!)
          : setCommanderBlocked(universe, playerId, otherId, body.blocked!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      const snap = friendsSnapshot(universe, playerId);
      if (!snap.ok) return c.json({ error: snap.error }, 400);
      return c.json({ blocked: snap.blocked });
    }, { playerIds });
  });
}
