/**
 * Agent API keys. Plaintext is shown once at create. D1 stores only a hash.
 * Memory maps cover local tests with no D1 binding.
 */
import { randomBytes } from "node:crypto";
import { hashToken, newToken } from "./accounts.js";
import type { D1Like } from "./d1-store.js";
import { currentScope } from "./request-context.js";

export const AGENT_KEY_CAP = 5;
export const AGENT_RATE_PER_MIN = 30;
export const AGENT_KEY_PREFIX = "shk_";

export interface AgentKeyRecord {
  id: string;
  accountId: string;
  playerId: string;
  keyHash: string;
  keyPrefix: string;
  label: string;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
  rateWindowStart: number | null;
  rateCount: number;
}

export interface AgentKeyPublic {
  id: string;
  prefix: string;
  label: string;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
}

export interface AgentActionLogRow {
  id: string;
  keyId: string;
  playerId: string;
  tool: string;
  action: string;
  ok: boolean;
  error: string | null;
  createdAt: number;
}

const memoryKeys = new Map<string, AgentKeyRecord>();
const memoryLogs: AgentActionLogRow[] = [];
let tablesReady = false;

const TABLE_SQL = [
  `CREATE TABLE IF NOT EXISTS agent_keys (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    player_id TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    key_prefix TEXT NOT NULL,
    label TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER,
    revoked_at INTEGER,
    rate_window_start INTEGER,
    rate_count INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS agent_keys_account ON agent_keys (account_id)`,
  `CREATE INDEX IF NOT EXISTS agent_keys_hash ON agent_keys (key_hash)`,
  `CREATE TABLE IF NOT EXISTS agent_action_log (
    id TEXT PRIMARY KEY,
    key_id TEXT NOT NULL,
    player_id TEXT NOT NULL,
    tool TEXT NOT NULL,
    action TEXT NOT NULL,
    ok INTEGER NOT NULL,
    error TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS agent_action_log_player ON agent_action_log (player_id, created_at)`,
];

export function resetAgentStoreForTests(): void {
  memoryKeys.clear();
  memoryLogs.length = 0;
  tablesReady = false;
}

export function hashAgentKey(plaintext: string): string {
  return hashToken(`agent:${plaintext}`);
}

export function mintAgentKeyPlaintext(): string {
  return `${AGENT_KEY_PREFIX}${newToken(32)}`;
}

function db(): D1Like | undefined {
  return currentScope()?.db;
}

async function ensureTables(handle: D1Like): Promise<void> {
  if (tablesReady) return;
  for (const sql of TABLE_SQL) {
    await handle.prepare(sql).bind().run();
  }
  tablesReady = true;
}

function fromRow(row: {
  id: string;
  account_id: string;
  player_id: string;
  key_hash: string;
  key_prefix: string;
  label: string;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
  rate_window_start: number | null;
  rate_count: number;
}): AgentKeyRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    playerId: row.player_id,
    keyHash: row.key_hash,
    keyPrefix: row.key_prefix,
    label: row.label,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
    rateWindowStart: row.rate_window_start,
    rateCount: row.rate_count,
  };
}

function publicKey(row: AgentKeyRecord): AgentKeyPublic {
  return {
    id: row.id,
    prefix: row.keyPrefix,
    label: row.label,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
  };
}

async function loadByHash(keyHash: string): Promise<AgentKeyRecord | null> {
  const handle = db();
  if (!handle) {
    for (const row of memoryKeys.values()) {
      if (row.keyHash === keyHash) return row;
    }
    return null;
  }
  await ensureTables(handle);
  const row = await handle
    .prepare(
      `SELECT id, account_id, player_id, key_hash, key_prefix, label, created_at,
              last_used_at, revoked_at, rate_window_start, rate_count
       FROM agent_keys WHERE key_hash = ?`,
    )
    .bind(keyHash)
    .first<Parameters<typeof fromRow>[0]>();
  return row ? fromRow(row) : null;
}

async function saveKey(row: AgentKeyRecord): Promise<void> {
  const handle = db();
  if (!handle) {
    memoryKeys.set(row.id, row);
    return;
  }
  await ensureTables(handle);
  await handle
    .prepare(
      `INSERT INTO agent_keys (
         id, account_id, player_id, key_hash, key_prefix, label, created_at,
         last_used_at, revoked_at, rate_window_start, rate_count
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         last_used_at = excluded.last_used_at,
         revoked_at = excluded.revoked_at,
         rate_window_start = excluded.rate_window_start,
         rate_count = excluded.rate_count`,
    )
    .bind(
      row.id,
      row.accountId,
      row.playerId,
      row.keyHash,
      row.keyPrefix,
      row.label,
      row.createdAt,
      row.lastUsedAt,
      row.revokedAt,
      row.rateWindowStart,
      row.rateCount,
    )
    .run();
}

