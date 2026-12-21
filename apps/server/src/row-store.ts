/**
 * Per-player / per-planet / per-fleet / per-message D1 rows.
 * The legacy kv universe document is never deleted or overwritten here.
 * It stays as the rollback snapshot from before the switch.
 */
import {
  advancePlanetNow,
  combatHallOfFame,
  combatHallOfShame,
  mergeCombatHallOfFame,
  ensureAllianceWars,
  greatestWarsHall,
  ensureSystemVisited,
  ensureUniverseShape,
  highscoresBoard,
  appendHighscoreRankHistory,
  utcHighscoreDay,
  allianceRankBoard,
  categoryHighscoreBoards,
  emptyCategoryHighscores,
  HIGHSCORE_CATEGORY_IDS,
  isHighscoreCategoryId,
  armQuietPirateCull,
  armNoSeasonalBoss,
  isLazyPirateRoster,
  noteLazyPirateRoster,
  budgetScheduledTickAfterLoad,
  MAP_GALAXIES,
  PIRATE_BASES_PER_GALAXY,
  PIRATE_TARGET_BASE_COUNT,
  type AllianceRankEntry,
  type CategoryHighscores,
  type HighscoreCategoryId,
  type AsteroidField,
  type CombatReport,
  type DebrisField,
  type EventLogEntry,
  type ExpeditionReport,
  type FleetMission,
  type HighscoreEntry,
  type HighscoreCache,
  type MessageCategory,
  type AlienBase,
  type PirateBase,
  type PlanetState,
  type PlayerState,
  type EspionageReport,
  type UniverseState,
  UNIVERSE_SCHEMA_VERSION,
  cappedOverduePirateRaidIds,
  MAINTENANCE_INTERVAL_MS,
  HIGHSCORE_CACHE_MS,
  MESSAGE_RETENTION_MS,
  RETENTION_BATCH,
  type PirateRaidCapRow,
} from "@starhold/game";
import type { D1Like, D1RunResult, D1Stmt } from "./d1-store.js";
import { chunkKey, splitChunkText } from "./d1-codec.js";
import type { KvStore } from "./kv.js";
import { addCpu, currentScope } from "./request-context.js";
import { commitPush, drainPush, dropPush, watchPush } from "./push-bridge.js";
import { sliceStamps, splitUniverse, withoutNpcBases, type SliceStamps } from "./universe-docs.js";

export const HIGHSCORE_TTL_MS = HIGHSCORE_CACHE_MS;
export const ROW_LOCK_MS = 2_500;
const CHUNK = 25;
/** D1 rejects a compound SELECT with 6 or more terms. Keep every multi-row write at or under 5. */
const SQL_ROWS = 5;
/** NPC ten-minute player page. Keeps that cron off a full save_players doc read (STARHOLD-D). */
export const NPC_PLAYER_PAGE = 25;
/** Same width as `NPC_AI_SLICE_INTERVAL_MS` in tuning. Even slices grow, odd slices raid. */
const NPC_BASE_SLICE_MS = 10 * 60 * 1000;

export class RowStaleError extends Error {
  constructor() {
    super("Row changed — retrying.");
    this.name = "RowStaleError";
  }
}

/** A mutation could not take its locks. Routes turn this into 503, not a 500. */
export class UniverseBusyError extends Error {
  readonly code = "busy" as const;
  constructor() {
    super("Universe busy — retry in a moment.");
    this.name = "UniverseBusyError";
  }
}

/** The isolate was killed. The lock is left for its TTL and the batch is not retried. */
export class SaveKilledError extends Error {
  constructor() {
    super("Worker killed before the request finished.");
    this.name = "SaveKilledError";
  }
}

let saveAbort: "before-commit" | "after-commit" | null = null;

/** Test hook. Production never sets this. */
export function setSaveAbortForTests(next: "before-commit" | "after-commit" | null): void {
  saveAbort = next;
}

export interface UniverseWork {
  playerIds?: string[];
  planetIds?: Array<string | null | undefined>;
  galaxy?: number;
  system?: number;
  /** Occupied slot at galaxy/system. Its owner is locked with the actor. */
  slot?: number;
  /** System scan touches every owner in that system, so they are locked too. */
  lockSystemOwners?: boolean;
  /** Join: player names and slot coordinates, not planet bodies. */
  catalog?: boolean;
  /** Cron: every owned planet. Does not raid and does not rebuild highscores. */
  maintenance?: boolean;
  /**
   * Highscore page. When the cached board is older than HIGHSCORE_CACHE_MS,
   * this read loads the roster and writes a fresh board. Other pages serve
   * the cache.
   */
  refreshScores?: boolean;
  /**
   * Set by withRowUniverse when a maintenance pass still has a due-fleet
   * backlog. Loads only that batch and skips the highscore rebuild.
   */
  fleetDrain?: boolean;
  /** 10-minute cron: pirate and alien catch-up. Page loads leave this unset. */
  npc?: boolean;
  /** Rollback: every planet, fleet, message, and system. */
  full?: boolean;
  /** Systems to load besides the caller's home and the open galaxy. */
  extraSystems?: Array<[number, number]>;
  /**
   * Oldest due fleet ids chosen for this request. Set by withRowUniverse.
   * Not a caller input.
   */
  dueFleetIds?: string[];
  /**
   * Delete every matching inbox row for this player, including rows that
   * were not loaded into the working set. Never stored on the world doc.
   */
  messagePurge?: { playerId: string; category: MessageCategory };
}

interface MigrateState {
  v: number;
  stage: string;
  cursor: string;
  /** 0 copies once. 1 recopies. The seal pass is the last one and cannot be restarted. */
  pass: number;
  seen: string;
  /** Legacy writes during this pass are mirrored into rows so the copy can finish. */
  seal?: boolean;
}

interface SystemRow {
  galaxy: number;
  system: number;
  version: number;
  asteroids: Record<string, AsteroidField>;
  debris: Record<string, DebrisField>;
}

interface SystemWrite {
  galaxy: number;
  system: number;
  /** 0 means the row is not stored yet. */
  version: number;
  asteroids: Record<string, AsteroidField>;
  debris: Record<string, DebrisField>;
}

interface LoadedRows {
  universe: UniverseState;
  worldVersion: number;
  legacyWorldFormat: boolean;
  playerVersions: Map<string, number>;
  planetVersions: Map<string, number>;
  fleetVersions: Map<string, number>;
  messageVersions: Map<string, number>;
  systemVersions: Map<string, number>;
  /** Planet bodies safe to write back. Stubs used for slot checks are not. */
  fullPlanetIds: Set<string>;
  stubPlanetIds: Set<string>;
  /** Queried by id and absent, so a fleet delete is real. */
  absentPlanetIds: Set<string>;
  loadedSystemKeys: Set<string>;
  fleetSnapshots: Map<string, FleetMission>;
  pendingSystems: SystemWrite[];
  fingerprints: Map<string, string>;
  /** Cheap world-doc fingerprint taken after ensureUniverseShape. Not persisted. */
  worldStamp: string;
  /** Exact shell and roster JSON taken after load, before the request callback. */
  worldParts: WorldParts;
  /** Planet rows as loaded, so a resource-only change can be told apart from growth. */
  planetDocs: Map<string, string>;
  messageKinds: Map<string, string>;
  messageOwners: Map<string, string>;
  /** Loaded report objects. Same reference means the 3KB doc was not edited. */
  messageRefs: Map<string, object>;
  /** Set when a purge must hit D1 even if the loaded window did not change. */
  forceSave: boolean;
  /** Drain pass: leave cached highscore boards untouched. */
  deferScores: boolean;
  /** Report ids a purge removes, including rows outside the loaded window. */
  purgeReportIds: string[];
  messagePurge?: { playerId: string; category: MessageCategory };
  /** Stamp after the request callback. Reused by the save so the walk runs once. */
  worldStampAfter?: string;
  /** World parts from `changed`. The save must not build them again. */
  freshParts?: WorldParts;
  /** Base rows present at load. A save deletes only these when they leave memory. */
  npcBaseVersions: Map<string, number>;
  /** False when this request did not read every save_npc_bases row. */
  npcBasesComplete: boolean;
  /** Galaxy this NPC pass loaded, when the roster was paged. */
  npcBaseGalaxy: number | null;
  npcBodiesAtLoad: number;
  npcBasePhase: "grow" | "raid" | "both" | null;
  npcCursorBefore: string | null;
  npcSimAtBefore: number;
}

const TABLE_SQL = [
  `CREATE TABLE IF NOT EXISTS save_meta (id TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS save_world (id TEXT PRIMARY KEY, version INTEGER NOT NULL, doc TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS save_players (id TEXT PRIMARY KEY, version INTEGER NOT NULL, doc TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS save_planets (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, galaxy INTEGER NOT NULL,
    system INTEGER NOT NULL, slot INTEGER NOT NULL, kind TEXT NOT NULL,
    version INTEGER NOT NULL, doc TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS save_planets_owner ON save_planets (owner_id)`,
  `CREATE INDEX IF NOT EXISTS save_planets_system ON save_planets (galaxy, system)`,
  `CREATE TABLE IF NOT EXISTS save_fleets (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, target_owner_id TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL, doc TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS save_fleets_owner ON save_fleets (owner_id)`,
  `CREATE INDEX IF NOT EXISTS save_fleets_target ON save_fleets (target_owner_id)`,
  `CREATE TABLE IF NOT EXISTS save_messages (
    id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, defender_id TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL, version INTEGER NOT NULL, doc TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS save_messages_owner ON save_messages (owner_id)`,
  `CREATE INDEX IF NOT EXISTS save_messages_defender ON save_messages (defender_id)`,
  `CREATE TABLE IF NOT EXISTS save_systems (
    galaxy INTEGER NOT NULL, system INTEGER NOT NULL, version INTEGER NOT NULL,
    asteroids TEXT NOT NULL, debris TEXT NOT NULL, PRIMARY KEY (galaxy, system))`,
  `CREATE TABLE IF NOT EXISTS save_highscores (
    id TEXT PRIMARY KEY, built_at INTEGER NOT NULL, doc TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS save_commander_mail (
    id TEXT PRIMARY KEY, to_player_id TEXT NOT NULL, from_player_id TEXT NOT NULL,
    created_at INTEGER NOT NULL, doc TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS save_commander_mail_to ON save_commander_mail (to_player_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS save_npc_bases (
    kind TEXT NOT NULL, galaxy INTEGER NOT NULL, destroyed INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (kind, galaxy))`,
  `CREATE INDEX IF NOT EXISTS save_npc_bases_destroyed ON save_npc_bases (destroyed)`,
  `CREATE TABLE IF NOT EXISTS save_assert (ok INTEGER NOT NULL CHECK (ok = 1))`,
];

const OMIT_KEYS = new Set([
  "resources",
  "lastTickAt",
  "lastAiSimAt",
  "remainingSeconds",
  "skipNpcRaids",
  "skipPirateTopUp",
  "capOverduePirateRaids",
  "pirateRaidCapRows",
]);

/** Newest rows the per-player view reads. Wider loads stay unbounded. */
const REPORT_WINDOW = 12;
const EVENT_WINDOW = 100;
const HOSTILE_FLEET_WINDOW = 20;

const WORLD_STAMP_SKIP = new Set<string>([
  ...OMIT_KEYS,
  "players",
  "planets",
  "fleets",
  "reports",
  "spyReports",
  "expeditionReports",
  "asteroids",
  "debris",
  "pirateBases",
  "alienBases",
]);

const parseJson = JSON.parse;
const stringifyJson = JSON.stringify;

function timedParse<T>(text: string): T {
  const started = performance.now();
  try {
    return parseJson(text) as T;
  } finally {
    addCpu(performance.now() - started);
  }
}

function timedStringify(value: unknown): string {
  const started = performance.now();
  try {
    return stringifyJson(value);
  } finally {
    addCpu(performance.now() - started);
  }
}

function stable(value: unknown): string {
  const started = performance.now();
  try {
    return stringifyJson(value, (key, inner) => {
      if (OMIT_KEYS.has(key)) return undefined;
      // A quiet tick writes swarmProduce: null onto fleets that never had a job.
      if (key === "swarmProduce" && inner == null) return undefined;
      return inner;
    });
  } finally {
    addCpu(performance.now() - started);
  }
}

const LAZY_ROSTER_MIN = 64_000;
const BASE_ID = /"(pir:\d+:\d+:\d+|aln:\d+:\d+:\d+)":\{/g;
const WORLD_PACK = "SH2\n";
let rosterSerial = 0;

function scanTopLevelBases(str: string): Record<string, number> {
  const at: Record<string, number> = {};
  let depth = 0;
  let inStr = false;
  let esc = false;
  let keyStart = -1;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (inStr) {
      if (esc) esc = false;
      else if (c === 92) esc = true;
      else if (c === 34) inStr = false;
      continue;
    }
    if (c === 34) {
      inStr = true;
      if (depth === 1) keyStart = i + 1;
    } else if (c === 123) {
      if (depth === 1 && keyStart >= 0) {
        at[str.slice(keyStart, i - 2)] = i;
      }
      depth++;
      keyStart = -1;
    } else if (c === 125) {
      depth--;
      keyStart = -1;
    } else if (depth === 1 && c === 44) {
      keyStart = -1;
    }
  }
  return at;
}

interface LazyRoster {
  doc: string;
  start: number;
  end: number;
  /** Set when the exact JSON is already a standalone string. */
  raw: string | null;
  /** Identity of the untouched text. Not the text itself. */
  key: string;
  values: Map<string, unknown>;
  deleted: Set<string>;
  added: Set<string>;
  ids: string[] | null;
  idSet: Set<string> | null;
  /** JSON object of id → `{` offset, sliced off the world doc. Empty when absent. */
  index: string;
}

const lazyRosters = new WeakMap<object, LazyRoster>();

function sliceBaseAt(doc: string, start: number, end: number, id: string): string | null {
  const token = `${JSON.stringify(id)}:`;
  let at = doc.indexOf(token, start);
  if (at < 0 || at >= end) return null;
  let i = at + token.length;
  if (doc[i] !== "{") return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (; i < end; i++) {
    const c = doc[i]!;
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === "\"") inStr = false;
      continue;
    }
    if (c === "\"") inStr = true;
    else if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) return doc.slice(at + token.length, i + 1);
    }
  }
  return null;
}

function readObject(doc: string, open: number, end: number): string | null {
  if (doc[open] !== "{") return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = open; i < end; i++) {
    const c = doc[i]!;
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === "\"") inStr = false;
      continue;
    }
    if (c === "\"") inStr = true;
    else if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) return doc.slice(open, i + 1);
    }
  }
  return null;
}

function offsetOf(state: LazyRoster, id: string): number | null {
  if (!state.index || state.index === "{}") {
    const raw = state.raw ?? state.doc.slice(state.start, state.end);
    state.index = rosterIndexText(raw);
  }
  const token = `"${id}":`;
  const at = state.index.indexOf(token);
  if (at < 0) return null;
  let n = 0;
  let i = at + token.length;
  for (; i < state.index.length; i++) {
    const c = state.index.charCodeAt(i);
    if (c < 48 || c > 57) break;
    n = n * 10 + c - 48;
  }
  return i === at + token.length ? null : n;
}

function objectSlice(state: LazyRoster, id: string): string | null {
  if (state.index && state.index !== "{}") {
    const rel = offsetOf(state, id);
    if (rel == null) return null;
    return readObject(state.doc, state.start + rel, state.end);
  }
  return sliceBaseAt(state.doc, state.start, state.end, id);
}

function rosterIds(state: LazyRoster): string[] {
  if (state.ids) return state.ids;
  let ids: string[];
  if (state.index && state.index !== "{}") {
    try {
      ids = Object.keys(parseJson(state.index));
    } catch {
      const raw = state.raw ?? state.doc.slice(state.start, state.end);
      if (state.raw == null) state.raw = raw;
      ids = [];
      BASE_ID.lastIndex = 0;
      for (const match of raw.matchAll(BASE_ID)) ids.push(match[1]!);
    }
  } else {
    const raw = state.raw ?? state.doc.slice(state.start, state.end);
    if (state.raw == null) state.raw = raw;
    ids = [];
    BASE_ID.lastIndex = 0;
    for (const match of raw.matchAll(BASE_ID)) ids.push(match[1]!);
  }
  state.ids = ids;
  state.idSet = new Set(ids);
  for (const id of state.deleted) state.idSet.delete(id);
  for (const id of state.added) state.idSet.add(id);
  return ids;
}

function lazyRoster(
  doc: string,
  start: number,
  end: number,
  kind: "pirate" | "alien",
  indexStart: number,
  indexEnd: number,
  indexText?: string,
): object {
  const state: LazyRoster = {
    doc,
    start,
    end,
    raw: doc.length === end - start ? doc : null,
    key: `\u0000roster:${++rosterSerial}`,
    values: new Map(),
    deleted: new Set(),
    added: new Set(),
    ids: null,
    idSet: null,
    index: indexText ?? (indexEnd > indexStart ? doc.slice(indexStart, indexEnd) : ""),
  };
  const knownId = (prop: string) =>
    state.index && state.index !== "{}"
      ? offsetOf(state, prop) != null
      : state.idSet
        ? state.idSet.has(prop)
        : sliceBaseAt(state.doc, state.start, state.end, prop) != null;
  const proxy = new Proxy({} as Record<string, unknown>, {
    get(_target, prop) {
      if (typeof prop !== "string") return undefined;
      if (state.deleted.has(prop)) return undefined;
      if (state.values.has(prop)) return state.values.get(prop);
      const slice = objectSlice(state, prop);
      if (slice == null) return undefined;
      const value = parseJson(slice);
      state.values.set(prop, value);
      return value;
    },
    set(_target, prop, value) {
      if (typeof prop !== "string") return false;
      state.deleted.delete(prop);
      const known = knownId(prop);
      state.values.set(prop, value);
      if (!known) {
        state.added.add(prop);
        state.idSet?.add(prop);
      }
      return true;
    },
    deleteProperty(_target, prop) {
      if (typeof prop !== "string") return false;
      state.deleted.add(prop);
      state.added.delete(prop);
      state.values.delete(prop);
      state.idSet?.delete(prop);
      return true;
    },
    has(_target, prop) {
      if (typeof prop !== "string") return false;
      if (state.deleted.has(prop)) return false;
      if (state.values.has(prop) || state.added.has(prop)) return true;
      return knownId(prop);
    },
    ownKeys() {
      const ids = rosterIds(state).filter((id) => !state.deleted.has(id));
      for (const id of state.added) if (!ids.includes(id)) ids.push(id);
      return ids;
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop !== "string") return undefined;
      if (state.deleted.has(prop)) return undefined;
      if (state.ids && !state.added.has(prop) && !state.ids.includes(prop) && !state.values.has(prop)) {
        return undefined;
      }
      if (!state.ids && state.index && state.index !== "{}" && !state.added.has(prop) && !state.values.has(prop)) {
        if (offsetOf(state, prop) == null) return undefined;
      }
      return { configurable: true, enumerable: true, writable: true };
    },
  });
  lazyRosters.set(proxy, state);
  if (kind === "pirate") noteLazyPirateRoster(proxy);
  return proxy;
}

function adoptText(raw: string, kind: "pirate" | "alien"): object {
  if (raw.length < LAZY_ROSTER_MIN) return parseJson(raw) as object;
  return lazyRoster(raw, 0, raw.length, kind, 0, 0);
}

function adoptBases(value: unknown, kind: "pirate" | "alien"): object {
  if (typeof value === "string") return adoptText(value, kind);
  if (value && typeof value === "object") return value;
  return {};
}

function rosterWithinCap(roster: NonNullable<UniverseState["npcRoster"]>): boolean {
  if (roster.destroyed > 0) return false;
  if (roster.living > PIRATE_TARGET_BASE_COUNT) return false;
  for (let galaxy = 1; galaxy < roster.perGalaxy.length; galaxy++) {
    if ((roster.perGalaxy[galaxy] ?? 0) > PIRATE_BASES_PER_GALAXY) return false;
  }
  return true;
}

function summarizeBases(bases: object | undefined): NonNullable<UniverseState["npcRoster"]> {
  const perGalaxy = new Array<number>(MAP_GALAXIES + 1).fill(0);
  let living = 0;
  let destroyed = 0;
  let boss = false;
  for (const base of Object.values(bases ?? {}) as Array<{
    destroyedAt?: number | null;
    seasonalBoss?: boolean;
    coords?: { galaxy?: number };
  }>) {
    if (!base) continue;
    if (base.seasonalBoss) boss = true;
    if (base.destroyedAt != null) {
      destroyed += 1;
      continue;
    }
    living += 1;
    const galaxy = base.coords?.galaxy ?? 0;
    if (galaxy >= 1 && galaxy <= MAP_GALAXIES && !base.seasonalBoss) perGalaxy[galaxy] += 1;
  }
  return { living, perGalaxy, destroyed, boss };
}

function basesUnchanged(state: LazyRoster): boolean {
  if (state.deleted.size > 0 || state.added.size > 0) return false;
  for (const [id, value] of state.values) {
    const slice = objectSlice(state, id);
    if (slice == null || stringifyJson(value) !== slice) return false;
  }
  return true;
}

function rebuildBases(state: LazyRoster, bases: object): string {
  const raw = state.raw ?? state.doc.slice(state.start, state.end);
  const merged = parseJson(raw) as Record<string, unknown>;
  for (const id of Object.keys(merged)) {
    if (state.deleted.has(id)) delete merged[id];
  }
  for (const [id, value] of state.values) {
    if (!state.deleted.has(id)) merged[id] = value;
  }
  for (const id of state.added) {
    const value = (bases as Record<string, unknown>)[id];
    if (!state.deleted.has(id)) merged[id] = value;
  }
  return stringifyJson(merged);
}

/** Exact JSON when a write needs it. Quiet checks use rosterKey and do not copy. */
function rosterJson(bases: object | undefined): string {
  if (!bases) return "{}";
  const state = lazyRosters.get(bases);
  if (!state) return stringifyJson(bases);
  if (!basesUnchanged(state)) {
    const next = rebuildBases(state, bases);
    state.raw = next;
    state.doc = next;
    state.start = 0;
    state.end = next.length;
    state.key = next;
    state.index = "";
    state.ids = null;
    state.idSet = null;
    state.deleted.clear();
    state.added.clear();
    return next;
  }
  if (state.raw == null) state.raw = state.doc.slice(state.start, state.end);
  return state.raw;
}

