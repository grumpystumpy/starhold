import type {
  AcsPrefill,
  AllianceChatMessage,
  AllianceRecruitingEntry,
  BlockedCommanderCard,
  FriendsSnapshot,
  BuildingId,
  CategoryHighscores,
  Coordinates,
  DefenseId,
  FleetShips,
  LogisticsPlan,
  MissionType,
  OfficerId,
  PlayerView,
  PlayerTradeList,
  PublicCombatReport,
  ResearchId,
  Resources,
  ShipId,
} from "@starhold/game";
import { browserPushClient, clearPushDevice, readPushEndpoint } from "./push-alerts";

const FRIENDLY_PARSE =
  "The server sent an unreadable response. Retry in a moment.";

/** Cloudflare's HTML 502/503/504 (including Error 1102). Not a game lock. */
export const OVERLOAD_MESSAGE =
  "The server hiccuped. Checking whether your order went through…";

export const NOT_APPLIED_MESSAGE = "Not applied — tap again.";

/** State re-check timed out or never returned a view. Not proof the order missed. */
export const COULD_NOT_CONFIRM_MESSAGE =
  "Couldn't confirm. Check and tap again if needed.";

export const GET_TIMEOUT_MS = 15000;
export const POST_TIMEOUT_MS = 20000;
export const TIMEOUT_MESSAGE =
  "The server is slow. Checking whether your order went through…";

export type ApiFailureKind =
  | "busy"
  | "overload"
  | "server"
  | "network"
  | "client"
  | "timeout";

export interface ApiFailureContext {
  method: string;
  path: string;
  kind: ApiFailureKind;
  wasHidden?: boolean;
  durationMs?: number;
}

export function classifyApiFailure(
  message: string,
  status: number,
  bodyWasJson: boolean,
  raw = "",
): ApiFailureKind {
  if (message.startsWith("Universe busy")) return "busy";
  if (status === 0) return "network";
  const platform =
    status === 502 ||
    status === 503 ||
    status === 504 ||
    status === 1102 ||
    /1102|exceeded resource/i.test(raw);
  if (platform && !bodyWasJson) return "overload";
  if (status >= 500) return "server";
  return "client";
}

export class ApiError extends Error {
  readonly status: number;
  readonly retryable: boolean;
  readonly kind: ApiFailureKind;

  constructor(message: string, status: number, kind?: ApiFailureKind) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.kind = kind ?? classifyApiFailure(message, status, false);
    this.retryable =
      status === 0 || status === 408 || status === 429 || status >= 500;
  }
}

let reportApiFailure: (
  status: number,
  message: string,
  ctx?: ApiFailureContext,
) => void = () => {};

export function setApiFailureReporter(
  fn: (status: number, message: string, ctx?: ApiFailureContext) => void,
): void {
  reportApiFailure = fn;
}

let onStatePollOk: () => void = () => {};

/** Telemetry resets the quiet-poll counter after a state GET succeeds. */
export function setStatePollOkHandler(fn: () => void): void {
  onStatePollOk = fn;
}

function friendlyStatus(status: number): string {
  if (status === 401) return "Sign in required.";
  if (status === 503 || status === 502 || status === 504) return OVERLOAD_MESSAGE;
  if (status >= 500 || status === 0) return "Something went wrong. Retry in a moment.";
  return "Request failed. Retry in a moment.";
}

function pathOnly(input: RequestInfo | URL): string {
  let raw = "";
  if (typeof input === "string") raw = input;
  else if (input instanceof URL) raw = `${input.pathname}${input.search}`;
  else raw = input.url;
  try {
    if (raw.startsWith("http://") || raw.startsWith("https://")) {
      raw = new URL(raw).pathname + new URL(raw).search;
    }
  } catch {
    /* relative */
  }
  const q = raw.indexOf("?");
  return q === -1 ? raw : raw.slice(0, q);
}

interface RequestMeta {
  method: string;
  path: string;
  wasHidden?: boolean;
  durationMs?: number;
}

const requestMeta = new WeakMap<Response, RequestMeta>();

function fail(
  res: Response,
  message: string,
  bodyWasJson: boolean,
  raw = "",
): never {
  const meta = requestMeta.get(res) ?? {
    method: "GET",
    path: pathOnly(res.url || ""),
  };
  const kind = classifyApiFailure(message, res.status || 0, bodyWasJson, raw);
  const err = new ApiError(message, res.status || 0, kind);
  reportApiFailure(err.status, err.message, {
    method: meta.method,
    path: meta.path,
    kind,
    wasHidden: meta.wasHidden,
    durationMs: meta.durationMs,
  });
  throw err;
}

/** Never surface JSON.parse / WebKit "expected pattern" errors to players. */
export async function parse<T>(res: Response): Promise<T> {
  let text = "";
  try {
    text = await res.text();
  } catch {
    fail(res, res.ok ? FRIENDLY_PARSE : friendlyStatus(res.status), false);
  }
  let data: (T & { error?: string }) | null = null;
  let bodyWasJson = false;
  if (text) {
    try {
      data = JSON.parse(text) as T & { error?: string };
      bodyWasJson = true;
    } catch {
      fail(res, res.ok ? FRIENDLY_PARSE : friendlyStatus(res.status), false, text);
    }
  }
  if (!res.ok) {
    const serverMessage =
      data && typeof data.error === "string" ? data.error.trim() : "";
    const message =
      serverMessage && !/expected pattern|SyntaxError|JSON\.parse/i.test(serverMessage)
        ? serverMessage
        : friendlyStatus(res.status);
    fail(res, message, bodyWasJson, text);
  }
  if (data == null) {
    fail(res, FRIENDLY_PARSE, bodyWasJson, text);
  }
  return data;
}