export async function listAgentKeys(accountId: string): Promise<AgentKeyPublic[]> {
  const handle = db();
  if (!handle) {
    return [...memoryKeys.values()]
      .filter((row) => row.accountId === accountId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(publicKey);
  }
  await ensureTables(handle);
  const result = await handle
    .prepare(
      `SELECT id, account_id, player_id, key_hash, key_prefix, label, created_at,
              last_used_at, revoked_at, rate_window_start, rate_count
       FROM agent_keys WHERE account_id = ? ORDER BY created_at DESC`,
    )
    .bind(accountId)
    .all<Parameters<typeof fromRow>[0]>();
  return (result.results ?? []).map((row) => publicKey(fromRow(row)));
}

export async function createAgentKey(
  accountId: string,
  playerId: string,
  label: string,
  now = Date.now(),
): Promise<
  | { ok: true; key: string; record: AgentKeyPublic }
  | { ok: false; error: string }
> {
  const trimmed = label.trim().slice(0, 40) || "Grok Bot";
  const existing = await listAgentKeys(accountId);
  const live = existing.filter((row) => row.revokedAt == null);
  if (live.length >= AGENT_KEY_CAP) {
    return { ok: false, error: `Agent keys are limited to ${AGENT_KEY_CAP} live keys.` };
  }
  const plaintext = mintAgentKeyPlaintext();
  const record: AgentKeyRecord = {
    id: `agk_${now.toString(36)}_${randomBytes(3).toString("hex")}`,
    accountId,
    playerId,
    keyHash: hashAgentKey(plaintext),
    keyPrefix: plaintext.slice(0, 12),
    label: trimmed,
    createdAt: now,
    lastUsedAt: null,
    revokedAt: null,
    rateWindowStart: null,
    rateCount: 0,
  };
  await saveKey(record);
  return { ok: true, key: plaintext, record: publicKey(record) };
}

export async function revokeAgentKey(
  accountId: string,
  keyId: string,
  now = Date.now(),
): Promise<{ ok: true } | { ok: false; error: string }> {
  const handle = db();
  let row: AgentKeyRecord | null = null;
  if (!handle) {
    row = memoryKeys.get(keyId) ?? null;
  } else {
    await ensureTables(handle);
    const found = await handle
      .prepare(
        `SELECT id, account_id, player_id, key_hash, key_prefix, label, created_at,
                last_used_at, revoked_at, rate_window_start, rate_count
         FROM agent_keys WHERE id = ?`,
      )
      .bind(keyId)
      .first<Parameters<typeof fromRow>[0]>();
    row = found ? fromRow(found) : null;
  }
  if (!row || row.accountId !== accountId) {
    return { ok: false, error: "Unknown agent key." };
  }
  if (row.revokedAt != null) return { ok: true };
  row.revokedAt = now;
  await saveKey(row);
  return { ok: true };
}

export async function authenticateAgentKey(
  plaintext: string,
  now = Date.now(),
): Promise<
  | { ok: true; key: AgentKeyRecord }
  | { ok: false; error: string; status: 401 | 429 }
> {
  if (!plaintext.startsWith(AGENT_KEY_PREFIX) || plaintext.length < 16) {
    return { ok: false, error: "Agent key required.", status: 401 };
  }
  const row = await loadByHash(hashAgentKey(plaintext));
  if (!row || row.revokedAt != null) {
    return { ok: false, error: "Agent key required.", status: 401 };
  }
  const windowStart = row.rateWindowStart ?? 0;
  if (now - windowStart >= 60_000) {
    row.rateWindowStart = now;
    row.rateCount = 1;
  } else {
    row.rateCount += 1;
    if (row.rateCount > AGENT_RATE_PER_MIN) {
      await saveKey(row);
      return { ok: false, error: "Agent rate limit exceeded.", status: 429 };
    }
  }
  row.lastUsedAt = now;
  await saveKey(row);
  return { ok: true, key: row };
}

export async function logAgentAction(row: Omit<AgentActionLogRow, "id">): Promise<void> {
  const entry: AgentActionLogRow = {
    ...row,
    id: `agl_${row.createdAt.toString(36)}_${randomBytes(3).toString("hex")}`,
  };
  const handle = db();
  if (!handle) {
    memoryLogs.push(entry);
    if (memoryLogs.length > 500) memoryLogs.splice(0, memoryLogs.length - 500);
    return;
  }
  await ensureTables(handle);
  await handle
    .prepare(
      `INSERT INTO agent_action_log (id, key_id, player_id, tool, action, ok, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      entry.id,
      entry.keyId,
      entry.playerId,
      entry.tool,
      entry.action,
      entry.ok ? 1 : 0,
      entry.error,
      entry.createdAt,
    )
    .run();
}

export function memoryAgentLogsForTests(): AgentActionLogRow[] {
  return [...memoryLogs];
}

export function memoryAgentKeyHashesForTests(): string[] {
  return [...memoryKeys.values()].map((row) => row.keyHash);
}
