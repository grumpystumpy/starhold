import type { Context, Hono } from "hono";
import { getAccountById, getSession } from "./accounts.js";
import {
  AGENT_KEY_UNAVAILABLE,
  connectorOpenForPlayer,
  ownsConclaveConnector,
} from "./agent-conclave-gate.js";
import {
  createAgentKey,
  listAgentKeys,
  revokeAgentKey,
} from "./agent-keys.js";
import { handleMcpRequest } from "./agent-mcp.js";
import { readSessionId } from "./cookies.js";
import { withUniverseRead } from "./store.js";

async function sessionAccount(c: Context) {
  const sessionId = readSessionId(c);
  if (!sessionId) return null;
  const session = await getSession(sessionId);
  if (!session) return null;
  const account = await getAccountById(session.accountId);
  if (!account) return null;
  return account;
}

async function connectorAvailable(playerId: string | null): Promise<boolean> {
  if (!playerId) return false;
  if (connectorOpenForPlayer(playerId)) return true;
  return withUniverseRead((universe) => ownsConclaveConnector(universe, playerId));
}

export function mountAgentRoutes(app: Hono): void {
  app.get("/api/account/agent-keys", async (c) => {
    const account = await sessionAccount(c);
    if (!account) return c.json({ error: "Sign in required." }, 401);
    const keys = await listAgentKeys(account.id);
    const available = await connectorAvailable(account.playerId);
    const live = keys.some((row) => row.revokedAt == null);
    return c.json({
      keys: available || live ? keys : [],
      cap: 5,
      available,
    });
  });

  app.post("/api/account/agent-keys", async (c) => {
    const account = await sessionAccount(c);
    if (!account) return c.json({ error: "Sign in required." }, 401);
    if (!account.playerId) {
      return c.json({ error: "Pick a commander before creating an agent key." }, 400);
    }
    if (!(await connectorAvailable(account.playerId))) {
      return c.json({ error: AGENT_KEY_UNAVAILABLE }, 403);
    }
    const body = (await c.req.json().catch(() => ({}))) as { label?: string };
    const created = await createAgentKey(
      account.id,
      account.playerId,
      typeof body.label === "string" ? body.label : "Grok Bot",
    );
    if (!created.ok) return c.json({ error: created.error }, 400);
    return c.json({
      key: created.key,
      record: created.record,
    });
  });

  app.post("/api/account/agent-keys/revoke", async (c) => {
    const account = await sessionAccount(c);
    if (!account) return c.json({ error: "Sign in required." }, 401);
    const body = (await c.req.json().catch(() => ({}))) as { id?: string };
    if (!body.id) return c.json({ error: "id required." }, 400);
    const revoked = await revokeAgentKey(account.id, body.id);
    if (!revoked.ok) return c.json({ error: revoked.error }, 400);
    return c.json({ ok: true });
  });

  app.all("/mcp", (c) => handleMcpRequest(c));
}
