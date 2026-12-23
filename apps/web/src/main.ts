import type {
  BuildingId,
  Coordinates,
  DefenseId,
  FleetShips,
  MissionType,
  PlayerView,
  PublicCombatReport,
  ResearchId,
  ShipId,
} from "@starhold/game";
import { renderApp } from "./ui/render";
import "./ui/styles.css";
import {
  SESSION_KEY,
  clearFlash,
  root,
  schedulePaint,
  session,
  setFlash,
  setPaintImpl,
  stripJoinParams,
} from "./session";
import {
  fetchPublicCombatReport,
  fetchState,
  selectPlanet,
  ApiError,
} from "./api";
import { shouldClearSavedPlayer } from "./auth-resume";
import {
  doBuild,
  doUpsertAllianceMarker,
  doBuildDefense,
  doGalaxyNav,
  doJoin,
  doLaunchFleet,
  doRefresh,
  doResearch,
  doSelectPlanet,
  doUpgrade,
  resumeFromCookie,
  adoptAccountForPlayer,
  scheduleReconnect,
  IDLE_PAUSE_MS,
  POLL_INTERVAL_MS,
  silentRefresh,
  refreshAllianceChatIfOpen,
  refreshAllianceMailIfOpen,
  ensureAllianceRecruitingDirectory,
  ensureAllianceMessagingIfOpen,
  refreshAllianceDirectoryIfExternalOpen,
  refreshMarketIfOpen,
  refreshCommanderMailIfOpen,
  startPolling,
} from "./main-actions";
import { wireJointStrikeForm } from "./main-actions-alliances";
import { ensureDelegatedHandlers } from "./main-handlers";
import { initTelemetry } from "./telemetry";
import { installSoundGestureArm } from "./settings";
import { bindAwayRecapHide, browserVisitStorage, visitStamp } from "./away-recap";
import { startPwa } from "./pwa";
import {
  sharedReportCodeFromSearch,
  sharedCombatReportError,
  sharedCombatReportPage,
} from "./ui/shared-report";
import { accountMenuFromPath } from "./ui/nav";
import {
  ensurePopstateHandler,
  pageFromLocation,
  syncSessionUrl,
} from "./ui/router";
import { peekEmailReset } from "./ui/render-chrome-join";
import { bindBattleReplayPaint } from "./ui/render-fleets-panels";
import { syncCategoryBoards } from "./highscore-categories";

function paint(): void {
  if (session.view) syncCategoryBoards(session.activePage);
  renderApp(
    root,
    {
      view: session.view,
      error: session.error,
      notice: session.notice,
      busy: session.busy,
      joinDraft: session.joinDraft,
      emailDraft: session.emailDraft,
      passwordDraft: session.passwordDraft,
      accountEmail: session.account?.email ?? null,
      claimablePlayerId: session.claimablePlayerId,
      emailReset: peekEmailReset(),
      passwordResetToken: session.passwordResetToken,
      inviteCode: session.inviteCode,
      activePage: session.activePage,
      onEventsRefresh: () => {
        if (session.view) void silentRefresh(session.view.player.id);
      },
    },
    {
      onJoinDraft: (name) => {
        session.joinDraft = name;
      },
      onJoin: (name) => void doJoin(name),
      onUpgrade: (id) => void doUpgrade(id),
      onBuildShip: (id, count) => void doBuild(id, count),
      onBuildDefense: (id, count) => void doBuildDefense(id, count),
      onResearch: (id) => void doResearch(id),
      onSelectPlanet: (id) => void doSelectPlanet(id),
      onGalaxyNav: (dir) => void doGalaxyNav(dir),
      onLaunchFleet: (opts) => void doLaunchFleet(opts),
      onRefresh: () => void doRefresh(),
      onDismissFlash: () => {
        clearFlash();
        schedulePaint();
      },
    },
  );
  ensureDelegatedHandlers();
  ensureAllianceRecruitingDirectory();
  ensureAllianceMessagingIfOpen();
  refreshAllianceDirectoryIfExternalOpen();
  if (session.pendingAcsPrefill && session.activePage === "fleet") {
    const formUp = Boolean(root.querySelector("#fleet-form"));
    if (wireJointStrikeForm(session.pendingAcsPrefill) || formUp) {
      session.pendingAcsPrefill = null;
    }
  }
}

setPaintImpl(paint);
installSoundGestureArm(typeof document === "undefined" ? null : document);

let sharedReportView: PublicCombatReport | null = null;

