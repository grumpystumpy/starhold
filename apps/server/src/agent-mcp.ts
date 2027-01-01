/**
 * Minimal Streamable HTTP MCP (JSON-RPC). No SDK: Workers stay small.
 */
import type { Context } from "hono";
import {
  consumeAgentRate,
  logAgentAction,
  lookupAgentKey,
  type AgentKeyRecord,
} from "./agent-keys.js";
import {
  AGENT_ACT_MAX,
  getAgentOptions,
  getAgentReports,
  getAgentState,
  runAgentActions,
  type AgentActItem,
} from "./agent-tools.js";
import { agentActNeedsCatalog } from "./agent-actions.js";
import {
  attachStateSections,
  getAgentView,
  parseStateSections,
} from "./agent-reads.js";
import { withUniverse, withUniverseRead } from "./store.js";

const PROTOCOL = "2025-03-26";

const TOOLS = [
  {
    name: "get_state",
    description:
      "Compact commander state: resources, storage, energy, queues, fleets, messages, threats. Pass since=etag to get unchanged. Pass include for detail sections: planets, research, fleets, galaxy, highscores, messages, alliance, market, goals, officers.",
    inputSchema: {
      type: "object",
      properties: {
        since: { type: "string" },
        include: { type: "array" },
        galaxy: { type: "number" },
        system: { type: "number" },
        planetId: { type: "string" },
      },
    },
  },
  {
    name: "get_view",
    description:
      "Player reads that sit outside compact state: universe, galaxy scan results via state include, mail, friends, blocks, market, alliance, highscore categories, class catalog, lobby.",
    inputSchema: {
      type: "object",
      properties: {
        section: { type: "string" },
        galaxy: { type: "number" },
        system: { type: "number" },
        planetId: { type: "string" },
        since: { type: "number" },
      },
      required: ["section"],
    },
  },
  {
    name: "get_options",
    description:
      "What this planet can build, research, or produce now, with costs and times. Affordable only unless all=true.",
    inputSchema: {
      type: "object",
      properties: {
        planetId: { type: "string" },
        all: { type: "boolean" },
      },
    },
  },
  {
    name: "act",
    description:
      "Batch of up to 10 player actions. Optional planet on every action. Research always starts on and pays from the active planet; a different planet fails, so use selectPlanet first. Includes selectPlanet, rename, reorder, fleet missions, gather/spread logistics (preview then confirm with planKey), claims, market, alliance, mail, friends. Same rules as the web UI.",
    inputSchema: {
      type: "object",
      properties: {
        actions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              a: { type: "string" },
              mode: { type: "string" },
              preview: { type: "boolean" },
              planKey: { type: "string" },
              sourcePlanetId: { type: "string" },
              sourcePlanetIds: { type: "array" },
              destPlanetId: { type: "string" },
              destinations: { type: "array" },
              splitEvenly: { type: "boolean" },
            },
          },
        },
      },
      required: ["actions"],
    },
  },
  {
    name: "get_reports",
    description: "Paged battle, spy, or expedition report summaries.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string" },
        page: { type: "number" },
      },
    },
  },
] as const;

