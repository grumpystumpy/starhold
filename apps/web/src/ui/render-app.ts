import type { PlayerView } from "@starhold/game";
import {
  forgetSoundBaseline,
  observeViewSounds,
  playQueueFinishChime,
  readSoundEnabled,
  soundGestureArmed,
} from "../settings";
import { readParkedGuestId, schedulePaint, session } from "../session";
import { startCountdownTick } from "./countdown";
import { setLazyPainter } from "./lazy-slots";
import type { NavPage } from "./nav";
import { morphHtml } from "./morph-dom";
import { canPatchShell, patchLiveChrome } from "./patch-chrome";
import {
  closeCommanderDossier,
  syncCommanderDossier,
} from "./commander-dossier";
import { syncVacationBanner, syncWhatsNewPopup } from "./render-shell";
import { applyGalaxySpotlight, closeQuickJump, syncQuickJump } from "./quick-jump";
import { restoreColonyListChrome } from "./colony-list";
import { applyPendingNavAnchor } from "./nav-anchor";
import { applyOnboardingHighlight, resetScrollOnPageChange } from "./onboarding-jump";
import { renderJoin, reconnectScreenHtml } from "./render-chrome";
import { helpPageHtml } from "./render-help";
import {
  fleetDraftWithAcsPrefill,
  salvageFleetForm,
  type FleetDraft,
} from "./render-fleets";
import { creditsColumnHtml, dashboardHtml, livePageColumnHtml } from "./render-dashboard";
import { captureMerchantDraft } from "./shop-merchant";
import type { UiHandlers } from "./render-helpers";
import {
  eventsBannerHtml,
  startEventsCountdown,
  stopEventsCountdown,
  watchFleetLaunches,
} from "./render-events";
import { forgetQueueFinishBaseline, observeQueueFinishes, queueFinishLiveHtml } from "./queue-finish";
import { prefersReducedMotion } from "./reduced-motion";
import { queueFinishChimeAllowed } from "./sound-settings";
import { syncPwaChrome } from "../pwa";

setLazyPainter(schedulePaint);

function finishPwaChrome(): void {
  if (typeof document === "undefined") return;
  syncPwaChrome(document, window);
}

/**
 * Render UI. Interactive actions are handled by event delegation in main.ts
 * so background poll re-renders do not drop click listeners mid-gesture.
 * Poll refreshes patch the shell and the open page in place so focus,
 * scroll position, and typed field values survive.
 */
function syncBackdrop(signedInView: boolean, page: NavPage): void {
  if (typeof document === "undefined") return;
  const bg =
    !signedInView
      ? "join"
      : page === "galaxy" && !session.accountMenu
        ? "galaxy"
        : "";
  if (bg) document.body.dataset.starholdBg = bg;
  else delete document.body.dataset.starholdBg;
}

let previousPage: NavPage | null = null;
let previousMenu: string | null = null;

