import type { Context, Hono } from "hono";
import { getAccountById, getSession } from "./accounts.js";
import {
  createAgentKey,
  listAgentKeys,
  revokeAgentKey,
} from "./agent-keys.js";
import { handleMcpRequest } from "./agent-mcp.js";
import { readSessionId } from "./cookies.js";

async function sessionAccount(c: Context) {
  const sessionId = readSessionId(c);
  if (!sessionId) return null;
  const session = await getSession(sessionId);
  if (!session) return null;
  const account = await getAccountById(session.accountId);
  if (!account) return null;
  return account;
}

export function mountAgentRoutes(app: Hono): void {
  app.get("/api/account/agent-keys", async (c) => {
    const account = await sessionAccount(c);
    if (!account) return c.json({ error: "Sign in required." }, 401);
    return c.json({ keys: await listAgentKeys(account.id), cap: 5 });
  });

  app.post("/api/account/agent-keys", async (c) => {
    const account = await sessionAccount(c);
    if (!account) return c.json({ error: "Sign in required." }, 401);
    if (!account.playerId) {
      return c.json({ error: "Pick a commander before creating an agent key." }, 400);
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