/** Player mutations already return a fresh view. Reset the background poll. */
let afterPlayerMutation: (() => void) | null = null;

interface StateCacheEntry {
  etag: string | null;
  view: PlayerView;
  /** False after a player action so a stale snapshot is not shown as current. */
  peekable: boolean;
}

const stateCache = new Map<string, StateCacheEntry>();
/** Per-key sequence so a slow response cannot replace a newer one. */
const stateFetchSeq = new Map<string, number>();

/**
 * A successful mutation changed the empire. Drop ETags so the next poll
 * cannot treat a pre-mutation fingerprint as current, and stop serving
 * those snapshots for an instant galaxy hop.
 */
export function invalidateCachedState(): void {
  for (const entry of stateCache.values()) {
    entry.etag = null;
    entry.peekable = false;
  }
  for (const key of stateFetchSeq.keys()) {
    stateFetchSeq.set(key, (stateFetchSeq.get(key) ?? 0) + 1);
  }
}

/**
 * Read a cached galaxy view without fetching. Returns null when the entry
 * was invalidated or never stored. Does not send If-None-Match.
 */
export function peekCachedState(
  playerId: string,
  galaxy?: number,
  system?: number,
  scanners = false,
): PlayerView | null {
  const entry = stateCache.get(stateCacheKey(playerId, galaxy, system, scanners));
  if (!entry?.peekable) return null;
  return entry.view;
}

function stateCacheKey(
  playerId: string,
  galaxy?: number,
  system?: number,
  scanners = false,
): string {
  return `${playerId}:${galaxy ?? ""}:${system ?? ""}:${scanners ? "scanners" : ""}`;
}

interface UnchangedStateBody {
  unchanged: true;
  now: number;
  resources: Resources;
  ownedPlanetResources?: Array<{ id: string; resources: Resources }>;
}

function isUnchangedState(
  data: PlayerView | UnchangedStateBody | CatalogOmittedBody,
): data is UnchangedStateBody {
  return "unchanged" in data && data.unchanged === true;
}

interface CatalogOmittedBody extends PlayerView {
  catalogsOmitted: true;
}

export function setAfterPlayerMutation(fn: () => void): void {
  afterPlayerMutation = fn;
}

const credFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const method = (
    init?.method ?? (input instanceof Request ? input.method : "GET")
  ).toUpperCase();
  const path = pathOnly(input);
  const timeoutMs = method === "GET" ? GET_TIMEOUT_MS : POST_TIMEOUT_MS;

  const startTime = Date.now();
  let wasHidden =
    typeof document !== "undefined" && document.visibilityState === "hidden";
  const onVisibilityChange = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      wasHidden = true;
    }
  };
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  const controller = new AbortController();
  let didTimeout = false;
  const timer = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);

  if (init?.signal) {
    if (init.signal.aborted) {
      controller.abort();
    } else {
      init.signal.addEventListener("abort", () => controller.abort(), {
        once: true,
      });
    }
  }

  let res: Response;
  try {
    res = await fetch(input, { credentials: "include", ...init, signal: controller.signal });
  } catch {
    const durationMs = Date.now() - startTime;
    if (didTimeout) {
      const message = TIMEOUT_MESSAGE;
      const err = new ApiError(message, 0, "timeout");
      reportApiFailure(0, message, { method, path, kind: "timeout", wasHidden, durationMs });
      throw err;
    }
    const message = "Something went wrong. Retry in a moment.";
    const err = new ApiError(message, 0, "network");
    reportApiFailure(0, message, { method, path, kind: "network", wasHidden, durationMs });
    throw err;
  } finally {
    clearTimeout(timer);
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
  }
  const durationMs = Date.now() - startTime;
  requestMeta.set(res, { method, path, wasHidden, durationMs });
  if (method !== "GET" && method !== "HEAD" && res.ok) {
    afterPlayerMutation?.();
  }
  return res;
};

export interface AuthAccount {
  id: string;
  email: string;
  playerId: string | null;
}

export interface AuthMeResponse {
  account: AuthAccount | null;
  view: PlayerView | null;
  auth?: { sessionSecretConfigured?: boolean; passwordAuth?: boolean };
  error?: string;
}

export async function fetchAuthMe(): Promise<AuthMeResponse> {
  const res = await credFetch("/api/auth/me");
  return parse<AuthMeResponse>(res);
}

export async function fetchPublicCombatReport(
  shareCode: string,
): Promise<PublicCombatReport> {
  const res = await credFetch(
    `/api/reports/${encodeURIComponent(shareCode)}`,
  );
  return parse<PublicCombatReport>(res);
}

export async function signupAccount(
  email: string,
  password: string,
  claimPlayerId?: string | null,
): Promise<{
  ok: boolean;
  account: AuthAccount;
  view?: PlayerView | null;
  error?: string;
}> {
  const res = await credFetch("/api/auth/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      password,
      claimPlayerId: claimPlayerId || undefined,
    }),
  });
  return parse(res);
}