/** Stable identity. Unchanged lazy text keeps its key and is not copied. */
function rosterKey(bases: object | undefined): string {
  if (!bases) return "{}";
  const state = lazyRosters.get(bases);
  if (!state) return stringifyJson(bases);
  if (!basesUnchanged(state)) return rosterJson(bases);
  return state.key;
}

function takeSpan(doc: string, cursor: { n: number }): { start: number; end: number } {
  const nl = doc.indexOf("\n", cursor.n);
  const len = Number(doc.slice(cursor.n, nl));
  const start = nl + 1;
  const end = start + len;
  cursor.n = end;
  return { start, end };
}

function shellJson(universe: UniverseState): string {
  const shell: Record<string, unknown> = {};
  const source = universe as unknown as Record<string, unknown>;
  for (const key of Object.keys(source).sort()) {
    if (WORLD_STAMP_SKIP.has(key)) continue;
    shell[key] = source[key];
  }
  return stringifyJson(shell);
}

interface WorldParts {
  shell: string;
  pirate: string;
  alien: string;
}

function worldParts(universe: UniverseState): WorldParts {
  const started = performance.now();
  try {
    // Bodies live in save_npc_bases; worldText writes empty payloads.
    // Hashing the in-memory maps would make every page load look like a write.
    return {
      shell: shellJson(universe),
      pirate: "{}",
      alien: "{}",
    };
  } finally {
    addCpu(performance.now() - started);
  }
}

function sameParts(a: WorldParts, b: WorldParts): boolean {
  return a.shell === b.shell && a.pirate === b.pirate && a.alien === b.alien;
}

function rosterIndexText(raw: string, expectedCount?: number): string {
  if (raw.length < LAZY_ROSTER_MIN) return "{}";
  const at: Record<string, number> = {};
  BASE_ID.lastIndex = 0;
  for (const match of raw.matchAll(BASE_ID)) {
    const index = match.index ?? 0;
    at[match[1]!] = index + match[0].length - 1;
  }
  if (expectedCount != null && Object.keys(at).length !== expectedCount) {
    return stringifyJson(scanTopLevelBases(raw));
  }
  return stringifyJson(at);
}

async function run(db: D1Like, sql: string, ...values: unknown[]): Promise<number> {
  const result = await db.prepare(sql).bind(...values).run();
  return result.meta?.changes ?? 0;
}

async function first<T>(db: D1Like, sql: string, ...values: unknown[]): Promise<T | null> {
  return db.prepare(sql).bind(...values).first<T>();
}

async function all<T>(db: D1Like, sql: string, ...values: unknown[]): Promise<T[]> {
  const rows = await db.prepare(sql).bind(...values).all<T>();
  return rows.results ?? [];
}

async function batchAll<T>(
  db: D1Like,
  queries: Array<{ sql: string; values?: unknown[] }>,
): Promise<T[][]> {
  if (!queries.length) return [];
  const results = await db.batch(
    queries.map(({ sql, values = [] }) => db.prepare(sql).bind(...values)),
  );
  return results.map(
    (result) => (result as D1RunResult & { results?: T[] }).results ?? [],
  );
}

const schemaReady = new WeakSet<object>();
const migrationReady = new WeakSet<object>();
/** After a done check, skip D1 until this time. One re-check per minute per database. */
const migrationFreshUntil = new WeakMap<object, number>();
const MIGRATION_RECHECK_MS = 60_000;
let migrationNow = (): number => Date.now();

/** Test hook. Production uses Date.now. */
export function setMigrationClockForTests(next: (() => number) | null): void {
  migrationNow = next ?? (() => Date.now());
}

export async function ensureRowTables(db: D1Like): Promise<void> {
  if (schemaReady.has(db)) return;
  await db.batch(TABLE_SQL.map((sql) => db.prepare(sql).bind()));
  schemaReady.add(db);
}

async function readMigrate(db: D1Like): Promise<MigrateState> {
  const row = await first<{ value: string }>(
    db,
    "SELECT value FROM save_meta WHERE id = ?",
    "migration",
  );
  if (!row) return { v: 0, stage: "world", cursor: "", pass: 0, seen: "" };
  try {
    const parsed = timedParse(row.value) as MigrateState;
    return {
      v: parsed.v ?? 0,
      stage: parsed.stage || "world",
      cursor: parsed.cursor || "",
      pass: parsed.pass ?? 0,
      seen: parsed.seen ?? "",
      seal: Boolean(parsed.seal),
    };
  } catch {
    return { v: 0, stage: "world", cursor: "", pass: 0, seen: "" };
  }
}

async function writeMigrate(db: D1Like, state: MigrateState): Promise<void> {
  await run(
    db,
    "INSERT INTO save_meta (id, value) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value",
    "migration",
    timedStringify(state),
  );
}

export async function migrationDone(db: D1Like): Promise<boolean> {
  const freshUntil = migrationFreshUntil.get(db);
  if (freshUntil != null && migrationNow() < freshUntil) return true;
  if (migrationReady.has(db) && freshUntil == null) {
    migrationFreshUntil.set(db, migrationNow() + MIGRATION_RECHECK_MS);
    return true;
  }
  await ensureRowTables(db);
  const state = await readMigrate(db);
  if (state.v >= 1) {
    migrationReady.add(db);
    migrationFreshUntil.set(db, migrationNow() + MIGRATION_RECHECK_MS);
    return true;
  }
  migrationReady.delete(db);
  migrationFreshUntil.delete(db);
  return false;
}

/** Another copy, used when the legacy document changed during the last pass. */
export async function rewindMigration(db: D1Like, seen: string): Promise<void> {
  migrationReady.delete(db);
  migrationFreshUntil.delete(db);
  await writeMigrate(db, { v: 0, stage: "world", cursor: "", pass: 1, seen });
}

export function highscoreCacheExpired(builtAt: number, now = Date.now()): boolean {
  return now - builtAt >= HIGHSCORE_TTL_MS;
}

export async function readCombatReportByShareCode(
  db: D1Like,
  shareCode: string,
): Promise<CombatReport | null> {
  const row = await first<{ doc: string }>(
    db,
    `SELECT doc FROM save_messages
     WHERE kind = 'report' AND json_extract(doc, '$.shareCode') = ?
     LIMIT 1`,
    shareCode,
  );
  return row ? (timedParse(row.doc) as CombatReport) : null;
}

export function shouldWritePackedWorld(): boolean {
  // Set this flag for a rollback window when the prior release must read the
  // world row. It is off by default so the packed CPU path stays enabled.
  return process.env.STARHOLD_OLD_WORLD_DOC !== "1";
}

function worldDoc(universe: UniverseState): UniverseState {
  // Keep aiCatchUpCursor durable so the NPC cron resumes after each row save.
  // Base bodies stay on save_npc_bases. The maps on this document stay empty.
  const doc = withoutNpcBases({
    ...universe,
    players: {},
    planets: {},
    fleets: {},
    reports: {},
    spyReports: {},
    expeditionReports: {},
    asteroids: {},
    debris: {},
  });
  delete doc.skipNpcRaids;
  delete doc.skipPirateTopUp;
  delete doc.capOverduePirateRaids;
  delete doc.pirateRaidCapRows;
  return doc;
}

function worldText(universe: UniverseState): string {
  // Packed shell plus empty roster payloads keep a cold read off a full parse.
  // Live pirate and alien bodies are written to save_npc_bases, not this document.
  const started = performance.now();
  try {
    if (!universe.npcRoster) {
      universe.npcRoster = summarizeBases(universe.pirateBases);
    }
    const shellText = stringifyJson(worldDoc(universe));
    const pirate = "{}";
    const alien = "{}";
    if (shouldWritePackedWorld()) {
      const pirateAt = rosterIndexText(pirate, 0);
      const alienAt = rosterIndexText(alien);
      return `${WORLD_PACK}${shellText.length}\n${shellText}${pirateAt.length}\n${pirateAt}${pirate.length}\n${pirate}${alienAt.length}\n${alienAt}${alien.length}\n${alien}`;
    }
    if (shellText === "{}") {
      return `{"pirateBases":{},"alienBases":{}}`;
    }
    return `${shellText.slice(0, -1)},"pirateBases":{},"alienBases":{}}`;
  } finally {
    addCpu(performance.now() - started);
  }
}

function playerDoc(player: PlayerState): PlayerState {
  return { ...player, eventLog: [] };
}

interface MessageDraft {
  id: string;
  owner: string;
  defender: string;
  kind: string;
  doc: unknown;
}

function messageDrafts(universe: UniverseState): MessageDraft[] {
  const rows: MessageDraft[] = [];
  for (const report of Object.values(universe.reports ?? {})) {
    rows.push({
      id: report.id,
      owner: report.attackerPlayerId,
      defender: report.defenderPlayerId ?? "",
      kind: "report",
      doc: report,
    });
  }
  for (const report of Object.values(universe.spyReports ?? {})) {
    rows.push({
      id: report.id,
      owner: report.spyPlayerId,
      defender: "",
      kind: "spy",
      doc: report,
    });
  }
  for (const report of Object.values(universe.expeditionReports ?? {})) {
    rows.push({
      id: report.id,
      owner: report.playerId,
      defender: "",
      kind: "expedition",
      doc: report,
    });
  }
  for (const player of Object.values(universe.players)) {
    for (const event of player.eventLog ?? []) {
      rows.push({
        id: `${player.id}:${event.id}`,
        owner: player.id,
        defender: "",
        kind: "event",
        doc: event,
      });
    }
  }
  rows.sort((a, b) => a.id.localeCompare(b.id));
  return rows;
}

function systemDrafts(universe: UniverseState): SystemRow[] {
  const map = new Map<string, SystemRow>();
  const bucket = (galaxy: number, system: number) => {
    const key = `${galaxy}:${system}`;
    let row = map.get(key);
    if (!row) {
      row = { galaxy, system, version: 1, asteroids: {}, debris: {} };
      map.set(key, row);
    }
    return row;
  };
  for (const [id, field] of Object.entries(universe.asteroids ?? {})) {
    bucket(field.coords.galaxy, field.coords.system).asteroids[id] = field;
  }
  for (const [id, field] of Object.entries(universe.debris ?? {})) {
    bucket(field.coords.galaxy, field.coords.system).debris[id] = field;
  }
  return [...map.values()].sort((a, b) => a.galaxy - b.galaxy || a.system - b.system);
}

function queue(db: D1Like, stmts: D1Stmt[], sql: string, values: unknown[]): void {
  stmts.push(bind(db, sql, values));
}

interface NpcGalaxyDraft {
  key: string;
  kind: "pirate" | "alien";
  galaxy: number;
  destroyed: number;
  doc: string;
}

function galaxyKey(kind: "pirate" | "alien", galaxy: number): string {
  return `${kind}:${galaxy}`;
}

function sortedGalaxyDoc(bases: Record<string, PirateBase | AlienBase>): string {
  const sorted: Record<string, PirateBase | AlienBase> = {};
  for (const id of Object.keys(bases).sort()) sorted[id] = bases[id]!;
  return timedStringify(sorted);
}

function npcGalaxyDrafts(universe: UniverseState): NpcGalaxyDraft[] {
  const pirates = new Map<number, Record<string, PirateBase>>();
  const aliens = new Map<number, Record<string, AlienBase>>();
  for (const base of Object.values(universe.pirateBases ?? {})) {
    if (!base?.id) continue;
    const galaxy = base.coords?.galaxy ?? 0;
    const bucket = pirates.get(galaxy) ?? {};
    bucket[base.id] = base;
    pirates.set(galaxy, bucket);
  }
  for (const base of Object.values(universe.alienBases ?? {})) {
    if (!base?.id) continue;
    const galaxy = base.coords?.galaxy ?? 0;
    const bucket = aliens.get(galaxy) ?? {};
    bucket[base.id] = base;
    aliens.set(galaxy, bucket);
  }
  const rows: NpcGalaxyDraft[] = [];
  const push = (
    kind: "pirate" | "alien",
    galaxy: number,
    bases: Record<string, PirateBase | AlienBase>,
  ) => {
    const destroyed = Object.values(bases).some((base) => base.destroyedAt != null) ? 1 : 0;
    rows.push({
      key: galaxyKey(kind, galaxy),
      kind,
      galaxy,
      destroyed,
      doc: sortedGalaxyDoc(bases),
    });
  };
  for (const [galaxy, bases] of pirates) push("pirate", galaxy, bases);
  for (const [galaxy, bases] of aliens) push("alien", galaxy, bases);
  rows.sort((a, b) => a.key.localeCompare(b.key));
  return rows;
}

function noteNpcBaseCount(universe: UniverseState): void {
  universe.npcBaseCount =
    Object.keys(universe.pirateBases ?? {}).length + Object.keys(universe.alienBases ?? {}).length;
}

function queueNpcGalaxyUpsert(db: D1Like, stmts: D1Stmt[], row: NpcGalaxyDraft, version: number): void {
  queue(
    db,
    stmts,
    `INSERT INTO save_npc_bases (kind, galaxy, destroyed, version, doc)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(kind, galaxy) DO UPDATE SET
       destroyed = excluded.destroyed, doc = excluded.doc, version = excluded.version
     WHERE save_npc_bases.version <= excluded.version`,
    [row.kind, row.galaxy, row.destroyed, version, row.doc],
  );
}

/** Legacy mirror has the whole universe in memory, so a missing galaxy is a real delete. */
async function queueNpcBaseMirror(
  db: D1Like,
  stmts: D1Stmt[],
  universe: UniverseState,
  previous: UniverseState | null,
): Promise<void> {
  noteNpcBaseCount(universe);
  const live = new Map(npcGalaxyDrafts(universe).map((row) => [row.key, row]));
  const prior = previous ? new Map(npcGalaxyDrafts(previous).map((row) => [row.key, row])) : null;
  const seen = new Set<string>();
  if (prior) {
    for (const [key, row] of prior) {
      seen.add(key);
      const next = live.get(key);
      if (!next) {
        queue(
          db,
          stmts,
          "DELETE FROM save_npc_bases WHERE kind = ? AND galaxy = ? AND version <= 2",
          [row.kind, row.galaxy],
        );
      } else if (next.doc !== row.doc) {
        queueNpcGalaxyUpsert(db, stmts, next, 2);
      }
    }
  } else {
    const stored = await all<{ kind: string; galaxy: number }>(
      db,
      "SELECT kind, galaxy FROM save_npc_bases",
    );
    for (const row of stored) {
      const key = galaxyKey(row.kind === "alien" ? "alien" : "pirate", row.galaxy);
      seen.add(key);
      if (!live.has(key)) {
        queue(
          db,
          stmts,
          "DELETE FROM save_npc_bases WHERE kind = ? AND galaxy = ? AND version <= 2",
          [row.kind, row.galaxy],
        );
      }
    }
  }
  for (const [key, row] of live) {
    if (!seen.has(key)) queueNpcGalaxyUpsert(db, stmts, row, 2);
  }
}

function queueWorld(db: D1Like, stmts: D1Stmt[], universe: UniverseState): void {
  queue(
    db,
    stmts,
    `INSERT INTO save_world (id, version, doc) VALUES ('world', 2, ?)
     ON CONFLICT(id) DO UPDATE SET doc = excluded.doc, version = excluded.version
     WHERE save_world.version <= excluded.version`,
    [worldText(universe)],
  );
}

function queuePlayer(db: D1Like, stmts: D1Stmt[], player: PlayerState): void {
  queue(
    db,
    stmts,
    `INSERT INTO save_players (id, version, doc) VALUES (?, 2, ?)
     ON CONFLICT(id) DO UPDATE SET doc = excluded.doc, version = excluded.version
     WHERE save_players.version <= excluded.version`,
    [player.id, timedStringify(playerDoc(player))],
  );
}

function queuePlanet(db: D1Like, stmts: D1Stmt[], planet: PlanetState): void {
  queue(
    db,
    stmts,
    `INSERT INTO save_planets (id, owner_id, galaxy, system, slot, kind, version, doc)
     VALUES (?, ?, ?, ?, ?, ?, 2, ?)
     ON CONFLICT(id) DO UPDATE SET
       owner_id = excluded.owner_id, galaxy = excluded.galaxy, system = excluded.system,
       slot = excluded.slot, kind = excluded.kind, doc = excluded.doc, version = excluded.version
     WHERE save_planets.version <= excluded.version`,
    [
      planet.id,
      planet.ownerPlayerId || "",
      planet.coords.galaxy,
      planet.coords.system,
      planet.coords.slot,
      planet.kind ?? "planet",
      timedStringify(planet),
    ],
  );
}

function queueFleet(db: D1Like, stmts: D1Stmt[], fleet: FleetMission): void {
  queue(
    db,
    stmts,
    `INSERT INTO save_fleets (id, owner_id, target_owner_id, version, doc)
     VALUES (?, ?, ?, 2, ?)
     ON CONFLICT(id) DO UPDATE SET
       owner_id = excluded.owner_id, target_owner_id = excluded.target_owner_id,
       doc = excluded.doc, version = excluded.version
     WHERE save_fleets.version <= excluded.version`,
    [fleet.id, fleet.ownerPlayerId, fleet.targetPlayerId || "", timedStringify(fleet)],
  );
}

function queueMessage(db: D1Like, stmts: D1Stmt[], row: MessageDraft): void {
  queue(
    db,
    stmts,
    `INSERT INTO save_messages (id, owner_id, defender_id, kind, version, doc)
     VALUES (?, ?, ?, ?, 2, ?)
     ON CONFLICT(id) DO UPDATE SET
       owner_id = excluded.owner_id, defender_id = excluded.defender_id,
       kind = excluded.kind, doc = excluded.doc, version = excluded.version
     WHERE save_messages.version <= excluded.version`,
    [row.id, row.owner, row.defender, row.kind, timedStringify(row.doc)],
  );
}

function queueSystem(db: D1Like, stmts: D1Stmt[], row: SystemRow): void {
  queue(
    db,
    stmts,
    `INSERT INTO save_systems (galaxy, system, version, asteroids, debris)
     VALUES (?, ?, 2, ?, ?)
     ON CONFLICT(galaxy, system) DO UPDATE SET
       asteroids = excluded.asteroids, debris = excluded.debris, version = excluded.version
     WHERE save_systems.version <= excluded.version`,
    [row.galaxy, row.system, timedStringify(row.asteroids), timedStringify(row.debris)],
  );
}

function changedStampIds(before: Record<string, string>, after: Record<string, string>): string[] {
  const ids = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...ids].filter((id) => before[id] !== after[id]).sort();
}

function unownedPlanets(universe: UniverseState): PlanetState[] {
  return Object.values(universe.planets).filter((planet) => {
    const owner = planet.ownerPlayerId;
    return !owner || !universe.players[owner];
  });
}

function sameJson(left: unknown, right: unknown): boolean {
  return stable(left) === stable(right);
}

function queuePlayerMirror(db: D1Like, stmts: D1Stmt[], universe: UniverseState, id: string): void {
  queue(db, stmts, "DELETE FROM save_planets WHERE owner_id = ? AND version <= 2", [id]);
  queue(db, stmts, "DELETE FROM save_fleets WHERE owner_id = ? AND version <= 2", [id]);
  queue(db, stmts, "DELETE FROM save_messages WHERE owner_id = ? AND version <= 2", [id]);
  const player = universe.players[id];
  if (!player) {
    queue(db, stmts, "DELETE FROM save_players WHERE id = ? AND version <= 2", [id]);
    return;
  }
  queuePlayer(db, stmts, player);
  for (const planet of Object.values(universe.planets)) {
    if (planet.ownerPlayerId === id) queuePlanet(db, stmts, planet);
  }
  for (const fleet of Object.values(universe.fleets ?? {})) {
    if (fleet.ownerPlayerId === id) queueFleet(db, stmts, fleet);
  }
  for (const row of messageDrafts(universe)) {
    if (row.owner === id) queueMessage(db, stmts, row);
  }
}

async function queueSystemMirror(
  db: D1Like,
  stmts: D1Stmt[],
  universe: UniverseState,
  previous: UniverseState | null,
): Promise<void> {
  const next = new Map(systemDrafts(universe).map((row) => [`${row.galaxy}:${row.system}`, row]));
  if (previous) {
    const prior = new Map(systemDrafts(previous).map((row) => [`${row.galaxy}:${row.system}`, row]));
    for (const [key, row] of prior) {
      const live = next.get(key);
      if (!live) {
        queue(db, stmts, "DELETE FROM save_systems WHERE galaxy = ? AND system = ? AND version <= 2", [row.galaxy, row.system]);
      } else if (!sameJson(live.asteroids, row.asteroids) || !sameJson(live.debris, row.debris)) {
        queueSystem(db, stmts, live);
      }
      next.delete(key);
    }
    for (const row of next.values()) queueSystem(db, stmts, row);
    return;
  }
  const stored = await all<{ galaxy: number; system: number; asteroids: string; debris: string }>(
    db,
    "SELECT galaxy, system, asteroids, debris FROM save_systems",
  );
  const seen = new Set<string>();
  for (const row of stored) {
    const key = `${row.galaxy}:${row.system}`;
    seen.add(key);
    const live = next.get(key);
    if (!live) {
      queue(db, stmts, "DELETE FROM save_systems WHERE galaxy = ? AND system = ? AND version <= 2", [row.galaxy, row.system]);
      continue;
    }
    let asteroids: unknown = {};
    let debris: unknown = {};
    try {
      asteroids = timedParse(row.asteroids);
      debris = timedParse(row.debris);
    } catch {
      asteroids = null;
    }
    if (!sameJson(live.asteroids, asteroids) || !sameJson(live.debris, debris)) {
      queueSystem(db, stmts, live);
    }
  }
  for (const [key, row] of next) {
    if (!seen.has(key)) queueSystem(db, stmts, row);
  }
}