interface JsonRpc {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function readBearer(c: Context): string {
  const header = c.req.header("Authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return (match?.[1] ?? header).trim();
}

function rpcResult(id: JsonRpc["id"], result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}

function rpcError(id: JsonRpc["id"], code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function toolText(payload: unknown) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
  };
}

async function callTool(
  key: AgentKeyRecord,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const now = Date.now();
  const playerId = key.playerId;
  switch (name) {
    case "get_state": {
      const since = typeof args.since === "string" ? args.since : undefined;
      const sections = parseStateSections(args.include);
      const payload = await withUniverseRead(
        (universe) => {
          const compact = getAgentState(universe, playerId, sections.length ? undefined : since);
          if ("unchanged" in compact) return compact;
          return attachStateSections(compact, universe, playerId, sections, {
            galaxy: typeof args.galaxy === "number" ? args.galaxy : undefined,
            system: typeof args.system === "number" ? args.system : undefined,
            planetId: typeof args.planetId === "string" ? args.planetId : undefined,
          });
        },
        {
          playerIds: [playerId],
          galaxy: typeof args.galaxy === "number" ? args.galaxy : undefined,
          system: typeof args.system === "number" ? args.system : undefined,
        },
      );
      await logAgentAction({
        keyId: key.id,
        playerId,
        tool: "get_state",
        action: sections.length
          ? `include:${sections.join(",")}`
          : since
            ? `since:${since}`
            : "full",
        ok: true,
        error: null,
        createdAt: now,
      });
      return payload;
    }
    case "get_options": {
      const payload = await withUniverseRead(
        (universe) =>
          getAgentOptions(universe, playerId, {
            planetId: typeof args.planetId === "string" ? args.planetId : undefined,
            planet: typeof args.planet === "string" ? args.planet : undefined,
            all: args.all === true,
          }),
        { playerIds: [playerId] },
      );
      await logAgentAction({
        keyId: key.id,
        playerId,
        tool: "get_options",
        action: args.all === true ? "all" : "affordable",
        ok: true,
        error: null,
        createdAt: now,
      });
      return payload;
    }
    case "act": {
      const raw = Array.isArray(args.actions) ? args.actions : null;
      if (!raw) {
        await logAgentAction({
          keyId: key.id,
          playerId,
          tool: "act",
          action: "invalid",
          ok: false,
          error: "actions array required.",
          createdAt: now,
        });
        return { error: "actions array required." };
      }
      if (raw.length > AGENT_ACT_MAX) {
        await logAgentAction({
          keyId: key.id,
          playerId,
          tool: "act",
          action: "too_many",
          ok: false,
          error: `At most ${AGENT_ACT_MAX} actions.`,
          createdAt: now,
        });
        return { error: `At most ${AGENT_ACT_MAX} actions.` };
      }
      const actions = raw as AgentActItem[];
      const results = await withUniverse(
        (universe) => runAgentActions(universe, playerId, actions),
        agentActNeedsCatalog(actions)
          ? { catalog: true }
          : { playerIds: [playerId] },
      );
      for (let i = 0; i < results.length; i++) {
        const row = results[i]!;
        const item = actions[i] ?? {};
        await logAgentAction({
          keyId: key.id,
          playerId,
          tool: "act",
          action: `${item.a ?? "?"}:${item.id ?? item.itemId ?? item.mission ?? ""}`,
          ok: row.ok,
          error: row.err ?? null,
          createdAt: now,
        });
      }
      return { results };
    }
    case "get_view": {
      const section = typeof args.section === "string" ? args.section : "";
      const payload = await withUniverseRead(
        (universe) =>
          getAgentView(universe, playerId, section, {
            galaxy: typeof args.galaxy === "number" ? args.galaxy : undefined,
            system: typeof args.system === "number" ? args.system : undefined,
            planetId: typeof args.planetId === "string" ? args.planetId : undefined,
            since: typeof args.since === "number" ? args.since : undefined,
          }),
        { playerIds: [playerId], catalog: section === "universe" || section === "lobby" },
      );
      await logAgentAction({
        keyId: key.id,
        playerId,
        tool: "get_view",
        action: section || "missing",
        ok: !("error" in payload),
        error: typeof payload.error === "string" ? payload.error : null,
        createdAt: now,
      });
      return payload;
    }
    case "get_reports": {
      const payload = await withUniverseRead(
        (universe) =>
          getAgentReports(universe, playerId, {
            kind: typeof args.kind === "string" ? args.kind : undefined,
            page: typeof args.page === "number" ? args.page : 0,
          }),
        { playerIds: [playerId] },
      );
      await logAgentAction({
        keyId: key.id,
        playerId,
        tool: "get_reports",
        action: typeof args.kind === "string" ? args.kind : "battle",
        ok: true,
        error: null,
        createdAt: now,
      });
      return payload;
    }
    default:
      return { error: `Unknown tool ${name}` };
  }
}

export async function handleMcpRequest(c: Context): Promise<Response> {
  if (c.req.method === "GET") {
    return c.json({ error: "POST JSON-RPC to /mcp." }, 405);
  }
  const key = await lookupAgentKey(readBearer(c));
  if (!key) {
    return c.json({ error: "Agent key required." }, 401);
  }
  const body = (await c.req.json().catch(() => null)) as JsonRpc | JsonRpc[] | null;
  if (!body) return c.json(rpcError(null, -32700, "Parse error"), 400);
  const calls = Array.isArray(body) ? Math.max(1, body.length) : 1;
  const auth = await consumeAgentRate(key, calls);
  if (!auth.ok) {
    return c.json({ error: auth.error }, auth.status);
  }

  const handleOne = async (msg: JsonRpc) => {
    const method = msg.method ?? "";
    if (method === "notifications/initialized" || method.startsWith("notifications/")) {
      return null;
    }
    if (method === "initialize") {
      return rpcResult(msg.id, {
        protocolVersion: PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: "starhold", version: "0.1.0" },
      });
    }
    if (method === "ping") return rpcResult(msg.id, {});
    if (method === "tools/list") return rpcResult(msg.id, { tools: TOOLS });
    if (method === "tools/call") {
      const params = msg.params ?? {};
      const name = typeof params.name === "string" ? params.name : "";
      const args =
        params.arguments && typeof params.arguments === "object"
          ? (params.arguments as Record<string, unknown>)
          : {};
      if (!TOOLS.some((tool) => tool.name === name)) {
        return rpcError(msg.id, -32601, `Unknown tool ${name}`);
      }
      try {
        const payload = await callTool(auth.key, name, args);
        return rpcResult(msg.id, toolText(payload));
      } catch (err) {
        const message = err instanceof Error ? err.message : "Tool failed.";
        return rpcResult(msg.id, {
          ...toolText({ error: message }),
          isError: true,
        });
      }
    }
    return rpcError(msg.id, -32601, `Unknown method ${method}`);
  };

  if (Array.isArray(body)) {
    const out = [];
    for (const msg of body) {
      const row = await handleOne(msg);
      if (row) out.push(row);
    }
    return c.json(out);
  }
  const row = await handleOne(body);
  if (!row) return c.body(null, 202);
  return c.json(row);
}