export async function loginAccount(
  email: string,
  password: string,
): Promise<{
  ok: boolean;
  account: AuthAccount;
  view: PlayerView | null;
  error?: string;
}> {
  const res = await credFetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return parse(res);
}

export async function claimAnonymousPlayer(
  playerId: string,
): Promise<{ ok: boolean; view: PlayerView; account: AuthAccount }> {
  const res = await credFetch("/api/auth/claim", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId }),
  });
  return parse(res);
}

export async function authJoin(
  name: string,
  invite?: string | null,
): Promise<PlayerView> {
  const res = await credFetch("/api/auth/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      ...(invite ? { invite } : {}),
    }),
  });
  return parse<PlayerView>(res);
}

export async function createInviteLink(): Promise<{
  code: string;
  path: string;
  expiresAt: number;
}> {
  const res = await credFetch("/api/invite", { method: "POST" });
  return parse(res);
}

export async function buyShopItem(
  playerId: string,
  itemId: string,
  targetPlanetId?: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/shop/buy-item", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, itemId, targetPlanetId }),
  });
  return parse<PlayerView>(res);
}

export function logoutRequestInit(endpoint: string | null): RequestInit {
  if (!endpoint) return { method: "POST" };
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint }),
  };
}

export async function logoutAccount(): Promise<void> {
  let endpoint: string | null = null;
  try {
    endpoint = await clearPushDevice(browserPushClient());
  } catch {
    endpoint = readPushEndpoint();
  }
  await credFetch("/api/auth/logout", logoutRequestInit(endpoint));
}

export interface SecurityStatus {
  email: string;
  hasPassword: boolean;
  recoveryCodesRemaining: number;
  createdAt: number;
  lastLoginAt: number;
}

export async function fetchSecurity(): Promise<SecurityStatus> {
  const res = await credFetch("/api/account/security");
  return parse<SecurityStatus>(res);
}

export interface AgentKeyRow {
  id: string;
  prefix: string;
  label: string;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
}

export async function fetchAgentKeys(): Promise<{
  keys: AgentKeyRow[];
  cap: number;
  available: boolean;
}> {
  const res = await credFetch("/api/account/agent-keys");
  return parse<{ keys: AgentKeyRow[]; cap: number; available: boolean }>(res);
}

export async function createAgentKey(label: string): Promise<{ key: string; record: AgentKeyRow }> {
  const res = await credFetch("/api/account/agent-keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ label }),
  });
  return parse<{ key: string; record: AgentKeyRow }>(res);
}

export async function revokeAgentKey(id: string): Promise<{ ok: true }> {
  const res = await credFetch("/api/account/agent-keys/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  });
  return parse<{ ok: true }>(res);
}

export async function changeAccountPassword(
  current: string,
  next: string,
): Promise<{ ok: true }> {
  const res = await credFetch("/api/account/password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ current, next }),
  });
  return parse(res);
}

export async function revokeOtherSessions(): Promise<{ ok: true }> {
  const res = await credFetch("/api/account/sessions/revoke-others", {
    method: "POST",
  });
  return parse(res);
}

export async function generateRecoveryCodes(
  current: string,
): Promise<{ ok: true; codes: string[]; recoveryCodesRemaining: number }> {
  const res = await credFetch("/api/account/recovery-codes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ current }),
  });
  return parse(res);
}

export async function recoverAccount(
  email: string,
  code: string,
  next: string,
): Promise<{ ok: true; account: AuthAccount }> {
  const res = await credFetch("/api/auth/recover", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, code, next }),
  });
  return parse(res);
}

export async function requestPasswordReset(
  email: string,
): Promise<{ ok: true; message: string }> {
  const res = await credFetch("/api/auth/reset/request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  return parse(res);
}

export async function confirmPasswordReset(
  token: string,
  newPassword: string,
): Promise<{ ok: true }> {
  const res = await credFetch("/api/auth/reset/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, newPassword }),
  });
  return parse(res);
}

export async function joinGame(
  name: string,
  invite?: string | null,
): Promise<PlayerView> {
  const res = await credFetch("/api/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      ...(invite ? { invite } : {}),
    }),
  });
  return parse<PlayerView>(res);
}

function mergeScopedView(base: PlayerView, incoming: PlayerView): PlayerView {
  const omitted = new Set(incoming.omitted ?? []);
  const view: PlayerView = { ...incoming };
  if (omitted.has("galaxy")) view.galaxy = base.galaxy;
  if (omitted.has("messages")) {
    view.reports = base.reports;
    view.spyReports = base.spyReports;
    view.expeditionReports = base.expeditionReports;
    view.player = { ...view.player, eventLog: base.player.eventLog };
    view.messagesOmitted = true;
  }
  if (omitted.has("highscores")) {
    view.highscores = base.highscores;
    view.allianceHighscores = base.allianceHighscores;
    view.hallOfFame = base.hallOfFame;
    view.hallOfShame = base.hallOfShame;
  }
  if (omitted.has("roster")) view.roster = base.roster;
  if (omitted.has("shop")) view.shopCatalog = base.shopCatalog;
  if (omitted.has("alliances")) view.allianceDirectory = base.allianceDirectory;
  delete view.omitted;
  return view;
}

