import { Hono } from "hono";
import type { Context, Next } from "hono";
import { compress } from "hono/compress";
import {
  type BuildingId,
  type PlayerState,
  type Coordinates,
  type DefenseId,
  type FleetShips,
  type MiniPlanetResolveChoice,
  type MissionType,
  type OfficerId,
  type PlayerClassId,
  type AllianceClassId,
  type QueueKind,
  type ResearchId,
  type Resources,
  type ShipId,
  type UniverseState,
  OFFICER_DURATION_OPTIONS_HOURS,
  abandonColony,
  relocateColony,
  abandonOccupation,
  activateOfficer,
  burnWreckField,
  buyShopItem,
  deletePlayerMessages,
  isMessageCategory,
  activityStampDue,
  advanceUniverse,
  playerStateTickDue,
  stampPlayerActivity,
  FULL_STATE_POLL_INCLUDE,
  playerPollRevision,
  refreshOwnedPlanetResources,
  statePollIncludeForPage,
  batchScanSystem,
  cancelQueueItem,
  changePlayerClass,
  choosePlayerClass,
  claimDailyLogin,
  claimAllReadyRewards,
  claimDailyChest,
  claimOnboardingStep,
  claimPlayerGoal,
  claimAllianceWeeklyChallenge,
  claimDailyBounty,
  classCatalog,
  createAlliance,
  acceptAllianceNap,
  cancelAllianceRelation,
  declareAllianceWar,
  offerAllianceNap,
  deleteFleetPreset,
  discoverMiniPlanet,
  disbandAlliance,
  donateToAlliance,
  buyAllianceResearch,
  ensureAllianceWars,
  requestWarJoin,
  resolveWarJoin,
  surrenderAllianceWar,
  designateWarCapital,
  empirePoints,
  emptyCategoryHighscores,
  emptyDefenses,
  emptyFleetShips,
  ensureUniverseShape,
  graduateNewbieProtection,
  inviteToAlliance,
  isAllianceJoinMode,
  isAllianceClassId,
  isAllianceResearchId,
  isAllianceRole,
  isPlayerClassId,
  joinAlliance,
  approveJoinRequest,
  rejectJoinRequest,
  cancelJoinRequest,
  joinUniverse,
  resolveInviteCoords,
  kickFromAlliance,
  launchFleet,
  launchFleetLogistics,
  launchMaxExpeditions,
  planFleetLogistics,
  recallFleet,
  leaveAlliance,
  markEventsRead,
  OCCUPATION_DURATION_MS,
  playerView,
  publicCombatReport,
  pushEventLog,
  queueBuildingUpgrade,
  queueDefenseBuild,
  queueResearch,
  queueShipBuild,
  reorderQueue,
  claimSeasonReward,
  grantSeasonPoints,
  isSeasonBoard,
  raiseOfficer,
  renamePlanet,
  relocateMovingFortress,
  resolveMiniPlanetChoice,
  rollSeasons,
  saveFleetPreset,
  setActivePlanet,
  tryFormMoon,
  allianceRecruitingDirectory,
  setAllianceJoinMode,
  setAllianceRecruiting,
  setAllianceClass,
  setAllianceRole,
  pinAllianceNotice,
  editAllianceNotice,
  deleteAllianceNotice,
  setAllianceMemberTitle,
  dismissWhatsNew,
  setVacationMode,
  setMidgameBriefingDismissed,
  setOnboardingDismissed,
  setSeasonSkin,
  setSeasonTitle,
  startOccupation,
  startWreckRepair,
  swarmProduce,
  tradeStarshardsForResources,
  tradeWithResourceMerchant,
  acceptPlayerTradeOffer,
  cancelPlayerTradeOffer,
  listPlayerTradeOffers,
  postPlayerTradeOffer,
  unlockSkill,
  type AllianceJoinMode,
  type AllianceRole,
} from "@starhold/game";
import {
  getAccountById,
  getSession,
  sessionSecretConfigured,
} from "./accounts.js";
import { readSessionId } from "./cookies.js";
import { lookupAgentKey } from "./agent-keys.js";
import { isAgentKeyForbidden } from "./agent-parity.js";
import { mountAllianceIntelRoutes } from "./alliance-intel-routes.js";
import { mountAllianceMailRoutes } from "./alliance-mail-routes.js";
import { mountCommanderMailRoutes } from "./commander-mail-routes.js";
import { mountSocialRoutes } from "./social-routes.js";
import { mountPushRoutes } from "./push-routes.js";
import { mountAuthRoutes } from "./auth-routes.js";
import { mountOAuthRoutes } from "./oauth-routes.js";
import { mountCpuRoutes } from "./cpu-routes.js";
import { mountAgentRoutes } from "./agent-routes.js";
import { readCpuMs, reportServerError, currentScope } from "./request-context.js";
import { ifNoneMatchHits, respondWithPlayerView } from "./state-response.js";
import { staticCacheControl } from "./static-cache.js";
import { storageMode, isUniverseBusy, withUniverse, withUniverseRead } from "./store.js";
import {
  readCategoryHighscores,
  readCombatReportByShareCode,
  readPublicLobby,
  rollbackRowsToLegacy,
} from "./row-store.js";

async function requireOwnedPlayer(
  c: Context,
  playerId: string | undefined,
): Promise<{ playerId: string } | Response> {
  if (!playerId) return c.json({ error: "playerId required." }, 400);
  const sessionId = readSessionId(c);
  if (!sessionId) return c.json({ error: "Sign in required." }, 401);
  const session = await getSession(sessionId);
  if (!session) return c.json({ error: "Sign in required." }, 401);
  const account = await getAccountById(session.accountId);
  if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
  if (account.playerId !== playerId) {
    return c.json({ error: "You do not own this player." }, 403);
  }
  return { playerId };
}

function marketMutation(
  universe: UniverseState,
  playerId: string,
  planetId: string | undefined,
  note?: string,
) {
  const view = playerView(universe, playerId);
  const market = listPlayerTradeOffers(
    universe,
    playerId,
    Date.now(),
    planetId || view.planet.id,
  );
  if (note) market.note = note;
  return { ...view, market };
}

function readDonateAmount(value: unknown): number | null {
  if (value == null) return 0;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    return null;
  }
  return value;
}

function allowedOrigins(): Set<string> {
  const fromEnv = (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const defaults = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3001",
    "http://127.0.0.1:3001",
  ];
  return new Set([...defaults, ...fromEnv]);
}

/** Lightweight CORS — avoids hono/cors Headers quirks on some Node adapters. */
async function simpleCors(c: Context, next: Next): Promise<Response | void> {
  const origin = c.req.header("Origin");
  const allow = origin && allowedOrigins().has(origin);
  if (c.req.method === "OPTIONS") {
    const res = new Response(null, { status: 204 });
    if (origin && allow) {
      res.headers.set("Access-Control-Allow-Origin", origin);
      res.headers.set(
        "Access-Control-Allow-Methods",
        "GET,POST,DELETE,OPTIONS",
      );
      res.headers.set(
        "Access-Control-Allow-Headers",
        "Content-Type, Cookie, Authorization, If-None-Match, X-Starhold-Have-Catalogs, MCP-Protocol-Version, Mcp-Session-Id",
      );
      res.headers.set("Access-Control-Allow-Credentials", "true");
      res.headers.set("Vary", "Origin");
    }
    return res;
  }
  await next();
  if (origin && allow) {
    c.res.headers.set("Access-Control-Allow-Origin", origin);
    c.res.headers.set("Access-Control-Allow-Credentials", "true");
    c.res.headers.set("Vary", "Origin");
  }
}

/**
 * Records that this commander loaded state. Only their own session counts,
 * and only when the previous stamp is missing or at least an hour old.
 */
async function stampAuthenticatedActivity(
  c: Context,
  player: PlayerState,
  now: number,
): Promise<void> {
  if (!activityStampDue(player.lastActiveAt, now)) return;
  const sessionId = readSessionId(c);
  if (!sessionId) return;
  const session = await getSession(sessionId);
  if (!session) return;
  const account = await getAccountById(session.accountId);
  if (account?.playerId !== player.id) return;
  stampPlayerActivity(player, now);
}