async function queueUnownedPlanets(
  db: D1Like,
  stmts: D1Stmt[],
  universe: UniverseState,
  previous: UniverseState | null,
): Promise<void> {
  const next = new Map(unownedPlanets(universe).map((planet) => [planet.id, planet]));
  if (previous) {
    for (const planet of unownedPlanets(previous)) {
      const live = next.get(planet.id);
      if (!live) queue(db, stmts, "DELETE FROM save_planets WHERE id = ? AND version <= 2", [planet.id]);
      else if (!sameJson(live, planet)) queuePlanet(db, stmts, live);
      next.delete(planet.id);
    }
    for (const planet of next.values()) queuePlanet(db, stmts, planet);
    return;
  }
  const stored = await all<{ id: string; doc: string }>(
    db,
    "SELECT id, doc FROM save_planets WHERE owner_id = ''",
  );
  const seen = new Set<string>();
  for (const row of stored) {
    seen.add(row.id);
    const live = next.get(row.id);
    if (!live) {
      queue(db, stmts, "DELETE FROM save_planets WHERE id = ? AND version <= 2", [row.id]);
      continue;
    }
    let parsed: unknown = null;
    try {
      parsed = timedParse(row.doc);
    } catch {
      parsed = null;
    }
    if (!sameJson(live, parsed)) queuePlanet(db, stmts, live);
  }
  for (const [id, planet] of next) {
    if (!seen.has(id)) queuePlanet(db, stmts, planet);
  }
}

/**
 * Version-2 upserts for the rows this request actually changed.
 * One batch, so it is one D1 subrequest. Unchanged rows stay put:
 * a later version-1 chunk cannot overwrite version 2.
 */
async function writeMirror(
  db: D1Like,
  universe: UniverseState,
  before: SliceStamps,
  after: SliceStamps,
  previous: UniverseState | null,
): Promise<void> {
  const worldChanged = before.world !== after.world;
  const piratesChanged = before.pirates !== after.pirates;
  const aliensChanged = before.aliens !== after.aliens;
  const asteroidsChanged = before.asteroids !== after.asteroids;
  const players = changedStampIds(before.players, after.players);
  if (!worldChanged && !piratesChanged && !aliensChanged && !asteroidsChanged && !players.length) {
    return;
  }
  await ensureRowTables(db);
  const stmts: D1Stmt[] = [];
  if (worldChanged) queueWorld(db, stmts, universe);
  if (piratesChanged || aliensChanged) await queueNpcBaseMirror(db, stmts, universe, previous);
  for (const id of players) queuePlayerMirror(db, stmts, universe, id);
  if (worldChanged || asteroidsChanged) await queueSystemMirror(db, stmts, universe, previous);
  if (worldChanged) await queueUnownedPlanets(db, stmts, universe, previous);
  if (stmts.length) await db.batch(stmts);
}

/** Diff two legacy snapshots and copy only that diff. One batch. */
export async function mirrorDelta(
  db: D1Like,
  previous: UniverseState,
  universe: UniverseState,
): Promise<void> {
  await writeMirror(db, universe, sliceStamps(previous), sliceStamps(universe), previous);
}

/**
 * The copy just reached v1, but the legacy version moved while that chunk ran.
 * Mirror the gap. If the mirror fails, reopen the seal so the next request
 * retries instead of serving rows that missed the write.
 */
export async function mirrorFreshIfVersionMoved(
  db: D1Like,
  legacy: UniverseState,
  fresh: UniverseState,
  sourceVersion: string,
  versionAfter: string,
): Promise<void> {
  if (versionAfter === sourceVersion) return;
  try {
    await mirrorDelta(db, legacy, fresh);
  } catch (err) {
    migrationReady.delete(db);
    migrationFreshUntil.delete(db);
    await writeMigrate(db, {
      v: 0,
      stage: "scores",
      cursor: "",
      pass: 1,
      seen: sourceVersion,
      seal: true,
    });
    throw err;
  }
}

/** While the last migration pass is running, a legacy save must also land in the rows. */
export async function legacyMirrorIfSealed(
  db: D1Like,
  universe: UniverseState,
  before: SliceStamps,
  after: SliceStamps,
): Promise<void> {
  const state = await readMigrate(db);
  if (!state.seal || state.v >= 1) return;
  await writeMirror(db, universe, before, after, null);
}

async function writeHighscoreCache(
  db: D1Like,
  cache: HighscoreCache,
  builtAt: number,
): Promise<void> {
  await run(
    db,
    `INSERT INTO save_highscores (id, built_at, doc) VALUES ('board', ?, ?)
     ON CONFLICT(id) DO UPDATE SET built_at = excluded.built_at, doc = excluded.doc`,
    builtAt,
    timedStringify(cache),
  );
}

function buildHighscoreCache(
  universe: UniverseState,
  includeCombatLists: boolean,
  previousRows?: readonly HighscoreEntry[],
  now = Date.now(),
): HighscoreCache {
  const day = utcHighscoreDay(now);
  const prior = new Map(
    (previousRows ?? []).map((row) => [row.playerId, row.rankHistory] as const),
  );
  return {
    rows: highscoresBoard(universe).map((row) => ({
      ...row,
      rankHistory: appendHighscoreRankHistory(prior.get(row.playerId), day, row.rank),
    })),
    hallOfFame: includeCombatLists ? combatHallOfFame(universe) : [],
    hallOfShame: includeCombatLists ? combatHallOfShame(universe) : [],
    hallOfWars: greatestWarsHall(universe),
  };
}

/**
 * A normal save does not load every combat report. Fame keeps the cached
 * fights and overlays reports in this working set. Shame is recomputed from
 * every player row, which this save already loaded.
 */
async function combatHallsForPartialSave(
  db: D1Like,
  universe: UniverseState,
): Promise<Pick<HighscoreCache, "hallOfFame" | "hallOfShame">> {
  let cachedFame = currentScope()?.hallOfFame;
  if (cachedFame === undefined) {
    cachedFame = (await readBoard(db))?.cache.hallOfFame ?? [];
  }
  return {
    hallOfFame: mergeCombatHallOfFame(cachedFame, universe),
    hallOfShame: combatHallOfShame(universe),
  };
}

const STAGES = [
  "world",
  "players",
  "planets",
  "fleets",
  "messages",
  "systems",
  "scores",
  "done",
] as const;

function systemCursor(galaxy: number, system: number): string {
  return `${String(galaxy).padStart(4, "0")}:${String(system).padStart(4, "0")}`;
}

function chunkRows<T>(rows: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

function bind(db: D1Like, sql: string, values: unknown[]): D1Stmt {
  return db.prepare(sql).bind(...values);
}

/**
 * Copy one slice of `universe` into the row tables.
 * Safe to call again. System order is galaxy, then system, not string order.
 * The first pass copies. The next pass copies again so a write that landed
 * on the old save after a section was copied is kept. Then v becomes 1.
 * One meta write per call. The kv document is not written.
 */
export async function migrateChunk(
  db: D1Like,
  universe: UniverseState,
  limit = CHUNK,
  stopAfter?: number,
  sourceVersion?: string,
): Promise<{ done: boolean; stage: string }> {
  await ensureRowTables(db);
  const state = await readMigrate(db);
  if (state.v >= 1) {
    migrationReady.add(db);
    return { done: true, stage: "done" };
  }
  const playerIds = Object.keys(universe.players).sort();
  const planetIds = Object.keys(universe.planets).sort();
  const fleetIds = Object.keys(universe.fleets ?? {}).sort();
  const messages = messageDrafts(universe);
  const systems = systemDrafts(universe);
  noteNpcBaseCount(universe);
  const bases = npcGalaxyDrafts(universe);
  const stmts: D1Stmt[] = [];
  let writes = 0;
  const room = () => writes < limit && (stopAfter == null || writes < stopAfter);
  const push = (sql: string, values: unknown[]) => {
    stmts.push(bind(db, sql, values));
    writes += 1;
  };

  while (room()) {
    if (state.stage === "world") {
      push(
        `INSERT INTO save_world (id, version, doc) VALUES ('world', 1, ?)
         ON CONFLICT(id) DO UPDATE SET doc = excluded.doc
         WHERE save_world.version <= excluded.version`,
        [worldText(universe)],
      );
      state.stage = "bases";
      state.cursor = "";
      continue;
    }
    if (state.stage === "bases") {
      const next = bases.find((row) => row.key > state.cursor);
      if (!next) {
        state.stage = "players";
        state.cursor = "";
        continue;
      }
      push(
        `INSERT INTO save_npc_bases (kind, galaxy, destroyed, version, doc)
         VALUES (?, ?, ?, 1, ?)
         ON CONFLICT(kind, galaxy) DO UPDATE SET
           destroyed = excluded.destroyed, doc = excluded.doc
         WHERE save_npc_bases.version <= excluded.version`,
        [next.kind, next.galaxy, next.destroyed, next.doc],
      );
      state.cursor = next.key;
      continue;
    }
    if (state.stage === "players") {
      const next = playerIds.find((id) => id > state.cursor);
      if (!next) {
        state.stage = "planets";
        state.cursor = "";
        continue;
      }
      push(
        `INSERT INTO save_players (id, version, doc) VALUES (?, 1, ?)
         ON CONFLICT(id) DO UPDATE SET doc = excluded.doc
         WHERE save_players.version <= excluded.version`,
        [next, timedStringify(playerDoc(universe.players[next]!))],
      );
      state.cursor = next;
      continue;
    }
    if (state.stage === "planets") {
      const next = planetIds.find((id) => id > state.cursor);
      if (!next) {
        state.stage = "fleets";
        state.cursor = "";
        continue;
      }
      const planet = universe.planets[next]!;
      push(
        `INSERT INTO save_planets (id, owner_id, galaxy, system, slot, kind, version, doc)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)
         ON CONFLICT(id) DO UPDATE SET
           owner_id = excluded.owner_id, galaxy = excluded.galaxy, system = excluded.system,
           slot = excluded.slot, kind = excluded.kind, doc = excluded.doc
         WHERE save_planets.version <= excluded.version`,
        [
          planet.id,
          planet.ownerPlayerId || "",
          planet.coords.galaxy,
          planet.coords.system,
          planet.coords.slot,
          planet.kind ?? "planet",
          timedStringify(planet),
        ],
      );
      state.cursor = next;
      continue;
    }
    if (state.stage === "fleets") {
      const next = fleetIds.find((id) => id > state.cursor);
      if (!next) {
        state.stage = "messages";
        state.cursor = "";
        continue;
      }
      const fleet = universe.fleets[next]!;
      push(
        `INSERT INTO save_fleets (id, owner_id, target_owner_id, version, doc)
         VALUES (?, ?, ?, 1, ?)
         ON CONFLICT(id) DO UPDATE SET
           owner_id = excluded.owner_id, target_owner_id = excluded.target_owner_id, doc = excluded.doc
         WHERE save_fleets.version <= excluded.version`,
        [fleet.id, fleet.ownerPlayerId, fleet.targetPlayerId || "", timedStringify(fleet)],
      );
      state.cursor = next;
      continue;
    }
    if (state.stage === "messages") {
      const next = messages.find((row) => row.id > state.cursor);
      if (!next) {
        state.stage = "systems";
        state.cursor = "";
        continue;
      }
      push(
        `INSERT INTO save_messages (id, owner_id, defender_id, kind, version, doc)
         VALUES (?, ?, ?, ?, 1, ?)
         ON CONFLICT(id) DO UPDATE SET
           owner_id = excluded.owner_id, defender_id = excluded.defender_id,
           kind = excluded.kind, doc = excluded.doc
         WHERE save_messages.version <= excluded.version`,
        [next.id, next.owner, next.defender, next.kind, timedStringify(next.doc)],
      );
      state.cursor = next.id;
      continue;
    }
    if (state.stage === "systems") {
      const next = systems.find((row) => systemCursor(row.galaxy, row.system) > state.cursor);
      if (!next) {
        state.stage = "scores";
        state.cursor = "";
        continue;
      }
      push(
        `INSERT INTO save_systems (galaxy, system, version, asteroids, debris)
         VALUES (?, ?, 1, ?, ?)
         ON CONFLICT(galaxy, system) DO UPDATE SET
           asteroids = excluded.asteroids, debris = excluded.debris
         WHERE save_systems.version <= excluded.version`,
        [next.galaxy, next.system, timedStringify(next.asteroids), timedStringify(next.debris)],
      );
      state.cursor = systemCursor(next.galaxy, next.system);
      continue;
    }
    if (state.stage === "scores") {
      if (state.cursor !== "board-done") {
        push(
          `INSERT INTO save_highscores (id, built_at, doc) VALUES ('board', ?, ?)
           ON CONFLICT(id) DO UPDATE SET built_at = excluded.built_at, doc = excluded.doc`,
          [Date.now(), timedStringify(buildHighscoreCache(universe, true))],
        );
        state.cursor = "board-done";
        continue;
      }
      push(
        `INSERT INTO save_highscores (id, built_at, doc) VALUES ('alliances', ?, ?)
         ON CONFLICT(id) DO UPDATE SET built_at = excluded.built_at, doc = excluded.doc`,
        [Date.now(), timedStringify(allianceRankBoard(universe))],
      );
      if (state.pass < 1) {
        state.pass = 1;
        state.stage = "world";
        state.cursor = "";
        state.seen = sourceVersion ?? "";
      } else if (!state.seal && sourceVersion != null && sourceVersion !== state.seen) {
        state.seal = true;
        state.pass += 1;
        state.stage = "world";
        state.cursor = "";
        state.seen = sourceVersion;
      } else {
        state.v = 1;
        state.stage = "done";
        state.cursor = "";
        state.seal = false;
      }
      break;
    }
    break;
  }

  stmts.push(
    bind(
      db,
      "INSERT INTO save_meta (id, value) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value",
      ["migration", timedStringify(state)],
    ),
  );
  await db.batch(stmts);
  if (state.v >= 1) migrationReady.add(db);
  return { done: state.v >= 1, stage: state.stage };
}

export async function migrateAll(
  db: D1Like,
  universe: UniverseState,
): Promise<void> {
  for (let i = 0; i < 100_000; i++) {
    const step = await migrateChunk(db, universe, CHUNK);
    if (step.done) return;
  }
  throw new Error("Row migration did not finish.");
}

function lockName(id: string): string {
  return id === "__world__"
    ? "starhold:row:lock:world"
    : `starhold:row:lock:player:${id}`;
}

async function tryLock(kv: KvStore, id: string): Promise<boolean> {
  const result = await kv.set(lockName(id), String(Date.now()), {
    nx: true,
    px: ROW_LOCK_MS,
  });
  return result === "OK";
}

async function unlock(kv: KvStore, id: string): Promise<void> {
  await kv.del(lockName(id));
}

async function acquireLocks(kv: KvStore, ids: string[], wait: boolean): Promise<boolean> {
  const held: string[] = [];
  const attempt = async () => {
    for (const id of ids) {
      if (!(await tryLock(kv, id))) {
        for (const got of held) await unlock(kv, got);
        held.length = 0;
        return false;
      }
      held.push(id);
    }
    return true;
  };
  if (!wait) return attempt();
  for (let i = 0; i < 12; i++) {
    if (await attempt()) return true;
    await new Promise((resolve) => setTimeout(resolve, 40 + i * 40));
  }
  return false;
}

async function releaseLocks(kv: KvStore, ids: string[]): Promise<void> {
  for (const id of ids) await unlock(kv, id);
}

function emptyUniverse(shell: UniverseState): UniverseState {
  ensureUniverseShape(shell);
  shell.players = {};
  shell.planets = {};
  shell.fleets = {};
  shell.reports = {};
  shell.spyReports = {};
  shell.expeditionReports = {};
  // System rows refill these. A reused shell must not keep another request's fields.
  shell.asteroids = {};
  shell.debris = {};
  return shell;
}

function stubPlanet(row: {
  id: string;
  owner_id: string;
  galaxy: number;
  system: number;
  slot: number;
  kind: string;
}): PlanetState {
  return {
    id: row.id,
    ownerPlayerId: row.owner_id,
    name: "",
    coords: { galaxy: row.galaxy, system: row.system, slot: row.slot },
    kind: (row.kind as PlanetState["kind"]) ?? "planet",
    resources: { metal: 0, crystal: 0, deuterium: 0 },
    lastTickAt: 0,
    buildings: {},
    ships: {},
    defenses: {},
    buildQueue: [],
    shipQueue: [],
    defenseQueue: [],
  } as unknown as PlanetState;
}

function applyPlayerRows(into: LoadedRows, rows: Array<{ id: string; version: number; doc: string }>): void {
  for (const row of rows) {
    const player = timedParse(row.doc) as PlayerState;
    player.eventLog = [];
    into.universe.players[player.id] = player;
    into.playerVersions.set(player.id, row.version);
    into.fingerprints.set(`player:${player.id}`, stable(playerDoc(player)));
  }
}

async function loadPlayers(db: D1Like, into: LoadedRows): Promise<void> {
  const rows = await all<{ id: string; version: number; doc: string }>(
    db,
    "SELECT id, version, doc FROM save_players",
  );
  applyPlayerRows(into, rows);
}

function applyPlanetRows(
  into: LoadedRows,
  rows: Array<{ id: string; version: number; doc: string }>,
  expectIds?: string[],
): void {
  for (const row of rows) {
    if (into.fullPlanetIds.has(row.id)) continue;
    const planet = timedParse(row.doc) as PlanetState;
    into.universe.planets[planet.id] = planet;
    into.planetVersions.set(planet.id, row.version);
    into.fullPlanetIds.add(planet.id);
    into.stubPlanetIds.delete(planet.id);
    into.absentPlanetIds.delete(planet.id);
    into.fingerprints.set(`planet:${planet.id}`, stable(planet));
    into.planetDocs.set(planet.id, row.doc);
  }
  if (expectIds) {
    for (const id of expectIds) {
      if (!into.fullPlanetIds.has(id)) into.absentPlanetIds.add(id);
    }
  }
}

async function loadPlanetDocs(
  db: D1Like,
  into: LoadedRows,
  sql: string,
  values: unknown[],
  expectIds?: string[],
): Promise<void> {
  if (!sql) return;
  const rows = await all<{ id: string; version: number; doc: string }>(db, sql, ...values);
  applyPlanetRows(into, rows, expectIds);
}

async function loadFleets(db: D1Like, into: LoadedRows, where: string, values: unknown[]): Promise<void> {
  const rows = await all<{ id: string; version: number; doc: string }>(
    db,
    `SELECT id, version, doc FROM save_fleets ${where}`,
    ...values,
  );
  for (const row of rows) {
    const fleet = timedParse(row.doc) as FleetMission;
    into.universe.fleets[fleet.id] = fleet;
    into.fleetVersions.set(fleet.id, row.version);
    into.fleetSnapshots.set(fleet.id, structuredClone(fleet));
    into.fingerprints.set(`fleet:${fleet.id}`, stable(fleet));
  }
}

async function loadMessages(
  db: D1Like,
  into: LoadedRows,
  where: string,
  values: unknown[],
): Promise<void> {
  const rows = await all<{
    id: string;
    version: number;
    kind: string;
    doc: string;
    owner_id: string;
  }>(db, `SELECT id, version, kind, doc, owner_id FROM save_messages ${where}`, ...values);
  for (const row of rows) {
    into.messageVersions.set(row.id, row.version);
    into.messageKinds.set(row.id, row.kind);
    into.messageOwners.set(row.id, row.owner_id);
    into.fingerprints.set(`message:${row.id}`, row.doc);
    const doc = timedParse(row.doc) as { id: string };
    if (row.kind === "report") {
      into.messageRefs.set(row.id, doc);
      into.universe.reports[doc.id] = doc as CombatReport;
    } else if (row.kind === "spy") into.universe.spyReports[doc.id] = doc as EspionageReport;
    else if (row.kind === "expedition") {
      into.universe.expeditionReports[doc.id] = doc as ExpeditionReport;
    } else if (row.kind === "event") {
      const player = into.universe.players[row.owner_id];
      if (player) {
        player.eventLog = player.eventLog ?? [];
        player.eventLog.push(doc as EventLogEntry);
      }
    }
  }
  for (const player of Object.values(into.universe.players)) {
    player.eventLog?.sort((a, b) => a.createdAt - b.createdAt);
  }
}

function applySystemRow(
  into: LoadedRows,
  galaxy: number,
  system: number,
  version: number,
  asteroids: Record<string, AsteroidField>,
  debris: Record<string, DebrisField>,
): void {
  const key = `${galaxy}:${system}`;
  into.systemVersions.set(key, version);
  into.loadedSystemKeys.add(key);
  Object.assign(into.universe.asteroids!, asteroids);
  Object.assign(into.universe.debris!, debris);
  into.fingerprints.set(`system:${key}`, stable({ asteroids, debris }));
}

async function loadSystems(db: D1Like, into: LoadedRows, pairs: Array<[number, number]>): Promise<void> {
  const pending = pairs.filter(([galaxy, system]) => !into.systemVersions.has(`${galaxy}:${system}`));
  for (const group of chunkRows(pending, 40)) {
    const clause = group.map(() => "(galaxy = ? AND system = ?)").join(" OR ");
    const values = group.flatMap(([galaxy, system]) => [galaxy, system]);
    const rows = await all<{
      galaxy: number;
      system: number;
      version: number;
      asteroids: string;
      debris: string;
    }>(
      db,
      `SELECT galaxy, system, version, asteroids, debris FROM save_systems WHERE ${clause}`,
      ...values,
    );
    const byKey = new Map(rows.map((row) => [`${row.galaxy}:${row.system}`, row]));
    for (const [galaxy, system] of group) {
      const row = byKey.get(`${galaxy}:${system}`);
      applySystemRow(
        into,
        galaxy,
        system,
        row?.version ?? 0,
        row ? (timedParse(row.asteroids) as Record<string, AsteroidField>) : {},
        row ? (timedParse(row.debris) as Record<string, DebrisField>) : {},
      );
    }
  }
}

async function loadAllSystems(db: D1Like, into: LoadedRows): Promise<void> {
  const rows = await all<{
    galaxy: number;
    system: number;
    version: number;
    asteroids: string;
    debris: string;
  }>(db, "SELECT galaxy, system, version, asteroids, debris FROM save_systems");
  for (const row of rows) {
    applySystemRow(
      into,
      row.galaxy,
      row.system,
      row.version,
      timedParse(row.asteroids) as Record<string, AsteroidField>,
      timedParse(row.debris) as Record<string, DebrisField>,
    );
  }
}

async function loadPlanetsAt(
  db: D1Like,
  into: LoadedRows,
  pairs: Array<[number, number]>,
): Promise<void> {
  for (const group of chunkRows(pairs, 40)) {
    const clause = group.map(() => "(galaxy = ? AND system = ?)").join(" OR ");
    const values = group.flatMap(([galaxy, system]) => [galaxy, system]);
    await loadPlanetDocs(
      db,
      into,
      `SELECT id, version, doc FROM save_planets WHERE ${clause}`,
      values,
    );
  }
}

function inList(ids: string[]): { clause: string; values: string[] } {
  return { clause: ids.map(() => "?").join(", "), values: ids };
}

const MAX_IN_BINDS = 90;

async function allInList<T>(
  db: D1Like,
  ids: string[],
  sql: (list: ReturnType<typeof inList>) => string,
  repeatedLists = 1,
): Promise<T[]> {
  const rows: T[] = [];
  const size = Math.floor(MAX_IN_BINDS / repeatedLists);
  for (const group of chunkRows(ids, size)) {
    const list = inList(group);
    const values = Array.from({ length: repeatedLists }, () => list.values).flat();
    rows.push(...(await all<T>(db, sql(list), ...values)));
  }
  return rows;
}

function systemPairs(planets: Iterable<PlanetState>): Array<[number, number]> {
  const systems = new Map<string, [number, number]>();
  for (const planet of planets) {
    systems.set(`${planet.coords.galaxy}:${planet.coords.system}`, [
      planet.coords.galaxy,
      planet.coords.system,
    ]);
  }
  return [...systems.values()];
}

function pirateSitesNeeded(universe: UniverseState): boolean {
  const roster = universe.npcRoster;
  if (isLazyPirateRoster(universe.pirateBases)) {
    if (roster) return roster.destroyed > 0;
    const state = lazyRosters.get(universe.pirateBases!);
    const raw = state?.raw ?? (state ? state.doc.slice(state.start, state.end) : "");
    // Old JSON worlds have no npcRoster summary. Detect a non-null wreck
    // without hydrating every pirate object on the first state read.
    return /"destroyedAt"\s*:\s*(?!null\b)(?:-?\d)/.test(raw);
  }
  return Object.values(universe.pirateBases ?? {}).some((base) => base.destroyedAt != null);
}

function armLoadedRoster(universe: UniverseState): void {
  const roster = universe.npcRoster;
  const bases = universe.pirateBases;
  if (!roster || !bases || !isLazyPirateRoster(bases)) return;
  if (!roster.boss) armNoSeasonalBoss(bases);
  if (rosterWithinCap(roster)) {
    armQuietPirateCull(bases);
    // A full healthy roster needs no page-load repair. Avoid enumerating
    // every lazy base just to rediscover the summary already in the shell.
    if (universe.skipNpcRaids && roster.living >= PIRATE_TARGET_BASE_COUNT) {
      universe.skipPirateTopUp = true;
    }
  }
}

function findRosterPropertySpans(
  doc: string,
): { pirate: { start: number; end: number }; alien: { start: number; end: number } } | null {
  const tokenAt = (name: string): number => doc.indexOf(`"${name}":`);
  const openFor = (at: number, name: string): number => {
    const open = at < 0 ? -1 : at + name.length + 3;
    return doc[open] === "{" ? open : -1;
  };
  const pirateToken = tokenAt("pirateBases");
  const alienToken = tokenAt("alienBases");
  const pirateOpen = openFor(pirateToken, "pirateBases");
  const alienOpen = openFor(alienToken, "alienBases");
  if (pirateOpen < 0 || alienOpen < 0) return null;
  // worldText's rollback format appends both rosters last. Their separator
  // and the final root brace give exact bounds without walking every base.
  if (
    pirateToken < alienToken &&
    doc[pirateToken - 1] === "," &&
    doc[alienToken - 2] === "}" &&
    doc[alienToken - 1] === "," &&
    doc.endsWith("}}")
  ) {
    return {
      pirate: { start: pirateOpen, end: alienToken - 1 },
      alien: { start: alienOpen, end: doc.length - 1 },
    };
  }
  const opens = [pirateOpen, alienOpen].sort((a, b) => a - b);
  let activeOpen = opens[0]!;
  let firstEnd = -1;
  let secondEnd = -1;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = activeOpen; i < doc.length; i++) {
    const c = doc[i]!;
    if (i === opens[1]) {
      activeOpen = opens[1]!;
      depth = 0;
    }
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === "\"") inStr = false;
      continue;
    }
    if (c === "\"") inStr = true;
    else if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) {
        if (firstEnd < 0) firstEnd = i + 1;
        else {
          secondEnd = i + 1;
          break;
        }
      }
    }
  }
  if (firstEnd < 0 || secondEnd < 0) return null;
  const spans = [
    { start: opens[0]!, end: firstEnd },
    { start: opens[1]!, end: secondEnd },
  ];
  return pirateOpen < alienOpen
    ? { pirate: spans[0]!, alien: spans[1]! }
    : { pirate: spans[1]!, alien: spans[0]! };
}