export async function fetchState(
  playerId: string,
  galaxy?: number,
  system?: number,
  opts?: { fresh?: boolean; scanners?: boolean; page?: string; base?: PlayerView | null },
): Promise<PlayerView> {
  const params = new URLSearchParams();
  params.set("playerId", playerId);
  if (galaxy) params.set("galaxy", String(galaxy));
  if (system) params.set("system", String(system));
  const scanners = opts?.scanners === true;
  if (scanners) params.set("scanners", "1");
  if (opts?.page) params.set("page", opts.page);
  const key = stateCacheKey(playerId, galaxy, system, scanners);
  const seq = (stateFetchSeq.get(key) ?? 0) + 1;
  stateFetchSeq.set(key, seq);
  const cached = stateCache.get(key);
  const fresh = opts?.fresh === true;
  const headers: Record<string, string> = {};
  if (!fresh && cached?.etag) headers["If-None-Match"] = cached.etag;
  const catalogSource = cached?.view ?? opts?.base ?? null;
  if (!fresh && (catalogSource?.officerCatalog?.length ?? 0) > 0) {
    headers["X-Starhold-Have-Catalogs"] = "1";
  }
  const res = await credFetch(`/api/state?${params.toString()}`, { headers });
  const etag = res.headers.get("ETag");
  const data = await parse<
    PlayerView | UnchangedStateBody | CatalogOmittedBody
  >(res);
  const prior = cached?.view ?? opts?.base ?? null;
  if (isUnchangedState(data)) {
    if (!prior) throw new Error("State unchanged without a cached view.");
    const view: PlayerView = {
      ...prior,
      now: data.now,
      planet: {
        ...prior.planet,
        resources: data.resources,
        lastTickAt: data.now,
      },
      ownedPlanets: prior.ownedPlanets.map((body) => {
        const updated = data.ownedPlanetResources?.find(
          (entry) => entry.id === body.id,
        );
        return updated ? { ...body, resources: updated.resources } : body;
      }),
    };
    if (stateFetchSeq.get(key) === seq) {
      stateCache.set(key, { etag: etag ?? cached?.etag ?? null, view, peekable: true });
    }
    onStatePollOk();
    return view;
  }
  let view: PlayerView = data;
  if ("catalogsOmitted" in data && data.catalogsOmitted) {
    if (!prior?.officerCatalog || !prior.skillCatalog) {
      throw new Error("Catalogs omitted without a cached catalog.");
    }
    const { catalogsOmitted: _omitted, ...rest } = data;
    view = {
      ...rest,
      officerCatalog: prior.officerCatalog,
      skillCatalog: prior.skillCatalog,
    };
  }
  if (prior && view.omitted && view.omitted.length > 0) {
    view = mergeScopedView(prior, view);
  } else if (view.omitted) {
    delete view.omitted;
  }
  if (stateFetchSeq.get(key) === seq) {
    stateCache.set(key, { etag, view, peekable: true });
  }
  onStatePollOk();
  return view;
}

/** Drop one deleted category without a replacement view. */
export function applyDeletedMessages(
  view: PlayerView,
  category: "all" | "combat" | "spy" | "alerts",
): PlayerView {
  const clear = (bucket: "combat" | "spy" | "alerts") =>
    category === "all" || category === bucket;
  const next: PlayerView = {
    ...view,
    player: { ...view.player },
    reports: view.reports,
    spyReports: view.spyReports,
    expeditionReports: view.expeditionReports,
    messagesOmitted: false,
  };
  if (clear("alerts")) next.player = { ...next.player, eventLog: [] };
  if (clear("spy")) next.spyReports = [];
  if (clear("combat")) {
    next.reports = [];
    next.expeditionReports = [];
  }
  return next;
}

/** Drop specific deleted rows without a replacement view. */
export function applyDeletedMessageIds(
  view: PlayerView,
  ids: readonly string[],
): PlayerView {
  const want = new Set(ids);
  return {
    ...view,
    player: {
      ...view.player,
      eventLog: (view.player.eventLog ?? []).filter((entry) => !want.has(entry.id)),
    },
    reports: (view.reports ?? []).filter((report) => !want.has(report.id)),
    spyReports: (view.spyReports ?? []).filter((report) => !want.has(report.id)),
    expeditionReports: (view.expeditionReports ?? []).filter((report) => !want.has(report.id)),
    messagesOmitted: false,
  };
}

export async function markEventsRead(
  playerId: string,
  ids?: string[],
): Promise<PlayerView> {
  const body: { playerId: string; ids?: string[] } = { playerId };
  if (ids) body.ids = ids;
  const res = await credFetch("/api/events/read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return parse<PlayerView>(res);
}

export async function upgradeBuilding(
  playerId: string,
  buildingId: BuildingId,
): Promise<PlayerView> {
  const res = await credFetch("/api/upgrade", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, buildingId }),
  });
  return parse<PlayerView>(res);
}

export async function startSalvageRepair(
  playerId: string,
  planetId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/salvage/repair", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, planetId }),
  });
  return parse<PlayerView>(res);
}

export async function burnWreckField(
  playerId: string,
  planetId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/salvage/burn", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, planetId }),
  });
  return parse<PlayerView>(res);
}

export async function buildShip(
  playerId: string,
  shipId: ShipId,
  count: number,
): Promise<PlayerView> {
  const res = await credFetch("/api/build-ship", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, shipId, count }),
  });
  return parse<PlayerView>(res);
}

export async function buildDefense(
  playerId: string,
  defenseId: DefenseId,
  count: number,
): Promise<PlayerView> {
  const res = await credFetch("/api/build-defense", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, defenseId, count }),
  });
  return parse<PlayerView>(res);
}