function paintBattleReplay(): void {
  if (sharedReportView && sharedReportCodeFromSearch(window.location.search)) {
    root.innerHTML = sharedCombatReportPage(sharedReportView);
    return;
  }
  schedulePaint();
}

bindBattleReplayPaint(paintBattleReplay);

async function resumePlayer(
  playerId: string,
  planetParam?: string | null,
): Promise<"ok" | "logout" | "retry"> {
  session.busy = true;
  schedulePaint();
  try {
    session.view = await fetchState(playerId, undefined, undefined, {
      scanners: session.activePage === "galaxy",
    });
    session.galaxySystem = session.view.planet.coords.system;
    session.galaxyGalaxy = null;
    localStorage.setItem(SESSION_KEY, playerId);
    const wantPlanet = planetParam?.trim();
    if (
      wantPlanet &&
      wantPlanet !== session.view.planet.id &&
      session.view.ownedPlanets.some((p) => p.id === wantPlanet)
    ) {
      session.view = await selectPlanet(playerId, wantPlanet);
      session.galaxySystem = session.view.planet.coords.system;
      session.galaxyGalaxy = null;
    }
    syncSessionUrl({ replace: true });
    startPolling(playerId);
    setFlash("notice", `Resumed ${session.view.player.name}.`);
    session.holdJoin = false;
    return "ok";
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 0;
    if (status === 404 || shouldClearSavedPlayer(status)) {
      localStorage.removeItem(SESSION_KEY);
      session.view = null;
      session.holdJoin = false;
      return "logout";
    }
    session.holdJoin = true;
    setFlash("notice", "Reconnecting…");
    scheduleReconnect();
    return "retry";
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

async function boot(): Promise<void> {
  startPwa();
  bindAwayRecapHide(
    document,
    {
      getItem: (key) => browserVisitStorage()?.getItem(key) ?? null,
      setItem: (key, value) => {
        browserVisitStorage()?.setItem(key, value);
      },
    },
    () => session.view?.player.id ?? null,
    () => visitStamp(Date.now(), session.view?.now),
  );
  void initTelemetry();
  ensureDelegatedHandlers();
  ensurePopstateHandler();
  session.activePage = pageFromLocation();
  session.accountMenu = accountMenuFromPath(window.location.pathname);
  const bootParams = new URLSearchParams(window.location.search);
  const inviteParam = bootParams.get("invite")?.trim() ?? "";
  if (inviteParam) session.inviteCode = inviteParam.slice(0, 32);
  const resetParam = bootParams.get("reset")?.trim() ?? "";
  if (resetParam) session.passwordResetToken = resetParam;
  const reportCode = sharedReportCodeFromSearch(window.location.search);
  if (reportCode) {
    root.innerHTML = `<main class="panel" data-testid="shared-combat-report-loading">Loading battle report…</main>`;
    try {
      sharedReportView = await fetchPublicCombatReport(reportCode);
      root.innerHTML = sharedCombatReportPage(sharedReportView);
    } catch (err) {
      root.innerHTML = sharedCombatReportError(
        err instanceof Error ? err.message : "Could not load this battle report.",
      );
    }
    return;
  }
  paint();

  if (session.passwordResetToken) return;

  const params = new URLSearchParams(window.location.search);
  const playerIdParam = params.get("playerId")?.trim();
  const planetParam = params.get("planet")?.trim();
  const commanderParam = params.get("commander")?.trim();
  const authParam = params.get("auth")?.trim();
  const claimParam = params.get("claim")?.trim();

  // Legacy magic-link query params — clear and ignore.
  if (authParam || claimParam) {
    stripAuthParams();
  }

  // Cookie session wins over localStorage when present.
  if (!commanderParam && !playerIdParam) {
    const fromCookie = await resumeFromCookie();
    if (fromCookie === "ready") return;
    if (fromCookie === "account") {
      schedulePaint();
      // Stay on join for name / claim.
      return;
    }
    if (fromCookie === "retry") {
      setFlash("notice", "Reconnecting…");
      schedulePaint();
      scheduleReconnect();
      return;
    }
    if (fromCookie === "logout") {
      setFlash("error", "Signed out.");
      schedulePaint();
      return;
    }
  }

  if (playerIdParam) {
    const outcome = await resumePlayer(playerIdParam, planetParam);
    if (outcome === "ok") {
      stripJoinParams();
      syncSessionUrl({ replace: true });
      await adoptAccountForPlayer(playerIdParam);
      return;
    }
    if (outcome === "retry") return;
    setFlash("error", "Saved session expired — join again.");
    schedulePaint();
  }

  if (commanderParam) {
    session.joinDraft = commanderParam.slice(0, 24);
    schedulePaint();
    await doJoin(session.joinDraft);
    return;
  }

  const saved = localStorage.getItem(SESSION_KEY);
  if (!saved) return;
  session.claimablePlayerId = saved;
  const outcome = await resumePlayer(saved, planetParam);
  if (outcome === "ok") {
    await adoptAccountForPlayer(saved);
  }
  if (outcome === "logout") {
    // Stay on join; session was stale.
  }
}

function stripAuthParams(): void {
  const url = new URL(window.location.href);
  let changed = false;
  for (const key of ["auth", "claim"]) {
    if (url.searchParams.has(key)) {
      url.searchParams.delete(key);
      changed = true;
    }
  }
  if (!changed) return;
  const next = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState({}, "", next || "/");
}


declare global {
  interface Window {
    /** Automation / playtest helpers — join without fighting the text input. */
    starhold?: {
      join: (name: string) => Promise<void>;
      upgrade: (buildingId: BuildingId) => Promise<void>;
      buildShip: (shipId: ShipId, count?: number) => Promise<void>;
      buildDefense: (defenseId: DefenseId, count?: number) => Promise<void>;
      research: (researchId: ResearchId) => Promise<void>;
      selectPlanet: (planetId: string) => Promise<void>;
      launchFleet: (
        targetPlanetId: string,
        mission: MissionType,
        ships: Partial<FleetShips>,
      ) => Promise<void>;
      launch: (opts: {
        mission: MissionType;
        ships: Partial<FleetShips>;
        targetPlanetId?: string;
        targetCoords?: Coordinates;
        asteroidId?: string;
        pirateBaseId?: string;
  alienBaseId?: string;
        cargo?: Partial<import("@starhold/game").Resources>;
      }) => Promise<void>;
      refresh: () => Promise<void>;
      upsertMarker?: (coords: Coordinates, note: string) => Promise<void>;
      poll: () => Promise<void>;
      pollIntervalMs: number;
      idlePauseMs: number;
      getState: () => {
        playerId: string | null;
        name: string | null;
        error: string | null;
        notice: string | null;
        ships: PlayerView["planet"]["ships"] | null;
        buildings: PlayerView["planet"]["buildings"] | null;
        defenses: PlayerView["planet"]["defenses"] | null;
        research: PlayerView["player"]["research"] | null;
        fleets: PlayerView["fleets"] | null;
        reports: PlayerView["reports"] | null;
        spyReports: PlayerView["spyReports"] | null;
        eventLog: PlayerView["player"]["eventLog"] | null;
        galaxy: PlayerView["galaxy"] | null;
        roster: PlayerView["roster"] | null;
      };
    };
  }
}

window.starhold = {
  join: (name) => doJoin(name),
  upgrade: (buildingId) => doUpgrade(buildingId),
  buildShip: (shipId, count = 1) => doBuild(shipId, count),
  buildDefense: (defenseId, count = 1) => doBuildDefense(defenseId, count),
  research: (researchId) => doResearch(researchId),
  selectPlanet: (planetId) => doSelectPlanet(planetId),
  launchFleet: (targetPlanetId, mission, ships) =>
    doLaunchFleet({ targetPlanetId, mission, ships }),
  launch: (opts) => doLaunchFleet(opts),
  refresh: () => doRefresh(),
  upsertMarker: (coords: Coordinates, note: string) => doUpsertAllianceMarker(coords, note),

  poll: async () => {
    if (!session.view) return;
    await silentRefresh(session.view.player.id);
    await refreshAllianceChatIfOpen();
    await refreshAllianceMailIfOpen();
    await refreshMarketIfOpen();
    await refreshCommanderMailIfOpen();
  },
  pollIntervalMs: POLL_INTERVAL_MS,
  idlePauseMs: IDLE_PAUSE_MS,
  getState: () => ({
    playerId: session.view?.player.id ?? null,
    name: session.view?.player.name ?? null,
    error: session.error,
    notice: session.notice,
    ships: session.view?.planet.ships ?? null,
    buildings: session.view?.planet.buildings ?? null,
    defenses: session.view?.planet.defenses ?? null,
    research: session.view?.player.research ?? null,
    fleets: session.view?.fleets ?? null,
    reports: session.view?.reports ?? null,
    spyReports: session.view?.spyReports ?? null,
    eventLog: session.view?.player.eventLog ?? null,
    galaxy: session.view?.galaxy ?? null,
    roster: session.view?.roster ?? null,
  }),
};

void boot();