function hydrateWorld(doc: string): UniverseState {
  const started = performance.now();
  try {
    if (doc.startsWith(WORLD_PACK)) {
      const cursor = { n: WORLD_PACK.length };
      const shellSpan = takeSpan(doc, cursor);
      const pirateAtSpan = takeSpan(doc, cursor);
      const pirateSpan = takeSpan(doc, cursor);
      const alienAtSpan = takeSpan(doc, cursor);
      const alienSpan = takeSpan(doc, cursor);
      const parsed = parseJson(doc.slice(shellSpan.start, shellSpan.end)) as UniverseState;
      parsed.pirateBases = adoptSpan(doc, pirateSpan, "pirate", pirateAtSpan) as UniverseState["pirateBases"];
      parsed.alienBases = adoptSpan(doc, alienSpan, "alien", alienAtSpan) as UniverseState["alienBases"];
      return emptyUniverse(parsed);
    }
    const rosterSpans = doc.length >= LAZY_ROSTER_MIN ? findRosterPropertySpans(doc) : null;
    if (rosterSpans) {
      const pSpan = rosterSpans.pirate;
      const aSpan = rosterSpans.alien;
      const first = pSpan.start < aSpan.start ? pSpan : aSpan;
      const second = pSpan.start < aSpan.start ? aSpan : pSpan;
      const shellDoc =
        doc.slice(0, first.start) +
        "{}" +
        doc.slice(first.end, second.start) +
        "{}" +
        doc.slice(second.end);
      const parsed = parseJson(shellDoc) as UniverseState;
      const index = (parsed as UniverseState & {
        _npcRosterIndex?: { pirate?: string; alien?: string };
      })._npcRosterIndex;
      delete (parsed as UniverseState & { _npcRosterIndex?: unknown })._npcRosterIndex;
      parsed.pirateBases = adoptSpan(
        doc,
        pSpan,
        "pirate",
        null,
        index?.pirate,
      ) as UniverseState["pirateBases"];
      parsed.alienBases = adoptSpan(
        doc,
        aSpan,
        "alien",
        null,
        index?.alien,
      ) as UniverseState["alienBases"];
      return emptyUniverse(parsed);
    }
    const parsed = parseJson(doc) as UniverseState;
    parsed.pirateBases = adoptBases(parsed.pirateBases, "pirate") as UniverseState["pirateBases"];
    parsed.alienBases = adoptBases(parsed.alienBases, "alien") as UniverseState["alienBases"];
    return emptyUniverse(parsed);
  } finally {
    addCpu(performance.now() - started);
  }
}

function adoptSpan(
  doc: string,
  span: { start: number; end: number },
  kind: "pirate" | "alien",
  indexSpan: { start: number; end: number } | null = null,
  indexText?: string,
): object {
  const len = span.end - span.start;
  if (!Number.isFinite(len) || len < 0) return {};
  if (len < LAZY_ROSTER_MIN) return parseJson(doc.slice(span.start, span.end)) as object;
  return lazyRoster(
    doc,
    span.start,
    span.end,
    kind,
    indexSpan?.start ?? 0,
    indexSpan?.end ?? 0,
    indexText,
  );
}

async function loadOccupancy(db: D1Like, loaded: LoadedRows): Promise<void> {
  const rows = await all<{
    id: string;
    owner_id: string;
    galaxy: number;
    system: number;
    slot: number;
    kind: string;
  }>(db, "SELECT id, owner_id, galaxy, system, slot, kind FROM save_planets");
  for (const row of rows) {
    if (loaded.fullPlanetIds.has(row.id) || loaded.universe.planets[row.id]) continue;
    loaded.universe.planets[row.id] = stubPlanet(row);
    loaded.stubPlanetIds.add(row.id);
  }
}

function applyFleetRows(
  into: LoadedRows,
  rows: Array<{ id: string; version: number; doc: string }>,
): void {
  for (const row of rows) {
    const fleet = timedParse(row.doc) as FleetMission;
    into.universe.fleets[fleet.id] = fleet;
    into.fleetVersions.set(fleet.id, row.version);
    into.fleetSnapshots.set(fleet.id, structuredClone(fleet));
    into.fingerprints.set(`fleet:${fleet.id}`, stable(fleet));
  }
}

function applyMessageRows(
  into: LoadedRows,
  rows: Array<{
    id: string;
    version: number;
    kind: string;
    doc: string;
    owner_id: string;
  }>,
): void {
  for (const row of rows) {
    into.messageVersions.set(row.id, row.version);
    into.messageKinds.set(row.id, row.kind);
    into.messageOwners.set(row.id, row.owner_id);
    into.fingerprints.set(`message:${row.id}`, row.doc);
    const doc = timedParse(row.doc) as { id: string };
    if (row.kind === "report") {
      into.messageRefs.set(row.id, doc);
      into.universe.reports[doc.id] = doc as CombatReport;
    } else if (row.kind === "spy") into.universe.spyReports[doc.id] = doc as EspionageReport;
    else if (row.kind === "expedition") {
      into.universe.expeditionReports[doc.id] = doc as ExpeditionReport;
    } else if (row.kind === "event") {
      const player = into.universe.players[row.owner_id];
      if (player) {
        player.eventLog = player.eventLog ?? [];
        player.eventLog.push(doc as EventLogEntry);
      }
    }
  }
  for (const player of Object.values(into.universe.players)) {
    player.eventLog?.sort((a, b) => a.createdAt - b.createdAt);
  }
}

function applyOccupancyRows(
  loaded: LoadedRows,
  rows: Array<{
    id: string;
    owner_id: string;
    galaxy: number;
    system: number;
    slot: number;
    kind: string;
  }>,
): void {
  for (const row of rows) {
    if (loaded.fullPlanetIds.has(row.id) || loaded.universe.planets[row.id]) continue;
    loaded.universe.planets[row.id] = stubPlanet(row);
    loaded.stubPlanetIds.add(row.id);
  }
}

async function loadScheduledRows(
  db: D1Like,
  loaded: LoadedRows,
  systems: Array<[number, number]>,
  includeDetails: boolean,
  includeOccupancy: boolean,
): Promise<void> {
  const queries: Array<{ sql: string; values?: unknown[] }> = [];
  const planetGroups = includeDetails ? chunkRows(systems, 40) : [];
  for (const group of planetGroups) {
    const clause = group.map(() => "(galaxy = ? AND system = ?)").join(" OR ");
    queries.push({
      sql: `SELECT id, version, doc FROM save_planets WHERE ${clause}`,
      values: group.flatMap(([galaxy, system]) => [galaxy, system]),
    });
  }
  const fleetIndex = includeDetails
    ? queries.push({ sql: "SELECT id, version, doc FROM save_fleets" }) - 1
    : -1;
  const messageIndex = includeDetails
    ? queries.push({
        sql: "SELECT id, version, kind, doc, owner_id FROM save_messages",
      }) - 1
    : -1;
  const pendingSystems = systems.filter(
    ([galaxy, system]) => !loaded.systemVersions.has(`${galaxy}:${system}`),
  );
  const systemGroups = chunkRows(pendingSystems, 40);
  for (const group of systemGroups) {
    const clause = group.map(() => "(galaxy = ? AND system = ?)").join(" OR ");
    queries.push({
      sql: `SELECT galaxy, system, version, asteroids, debris FROM save_systems WHERE ${clause}`,
      values: group.flatMap(([galaxy, system]) => [galaxy, system]),
    });
  }
  const occupancyIndex = includeOccupancy
    ? queries.push({
        sql: "SELECT id, owner_id, galaxy, system, slot, kind FROM save_planets",
      }) - 1
    : -1;
  if (!queries.length) return;

  const results = await batchAll<Record<string, unknown>>(db, queries);
  for (let index = 0; index < planetGroups.length; index += 1) {
    applyPlanetRows(
      loaded,
      results[index] as Array<{ id: string; version: number; doc: string }>,
    );
  }
  if (fleetIndex >= 0) {
    applyFleetRows(
      loaded,
      results[fleetIndex] as Array<{ id: string; version: number; doc: string }>,
    );
  }
  if (messageIndex >= 0) {
    applyMessageRows(
      loaded,
      results[messageIndex] as Array<{
        id: string;
        version: number;
        kind: string;
        doc: string;
        owner_id: string;
      }>,
    );
  }
  const systemStart = planetGroups.length + (includeDetails ? 2 : 0);
  for (let index = 0; index < systemGroups.length; index += 1) {
    const rows = results[systemStart + index] as Array<{
      galaxy: number;
      system: number;
      version: number;
      asteroids: string;
      debris: string;
    }>;
    const byKey = new Map(rows.map((row) => [`${row.galaxy}:${row.system}`, row]));
    for (const [galaxy, system] of systemGroups[index]!) {
      const row = byKey.get(`${galaxy}:${system}`);
      applySystemRow(
        loaded,
        galaxy,
        system,
        row?.version ?? 0,
        row ? (timedParse(row.asteroids) as Record<string, AsteroidField>) : {},
        row ? (timedParse(row.debris) as Record<string, DebrisField>) : {},
      );
    }
  }
  if (occupancyIndex >= 0) {
    applyOccupancyRows(
      loaded,
      results[occupancyIndex] as Array<{
        id: string;
        owner_id: string;
        galaxy: number;
        system: number;
        slot: number;
        kind: string;
      }>,
    );
  }
}

/**
 * One id-ordered page of players for the NPC cron.
 * A cursor past the last id reads the first page in the same call.
 * A short page clears the cursor so the next run is not stuck at the end.
 */
async function loadNpcPlayerPage(db: D1Like, loaded: LoadedRows): Promise<void> {
  const readPage = (after: string) =>
    all<{ id: string }>(
      db,
      "SELECT id FROM save_players WHERE id > ? ORDER BY id ASC LIMIT ?",
      after,
      NPC_PLAYER_PAGE,
    );
  const start = loaded.universe.npcPlayerPageCursor ?? "";
  let idRows = await readPage(start);
  if (idRows.length === 0 && start !== "") idRows = await readPage("");
  const ids = idRows.map((row) => row.id);
  if (ids.length === 0 || ids.length < NPC_PLAYER_PAGE) delete loaded.universe.npcPlayerPageCursor;
  else loaded.universe.npcPlayerPageCursor = ids[ids.length - 1];
  if (!ids.length) return;
  const rows = await allInList<{ id: string; version: number; doc: string }>(
    db,
    ids,
    (list) => `SELECT id, version, doc FROM save_players WHERE id IN (${list.clause})`,
  );
  applyPlayerRows(loaded, rows);
}

async function loadPlayerFleets(
  db: D1Like,
  into: LoadedRows,
  playerIds: string[],
  dueFleetIds: string[],
): Promise<void> {
  const rows: Array<{ id: string; version: number; doc: string }> = [];
  let dueLeft = dueFleetIds;
  for (const group of chunkRows(playerIds, Math.floor(MAX_IN_BINDS / 2))) {
    const owners = inList(group);
    let sql = `SELECT id, version, doc FROM save_fleets WHERE owner_id IN (${owners.clause})
      UNION
      SELECT id, version, doc FROM (
        SELECT id, version, doc,
          ROW_NUMBER() OVER (
            PARTITION BY target_owner_id
            ORDER BY json_extract(doc, '$.arrivesAt') ASC
          ) AS rn
        FROM save_fleets
        WHERE target_owner_id IN (${owners.clause})
          AND json_extract(doc, '$.phase') = 'outbound'
          AND json_extract(doc, '$.mission') IN ('raid', 'espionage')
      ) WHERE rn <= ${HOSTILE_FLEET_WINDOW}`;
    const values: unknown[] = [...owners.values, ...owners.values];
    if (dueLeft.length) {
      const room = MAX_IN_BINDS - values.length;
      const take = dueLeft.slice(0, room);
      dueLeft = dueLeft.slice(take.length);
      if (take.length) {
        const due = inList(take);
        sql += ` UNION SELECT id, version, doc FROM save_fleets WHERE id IN (${due.clause})`;
        values.push(...due.values);
      }
    }
    rows.push(...(await all<{ id: string; version: number; doc: string }>(db, sql, ...values)));
  }
  if (dueLeft.length) {
    rows.push(
      ...(await allInList<{ id: string; version: number; doc: string }>(
        db,
        dueLeft,
        (list) => `SELECT id, version, doc FROM save_fleets WHERE id IN (${list.clause})`,
      )),
    );
  }
  applyFleetRows(into, [...new Map(rows.map((row) => [row.id, row])).values()]);
}

async function loadPlayerMessages(db: D1Like, into: LoadedRows, playerIds: string[]): Promise<void> {
  const rows: Array<{
    id: string;
    version: number;
    kind: string;
    doc: string;
    owner_id: string;
  }> = [];
  // Four selects per commander. D1 rejects a compound SELECT with 6 or more terms,
  // so this stays one commander per statement (4 terms).
  for (const id of playerIds) {
    const branches = [
      `SELECT id, version, kind, doc, owner_id FROM (
         SELECT id, version, kind, doc, owner_id FROM save_messages
         WHERE kind = 'report' AND (owner_id = ? OR defender_id = ?)
         ORDER BY json_extract(doc, '$.at') DESC
         LIMIT ${REPORT_WINDOW}
       )`,
      `SELECT id, version, kind, doc, owner_id FROM (
         SELECT id, version, kind, doc, owner_id FROM save_messages
         WHERE kind = 'spy' AND owner_id = ?
         ORDER BY json_extract(doc, '$.at') DESC
         LIMIT ${REPORT_WINDOW}
       )`,
      `SELECT id, version, kind, doc, owner_id FROM (
         SELECT id, version, kind, doc, owner_id FROM save_messages
         WHERE kind = 'expedition' AND owner_id = ?
         ORDER BY json_extract(doc, '$.at') DESC
         LIMIT ${REPORT_WINDOW}
       )`,
      `SELECT id, version, kind, doc, owner_id FROM (
         SELECT id, version, kind, doc, owner_id FROM save_messages
         WHERE kind = 'event' AND owner_id = ?
         ORDER BY json_extract(doc, '$.createdAt') DESC
         LIMIT ${EVENT_WINDOW}
       )`,
    ];
    rows.push(
      ...(await all<{
        id: string;
        version: number;
        kind: string;
        doc: string;
        owner_id: string;
      }>(db, branches.join(" UNION ALL "), id, id, id, id, id)),
    );
  }
  applyMessageRows(into, [...new Map(rows.map((row) => [row.id, row])).values()]);
}

interface NpcGalaxyRow {
  kind: string;
  galaxy: number;
  destroyed: number;
  version: number;
  doc: string;
}

const NPC_BASE_SELECT =
  "SELECT kind, galaxy, destroyed, version, doc FROM save_npc_bases";

function npcCursorId(saved: string | null | undefined): string {
  if (!saved) return "";
  const separator = saved.indexOf(":");
  if (separator > 0 && Number.isFinite(Number(saved.slice(0, separator)))) {
    return saved.slice(separator + 1);
  }
  return saved;
}

function galaxyOfBaseId(id: string | null | undefined): number | null {
  if (!id) return null;
  const galaxy = Number(id.split(":")[1]);
  return Number.isInteger(galaxy) && galaxy > 0 ? galaxy : null;
}

function npcBasePhase(now: number): "grow" | "raid" | "both" {
  if (currentScope()?.budget == null) return "both";
  return Math.floor(now / NPC_BASE_SLICE_MS) % 2 === 0 ? "grow" : "raid";
}

function rememberNpcBodies(into: LoadedRows): void {
  into.npcBodiesAtLoad =
    Object.keys(into.universe.pirateBases ?? {}).length +
    Object.keys(into.universe.alienBases ?? {}).length;
  const counted = into.universe.npcBaseCount;
  into.npcBasesComplete = counted != null && into.npcBodiesAtLoad === counted;
}

function applyNpcGalaxyRows(into: LoadedRows, rows: NpcGalaxyRow[]): void {
  into.universe.pirateBases = into.universe.pirateBases ?? {};
  into.universe.alienBases = into.universe.alienBases ?? {};
  for (const row of rows) {
    const kind = row.kind === "alien" ? "alien" : row.kind === "pirate" ? "pirate" : null;
    if (kind == null) continue;
    const key = galaxyKey(kind, row.galaxy);
    if (into.npcBaseVersions.has(key)) continue;
    const bases = timedParse(row.doc) as Record<string, PirateBase | AlienBase>;
    switch (kind) {
      case "pirate":
        Object.assign(into.universe.pirateBases, bases);
        break;
      case "alien":
        Object.assign(into.universe.alienBases, bases);
        break;
      default: {
        const exhaustive: never = kind;
        void exhaustive;
        continue;
      }
    }
    into.npcBaseVersions.set(key, row.version);
    into.fingerprints.set(`npc:${key}`, sortedGalaxyDoc(bases));
  }
  rememberNpcBodies(into);
}

function npcRosterEmpty(into: LoadedRows): boolean {
  return into.universe.npcBaseCount === 0;
}

async function loadAllNpcBases(db: D1Like, into: LoadedRows): Promise<void> {
  if (npcRosterEmpty(into)) {
    into.npcBasesComplete = true;
    return;
  }
  const rows = await all<NpcGalaxyRow>(db, `${NPC_BASE_SELECT} ORDER BY kind, galaxy`);
  applyNpcGalaxyRows(into, rows);
  into.npcBasesComplete = true;
  into.npcBaseGalaxy = null;
}