export async function researchTech(
  playerId: string,
  researchId: ResearchId,
  planetId?: string,
): Promise<PlayerView> {
  const payload: { playerId: string; researchId: ResearchId; planetId?: string } = {
    playerId,
    researchId,
  };
  if (planetId) payload.planetId = planetId;
  const res = await credFetch("/api/research", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return parse<PlayerView>(res);
}

export async function cancelQueueItem(
  playerId: string,
  kind: "building" | "ship" | "defense" | "research",
  itemId: string,
  planetId?: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/queue/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, kind, itemId, planetId }),
  });
  return parse<PlayerView>(res);
}

export async function reorderQueueItems(
  playerId: string,
  kind: "building" | "ship" | "defense" | "research",
  orderedIds: string[],
  planetId?: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/queue/reorder", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, kind, orderedIds, planetId }),
  });
  return parse<PlayerView>(res);
}

export async function selectPlanet(
  playerId: string,
  planetId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/select-planet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, planetId }),
  });
  return parse<PlayerView>(res);
}

export async function renamePlanet(
  playerId: string,
  planetId: string,
  name: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/rename-planet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, planetId, name }),
  });
  return parse<PlayerView>(res);
}

export async function relocateColony(
  playerId: string,
  planetId: string,
  galaxy: number,
  system: number,
  slot: number,
): Promise<PlayerView> {
  const res = await credFetch("/api/relocate-colony", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, planetId, galaxy, system, slot }),
  });
  return parse<PlayerView>(res);
}

export async function abandonColony(
  playerId: string,
  planetId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/abandon-colony", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, planetId }),
  });
  return parse<PlayerView>(res);
}

export async function launchFleetMission(
  playerId: string,
  opts: {
    mission: MissionType;
    ships: Partial<FleetShips>;
    targetPlanetId?: string;
    targetCoords?: Coordinates;
    asteroidId?: string;
    pirateBaseId?: string;
  alienBaseId?: string;
    cargo?: Partial<Resources>;
    openAcs?: boolean;
    acsGroupId?: string;
  },
): Promise<PlayerView> {
  const res = await credFetch("/api/launch-fleet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, ...opts }),
  });
  return parse<PlayerView>(res);
}

export async function recallFleetRequest(
  playerId: string,
  fleetId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/fleet/recall", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, fleetId }),
  });
  return parse<PlayerView>(res);
}

export async function saveFleetPresetRequest(
  playerId: string,
  opts: { id?: string; name: string; ships: Partial<FleetShips> },
): Promise<PlayerView> {
  const res = await credFetch("/api/fleet-preset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, ...opts }),
  });
  return parse<PlayerView>(res);
}

export async function deleteFleetPresetRequest(
  playerId: string,
  id: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/fleet-preset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, id, delete: true }),
  });
  return parse<PlayerView>(res);
}

export async function launchMaxExpeditionsRequest(
  playerId: string,
  opts: {
    galaxy?: number;
    system?: number;
    originPlanetId?: string;
    shipTypes?: ShipId[];
  },
): Promise<PlayerView> {
  const res = await credFetch("/api/launch-max-expeditions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, ...opts }),
  });
  return parse<PlayerView>(res);
}

export async function fleetLogisticsRequest(
  playerId: string,
  opts: {
    mode: "gather" | "spread";
    preview?: boolean;
    planKey?: string;
    sourcePlanetIds?: string[];
    destPlanetId?: string;
    sourcePlanetId?: string;
    destinations?: Array<{
      planetId: string;
      metal?: number;
      crystal?: number;
      deuterium?: number;
    }>;
    splitEvenly?: boolean;
  },
): Promise<
  | { preview: true; plan: LogisticsPlan }
  | { stale: true; error: string; plan: LogisticsPlan }
  | (PlayerView & { logistics?: { launched: number; plan: LogisticsPlan } })
> {
  const res = await credFetch("/api/fleet/logistics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, ...opts }),
  });
  return parse(res);
}

export async function scanSystemRequest(
  playerId: string,
  opts: { galaxy: number; system: number; originPlanetId?: string },
): Promise<PlayerView> {
  const res = await credFetch("/api/scan-system", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, ...opts }),
  });
  return parse<PlayerView>(res);
}

export async function claimGoalReward(
  playerId: string,
  goalId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/claim-goal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, goalId }),
  });
  return parse<PlayerView>(res);
}

export async function claimAllianceChallengeReward(
  playerId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/challenge/claim", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId }),
  });
  return parse<PlayerView>(res);
}

export async function claimBountyReward(
  playerId: string,
  slot: number,
): Promise<PlayerView> {
  const res = await credFetch("/api/bounty/claim", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, slot }),
  });
  return parse<PlayerView>(res);
}

export async function claimOnboarding(
  playerId: string,
  stepId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/onboarding/claim", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, stepId }),
  });
  return parse<PlayerView>(res);
}

export interface ClaimAllRewardsResult {
  view: PlayerView;
  claimed: string[];
  skipped: Array<{ id: string; reason: string }>;
}

export async function claimAllRewards(
  playerId: string,
): Promise<ClaimAllRewardsResult> {
  const res = await credFetch("/api/claim-all-rewards", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId }),
  });
  return parse<ClaimAllRewardsResult>(res);
}