/** Shared Hono app — used by the local Node server and the Cloudflare Worker. */
export function createApp(): Hono {
  const app = new Hono();

  app.use("*", async (c, next) => {
    try {
      await next();
    } catch (err) {
      if (!isUniverseBusy(err)) throw err;
      return c.json(
        { error: "Universe busy — retry in a moment.", code: "busy" },
        503,
      );
    }
    return;
  });

  // Gzip JSON when the caller asks. Browsers send Accept-Encoding; unit
  // tests do not, so they still see plain JSON. Vercel will not recompress
  // a response that already has Content-Encoding. Workers skip this: the
  // edge compresses, and doing it in the isolate spends the 10 ms CPU budget.
  // A Worker response that is gzipped without Content-Encoding cannot be parsed.
  const gzip = compress({ encoding: "gzip" });
  app.use("/api/*", (c, next) => {
    if (process.env.STARHOLD_RUNTIME === "workers") return next();
    return gzip(c, next);
  });
  app.use("*", simpleCors);
  app.use("/api/*", async (c, next) => {
    const header = c.req.header("Authorization") ?? "";
    const match = header.match(/^Bearer\s+(.+)$/i);
    const token = (match?.[1] ?? "").trim();
    if (token.startsWith("shk_")) {
      const key = await lookupAgentKey(token);
      if (key && isAgentKeyForbidden(c.req.method, c.req.path)) {
        return c.json({ error: "Agent keys cannot use this route." }, 403);
      }
    }
    return next();
  });
  app.use("*", async (c, next) => {
    await next();
    if (!c.req.path.startsWith("/api") && c.req.path !== "/mcp") return;
    const lobbyCache =
      c.req.path === "/api/lobby" && c.res.status === 200
        ? "public, max-age=60"
        : null;
    c.header(
      "Cache-Control",
      lobbyCache ?? staticCacheControl(c.req.path) ?? "private, no-store",
    );
    if (
      process.env.STARHOLD_RUNTIME === "workers" ||
      process.env.STARHOLD_CPU_PROFILE === "1"
    ) {
      c.res.headers.set("x-starhold-cpu-ms", readCpuMs().toFixed(2));
    }
  });
  mountAuthRoutes(app);
  mountOAuthRoutes(app);
  mountCpuRoutes(app);
  mountAgentRoutes(app);

  app.notFound((c) =>
    c.json({ error: "Not found", path: c.req.path }, 404),
  );

  app.onError((err, c) => {
    if (isUniverseBusy(err)) {
      return c.json(
        { error: "Universe busy — retry in a moment.", code: "busy" },
        503,
      );
    }
    console.error("[starhold-api]", err);
    reportServerError(err);
    return c.json(
      { error: err instanceof Error ? err.message : "Server error" },
      500,
    );
  });

  // Liveness only. Do not load or tick the universe — a health check must
  // not lock, read, or write the KV document.
  app.get("/api/health", (c) => {
    return c.json({
      ok: true,
      storage: storageMode(),
      universe: process.env.STARHOLD_UNIVERSE_NAME ?? "Alpha Drift",
      speed: Number(process.env.STARHOLD_UNIVERSE_SPEED ?? 8),
      auth: {
        sessionSecretConfigured: sessionSecretConfigured(),
        passwordAuth: true,
      },
    });
  });

  // Public cached board slice. One highscore row. The join page does not call this.
  app.get("/api/lobby", async (c) => {
    const db = currentScope()?.db;
    if (!db) return c.json({ commanders: 0, top: [] });
    try {
      return c.json(await readPublicLobby(db));
    } catch (err) {
      console.error("[starhold-api]", err);
      reportServerError(err);
      return c.json({ error: "unavailable" }, 500);
    }
  });

  app.get("/api/reports/:shareCode", async (c) => {
    const shareCode = c.req.param("shareCode");
    if (!/^sh_[a-z0-9]{1,32}$/.test(shareCode)) {
      return c.json({ error: "Not found" }, 404);
    }
    const db = currentScope()?.db;
    const report = db
      ? await readCombatReportByShareCode(db, shareCode)
      : await withUniverseRead((universe) =>
          Object.values(universe.reports ?? {}).find(
            (item) => item.shareCode === shareCode,
          ) ?? null,
        );
    const shared = report ? publicCombatReport(report) : null;
    return shared ? c.json(shared) : c.json({ error: "Not found" }, 404);
  });

  // Copies save_* back into the kv slices main loads. 404 unless the token matches.
  app.post("/api/admin/rollback-rows", async (c) => {
    const token = process.env.STARHOLD_ADMIN_TOKEN;
    if (!token || c.req.header("x-starhold-admin") !== token) {
      return c.json({ error: "Not found" }, 404);
    }
    const scope = currentScope();
    if (!scope?.db || !scope.kv) return c.json({ error: "No database" }, 400);
    const restart = c.req.query("restart") === "1" || c.req.query("restart") === "true";
    const result = await rollbackRowsToLegacy(scope.db, scope.kv, { restart });
    return c.json({ ok: true, ...result });
  });

  app.get("/api/universe", async (c) => {
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    try {
      return await withUniverseRead((universe) => {
        const now = Date.now();
        return c.json({
          now,
          id: universe.id,
          name: universe.name,
          speed: universe.speed,
          fleetSpeed: universe.fleetSpeed,
          players: Object.values(universe.players).map((p) => {
            const planet = universe.planets[p.homePlanetId];
            return {
              id: p.id,
              name: p.name,
              coords: planet?.coords ?? null,
              planetId: p.homePlanetId,
            };
          }),
        });
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Universe failed.";
      if (isUniverseBusy(err)) {
        return c.json({ error: message, code: "busy" }, 503);
      }
      console.error("[starhold-api]", err);
      reportServerError(err);
      return c.json({ error: message }, 500);
    }
  });

  app.post("/api/join", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      name?: string;
      invite?: string;
    };
    try {
      return await withUniverse((universe) => {
        const now = Date.now();
        const coords = resolveInviteCoords(
          universe,
          typeof body.invite === "string" ? body.invite : "",
          now,
        );
        const { player } = joinUniverse(universe, body.name ?? "", now, coords);
        return c.json(playerView(universe, player.id));
      }, { catalog: true });
    } catch (err) {
      if (isUniverseBusy(err)) throw err;
      return c.json(
        { error: err instanceof Error ? err.message : "Join failed." },
        400,
      );
    }
  });

  // Single-segment path: Vercel catch-all only matches one segment under /api.
  // Use ?playerId= (rewrite maps legacy /api/state/:id → this).
  app.get("/api/state", async (c) => {
    const playerId = c.req.query("playerId")?.trim();
    if (!playerId) {
      return c.json({ error: "playerId query required." }, 400);
    }
    try {
      const galaxy = Number(c.req.query("galaxy") || 0) || undefined;
      const system = Number(c.req.query("system") || 0) || undefined;
      const includeScannerMoons = c.req.query("scanners") === "1";
      const page = c.req.query("page")?.trim();
      const include = page ? statePollIncludeForPage(page) : FULL_STATE_POLL_INCLUDE;
      return await withUniverseRead(
        async (universe) => {
          const now = Date.now();
          const player = universe.players[playerId];
          if (player) await stampAuthenticatedActivity(c, player, now);
          const tickDue = playerStateTickDue(universe, playerId, now);
          if (!tickDue) {
            const resources = refreshOwnedPlanetResources(universe, playerId, now);
            const revision = playerPollRevision(
              universe,
              playerId,
              now,
              include,
              galaxy,
              system,
            );
            if (ifNoneMatchHits(c.req.header("If-None-Match"), revision)) {
              c.header("ETag", `"${revision}"`);
              c.header("X-Starhold-State-Tick", "skipped");
              c.header("X-Starhold-Player-View", "skipped");
              const ownedPlanetResources = (player?.planetIds ?? [])
                .map((id) => universe.planets[id])
                .filter((planet): planet is NonNullable<typeof planet> => planet != null)
                .map((planet) => ({ id: planet.id, resources: { ...planet.resources } }));
              return c.json({
                unchanged: true,
                now,
                resources: resources ?? { metal: 0, crystal: 0, deuterium: 0 },
                ownedPlanetResources,
              });
            }
          }
          c.header("X-Starhold-State-Tick", tickDue ? "advanced" : "skipped");
          c.header("X-Starhold-Player-View", "built");
          // A due tick can write a combat report. Keep that list even when
          // the open page is not Messages, or the client would hold an empty inbox.
          const viewInclude =
            tickDue && page ? { ...include, messages: true } : include;
          const view = playerView(universe, playerId, now, galaxy, system, {
            skipUniverseTick: !tickDue,
            includeScannerMoons,
            ...(page ? { include: viewInclude } : {}),
          });
          const revision = playerPollRevision(
            universe,
            playerId,
            now,
            include,
            galaxy,
            system,
          );
          return respondWithPlayerView(c, view, revision);
        },
        {
          playerIds: [playerId],
          galaxy,
          system,
          ...(page === "highscore" ? { refreshScores: true } : {}),
        },
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "State failed.";
      if (isUniverseBusy(err)) {
        return c.json({ error: message, code: "busy" }, 503);
      }
      if (message === "Unknown player.") {
        return c.json({ error: message }, 404);
      }
      console.error("[starhold-api]", err);
      reportServerError(err);
      return c.json({ error: message }, 500);
    }
  });

  // Cached category boards. Not part of the /api/state poll. A missing row is [].
  app.get("/api/highscores/categories", async (c) => {
    const db = currentScope()?.db;
    if (!db || storageMode() !== "d1") return c.json(emptyCategoryHighscores());
    return c.json(await readCategoryHighscores(db));
  });

  app.post("/api/upgrade", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      buildingId?: BuildingId;
      planetId?: string;
    };
    if (!body.playerId || !body.buildingId) {
      return c.json({ error: "playerId and buildingId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = queueBuildingUpgrade(
        universe,
        body.playerId!,
        body.buildingId!,
        Date.now(),
        body.planetId,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/salvage/repair", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
    };
    if (!body.playerId) return c.json({ error: "playerId required." }, 400);
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    return withUniverse((universe) => {
      const now = Date.now();
      advanceUniverse(universe, now);
      const result = startWreckRepair(universe, body.playerId!, now, body.planetId);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!, now));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/salvage/burn", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
    };
    if (!body.playerId) return c.json({ error: "playerId required." }, 400);
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    return withUniverse((universe) => {
      const now = Date.now();
      advanceUniverse(universe, now);
      const result = burnWreckField(universe, body.playerId!, now, body.planetId);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!, now));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/shop/buy-item", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      itemId?: string;
      targetPlanetId?: string;
    };
    if (!body.playerId || !body.itemId) {
      return c.json({ error: "playerId and itemId required." }, 400);
    }
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    return withUniverse((universe) => {
      const result = buyShopItem(universe, {
        playerId: body.playerId!,
        itemId: body.itemId!,
        targetPlanetId: body.targetPlanetId,
        now: Date.now(),
      });
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/build-ship", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      shipId?: ShipId;
      count?: number;
      planetId?: string;
    };
    if (!body.playerId || !body.shipId) {
      return c.json({ error: "playerId and shipId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = queueShipBuild(
        universe,
        body.playerId!,
        body.shipId!,
        body.count ?? 1,
        Date.now(),
        body.planetId,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/build-defense", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      defenseId?: DefenseId;
      count?: number;
      planetId?: string;
    };
    if (!body.playerId || !body.defenseId) {
      return c.json({ error: "playerId and defenseId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = queueDefenseBuild(
        universe,
        body.playerId!,
        body.defenseId!,
        body.count ?? 1,
        Date.now(),
        body.planetId,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/research", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      researchId?: ResearchId;
      planetId?: unknown;
    };
    if (!body.playerId || !body.researchId) {
      return c.json({ error: "playerId and researchId required." }, 400);
    }
    if (body.planetId != null && typeof body.planetId !== "string") {
      return c.json({ error: "planetId must be a string." }, 400);
    }
    const planetId = typeof body.planetId === "string" ? body.planetId : undefined;
    return withUniverse((universe) => {
      const result = queueResearch(universe, body.playerId!, body.researchId!, Date.now(), planetId);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  /** Round 2 aliases — same handlers as upgrade / build-ship / build-defense / research. */
  app.post("/api/queue/building", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      buildingId?: BuildingId;
      planetId?: string;
    };
    if (!body.playerId || !body.buildingId) {
      return c.json({ error: "playerId and buildingId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = queueBuildingUpgrade(
        universe,
        body.playerId!,
        body.buildingId!,
        Date.now(),
        body.planetId,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/queue/ship", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      shipId?: ShipId;
      count?: number;
      planetId?: string;
    };
    if (!body.playerId || !body.shipId) {
      return c.json({ error: "playerId and shipId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = queueShipBuild(
        universe,
        body.playerId!,
        body.shipId!,
        body.count ?? 1,
        Date.now(),
        body.planetId,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/queue/defense", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      defenseId?: DefenseId;
      count?: number;
      planetId?: string;
    };
    if (!body.playerId || !body.defenseId) {
      return c.json({ error: "playerId and defenseId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = queueDefenseBuild(
        universe,
        body.playerId!,
        body.defenseId!,
        body.count ?? 1,
        Date.now(),
        body.planetId,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/queue/research", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      researchId?: ResearchId;
      planetId?: unknown;
    };
    if (!body.playerId || !body.researchId) {
      return c.json({ error: "playerId and researchId required." }, 400);
    }
    if (body.planetId != null && typeof body.planetId !== "string") {
      return c.json({ error: "planetId must be a string." }, 400);
    }
    const planetId = typeof body.planetId === "string" ? body.planetId : undefined;
    return withUniverse((universe) => {
      const result = queueResearch(universe, body.playerId!, body.researchId!, Date.now(), planetId);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/queue/cancel", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
      kind?: QueueKind;
      itemId?: string;
    };
    if (!body.playerId || !body.kind || !body.itemId) {
      return c.json({ error: "playerId, kind, and itemId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = cancelQueueItem(universe, body.playerId!, {
        kind: body.kind!,
        itemId: body.itemId!,
        planetId: body.planetId,
      });
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/queue/reorder", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
      kind?: QueueKind;
      orderedIds?: string[];
    };
    if (!body.playerId || !body.kind || !Array.isArray(body.orderedIds)) {
      return c.json(
        { error: "playerId, kind, and orderedIds required." },
        400,
      );
    }
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    return withUniverse((universe) => {
      const result = reorderQueue(universe, body.playerId!, {
        kind: body.kind!,
        orderedIds: body.orderedIds!,
        planetId: body.planetId,
      });
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/select-planet", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
    };
    if (!body.playerId || !body.planetId) {
      return c.json({ error: "playerId and planetId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = setActivePlanet(
        universe,
        body.playerId!,
        body.planetId!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId], planetIds: [body.planetId] });
  });

  app.post("/api/rename-planet", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
      name?: string;
    };
    if (!body.playerId || !body.planetId || typeof body.name !== "string") {
      return c.json(
        { error: "playerId, planetId, and name required." },
        400,
      );
    }
    return withUniverse((universe) => {
      const result = renamePlanet(
        universe,
        body.playerId!,
        body.planetId!,
        body.name!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId], planetIds: [body.planetId] });
  });

  app.post("/api/launch-fleet", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      targetPlanetId?: string;
      targetCoords?: Coordinates;
      asteroidId?: string;
      pirateBaseId?: string;
      alienBaseId?: string;
      mission?: MissionType;
      ships?: Partial<FleetShips>;
      cargo?: Partial<Resources>;
      originPlanetId?: string;
      openAcs?: boolean;
      acsGroupId?: string;
    };
    if (!body.playerId || !body.mission) {
      return c.json({ error: "playerId and mission required." }, 400);
    }
    return withUniverse((universe) => {
      const result = launchFleet(universe, {
        playerId: body.playerId!,
        mission: body.mission!,
        ships: body.ships ?? {},
        targetPlanetId: body.targetPlanetId,
        targetCoords: body.targetCoords,
        asteroidId: body.asteroidId,
        pirateBaseId: body.pirateBaseId,
        alienBaseId: body.alienBaseId,
        cargo: body.cargo,
        originPlanetId: body.originPlanetId,
        openAcs: body.openAcs,
        acsGroupId: body.acsGroupId,
      });
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, {
      playerIds: [body.playerId],
      planetIds: [body.targetPlanetId],
      galaxy: body.targetCoords?.galaxy,
      system: body.targetCoords?.system,
      slot: body.targetCoords?.slot,
    });
  });

  app.post("/api/fleet/recall", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      fleetId?: string;
    };
    if (!body.playerId || !body.fleetId) {
      return c.json({ error: "playerId and fleetId required." }, 400);
    }
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    return withUniverse((universe) => {
      const result = recallFleet(
        universe,
        body.playerId!,
        body.fleetId!,
        Date.now(),
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/fleet-preset", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      id?: string;
      name?: string;
      ships?: Partial<FleetShips>;
      delete?: boolean;
    };
    if (!body.playerId) {
      return c.json({ error: "playerId required." }, 400);
    }
    return withUniverse((universe) => {
      ensureUniverseShape(universe);
      if (body.delete) {
        if (!body.id) {
          return c.json({ error: "id required to delete preset." }, 400);
        }
        const result = deleteFleetPreset(universe, body.playerId!, body.id);
        if (!result.ok) return c.json({ error: result.error }, 400);
        return c.json(playerView(universe, body.playerId!));
      }
      if (!body.name || !body.ships) {
        return c.json({ error: "name and ships required." }, 400);
      }
      const result = saveFleetPreset(universe, body.playerId!, {
        id: body.id,
        name: body.name,
        ships: body.ships,
      });
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/launch-max-expeditions", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      originPlanetId?: string;
      galaxy?: number;
      system?: number;
      ships?: Partial<FleetShips>;
      shipTypes?: unknown;
      presetId?: string;
    };
    if (!body.playerId) {
      return c.json({ error: "playerId required." }, 400);
    }
    if (
      body.shipTypes !== undefined &&
      (!Array.isArray(body.shipTypes) ||
        body.shipTypes.some((id) => typeof id !== "string"))
    ) {
      return c.json({ error: "shipTypes must be an array of ship ids." }, 400);
    }
    const shipTypes = body.shipTypes as ShipId[] | undefined;
    return withUniverse((universe) => {
      const result = launchMaxExpeditions(universe, {
        playerId: body.playerId!,
        originPlanetId: body.originPlanetId,
        galaxy: body.galaxy,
        system: body.system,
        ships: body.ships,
        shipTypes,
        presetId: body.presetId,
      });
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId], galaxy: body.galaxy, system: body.system });
  });

  app.post("/api/fleet/logistics", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      mode?: "gather" | "spread";
      preview?: boolean;
      planKey?: string;
      sourcePlanetIds?: unknown;
      destPlanetId?: string;
      sourcePlanetId?: string;
      destinations?: unknown;
      splitEvenly?: boolean;
    };
    if (!body.playerId || (body.mode !== "gather" && body.mode !== "spread")) {
      return c.json({ error: "playerId and mode required." }, 400);
    }
    if (
      body.sourcePlanetIds !== undefined &&
      (!Array.isArray(body.sourcePlanetIds) ||
        body.sourcePlanetIds.some((id) => typeof id !== "string"))
    ) {
      return c.json({ error: "sourcePlanetIds must be an array of planet ids." }, 400);
    }
    if (
      body.destinations !== undefined &&
      (!Array.isArray(body.destinations) ||
        body.destinations.some(
          (row) => !row || typeof row !== "object" || typeof (row as { planetId?: unknown }).planetId !== "string",
        ))
    ) {
      return c.json({ error: "destinations must be an array of colony amounts." }, 400);
    }
    const opts = {
      playerId: body.playerId,
      mode: body.mode,
      sourcePlanetIds: body.sourcePlanetIds as string[] | undefined,
      destPlanetId: body.destPlanetId,
      sourcePlanetId: body.sourcePlanetId,
      destinations: body.destinations as
        | Array<{ planetId: string; metal?: number; crystal?: number; deuterium?: number }>
        | undefined,
      splitEvenly: body.splitEvenly,
    };
    const work = { playerIds: [body.playerId] };
    if (body.preview) {
      return withUniverseRead((universe) => {
        const planned = planFleetLogistics(universe, opts);
        if (!planned.ok) return c.json({ error: planned.error }, 400);
        return c.json({ preview: true, plan: planned.plan });
      }, work);
    }
    return withUniverse((universe) => {
      const result = launchFleetLogistics(universe, {
        ...opts,
        planKey: body.planKey,
      });
      if (!result.ok) {
        if (result.stale && result.plan) {
          return c.json({ stale: true, error: result.error, plan: result.plan });
        }
        return c.json({ error: result.error, plan: result.plan }, 400);
      }
      return c.json({
        ...playerView(universe, body.playerId!),
        logistics: { launched: result.launched, plan: result.plan },
      });
    }, work);
  });

  app.post("/api/scan-system", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      galaxy?: number;
      system?: number;
      probesPerTarget?: number;
      originPlanetId?: string;
    };
    if (!body.playerId || body.galaxy == null || body.system == null) {
      return c.json(
        { error: "playerId, galaxy, and system required." },
        400,
      );
    }
    return withUniverse((universe) => {
      const result = batchScanSystem(universe, {
        playerId: body.playerId!,
        galaxy: body.galaxy!,
        system: body.system!,
        probesPerTarget: body.probesPerTarget,
        originPlanetId: body.originPlanetId,
      });
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId], galaxy: body.galaxy, system: body.system, lockSystemOwners: true });
  });

  // Single-segment paths (Vercel catch-all); contract names map here.
  app.post("/api/claim-goal", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      goalId?: string;
    };
    if (!body.playerId || !body.goalId) {
      return c.json({ error: "playerId and goalId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = claimPlayerGoal(
        universe,
        body.playerId!,
        body.goalId!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/challenge/claim", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
    };
    if (!body.playerId) {
      return c.json({ error: "playerId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = claimAllianceWeeklyChallenge(universe, body.playerId!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/bounty/claim", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      slot?: number;
    };
    if (!body.playerId || !Number.isInteger(body.slot)) {
      return c.json({ error: "playerId and slot required." }, 400);
    }
    return withUniverse((universe) => {
      const result = claimDailyBounty(universe, body.playerId!, body.slot!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/onboarding/claim", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      stepId?: string;
    };
    if (!body.playerId || !body.stepId) {
      return c.json({ error: "playerId and stepId required." }, 400);
    }
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    return withUniverse((universe) => {
      const result = claimOnboardingStep(
        universe,
        body.playerId!,
        body.stepId!,
        Date.now(),
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/claim-all-rewards", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
    };
    const owned = await requireOwnedPlayer(c, body.playerId);
    if (owned instanceof Response) return owned;
    return withUniverse((universe) => {
      const result = claimAllReadyRewards(universe, owned.playerId, Date.now());
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json({
        view: playerView(universe, owned.playerId),
        claimed: result.claimed,
        skipped: result.skipped,
      });
    }, { playerIds: [owned.playerId] });
  });

  app.post("/api/claim-daily-chest", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      milestone?: number;
    };
    const owned = await requireOwnedPlayer(c, body.playerId);
    if (owned instanceof Response) return owned;
    const milestone = body.milestone;
    if (typeof milestone !== "number" || !Number.isInteger(milestone)) {
      return c.json({ error: "playerId and milestone required." }, 400);
    }
    return withUniverse((universe) => {
      const now = Date.now();
      advanceUniverse(universe, now);
      const result = claimDailyChest(universe, owned.playerId, milestone, now);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, owned.playerId));
    }, { playerIds: [owned.playerId] });
  });

  app.post("/api/onboarding/dismiss", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      dismissed?: boolean;
    };
    if (!body.playerId || typeof body.dismissed !== "boolean") {
      return c.json({ error: "playerId and dismissed required." }, 400);
    }
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    return withUniverse((universe) => {
      const result = setOnboardingDismissed(
        universe,
        body.playerId!,
        body.dismissed!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/midgame/dismiss", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      dismissed?: boolean;
    };
    if (!body.playerId || typeof body.dismissed !== "boolean") {
      return c.json({ error: "playerId and dismissed required." }, 400);
    }
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    return withUniverse((universe) => {
      const result = setMidgameBriefingDismissed(
        universe,
        body.playerId!,
        body.dismissed!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/whats-new/dismiss", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
    };
    if (!body.playerId) {
      return c.json({ error: "playerId required." }, 400);
    }
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    return withUniverse((universe) => {
      const result = dismissWhatsNew(universe, body.playerId!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/vacation", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      enabled?: boolean;
    };
    if (!body.playerId || typeof body.enabled !== "boolean") {
      return c.json({ error: "playerId and enabled required." }, 400);
    }
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    return withUniverse((universe) => {
      const result = setVacationMode(universe, body.playerId!, body.enabled!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/claim-daily", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
    };
    if (!body.playerId) {
      return c.json({ error: "playerId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = claimDailyLogin(universe, body.playerId!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/activate-officer", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      officerId?: OfficerId;
      hours?: number;
    };
    if (!body.playerId || !body.officerId) {
      return c.json({ error: "playerId and officerId required." }, 400);
    }
    if (
      body.hours !== undefined &&
      !OFFICER_DURATION_OPTIONS_HOURS.some((hours) => hours === body.hours)
    ) {
      return c.json({ error: "Invalid officer duration." }, 400);
    }
    return withUniverse((universe) => {
      const result = activateOfficer(
        universe,
        body.playerId!,
        body.officerId!,
        Date.now(),
        body.hours,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/raise-officer", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      officerId?: OfficerId;
    };
    if (!body.playerId || !body.officerId) {
      return c.json({ error: "playerId and officerId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = raiseOfficer(
        universe,
        body.playerId!,
        body.officerId!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/delete-messages", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      category?: string;
    };
    if (!body.playerId || !body.category || !isMessageCategory(body.category)) {
      return c.json({ error: "playerId and category required." }, 400);
    }
    return withUniverse((universe) => {
      const result = deletePlayerMessages(
        universe,
        body.playerId!,
        body.category as "all" | "combat" | "spy" | "alerts",
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json({ ok: true as const, removed: result.removed });
    }, {
      playerIds: [body.playerId],
      messagePurge: {
        playerId: body.playerId,
        category: body.category,
      },
    });
  });

  app.post("/api/unlock-skill", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      skillId?: string;
    };
    if (!body.playerId || !body.skillId) {
      return c.json({ error: "playerId and skillId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = unlockSkill(universe, body.playerId!, body.skillId!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/shop/trade", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
      direction?: string;
    };
    if (!body.playerId || !body.direction) {
      return c.json({ error: "playerId and direction required." }, 400);
    }
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    const direction = body.direction;
    if (direction !== "buy" && direction !== "sell") {
      return c.json({ error: "direction must be buy or sell." }, 400);
    }
    return withUniverse((universe) => {
      const result = tradeStarshardsForResources(
        universe,
        body.playerId!,
        body.planetId,
        direction,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/shop/merchant", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
      give?: string;
      get?: string;
      amount?: unknown;
    };
    if (
      !body.playerId ||
      !body.planetId ||
      !body.give ||
      !body.get ||
      body.amount === undefined ||
      body.amount === null ||
      body.amount === ""
    ) {
      return c.json(
        { error: "playerId, planetId, give, get, and amount required." },
        400,
      );
    }
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    const amount =
      typeof body.amount === "number"
        ? body.amount
        : typeof body.amount === "string" && /^[0-9]+$/.test(body.amount)
          ? Number(body.amount)
          : Number.NaN;
    return withUniverse((universe) => {
      const result = tradeWithResourceMerchant(
        universe,
        body.playerId!,
        body.planetId!,
        body.give!,
        body.get!,
        amount,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.get("/api/market/offers", async (c) => {
    const playerId = c.req.query("playerId");
    const gate = await requireOwnedPlayer(c, playerId);
    if (gate instanceof Response) return gate;
    const planetId = c.req.query("planetId") ?? undefined;
    const posterIds = await withUniverseRead(
      (universe) => Object.values(universe.playerTradeOffers ?? {}).map((offer) => offer.posterPlayerId),
      { playerIds: [gate.playerId] },
    );
    const playerIds = [...new Set([gate.playerId, ...posterIds])];
    return withUniverse((universe) => {
      return c.json(listPlayerTradeOffers(universe, gate.playerId, Date.now(), planetId));
    }, { playerIds });
  });

  app.post("/api/market/offers", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
      offerResource?: unknown;
      offerAmount?: unknown;
      requestResource?: unknown;
      requestAmount?: unknown;
      kind?: unknown;
    };
    const gate = await requireOwnedPlayer(c, body.playerId);
    if (gate instanceof Response) return gate;
    if (body.kind != null && body.kind !== "offer" && body.kind !== "pledge") {
      return c.json({ error: "kind must be offer or pledge." }, 400);
    }
    const kind = body.kind === "pledge" ? "pledge" : "offer";
    return withUniverse((universe) => {
      const result = postPlayerTradeOffer(
        universe,
        gate.playerId,
        body.planetId,
        body.offerResource,
        body.offerAmount,
        body.requestResource,
        body.requestAmount,
        Date.now(),
        kind,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(marketMutation(universe, gate.playerId, body.planetId, result.note));
    }, { playerIds: [gate.playerId] });
  });

  app.post("/api/market/offers/cancel", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      offerId?: string;
    };
    const gate = await requireOwnedPlayer(c, body.playerId);
    if (gate instanceof Response) return gate;
    return withUniverse((universe) => {
      const result = cancelPlayerTradeOffer(universe, gate.playerId, body.offerId);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(marketMutation(universe, gate.playerId, undefined, result.note));
    }, { playerIds: [gate.playerId] });
  });

  app.post("/api/market/offers/accept", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      offerId?: string;
      planetId?: string;
    };
    const gate = await requireOwnedPlayer(c, body.playerId);
    if (gate instanceof Response) return gate;
    if (!body.offerId) return c.json({ error: "offerId required." }, 400);
    const posterId = await withUniverseRead(
      (universe) => universe.playerTradeOffers?.[body.offerId!]?.posterPlayerId ?? null,
      { playerIds: [gate.playerId] },
    );
    if (!posterId) return c.json({ error: "Offer not found." }, 400);
    return withUniverse((universe) => {
      const result = acceptPlayerTradeOffer(
        universe,
        gate.playerId,
        body.offerId,
        body.planetId,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(marketMutation(universe, gate.playerId, body.planetId, result.note));
    }, { playerIds: [...new Set([gate.playerId, posterId])] });
  });

  // Alliances foundation (backlog #7).
  app.get("/api/alliance", async (c) => {
    const playerId = c.req.query("playerId");
    if (!playerId) return c.json({ error: "playerId required." }, 400);
    return withUniverse((universe) => {
      return c.json(playerView(universe, playerId));
    }, { playerIds: [playerId] });
  });

  app.get("/api/alliance/list", async (c) => {
    const playerId = c.req.query("playerId");
    if (!playerId) return c.json({ error: "playerId required." }, 400);
    return withUniverse((universe) => {
      if (!universe.players[playerId]) {
        return c.json({ error: "Unknown player." }, 400);
      }
      return c.json({ alliances: allianceRecruitingDirectory(universe, playerId) });
    }, { playerIds: [playerId] });
  });

  app.post("/api/alliance/create", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      name?: string;
      tag?: string;
      joinMode?: string;
    };
    if (!body.playerId || !body.name || !body.tag) {
      return c.json({ error: "playerId, name, and tag required." }, 400);
    }
    const joinMode = body.joinMode ?? "open";
    if (!isAllianceJoinMode(joinMode)) {
      return c.json({ error: "joinMode must be open, invite, or request." }, 400);
    }
    return withUniverse((universe) => {
      const result = createAlliance(
        universe,
        body.playerId!,
        body.name!,
        body.tag!,
        joinMode as AllianceJoinMode,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/join", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      allianceId?: string;
      tag?: string;
    };
    if (!body.playerId || (!body.allianceId && !body.tag)) {
      return c.json(
        { error: "playerId and allianceId or tag required." },
        400,
      );
    }
    return withUniverse((universe) => {
      const result = joinAlliance(universe, body.playerId!, {
        allianceId: body.allianceId,
        tag: body.tag,
      });
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/request/approve", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      targetPlayerId?: string;
    };
    if (!body.playerId || !body.targetPlayerId) {
      return c.json({ error: "playerId and targetPlayerId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = approveJoinRequest(
        universe,
        body.playerId!,
        body.targetPlayerId!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId, body.targetPlayerId] });
  });

  app.post("/api/alliance/request/reject", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      targetPlayerId?: string;
    };
    if (!body.playerId || !body.targetPlayerId) {
      return c.json({ error: "playerId and targetPlayerId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = rejectJoinRequest(
        universe,
        body.playerId!,
        body.targetPlayerId!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId, body.targetPlayerId] });
  });

  app.post("/api/alliance/request/cancel", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
    };
    if (!body.playerId) return c.json({ error: "playerId required." }, 400);
    return withUniverse((universe) => {
      const result = cancelJoinRequest(universe, body.playerId!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/leave", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
    };
    if (!body.playerId) return c.json({ error: "playerId required." }, 400);
    return withUniverse((universe) => {
      const result = leaveAlliance(universe, body.playerId!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/invite", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      targetPlayerId?: string;
    };
    if (!body.playerId || !body.targetPlayerId) {
      return c.json({ error: "playerId and targetPlayerId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = inviteToAlliance(
        universe,
        body.playerId!,
        body.targetPlayerId!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId, body.targetPlayerId] });
  });

  app.post("/api/alliance/kick", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      targetPlayerId?: string;
    };
    if (!body.playerId || !body.targetPlayerId) {
      return c.json({ error: "playerId and targetPlayerId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = kickFromAlliance(
        universe,
        body.playerId!,
        body.targetPlayerId!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId, body.targetPlayerId] });
  });

  app.post("/api/alliance/set-role", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      targetPlayerId?: string;
      role?: string;
    };
    if (!body.playerId || !body.targetPlayerId || !body.role) {
      return c.json(
        { error: "playerId, targetPlayerId, and role required." },
        400,
      );
    }
    if (!isAllianceRole(body.role)) {
      return c.json({ error: "Unknown role." }, 400);
    }
    return withUniverse((universe) => {
      const result = setAllianceRole(
        universe,
        body.playerId!,
        body.targetPlayerId!,
        body.role as AllianceRole,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId, body.targetPlayerId] });
  });

  app.post("/api/alliance/set-join-mode", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      joinMode?: string;
    };
    if (!body.playerId || !body.joinMode) {
      return c.json({ error: "playerId and joinMode required." }, 400);
    }
    if (!isAllianceJoinMode(body.joinMode)) {
      return c.json({ error: "joinMode must be open, invite, or request." }, 400);
    }
    return withUniverse((universe) => {
      const result = setAllianceJoinMode(
        universe,
        body.playerId!,
        body.joinMode as AllianceJoinMode,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/set-recruiting", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      recruitmentBlurb?: string;
      recruiting?: boolean;
      applicationNote?: string;
    };
    if (
      !body.playerId ||
      typeof body.recruitmentBlurb !== "string" ||
      typeof body.applicationNote !== "string" ||
      typeof body.recruiting !== "boolean"
    ) {
      return c.json(
        {
          error:
            "playerId, recruitmentBlurb, recruiting, and applicationNote required.",
        },
        400,
      );
    }
    return withUniverse((universe) => {
      const result = setAllianceRecruiting(universe, body.playerId!, {
        recruitmentBlurb: body.recruitmentBlurb!,
        recruiting: body.recruiting!,
        applicationNote: body.applicationNote!,
      });
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/set-class", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      allianceClass?: string | null;
    };
    if (!body.playerId || body.allianceClass === undefined) {
      return c.json({ error: "playerId and allianceClass required." }, 400);
    }
    const raw = body.allianceClass;
    if (raw !== null && raw !== "" && !isAllianceClassId(raw)) {
      return c.json({ error: "Unknown alliance class." }, 400);
    }
    const classId: AllianceClassId | null =
      raw === null || raw === "" ? null : raw;
    return withUniverse((universe) => {
      const result = setAllianceClass(universe, body.playerId!, classId);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/donate", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
      metal?: unknown;
      crystal?: unknown;
      deuterium?: unknown;
    };
    if (!body.playerId || !body.planetId) {
      return c.json({ error: "playerId and planetId required." }, 400);
    }
    const metal = readDonateAmount(body.metal);
    const crystal = readDonateAmount(body.crystal);
    const deuterium = readDonateAmount(body.deuterium);
    if (metal == null || crystal == null || deuterium == null) {
      return c.json(
        { error: "Donation amounts must be non-negative whole numbers." },
        400,
      );
    }
    return withUniverse((universe) => {
      const result = donateToAlliance(
        universe,
        body.playerId!,
        body.planetId!,
        { metal, crystal, deuterium },
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/research/buy", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      researchId?: string;
    };
    if (!body.playerId || !body.researchId) {
      return c.json({ error: "playerId and researchId required." }, 400);
    }
    if (!isAllianceResearchId(body.researchId)) {
      return c.json({ error: "Unknown alliance research." }, 400);
    }
    return withUniverse((universe) => {
      const result = buyAllianceResearch(
        universe,
        body.playerId!,
        body.researchId!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/notices", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      body?: string;
    };
    const gate = await requireOwnedPlayer(c, body.playerId);
    if (gate instanceof Response) return gate;
    if (typeof body.body !== "string") return c.json({ error: "body required." }, 400);
    return withUniverse((universe) => {
      const result = pinAllianceNotice(universe, gate.playerId, body.body ?? "");
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, gate.playerId));
    }, { playerIds: [gate.playerId] });
  });

  app.post("/api/alliance/notices/edit", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      noticeId?: string;
      body?: string;
    };
    const gate = await requireOwnedPlayer(c, body.playerId);
    if (gate instanceof Response) return gate;
    if (typeof body.noticeId !== "string" || typeof body.body !== "string") {
      return c.json({ error: "noticeId and body required." }, 400);
    }
    return withUniverse((universe) => {
      const result = editAllianceNotice(
        universe,
        gate.playerId,
        body.noticeId ?? "",
        body.body ?? "",
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, gate.playerId));
    }, { playerIds: [gate.playerId] });
  });

  app.post("/api/alliance/notices/delete", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      noticeId?: string;
    };
    const gate = await requireOwnedPlayer(c, body.playerId);
    if (gate instanceof Response) return gate;
    if (typeof body.noticeId !== "string") {
      return c.json({ error: "noticeId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = deleteAllianceNotice(universe, gate.playerId, body.noticeId ?? "");
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, gate.playerId));
    }, { playerIds: [gate.playerId] });
  });

  app.post("/api/alliance/title", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      targetPlayerId?: string;
      title?: string;
    };
    const gate = await requireOwnedPlayer(c, body.playerId);
    if (gate instanceof Response) return gate;
    if (typeof body.targetPlayerId !== "string" || typeof body.title !== "string") {
      return c.json({ error: "targetPlayerId and title required." }, 400);
    }
    return withUniverse((universe) => {
      const result = setAllianceMemberTitle(
        universe,
        gate.playerId,
        body.targetPlayerId ?? "",
        body.title ?? "",
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, gate.playerId));
    }, { playerIds: [gate.playerId, body.targetPlayerId] });
  });

  mountAllianceIntelRoutes(app);
  mountAllianceMailRoutes(app);
  mountCommanderMailRoutes(app);
  mountSocialRoutes(app);
  mountPushRoutes(app);

  app.post("/api/alliance/diplomacy/nap", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      allianceId?: string;
    };
    if (!body.playerId || !body.allianceId) {
      return c.json({ error: "playerId and allianceId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = offerAllianceNap(universe, body.playerId!, body.allianceId!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/diplomacy/nap/accept", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      allianceId?: string;
    };
    if (!body.playerId || !body.allianceId) {
      return c.json({ error: "playerId and allianceId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = acceptAllianceNap(universe, body.playerId!, body.allianceId!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/diplomacy/war", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      allianceId?: string;
    };
    if (!body.playerId || !body.allianceId) {
      return c.json({ error: "playerId and allianceId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = declareAllianceWar(universe, body.playerId!, body.allianceId!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/war/join", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      warId?: string;
      side?: string;
    };
    if (!body.playerId || !body.warId || !body.side) {
      return c.json({ error: "playerId, warId, and side required." }, 400);
    }
    return withUniverse((universe) => {
      const result = requestWarJoin(
        universe,
        body.playerId!,
        body.warId!,
        body.side!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/war/join/accept", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      warId?: string;
      allianceId?: string;
    };
    if (!body.playerId || !body.warId || !body.allianceId) {
      return c.json({ error: "playerId, warId, and allianceId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = resolveWarJoin(
        universe,
        body.playerId!,
        body.warId!,
        body.allianceId!,
        true,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/war/join/reject", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      warId?: string;
      allianceId?: string;
    };
    if (!body.playerId || !body.warId || !body.allianceId) {
      return c.json({ error: "playerId, warId, and allianceId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = resolveWarJoin(
        universe,
        body.playerId!,
        body.warId!,
        body.allianceId!,
        false,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/war/surrender", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      warId?: string;
    };
    if (!body.playerId || !body.warId) {
      return c.json({ error: "playerId and warId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = surrenderAllianceWar(universe, body.playerId!, body.warId!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/war-capital", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
    };
    if (!body.playerId || !body.planetId) {
      return c.json({ error: "playerId and planetId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = designateWarCapital(universe, body.playerId!, body.planetId!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/diplomacy/cancel", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      allianceId?: string;
    };
    if (!body.playerId || !body.allianceId) {
      return c.json({ error: "playerId and allianceId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = cancelAllianceRelation(
        universe,
        body.playerId!,
        body.allianceId!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/alliance/disband", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
    };
    if (!body.playerId) return c.json({ error: "playerId required." }, 400);
    return withUniverse((universe) => {
      const result = disbandAlliance(universe, body.playerId!);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  // Round 3 player class.
  app.get("/api/class/catalog", async (c) => {
    return c.json({ classes: classCatalog() });
  });

  app.post("/api/class/choose", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      classId?: string;
    };
    if (!body.playerId || !body.classId) {
      return c.json({ error: "playerId and classId required." }, 400);
    }
    if (!isPlayerClassId(body.classId)) {
      return c.json({ error: "Unknown class." }, 400);
    }
    return withUniverse((universe) => {
      const result = choosePlayerClass(
        universe,
        body.playerId!,
        body.classId as PlayerClassId,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/class/change", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      classId?: string;
    };
    if (!body.playerId || !body.classId) {
      return c.json({ error: "playerId and classId required." }, 400);
    }
    if (!isPlayerClassId(body.classId)) {
      return c.json({ error: "Unknown class." }, 400);
    }
    return withUniverse((universe) => {
      const result = changePlayerClass(
        universe,
        body.playerId!,
        body.classId as PlayerClassId,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  // Round 2 fleet hooks (single-segment paths for Vercel catch-all).
  app.post("/api/occupy", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      fleetId?: string;
    };
    if (!body.playerId || !body.fleetId) {
      return c.json({ error: "playerId and fleetId required." }, 400);
    }
    return withUniverse((universe) => {
      advanceUniverse(universe);
      const result = startOccupation(
        universe,
        body.playerId!,
        body.fleetId!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/relocate-colony", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
      galaxy?: number;
      system?: number;
      slot?: number;
    };
    if (!body.playerId || !body.planetId) {
      return c.json({ error: "playerId and planetId required." }, 400);
    }
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    return withUniverse((universe) => {
      advanceUniverse(universe);
      const result = relocateColony(
        universe,
        body.playerId!,
        body.planetId!,
        body.galaxy ?? Number.NaN,
        body.system ?? Number.NaN,
        body.slot ?? Number.NaN,
        Date.now(),
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId], planetIds: [body.planetId] });
  });

  app.post("/api/abandon-colony", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
    };
    if (!body.playerId || !body.planetId) {
      return c.json({ error: "playerId and planetId required." }, 400);
    }
    const sessionId = readSessionId(c);
    if (!sessionId) return c.json({ error: "Sign in required." }, 401);
    const session = await getSession(sessionId);
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const account = await getAccountById(session.accountId);
    if (!account?.playerId) return c.json({ error: "Sign in required." }, 401);
    if (account.playerId !== body.playerId) {
      return c.json({ error: "You do not own this player." }, 403);
    }
    return withUniverse((universe) => {
      advanceUniverse(universe);
      const result = abandonColony(
        universe,
        body.playerId!,
        body.planetId!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId], planetIds: [body.planetId] });
  });

  app.post("/api/abandon-occupation", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
    };
    if (!body.playerId || !body.planetId) {
      return c.json({ error: "playerId and planetId required." }, 400);
    }
    return withUniverse((universe) => {
      advanceUniverse(universe);
      const result = abandonOccupation(
        universe,
        body.playerId!,
        body.planetId!,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId], planetIds: [body.planetId] });
  });

  app.post("/api/swarm-produce", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      fleetId?: string;
      count?: number;
    };
    if (!body.playerId || !body.fleetId) {
      return c.json({ error: "playerId and fleetId required." }, 400);
    }
    return withUniverse((universe) => {
      advanceUniverse(universe);
      const now = Date.now();
      const result = swarmProduce(
        universe,
        body.playerId!,
        body.fleetId!,
        body.count ?? 1,
        now,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/events/read", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      ids?: unknown;
    };
    const playerId = body.playerId?.trim();
    if (!playerId) {
      return c.json({ error: "playerId required." }, 400);
    }
    if (body.ids != null && !Array.isArray(body.ids)) {
      return c.json({ error: "ids must be an array of event ids." }, 400);
    }
    const ids =
      body.ids == null
        ? undefined
        : body.ids.filter(
            (id): id is string => typeof id === "string" && id.length > 0,
          );
    return withUniverse((universe) => {
      const now = Date.now();
      advanceUniverse(universe, now);
      const result = markEventsRead(universe, playerId, ids, now);
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, playerId, now));
    }, { playerIds: [playerId] });
  });

  app.post("/api/season/claim", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      board?: string;
      seasonId?: string;
    };
    if (!body.playerId || !body.board) {
      return c.json({ error: "playerId and board required." }, 400);
    }
    if (!isSeasonBoard(body.board)) {
      return c.json({ error: "Unknown board." }, 400);
    }
    return withUniverse((universe) => {
      const result = claimSeasonReward(
        universe,
        body.playerId!,
        body.board,
        Date.now(),
        body.seasonId,
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/cosmetics/title", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      title?: string | null;
    };
    if (!body.playerId || body.title === undefined) {
      return c.json({ error: "playerId and title required." }, 400);
    }
    return withUniverse((universe) => {
      const result = setSeasonTitle(
        universe,
        body.playerId!,
        body.title ?? null,
        Date.now(),
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/cosmetics/planet-skin", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      skinId?: string | null;
    };
    if (!body.playerId || body.skinId === undefined) {
      return c.json({ error: "playerId and skinId required." }, 400);
    }
    return withUniverse((universe) => {
      const result = setSeasonSkin(
        universe,
        body.playerId!,
        body.skinId ?? null,
        Date.now(),
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/season/hook", async (c) => {
    if (process.env.STARHOLD_E2E !== "1") {
      return c.json({ error: "Not found" }, 404);
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      combat?: number;
      economy?: number;
      pirateKills?: number;
      rollAt?: number;
    };
    if (!body.playerId) return c.json({ error: "playerId required." }, 400);
    return withUniverse((universe) => {
      const now = Date.now();
      const granted = grantSeasonPoints(
        universe,
        body.playerId!,
        {
          combat: body.combat,
          economy: body.economy,
          pirateKills: body.pirateKills,
        },
        now,
      );
      if (!granted.ok) return c.json({ error: granted.error }, 400);
      if (typeof body.rollAt === "number" && Number.isFinite(body.rollAt)) {
        rollSeasons(universe, body.rollAt);
      }
      return c.json(playerView(universe, body.playerId!, now));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/mini-resolve", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      fleetId?: string;
      choice?: MiniPlanetResolveChoice;
    };
    if (!body.playerId || !body.fleetId) {
      return c.json({ error: "playerId and fleetId required." }, 400);
    }
    return withUniverse((universe) => {
      advanceUniverse(universe);
      const result = resolveMiniPlanetChoice(
        universe,
        body.playerId!,
        body.fleetId!,
        body.choice ?? "capture",
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId] });
  });

  app.post("/api/mini-relocate", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
      planetId?: string;
      galaxy?: number;
      system?: number;
    };
    if (
      !body.playerId ||
      !body.planetId ||
      body.galaxy == null ||
      body.system == null
    ) {
      return c.json(
        { error: "playerId, planetId, galaxy, and system required." },
        400,
      );
    }
    return withUniverse((universe) => {
      advanceUniverse(universe);
      const result = relocateMovingFortress(
        universe,
        body.playerId!,
        body.planetId!,
        Number(body.galaxy),
        Number(body.system),
        Date.now(),
      );
      if (!result.ok) return c.json({ error: result.error }, 400);
      return c.json(playerView(universe, body.playerId!));
    }, { playerIds: [body.playerId], planetIds: [body.planetId], galaxy: Number(body.galaxy), system: Number(body.system) });
  });

  /**
   * Local quality-gate only (`STARHOLD_E2E=1`). Reveals the first mini planet
   * to the player so Playwright can exercise discovery UI without flaky rolls.
   */
  app.post("/api/e2e/discover-mini", async (c) => {
    if (process.env.STARHOLD_E2E !== "1") {
      return c.json({ error: "Not found." }, 404);
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      playerId?: string;
    };
    if (!body.playerId) {
      return c.json({ error: "playerId required." }, 400);
    }
    return withUniverse((universe) => {
      advanceUniverse(universe);
      const ids = universe.miniPlanetIds ?? [];
      const targetId = ids.find((id) => universe.planets[id]?.flags?.mini);
      if (!targetId) {
        return c.json({ error: "No mini planets seeded." }, 500);
      }
      const planet = discoverMiniPlanet(universe, body.playerId!, targetId);
      if (!planet) {
        return c.json({ error: "Discover failed." }, 400);
      }
      return c.json(playerView(universe, body.playerId!));
    });
  });

  /**
   * Local quality-gate seed hook. Registered always so a Workers isolate
   * can see STARHOLD_E2E set at request time; the handler 404s otherwise.
   */
  app.post("/api/e2e/grant", async (c) => {
    if (process.env.STARHOLD_E2E !== "1") {
      return c.json({ error: "Not found", path: c.req.path }, 404);
    }
      const body = (await c.req.json().catch(() => ({}))) as {
        playerId?: string;
        ships?: Partial<FleetShips>;
        resources?: Partial<Resources>;
        buildings?: Partial<Record<BuildingId, number>>;
        starshards?: number;
        colonySlot?: number;
        inbox?: boolean;
        /** Remember the current release key. Same write as Got it. */
        dismissWhatsNew?: boolean;
        /**
         * Form this commander's moon (if needed) and set System Scanner to
         * this level. Local Playwright only. Does not touch other players.
         */
        scannerMoonLevel?: number;
        occupyMini?: boolean;
        occupyNonMini?: boolean;
        occupierPlayerId?: string;
        /** Local walk only. Pins the 24h galaxy event so the banner is visible. */
        galaxyEvent?: { type?: string; galaxy?: number };
      };
      if (!body.playerId) {
        return c.json({ error: "playerId required." }, 400);
      }
      return withUniverse((universe) => {
        ensureUniverseShape(universe);
        const player = universe.players[body.playerId!];
        if (!player) return c.json({ error: "Player not found." }, 404);
        const planet =
          universe.planets[player.activePlanetId] ??
          universe.planets[player.homePlanetId];
        if (!planet) return c.json({ error: "Planet not found." }, 404);
        if (body.ships) {
          for (const [id, n] of Object.entries(body.ships)) {
            if (typeof n === "number" && n >= 0) {
              planet.ships[id as ShipId] = Math.floor(n);
            }
          }
        }
        if (body.resources) {
          for (const key of ["metal", "crystal", "deuterium"] as const) {
            const n = body.resources[key];
            if (typeof n === "number" && n >= 0) {
              planet.resources[key] = Math.floor(n);
            }
          }
        }
        if (body.buildings) {
          for (const [id, n] of Object.entries(body.buildings)) {
            if (typeof n === "number" && n >= 0) {
              planet.buildings[id as BuildingId] = Math.floor(n);
            }
          }
        }
        if (typeof body.starshards === "number" && body.starshards >= 0) {
          player.starshards = Math.floor(body.starshards);
        }
        if (
          body.galaxyEvent?.type === "meteor_shower" ||
          body.galaxyEvent?.type === "solar_flare"
        ) {
          const galaxy = Math.floor(body.galaxyEvent.galaxy ?? planet.coords.galaxy);
          if (galaxy >= 1 && galaxy <= 10) {
            const now = Date.now();
            universe.galaxyEvent = {
              type: body.galaxyEvent.type,
              galaxy,
              startsAt: now - 60_000,
              endsAt: now + 24 * 60 * 60 * 1000,
            };
          }
        }
        if (typeof body.colonySlot === "number") {
          const slot = Math.floor(body.colonySlot);
          const coords = { ...planet.coords, slot };
          const taken = Object.values(universe.planets).some(
            (p) =>
              p.kind !== "moon" &&
              p.coords.galaxy === coords.galaxy &&
              p.coords.system === coords.system &&
              p.coords.slot === coords.slot,
          );
          if (!taken && slot >= 1 && slot <= 15 && slot !== planet.coords.slot) {
            const id = `e2e_col_${player.id}_${slot}`;
            const colony = structuredClone(planet);
            colony.id = id;
            colony.name = "Far Holding";
            colony.coords = coords;
            colony.kind = "planet";
            colony.parentPlanetId = null;
            colony.moonId = null;
            colony.buildQueue = [];
            colony.shipQueue = [];
            colony.defenseQueue = [];
            colony.resources = { metal: 0, crystal: 0, deuterium: 0 };
            universe.planets[id] = colony;
            if (!player.planetIds.includes(id)) player.planetIds.push(id);
          }
        }
        if (body.occupyMini) {
          const now = Date.now();
          const miniId = (universe.miniPlanetIds ?? []).find((id) => {
            const candidate = universe.planets[id];
            return Boolean(candidate?.flags?.mini && !candidate.ownerPlayerId);
          });
          const mini = miniId ? universe.planets[miniId] : undefined;
          if (!mini) return c.json({ error: "No free mini planet." }, 500);
          mini.ownerPlayerId = player.id;
          if (!player.planetIds.includes(mini.id)) player.planetIds.push(mini.id);
          mini.resources = { metal: 100_000, crystal: 100_000, deuterium: 20_000 };
          mini.lastTickAt = now;
          if (!universe.occupations) universe.occupations = {};
          universe.occupations[mini.id] = {
            planetId: mini.id,
            occupierPlayerId: player.id,
            mothershipFleetId: `e2e_occ_${mini.id}`,
            startedAt: now,
            endsAt: now + OCCUPATION_DURATION_MS,
          };
          player.activePlanetId = mini.id;
        }
        if (body.occupyNonMini) {
          const occupierId = body.occupierPlayerId;
          if (
            planet.flags?.mini ||
            !occupierId ||
            occupierId === player.id ||
            !universe.players[occupierId]
          ) {
            return c.json({ error: "A distinct occupier and non-mini planet are required." }, 400);
          }
          const now = Date.now();
          if (!universe.occupations) universe.occupations = {};
          universe.occupations[planet.id] = {
            planetId: planet.id,
            occupierPlayerId: occupierId,
            mothershipFleetId: `e2e_occ_${planet.id}`,
            startedAt: now,
            endsAt: now + OCCUPATION_DURATION_MS,
          };
        }
        if (body.inbox) {
          const now = Date.now();
          pushEventLog(player, {
            kind: "fleetReturn",
            title: "Fleet returned to Home",
            body: "A hauler is home.",
            createdAt: now,
          });
          const ships = emptyFleetShips();
          const defenses = emptyDefenses();
          const combatId = `e2e_combat_${player.id}`;
          universe.reports[combatId] = {
            id: combatId,
            at: now,
            missionId: "e2e",
            attackerPlayerId: player.id,
            defenderPlayerId: player.id,
            attackerName: player.name,
            defenderName: player.name,
            targetCoords: planet.coords,
            attackerBefore: ships,
            attackerAfter: ships,
            defenderBefore: ships,
            defenderAfter: ships,
            defensesBefore: defenses,
            defensesAfter: defenses,
            loot: { metal: 0, crystal: 0, deuterium: 0 },
            debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
            outcome: "draw",
            rounds: 1,
            summary: "Drill report",
          };
          const spyId = `e2e_spy_${player.id}`;
          universe.spyReports[spyId] = {
            id: spyId,
            at: now - 1,
            missionId: "e2e",
            spyPlayerId: player.id,
            targetPlayerId: player.id,
            targetName: player.name,
            targetCoords: planet.coords,
            detail: 1,
            resources: { metal: 1, crystal: 0, deuterium: 0 },
            buildings: null,
            ships: null,
            defenses: null,
            research: null,
            summary: "Practice scan",
          };
          if (!universe.expeditionReports) universe.expeditionReports = {};
          const expId = `e2e_exp_${player.id}`;
          universe.expeditionReports[expId] = {
            id: expId,
            at: now - 2,
            missionId: "e2e",
            playerId: player.id,
            targetCoords: planet.coords,
            kind: "nothing",
            cargoGained: { metal: 0, crystal: 0, deuterium: 0 },
            shipsDelta: {},
            summary: "Empty expedition",
          };
        }
        if (body.dismissWhatsNew === true) {
          const dismissed = dismissWhatsNew(universe, player.id);
          if (!dismissed.ok) return c.json({ error: dismissed.error }, 400);
        }
        if (typeof body.scannerMoonLevel === "number" && Number.isFinite(body.scannerMoonLevel)) {
          const level = Math.max(0, Math.floor(body.scannerMoonLevel));
          const parent =
            planet.kind === "moon"
              ? universe.planets[planet.parentPlanetId ?? ""]
              : planet;
          if (!parent || parent.kind === "moon") {
            return c.json({ error: "No planet for a scanner moon." }, 400);
          }
          let moon =
            parent.moonId && universe.planets[parent.moonId]?.kind === "moon"
              ? universe.planets[parent.moonId]
              : undefined;
          if (!moon) {
            const debris = { metal: 5_000_000, crystal: 0, deuterium: 0 };
            for (let i = 0; i < 80 && !moon; i++) {
              const formed = tryFormMoon(
                universe,
                parent,
                debris,
                `e2e_scanner_${player.id}_${i}`,
                Date.now() + i,
              );
              if (formed) moon = formed;
            }
          }
          if (!moon) return c.json({ error: "Could not form a scanner moon." }, 500);
          moon.buildings.sensorArray = level;
          if (level >= 1 && (moon.buildings.lunarBase ?? 0) < 1) {
            moon.buildings.lunarBase = 1;
          }
          universe.planets[moon.id] = moon;
        }
        return c.json(playerView(universe, body.playerId!));
      });
  });

  /**
   * CI / local Playwright only. Raises storage so empire points clear
   * newbie protection without combat ships. Never enabled in production.
   * Checked per request so Workers env applied in fetch is visible.
   */
  app.post("/api/e2e/graduate-newbie", async (c) => {
    if (process.env.ALLOW_E2E_HOOKS !== "1") {
      return c.json({ error: "Not found", path: c.req.path }, 404);
    }
      const body = (await c.req.json().catch(() => ({}))) as {
        playerId?: string;
      };
      if (!body.playerId) {
        return c.json({ error: "playerId required." }, 400);
      }
      return withUniverse((universe) => {
        const player = universe.players[body.playerId!];
        if (!player) return c.json({ error: "Unknown player." }, 404);
        graduateNewbieProtection(universe, player);
        return c.json({
          ok: true,
          points: empirePoints(universe, player),
        });
      }, { playerIds: [body.playerId] });
  });

  return app;
}

export const app = createApp();