function mergedGalaxyDoc(
  stored: string | null,
  blob: Record<string, PirateBase | AlienBase>,
): { doc: string; destroyed: number; added: number } {
  const prior = stored ? (timedParse(stored) as Record<string, PirateBase | AlienBase>) : {};
  let added = 0;
  for (const [id, base] of Object.entries(blob)) {
    if (prior[id]) continue;
    prior[id] = base;
    added += 1;
  }
  const destroyed = Object.values(prior).some((base) => base.destroyedAt != null) ? 1 : 0;
  return { doc: sortedGalaxyDoc(prior), destroyed, added };
}

/**
 * Copy bases out of an old world document.
 * A row that already exists keeps its bases. Blob ids missing from that row are added.
 * A second call sees an empty world map and does not write.
 */
async function adoptLegacyNpcBases(
  db: D1Like,
  loaded: LoadedRows,
  pirates: Record<string, PirateBase>,
  aliens: Record<string, AlienBase>,
  worldVersion: number,
): Promise<boolean> {
  const drafts = npcGalaxyDrafts({
    ...loaded.universe,
    pirateBases: pirates,
    alienBases: aliens,
  });
  if (!drafts.length) return false;
  const stored = await all<NpcGalaxyRow>(db, NPC_BASE_SELECT);
  const byKey = new Map(stored.map((row) => [galaxyKey(row.kind === "alien" ? "alien" : "pirate", row.galaxy), row]));
  const stmts: D1Stmt[] = [];
  const seen = new Set<string>();
  let bodies = 0;
  for (const draft of drafts) {
    seen.add(draft.key);
    const blob = timedParse(draft.doc) as Record<string, PirateBase | AlienBase>;
    const existing = byKey.get(draft.key);
    const merged = mergedGalaxyDoc(existing?.doc ?? null, blob);
    bodies += Object.keys(timedParse(merged.doc) as object).length;
    if (!existing) {
      stmts.push(
        bind(
          db,
          `INSERT INTO save_npc_bases (kind, galaxy, destroyed, version, doc) VALUES (?, ?, ?, 1, ?)`,
          [draft.kind, draft.galaxy, merged.destroyed, merged.doc],
        ),
      );
      continue;
    }
    if (merged.added === 0) continue;
    const version = existing.version + 1;
    stmts.push(
      bind(
        db,
        `UPDATE save_npc_bases SET destroyed = ?, doc = ?, version = ?
         WHERE kind = ? AND galaxy = ? AND version = ?`,
        [merged.destroyed, merged.doc, version, draft.kind, draft.galaxy, existing.version],
      ),
    );
  }
  for (const row of stored) {
    const key = galaxyKey(row.kind === "alien" ? "alien" : "pirate", row.galaxy);
    if (seen.has(key)) continue;
    bodies += Object.keys(timedParse(row.doc) as object).length;
  }
  loaded.universe.npcBaseCount = bodies;
  const nextVersion = worldVersion + 1;
  stmts.push(
    bind(
      db,
      "UPDATE save_world SET doc = ?, version = ? WHERE id = 'world' AND version = ?",
      [worldText(loaded.universe), nextVersion, worldVersion],
    ),
  );
  const results = await db.batch(stmts);
  const updated = results[results.length - 1]?.meta?.changes ?? 0;
  if (updated) {
    loaded.worldVersion = nextVersion;
    return true;
  }
  const fresh = await first<{ version: number }>(
    db,
    "SELECT version FROM save_world WHERE id = 'world'",
  );
  if (fresh) loaded.worldVersion = fresh.version;
  return true;
}

function npcPageGalaxy(universe: UniverseState): number {
  const phase = npcBasePhase(Date.now());
  const cursor = phase === "raid" ? universe.aiRaidCatchUpCursor : universe.aiCatchUpCursor;
  const fromBase = galaxyOfBaseId(npcCursorId(cursor));
  if (fromBase && fromBase <= MAP_GALAXIES) return fromBase;
  const saved = universe.npcBaseGalaxyCursor;
  if (saved && saved >= 1 && saved <= MAP_GALAXIES) return saved;
  return 1;
}

async function loadNpcBasesForNpc(db: D1Like, loaded: LoadedRows): Promise<void> {
  if (npcRosterEmpty(loaded)) {
    loaded.npcBasesComplete = true;
    return;
  }
  const wreck = await first<{ galaxy: number }>(
    db,
    "SELECT galaxy FROM save_npc_bases WHERE destroyed = 1 ORDER BY galaxy LIMIT 1",
  );
  if (wreck) {
    await loadAllNpcBases(db, loaded);
    loaded.npcBaseGalaxy = wreck.galaxy;
    loaded.npcBasePhase = npcBasePhase(Date.now());
    const cursorKey = loaded.npcBasePhase === "raid" ? "aiRaidCatchUpCursor" : "aiCatchUpCursor";
    loaded.npcCursorBefore = loaded.universe[cursorKey] ?? null;
    loaded.npcSimAtBefore = loaded.universe.lastAiSimAt ?? 0;
    return;
  }
  const galaxy = npcPageGalaxy(loaded.universe);
  const galaxies = new Set<number>([galaxy]);
  const bossGalaxy = galaxyOfBaseId(loaded.universe.pirateBossBaseId);
  if (bossGalaxy) galaxies.add(bossGalaxy);
  const list = [...galaxies];
  const rows = await all<NpcGalaxyRow>(
    db,
    `${NPC_BASE_SELECT} WHERE galaxy IN (${list.map(() => "?").join(", ")}) ORDER BY kind, galaxy`,
    ...list,
  );
  applyNpcGalaxyRows(loaded, rows);
  const phase = npcBasePhase(Date.now());
  const cursorKey = phase === "raid" ? "aiRaidCatchUpCursor" : "aiCatchUpCursor";
  loaded.npcBaseGalaxy = galaxy;
  loaded.npcBasePhase = phase;
  loaded.npcCursorBefore = loaded.universe[cursorKey] ?? null;
  loaded.npcSimAtBefore = loaded.universe.lastAiSimAt ?? 0;
}

function viewGalaxyIds(loaded: LoadedRows, work: UniverseWork | undefined): number[] {
  const galaxies = new Set<number>();
  if (work?.galaxy) galaxies.add(work.galaxy);
  for (const [galaxy] of work?.extraSystems ?? []) galaxies.add(galaxy);
  for (const planet of Object.values(loaded.universe.planets)) {
    if (planet.coords?.galaxy) galaxies.add(planet.coords.galaxy);
  }
  const bossGalaxy = galaxyOfBaseId(loaded.universe.pirateBossBaseId);
  if (bossGalaxy) galaxies.add(bossGalaxy);
  for (const fleet of Object.values(loaded.universe.fleets ?? {})) {
    for (const id of [fleet.originPirateBaseId, fleet.targetPirateBaseId, fleet.targetAlienBaseId]) {
      const galaxy = galaxyOfBaseId(id);
      if (galaxy) galaxies.add(galaxy);
    }
    if (fleet.targetCoords?.galaxy) galaxies.add(fleet.targetCoords.galaxy);
  }
  return [...galaxies];
}

async function loadNpcBasesForView(
  db: D1Like,
  loaded: LoadedRows,
  work: UniverseWork | undefined,
): Promise<void> {
  if (npcRosterEmpty(loaded)) {
    loaded.npcBasesComplete = true;
    return;
  }
  const galaxies = viewGalaxyIds(loaded, work);
  if (!galaxies.length) return;
  const rows = await all<NpcGalaxyRow>(
    db,
    `${NPC_BASE_SELECT} WHERE galaxy IN (${galaxies.map(() => "?").join(", ")}) ORDER BY kind, galaxy`,
    ...galaxies,
  );
  applyNpcGalaxyRows(loaded, rows);
  if (rows.some((row) => row.destroyed)) await loadAllNpcBases(db, loaded);
}

/**
 * A paged NPC visit finished this galaxy. The next run reads the next galaxy
 * instead of filling the living cap from the one galaxy it had in memory.
 */
export function continueNpcBasePage(loaded: LoadedRows): void {
  const galaxy = loaded.npcBaseGalaxy;
  const phase = loaded.npcBasePhase;
  if (galaxy == null || !phase || loaded.npcBasesComplete) return;
  const key = phase === "raid" ? "aiRaidCatchUpCursor" : "aiCatchUpCursor";
  const nowCursor = loaded.universe[key] ?? null;
  const simAt = loaded.universe.lastAiSimAt ?? 0;
  if (nowCursor === loaded.npcCursorBefore && simAt === loaded.npcSimAtBefore) return;
  if (nowCursor) return;
  loaded.universe.npcBaseGalaxyCursor = galaxy >= MAP_GALAXIES ? 1 : galaxy + 1;
}
export async function loadWorkingSet(db: D1Like, work: UniverseWork | undefined): Promise<LoadedRows> {
  const requestedIds = [...new Set((work?.playerIds ?? []).filter(Boolean))] as string[];
  const planetIds = [...new Set((work?.planetIds ?? []).filter((id): id is string => Boolean(id)))];
  const wide =
    !work?.fleetDrain &&
    (Boolean(work?.maintenance || work?.full || work?.refreshScores) ||
      (requestedIds.length === 0 && !work?.catalog && !work?.npc));
  // Maintenance and other wide reads still take every player.
  // The NPC cron pages by id so it does not scan every player doc at once.
  const pageNpc = Boolean(work?.npc) && !wide;
  const batchCoreRows = wide;
  let world: { version: number; doc: string } | null;
  let playerRows: Array<{ id: string; version: number; doc: string }> | undefined;
  let planetRows: Array<{ id: string; version: number; doc: string }> | undefined;
  if (batchCoreRows) {
    const planetSql = work?.full
      ? "SELECT id, version, doc FROM save_planets"
      : "SELECT id, version, doc FROM save_planets WHERE owner_id != ''";
    const [worldResult, playerResult, planetResult] = await db.batch([
      db.prepare("SELECT version, doc FROM save_world WHERE id = 'world'"),
      db.prepare("SELECT id, version, doc FROM save_players"),
      db.prepare(planetSql),
    ]);
    world = (worldResult as D1RunResult & { results?: Array<{ version: number; doc: string }> })
      .results?.[0] ?? null;
    playerRows = (playerResult as D1RunResult & {
      results?: Array<{ id: string; version: number; doc: string }>;
    }).results ?? [];
    planetRows = (planetResult as D1RunResult & {
      results?: Array<{ id: string; version: number; doc: string }>;
    }).results ?? [];
  } else {
    world = await first<{ version: number; doc: string }>(
      db,
      "SELECT version, doc FROM save_world WHERE id = 'world'",
    );
  }
  if (!world) throw new Error("Row save is missing the world document.");
  const universe = hydrateWorld(world.doc);
  const legacyPirates = { ...(universe.pirateBases ?? {}) };
  const legacyAliens = { ...(universe.alienBases ?? {}) };
  universe.pirateBases = {};
  universe.alienBases = {};
  const parts = worldParts(universe);
  const loaded: LoadedRows = {
    universe,
    worldVersion: world.version,
    legacyWorldFormat: !world.doc.startsWith(WORLD_PACK),
    playerVersions: new Map(),
    planetVersions: new Map(),
    fleetVersions: new Map(),
    messageVersions: new Map(),
    systemVersions: new Map(),
    fullPlanetIds: new Set(),
    stubPlanetIds: new Set(),
    absentPlanetIds: new Set(),
    loadedSystemKeys: new Set(),
    fleetSnapshots: new Map(),
    pendingSystems: [],
    fingerprints: new Map(),
    worldStamp: parts.shell,
    worldParts: parts,
    planetDocs: new Map(),
    messageKinds: new Map(),
    messageOwners: new Map(),
    messageRefs: new Map(),
    forceSave: false,
    deferScores: false,
    purgeReportIds: [],
    npcBaseVersions: new Map(),
    npcBasesComplete: false,
    npcBaseGalaxy: null,
    npcBodiesAtLoad: 0,
    npcBasePhase: null,
    npcCursorBefore: null,
    npcSimAtBefore: 0,
  };
  if (await adoptLegacyNpcBases(db, loaded, legacyPirates, legacyAliens, world.version)) {
    loaded.fingerprints.set("world", stable(worldDoc(universe)));
  }
  if (playerRows) applyPlayerRows(loaded, playerRows);
  else if (!pageNpc) await loadPlayers(db, loaded);
  if (planetRows) applyPlanetRows(loaded, planetRows);
  let placePirates = Boolean(work?.npc);
  let occupancyLoaded = false;

  if (work?.full) {
    if (!planetRows) await loadPlanetDocs(db, loaded, "SELECT id, version, doc FROM save_planets", []);
    await loadFleets(db, loaded, "", []);
    await loadMessages(db, loaded, "", []);
    await loadAllSystems(db, loaded);
    await loadAllNpcBases(db, loaded);
  } else if (work?.npc) {
    if (pageNpc) {
      await loadNpcPlayerPage(db, loaded);
      const ownerIds = Object.keys(loaded.universe.players);
      if (ownerIds.length) {
        const rows = await allInList<{ id: string; version: number; doc: string }>(
          db,
          ownerIds,
          (owners) => `SELECT id, version, doc FROM save_planets WHERE owner_id IN (${owners.clause})`,
        );
        applyPlanetRows(loaded, rows);
      }
    }
    await loadScheduledRows(
      db,
      loaded,
      systemPairs(Object.values(loaded.universe.planets)),
      false,
      placePirates,
    );
    occupancyLoaded = placePirates;
    await loadNpcBasesForNpc(db, loaded);
    await attachPirateRaidCapIndex(db, loaded);
    // Raids need the owned bodies on this page. Placement still needs occupied slots.
  } else if (work?.fleetDrain) {
    const ownerIds = [...new Set((work.playerIds ?? []).filter(Boolean))] as string[];
    if (ownerIds.length) {
      const rows = await allInList<{ id: string; version: number; doc: string }>(
        db,
        ownerIds,
        (list) => `SELECT id, version, doc FROM save_players WHERE id IN (${list.clause})`,
      );
      applyPlayerRows(loaded, rows);
    }
    const drainPlanets = [...new Set((work.planetIds ?? []).filter((id): id is string => Boolean(id)))];
    if (drainPlanets.length) {
      const rows = await allInList<{ id: string; version: number; doc: string }>(
        db,
        drainPlanets,
        (list) => `SELECT id, version, doc FROM save_planets WHERE id IN (${list.clause})`,
      );
      applyPlanetRows(loaded, rows, drainPlanets);
    }
    const fleetIds = [...new Set(work.dueFleetIds ?? [])];
    if (fleetIds.length) {
      const rows = await allInList<{ id: string; version: number; doc: string }>(
        db,
        fleetIds,
        (list) => `SELECT id, version, doc FROM save_fleets WHERE id IN (${list.clause})`,
      );
      applyFleetRows(loaded, rows);
    }
    await loadAllNpcBases(db, loaded);
    const systems = new Map<string, [number, number]>();
    for (const pair of work.extraSystems ?? []) systems.set(`${pair[0]}:${pair[1]}`, pair);
    for (const pair of systemPairs(Object.values(loaded.universe.planets))) {
      systems.set(`${pair[0]}:${pair[1]}`, pair);
    }
    if (systems.size) await loadSystems(db, loaded, [...systems.values()]);
    loaded.deferScores = true;
  } else if (work?.catalog) {
    const stubs = await all<{
      id: string;
      owner_id: string;
      galaxy: number;
      system: number;
      slot: number;
      kind: string;
    }>(db, "SELECT id, owner_id, galaxy, system, slot, kind FROM save_planets");
    for (const row of stubs) {
      loaded.universe.planets[row.id] = stubPlanet(row);
      loaded.stubPlanetIds.add(row.id);
    }
    await loadPlanetDocs(
      db,
      loaded,
      "SELECT id, version, doc FROM save_planets WHERE owner_id != ''",
      [],
    );
    await loadFleets(db, loaded, "", []);
    await loadMessages(db, loaded, "", []);
    await loadAllNpcBases(db, loaded);
  } else if (work?.maintenance) {
    await loadAllNpcBases(db, loaded);
    if (!planetRows) {
      await loadPlanetDocs(
        db,
        loaded,
        "SELECT id, version, doc FROM save_planets WHERE owner_id != ''",
        [],
      );
    }
    await loadFleets(db, loaded, "", []);
    const systems = systemPairs(Object.values(loaded.universe.planets));
    await loadScheduledRows(db, loaded, systems, false, false);
    await loadMessages(db, loaded, "WHERE kind = 'event'", []);
    loaded.universe.capOverduePirateRaids = true;
  } else if (wide) {
    await loadAllNpcBases(db, loaded);
    placePirates = placePirates || pirateSitesNeeded(loaded.universe);
    if (!planetRows) {
      await loadPlanetDocs(
        db,
        loaded,
        "SELECT id, version, doc FROM save_planets WHERE owner_id != ''",
        [],
      );
    }
    const systems = systemPairs(Object.values(loaded.universe.planets));
    await loadScheduledRows(db, loaded, systems, true, placePirates);
    occupancyLoaded = placePirates;
  } else {
    if (requestedIds.length) {
      const rows = await allInList<{ id: string; version: number; doc: string }>(
        db,
        requestedIds,
        (ids) => `SELECT id, version, doc FROM save_planets WHERE owner_id IN (${ids.clause})`,
      );
      applyPlanetRows(loaded, rows);
    }
    if (planetIds.length) {
      const rows = await allInList<{ id: string; version: number; doc: string }>(
        db,
        planetIds,
        (extra) => `SELECT id, version, doc FROM save_planets WHERE id IN (${extra.clause})`,
      );
      applyPlanetRows(loaded, rows, planetIds);
    }
    const systems = new Map<string, [number, number]>();
    if (work?.galaxy && work.system) systems.set(`${work.galaxy}:${work.system}`, [work.galaxy, work.system]);
    for (const pair of work?.extraSystems ?? []) {
      systems.set(`${pair[0]}:${pair[1]}`, pair);
    }
    for (const id of requestedIds) {
      const player = loaded.universe.players[id];
      const home = player ? loaded.universe.planets[player.activePlanetId] ?? loaded.universe.planets[player.homePlanetId] : undefined;
      if (home) systems.set(`${home.coords.galaxy}:${home.coords.system}`, [home.coords.galaxy, home.coords.system]);
    }
    const pairs = [...systems.values()];
    await loadPlanetsAt(db, loaded, pairs);
    if (requestedIds.length) {
      await loadPlayerFleets(db, loaded, requestedIds, work?.dueFleetIds ?? []);
      await loadPlayerMessages(db, loaded, requestedIds);
    }
    await loadSystems(db, loaded, pairs);
    await loadNpcBasesForView(db, loaded, work);
  }

  if (!work?.npc) loaded.universe.skipNpcRaids = true;
  if (work?.fleetDrain) {
    loaded.universe.skipPirateTopUp = true;
  } else {
    if (!placePirates) placePirates = pirateSitesNeeded(loaded.universe);
    if (work?.npc && !loaded.npcBasesComplete) loaded.universe.skipPirateTopUp = true;
    else if (placePirates) {
      if (!occupancyLoaded) await loadOccupancy(db, loaded);
    } else {
      loaded.universe.skipPirateTopUp = true;
    }
  }
  const now = Date.now();
  if (!work?.npc && !work?.full) {
    if (work?.galaxy && work.system) ensureSystemVisited(loaded.universe, work.galaxy, work.system, now);
    for (const id of requestedIds) {
      const player = loaded.universe.players[id];
      const home = player && loaded.universe.planets[player.homePlanetId];
      if (home) ensureSystemVisited(loaded.universe, home.coords.galaxy, home.coords.system, now);
    }
  }
  armLoadedRoster(loaded.universe);
  return loaded;
}

function planetResolved(loaded: LoadedRows, id: string): boolean {
  return loaded.fullPlanetIds.has(id) || loaded.absentPlanetIds.has(id);
}

/** A fleet deleted only because its planet was not in this working set goes back. */
export function restoreUnresolvedFleets(loaded: LoadedRows): void {
  const fleets = loaded.universe.fleets;
  const resolved = currentScope()?.budget?.resolvedFleetIds;
  for (const [id, fleet] of loaded.fleetSnapshots) {
    if (fleets[id]) continue;
    if (resolved?.has(id)) continue;
    const originOk = Boolean(fleet.originPlanetId) && planetResolved(loaded, fleet.originPlanetId);
    const targetOk = !fleet.targetPlanetId || planetResolved(loaded, fleet.targetPlanetId);
    if (!originOk || !targetOk) fleets[id] = fleet;
  }
}

/**
 * True when this read changed a fleet's arrival (phase, time, or removal).
 * A quiet resource tick is not an arrival. Used so a missed lock does not
 * pretend the fleet already resolved.
 */
function fleetArrivalMoved(loaded: LoadedRows): boolean {
  const live = loaded.universe.fleets ?? {};
  const seen = new Set<string>();
  for (const fleet of Object.values(live)) {
    seen.add(fleet.id);
    const prev = loaded.fleetSnapshots.get(fleet.id);
    if (!prev) continue;
    if (prev.phase !== fleet.phase || prev.arrivesAt !== fleet.arrivesAt) return true;
  }
  for (const id of loaded.fleetSnapshots.keys()) {
    if (!seen.has(id)) return true;
  }
  return false;
}

function markFleetPersistMissed<T>(result: T): T {
  if (!(result instanceof Response)) return result;
  const headers = new Headers(result.headers);
  headers.set("X-Starhold-Fleet-Persist", "missed");
  return new Response(result.body, {
    status: result.status,
    statusText: result.statusText,
    headers,
  }) as T;
}

function memorySystems(universe: UniverseState): Map<string, SystemWrite> {
  const map = new Map<string, SystemWrite>();
  const bucket = (galaxy: number, system: number) => {
    const key = `${galaxy}:${system}`;
    let row = map.get(key);
    if (!row) {
      row = { galaxy, system, version: 0, asteroids: {}, debris: {} };
      map.set(key, row);
    }
    return row;
  };
  for (const [id, field] of Object.entries(universe.asteroids ?? {})) {
    bucket(field.coords.galaxy, field.coords.system).asteroids[id] = field;
  }
  for (const [id, field] of Object.entries(universe.debris ?? {})) {
    bucket(field.coords.galaxy, field.coords.system).debris[id] = field;
  }
  return map;
}