export async function claimDailyChestReward(
  playerId: string,
  milestone: number,
): Promise<PlayerView> {
  const res = await credFetch("/api/claim-daily-chest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, milestone }),
  });
  return parse<PlayerView>(res);
}

export async function dismissOnboarding(
  playerId: string,
  dismissed: boolean,
): Promise<PlayerView> {
  const res = await credFetch("/api/onboarding/dismiss", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, dismissed }),
  });
  return parse<PlayerView>(res);
}

export async function dismissMidgameBriefing(
  playerId: string,
  dismissed: boolean,
): Promise<PlayerView> {
  const res = await credFetch("/api/midgame/dismiss", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, dismissed }),
  });
  return parse<PlayerView>(res);
}

export async function dismissWhatsNew(playerId: string): Promise<PlayerView> {
  const res = await credFetch("/api/whats-new/dismiss", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId }),
  });
  return parse<PlayerView>(res);
}

export async function setVacationMode(
  playerId: string,
  enabled: boolean,
): Promise<PlayerView> {
  const res = await credFetch("/api/vacation", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, enabled }),
  });
  return parse<PlayerView>(res);
}

export async function claimDaily(playerId: string): Promise<PlayerView> {
  const res = await credFetch("/api/claim-daily", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId }),
  });
  return parse<PlayerView>(res);
}

export async function tradeResources(
  playerId: string,
  planetId: string,
  direction: "buy" | "sell",
): Promise<PlayerView> {
  const res = await credFetch("/api/shop/trade", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, planetId, direction }),
  });
  return parse<PlayerView>(res);
}

export async function tradeWithMerchant(
  playerId: string,
  planetId: string,
  give: "metal" | "crystal" | "deuterium",
  get: "metal" | "crystal" | "deuterium",
  amount: number,
): Promise<PlayerView> {
  const res = await credFetch("/api/shop/merchant", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, planetId, give, get, amount }),
  });
  return parse<PlayerView>(res);
}

export async function fetchMarketOffers(
  playerId: string,
  planetId: string,
): Promise<PlayerTradeList> {
  const params = new URLSearchParams({ playerId, planetId });
  const res = await credFetch(`/api/market/offers?${params.toString()}`);
  return parse<PlayerTradeList>(res);
}

export async function postMarketOffer(
  playerId: string,
  planetId: string,
  offerResource: string,
  offerAmount: number,
  requestResource: string,
  requestAmount: number,
  kind: "offer" | "pledge" = "offer",
): Promise<PlayerView & { market: PlayerTradeList }> {
  const res = await credFetch("/api/market/offers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      playerId,
      planetId,
      offerResource,
      offerAmount,
      requestResource,
      requestAmount,
      ...(kind === "pledge" ? { kind } : {}),
    }),
  });
  return parse<PlayerView & { market: PlayerTradeList }>(res);
}

export async function cancelMarketOffer(
  playerId: string,
  offerId: string,
): Promise<PlayerView & { market: PlayerTradeList }> {
  const res = await credFetch("/api/market/offers/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, offerId }),
  });
  return parse<PlayerView & { market: PlayerTradeList }>(res);
}

export async function acceptMarketOffer(
  playerId: string,
  offerId: string,
  planetId: string,
): Promise<PlayerView & { market: PlayerTradeList }> {
  const res = await credFetch("/api/market/offers/accept", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, offerId, planetId }),
  });
  return parse<PlayerView & { market: PlayerTradeList }>(res);
}

export async function activateOfficerHire(
  playerId: string,
  officerId: OfficerId,
  hours?: number,
): Promise<PlayerView> {
  const res = await credFetch("/api/activate-officer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, officerId, hours }),
  });
  return parse<PlayerView>(res);
}

export async function claimSeasonReward(
  playerId: string,
  board: string,
  seasonId?: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/season/claim", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, board, seasonId }),
  });
  return parse<PlayerView>(res);
}

export async function setCosmeticTitle(
  playerId: string,
  title: string | null,
): Promise<PlayerView> {
  const res = await credFetch("/api/cosmetics/title", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, title }),
  });
  return parse<PlayerView>(res);
}

export async function setCosmeticSkin(
  playerId: string,
  skinId: string | null,
): Promise<PlayerView> {
  const res = await credFetch("/api/cosmetics/planet-skin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, skinId }),
  });
  return parse<PlayerView>(res);
}

export async function raiseOfficerLevel(
  playerId: string,
  officerId: OfficerId,
): Promise<PlayerView> {
  const res = await credFetch("/api/raise-officer", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, officerId }),
  });
  return parse<PlayerView>(res);
}

export async function deleteMessages(
  playerId: string,
  category: "all" | "combat" | "spy" | "alerts",
): Promise<{ ok: true; removed: number }> {
  const res = await credFetch("/api/delete-messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, category }),
  });
  return parse(res);
}

export async function deleteMessageIds(
  playerId: string,
  ids: readonly string[],
): Promise<{ ok: true; removed: number }> {
  const res = await credFetch("/api/delete-messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, ids: ids.slice(0, 2000) }),
  });
  return parse(res);
}

export async function unlockSkillNode(
  playerId: string,
  skillId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/unlock-skill", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, skillId }),
  });
  return parse<PlayerView>(res);
}

export async function chooseClass(
  playerId: string,
  classId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/class/choose", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, classId }),
  });
  return parse<PlayerView>(res);
}

export async function changeClass(
  playerId: string,
  classId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/class/change", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, classId }),
  });
  return parse<PlayerView>(res);
}