export function renderApp(
  root: HTMLElement,
  state: {
    view: PlayerView | null;
    error: string | null;
    notice: string | null;
    busy: boolean;
    joinDraft: string;
    emailDraft?: string;
    passwordDraft?: string;
          accountEmail?: string | null;
    claimablePlayerId?: string | null;
    emailReset?: boolean;
    passwordResetToken?: string | null;
    inviteCode?: string | null;
    activePage: NavPage;
    onEventsRefresh: () => void;
  },
  _handlers: UiHandlers,
): void {
  if (session.pendingAccountSwitch) {
    closeCommanderDossier();
    closeQuickJump();
    stopEventsCountdown();
    syncBackdrop(false, state.activePage);
    renderJoin(root, {
      ...state,
      accountEmail: session.account?.email ?? state.accountEmail,
      accountSwitch: {
        accountName: session.pendingAccountSwitch.view.player.name,
        guestName: session.pendingAccountSwitch.guestName,
      },
    });
    finishPwaChrome();
    return;
  }

  if (session.saveProgressOpen && state.view && !session.account) {
    closeCommanderDossier();
    closeQuickJump();
    stopEventsCountdown();
    syncBackdrop(false, state.activePage);
    renderJoin(root, {
      ...state,
      returnToGame: true,
      savingName: state.view.player.name,
      claimablePlayerId: state.claimablePlayerId ?? state.view.player.id,
    });
    finishPwaChrome();
    return;
  }

  if (!state.view) {
    forgetSoundBaseline();
    forgetQueueFinishBaseline();
    closeCommanderDossier();
    closeQuickJump();
    stopEventsCountdown();
    syncBackdrop(false, state.activePage);
    if (session.accountMenu === "credits") {
      root.innerHTML = `<main class="join-sky" data-testid="credits-standalone">${creditsColumnHtml()}</main>`;
      finishPwaChrome();
      return;
    }
    if (session.accountMenu === "help") {
      root.innerHTML = `<main class="join-sky" data-testid="help-standalone">${helpPageHtml()}</main>`;
      finishPwaChrome();
      return;
    }
    if (session.holdJoin) {
      root.innerHTML = reconnectScreenHtml(state);
      finishPwaChrome();
      return;
    }
    renderJoin(root, {
      ...state,
      parkedGuestId: state.accountEmail ? null : readParkedGuestId(),
    });
    finishPwaChrome();
    return;
  }

  syncBackdrop(true, state.activePage);
  captureMerchantDraft(root);

  const fleetDraft = fleetDraftForPage(root, state.activePage);
  watchFleetLaunches(state.view, state.onEventsRefresh);
  observeViewSounds(state.view);
  const finishes = observeQueueFinishes(state.view);
  if (finishes.length > 0 && queueFinishChimeAllowed(readSoundEnabled(), soundGestureArmed())) {
    playQueueFinishChime();
  }
  const finishHtml = queueFinishLiveHtml(finishes, prefersReducedMotion());
  startEventsCountdown(state.view, state.onEventsRefresh);

  if (
    session.accountMenu === "security" &&
    session.account &&
    session.securityFor !== session.account.id
  ) {
    session.securityFor = session.account.id;
    void import("../main-actions-session").then((mod) => mod.loadSecurity());
  }

  const shell = root.querySelector<HTMLElement>('[data-testid="game-shell"]');
  const menu = session.accountMenu ?? "";
  const menuMatches = (shell?.dataset.accountMenu ?? "") === menu;
  const pageColumn = livePageColumnHtml(
    state.view,
    state.busy,
    fleetDraft,
    state.activePage,
  );
  const eventsHtml = session.accountMenu
    ? ""
    : eventsBannerHtml(state.view, Date.now(), state.activePage, state.busy);
  const column = eventsHtml + finishHtml + pageColumn;

  if (menuMatches && canPatchShell(root, state.view, state.activePage)) {
    patchLiveChrome(root, state.view, state);
    syncVacationBanner(root, state.view);
    syncWhatsNewPopup(root, state.view, state.busy);
    const main = root.querySelector<HTMLElement>("#page-main");
    if (main) {
      // Security and Credits stay a full replace. Galaxy uses the same
      // in-place morph as the other pages.
      if (session.accountMenu) main.innerHTML = column;
      else morphHtml(main, column);
    }
    startCountdownTick();
    restoreColonyListChrome(root, state.view);
    syncCommanderDossier(root, state.view);
    syncQuickJump(root, state.view);
    applyGalaxySpotlight(root, state.view, state.activePage);
    applyOnboardingHighlight(root);
    const pageChanged = previousPage !== state.activePage || previousMenu !== menu;
    if (pageChanged) resetScrollOnPageChange();
    applyPendingNavAnchor(root);
    previousPage = state.activePage;
    previousMenu = menu;
    finishPwaChrome();
    return;
  }

  root.innerHTML = dashboardHtml(
    state.view,
    state,
    fleetDraft,
    state.activePage,
  );
  const lead = eventsHtml + finishHtml;
  if (lead) {
    root.querySelector<HTMLElement>("#page-main")?.insertAdjacentHTML("afterbegin", lead);
  }
  startCountdownTick();
  restoreColonyListChrome(root, state.view);
  syncCommanderDossier(root, state.view);
  syncQuickJump(root, state.view);
  applyGalaxySpotlight(root, state.view, state.activePage);
  applyOnboardingHighlight(root);
  const pageChanged = previousPage !== state.activePage || previousMenu !== menu;
  if (pageChanged) resetScrollOnPageChange();
  applyPendingNavAnchor(root);
  previousPage = state.activePage;
  previousMenu = menu;
  finishPwaChrome();
}

export function fleetDraftForPage(
  root: HTMLElement,
  activePage: NavPage,
): FleetDraft | null {
  const salvaged = salvageFleetForm(root);
  const prefill = session.pendingAcsPrefill;
  if (activePage !== "fleet") return salvaged;
  const saveDraft = session.pendingFleetSaveDraft;
  if (saveDraft) {
    session.pendingFleetSaveDraft = null;
    return saveDraft;
  }
  const galaxyDraft = session.pendingGalaxyFleetDraft;
  if (galaxyDraft) {
    session.pendingGalaxyFleetDraft = null;
    return galaxyDraft;
  }
  if (!prefill) return salvaged;
  return fleetDraftWithAcsPrefill(salvaged, prefill);
}