/** Loaded systems are written exactly, including {}. Unloaded systems merge. */
export async function planSystemWrites(db: D1Like, loaded: LoadedRows): Promise<SystemWrite[]> {
  const memory = memorySystems(loaded.universe);
  for (const key of loaded.loadedSystemKeys) {
    if (memory.has(key)) continue;
    const [galaxy, system] = key.split(":").map(Number) as [number, number];
    memory.set(key, { galaxy, system, version: 0, asteroids: {}, debris: {} });
  }
  const writes: SystemWrite[] = [];
  const merge: SystemWrite[] = [];
  for (const [key, draft] of memory) {
    const next = stable({ asteroids: draft.asteroids, debris: draft.debris });
    if (loaded.loadedSystemKeys.has(key)) {
      if (loaded.fingerprints.get(`system:${key}`) === next) continue;
      writes.push({ ...draft, version: loaded.systemVersions.get(key) ?? 0 });
    } else if (Object.keys(draft.asteroids).length || Object.keys(draft.debris).length) {
      merge.push(draft);
    }
  }
  const mergeGroups = chunkRows(merge, 40);
  const storedGroups = await batchAll<{
    galaxy: number;
    system: number;
    version: number;
    asteroids: string;
    debris: string;
  }>(
    db,
    mergeGroups.map((group) => {
      const clause = group.map(() => "(galaxy = ? AND system = ?)").join(" OR ");
      return {
        sql: `SELECT galaxy, system, version, asteroids, debris FROM save_systems WHERE ${clause}`,
        values: group.flatMap((row) => [row.galaxy, row.system]),
      };
    }),
  );
  for (let index = 0; index < mergeGroups.length; index += 1) {
    const group = mergeGroups[index]!;
    const stored = storedGroups[index]!;
    const byKey = new Map(stored.map((row) => [`${row.galaxy}:${row.system}`, row]));
    for (const draft of group) {
      const row = byKey.get(`${draft.galaxy}:${draft.system}`);
      const asteroids = {
        ...(row ? (timedParse(row.asteroids) as Record<string, AsteroidField>) : {}),
        ...draft.asteroids,
      };
      const debris = {
        ...(row ? (timedParse(row.debris) as Record<string, DebrisField>) : {}),
        ...draft.debris,
      };
      const before = stable({
        asteroids: row ? timedParse(row.asteroids) : {},
        debris: row ? timedParse(row.debris) : {},
      });
      const next = stable({ asteroids, debris });
      if (row && before === next) continue;
      writes.push({
        galaxy: draft.galaxy,
        system: draft.system,
        version: row?.version ?? 0,
        asteroids,
        debris,
      });
    }
  }
  return writes;
}

interface Check {
  sql: string;
  values: unknown[];
}

function valuesFrom(columns: string[], rows: unknown[][]): { sql: string; values: unknown[] } {
  const one = `SELECT ${columns.map((column) => `? AS ${column}`).join(", ")}`;
  return { sql: rows.map(() => one).join(" UNION ALL "), values: rows.flat() };
}

function pushUpdate(
  db: D1Like,
  stmts: D1Stmt[],
  table: string,
  columns: string[],
  keyColumns: string[],
  rows: unknown[][],
): number {
  if (!rows.length) return 0;
  let groups = 0;
  for (const group of chunkRows(rows, SQL_ROWS)) {
    const incoming = valuesFrom([...columns, ...keyColumns.map((column) => `old_${column}`), "old_version"], group);
    const assignments = columns.map((column) => `${column} = v.${column}`).join(", ");
    const where = [
      ...keyColumns.map((column) => `${table}.${column} = v.old_${column}`),
      `${table}.version = v.old_version`,
    ].join(" AND ");
    stmts.push(
      bind(
        db,
        `UPDATE ${table} SET ${assignments} FROM (${incoming.sql}) AS v WHERE ${where}`,
        incoming.values,
      ),
    );
    stmts.push(
      bind(
        db,
        "INSERT INTO save_assert (ok) SELECT CASE WHEN changes() = ? THEN 1 ELSE 0 END",
        [group.length],
      ),
    );
    groups += 1;
  }
  return groups;
}

function pushInsert(
  db: D1Like,
  stmts: D1Stmt[],
  sql: string,
  columnsPerRow: number,
  rows: unknown[][],
): void {
  for (const group of chunkRows(rows, SQL_ROWS)) {
    const values = group.flat();
    const tuple = `(${new Array(columnsPerRow).fill("?").join(", ")})`;
    stmts.push(bind(db, `${sql} ${group.map(() => tuple).join(", ")}`, values));
  }
}

function isStaleError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /CHECK constraint|constraint failed|stale row/i.test(message);
}

async function commitRows(db: D1Like, stmts: D1Stmt[]): Promise<void> {
  if (!stmts.length) return;
  if (saveAbort === "before-commit") {
    saveAbort = null;
    throw new SaveKilledError();
  }
  try {
    await db.batch(stmts);
  } catch (err) {
    if (isStaleError(err)) throw new RowStaleError();
    throw err;
  }
  if (saveAbort === "after-commit") {
    saveAbort = null;
    throw new SaveKilledError();
  }
}

function withKeptRankHistory(
  row: HighscoreEntry,
  historyByPlayer: ReadonlyMap<string, NonNullable<HighscoreEntry["rankHistory"]>>,
): HighscoreEntry {
  const rankHistory = historyByPlayer.get(row.playerId);
  if (!rankHistory?.length) return row;
  return { ...row, rankHistory };
}

function rerank(rows: HighscoreEntry[]): HighscoreEntry[] {
  const sorted = [...rows].sort(
    (a, b) =>
      b.points - a.points ||
      b.level - a.level ||
      b.xpTotal - a.xpTotal ||
      a.playerId.localeCompare(b.playerId),
  );
  return sorted.map((row, index) => ({ ...row, rank: index + 1 }));
}

async function overlayUnloadedNpcGalaxies(db: D1Like, loaded: LoadedRows): Promise<void> {
  if (loaded.npcBasesComplete) return;
  const missing = npcGalaxyDrafts(loaded.universe).filter((row) => !loaded.npcBaseVersions.has(row.key));
  if (!missing.length) return;
  for (const group of chunkRows(missing, SQL_ROWS)) {
    const clause = group.map(() => "(kind = ? AND galaxy = ?)").join(" OR ");
    const rows = await all<NpcGalaxyRow>(
      db,
      `${NPC_BASE_SELECT} WHERE ${clause}`,
      ...group.flatMap((row) => [row.kind, row.galaxy]),
    );
    applyNpcGalaxyRows(loaded, rows);
  }
}

function syncNpcBaseCount(loaded: LoadedRows): void {
  const universe = loaded.universe;
  const bodies =
    Object.keys(universe.pirateBases ?? {}).length + Object.keys(universe.alienBases ?? {}).length;
  if (loaded.npcBasesComplete) {
    universe.npcBaseCount = bodies;
    return;
  }
  if (universe.npcBaseCount == null) return;
  universe.npcBaseCount = Math.max(0, universe.npcBaseCount + (bodies - loaded.npcBodiesAtLoad));
}

async function saveWorkingSet(
  db: D1Like,
  loaded: LoadedRows,
  rebuildScores: boolean,
  pruneMail = false,
): Promise<void> {
  const universe = loaded.universe;
  delete universe.skipNpcRaids;
  delete universe.skipPirateTopUp;
  delete universe.capOverduePirateRaids;
  delete universe.pirateRaidCapRows;
  await overlayUnloadedNpcGalaxies(db, loaded);
  syncNpcBaseCount(loaded);
  const stmts: D1Stmt[] = [];
  let guards = 0;
  const newPlayerIds: string[] = [];
  const changedPlayerIds: string[] = [];

  const nextWorld = loaded.freshParts ?? worldParts(loaded.universe);
  loaded.freshParts = undefined;
  if (!sameParts(nextWorld, loaded.worldParts)) {
    const version = loaded.worldVersion + 1;
    const doc = worldText(universe);
    guards += pushUpdate(
      db,
      stmts,
      "save_world",
      ["doc", "version"],
      ["id"],
      [[doc, version, "world", loaded.worldVersion]],
    );
    loaded.worldVersion = version;
    loaded.worldParts = nextWorld;
    loaded.worldStamp = nextWorld.shell;
  }

  const playerInserts: unknown[][] = [];
  const playerUpdates: unknown[][] = [];
  for (const player of Object.values(universe.players)) {
    const key = `player:${player.id}`;
    const next = stable(playerDoc(player));
    const previous = loaded.fingerprints.get(key);
    if (previous === undefined) {
      playerInserts.push([player.id, timedStringify(playerDoc(player))]);
      newPlayerIds.push(player.id);
      continue;
    }
    if (previous === next) continue;
    const version = (loaded.playerVersions.get(player.id) ?? 0) + 1;
    playerUpdates.push([timedStringify(playerDoc(player)), version, player.id, version - 1]);
    changedPlayerIds.push(player.id);
  }
  pushInsert(
    db,
    stmts,
    "INSERT INTO save_players (id, version, doc) VALUES",
    3,
    playerInserts.map((row) => [row[0], 1, row[1]]),
  );
  guards += pushUpdate(db, stmts, "save_players", ["doc", "version"], ["id"], playerUpdates);

  const planetInserts: unknown[][] = [];
  const planetUpdates: unknown[][] = [];
  for (const planet of Object.values(universe.planets)) {
    if (loaded.stubPlanetIds.has(planet.id) && !loaded.fullPlanetIds.has(planet.id)) continue;
    const key = `planet:${planet.id}`;
    const next = stable(planet);
    const previous = loaded.fingerprints.get(key);
    const fresh = !loaded.fullPlanetIds.has(planet.id) || previous === undefined;
    if (fresh) {
      planetInserts.push([
        planet.id,
        planet.ownerPlayerId || "",
        planet.coords.galaxy,
        planet.coords.system,
        planet.coords.slot,
        planet.kind ?? "planet",
        1,
        timedStringify(planet),
      ]);
      continue;
    }
    if (!planetChanged(loaded, planet, next)) continue;
    const version = (loaded.planetVersions.get(planet.id) ?? 0) + 1;
    planetUpdates.push([
      planet.ownerPlayerId || "",
      planet.coords.galaxy,
      planet.coords.system,
      planet.coords.slot,
      planet.kind ?? "planet",
      timedStringify(planet),
      version,
      planet.id,
      version - 1,
    ]);
    if (planet.ownerPlayerId) changedPlayerIds.push(planet.ownerPlayerId);
  }
  pushInsert(
    db,
    stmts,
    "INSERT INTO save_planets (id, owner_id, galaxy, system, slot, kind, version, doc) VALUES",
    8,
    planetInserts,
  );
  guards += pushUpdate(
    db,
    stmts,
    "save_planets",
    ["owner_id", "galaxy", "system", "slot", "kind", "doc", "version"],
    ["id"],
    planetUpdates,
  );

  const livePlanets = new Set(Object.keys(universe.planets));
  const planetDeletes: unknown[][] = [];
  for (const [id, version] of loaded.planetVersions) {
    if (livePlanets.has(id)) continue;
    planetDeletes.push([id, version]);
  }
  for (const group of chunkRows(planetDeletes, SQL_ROWS)) {
    const clause = group.map(() => "(id = ? AND version = ?)").join(" OR ");
    stmts.push(bind(db, `DELETE FROM save_planets WHERE ${clause}`, group.flat()));
    stmts.push(
      bind(db, "INSERT INTO save_assert (ok) SELECT CASE WHEN changes() = ? THEN 1 ELSE 0 END", [
        group.length,
      ]),
    );
    guards += 1;
  }

  const liveFleets = new Set(Object.keys(universe.fleets ?? {}));
  const fleetDeletes: unknown[][] = [];
  for (const [id, version] of loaded.fleetVersions) {
    if (liveFleets.has(id)) continue;
    fleetDeletes.push([id, version]);
  }
  for (const group of chunkRows(fleetDeletes, SQL_ROWS)) {
    const clause = group.map(() => "(id = ? AND version = ?)").join(" OR ");
    stmts.push(bind(db, `DELETE FROM save_fleets WHERE ${clause}`, group.flat()));
    stmts.push(bind(db, "INSERT INTO save_assert (ok) SELECT CASE WHEN changes() = ? THEN 1 ELSE 0 END", [group.length]));
    guards += 1;
  }
  const fleetInserts: unknown[][] = [];
  const fleetUpdates: unknown[][] = [];
  for (const fleet of Object.values(universe.fleets ?? {})) {
    const key = `fleet:${fleet.id}`;
    const next = stable(fleet);
    const previous = loaded.fingerprints.get(key);
    if (previous === undefined) {
      fleetInserts.push([
        fleet.id,
        fleet.ownerPlayerId,
        fleet.targetPlayerId || "",
        1,
        timedStringify(fleet),
      ]);
      continue;
    }
    if (previous === next) continue;
    const version = (loaded.fleetVersions.get(fleet.id) ?? 0) + 1;
    fleetUpdates.push([
      fleet.ownerPlayerId,
      fleet.targetPlayerId || "",
      timedStringify(fleet),
      version,
      fleet.id,
      version - 1,
    ]);
  }
  pushInsert(
    db,
    stmts,
    "INSERT INTO save_fleets (id, owner_id, target_owner_id, version, doc) VALUES",
    5,
    fleetInserts,
  );
  guards += pushUpdate(
    db,
    stmts,
    "save_fleets",
    ["owner_id", "target_owner_id", "doc", "version"],
    ["id"],
    fleetUpdates,
  );

  const drafts = messageDrafts(universe);
  const liveMessages = new Set(drafts.map((row) => row.id));
  const messageDeletes: unknown[][] = [];
  for (const [id, version] of loaded.messageVersions) {
    if (liveMessages.has(id)) continue;
    messageDeletes.push([id, version]);
  }
  for (const group of chunkRows(messageDeletes, SQL_ROWS)) {
    const clause = group.map(() => "(id = ? AND version = ?)").join(" OR ");
    stmts.push(bind(db, `DELETE FROM save_messages WHERE ${clause}`, group.flat()));
    stmts.push(bind(db, "INSERT INTO save_assert (ok) SELECT CASE WHEN changes() = ? THEN 1 ELSE 0 END", [group.length]));
    guards += 1;
  }
  const messageInserts: unknown[][] = [];
  const messageUpdates: unknown[][] = [];
  for (const row of drafts) {
    const key = `message:${row.id}`;
    const previous = loaded.fingerprints.get(key);
    const untouched = row.kind === "report" && loaded.messageRefs.get(row.id) === row.doc;
    const next = untouched && previous !== undefined ? previous : timedStringify(row.doc);
    if (previous === undefined) {
      messageInserts.push([row.id, row.owner, row.defender, row.kind, 1, next]);
      continue;
    }
    if (previous === next) continue;
    const version = (loaded.messageVersions.get(row.id) ?? 0) + 1;
    messageUpdates.push([row.owner, row.defender, row.kind, next, version, row.id, version - 1]);
  }
  pushInsert(
    db,
    stmts,
    "INSERT INTO save_messages (id, owner_id, defender_id, kind, version, doc) VALUES",
    6,
    messageInserts,
  );
  guards += pushUpdate(
    db,
    stmts,
    "save_messages",
    ["owner_id", "defender_id", "kind", "doc", "version"],
    ["id"],
    messageUpdates,
  );

  const purge = loaded.messagePurge;
  if (purge) {
    const want = (bucket: "alerts" | "spy" | "combat"): boolean =>
      purge.category === "all" || purge.category === bucket;
    if (want("alerts")) {
      stmts.push(bind(db, "DELETE FROM save_messages WHERE kind = 'event' AND owner_id = ?", [purge.playerId]));
    }
    if (want("spy")) {
      stmts.push(bind(db, "DELETE FROM save_messages WHERE kind = 'spy' AND owner_id = ?", [purge.playerId]));
    }
    if (want("combat")) {
      stmts.push(bind(db, "DELETE FROM save_messages WHERE kind = 'expedition' AND owner_id = ?", [purge.playerId]));
      stmts.push(
        bind(
          db,
          `DELETE FROM save_messages
           WHERE kind = 'report' AND (owner_id = ? OR defender_id = ?)
             AND (
               json_extract(doc, '$.attackerPlayerId') IN ('npc_pirates', 'npc_aliens')
               OR json_extract(doc, '$.defenderPlayerId') IN ('npc_pirates', 'npc_aliens')
               OR json_extract(doc, '$.attackerPlayerId') IS NULL
               OR json_extract(doc, '$.defenderPlayerId') IS NULL
               OR json_extract(doc, '$.attackerPlayerId') = json_extract(doc, '$.defenderPlayerId')
             )`,
          [purge.playerId, purge.playerId],
        ),
      );
      for (const group of chunkRows(loaded.purgeReportIds, MAX_IN_BINDS)) {
        const list = inList(group);
        stmts.push(bind(db, `DELETE FROM save_messages WHERE id IN (${list.clause})`, list.values));
      }
    }
  }

  const systemInserts: unknown[][] = [];
  const systemUpdates: unknown[][] = [];
  for (const row of loaded.pendingSystems) {
    if (row.version === 0) {
      systemInserts.push([
        row.galaxy,
        row.system,
        1,
        timedStringify(row.asteroids),
        timedStringify(row.debris),
      ]);
    } else {
      const version = row.version + 1;
      systemUpdates.push([
        timedStringify(row.asteroids),
        timedStringify(row.debris),
        version,
        row.galaxy,
        row.system,
        row.version,
      ]);
    }
  }
  pushInsert(
    db,
    stmts,
    "INSERT INTO save_systems (galaxy, system, version, asteroids, debris) VALUES",
    5,
    systemInserts,
  );
  guards += pushUpdate(
    db,
    stmts,
    "save_systems",
    ["asteroids", "debris", "version"],
    ["galaxy", "system"],
    systemUpdates,
  );

  const liveBases = new Map(npcGalaxyDrafts(universe).map((row) => [row.key, row]));
  const baseDeletes: unknown[][] = [];
  for (const [key, version] of loaded.npcBaseVersions) {
    if (liveBases.has(key)) continue;
    const separator = key.indexOf(":");
    baseDeletes.push([key.slice(0, separator), Number(key.slice(separator + 1)), version]);
  }
  for (const group of chunkRows(baseDeletes, SQL_ROWS)) {
    const clause = group.map(() => "(kind = ? AND galaxy = ? AND version = ?)").join(" OR ");
    stmts.push(bind(db, `DELETE FROM save_npc_bases WHERE ${clause}`, group.flat()));
    stmts.push(
      bind(db, "INSERT INTO save_assert (ok) SELECT CASE WHEN changes() = ? THEN 1 ELSE 0 END", [
        group.length,
      ]),
    );
    guards += 1;
  }
  const baseInserts: unknown[][] = [];
  const baseUpdates: unknown[][] = [];
  for (const row of liveBases.values()) {
    const previous = loaded.fingerprints.get(`npc:${row.key}`);
    if (previous === undefined) {
      baseInserts.push([row.kind, row.galaxy, row.destroyed, 1, row.doc]);
      continue;
    }
    if (previous === row.doc) continue;
    const version = (loaded.npcBaseVersions.get(row.key) ?? 0) + 1;
    baseUpdates.push([row.destroyed, row.doc, version, row.kind, row.galaxy, version - 1]);
  }
  pushInsert(
    db,
    stmts,
    "INSERT INTO save_npc_bases (kind, galaxy, destroyed, version, doc) VALUES",
    5,
    baseInserts,
  );
  guards += pushUpdate(
    db,
    stmts,
    "save_npc_bases",
    ["destroyed", "doc", "version"],
    ["kind", "galaxy"],
    baseUpdates,
  );

  let boardJson: string | null = null;
  let allianceJson: string | null = null;
  let categoryDocs: CategoryHighscores | null = null;
  let boardAt = 0;
  if (loaded.deferScores) {
    // A drain pass does not rebuild or merge the boards. The next pass that
    // finishes the backlog scores every player.
  } else if (rebuildScores) {
    const now = Date.now();
    const previousRows = currentScope()?.priorHighscoreRows;
    const cache = buildHighscoreCache(universe, false, previousRows, now);
    const halls = await combatHallsForPartialSave(db, universe);
    boardJson = timedStringify({ ...cache, ...halls });
    allianceJson = timedStringify(allianceRankBoard(universe));
    categoryDocs = categoryHighscoreBoards(universe);
    boardAt = now;
  } else {
    // Keep the board in step with every player this save scored correctly:
    // new joiners plus changed players whose planets were all fully loaded.
    // Other rows stay as cached; a later maintenance pass rebuilds the board.
    const scoredIds = new Set(newPlayerIds);
    for (const id of changedPlayerIds) {
      const owned = Object.values(universe.planets).filter((p) => p.ownerPlayerId === id);
      if (owned.length && owned.every((p) => loaded.fullPlanetIds.has(p.id) || newPlayerIds.includes(id))) {
        scoredIds.add(id);
      }
    }
    if (scoredIds.size) {
      const cached = currentScope()?.highscores ?? [];
      const historyByPlayer = new Map(
        cached.flatMap((row) =>
          row.rankHistory?.length ? [[row.playerId, row.rankHistory] as const] : [],
        ),
      );
      const mine = highscoresBoard(universe)
        .filter((row) => scoredIds.has(row.playerId))
        .map((row) => withKeptRankHistory(row, historyByPlayer));
      if (mine.length) {
        const kept = cached.filter((row) => !scoredIds.has(row.playerId));
        const halls = await combatHallsForPartialSave(db, universe);
        boardJson = timedStringify({
          rows: rerank([...kept, ...mine]),
          hallOfFame: halls.hallOfFame,
          hallOfShame: halls.hallOfShame,
          hallOfWars: greatestWarsHall(universe),
        } satisfies HighscoreCache);
        // Merged into a cached board: keep its build time (-1) so the TTL rebuild
        // still happens. A board seeded from a partial working set gets time 0,
        // so the next maintenance pass treats it as expired and rebuilds it in full.
        boardAt = cached.length > 0
          ? -1
          : Object.keys(universe.players).length === newPlayerIds.length
            ? Date.now()
            : 0;
      }
    }
  }
  if (boardJson) {
    stmts.push(
      bind(
        db,
        `INSERT INTO save_highscores (id, built_at, doc) VALUES ('board', ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           built_at = CASE WHEN excluded.built_at < 0 THEN save_highscores.built_at ELSE excluded.built_at END,
           doc = excluded.doc`,
        [boardAt, boardJson],
      ),
    );
  }
  if (allianceJson) {
    stmts.push(
      bind(
        db,
        `INSERT INTO save_highscores (id, built_at, doc) VALUES ('alliances', ?, ?)
         ON CONFLICT(id) DO UPDATE SET built_at = excluded.built_at, doc = excluded.doc`,
        [boardAt, allianceJson],
      ),
    );
  }
  if (categoryDocs) {
    for (const id of HIGHSCORE_CATEGORY_IDS) {
      stmts.push(
        bind(
          db,
          `INSERT INTO save_highscores (id, built_at, doc) VALUES (?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET built_at = excluded.built_at, doc = excluded.doc`,
          [id, boardAt, timedStringify(categoryDocs[id])],
        ),
      );
    }
  }

  if (guards) stmts.push(bind(db, "DELETE FROM save_assert", []));
  if (pruneMail) await queueRetainedMessageDeletes(db, stmts);
  await commitRows(db, stmts);
}