export async function relocateMiniFortress(
  playerId: string,
  planetId: string,
  galaxy: number,
  system: number,
): Promise<PlayerView> {
  const res = await credFetch("/api/mini-relocate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, planetId, galaxy, system }),
  });
  return parse<PlayerView>(res);
}

export async function createAllianceRequest(
  playerId: string,
  opts: { name: string; tag: string; joinMode?: "open" | "invite" | "request" },
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, ...opts }),
  });
  return parse<PlayerView>(res);
}

export async function joinAllianceRequest(
  playerId: string,
  opts: { allianceId?: string; tag?: string },
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, ...opts }),
  });
  return parse<PlayerView>(res);
}

export async function leaveAllianceRequest(
  playerId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/leave", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId }),
  });
  return parse<PlayerView>(res);
}

export async function inviteAllianceRequest(
  playerId: string,
  targetPlayerId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/invite", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, targetPlayerId }),
  });
  return parse<PlayerView>(res);
}

export async function kickAllianceRequest(
  playerId: string,
  targetPlayerId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/kick", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, targetPlayerId }),
  });
  return parse<PlayerView>(res);
}

export async function setAllianceRoleRequest(
  playerId: string,
  targetPlayerId: string,
  role: "founder" | "officer" | "member",
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/set-role", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, targetPlayerId, role }),
  });
  return parse<PlayerView>(res);
}

export async function setAllianceJoinModeRequest(
  playerId: string,
  joinMode: "open" | "invite" | "request",
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/set-join-mode", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, joinMode }),
  });
  return parse<PlayerView>(res);
}

export async function setAllianceRecruitingRequest(
  playerId: string,
  input: {
    recruitmentBlurb: string;
    recruiting: boolean;
    applicationNote: string;
  },
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/set-recruiting", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, ...input }),
  });
  return parse<PlayerView>(res);
}

export async function fetchAllianceRecruitingDirectory(
  playerId: string,
): Promise<AllianceRecruitingEntry[]> {
  const res = await credFetch(
    `/api/alliance/list?playerId=${encodeURIComponent(playerId)}`,
  );
  const body = await parse<{ alliances?: AllianceRecruitingEntry[] }>(res);
  return body.alliances ?? [];
}

export async function setAllianceClassRequest(
  playerId: string,
  allianceClass: "destroyer" | "builder" | "explorer" | null,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/set-class", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, allianceClass }),
  });
  return parse<PlayerView>(res);
}

export async function donateAllianceRequest(
  playerId: string,
  input: { planetId: string; metal: number; crystal: number; deuterium: number },
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/donate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, ...input }),
  });
  return parse<PlayerView>(res);
}

export async function buyAllianceResearchRequest(
  playerId: string,
  researchId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/research/buy", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, researchId }),
  });
  return parse<PlayerView>(res);
}

export async function joinAllianceWarRequest(
  playerId: string,
  warId: string,
  side: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/war/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, warId, side }),
  });
  return parse<PlayerView>(res);
}

export async function resolveAllianceWarJoinRequest(
  playerId: string,
  warId: string,
  allianceId: string,
  accept: boolean,
): Promise<PlayerView> {
  const res = await credFetch(
    accept ? "/api/alliance/war/join/accept" : "/api/alliance/war/join/reject",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId, warId, allianceId }),
    },
  );
  return parse<PlayerView>(res);
}

export async function surrenderAllianceWarRequest(
  playerId: string,
  warId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/war/surrender", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, warId }),
  });
  return parse<PlayerView>(res);
}

export async function setWarCapitalRequest(
  playerId: string,
  planetId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/war-capital", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, planetId }),
  });
  return parse<PlayerView>(res);
}

async function allianceDiplomacyRequest(
  path: string,
  playerId: string,
  allianceId: string,
): Promise<PlayerView> {
  const res = await credFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, allianceId }),
  });
  return parse<PlayerView>(res);
}

export function offerAllianceNapRequest(
  playerId: string,
  allianceId: string,
): Promise<PlayerView> {
  return allianceDiplomacyRequest("/api/alliance/diplomacy/nap", playerId, allianceId);
}

export function acceptAllianceNapRequest(
  playerId: string,
  allianceId: string,
): Promise<PlayerView> {
  return allianceDiplomacyRequest(
    "/api/alliance/diplomacy/nap/accept",
    playerId,
    allianceId,
  );
}

export function declareAllianceWarRequest(
  playerId: string,
  allianceId: string,
): Promise<PlayerView> {
  return allianceDiplomacyRequest("/api/alliance/diplomacy/war", playerId, allianceId);
}

export function cancelAllianceRelationRequest(
  playerId: string,
  allianceId: string,
): Promise<PlayerView> {
  return allianceDiplomacyRequest(
    "/api/alliance/diplomacy/cancel",
    playerId,
    allianceId,
  );
}

export async function disbandAllianceRequest(
  playerId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/disband", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId }),
  });
  return parse<PlayerView>(res);
}

export async function approveAllianceRequest(
  playerId: string,
  targetPlayerId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/request/approve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, targetPlayerId }),
  });
  return parse<PlayerView>(res);
}

export async function rejectAllianceRequest(
  playerId: string,
  targetPlayerId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/request/reject", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, targetPlayerId }),
  });
  return parse<PlayerView>(res);
}