/** Delete a small batch of messages and reports older than 14 days. */
export async function pruneRetainedMessages(db: D1Like): Promise<number> {
  await ensureRowTables(db);
  const stmts: D1Stmt[] = [];
  const removed = await queueRetainedMessageDeletes(db, stmts);
  if (stmts.length) await commitRows(db, stmts);
  return removed;
}

async function queueRetainedMessageDeletes(
  db: D1Like,
  stmts: D1Stmt[],
): Promise<number> {
  const rows = await all<{ id: string }>(
    db,
    `SELECT id FROM save_messages
     WHERE CAST(COALESCE(json_extract(doc, '$.at'), json_extract(doc, '$.createdAt'), 0) AS INTEGER) > 0
       AND CAST(COALESCE(json_extract(doc, '$.at'), json_extract(doc, '$.createdAt'), 0) AS INTEGER) < (
         SELECT COALESCE(MAX(CAST(COALESCE(json_extract(doc, '$.at'), json_extract(doc, '$.createdAt'), 0) AS INTEGER)), 0)
         FROM save_messages
       ) - ?
     LIMIT ?`,
    MESSAGE_RETENTION_MS,
    RETENTION_BATCH,
  );
  for (let i = 0; i < rows.length; i += SQL_ROWS) {
    const ids = rows.slice(i, i + SQL_ROWS).map((row) => row.id);
    stmts.push(
      bind(
        db,
        `DELETE FROM save_messages WHERE id IN (${ids.map(() => "?").join(", ")})`,
        ids,
      ),
    );
  }
  return rows.length;
}

async function readScoreCache(db: D1Like): Promise<{
  board: { builtAt: number; cache: HighscoreCache } | null;
  alliances: AllianceRankEntry[];
}> {
  const rows = await all<{ id: string; built_at: number; doc: string }>(
    db,
    "SELECT id, built_at, doc FROM save_highscores WHERE id IN ('board', 'alliances')",
  );
  let board: { builtAt: number; cache: HighscoreCache } | null = null;
  let alliances: AllianceRankEntry[] = [];
  for (const row of rows) {
    if (row.id === "board") {
      const parsed = timedParse(row.doc) as HighscoreCache | HighscoreEntry[];
      const cache: HighscoreCache = Array.isArray(parsed)
        ? { rows: parsed, hallOfFame: [], hallOfShame: [] }
        : {
            rows: parsed.rows ?? [],
            hallOfFame: parsed.hallOfFame ?? [],
            hallOfShame: parsed.hallOfShame ?? [],
            ...(parsed.hallOfWars ? { hallOfWars: parsed.hallOfWars } : {}),
          };
      board = { builtAt: row.built_at, cache };
    } else if (row.id === "alliances") {
      const parsed = timedParse(row.doc);
      alliances = Array.isArray(parsed) ? (parsed as AllianceRankEntry[]) : [];
    }
  }
  return { board, alliances };
}

async function readBoard(db: D1Like): Promise<{ builtAt: number; cache: HighscoreCache } | null> {
  return (await readScoreCache(db)).board;
}

/** Cached category boards. A missing row is an empty list. Does not scan players. */
export async function readCategoryHighscores(db: D1Like): Promise<CategoryHighscores> {
  await ensureRowTables(db);
  const rows = await all<{ id: string; doc: string }>(
    db,
    "SELECT id, doc FROM save_highscores WHERE id IN ('buildings', 'fleet', 'research', 'defense')",
  );
  const out = emptyCategoryHighscores();
  for (const row of rows) {
    if (!isHighscoreCategoryId(row.id)) continue;
    out[row.id] = categoryRows(row.doc);
  }
  return out;
}

function categoryRows(doc: string): CategoryHighscores[HighscoreCategoryId] {
  try {
    const parsed = timedParse(doc);
    return Array.isArray(parsed) ? (parsed as CategoryHighscores[HighscoreCategoryId]) : [];
  } catch {
    return [];
  }
}

async function resolvePlayerIds(db: D1Like, work: UniverseWork | undefined): Promise<string[]> {
  const ids = new Set((work?.playerIds ?? []).filter(Boolean) as string[]);
  const planetIds = [...new Set((work?.planetIds ?? []).filter((id): id is string => Boolean(id)))];
  if (planetIds.length) {
    const rows = await allInList<{ owner_id: string }>(
      db,
      planetIds,
      (list) => `SELECT owner_id FROM save_planets WHERE id IN (${list.clause}) AND owner_id != ''`,
    );
    for (const row of rows) ids.add(row.owner_id);
  }
  if (work?.lockSystemOwners && work.galaxy && work.system) {
    const rows = await all<{ owner_id: string }>(
      db,
      "SELECT owner_id FROM save_planets WHERE galaxy = ? AND system = ? AND owner_id != ''",
      work.galaxy,
      work.system,
    );
    for (const row of rows) ids.add(row.owner_id);
  }
  if (work?.galaxy && work.system && work.slot) {
    const row = await first<{ owner_id: string }>(
      db,
      "SELECT owner_id FROM save_planets WHERE galaxy = ? AND system = ? AND slot = ? AND owner_id != ''",
      work.galaxy,
      work.system,
      work.slot,
    );
    if (row?.owner_id) ids.add(row.owner_id);
  }
  return [...ids].sort();
}

function dueFleetLimit(): number | null {
  const fleets = currentScope()?.budget?.fleets;
  if (fleets == null || !Number.isFinite(fleets)) return null;
  return Math.max(0, Math.floor(fleets));
}

async function expandDueFleets(
  db: D1Like,
  playerIds: string[],
): Promise<{ planetIds: string[]; owners: string[]; systems: Array<[number, number]>; fleetIds: string[] }> {
  const limit = dueFleetLimit();
  const now = Date.now();
  // Two IN lists per statement. Chunk so a 110-player read stays under 90 binds.
  const chunkSize = Math.floor(MAX_IN_BINDS / 2);
  const found = new Map<string, {
    id: string;
    origin_planet_id: string | null;
    target_planet_id: string | null;
    galaxy: number | null;
    system: number | null;
    arrives_at: number | null;
  }>();
  for (const group of chunkRows(playerIds, chunkSize)) {
    const list = inList(group);
    const sql = `SELECT id,
        json_extract(doc, '$.originPlanetId') AS origin_planet_id,
        json_extract(doc, '$.targetPlanetId') AS target_planet_id,
        json_extract(doc, '$.targetCoords.galaxy') AS galaxy,
        json_extract(doc, '$.targetCoords.system') AS system,
        json_extract(doc, '$.arrivesAt') AS arrives_at
      FROM save_fleets
      WHERE (owner_id IN (${list.clause}) OR target_owner_id IN (${list.clause}))
        AND json_extract(doc, '$.arrivesAt') <= ?
      ORDER BY json_extract(doc, '$.arrivesAt') ASC
      ${limit == null ? "" : "LIMIT ?"}`;
    const values: unknown[] = [...list.values, ...list.values, now];
    if (limit != null) values.push(limit);
    const rows = await all<{
      id: string;
      origin_planet_id: string | null;
      target_planet_id: string | null;
      galaxy: number | null;
      system: number | null;
      arrives_at: number | null;
    }>(db, sql, ...values);
    for (const row of rows) found.set(row.id, row);
  }
  const fleets = [...found.values()].sort(
    (a, b) => (a.arrives_at ?? 0) - (b.arrives_at ?? 0) || a.id.localeCompare(b.id),
  );
  const chosen = limit == null ? fleets : fleets.slice(0, limit);
  const planetIds = new Set<string>();
  const systems = new Map<string, [number, number]>();
  const fleetIds: string[] = [];
  for (const fleet of chosen) {
    fleetIds.push(fleet.id);
    if (fleet.origin_planet_id) planetIds.add(fleet.origin_planet_id);
    if (fleet.target_planet_id) planetIds.add(fleet.target_planet_id);
    if (fleet.galaxy && fleet.system) {
      systems.set(`${fleet.galaxy}:${fleet.system}`, [fleet.galaxy, fleet.system]);
    }
  }
  const owners = new Set<string>();
  if (planetIds.size) {
    const ids = [...planetIds];
    const planets = await allInList<{ owner_id: string; galaxy: number; system: number }>(
      db,
      ids,
      (listIds) => `SELECT owner_id, galaxy, system FROM save_planets WHERE id IN (${listIds.clause})`,
    );
    for (const planet of planets) {
      if (planet.owner_id) owners.add(planet.owner_id);
      systems.set(`${planet.galaxy}:${planet.system}`, [planet.galaxy, planet.system]);
    }
  }
  return { planetIds: [...planetIds], owners: [...owners], systems: [...systems.values()], fleetIds };
}

/** Resources may drift this far from plain growth (float noise) and still count as untouched. */
const RESOURCE_EPSILON = 1e-6;

function sameResources(a: PlanetState["resources"], b: PlanetState["resources"]): boolean {
  return (
    Math.abs(a.metal - b.metal) <= RESOURCE_EPSILON &&
    Math.abs(a.crystal - b.crystal) <= RESOURCE_EPSILON &&
    Math.abs(a.deuterium - b.deuterium) <= RESOURCE_EPSILON
  );
}

/**
 * The fingerprint ignores resources so a tick-on-read does not rewrite the row.
 * A planet whose resources differ from plain growth of its loaded row (the same
 * tick, replayed on a copy) was changed by the request and must be written.
 */
function resourcesMoved(loaded: LoadedRows, planet: PlanetState): boolean {
  const raw = loaded.planetDocs.get(planet.id);
  if (raw === undefined) return false;
  const base = timedParse(raw) as PlanetState;
  if (sameResources(base.resources, planet.resources)) return false;
  const started = performance.now();
  try {
    const owner = loaded.universe.players[base.ownerPlayerId];
    const shadow = {
      ...loaded.universe,
      planets: { [base.id]: base },
      players: owner ? { [owner.id]: structuredClone(owner) } : {},
    } as UniverseState;
    if (planet.lastTickAt > base.lastTickAt) advancePlanetNow(shadow, base.id, planet.lastTickAt);
    return !sameResources(shadow.planets[base.id]!.resources, planet.resources);
  } finally {
    addCpu(performance.now() - started);
  }
}

function planetChanged(loaded: LoadedRows, planet: PlanetState, next: string): boolean {
  if (next !== loaded.fingerprints.get(`planet:${planet.id}`)) return true;
  return resourcesMoved(loaded, planet);
}

function changed(loaded: LoadedRows): boolean {
  const universe = loaded.universe;
  if (loaded.forceSave) return true;
  const nextParts = worldParts(universe);
  loaded.freshParts = nextParts;
  if (!sameParts(nextParts, loaded.worldParts)) return true;
  for (const player of Object.values(universe.players)) {
    if (stable(playerDoc(player)) !== loaded.fingerprints.get(`player:${player.id}`)) return true;
  }
  for (const planet of Object.values(universe.planets)) {
    if (loaded.stubPlanetIds.has(planet.id) && !loaded.fullPlanetIds.has(planet.id)) continue;
    if (planetChanged(loaded, planet, stable(planet))) return true;
  }
  for (const id of loaded.planetVersions.keys()) {
    if (!universe.planets[id]) return true;
  }
  for (const fleet of Object.values(universe.fleets ?? {})) {
    if (stable(fleet) !== loaded.fingerprints.get(`fleet:${fleet.id}`)) return true;
  }
  for (const row of messageDrafts(universe)) {
    const untouched = row.kind === "report" && loaded.messageRefs.get(row.id) === row.doc;
    if (untouched) continue;
    if (timedStringify(row.doc) !== loaded.fingerprints.get(`message:${row.id}`)) return true;
  }
  if (messageDrafts(universe).length !== loaded.messageVersions.size) return true;
  if (Object.keys(universe.fleets ?? {}).length !== loaded.fleetVersions.size) return true;
  if (npcBasesChanged(loaded)) return true;
  if (loaded.pendingSystems.length > 0) return true;
  return false;
}

function npcBasesChanged(loaded: LoadedRows): boolean {
  const live = new Set<string>();
  for (const row of npcGalaxyDrafts(loaded.universe)) {
    live.add(row.key);
    if (loaded.fingerprints.get(`npc:${row.key}`) !== row.doc) return true;
  }
  for (const key of loaded.npcBaseVersions.keys()) {
    if (!live.has(key)) return true;
  }
  return false;
}

async function attachBoard(db: D1Like, work: UniverseWork | undefined): Promise<void> {
  const scope = currentScope();
  if (scope) scope.rowSave = true;
  if (work?.npc || work?.fleetDrain) return;
  const cached = await readScoreCache(db);
  const board = cached.board;
  if (!scope) return;
  scope.allianceHighscores = cached.alliances;
  if (work?.refreshScores) {
    scope.priorHighscoreRows = board?.cache.rows ?? [];
    scope.highscores = undefined;
    scope.hallOfFame = undefined;
    scope.hallOfShame = undefined;
    return;
  }
  if (work?.maintenance) {
    scope.priorHighscoreRows = board?.cache.rows ?? [];
    scope.highscores = board?.cache.rows ?? [];
    scope.hallOfFame = board?.cache.hallOfFame ?? [];
    scope.hallOfShame = board?.cache.hallOfShame ?? [];
    return;
  }
  scope.priorHighscoreRows = undefined;
  scope.highscores = board?.cache.rows ?? [];
  scope.hallOfFame = board?.cache.hallOfFame ?? [];
  scope.hallOfShame = board?.cache.hallOfShame ?? [];
}

async function runGame<T>(
  universe: UniverseState,
  fn: (universe: UniverseState) => T | Promise<T>,
): Promise<T> {
  const started = performance.now();
  const scope = currentScope();
  if (scope?.budget?.timeBudgetMs != null) {
    budgetScheduledTickAfterLoad(scope.budget, started, scope.cpuMs);
  }
  try {
    return await fn(universe);
  } finally {
    addCpu(performance.now() - started);
  }
}

function hiddenIdSet(raw: string | null): Set<string> {
  const ids = new Set<string>();
  if (!raw) return ids;
  try {
    const parsed = timedParse(raw) as unknown;
    if (Array.isArray(parsed)) {
      for (const id of parsed) if (typeof id === "string") ids.add(id);
    }
  } catch {
    /* a bad hidden list still counts as present so the row is not dropped */
  }
  return ids;
}

/**
 * Extend a windowed delete to every matching row. NPC, spy, expedition, and
 * event rows are removed. A player-vs-player report is hidden, and the row
 * is removed only when the other commander already hid it or is not in
 * save_players. Loaded ids that leave memory stay in messageVersions so the
 * versioned delete still matches; the bulk delete then covers the rest.
 */
async function prepareMessagePurge(db: D1Like, loaded: LoadedRows): Promise<void> {
  const purge = loaded.messagePurge;
  if (!purge) return;
  const player = loaded.universe.players[purge.playerId];
  if (!player) return;
  loaded.forceSave = true;
  const want = (bucket: "alerts" | "spy" | "combat"): boolean =>
    purge.category === "all" || purge.category === bucket;
  if (!want("combat")) return;

  const rows = await all<{ id: string; attacker: string | null; defender: string | null }>(
    db,
    `SELECT id,
       json_extract(doc, '$.attackerPlayerId') AS attacker,
       json_extract(doc, '$.defenderPlayerId') AS defender
     FROM save_messages
     WHERE kind = 'report' AND (owner_id = ? OR defender_id = ?)`,
    purge.playerId,
    purge.playerId,
  );
  const others = new Set<string>();
  const pvp: Array<{ id: string; other: string }> = [];
  for (const row of rows) {
    const attacker = row.attacker ?? "";
    const defender = row.defender ?? "";
    const other = attacker === purge.playerId ? defender : attacker;
    const npc =
      !other ||
      other === purge.playerId ||
      other === "npc_pirates" ||
      other === "npc_aliens";
    if (npc) continue;
    others.add(other);
    pvp.push({ id: row.id, other });
  }
  const alive = new Map<string, Set<string>>();
  if (others.size) {
    const found = await allInList<{ id: string; hidden: string | null }>(
      db,
      [...others],
      (list) =>
        `SELECT id, json_extract(doc, '$.hiddenReportIds') AS hidden FROM save_players WHERE id IN (${list.clause})`,
    );
    for (const row of found) {
      const hidden = hiddenIdSet(row.hidden);
      const memory = loaded.universe.players[row.id];
      if (memory?.hiddenReportIds) {
        for (const id of memory.hiddenReportIds) hidden.add(id);
      }
      alive.set(row.id, hidden);
    }
  }
  if (!Array.isArray(player.hiddenReportIds)) player.hiddenReportIds = [];
  const already = new Set(player.hiddenReportIds);
  const drop: string[] = [];
  for (const row of pvp) {
    const otherHidden = alive.get(row.other);
    if (!otherHidden || otherHidden.has(row.id)) {
      drop.push(row.id);
      delete loaded.universe.reports[row.id];
      continue;
    }
    if (!already.has(row.id)) {
      player.hiddenReportIds.push(row.id);
      already.add(row.id);
    }
    // deletePlayerMessages drops a shared report when the other commander
    // was not in this working set. Put that row back out of the delete set
    // so the saved copy stays until they hide it too.
    if (!loaded.universe.reports[row.id]) loaded.messageVersions.delete(row.id);
  }
  loaded.purgeReportIds = drop;
}

function realCommanderId(id: string | null | undefined): id is string {
  return Boolean(id) && id !== "npc_pirates" && id !== "npc_aliens";
}

/**
 * Overdue outbound pirate raids whose planet row is already gone.
 * One 30-minute pass deletes at most this many so the statement stays cheap
 * and a backlog the size of the live 1,449 clears in a few passes.
 */
export const ORPHAN_PIRATE_RAID_LIMIT = 500;

const ORPHAN_PIRATE_WHERE = `
  fleet.owner_id = 'npc_pirates'
  AND json_extract(fleet.doc, '$.ownerPlayerId') = 'npc_pirates'
  AND json_extract(fleet.doc, '$.phase') = 'outbound'
  AND json_extract(fleet.doc, '$.arrivesAt') <= ?
  AND IFNULL(json_extract(fleet.doc, '$.targetPlanetId'), '') != ''
  AND NOT EXISTS (
    SELECT 1 FROM save_planets AS planet
    WHERE planet.id = json_extract(fleet.doc, '$.targetPlanetId')
  )
`;

/**
 * Disband missing-planet pirate raids without loading the universe.
 * No combat report, message, or credited resources. Returning pirate fleets,
 * player fleets, and raids whose target still exists are not matched.
 * Fleet-id references checked on this branch: save_fleets indexes follow the
 * row. Pirate bases have no in-flight fleet id list. `recentRaidTargets` is
 * planet id to time, not a fleet id. #336's duplicate guard is that map plus a
 * deterministic fleet id checked against live fleets, so a deleted raid leaves
 * no base row to clear. ACS groups and occupations store player fleet ids,
 * not these npc_pirates rows. Reports are written only after a fight, which
 * this step never reaches, so message rows are left alone.
 */
export async function disbandOrphanPirateRaids(
  db: D1Like,
  now = Date.now(),
): Promise<{ removed: number; more: boolean }> {
  const started = performance.now();
  try {
    const removed = await run(
      db,
      `DELETE FROM save_fleets
       WHERE id IN (
         SELECT fleet.id FROM save_fleets AS fleet
         WHERE ${ORPHAN_PIRATE_WHERE}
         ORDER BY json_extract(fleet.doc, '$.arrivesAt') ASC, fleet.id ASC
         LIMIT ?
       )`,
      now,
      ORPHAN_PIRATE_RAID_LIMIT,
    );
    const left = await first<{ id: string }>(
      db,
      `SELECT fleet.id AS id FROM save_fleets AS fleet
       WHERE ${ORPHAN_PIRATE_WHERE}
       LIMIT 1`,
      now,
    );
    if (removed > 0) console.info(`orphan pirate raids disbanded=${removed}`);
    return { removed, more: left != null };
  } finally {
    addCpu(performance.now() - started);
  }
}

const OVERDUE_PIRATE_RAID_WHERE = `
  fleet.owner_id = 'npc_pirates'
  AND json_extract(fleet.doc, '$.ownerPlayerId') = 'npc_pirates'
  AND json_extract(fleet.doc, '$.phase') = 'outbound'
  AND json_extract(fleet.doc, '$.mission') = 'raid'
  AND IFNULL(json_extract(fleet.doc, '$.targetPlanetId'), '') != ''
  AND EXISTS (
    SELECT 1 FROM save_planets AS planet
    WHERE planet.id = json_extract(fleet.doc, '$.targetPlanetId')
  )
`;

/**
 * Drop overdue outbound pirate raids past the per-base cap and then the
 * per-planet cap. Same disband as a missing planet: no report and no credit.
 * One pass deletes at most ORPHAN_PIRATE_RAID_LIMIT ids. Keepers stay, so the
 * next pass continues. Orphans are not in this set.
 */
export async function capOverduePirateRaids(
  db: D1Like,
  now = Date.now(),
): Promise<{ removed: number; more: boolean }> {
  const started = performance.now();
  try {
    const rows = await all<{
      id: string;
      origin_planet_id: string | null;
      origin_base_id: string | null;
      target_planet_id: string | null;
      arrives_at: number | null;
    }>(
      db,
      `SELECT fleet.id AS id,
          json_extract(fleet.doc, '$.originPlanetId') AS origin_planet_id,
          json_extract(fleet.doc, '$.originPirateBaseId') AS origin_base_id,
          json_extract(fleet.doc, '$.targetPlanetId') AS target_planet_id,
          json_extract(fleet.doc, '$.arrivesAt') AS arrives_at
        FROM save_fleets AS fleet
        WHERE ${OVERDUE_PIRATE_RAID_WHERE}
          AND json_extract(fleet.doc, '$.arrivesAt') < ?`,
      now - MAINTENANCE_INTERVAL_MS,
    );
    const capRows: PirateRaidCapRow[] = rows.map((row) => ({
      id: row.id,
      ownerPlayerId: "npc_pirates",
      phase: "outbound",
      mission: "raid",
      arrivesAt: Number(row.arrives_at),
      originPlanetId: row.origin_planet_id ?? "",
      originPirateBaseId: row.origin_base_id ?? "",
      targetPlanetId: row.target_planet_id ?? "",
    }));
    const ids = cappedOverduePirateRaidIds(capRows, now, () => true);
    const batch = ids.slice(0, ORPHAN_PIRATE_RAID_LIMIT);
    let removed = 0;
    if (batch.length) {
      removed = await run(
        db,
        "DELETE FROM save_fleets WHERE id IN (SELECT json_each.value FROM json_each(?))",
        JSON.stringify(batch),
      );
    }
    if (removed > 0) console.info(`overdue pirate raids capped=${removed}`);
    return { removed, more: ids.length > batch.length };
  } finally {
    addCpu(performance.now() - started);
  }
}

/** In-flight pirate raids with a live planet, for the NPC cron that does not load fleet docs. */
async function attachPirateRaidCapIndex(db: D1Like, loaded: LoadedRows): Promise<void> {
  const started = performance.now();
  try {
    const rows = await all<{
      id: string;
      origin_planet_id: string | null;
      origin_base_id: string | null;
      target_planet_id: string | null;
      arrives_at: number | null;
    }>(
      db,
      `SELECT fleet.id AS id,
          json_extract(fleet.doc, '$.originPlanetId') AS origin_planet_id,
          json_extract(fleet.doc, '$.originPirateBaseId') AS origin_base_id,
          json_extract(fleet.doc, '$.targetPlanetId') AS target_planet_id,
          json_extract(fleet.doc, '$.arrivesAt') AS arrives_at
        FROM save_fleets AS fleet
        WHERE ${OVERDUE_PIRATE_RAID_WHERE}`,
    );
    loaded.universe.pirateRaidCapRows = rows.map((row) => ({
      id: row.id,
      ownerPlayerId: "npc_pirates",
      phase: "outbound",
      mission: "raid",
      arrivesAt: Number(row.arrives_at),
      originPlanetId: row.origin_planet_id ?? "",
      originPirateBaseId: row.origin_base_id ?? "",
      targetPlanetId: row.target_planet_id ?? "",
    }));
  } finally {
    addCpu(performance.now() - started);
  }
}

/**
 * When more due fleets remain than this pass can finish, load only that
 * batch. A pass that can clear the backlog stays on the full maintenance read
 * so highscores still rebuild.
 */
async function maintenanceDrainPlan(
  db: D1Like,
  force = false,
  holdOverduePirates = false,
): Promise<{
  fleetIds: string[];
  planetIds: string[];
  owners: string[];
  systems: Array<[number, number]>;
} | null> {
  const limit = dueFleetLimit();
  if (limit == null || limit <= 0) return null;
  const now = Date.now();
  const hold = holdOverduePirates
    ? `AND NOT (
          json_extract(save_fleets.doc, '$.ownerPlayerId') = 'npc_pirates'
          AND json_extract(save_fleets.doc, '$.phase') = 'outbound'
          AND json_extract(save_fleets.doc, '$.mission') = 'raid'
          AND json_extract(save_fleets.doc, '$.arrivesAt') < ?
        )`
    : "";
  const values: unknown[] = [now];
  if (holdOverduePirates) values.push(now - MAINTENANCE_INTERVAL_MS);
  values.push(limit + 1);
  const rows = await all<{
    id: string;
    origin_planet_id: string | null;
    target_planet_id: string | null;
    owner_id: string | null;
    target_player_id: string | null;
    galaxy: number | null;
    system: number | null;
  }>(
    db,
    `SELECT id,
        json_extract(doc, '$.originPlanetId') AS origin_planet_id,
        json_extract(doc, '$.targetPlanetId') AS target_planet_id,
        json_extract(doc, '$.ownerPlayerId') AS owner_id,
        json_extract(doc, '$.targetPlayerId') AS target_player_id,
        json_extract(doc, '$.targetCoords.galaxy') AS galaxy,
        json_extract(doc, '$.targetCoords.system') AS system
      FROM save_fleets
      WHERE json_extract(save_fleets.doc, '$.arrivesAt') <= ?
        AND (
          json_extract(save_fleets.doc, '$.targetPlanetId') IS NULL
          OR json_extract(save_fleets.doc, '$.targetPlanetId') = ''
          OR EXISTS (
            SELECT 1 FROM save_planets AS planet
            WHERE planet.id = json_extract(save_fleets.doc, '$.targetPlanetId')
          )
        )
        ${hold}
      ORDER BY json_extract(save_fleets.doc, '$.arrivesAt') ASC, save_fleets.id ASC
      LIMIT ?`,
    ...values,
  );
  if (rows.length === 0) {
    return force ? { fleetIds: [], planetIds: [], owners: [], systems: [] } : null;
  }
  if (!force && rows.length <= limit) return null;
  const chosen = rows.slice(0, limit);
  const planetIds = new Set<string>();
  const systems = new Map<string, [number, number]>();
  const owners = new Set<string>();
  for (const fleet of chosen) {
    if (fleet.origin_planet_id) planetIds.add(fleet.origin_planet_id);
    if (fleet.target_planet_id) planetIds.add(fleet.target_planet_id);
    if (realCommanderId(fleet.owner_id)) owners.add(fleet.owner_id);
    if (realCommanderId(fleet.target_player_id)) owners.add(fleet.target_player_id);
    if (fleet.galaxy && fleet.system) {
      systems.set(`${fleet.galaxy}:${fleet.system}`, [Number(fleet.galaxy), Number(fleet.system)]);
    }
  }
  if (planetIds.size) {
    const planets = await allInList<{ owner_id: string; galaxy: number; system: number }>(
      db,
      [...planetIds],
      (list) => `SELECT owner_id, galaxy, system FROM save_planets WHERE id IN (${list.clause})`,
    );
    for (const planet of planets) {
      if (realCommanderId(planet.owner_id)) owners.add(planet.owner_id);
      if (planet.galaxy && planet.system) {
        systems.set(`${planet.galaxy}:${planet.system}`, [planet.galaxy, planet.system]);
      }
    }
  }
  return {
    fleetIds: chosen.map((fleet) => fleet.id),
    planetIds: [...planetIds],
    owners: [...owners],
    systems: [...systems.values()],
  };
}

/**
 * Writes lock the named players (or the world, when the action is global)
 * and reject a stale row version. Reads never wait on a lock.
 */
export async function withRowUniverse<T>(
  db: D1Like,
  kv: KvStore | null,
  fn: (universe: UniverseState) => T | Promise<T>,
  work: UniverseWork | undefined,
  wait: boolean,
): Promise<T> {
  await ensureRowTables(db);
  if (!(await migrationDone(db))) {
    throw new Error("Row save is not migrated.");
  }
  let job = work;
  if (job?.refreshScores) {
    const board = await readBoard(db);
    if (board && !highscoreCacheExpired(board.builtAt)) {
      job = { ...job, refreshScores: false };
    }
  }
  if (work?.maintenance && !work.full && !work.fleetDrain) {
    const capped = await capOverduePirateRaids(db);
    const orphans = await disbandOrphanPirateRaids(db);
    // Leftover over-cap raids and missing-planet raids are not safe to parse.
    // While the cap delete is unfinished, do not fight overdue pirate raids.
    const drain = await maintenanceDrainPlan(db, capped.more || orphans.more, capped.more);
    if (drain) {
      job = {
        ...work,
        fleetDrain: true,
        playerIds: drain.owners,
        planetIds: drain.planetIds,
        extraSystems: [...(work.extraSystems ?? []), ...drain.systems],
        dueFleetIds: drain.fleetIds,
      };
    }
  }
  const broad = Boolean(
    (job?.maintenance && !job.fleetDrain) ||
      job?.catalog ||
      job?.npc ||
      job?.full ||
      job?.refreshScores,
  );
  const requested = [...new Set((job?.playerIds ?? []).filter(Boolean))] as string[];
  const due =
    broad || requested.length === 0
      ? { planetIds: [] as string[], owners: [] as string[], systems: [] as Array<[number, number]>, fleetIds: [] as string[] }
      : await expandDueFleets(db, requested);

  const merged: UniverseWork = {
    ...job,
    playerIds: [...new Set([...requested, ...due.owners])],
    planetIds: [...new Set([...(job?.planetIds ?? []), ...due.planetIds])],
    extraSystems: [...(job?.extraSystems ?? []), ...due.systems],
    dueFleetIds: job?.fleetDrain ? job.dueFleetIds : due.fleetIds,
  };
  const playerIds = [
    ...new Set([...(await resolvePlayerIds(db, job)), ...due.owners]),
  ].sort();
  const locks = broad || job?.fleetDrain || playerIds.length === 0 ? ["__world__"] : playerIds;
  const loadWork: UniverseWork = {
    ...merged,
    playerIds: playerIds.length ? playerIds : merged.playerIds,
  };

  const play = async () => {
    const loaded = await loadWorkingSet(db, loadWork);
    if (job?.npc && loaded.legacyWorldFormat) loaded.forceSave = true;
    await attachBoard(db, job);
    if (job?.maintenance && !job.fleetDrain) {
      ensureAllianceWars(loaded.universe, Date.now());
    }
    watchPush(loaded.universe);
    let result: T;
    try {
      result = await runGame(loaded.universe, fn);
    } catch (err) {
      dropPush(loaded.universe);
      throw err;
    }
    if (job?.messagePurge) {
      loaded.messagePurge = job.messagePurge;
      await prepareMessagePurge(db, loaded);
    }
    if (job?.npc) continueNpcBasePage(loaded);
    restoreUnresolvedFleets(loaded);
    loaded.pendingSystems = await planSystemWrites(db, loaded);
    const scoresDue = Boolean(
      job?.refreshScores || (job?.maintenance && !job.fleetDrain),
    );
    const pruneMail = Boolean(job?.maintenance && !job.fleetDrain);
    return { loaded, result, scoresDue, pruneMail };
  };

  const runOnce = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { loaded, result, scoresDue, pruneMail } = await play();
      if (!changed(loaded) && !scoresDue && !pruneMail) {
        dropPush(loaded.universe);
        return result;
      }
      if (!kv || !(await acquireLocks(kv, locks, false))) {
        dropPush(loaded.universe);
        // A lost lock is still HTTP 200. Mark the body so the client keeps
        // the last saved fleet and retries instead of dropping the row.
        // Scan only on this miss so a quiet locked read stays on the old budget.
        if (fleetArrivalMoved(loaded)) return markFleetPersistMissed(result);
        return result;
      }
      try {
        await saveWorkingSet(db, loaded, scoresDue, pruneMail);
        commitPush(loaded.universe);
        return result;
      } catch (err) {
        dropPush(loaded.universe);
        if (!(err instanceof RowStaleError) || attempt === 2) {
          if (err instanceof RowStaleError && fleetArrivalMoved(loaded)) {
            return markFleetPersistMissed(result);
          }
          return result;
        }
      } finally {
        await releaseLocks(kv, locks);
      }
    }
    throw new RowStaleError();
  };

  if (wait) {
    if (!kv) throw new Error("Row save needs the kv lock table.");
    if (!(await acquireLocks(kv, locks, true))) {
      throw new UniverseBusyError();
    }
    let killed = false;
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const played = await play();
          try {
            if (changed(played.loaded) || played.scoresDue || played.pruneMail) {
              await saveWorkingSet(db, played.loaded, played.scoresDue, played.pruneMail);
              commitPush(played.loaded.universe);
            } else {
              dropPush(played.loaded.universe);
              if (job?.npc || job?.maintenance) drainPush(db);
            }
            return played.result;
          } catch (err) {
            dropPush(played.loaded.universe);
            throw err;
          }
        } catch (err) {
          if (err instanceof SaveKilledError) {
            killed = true;
            throw err;
          }
          if (!(err instanceof RowStaleError) || attempt === 3) throw err;
        }
      }
      throw new RowStaleError();
    } finally {
      if (!killed) await releaseLocks(kv, locks);
    }
  }
  return runOnce();
}

const ROLLBACK_PAGE = 30;
export const ROLLBACK_STALE_MS = 5 * 60 * 1000;

interface RollbackCursor {
  stage: "world" | "players" | "done";
  cursor: string;
  written: number;
  updatedAt?: number;
}

function queueKv(db: D1Like, stmts: D1Stmt[], key: string, value: unknown): void {
  const text = timedStringify(value);
  const chunked = splitChunkText(text);
  queue(db, stmts, "DELETE FROM kv WHERE key = ? OR key GLOB ?", [key, `${key}#*`]);
  if (!chunked) {
    queue(db, stmts, "INSERT INTO kv (key, value, expires_at) VALUES (?, ?, ?)", [key, text, null]);
    return;
  }
  queue(db, stmts, "INSERT INTO kv (key, value, expires_at) VALUES (?, ?, ?)", [key, chunked.manifest, null]);
  chunked.parts.forEach((part, index) => {
    queue(db, stmts, "INSERT INTO kv (key, value, expires_at) VALUES (?, ?, ?)", [chunkKey(key, index), part, null]);
  });
}

async function readRollback(db: D1Like): Promise<RollbackCursor> {
  const row = await first<{ value: string }>(db, "SELECT value FROM save_meta WHERE id = ?", "rollback");
  if (!row) return { stage: "world", cursor: "", written: 0, updatedAt: Date.now() };
  try {
    const parsed = timedParse(row.value) as RollbackCursor;
    const stage = parsed.stage === "players" || parsed.stage === "done" ? parsed.stage : "world";
    return {
      stage,
      cursor: parsed.cursor || "",
      written: parsed.written ?? 0,
      updatedAt: parsed.updatedAt ?? 0,
    };
  } catch {
    return { stage: "world", cursor: "", written: 0, updatedAt: Date.now() };
  }
}

/**
 * Copy row tables back into the kv slices main already loads.
 * One page per call, one atomic batch, so a 100-player universe stays under
 * the 50-query cap. Repeat until `done`. Does not delete save_*.
 * `kv` is unused: the batch writes the kv table directly so the page is one subrequest.
 */
export async function rollbackRowsToLegacy(
  db: D1Like,
  _kv: KvStore,
  options?: { restart?: boolean },
): Promise<{ players: number; systems: number; done: boolean }> {
  await ensureRowTables(db);
  if (!(await migrationDone(db))) throw new Error("Row save is not migrated.");

  const now = Date.now();
  let cursor = await readRollback(db);

  const isStale = Boolean(cursor.updatedAt && now - cursor.updatedAt > ROLLBACK_STALE_MS);
  if (options?.restart || cursor.stage === "done" || isStale) {
    cursor = { stage: "world", cursor: "", written: 0, updatedAt: now };
  }

  const base =
    process.env.STARHOLD_UNIVERSE_KEY ?? `starhold:universe:v${UNIVERSE_SCHEMA_VERSION}`;
  const stmts: D1Stmt[] = [];
  let stage: RollbackCursor["stage"] = cursor.stage;
  let nextCursor = cursor.cursor;
  let written = cursor.written;

  const playerRows = await all<{ id: string }>(
    db,
    "SELECT id FROM save_players WHERE id > ? ORDER BY id ASC LIMIT ?",
    nextCursor,
    ROLLBACK_PAGE,
  );
  const pageIds = playerRows.map((row) => row.id);

  let loaded: LoadedRows | undefined;
  if (stage === "world") {
    loaded = await loadWorkingSet(db, { playerIds: pageIds });
    delete loaded.universe.skipNpcRaids;
    delete loaded.universe.skipPirateTopUp;
    await loadAllNpcBases(db, loaded);
    await loadAllSystems(db, loaded);
    await loadPlanetDocs(db, loaded, "SELECT id, version, doc FROM save_planets WHERE owner_id = ''", []);
    await loadFleets(db, loaded, "WHERE owner_id = ''", []);
    await loadMessages(db, loaded, "WHERE owner_id = ''", []);

    const parts = splitUniverse(loaded.universe);
    queueKv(db, stmts, `${base}:world`, parts.world);
    queueKv(db, stmts, `${base}:asteroids`, parts.asteroids);
    queueKv(db, stmts, `${base}:pirates`, parts.pirates);
    queueKv(db, stmts, `${base}:aliens`, parts.aliens);

    stage = "players";
    nextCursor = "";
    written = 0;

    for (const id of pageIds) {
      if (parts.players[id]) queueKv(db, stmts, `${base}:player:${id}`, parts.players[id]);
    }
    written += pageIds.length;
    const finished = pageIds.length < ROLLBACK_PAGE;
    if (finished) {
      queueKv(db, stmts, `${base}:ver`, String(now));
      stage = "done";
      nextCursor = "";
    } else {
      nextCursor = pageIds[pageIds.length - 1] ?? nextCursor;
    }

    const saved: RollbackCursor = { stage, cursor: nextCursor, written, updatedAt: now };
    queue(
      db,
      stmts,
      "INSERT INTO save_meta (id, value) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value",
      ["rollback", timedStringify(saved)],
    );
    await db.batch(stmts);
    return {
      players: written,
      systems: loaded.loadedSystemKeys.size,
      done: finished,
    };
  }

  // stage === "players"
  let finished = false;
  if (pageIds.length > 0) {
    loaded = await loadWorkingSet(db, { playerIds: pageIds });
    delete loaded.universe.skipNpcRaids;
    delete loaded.universe.skipPirateTopUp;

    const parts = splitUniverse(loaded.universe);
    for (const id of pageIds) {
      if (parts.players[id]) queueKv(db, stmts, `${base}:player:${id}`, parts.players[id]);
    }
    written += pageIds.length;
    finished = pageIds.length < ROLLBACK_PAGE;
    if (finished) {
      queueKv(db, stmts, `${base}:ver`, String(now));
      stage = "done";
      nextCursor = "";
    } else {
      nextCursor = pageIds[pageIds.length - 1] ?? nextCursor;
    }
  } else {
    queueKv(db, stmts, `${base}:ver`, String(now));
    stage = "done";
    nextCursor = "";
    finished = true;
  }

  const saved: RollbackCursor = { stage, cursor: nextCursor, written, updatedAt: now };
  queue(
    db,
    stmts,
    "INSERT INTO save_meta (id, value) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value",
    ["rollback", timedStringify(saved)],
  );
  await db.batch(stmts);
  return {
    players: written,
    systems: loaded?.loadedSystemKeys.size ?? 0,
    done: finished,
  };
}

export async function readHighscoreMeta(
  db: D1Like,
): Promise<{ builtAt: number; rows: number } | null> {
  const board = await readBoard(db);
  if (!board) return null;
  return { builtAt: board.builtAt, rows: board.cache.rows.length };
}

/** Names shown on the join page. The cached board is already ranked. */
const LOBBY_TOP = 5;

/**
 * Deploy and test accounts use a zz prefix (zzDeploy1019, zz_deploycheck_1018).
 * Join-screen teaser only. Not a ban, and not written back to the board.
 */
const PUBLIC_LOBBY_HIDDEN_NAME = /^zz/i;

export function isHiddenFromPublicLobby(name: string): boolean {
  return PUBLIC_LOBBY_HIDDEN_NAME.test(name);
}

export interface PublicLobbyTeaser {
  commanders: number;
  top: Array<{ rank: number; name: string; points: number }>;
}

/**
 * Join-page teaser. One SELECT of the cached `board` row.
 * Does not rescore, read players, or load the world document.
 * Mothership status is not on this row.
 * Hidden names are skipped while the scan continues, so the teaser still
 * returns up to five visible commanders. Displayed ranks are 1..n.
 */
export async function readPublicLobby(db: D1Like): Promise<PublicLobbyTeaser> {
  const row = await first<{ doc: string }>(
    db,
    "SELECT doc FROM save_highscores WHERE id = 'board'",
  );
  if (!row) return { commanders: 0, top: [] };
  const list = lobbyBoardRows(timedParse(row.doc));
  const top: PublicLobbyTeaser["top"] = [];
  let hidden = 0;
  for (const item of list) {
    const name = lobbyRowName(item);
    if (name != null && isHiddenFromPublicLobby(name)) {
      hidden += 1;
      continue;
    }
    if (top.length >= LOBBY_TOP) continue;
    const entry = lobbyEntry(item, top.length + 1);
    if (!entry) continue;
    top.push({ rank: top.length + 1, name: entry.name, points: entry.points });
  }
  return { commanders: list.length - hidden, top };
}

function lobbyRowName(item: unknown): string | null {
  if (!item || typeof item !== "object") return null;
  const name = (item as { name?: unknown }).name;
  return typeof name === "string" ? name : null;
}

function lobbyBoardRows(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (
    parsed &&
    typeof parsed === "object" &&
    Array.isArray((parsed as HighscoreCache).rows)
  ) {
    return (parsed as HighscoreCache).rows;
  }
  return [];
}

function lobbyEntry(
  item: unknown,
  fallbackRank: number,
): PublicLobbyTeaser["top"][number] | null {
  if (!item || typeof item !== "object") return null;
  const row = item as Partial<HighscoreEntry>;
  if (typeof row.name !== "string") return null;
  if (typeof row.points !== "number" || !Number.isFinite(row.points)) return null;
  const rank =
    typeof row.rank === "number" && Number.isFinite(row.rank)
      ? row.rank
      : fallbackRank;
  return { rank, name: row.name, points: row.points };
}

export { STAGES };