export async function cancelAllianceRequest(
  playerId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/request/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId }),
  });
  return parse<PlayerView>(res);
}

export async function fetchCategoryHighscores(): Promise<CategoryHighscores> {
  const res = await credFetch("/api/highscores/categories");
  return parse<CategoryHighscores>(res);
}

export async function fetchAllianceChat(
  since?: number,
): Promise<{ messages: AllianceChatMessage[] }> {
  const query =
    since != null && Number.isFinite(since)
      ? `?since=${encodeURIComponent(String(since))}`
      : "";
  const res = await credFetch(`/api/alliance/chat${query}`);
  return parse(res);
}

export async function postAllianceChatRequest(body: string): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
  });
  return parse<PlayerView>(res);
}

export interface CommanderMailMessage {
  id: string;
  fromPlayerId: string;
  fromName: string;
  toPlayerId: string;
  toName: string;
  body: string;
  createdAt: number;
}

export async function fetchCommanderMail(
  since?: number,
): Promise<{ messages: CommanderMailMessage[] }> {
  const query =
    since != null && Number.isFinite(since)
      ? `?since=${encodeURIComponent(String(since))}`
      : "";
  const res = await credFetch(`/api/mail${query}`);
  return parse(res);
}

export async function postCommanderMail(
  to: string,
  body: string,
): Promise<{ message: CommanderMailMessage }> {
  const res = await credFetch("/api/mail", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ to, body }),
  });
  return parse(res);
}

export interface AllianceMailMessage {
  id: string;
  fromAllianceId: string;
  fromTag: string;
  fromName: string;
  fromPlayerId: string;
  fromPlayerName: string;
  toAllianceId: string;
  toTag: string;
  toName: string;
  body: string;
  createdAt: number;
}

export async function fetchAllianceMail(
  since?: number,
): Promise<{ messages: AllianceMailMessage[] }> {
  const query =
    since != null && Number.isFinite(since)
      ? `?since=${encodeURIComponent(String(since))}`
      : "";
  const res = await credFetch(`/api/alliance/mail${query}`);
  return parse(res);
}

export async function postAllianceMail(
  to: string,
  body: string,
): Promise<{ message: AllianceMailMessage }> {
  const res = await credFetch("/api/alliance/mail", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ to, body }),
  });
  return parse(res);
}

export async function deleteCommanderMailRequest(mailId: string): Promise<{ ok: true }> {
  const res = await credFetch(`/api/mail/${encodeURIComponent(mailId)}`, {
    method: "DELETE",
  });
  return parse(res);
}

export async function shareAllianceIntelRequest(
  spyReportId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/intel/share", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ spyReportId }),
  });
  return parse<PlayerView>(res);
}

export async function deleteAllianceIntelRequest(
  intelId: string,
): Promise<PlayerView> {
  const res = await credFetch(
    `/api/alliance/intel/${encodeURIComponent(intelId)}`,
    { method: "DELETE" },
  );
  return parse<PlayerView>(res);
}

export async function upsertAllianceMarkerRequest(
  coords: Coordinates,
  note: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/markers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ coords, note }),
  });
  return parse<PlayerView>(res);
}

export async function deleteAllianceMarkerRequest(
  markerId: string,
): Promise<PlayerView> {
  const res = await credFetch(
    `/api/alliance/markers/${encodeURIComponent(markerId)}`,
    { method: "DELETE" },
  );
  return parse<PlayerView>(res);
}

export async function fetchFriends(): Promise<FriendsSnapshot> {
  const res = await credFetch("/api/friends");
  return parse(res);
}

export async function postFriendRequest(name: string): Promise<FriendsSnapshot> {
  const res = await credFetch("/api/friends/request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  return parse(res);
}

export async function postFriendAction(
  action: "accept" | "decline" | "cancel" | "remove",
  playerId: string,
): Promise<FriendsSnapshot> {
  const res = await credFetch(`/api/friends/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId }),
  });
  return parse(res);
}

export async function fetchBlocks(): Promise<{ blocked: BlockedCommanderCard[] }> {
  const res = await credFetch("/api/blocks");
  return parse(res);
}

export async function postCommanderBlock(input: {
  playerId?: string;
  name?: string;
  blocked: boolean;
}): Promise<{ blocked: BlockedCommanderCard[] }> {
  const res = await credFetch("/api/blocks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return parse(res);
}

export async function pinAllianceNoticeRequest(
  playerId: string,
  body: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/notices", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, body }),
  });
  return parse(res);
}

export async function editAllianceNoticeRequest(
  playerId: string,
  noticeId: string,
  body: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/notices/edit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, noticeId, body }),
  });
  return parse(res);
}

export async function deleteAllianceNoticeRequest(
  playerId: string,
  noticeId: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/notices/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, noticeId }),
  });
  return parse(res);
}

export async function setAllianceMemberTitleRequest(
  playerId: string,
  targetPlayerId: string,
  title: string,
): Promise<PlayerView> {
  const res = await credFetch("/api/alliance/title", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId, targetPlayerId, title }),
  });
  return parse(res);
}

export async function proposeAllianceStrikeRequest(opts: {
  coords: Coordinates;
  note?: string;
  mission?: "raid" | "pirateRaid";
}): Promise<{ planId: string; acsPrefill: AcsPrefill | null; view: PlayerView }> {
  const res = await credFetch("/api/alliance/plan-strike", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(opts),
  });
  return parse(res);
}
