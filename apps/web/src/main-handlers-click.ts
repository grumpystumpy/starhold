import { setBossBannerExpanded } from "./ui/render-events";
import { toggleEmpireColonyDetail } from "./ui/empire-table";
import {
  clearLogisticsPreview,
  readLogisticsForm,
  setLogisticsMode,
} from "./ui/logistics-panel";
import {
  fortressRelocateDeutCost,
  fortressRelocateLandingWindow,
  MINI_FORTRESS_RELOCATE_ACCURACY,
  type BuildingId,
  type Coordinates,
  type DefenseId,
  type OfficerId,
  type PlayerClassId,
  type ResearchId,
  type ShipId,
} from "@starhold/game";
import { noteSoundGesture, readSoundEnabled, writeSoundEnabled } from "./settings";
import { browserVisitStorage, visitStamp, writeLastVisit } from "./away-recap";
import { fmt } from "./ui/format";
import { setOnboardingPendingTarget } from "./ui/onboarding-jump";
import { paintSoundToggle } from "./ui/sound-settings";
import { handlePushToggle } from "./push-alerts";
import { syncPhoneMore } from "./ui/patch-chrome";
import { closeExactAmounts, repositionOpenExact, toggleExactResource } from "./ui/exact-resources";
import { closePlanetRename, normalizedPlanetName, togglePlanetRename } from "./ui/planet-rename";
import { describeMarketPost, syncResourceMerchant } from "./ui/shop-merchant";
import {
  asMarketResource,
  marketBook,
  marketDraft,
  pledgeDraft,
  setMarketDraft,
  setPledgeDraft,
} from "./ui/market-panel";
import { syncBuildCountReason } from "./ui/render-chrome-rows";
import { setSelectedItemKey } from "./ui/item-select";
import {
  applyColonyListToDom,
  moveOwnedColony,
  setColonySearchQuery,
  setColonySortChoice,
  type ColonySort,
} from "./ui/colony-list";
import { setLevelTableExpanded } from "./ui/building-level-table";
import {
  clearFlash,
  closestActionEl,
  readDefenseCount,
  readShipCount,
  root,
  schedulePaint,
  session,
  setFlash,
} from "./session";
import {
  doActivateOfficer,
  doApplyFleetPreset,
  doBuild,
  doBuildDefense,
  doBuyShopItem,
  doCancelQueue,
  doChangeClass,
  doChooseClass,
  doClaimAllRewards,
  doClaimDaily,
  doClaimDailyChest,
  doClaimGoal,
  doClaimAllianceChallenge,
  doClaimBounty,
  doClaimOnboarding,
  doDismissMidgameBriefing,
  doDismissOnboarding,
  doDismissWhatsNew,
  doGenerateRecoveryCodes,
  doChangePassword,
  doRecover,
  doReorderQueue,
  doRequestEmailReset,
  doConfirmEmailReset,
  doRevokeOtherSessions,
  doCreateAgentKey,
  doRevokeAgentKey,
  doTradeResources,
  doAcceptAllianceNap,
  doCancelAllianceRelation,
  doMerchantTrade,
  doAcceptMarket,
  doCancelMarket,
  doPostMarket,
  refreshMarketIfOpen,
  doCreateAlliance,
  doDeclareAllianceWar,
  doDeleteAllianceIntel,
  doDonateAlliance,
  doBuyAllianceResearch,
  doSurrenderWar,
  doJoinWar,
  doResolveWarJoin,
  doSetWarCapital,
  doOfferAllianceNap,
  doDeleteAllianceMarker,
  doDeleteFleetPreset,
  doDisbandAlliance,
  doGalaxyJump,
  doClaimAnonymous,
  doCopyInvite,
  doInviteAlliance,
  doJoin,
  doJoinAlliance,
  doRequestAllianceJoin,
  doCancelAllianceRequest,
  doApproveAllianceRequest,
  doRejectAllianceRequest,
  doKickAllianceMember,
  doLaunchFleet,
  doLaunchMaxExpeditions,
  doPreviewLogistics,
  doConfirmLogistics,
  doLaunchQuickExpeditions,
  doRecallFleet,
  doLeaveAlliance,
  doPostAllianceChat,
  doSendAllianceMail,
  refreshAllianceChatIfOpen,
  refreshAllianceMailIfOpen,
  doProposeJointStrike,
  doRaiseOfficer,
  doAbandonColony,
  doRenamePlanet,
  doRelocateColony,
  doRelocateFortress,
  doLogin,
  doLogout,
  openSaveProgress,
  backToGuestGame,
  confirmAccountSwitch,
  keepGuestCommander,
  resumeParkedGuest,
  doSignup,
  doResearch,
  doSaveFleetPreset,
  doScanSystem,
  doClaimSeason,
  doSelectPlanet,
  doDeleteOpenTab,
  doDeleteMessageIds,
  doAcceptFriend,
  doCancelFriendRequest,
  doDeclineFriend,
  doDeleteAllianceNotice,
  doDeleteCommanderMail,
  doEditAllianceNotice,
  doFriendTransport,
  doMarkEventsRead,
  doDismissFleetSave,
  doPinAllianceNotice,
  doRemoveFriend,
  doRequestFriend,
  doSendCommanderMail,
  doSetAllianceMemberTitle,
  doSetCommanderBlock,
  doGalaxyFleetAction,
  doGalaxyFleetPreset,
  doGalaxyHarvest,
  doGalaxySpy,
  doRivalFleetAction,
  doSpyAgain,
  ensureBlockedCommanders,
  loadFriendsList,
  doSetVacationMode,
  doOpenFleetSave,
  doSetAllianceJoinMode,
  doSetAllianceRecruiting,
  doSetAllianceClass,
  doSetAllianceRole,
  doSetSeasonSkin,
  doSetSeasonTitle,
  doShareAllianceIntel,
  doUpsertAllianceMarker,
  fleetStrikeTarget,
  doUnlockSkill,
  doUpgrade,
  doStartSalvageRepair,
  doBurnWreck,
} from "./main-actions";
import { parseFleetCoords, parseGalaxyCoords } from "./galaxy-coords";
import {
  browserQuickShipStorage,
  clearQuickExpeditionShipTypes,
  quickExpeditionPickerOpen,
  selectAllQuickExpeditionShipTypes,
  setQuickExpeditionPickerOpen,
  toggleQuickExpeditionShipType,
} from "./quick-expedition-ships";
import { fleetTargetValueForCoords } from "./ui/render-fleets-composer";
import {
  browserFavoriteStorage,
  labelGalaxyFavorite,
  parseFavoriteId,
  removeGalaxyFavorite,
  toggleGalaxyFavorite,
  jumpTargetFromFavoriteId,
} from "./galaxy-favorites";
import {
  browserCommanderNotesStorage,
  saveCommanderNote,
} from "./commander-notes";
import { saveGalaxyView } from "./galaxy-view";
import { saveResearchView } from "./research-view";
import {
  closeGalaxyActionSheet,
  galaxyActionSheet,
  toggleGalaxyMiniSheet,
  toggleGalaxySlotSheet,
} from "./ui/galaxy-action-sheet";
import {
  pressBuildMax,
  pressCargoFill,
  pressCargoMax,
  pressFleetAll,
  pressFleetMax,
} from "./ui/max-controls";
import {
  closeGalaxyPinNote,
  galaxyPinNoteDraft,
  rememberGalaxyPinNote,
  toggleGalaxyPinNote,
  toggleGalaxyPinPopover,
} from "./ui/galaxy-pins";
import {
  closeCommanderDossier,
  commanderDossierOpenId,
  openCommanderDossier,
} from "./ui/commander-dossier";
import { isHighscoreTab, setHighscoreTab } from "./ui/render-pages";
import { applyPendingNavAnchor, setPendingNavAnchor } from "./ui/nav-anchor";
import {
  closeReportWindow,
  currentOpenReport,
  currentMessageSub,
  isInboxFilter,
  isReportCategory,
  isReportSortKey,
  openReportWindow,
  setConfirmDelete,
  setInboxFilter,
  setMessagePage,
  setMessageSection,
  selectMessageSub,
  setReportCategory,
  toggleCompareSpy,
  toggleMessageStar,
  toggleReportSort,
  setMailReplyTo,
  setMessagesTab,
} from "./ui/render-messages";
import { isMessageSection, isMessageSub } from "./ui/message-board";
import {
  notifyBattleReplayPaint,
  pauseBattleReplay,
  playBattleReplay,
  restartBattleReplay,
  setBattleReplayRound,
  toggleBattleReplay,
} from "./ui/render-fleets-panels";
import { readFleetForm } from "./main-fleet-form";
import { napAttackDecision, napAttackWarning } from "./ui/nap-attack";
import {
  fleetDraftAfterBack,
  fleetDraftAfterNext,
  rememberFleetDraft,
  salvageFleetForm,
} from "./ui/render-fleets-draft";
import {
  isAllianceMsgView,
  isAllianceTab,
  resolveNavPage,
} from "./ui/nav";
import {
  closeAccountMenu,
  navigateAllianceMsg,
  navigateAllianceTab,
  navigateShopTab,
  navigateTo,
  openCredits,
  openSecurity,
  setBeforeNavigate,
} from "./ui/router";
import { battleShareClipboard } from "./ui/shared-report";
import { handleAppKeyboardShortcut } from "./keyboard-shortcuts";
import { onResearchPayFromChange } from "./ui/research-pay";
import {
  applyGalaxySpotlight,
  clearGalaxySpotlight,
  closeQuickJump,
  openQuickJumpPhone,
  quickJumpActive,
  quickJumpHitAt,
  quickJumpListOpen,
  quickJumpPhoneOpen,
  quickJumpQuery,
  quickJumpResults,
  reduceQuickJumpKey,
  setGalaxySpotlight,
  setQuickJumpKeyState,
  setQuickJumpQuery,
  sourcesFromView,
  syncQuickJump,
  type QuickJumpHit,
} from "./ui/quick-jump";

function parseGalaxyFleetCoords(raw: string | null): Coordinates | null {
  const parts = raw?.split(":").map(Number);
  if (
    !parts ||
    parts.length !== 3 ||
    !parts.every((part) => Number.isInteger(part) && part > 0)
  ) {
    return null;
  }
  return { galaxy: parts[0]!, system: parts[1]!, slot: parts[2]! };
}

export async function submitGalaxyJump(raw: string): Promise<void> {
  const currentGalaxy = session.galaxyGalaxy ?? session.view?.galaxy.galaxy ?? 1;
  const parsed = parseGalaxyCoords(raw, currentGalaxy);
  if ("error" in parsed) {
    setFlash("error", parsed.error);
    schedulePaint();
    return;
  }
  if (
    session.view?.galaxy.galaxy === parsed.galaxy &&
    session.view.galaxy.system === parsed.system
  ) {
    return;
  }
  await doGalaxyJump(parsed.galaxy, parsed.system);
}

export async function jumpToGalaxyFavorite(raw: string | null): Promise<void> {
  const target = jumpTargetFromFavoriteId(raw);
  if (!target) return;
  await doGalaxyJump(target.galaxy, target.system);
}

export async function submitGalaxyPin(slot: number): Promise<void> {
  const galaxy = session.view?.galaxy;
  if (!galaxy || !Number.isInteger(slot) || slot < 1) return;
  const fromDom = root.querySelector<HTMLInputElement>(
    `[data-galaxy-pin-note="${slot}"]`,
  )?.value;
  const note = fromDom ?? galaxyPinNoteDraft(slot) ?? "";
  closeGalaxyPinNote(slot);
  await doUpsertAllianceMarker(
    { galaxy: galaxy.galaxy, system: galaxy.system, slot },
    note,
  );
}

function focusGalaxyTestId(testId: string | null): void {
  if (!testId || !/^[\w.:-]+$/.test(testId)) return;
  root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.focus();
}

function focusOpenGalaxySheet(): void {
  root
    .querySelector<HTMLElement>(
      ".galaxy-action-sheet:not([hidden]) .galaxy-action-sheet-close",
    )
    ?.focus();
}

function trapGalaxySheetTab(ev: KeyboardEvent): boolean {
  if (ev.key !== "Tab" || !galaxyActionSheet()) return false;
  const sheet = root.querySelector<HTMLElement>(".galaxy-action-sheet:not([hidden])");
  if (!sheet) return false;
  const focusable = [
    ...sheet.querySelectorAll<HTMLElement>(
      "button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href]",
    ),
  ];
  if (focusable.length === 0) return false;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (!first || !last) return false;
  const active = document.activeElement;
  const inside = active instanceof Node && sheet.contains(active);
  if (ev.shiftKey && (active === first || !inside)) {
    ev.preventDefault();
    last.focus();
    return true;
  }
  if (!ev.shiftKey && (active === last || !inside)) {
    ev.preventDefault();
    first.focus();
    return true;
  }
  return false;
}

export function onShellKeydown(ev: { key: string; preventDefault(): void }): void {
  if (ev.key !== "Escape") return;
  if (currentOpenReport()) {
    ev.preventDefault();
    closeReportWindow();
    schedulePaint();
    return;
  }
  if (commanderDossierOpenId()) {
    ev.preventDefault();
    closeCommanderDossier();
    schedulePaint();
    return;
  }
  if (closePlanetRename(root, true)) {
    ev.preventDefault();
    return;
  }
  if (closeExactAmounts(root)) {
    ev.preventDefault();
    return;
  }
  if (galaxyActionSheet()) {
    ev.preventDefault();
    const back = closeGalaxyActionSheet();
    schedulePaint();
    focusGalaxyTestId(back);
    return;
  }
  if (!session.phoneMoreOpen) return;
  ev.preventDefault();
  session.phoneMoreOpen = false;
  syncPhoneMore(root);
  schedulePaint();
}

/** Close the phone More sheet. Returns whether it was open. */
export function dismissPhoneMore(): boolean {
  if (!session.phoneMoreOpen) return false;
  session.phoneMoreOpen = false;
  syncPhoneMore(root);
  return true;
}

export function togglePhoneMore(): void {
  session.phoneMoreOpen = !session.phoneMoreOpen;
  syncPhoneMore(root);
}

function handleAllianceTabKey(ev: KeyboardEvent): boolean {
  if (
    ev.key !== "ArrowRight" &&
    ev.key !== "ArrowLeft" &&
    ev.key !== "Home" &&
    ev.key !== "End"
  ) {
    return false;
  }
  const target = ev.target;
  if (!(target instanceof Element)) return false;
  const tab = target.closest<HTMLElement>("[data-alliance-tab], [data-alliance-msg]");
  if (!tab) return false;
  const list = tab.closest("[role='tablist']");
  if (!list) return false;
  const tabs = [...list.querySelectorAll<HTMLElement>("[role='tab']")];
  const index = tabs.indexOf(tab);
  if (index < 0) return false;
  let next = index;
  if (ev.key === "ArrowRight") next = (index + 1) % tabs.length;
  else if (ev.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
  else if (ev.key === "Home") next = 0;
  else next = tabs.length - 1;
  const chosen = tabs[next];
  if (!chosen) return false;
  ev.preventDefault();
  chosen.focus();
  const allianceTab = chosen.getAttribute("data-alliance-tab");
  if (isAllianceTab(allianceTab)) {
    navigateAllianceTab(allianceTab);
    if (allianceTab === "messaging") {
      void refreshAllianceChatIfOpen();
      void refreshAllianceMailIfOpen();
    }
    return true;
  }
  const msg = chosen.getAttribute("data-alliance-msg");
  if (isAllianceMsgView(msg)) {
    navigateAllianceMsg(msg);
    if (msg === "internal") void refreshAllianceChatIfOpen();
    if (msg === "external") void refreshAllianceMailIfOpen();
  }
  return true;
}

const ALLIANCE_DONATE_RESOURCES = ["metal", "crystal", "deuterium"] as const;
export type AllianceDonateResource = (typeof ALLIANCE_DONATE_RESOURCES)[number];

export function pressAllianceDonateMax(resource: AllianceDonateResource): void {
  if (session.busy || !session.view) return;
  const form = root.querySelector<HTMLFormElement>("#alliance-donate-form");
  if (!form) return;
  const select = form.querySelector<HTMLSelectElement>(
    '[name="alliance-donate-planet"]',
  );
  const input = form.querySelector<HTMLInputElement>(
    `[name="alliance-donate-${resource}"]`,
  );
  if (!select || !input || select.disabled || input.disabled) return;
  const planet = session.view.ownedPlanets?.find((row) => row.id === select.value);
  const raw = Number(planet?.resources?.[resource] ?? 0);
  input.value = String(Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0);
}

async function runQuickJump(hit: QuickJumpHit): Promise<void> {
  closeQuickJump();
  syncQuickJump(root, session.view);
  if (hit.kind === "page") {
    clearGalaxySpotlight();
    navigateTo(hit.page);
    return;
  }
  if (hit.kind === "commander" && hit.playerId) {
    clearGalaxySpotlight();
    openCommanderDossier(hit.playerId);
    schedulePaint();
    return;
  }
  session.galaxyGalaxy = hit.galaxy;
  session.galaxySystem = hit.system;
  if (hit.slot) setGalaxySpotlight({ galaxy: hit.galaxy, system: hit.system, slot: hit.slot });
  else clearGalaxySpotlight();
  navigateTo("galaxy");
  await doGalaxyJump(hit.galaxy, hit.system);
  applyGalaxySpotlight(root, session.view, session.activePage);
}

function handleQuickJumpKey(ev: KeyboardEvent): boolean {
  const target = ev.target;
  if (!(target instanceof Element) || !target.closest("[data-quick-jump-root]")) return false;
  const inInput = target instanceof HTMLInputElement && target.dataset.testid === "quick-jump";
  const model = quickJumpResults(quickJumpQuery(), sourcesFromView(session.view));
  const next = reduceQuickJumpKey(ev.key, {
    listOpen: quickJumpListOpen(),
    phoneOpen: quickJumpPhoneOpen(),
    active: quickJumpActive(),
    count: model.ranked.length,
    inInput,
  });
  if (!next.handled) return false;
  ev.preventDefault();
  setQuickJumpKeyState({
    listOpen: next.listOpen,
    phoneOpen: next.phoneOpen,
    active: next.active,
  });
  const hit = next.activateIndex >= 0 ? model.ranked[next.activateIndex] ?? null : null;
  syncQuickJump(root, session.view);
  if (hit) void runQuickJump(hit);
  return true;
}

function loadCombatSim() {
  return import("./ui/render-combat-sim");
}

export function bindClickHandlers(): void {
  setBeforeNavigate(() => {
    closeQuickJump();
    syncQuickJump(root, session.view);
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      const levelMore = ev.target instanceof Element ? ev.target.closest("[data-level-table-more]") : null;
      if (levelMore && (ev.key === "Enter" || ev.key === " ")) {
        ev.preventDefault();
        const id = levelMore.getAttribute("data-level-table-more");
        if (id) setLevelTableExpanded(id, true);
        schedulePaint();
        return;
      }
      const tile = ev.target instanceof Element ? ev.target.closest("[data-select-item]") : null;
      if (tile && ev.target === tile) {
        ev.preventDefault();
        setSelectedItemKey(tile.getAttribute("data-select-item"));
        schedulePaint();
        return;
      }
      const res = closestActionEl(ev.target, "[data-res-exact]");
      if (res && ev.target === res) {
        ev.preventDefault();
        toggleExactResource(root, res);
        return;
      }
    }
    if (handleQuickJumpKey(ev)) return;
    if (trapGalaxySheetTab(ev)) return;
    if (handleAllianceTabKey(ev)) return;
    onShellKeydown(ev);
    handleAppKeyboardShortcut(ev);
  });

  if (typeof window.addEventListener === "function") {
    const followExact = () => repositionOpenExact(root);
    window.addEventListener("scroll", followExact, true);
    window.addEventListener("resize", followExact);
  }

  const onMarketField = (ev: Event) => {
    const target = ev.target;
    if (!(target instanceof Element)) return;
    const pledgeField = target.closest("[data-pledge-field]");
    if (pledgeField) {
      const form = pledgeField.closest("form");
      const view = session.view;
      if (!form || !view) return;
      const readPledge = (name: string) =>
        form.querySelector<HTMLInputElement | HTMLSelectElement>(
          `[data-pledge-field="${name}"]`,
        )?.value ?? "";
      setPledgeDraft({
        offerResource: asMarketResource(readPledge("offerResource")),
        requestResource: asMarketResource(readPledge("requestResource")),
        offerAmount: Number(readPledge("offerAmount")),
        requestAmount: Number(readPledge("requestAmount")),
      });
      const described = describeMarketPost(view, marketBook(), pledgeDraft(), session.busy);
      const preview = form.querySelector("[data-testid='market-pledge-preview']");
      if (preview) {
        preview.textContent = described.preview.replace("Buyer receives", "Filler receives");
      }
      const button = form.querySelector<HTMLButtonElement>("[data-testid='market-pledge-post']");
      if (button) button.disabled = described.reason != null;
      return;
    }
    if (!target.closest("[data-market-field]")) return;
    const form = target.closest("form");
    const view = session.view;
    if (!form || !view) return;
    const read = (name: string) =>
      form.querySelector<HTMLInputElement | HTMLSelectElement>(
        `[data-market-field="${name}"]`,
      )?.value ?? "";
    setMarketDraft({
      offerResource: asMarketResource(read("offerResource")),
      requestResource: asMarketResource(read("requestResource")),
      offerAmount: Number(read("offerAmount")),
      requestAmount: Number(read("requestAmount")),
    });
    const described = describeMarketPost(view, marketBook(), marketDraft(), session.busy);
    const preview = form.querySelector("[data-testid='market-post-preview']");
    if (preview) preview.textContent = described.preview;
    const button = form.querySelector<HTMLButtonElement>("[data-testid='market-post']");
    if (button) button.disabled = described.reason != null;
    let reason = form.querySelector("[data-testid='market-post-reason']");
    if (described.reason) {
      if (!reason) {
        reason = document.createElement("span");
        reason.className = "market-reason";
        reason.setAttribute("data-testid", "market-post-reason");
        button?.insertAdjacentElement("afterend", reason);
      }
      reason.textContent = described.reason;
    } else {
      reason?.remove();
    }
  };
  root.addEventListener("input", onMarketField);
  root.addEventListener("change", onMarketField);
  root.addEventListener("input", (ev) => {
    const target = ev.target;
    if (!(target instanceof HTMLInputElement) || target.id !== "quick-jump") return;
    setQuickJumpQuery(target.value);
    syncQuickJump(root, session.view);
  });
  root.addEventListener(
    "click",
    (ev) => {
      if (Date.now() < session.suppressClickUntil) {
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }

      const target = ev.target;
      if (!(target instanceof Element)) return;

      const selectTile = closestActionEl(target, "[data-select-item]");
      if (
        selectTile &&
        !closestActionEl(
          target,
          "[data-upgrade], [data-ship], [data-defense], [data-research], [data-ship-max], [data-defense-max]",
        )
      ) {
        ev.preventDefault();
        setSelectedItemKey(selectTile.getAttribute("data-select-item"));
        schedulePaint();
        return;
      }

      const onTip = Boolean(closestActionEl(target, "[data-tip]"));
      const exactHost = closestActionEl(target, "[data-res-exact]");
      if (exactHost && !onTip) {
        ev.preventDefault();
        toggleExactResource(root, exactHost);
        return;
      }
      closeExactAmounts(root);

      const pencil = closestActionEl(target, '[data-testid="planet-rename-pencil"]');
      if (pencil instanceof HTMLButtonElement && !pencil.disabled) {
        ev.preventDefault();
        togglePlanetRename(root);
        return;
      }

      const jumpToggle = closestActionEl(target, "[data-quick-jump-toggle]");
      if (jumpToggle) {
        ev.preventDefault();
        if (quickJumpPhoneOpen()) closeQuickJump();
        else openQuickJumpPhone();
        if (session.phoneMoreOpen) {
          session.phoneMoreOpen = false;
          syncPhoneMore(root);
        }
        syncQuickJump(root, session.view, { focus: quickJumpPhoneOpen() });
        return;
      }

      const jumpOption = closestActionEl(target, "[data-quick-jump-index]");
      if (jumpOption) {
        ev.preventDefault();
        const raw = jumpOption.getAttribute("data-quick-jump-index");
        const index = raw == null ? Number.NaN : Number(raw);
        const hit = Number.isInteger(index) ? quickJumpHitAt(index) : null;
        if (hit) void runQuickJump(hit);
        return;
      }

      if (
        (quickJumpListOpen() || quickJumpPhoneOpen()) &&
        !closestActionEl(target, "[data-quick-jump-root]")
      ) {
        closeQuickJump();
        syncQuickJump(root, session.view);
      }

      const bossToggle = closestActionEl(target, "[data-boss-banner-toggle]");
      if (bossToggle) {
        ev.preventDefault();
        const card = bossToggle.closest("[data-testid='pirate-boss-event-card']");
        const details = card?.querySelector(".pirate-boss-details") as HTMLElement | null;
        const expanded = bossToggle.getAttribute("aria-expanded") === "true";
        const next = !expanded;
        bossToggle.setAttribute("aria-expanded", next ? "true" : "false");
        const text = bossToggle.textContent ?? "";
        bossToggle.textContent = text.replace(/[▾▴]\s*$/, next ? "▴" : "▾");
        if (details) details.hidden = !next;
        card?.classList.toggle("is-expanded", next);
        setBossBannerExpanded(next);
        return;
      }
      const donateMax = closestActionEl(
        target,
        "[data-testid^='alliance-donate-max-']",
      );
      if (donateMax) {
        ev.preventDefault();
        const resource = (donateMax.getAttribute("data-testid") ?? "").slice(
          "alliance-donate-max-".length,
        );
        if (
          resource === "metal" ||
          resource === "crystal" ||
          resource === "deuterium"
        ) {
          pressAllianceDonateMax(resource);
        }
        return;
      }

      const soundToggle = closestActionEl(target, "[data-sound-toggle]");
      if (soundToggle) {
        ev.preventDefault();
        writeSoundEnabled(!readSoundEnabled());
        noteSoundGesture();
        const enabled = readSoundEnabled();
        root.querySelectorAll<HTMLElement>("[data-sound-toggle]").forEach((button) => {
          paintSoundToggle(button, enabled);
        });
        return;
      }

      const pushToggle = closestActionEl(target, "[data-push-toggle]");
      if (pushToggle) {
        ev.preventDefault();
        void handlePushToggle(root);
        return;
      }

      if (readSoundEnabled()) noteSoundGesture();

      const copyInvite = closestActionEl(target, "[data-copy-invite]");
      if (copyInvite) {
        ev.preventDefault();
        void doCopyInvite();
        return;
      }

      const abandonOpen = closestActionEl(target, "[data-abandon-colony='open']");
      if (abandonOpen instanceof HTMLButtonElement && !abandonOpen.disabled) {
        ev.preventDefault();
        const dialog = abandonOpen.parentElement?.querySelector("dialog");
        if (dialog instanceof HTMLDialogElement && !dialog.open) dialog.showModal();
        return;
      }

      const abandonCancel = closestActionEl(target, "[data-abandon-colony='cancel']");
      if (abandonCancel) {
        ev.preventDefault();
        const dialog = abandonCancel.closest("dialog");
        if (dialog instanceof HTMLDialogElement) dialog.close();
        return;
      }

      const openCommander = closestActionEl(target, "[data-open-commander]");
      if (openCommander) {
        ev.preventDefault();
        const id = openCommander.getAttribute("data-open-commander");
        if (id) {
          openCommanderDossier(id);
          ensureBlockedCommanders();
          schedulePaint();
        }
        return;
      }

      if (closestActionEl(target, "[data-close-commander-dossier]")) {
        ev.preventDefault();
        closeCommanderDossier();
        schedulePaint();
        return;
      }

      const dossierBackdrop = closestActionEl(
        target,
        "[data-commander-dossier-backdrop]",
      );
      if (dossierBackdrop && target === dossierBackdrop) {
        ev.preventDefault();
        closeCommanderDossier();
        schedulePaint();
        return;
      }

      const shopTab = closestActionEl(target, "[data-shop-tab]");
      if (shopTab) {
        ev.preventDefault();
        const tab = shopTab.getAttribute("data-shop-tab");
        if (tab === "resources" || tab === "officers" || tab === "skills" || tab === "market") {
          navigateShopTab(tab);
          if (tab === "market") void refreshMarketIfOpen();
        }
        return;
      }

      const allianceTab = closestActionEl(target, "[data-alliance-tab]");
      if (allianceTab) {
        ev.preventDefault();
        const tab = allianceTab.getAttribute("data-alliance-tab");
        if (isAllianceTab(tab)) {
          navigateAllianceTab(tab);
          if (tab === "messaging") {
            void refreshAllianceChatIfOpen();
            void refreshAllianceMailIfOpen();
          }
        }
        return;
      }

      const allianceMsg = closestActionEl(target, "[data-alliance-msg]");
      if (allianceMsg) {
        ev.preventDefault();
        const view = allianceMsg.getAttribute("data-alliance-msg");
        if (isAllianceMsgView(view)) {
          navigateAllianceMsg(view);
          if (view === "internal") void refreshAllianceChatIfOpen();
          if (view === "external") void refreshAllianceMailIfOpen();
        }
        return;
      }

      const buyShopItemBtn = closestActionEl(target, "[data-buy-shop-item]");
      if (buyShopItemBtn) {
        ev.preventDefault();
        const itemId = buyShopItemBtn.getAttribute("data-buy-shop-item");
        if (itemId) {
          const targetSelect = buyShopItemBtn
            .closest(".shop-item-card")
            ?.querySelector<HTMLSelectElement>(".shop-item-target");
          const targetPlanetId = targetSelect?.value || undefined;
          void doBuyShopItem(itemId, targetPlanetId);
        }
        return;
      }

      const resourceTrade = closestActionEl(target, "[data-trade-resources]");
      if (resourceTrade) {
        ev.preventDefault();
        const direction = resourceTrade.getAttribute("data-trade-resources");
        if (direction === "buy" || direction === "sell") {
          void doTradeResources(direction);
        }
        return;
      }

      const merchantTrade = closestActionEl(target, "[data-merchant-trade]");
      if (merchantTrade) {
        ev.preventDefault();
        syncResourceMerchant(root);
        if (
          merchantTrade instanceof HTMLButtonElement &&
          merchantTrade.disabled
        ) {
          return;
        }
        const section = merchantTrade.closest("[data-testid='resource-merchant']");
        const give = section?.querySelector<HTMLSelectElement>("[data-merchant-give]")?.value;
        const get = section?.querySelector<HTMLSelectElement>("[data-merchant-get]")?.value;
        const raw = section?.querySelector<HTMLInputElement>("[data-merchant-amount]")?.value ?? "";
        const amount = /^[0-9]+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN;
        if (
          (give === "metal" || give === "crystal" || give === "deuterium") &&
          (get === "metal" || get === "crystal" || get === "deuterium") &&
          Number.isSafeInteger(amount)
        ) {
          void doMerchantTrade(give, get, amount);
        }
        return;
      }

      const marketPost = closestActionEl(target, "[data-market-post]");
      if (marketPost) {
        ev.preventDefault();
        const form = marketPost.closest("form");
        const read = (name: string) =>
          form?.querySelector<HTMLInputElement | HTMLSelectElement>(
            `[data-market-field="${name}"]`,
          )?.value ?? "";
        void doPostMarket({
          offerResource: read("offerResource"),
          offerAmount: Number(read("offerAmount")),
          requestResource: read("requestResource"),
          requestAmount: Number(read("requestAmount")),
        });
        return;
      }

      const marketPledge = closestActionEl(target, "[data-market-pledge]");
      if (marketPledge) {
        ev.preventDefault();
        const form = marketPledge.closest("form");
        const read = (name: string) =>
          form?.querySelector<HTMLInputElement | HTMLSelectElement>(
            `[data-pledge-field="${name}"]`,
          )?.value ?? "";
        void doPostMarket({
          offerResource: read("offerResource"),
          offerAmount: Number(read("offerAmount")),
          requestResource: read("requestResource"),
          requestAmount: Number(read("requestAmount")),
          kind: "pledge",
        });
        return;
      }

      const marketAccept = closestActionEl(target, "[data-market-accept]");
      if (marketAccept) {
        ev.preventDefault();
        const offerId = marketAccept.getAttribute("data-market-accept");
        if (offerId) void doAcceptMarket(offerId);
        return;
      }

      const marketCancel = closestActionEl(target, "[data-market-cancel]");
      if (marketCancel) {
        ev.preventDefault();
        const offerId = marketCancel.getAttribute("data-market-cancel");
        if (offerId) void doCancelMarket(offerId);
        return;
      }

      if (closestActionEl(target, "[data-dismiss-flash]")) {
        clearFlash();
        schedulePaint();
        return;
      }

      const awayDismiss = closestActionEl(target, "[data-away-recap-dismiss]");
      if (awayDismiss) {
        ev.preventDefault();
        const playerId = session.view?.player.id;
        const storage = browserVisitStorage();
        if (playerId && storage) {
          writeLastVisit(
            storage,
            playerId,
            visitStamp(Date.now(), session.view?.now),
          );
        }
        // The page morph keeps a focused control. Blur and drop the card
        // so dismiss hides it before the deferred paint.
        awayDismiss.closest("[data-testid='away-recap']")?.remove();
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        schedulePaint();
        return;
      }

      if (closestActionEl(target, "[data-claim-anonymous]")) {
        ev.preventDefault();
        void doClaimAnonymous();
        return;
      }

      const sectionBtn = closestActionEl(target, "button[data-message-section]");
      if (sectionBtn) {
        ev.preventDefault();
        const raw = sectionBtn.getAttribute("data-message-section");
        if (raw && isMessageSection(raw)) {
          setMessageSection(raw);
          schedulePaint();
          if (currentMessageSub() === "mail") ensureBlockedCommanders();
          if (currentMessageSub() === "friends") void loadFriendsList();
        }
        return;
      }

      const subBtn = closestActionEl(target, "button[data-message-sub]");
      if (subBtn) {
        ev.preventDefault();
        const raw = subBtn.getAttribute("data-message-sub");
        if (raw && isMessageSub(raw)) {
          selectMessageSub(raw);
          schedulePaint();
          if (raw === "friends") void loadFriendsList();
          if (raw === "mail") ensureBlockedCommanders();
        }
        return;
      }

      const pageBtn = closestActionEl(target, "button[data-message-page]");
      if (pageBtn) {
        ev.preventDefault();
        const raw = Number(pageBtn.getAttribute("data-message-page"));
        if (Number.isFinite(raw)) {
          setMessagePage(raw);
          schedulePaint();
        }
        return;
      }

      const starBtn = closestActionEl(target, "button[data-message-star]");
      if (starBtn) {
        ev.preventDefault();
        const id = starBtn.getAttribute("data-message-star");
        const playerId = session.view?.player.id;
        if (id && playerId) {
          toggleMessageStar(playerId, id);
          schedulePaint();
        }
        return;
      }

      const deleteOne = closestActionEl(target, "button[data-message-delete]");
      if (deleteOne) {
        ev.preventDefault();
        const raw = deleteOne.getAttribute("data-message-delete") ?? "";
        const id = raw.includes(":") ? raw.slice(raw.indexOf(":") + 1) : raw;
        if (id) void doDeleteMessageIds([id]);
        return;
      }

      const filterBtn = closestActionEl(target, "button[data-inbox-filter]");
      if (filterBtn) {
        ev.preventDefault();
        const raw = filterBtn.getAttribute("data-inbox-filter");
        if (isInboxFilter(raw)) {
          setInboxFilter(raw);
          if (raw === "all") setReportCategory("all");
          else if (raw === "combat") setReportCategory("combat");
          else if (raw === "spy") setReportCategory("espionage");
          else if (raw === "alerts") setReportCategory("all");
          schedulePaint();
        }
        return;
      }

      const reportTab = closestActionEl(target, "button[data-report-category]");
      if (reportTab) {
        ev.preventDefault();
        const raw = reportTab.getAttribute("data-report-category");
        if (isReportCategory(raw)) {
          setReportCategory(raw);
          if (raw === "all") setInboxFilter("all");
          else if (raw === "combat") setInboxFilter("combat");
          else if (raw === "espionage") setInboxFilter("spy");
          else setInboxFilter("all");
          schedulePaint();
        }
        return;
      }

      const researchViewBtn = closestActionEl(target, "[data-research-view]");
      if (researchViewBtn) {
        ev.preventDefault();
        const mode = researchViewBtn.getAttribute("data-research-view");
        if (mode === "list" || mode === "tree") {
          saveResearchView(browserFavoriteStorage(), mode);
          schedulePaint();
        }
        return;
      }

      const reportSort = closestActionEl(target, "button[data-report-sort]");
      if (reportSort) {
        ev.preventDefault();
        const raw = reportSort.getAttribute("data-report-sort");
        if (isReportSortKey(raw)) {
          toggleReportSort(raw);
          schedulePaint();
        }
        return;
      }

      const messagesTab = closestActionEl(target, "button[data-messages-tab]");
      if (messagesTab) {
        ev.preventDefault();
        const tab = messagesTab.getAttribute("data-messages-tab");
        if (tab === "inbox" || tab === "mail" || tab === "rivals" || tab === "friends") {
          setMessagesTab(tab);
          schedulePaint();
          if (tab === "friends") void loadFriendsList();
          if (tab === "mail") ensureBlockedCommanders();
        }
        return;
      }

      const mailReply = closestActionEl(target, "[data-mail-reply]");
      if (mailReply) {
        ev.preventDefault();
        const name = mailReply.getAttribute("data-mail-reply") ?? "";
        setMailReplyTo(name);
        schedulePaint();
        return;
      }

      const mailDelete = closestActionEl(target, "[data-mail-delete]");
      if (mailDelete) {
        ev.preventDefault();
        const mailId = mailDelete.getAttribute("data-mail-delete");
        if (mailId) void doDeleteCommanderMail(mailId);
        return;
      }

      const mailSend = closestActionEl(target, "[data-mail-send]");
      if (mailSend) {
        ev.preventDefault();
        const to = root.querySelector<HTMLInputElement>("[data-mail-to]")?.value ?? "";
        const body = root.querySelector<HTMLTextAreaElement>("[data-mail-body]")?.value ?? "";
        void doSendCommanderMail(to, body);
        return;
      }

      const openFriends = closestActionEl(target, "[data-open-friends]");
      if (openFriends) {
        ev.preventDefault();
        closeCommanderDossier();
        setMessagesTab("friends");
        navigateTo("messages");
        void loadFriendsList();
        return;
      }

      const friendRequest = closestActionEl(target, "[data-friend-request], [data-friend-request-name]");
      if (friendRequest && !friendRequest.hasAttribute("data-friend-name")) {
        ev.preventDefault();
        const named = friendRequest.getAttribute("data-friend-request-name");
        const typed = root.querySelector<HTMLInputElement>("[data-friend-name]")?.value ?? "";
        const name = named || typed;
        if (name) void doRequestFriend(name);
        return;
      }

      const friendAccept = closestActionEl(target, "[data-friend-accept]");
      if (friendAccept) {
        ev.preventDefault();
        const id = friendAccept.getAttribute("data-friend-accept");
        if (id) void doAcceptFriend(id);
        return;
      }

      const friendDecline = closestActionEl(target, "[data-friend-decline]");
      if (friendDecline) {
        ev.preventDefault();
        const id = friendDecline.getAttribute("data-friend-decline");
        if (id) void doDeclineFriend(id);
        return;
      }

      const friendCancel = closestActionEl(target, "[data-friend-cancel]");
      if (friendCancel) {
        ev.preventDefault();
        const id = friendCancel.getAttribute("data-friend-cancel");
        if (id) void doCancelFriendRequest(id);
        return;
      }

      const friendRemove = closestActionEl(target, "[data-friend-remove]");
      if (friendRemove) {
        ev.preventDefault();
        const id = friendRemove.getAttribute("data-friend-remove");
        if (id) void doRemoveFriend(id);
        return;
      }

      const friendMail = closestActionEl(target, "[data-friend-mail]");
      if (friendMail) {
        ev.preventDefault();
        const name = friendMail.getAttribute("data-friend-mail") ?? "";
        if (name) {
          setMailReplyTo(name);
          navigateTo("messages");
        }
        return;
      }

      const friendSpy = closestActionEl(target, "[data-friend-spy]");
      if (friendSpy) {
        ev.preventDefault();
        if (!friendSpy.hasAttribute("disabled")) {
          doRivalFleetAction(friendSpy.getAttribute("data-friend-spy"), "espionage");
        }
        return;
      }

      const friendTransport = closestActionEl(target, "[data-friend-transport]");
      if (friendTransport) {
        ev.preventDefault();
        if (!friendTransport.hasAttribute("disabled")) {
          doFriendTransport(friendTransport.getAttribute("data-friend-transport"));
        }
        return;
      }

      const blockCommander = closestActionEl(target, "[data-block-commander]");
      if (blockCommander) {
        ev.preventDefault();
        const id = blockCommander.getAttribute("data-block-commander");
        const blocked = blockCommander.getAttribute("data-blocked") === "1";
        if (id) void doSetCommanderBlock(id, !blocked);
        return;
      }

      const openReportBtn = closestActionEl(target, "[data-open-report]");
      if (openReportBtn) {
        ev.preventDefault();
        const raw = openReportBtn.getAttribute("data-open-report");
        if (raw) {
          const idx = raw.indexOf(":");
          if (idx !== -1) {
            const kind = raw.slice(0, idx) as "combat" | "spy" | "expedition";
            const id = raw.slice(idx + 1);
            if (kind === "combat" || kind === "spy" || kind === "expedition") {
              openReportWindow(kind, id);
              schedulePaint();
            }
          }
        }
        return;
      }

      if (closestActionEl(target, "[data-close-report]")) {
        ev.preventDefault();
        closeReportWindow();
        schedulePaint();
        return;
      }

      const compareSpyBtn = closestActionEl(target, "[data-compare-spy]");
      if (compareSpyBtn) {
        ev.preventDefault();
        const id = compareSpyBtn.getAttribute("data-compare-spy");
        if (id) {
          toggleCompareSpy(id);
          schedulePaint();
        }
        return;
      }

      const readOne = closestActionEl(target, "[data-event-read]");
      if (readOne) {
        ev.preventDefault();
        const id = readOne.getAttribute("data-event-read");
        if (id) void doMarkEventsRead([id]);
        return;
      }

      if (closestActionEl(target, "[data-event-read-all]")) {
        ev.preventDefault();
        void doMarkEventsRead();
        return;
      }

      const fleetSave = closestActionEl(target, "[data-fleet-save]");
      if (fleetSave) {
        ev.preventDefault();
        const attackId = fleetSave.getAttribute("data-fleet-save");
        if (attackId) void doOpenFleetSave(attackId);
        return;
      }

      const fleetSaveDismiss = closestActionEl(target, "[data-fleet-save-dismiss]");
      if (fleetSaveDismiss) {
        ev.preventDefault();
        const attackId = fleetSaveDismiss.getAttribute("data-fleet-save-dismiss");
        if (attackId) doDismissFleetSave(attackId);
        return;
      }

      const coordLink = closestActionEl(target, "[data-galaxy-coords]");
      if (coordLink) {
        ev.preventDefault();
        ev.stopPropagation();
        const raw = coordLink.getAttribute("data-galaxy-coords") ?? "";
        const [g, s] = raw.split(":").map((part) => Number(part));
        if (g && s && Number.isInteger(g) && Number.isInteger(s)) {
          session.galaxyGalaxy = g;
          session.galaxySystem = s;
          navigateTo("galaxy");
          void doGalaxyJump(g, s);
        }
        return;
      }

      const moreClose = closestActionEl(target, "[data-phone-more-close]");
      if (moreClose) {
        ev.preventDefault();
        if (dismissPhoneMore()) schedulePaint();
        return;
      }

      const moreBtn = closestActionEl(target, "[data-phone-more]");
      if (moreBtn) {
        ev.preventDefault();
        togglePhoneMore();
        schedulePaint();
        return;
      }

      const saveProgress = closestActionEl(target, "[data-save-progress]");
      if (saveProgress) {
        ev.preventDefault();
        dismissPhoneMore();
        openSaveProgress();
        return;
      }

      const backToGame = closestActionEl(target, "[data-back-to-game]");
      if (backToGame) {
        ev.preventDefault();
        backToGuestGame();
        return;
      }

      const switchAccount = closestActionEl(target, "[data-switch-account]");
      if (switchAccount) {
        ev.preventDefault();
        confirmAccountSwitch();
        return;
      }

      const keepGuest = closestActionEl(target, "[data-keep-guest]");
      if (keepGuest) {
        ev.preventDefault();
        void keepGuestCommander();
        return;
      }

      const resumeParked = closestActionEl(target, "[data-resume-parked-guest]");
      if (resumeParked) {
        ev.preventDefault();
        void resumeParkedGuest();
        return;
      }

      const logoutBtn = closestActionEl(target, "[data-logout]");
      if (logoutBtn) {
        ev.preventDefault();
        dismissPhoneMore();
        void doLogout();
        return;
      }

      const navBtn = closestActionEl(target, "[data-nav]");
      if (navBtn) {
        ev.preventDefault();
        const page = resolveNavPage(navBtn.getAttribute("data-nav"));
        const anchor = navBtn.getAttribute("data-nav-anchor");
        const targetId = navBtn.getAttribute("data-onboarding-target");
        if (targetId) setOnboardingPendingTarget(targetId);
        const closed = dismissPhoneMore();
        const samePage =
          page != null && session.activePage === page && session.accountMenu == null;
        if (anchor) setPendingNavAnchor(anchor);
        if (page) navigateTo(page);
        if (anchor && samePage) applyPendingNavAnchor(document);
        if (closed && (page == null || samePage)) schedulePaint();
        return;
      }

      const accountNav = closestActionEl(target, "[data-account-nav]");
      if (accountNav) {
        ev.preventDefault();
        dismissPhoneMore();
        const which = accountNav.getAttribute("data-account-nav");
        switch (which) {
          case "security":
            openSecurity();
            return;
          case "credits":
            openCredits();
            return;
          default:
            return;
        }
      }

      if (closestActionEl(target, "[data-credits-back]")) {
        ev.preventDefault();
        closeAccountMenu();
        return;
      }

      if (closestActionEl(target, "[data-auth-forgot]")) {
        ev.preventDefault();
        const recover = root.querySelector<HTMLFormElement>("#recover-form");
        if (recover) recover.hidden = false;
        return;
      }

      if (closestActionEl(target, "[data-auth-email-reset]")) {
        ev.preventDefault();
        const reset = root.querySelector<HTMLFormElement>("#email-reset-request-form");
        if (reset) reset.hidden = false;
        return;
      }

      if (closestActionEl(target, "[data-security-revoke]")) {
        ev.preventDefault();
        void doRevokeOtherSessions();
        return;
      }

      const agentRevoke = closestActionEl(target, "[data-agent-key-revoke]");
      if (agentRevoke) {
        ev.preventDefault();
        const id = agentRevoke.getAttribute("data-agent-key-revoke");
        if (id) void doRevokeAgentKey(id);
        return;
      }

      const vacationToggle = closestActionEl(target, "[data-vacation-mode]");
      if (vacationToggle) {
        ev.preventDefault();
        const next = vacationToggle.getAttribute("data-vacation-mode");
        if (next === "on" || next === "off") void doSetVacationMode(next === "on");
        return;
      }

      const galaxyViewBtn = closestActionEl(target, "[data-galaxy-view]");
      if (galaxyViewBtn) {
        ev.preventDefault();
        const mode = galaxyViewBtn.getAttribute("data-galaxy-view");
        if (mode === "map" || mode === "list") {
          saveGalaxyView(browserFavoriteStorage(), mode);
          closeGalaxyActionSheet();
          schedulePaint();
        }
        return;
      }

      const favoriteJump = closestActionEl(target, "[data-galaxy-favorite-jump]");
      if (favoriteJump) {
        ev.preventDefault();
        void jumpToGalaxyFavorite(favoriteJump.getAttribute("data-galaxy-favorite-jump"));
        return;
      }

      const favoriteRemove = closestActionEl(target, "[data-galaxy-favorite-remove]");
      if (favoriteRemove) {
        ev.preventDefault();
        const id = favoriteRemove.getAttribute("data-galaxy-favorite-remove");
        if (id) removeGalaxyFavorite(browserFavoriteStorage(), id);
        schedulePaint();
        return;
      }

      const favoriteStar = closestActionEl(target, "[data-galaxy-favorite]");
      if (favoriteStar) {
        ev.preventDefault();
        const parsed = parseFavoriteId(favoriteStar.getAttribute("data-galaxy-favorite"));
        if (!parsed) return;
        const result = toggleGalaxyFavorite(browserFavoriteStorage(), parsed);
        if (result.notice) setFlash("notice", result.notice);
        schedulePaint();
        return;
      }

      const quickShip = closestActionEl(target, "[data-galaxy-quick-ship]");
      if (quickShip) {
        ev.preventDefault();
        const id = quickShip.getAttribute("data-galaxy-quick-ship");
        if (id) toggleQuickExpeditionShipType(browserQuickShipStorage(), id);
        schedulePaint();
        return;
      }

      if (closestActionEl(target, "[data-galaxy-quick-ships-all]")) {
        ev.preventDefault();
        selectAllQuickExpeditionShipTypes(browserQuickShipStorage());
        schedulePaint();
        return;
      }

      if (closestActionEl(target, "[data-galaxy-quick-ships-clear]")) {
        ev.preventDefault();
        clearQuickExpeditionShipTypes(browserQuickShipStorage());
        schedulePaint();
        return;
      }

      if (closestActionEl(target, "[data-galaxy-quick-ships-toggle]")) {
        ev.preventDefault();
        setQuickExpeditionPickerOpen(!quickExpeditionPickerOpen());
        schedulePaint();
        return;
      }

      if (closestActionEl(target, "[data-galaxy-quick-expeditions]")) {
        ev.preventDefault();
        void doLaunchQuickExpeditions();
        return;
      }

      if (closestActionEl(target, "[data-galaxy-max-expeditions]")) {
        ev.preventDefault();
        void doLaunchMaxExpeditions();
        return;
      }

      if (closestActionEl(target, "[data-galaxy-scan-system]")) {
        ev.preventDefault();
        void doScanSystem();
        return;
      }

      const empireDetail = closestActionEl(target, "[data-empire-detail-toggle]");
      if (empireDetail) {
        ev.preventDefault();
        const id = empireDetail.getAttribute("data-empire-detail-toggle");
        if (id) toggleEmpireColonyDetail(id);
        schedulePaint();
        return;
      }

      const logisticsMode = closestActionEl(target, "[data-logistics-mode]");
      if (logisticsMode) {
        ev.preventDefault();
        const mode = logisticsMode.getAttribute("data-logistics-mode");
        if (mode === "gather" || mode === "spread") setLogisticsMode(mode);
        schedulePaint();
        return;
      }

      if (closestActionEl(target, "[data-logistics-preview]")) {
        ev.preventDefault();
        void doPreviewLogistics();
        return;
      }

      if (closestActionEl(target, "[data-logistics-confirm]")) {
        ev.preventDefault();
        void doConfirmLogistics();
        return;
      }

      const pirateAttack = closestActionEl(
        target,
        "[data-galaxy-attack-pirates]",
      );
      if (pirateAttack) {
        ev.preventDefault();
        const coords = parseGalaxyFleetCoords(
          pirateAttack.getAttribute("data-galaxy-attack-pirates"),
        );
        const baseId = pirateAttack.getAttribute("data-galaxy-pirate-base");
        if (coords && baseId) doGalaxyFleetAction(coords, "pirateRaid", baseId);
        return;
      }

      const alienAttack = closestActionEl(
        target,
        "[data-galaxy-attack-aliens]",
      );
      if (alienAttack) {
        ev.preventDefault();
        const coords = parseGalaxyFleetCoords(
          alienAttack.getAttribute("data-galaxy-attack-aliens"),
        );
        const baseId = alienAttack.getAttribute("data-galaxy-alien-base");
        if (coords && baseId) doGalaxyFleetAction(coords, "alienRaid", baseId);
        return;
      }

      const galaxyMessage = closestActionEl(target, "[data-galaxy-message]");
      if (galaxyMessage) {
        ev.preventDefault();
        const slot = Number(galaxyMessage.getAttribute("data-galaxy-message"));
        const galaxy = session.view?.galaxy;
        const slotData = galaxy?.slots?.find((s) => s.coords.slot === slot);
        const name = slotData?.playerName;
        if (name) {
          setMailReplyTo(name);
          navigateTo("messages");
        }
        return;
      }

      const spyMessage = closestActionEl(target, "[data-spy-message]");
      if (spyMessage) {
        ev.preventDefault();
        const id = spyMessage.getAttribute("data-spy-message") ?? "";
        const report = session.view?.spyReports?.find((r) => r.id === id);
        const name = report?.targetName;
        if (name) {
          setMailReplyTo(name);
          navigateTo("messages");
        }
        return;
      }

      const spySlot = closestActionEl(target, "[data-galaxy-spy]");
      if (spySlot) {
        ev.preventDefault();
        const slot = Number(spySlot.getAttribute("data-galaxy-spy"));
        const galaxy = session.view?.galaxy;
        if (galaxy && Number.isInteger(slot)) {
          void doGalaxySpy({
            galaxy: galaxy.galaxy,
            system: galaxy.system,
            slot,
          });
        }
        return;
      }

      const colonizeSlot = closestActionEl(target, "[data-galaxy-colonize]");
      if (colonizeSlot) {
        ev.preventDefault();
        const slot = Number(colonizeSlot.getAttribute("data-galaxy-colonize"));
        const galaxy = session.view?.galaxy;
        if (galaxy && Number.isInteger(slot)) {
          doGalaxyFleetAction(
            { galaxy: galaxy.galaxy, system: galaxy.system, slot },
            "colonize",
          );
        }
        return;
      }

      const attackSlot = closestActionEl(target, "[data-galaxy-attack]");
      if (attackSlot) {
        ev.preventDefault();
        const slot = Number(attackSlot.getAttribute("data-galaxy-attack"));
        const galaxy = session.view?.galaxy;
        if (galaxy && Number.isInteger(slot)) {
          doGalaxyFleetPreset(
            { galaxy: galaxy.galaxy, system: galaxy.system, slot },
            "raid",
          );
        }
        return;
      }

      const expeditionLaunch = closestActionEl(target, "[data-galaxy-expedition]");
      if (expeditionLaunch) {
        ev.preventDefault();
        const coords = session.view?.galaxy?.deepSpace?.coords;
        if (coords) doGalaxyFleetPreset(coords, "expedition");
        return;
      }

      const combatHarvest = closestActionEl(target, "[data-combat-harvest]");
      if (combatHarvest) {
        ev.preventDefault();
        const parts = (combatHarvest.getAttribute("data-combat-harvest") ?? "").split(":").map(Number);
        if (parts.length === 3 && parts.every((n) => Number.isInteger(n) && n > 0)) {
          doGalaxyHarvest({ galaxy: parts[0]!, system: parts[1]!, slot: parts[2]! });
        }
        return;
      }

      const harvestSlot = closestActionEl(target, "[data-galaxy-harvest]");
      if (harvestSlot) {
        ev.preventDefault();
        const slot = Number(harvestSlot.getAttribute("data-galaxy-harvest"));
        const galaxy = session.view?.galaxy;
        if (galaxy && Number.isInteger(slot) && slot > 0) {
          doGalaxyHarvest({
            galaxy: galaxy.galaxy,
            system: galaxy.system,
            slot,
          });
        }
        return;
      }

      const moonDestroySlot = closestActionEl(target, "[data-galaxy-moon-destroy]");
      if (moonDestroySlot) {
        ev.preventDefault();
        const slot = Number(moonDestroySlot.getAttribute("data-galaxy-moon-destroy"));
        const galaxy = session.view?.galaxy;
        if (galaxy && Number.isInteger(slot)) {
          doGalaxyFleetPreset(
            { galaxy: galaxy.galaxy, system: galaxy.system, slot },
            "moonDestruction",
          );
        }
        return;
      }

      const miniSpySlot = closestActionEl(target, "[data-galaxy-mini-spy]");
      if (miniSpySlot) {
        ev.preventDefault();
        const slot = Number(miniSpySlot.getAttribute("data-galaxy-mini-spy"));
        const galaxy = session.view?.galaxy;
        if (galaxy && Number.isInteger(slot)) {
          void doGalaxySpy({
            galaxy: galaxy.galaxy,
            system: galaxy.system,
            slot,
          });
        }
        return;
      }

      const miniAttackSlot = closestActionEl(target, "[data-galaxy-mini-attack]");
      if (miniAttackSlot) {
        ev.preventDefault();
        const slot = Number(miniAttackSlot.getAttribute("data-galaxy-mini-attack"));
        const galaxy = session.view?.galaxy;
        if (galaxy && Number.isInteger(slot)) {
          doGalaxyFleetPreset(
            { galaxy: galaxy.galaxy, system: galaxy.system, slot },
            "raid",
          );
        }
        return;
      }

      const miniClaimSlot = closestActionEl(target, "[data-galaxy-mini-claim]");
      if (miniClaimSlot) {
        ev.preventDefault();
        const slot = Number(miniClaimSlot.getAttribute("data-galaxy-mini-claim"));
        const galaxy = session.view?.galaxy;
        if (galaxy && Number.isInteger(slot)) {
          doGalaxyFleetPreset(
            { galaxy: galaxy.galaxy, system: galaxy.system, slot },
            "miniPlanetCapture",
          );
        }
        return;
      }

      const miniDestroySlot = closestActionEl(target, "[data-galaxy-mini-destroy]");
      if (miniDestroySlot) {
        ev.preventDefault();
        const slot = Number(miniDestroySlot.getAttribute("data-galaxy-mini-destroy"));
        const galaxy = session.view?.galaxy;
        if (galaxy && Number.isInteger(slot)) {
          doGalaxyFleetPreset(
            { galaxy: galaxy.galaxy, system: galaxy.system, slot },
            "miniPlanetDestruction",
          );
        }
        return;
      }

      if (closestActionEl(target, "[data-fleet-preset-apply]")) {
        ev.preventDefault();
        doApplyFleetPreset();
        return;
      }

      if (closestActionEl(target, "[data-fleet-preset-save]")) {
        ev.preventDefault();
        void doSaveFleetPreset();
        return;
      }

      if (closestActionEl(target, "[data-fleet-preset-delete]")) {
        ev.preventDefault();
        void doDeleteFleetPreset();
        return;
      }

      if (closestActionEl(target, "[data-fleet-back]")) {
        ev.preventDefault();
        const form = root.querySelector<HTMLFormElement>("#fleet-form");
        if (form) form.setAttribute("data-fleet-step", "1");
        const salvaged = salvageFleetForm(root);
        if (salvaged) rememberFleetDraft(fleetDraftAfterBack(salvaged));
        schedulePaint();
        return;
      }

      const moveBtn = closestActionEl(target, "[data-colony-move]");
      if (moveBtn) {
        ev.preventDefault();
        const id = moveBtn.getAttribute("data-colony-id");
        const dir = moveBtn.getAttribute("data-colony-move");
        if (id && (dir === "up" || dir === "down") && session.view) {
          moveOwnedColony(session.view.ownedPlanets, id, dir);
          applyColonyListToDom(root, session.view);
          schedulePaint();
        }
        return;
      }

      const levelMoreBtn = closestActionEl(target, "[data-level-table-more]");
      if (levelMoreBtn) {
        ev.preventDefault();
        const id = levelMoreBtn.getAttribute("data-level-table-more");
        if (id) setLevelTableExpanded(id, true);
        schedulePaint();
        return;
      }

      const planetBtn = closestActionEl(target, "[data-select-planet]");
      if (planetBtn) {
        ev.preventDefault();
        const id = planetBtn.getAttribute("data-select-planet");
        if (id) void doSelectPlanet(id);
        return;
      }

      const cancelBtn = closestActionEl(target, "[data-queue-cancel]");
      if (cancelBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const kind = cancelBtn.getAttribute("data-queue-cancel") as
          | "building"
          | "ship"
          | "defense"
          | "research"
          | null;
        const itemId = cancelBtn.getAttribute("data-queue-item");
        if (kind && itemId) void doCancelQueue(kind, itemId);
        return;
      }

      const reorderBtn = closestActionEl(target, "[data-queue-reorder]");
      if (reorderBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        const kind = reorderBtn.getAttribute("data-queue-reorder") as
          | "building"
          | "ship"
          | "defense"
          | "research"
          | null;
        const itemId = reorderBtn.getAttribute("data-queue-item");
        const dir = reorderBtn.getAttribute("data-queue-dir");
        if (
          (kind === "building" || kind === "ship" || kind === "defense" || kind === "research") &&
          itemId &&
          (dir === "up" || dir === "down")
        ) {
          void doReorderQueue(kind, itemId, dir);
        }
        return;
      }

      const seasonClaim = closestActionEl(target, "[data-season-claim]");
      if (seasonClaim) {
        ev.preventDefault();
        const board = seasonClaim.getAttribute("data-season-claim");
        const seasonId = seasonClaim.getAttribute("data-season-id");
        if (board) void doClaimSeason(board, seasonId);
        return;
      }

      const salvageRepair = closestActionEl(target, "[data-salvage-repair]");
      if (salvageRepair) {
        ev.preventDefault();
        ev.stopPropagation();
        const planetId = salvageRepair.getAttribute("data-planet-id");
        if (planetId) void doStartSalvageRepair(planetId);
        return;
      }

      const salvageBurn = closestActionEl(target, "[data-salvage-burn]");
      if (salvageBurn) {
        ev.preventDefault();
        ev.stopPropagation();
        const planetId = salvageBurn.getAttribute("data-planet-id");
        if (planetId) void doBurnWreck(planetId);
        return;
      }

      const upgradeBtn = closestActionEl(target, "[data-upgrade]");
      const upgradeId = upgradeBtn?.getAttribute("data-upgrade");
      if (upgradeId && upgradeBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        if (
          upgradeBtn.getAttribute("data-locked") === "1" ||
          upgradeBtn.hasAttribute("disabled")
        ) {
          setFlash(
            "error",
            upgradeBtn.getAttribute("title") || "Cannot upgrade that structure.",
          );
          schedulePaint();
          return;
        }
        void doUpgrade(upgradeId as BuildingId);
        return;
      }

      const shipMaxBtn = closestActionEl(target, "[data-ship-max]");
      if (shipMaxBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        pressBuildMax(shipMaxBtn);
        return;
      }

      const defenseMaxBtn = closestActionEl(target, "[data-defense-max]");
      if (defenseMaxBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        pressBuildMax(defenseMaxBtn);
        return;
      }

      const fleetMaxBtn = closestActionEl(target, "[data-fleet-max]");
      if (fleetMaxBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        pressFleetMax(fleetMaxBtn);
        return;
      }

      const fleetAllBtn = closestActionEl(target, "[data-fleet-all]");
      if (fleetAllBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        pressFleetAll(fleetAllBtn);
        return;
      }

      const cargoMaxBtn = closestActionEl(target, "[data-cargo-max]");
      if (cargoMaxBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        pressCargoMax(cargoMaxBtn);
        return;
      }

      const cargoFillBtn = closestActionEl(target, "[data-cargo-fill]");
      if (cargoFillBtn) {
        ev.preventDefault();
        ev.stopPropagation();
        pressCargoFill(cargoFillBtn);
        return;
      }

      const rivalMission = closestActionEl(target, "[data-rival-mission]");
      if (rivalMission) {
        ev.preventDefault();
        ev.stopPropagation();
        if (!rivalMission.hasAttribute("disabled")) {
          const mission = rivalMission.getAttribute("data-rival-mission");
          const coords = rivalMission.getAttribute("data-rival-coords");
          if (mission === "raid" || mission === "espionage") {
            doRivalFleetAction(coords, mission);
          }
        }
        return;
      }

      const spyAttack = closestActionEl(target, "[data-spy-attack]");
      if (spyAttack) {
        ev.preventDefault();
        ev.stopPropagation();
        if (!spyAttack.hasAttribute("disabled")) {
          const id = spyAttack.getAttribute("data-spy-attack");
          const report = session.view?.spyReports?.find((row) => row.id === id);
          if (report) doGalaxyFleetPreset(report.targetCoords, "raid");
        }
        return;
      }

      const spyAgain = closestActionEl(target, "[data-spy-again]");
      if (spyAgain) {
        ev.preventDefault();
        ev.stopPropagation();
        if (!spyAgain.hasAttribute("disabled")) {
          const id = spyAgain.getAttribute("data-spy-again");
          const report = session.view?.spyReports?.find((row) => row.id === id);
          if (report) doSpyAgain(report.targetCoords);
        }
        return;
      }

      const shipBtn = closestActionEl(target, "[data-ship]");
      if (shipBtn) {
        if (shipBtn.getAttribute("data-locked") === "1") {
          ev.preventDefault();
          setFlash(
            "error",
            shipBtn.getAttribute("title") || "Shipyard level too low.",
          );
          schedulePaint();
          return;
        }
        const shipId = shipBtn.getAttribute("data-ship") as ShipId | null;
        if (shipId) {
          ev.preventDefault();
          ev.stopPropagation();
          void doBuild(shipId, readShipCount(shipId));
          return;
        }
      }

      const defenseBtn = closestActionEl(target, "[data-defense]");
      if (defenseBtn) {
        if (defenseBtn.getAttribute("data-locked") === "1") {
          ev.preventDefault();
          setFlash(
            "error",
            defenseBtn.getAttribute("title") || "Shipyard level too low.",
          );
          schedulePaint();
          return;
        }
        const defenseId = defenseBtn.getAttribute(
          "data-defense",
        ) as DefenseId | null;
        if (defenseId) {
          ev.preventDefault();
          ev.stopPropagation();
          void doBuildDefense(defenseId, readDefenseCount(defenseId));
          return;
        }
      }

      const researchBtn = closestActionEl(target, "[data-research]");
      if (researchBtn) {
        const researchId = researchBtn.getAttribute(
          "data-research",
        ) as ResearchId | null;
        if (researchId) {
          ev.preventDefault();
          ev.stopPropagation();
          if (
            researchBtn.getAttribute("data-locked") === "1" ||
            researchBtn.hasAttribute("disabled")
          ) {
            setFlash(
              "error",
              researchBtn.getAttribute("title") || "Cannot start that research.",
            );
            schedulePaint();
            return;
          }
          void doResearch(researchId);
          return;
        }
      }

      if (closestActionEl(target, "[data-claim-daily]")) {
        ev.preventDefault();
        void doClaimDaily();
        return;
      }

      const copyShare = closestActionEl(target, "[data-copy-battle-share]");
      if (copyShare) {
        ev.preventDefault();
        const reportId = copyShare.getAttribute("data-copy-battle-share");
        const report = session.view?.reports?.find((r) => r.id === reportId);
        if (!report) {
          setFlash("error", "Battle report not found.");
          schedulePaint();
          return;
        }
        if (!report.shareCode) {
          setFlash("error", "This battle report has no public link.");
          schedulePaint();
          return;
        }
        const text = battleShareClipboard(
          report,
          window.location.origin,
          session.view?.player.id,
        );
        void navigator.clipboard.writeText(text).then(
          () => {
            setFlash("notice", "Battle share copied.");
            schedulePaint();
          },
          () => {
            setFlash("error", "Could not copy share text.");
            schedulePaint();
          },
        );
        return;
      }

      const replayPlay = closestActionEl(target, "[data-battle-replay-play]");
      if (replayPlay) {
        ev.preventDefault();
        const id = replayPlay.getAttribute("data-battle-replay-play");
        if (id) playBattleReplay(id);
        notifyBattleReplayPaint();
        return;
      }

      const replayPause = closestActionEl(target, "[data-battle-replay-pause]");
      if (replayPause) {
        ev.preventDefault();
        const id = replayPause.getAttribute("data-battle-replay-pause");
        if (id) pauseBattleReplay(id);
        notifyBattleReplayPaint();
        return;
      }

      const replayRestart = closestActionEl(
        target,
        "[data-battle-replay-restart]",
      );
      if (replayRestart) {
        ev.preventDefault();
        const id = replayRestart.getAttribute("data-battle-replay-restart");
        if (id) restartBattleReplay(id);
        notifyBattleReplayPaint();
        return;
      }

      const replaySummary = closestActionEl(
        target,
        "[data-battle-replay-summary]",
      );
      if (replaySummary) {
        ev.preventDefault();
        const id = replaySummary.getAttribute("data-battle-replay-summary");
        const first = Number(
          replaySummary.getAttribute("data-first-round") || "1",
        );
        if (id) toggleBattleReplay(id, Number.isFinite(first) ? first : 1);
        notifyBattleReplayPaint();
        return;
      }

      const roundTab = closestActionEl(target, "[data-battle-round-tab]");
      if (roundTab) {
        ev.preventDefault();
        const round = Number(roundTab.getAttribute("data-battle-round-tab"));
        const reportId =
          roundTab.getAttribute("data-report-id") ||
          roundTab.closest("details")?.getAttribute("data-battle-report") ||
          roundTab.closest("[data-battle-report]")?.getAttribute("data-battle-report");
        if (!reportId || !Number.isFinite(round)) return;
        setBattleReplayRound(reportId, round);
        notifyBattleReplayPaint();
        return;
      }

      const recallFleet = closestActionEl(target, "[data-recall-fleet]");
      if (recallFleet) {
        ev.preventDefault();
        const fleetId = recallFleet.getAttribute("data-recall-fleet");
        if (fleetId) void doRecallFleet(fleetId);
        return;
      }

      const claimAllBtn = closestActionEl(target, "[data-claim-all-rewards]");
      if (claimAllBtn) {
        ev.preventDefault();
        void doClaimAllRewards();
        return;
      }

      const chestBtn = closestActionEl(target, "[data-claim-chest]");
      if (chestBtn) {
        ev.preventDefault();
        const raw = chestBtn.getAttribute("data-claim-chest");
        const milestone = Number(raw);
        if (raw && Number.isInteger(milestone)) void doClaimDailyChest(milestone);
        return;
      }

      const goalBtn = closestActionEl(target, "[data-claim-goal]");
      if (goalBtn) {
        ev.preventDefault();
        const goalId = goalBtn.getAttribute("data-claim-goal");
        if (goalId) void doClaimGoal(goalId);
        return;
      }

      if (closestActionEl(target, "[data-claim-alliance-challenge]")) {
        ev.preventDefault();
        void doClaimAllianceChallenge();
        return;
      }

      const bountyClaim = closestActionEl(target, "[data-claim-bounty]");
      if (bountyClaim) {
        ev.preventDefault();
        const slot = Number(bountyClaim.getAttribute("data-claim-bounty"));
        if (Number.isInteger(slot)) void doClaimBounty(slot);
        return;
      }

      const bountyJump = closestActionEl(target, "[data-bounty-jump]");
      if (bountyJump) {
        ev.preventDefault();
        const raw = bountyJump.getAttribute("data-bounty-jump") ?? "";
        const [galaxy, system] = raw.split(":").map((part) => Number(part));
        if (Number.isInteger(galaxy) && Number.isInteger(system)) {
          void doGalaxyJump(galaxy, system);
        }
        return;
      }

      const onboardingClaim = closestActionEl(target, "[data-onboarding-claim]");
      if (onboardingClaim) {
        ev.preventDefault();
        const stepId = onboardingClaim.getAttribute("data-onboarding-claim");
        if (stepId) void doClaimOnboarding(stepId);
        return;
      }

      const onboardingDismiss = closestActionEl(target, "[data-onboarding-dismiss]");
      if (onboardingDismiss) {
        ev.preventDefault();
        void doDismissOnboarding(
          onboardingDismiss.getAttribute("data-onboarding-dismiss") !== "false",
        );
        return;
      }

      const midgameDismiss = closestActionEl(target, "[data-midgame-dismiss]");
      if (midgameDismiss) {
        ev.preventDefault();
        void doDismissMidgameBriefing(
          midgameDismiss.getAttribute("data-midgame-dismiss") !== "false",
        );
        return;
      }

      const whatsNewDismiss = closestActionEl(target, "[data-whats-new-dismiss]");
      if (whatsNewDismiss) {
        ev.preventDefault();
        void doDismissWhatsNew();
        return;
      }

      const officerBtn = closestActionEl(target, "[data-activate-officer]");
      if (officerBtn) {
        ev.preventDefault();
        const officerId = officerBtn.getAttribute(
          "data-activate-officer",
        ) as OfficerId | null;
        if (officerId) {
          const hours = officerBtn
            .closest(".officer-row")
            ?.querySelector<HTMLSelectElement>("[data-officer-hours]")?.value;
          void doActivateOfficer(officerId, hours ? Number(hours) : undefined);
        }
        return;
      }

      const skillBtn = closestActionEl(target, "[data-unlock-skill]");
      if (skillBtn) {
        ev.preventDefault();
        const skillId = skillBtn.getAttribute("data-unlock-skill");
        if (skillId) void doUnlockSkill(skillId);
        return;
      }

      const raiseOfficerBtn = closestActionEl(target, "[data-raise-officer]");
      if (raiseOfficerBtn) {
        ev.preventDefault();
        const officerId = raiseOfficerBtn.getAttribute(
          "data-raise-officer",
        ) as OfficerId | null;
        if (officerId) void doRaiseOfficer(officerId);
        return;
      }

      const deleteMessages = closestActionEl(target, "[data-delete-messages]");
      if (deleteMessages) {
        ev.preventDefault();
        const category = deleteMessages.getAttribute("data-delete-messages");
        if (category) {
          setConfirmDelete(category);
          schedulePaint();
        }
        return;
      }

      const confirmDelete = closestActionEl(
        target,
        "[data-delete-messages-confirm]",
      );
      if (confirmDelete) {
        ev.preventDefault();
        const playerId = session.view?.player.id;
        setConfirmDelete(null);
        if (playerId) void doDeleteOpenTab(playerId);
        else schedulePaint();
        return;
      }

      if (closestActionEl(target, "[data-delete-messages-cancel]")) {
        ev.preventDefault();
        setConfirmDelete(null);
        schedulePaint();
        return;
      }

      const openedCard = target instanceof Element ? target.closest("[data-message-open]") : null;
      if (
        openedCard &&
        target instanceof Element &&
        !target.closest("button, a")
      ) {
        const id = openedCard.getAttribute("data-message-open");
        if (id) void doMarkEventsRead([id]);
        return;
      }

      const chooseClassBtn = closestActionEl(target, "[data-choose-class]");
      if (chooseClassBtn) {
        ev.preventDefault();
        const classId = chooseClassBtn.getAttribute(
          "data-choose-class",
        ) as PlayerClassId | null;
        if (classId) void doChooseClass(classId);
        return;
      }

      const changeClassBtn = closestActionEl(target, "[data-change-class]");
      if (changeClassBtn) {
        ev.preventDefault();
        const classId = changeClassBtn.getAttribute(
          "data-change-class",
        ) as PlayerClassId | null;
        if (classId) void doChangeClass(classId);
        return;
      }

      const joinAlly = closestActionEl(target, "[data-alliance-join]");
      if (joinAlly) {
        ev.preventDefault();
        const id = joinAlly.getAttribute("data-alliance-join");
        if (id) void doJoinAlliance(id);
        return;
      }

      const requestAlly = closestActionEl(target, "[data-alliance-request]");
      if (requestAlly) {
        ev.preventDefault();
        const id = requestAlly.getAttribute("data-alliance-request");
        if (id) {
          session.allianceRequestId = id;
          schedulePaint();
        }
        return;
      }

      const confirmRequest = closestActionEl(
        target,
        "[data-alliance-request-confirm]",
      );
      if (confirmRequest) {
        ev.preventDefault();
        const id = confirmRequest.getAttribute("data-alliance-request-confirm");
        session.allianceRequestId = null;
        if (id) void doRequestAllianceJoin(id);
        return;
      }

      if (closestActionEl(target, "[data-alliance-request-dismiss]")) {
        ev.preventDefault();
        session.allianceRequestId = null;
        schedulePaint();
        return;
      }

      if (closestActionEl(target, "[data-alliance-request-cancel]")) {
        ev.preventDefault();
        void doCancelAllianceRequest();
        return;
      }

      const approveRequest = closestActionEl(target, "[data-alliance-request-approve]");
      if (approveRequest) {
        ev.preventDefault();
        const id = approveRequest.getAttribute("data-alliance-request-approve");
        if (id) void doApproveAllianceRequest(id);
        return;
      }

      const rejectRequest = closestActionEl(target, "[data-alliance-request-reject]");
      if (rejectRequest) {
        ev.preventDefault();
        const id = rejectRequest.getAttribute("data-alliance-request-reject");
        if (id) void doRejectAllianceRequest(id);
        return;
      }

      const simRun = closestActionEl(target, "[data-sim-run]");
      if (simRun) {
        ev.preventDefault();
        const seedEl = root.querySelector<HTMLInputElement>("[data-testid='combat-sim-seed']");
        const seed = seedEl?.value;
        const view = session.view;
        void loadCombatSim().then((sim) => {
          if (seed != null) sim.setCombatSimSeed(seed);
          if (view) sim.runCombatSim(view);
          schedulePaint();
        });
        return;
      }

      const simMulti = closestActionEl(target, "[data-sim-multi]");
      if (simMulti) {
        ev.preventDefault();
        const seedEl = root.querySelector<HTMLInputElement>("[data-testid='combat-sim-seed']");
        const seed = seedEl?.value;
        const view = session.view;
        void loadCombatSim().then((sim) => {
          if (seed != null) sim.setCombatSimSeed(seed);
          if (view) sim.runCombatSimMulti(view);
          schedulePaint();
        });
        return;
      }

      const watchReplay = closestActionEl(target, "[data-watch-replay]");
      if (watchReplay) {
        ev.preventDefault();
        const id = watchReplay.getAttribute("data-watch-replay");
        if (id && session.view) {
          const report = (session.view.reports ?? []).find((r) => r.id === id);
          if (report) {
            void import("./ui/render-battle-replay").then((mod) => {
              // Simple open: for now set a flag or inject; full modal wiring is in the module
              console.info("Open replay for", id);
              schedulePaint();
            });
          }
        }
        return;
      }

      const spySim = closestActionEl(target, "[data-spy-simulate]");
      if (spySim) {
        ev.preventDefault();
        const id = spySim.getAttribute("data-spy-simulate");
        if (id && session.view) {
          const report = (session.view.spyReports ?? []).find((r) => r.id === id);
          if (report) {
            void loadCombatSim().then((sim) => {
              sim.loadCombatSimSpy(report);
              // Navigate to simulator if router supports it; otherwise just prefill
              if (typeof location !== "undefined") location.hash = "#/simulator";
              schedulePaint();
            });
          }
        }
        return;
      }

      const simReset = closestActionEl(target, "[data-sim-reset]");
      if (simReset) {
        ev.preventDefault();
        const planet = session.view?.planet;
        void loadCombatSim().then((sim) => {
          if (planet) sim.resetCombatSimOrbit(planet);
          schedulePaint();
        });
        return;
      }

      const simPaste = closestActionEl(target, "[data-sim-apply-paste]");
      if (simPaste) {
        ev.preventDefault();
        const area = root.querySelector<HTMLTextAreaElement>("[data-testid='combat-sim-paste']");
        const text = area?.value ?? "";
        void loadCombatSim().then((sim) => {
          sim.applyCombatSimPaste(text);
          schedulePaint();
        });
        return;
      }

      const highscoreTab = closestActionEl(target, "[data-highscore-tab]");
      if (highscoreTab) {
        ev.preventDefault();
        const tab = highscoreTab.getAttribute("data-highscore-tab");
        if (isHighscoreTab(tab)) {
          setHighscoreTab(tab);
          schedulePaint();
        }
        return;
      }

      if (closestActionEl(target, "[data-alliance-leave]")) {
        ev.preventDefault();
        void doLeaveAlliance();
        return;
      }

      const researchBuy = closestActionEl(target, "[data-alliance-research-buy]");
      if (researchBuy) {
        ev.preventDefault();
        const id = researchBuy.getAttribute("data-alliance-research-buy");
        if (id) void doBuyAllianceResearch(id);
        return;
      }

      const surrender = closestActionEl(target, "[data-war-surrender]");
      if (surrender) {
        ev.preventDefault();
        const warId = surrender.getAttribute("data-war-surrender");
        const note = surrender.getAttribute("data-war-surrender-note") ?? "";
        if (warId && window.confirm(note || "Surrender this war?")) {
          void doSurrenderWar(warId);
        }
        return;
      }

      const join = closestActionEl(target, "[data-war-join]");
      if (join) {
        ev.preventDefault();
        const warId = join.getAttribute("data-war-id");
        const side = join.getAttribute("data-war-join");
        if (warId && side) void doJoinWar(warId, side);
        return;
      }

      const acceptJoin = closestActionEl(target, "[data-war-join-accept]");
      if (acceptJoin) {
        ev.preventDefault();
        const warId = acceptJoin.getAttribute("data-war-join-accept");
        const allianceId = acceptJoin.getAttribute("data-war-join-alliance");
        if (warId && allianceId) void doResolveWarJoin(warId, allianceId, true);
        return;
      }

      const rejectJoin = closestActionEl(target, "[data-war-join-reject]");
      if (rejectJoin) {
        ev.preventDefault();
        const warId = rejectJoin.getAttribute("data-war-join-reject");
        const allianceId = rejectJoin.getAttribute("data-war-join-alliance");
        if (warId && allianceId) void doResolveWarJoin(warId, allianceId, false);
        return;
      }

      if (closestActionEl(target, "[data-alliance-disband]")) {
        ev.preventDefault();
        void doDisbandAlliance();
        return;
      }

      const diplomacyOffer = closestActionEl(target, "[data-diplomacy-offer]");
      if (diplomacyOffer) {
        ev.preventDefault();
        const kind = diplomacyOffer.getAttribute("data-diplomacy-offer");
        const select = root.querySelector<HTMLSelectElement>(
          "[data-testid='alliance-diplomacy-target']",
        );
        const id = select?.value ?? "";
        if (!id) return;
        if (kind === "nap") void doOfferAllianceNap(id);
        else if (kind === "war") void doDeclareAllianceWar(id);
        return;
      }

      const diplomacyAccept = closestActionEl(target, "[data-diplomacy-accept]");
      if (diplomacyAccept) {
        ev.preventDefault();
        const id = diplomacyAccept.getAttribute("data-diplomacy-accept");
        if (id) void doAcceptAllianceNap(id);
        return;
      }

      const diplomacyCancel = closestActionEl(target, "[data-diplomacy-cancel]");
      if (diplomacyCancel) {
        ev.preventDefault();
        const id = diplomacyCancel.getAttribute("data-diplomacy-cancel");
        if (id) void doCancelAllianceRelation(id);
        return;
      }

      const noticePin = closestActionEl(target, "[data-alliance-notice-pin]");
      if (noticePin) {
        ev.preventDefault();
        const text = root.querySelector<HTMLTextAreaElement>("[data-alliance-notice-draft]")?.value ?? "";
        void doPinAllianceNotice(text);
        return;
      }

      const noticeSave = closestActionEl(target, "[data-alliance-notice-save]");
      if (noticeSave) {
        ev.preventDefault();
        const id = noticeSave.getAttribute("data-alliance-notice-save");
        const text = id
          ? root.querySelector<HTMLTextAreaElement>(`[data-alliance-notice-input="${CSS.escape(id)}"]`)?.value ?? ""
          : "";
        if (id) void doEditAllianceNotice(id, text);
        return;
      }

      const noticeDelete = closestActionEl(target, "[data-alliance-notice-delete]");
      if (noticeDelete) {
        ev.preventDefault();
        const id = noticeDelete.getAttribute("data-alliance-notice-delete");
        if (id) void doDeleteAllianceNotice(id);
        return;
      }

      const titleSave = closestActionEl(target, "[data-alliance-title-save]");
      if (titleSave) {
        ev.preventDefault();
        const id = titleSave.getAttribute("data-alliance-title-save");
        const text = id
          ? root.querySelector<HTMLInputElement>(`[data-alliance-title-for="${CSS.escape(id)}"]`)?.value ?? ""
          : "";
        if (id) void doSetAllianceMemberTitle(id, text);
        return;
      }

      const kickBtn = closestActionEl(target, "[data-alliance-kick]");
      if (kickBtn) {
        ev.preventDefault();
        const id = kickBtn.getAttribute("data-alliance-kick");
        if (id) void doKickAllianceMember(id);
        return;
      }

      const promoteBtn = closestActionEl(target, "[data-alliance-promote]");
      if (promoteBtn) {
        ev.preventDefault();
        const id = promoteBtn.getAttribute("data-alliance-promote");
        if (id) void doSetAllianceRole(id, "officer");
        return;
      }

      const demoteBtn = closestActionEl(target, "[data-alliance-demote]");
      if (demoteBtn) {
        ev.preventDefault();
        const id = demoteBtn.getAttribute("data-alliance-demote");
        if (id) void doSetAllianceRole(id, "member");
        return;
      }

      const transferBtn = closestActionEl(target, "[data-alliance-transfer]");
      if (transferBtn) {
        ev.preventDefault();
        const id = transferBtn.getAttribute("data-alliance-transfer");
        if (id) void doSetAllianceRole(id, "founder");
        return;
      }

      const shareBtn = closestActionEl(target, "[data-share-intel]");
      if (shareBtn) {
        ev.preventDefault();
        const id = shareBtn.getAttribute("data-share-intel");
        if (id) void doShareAllianceIntel(id);
        return;
      }

      const intelDelete = closestActionEl(target, "[data-alliance-intel-delete]");
      if (intelDelete) {
        ev.preventDefault();
        const id = intelDelete.getAttribute("data-alliance-intel-delete");
        if (id) void doDeleteAllianceIntel(id);
        return;
      }

      const markerDelete = closestActionEl(
        target,
        "[data-alliance-marker-remove]",
      );
      if (markerDelete) {
        ev.preventDefault();
        const id = markerDelete.getAttribute("data-alliance-marker-remove");
        if (id) void doDeleteAllianceMarker(id);
        return;
      }

      const pinSave = closestActionEl(target, "[data-galaxy-pin-save]");
      if (pinSave) {
        ev.preventDefault();
        const slot = Number(pinSave.getAttribute("data-galaxy-pin-save"));
        if (Number.isInteger(slot)) void submitGalaxyPin(slot);
        return;
      }

      const pinToggle = closestActionEl(target, "[data-galaxy-pin-toggle]");
      if (pinToggle) {
        ev.preventDefault();
        const slot = Number(pinToggle.getAttribute("data-galaxy-pin-toggle"));
        const galaxy = session.view?.galaxy;
        if (galaxy && Number.isInteger(slot)) {
          const existing =
            galaxy.slots.find((row) => row.coords.slot === slot)?.allianceMarker
              ?.note ?? "";
          toggleGalaxyPinNote(slot, existing);
          schedulePaint();
        }
        return;
      }

      const pinPopover = closestActionEl(target, "[data-galaxy-pin-popover]");
      if (pinPopover) {
        ev.preventDefault();
        const slot = Number(pinPopover.getAttribute("data-galaxy-pin-popover"));
        if (Number.isInteger(slot)) {
          toggleGalaxyPinPopover(slot);
          schedulePaint();
        }
        return;
      }

      const proposeSlot = closestActionEl(target, "[data-galaxy-propose]");
      if (proposeSlot) {
        ev.preventDefault();
        const slot = Number(proposeSlot.getAttribute("data-galaxy-propose"));
        const galaxy = session.view?.galaxy;
        if (galaxy && Number.isInteger(slot)) {
          const note =
            root.querySelector<HTMLInputElement>("#galaxy-marker-note")?.value ??
            "";
          const pirate = galaxy.pirateBase;
          const mission =
            pirate &&
            pirate.coords.galaxy === galaxy.galaxy &&
            pirate.coords.system === galaxy.system &&
            pirate.coords.slot === slot
              ? "pirateRaid"
              : "raid";
          void doProposeJointStrike(
            { galaxy: galaxy.galaxy, system: galaxy.system, slot },
            note,
            mission,
          );
        }
        return;
      }

      const sheetClose = closestActionEl(target, "[data-galaxy-sheet-close]");
      if (sheetClose) {
        ev.preventDefault();
        const back = closeGalaxyActionSheet();
        schedulePaint();
        focusGalaxyTestId(back);
        return;
      }

      if (!closestActionEl(target, ".galaxy-action-sheet")) {
        const miniOpener = closestActionEl(target, "[data-galaxy-open-mini]");
        const slotOpener = closestActionEl(target, "[data-galaxy-open-slot]");
        const selection =
          typeof window.getSelection === "function" ? window.getSelection() : null;
        const selecting = Boolean(selection && selection.toString().length > 0);
        if (!selecting && miniOpener) {
          ev.preventDefault();
          const planetId = miniOpener.getAttribute("data-galaxy-open-mini") ?? "";
          if (planetId) {
            const returnTestId =
              miniOpener.getAttribute("data-testid") ??
              `galaxy-mini-open-${planetId}`;
            toggleGalaxyMiniSheet(planetId, returnTestId);
            schedulePaint();
            if (galaxyActionSheet()) focusOpenGalaxySheet();
            else focusGalaxyTestId(returnTestId);
          }
          return;
        }
        if (!selecting && slotOpener) {
          ev.preventDefault();
          const slot = Number(slotOpener.getAttribute("data-galaxy-open-slot"));
          if (Number.isInteger(slot) && slot > 0) {
            const returnTestId =
              slotOpener.getAttribute("data-testid") ?? `galaxy-slot-open-${slot}`;
            toggleGalaxySlotSheet(slot, returnTestId);
            schedulePaint();
            if (galaxyActionSheet()) focusOpenGalaxySheet();
            else focusGalaxyTestId(returnTestId);
          }
          return;
        }
      }

      if (closestActionEl(target, "[data-propose-strike]")) {
        ev.preventDefault();
        const picked = fleetStrikeTarget();
        if (!picked) {
          setFlash("error", "Pick a planet or coordinates for Joint Strike.");
          schedulePaint();
          return;
        }
        void doProposeJointStrike(picked.coords, undefined, picked.mission);
        return;
      }
    },
    true,
  );

  root.addEventListener(
    "blur",
    (ev) => {
      const el = ev.target;
      if (!(el instanceof HTMLTextAreaElement) || !el.hasAttribute("data-commander-note")) return;
      const id = el.getAttribute("data-commander-note");
      if (!id) return;
      saveCommanderNote(browserCommanderNotesStorage(), id, el.value);
      schedulePaint();
    },
    true,
  );

  root.addEventListener("change", (ev) => {
    const el = ev.target;
    if (el instanceof HTMLInputElement && el.hasAttribute("data-galaxy-favorite-label")) {
      const id = el.getAttribute("data-galaxy-favorite-label");
      if (id) labelGalaxyFavorite(browserFavoriteStorage(), id, el.value);
      return;
    }
    if (el instanceof HTMLTextAreaElement && el.hasAttribute("data-commander-note")) {
      const id = el.getAttribute("data-commander-note");
      if (id) saveCommanderNote(browserCommanderNotesStorage(), id, el.value);
      return;
    }
    if (el instanceof HTMLSelectElement && el.matches("[data-sim-spy]")) {
      const report = session.view?.spyReports?.find((row) => row.id === el.value);
      if (report) {
        void loadCombatSim().then((sim) => {
          sim.loadCombatSimSpy(report);
          schedulePaint();
        });
      }
      return;
    }
    if (
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
      el.matches("[data-sim-attacker], [data-sim-defender-ship], [data-sim-defender-defense], [data-sim-seed], [data-sim-paste]")
    ) {
      void loadCombatSim().then((sim) => {
        sim.applyCombatSimField(el);
      });
      return;
    }
    if (el instanceof HTMLElement && el.closest("[data-testid='resource-merchant']")) {
      syncResourceMerchant(root);
      return;
    }
    if (el instanceof HTMLSelectElement && el.matches("[data-shop-item-tier]")) {
      const option = el.selectedOptions[0];
      const card = el.closest<HTMLElement>(".shop-item-card");
      const button = card?.querySelector<HTMLButtonElement>("[data-buy-shop-item]");
      if (!option || !card || !button) return;
      const price = Number(option.dataset.price);
      card.querySelector("[data-shop-item-name]")!.textContent =
        option.dataset.name ?? "";
      card.querySelector("[data-shop-item-price]")!.textContent = `${fmt(price)} ✦`;
      card.querySelector("[data-shop-item-bonus]")!.textContent =
        `Bonus: ${option.dataset.bonus ?? ""}`;
      card.querySelector("[data-shop-item-description]")!.textContent =
        option.dataset.description ?? "";
      card.dataset.testid = `shop-item-${option.value}`;
      button.dataset.testid = `buy-item-${option.value}`;
      button.dataset.buyShopItem = option.value;
      button.textContent = `Buy · ${fmt(price)} ✦`;
      button.disabled =
        card.dataset.busy === "true" ||
        card.dataset.active === "true" ||
        card.dataset.targetValid === "false" ||
        price > Number(card.dataset.balance);
      return;
    }
    if (el instanceof HTMLSelectElement && el.matches("[data-officer-hours]")) {
      const option = el.selectedOptions[0];
      const row = el.closest<HTMLElement>(".officer-row");
      const button = row?.querySelector<HTMLButtonElement>("[data-activate-officer]");
      if (!option || !row || !button) return;
      const price = Number(option.dataset.price);
      button.textContent = `${button.dataset.actionLabel} · ${fmt(price)} ✦`;
      button.disabled =
        row.dataset.busy === "true" || price > Number(row.dataset.balance);
      return;
    }
    if (el instanceof HTMLSelectElement && el.matches("[data-nav-select]")) {
      const page = resolveNavPage(el.value);
      if (page) navigateTo(page);
      return;
    }
    if (el instanceof HTMLSelectElement && el.matches("[data-planet-select]")) {
      if (el.value) void doSelectPlanet(el.value);
      return;
    }
    if (el instanceof HTMLSelectElement && el.matches("[data-colony-sort]")) {
      const next = el.value as ColonySort;
      setColonySortChoice(next);
      if (session.view) applyColonyListToDom(root, session.view);
      return;
    }
    if (
      el instanceof HTMLSelectElement &&
      el.matches("[data-alliance-join-mode-select]")
    ) {
      const mode =
        el.value === "invite" || el.value === "request" ? el.value : "open";
      void doSetAllianceJoinMode(mode);
      return;
    }
    if (
      el instanceof HTMLSelectElement &&
      el.matches("[data-alliance-class-select]")
    ) {
      const value = el.value;
      const allianceClass =
        value === "destroyer" || value === "builder" || value === "explorer"
          ? value
          : null;
      void doSetAllianceClass(allianceClass);
      return;
    }
    if (
      (el instanceof HTMLSelectElement || el instanceof HTMLInputElement) &&
      (el.name === "fleet-mission" ||
        el.id === "fleet-target" ||
        el.id === "fleet-open-acs" ||
        el.id === "fleet-acs-join" ||
        el.hasAttribute("data-fleet-speed"))
    ) {
      if (el.id === "fleet-target") {
        const coords = el.form?.querySelector<HTMLInputElement>("#fleet-target-coords");
        if (coords) coords.value = "";
        const errorEl = el.form?.querySelector<HTMLElement>(
          "[data-testid='fleet-target-coords-error']",
        );
        if (errorEl) errorEl.textContent = "";
      }
      schedulePaint();
      return;
    }
  });

  root.addEventListener("input", (ev) => {
    const el = ev.target;
    if (
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
      el.matches("[data-sim-attacker], [data-sim-defender-ship], [data-sim-defender-defense], [data-sim-seed], [data-sim-paste]")
    ) {
      void loadCombatSim().then((sim) => {
        sim.applyCombatSimField(el);
      });
      return;
    }
    if (!(el instanceof HTMLInputElement)) return;
    if (el.id === "fleet-target-coords") {
      const form = el.form;
      const parsed = parseFleetCoords(el.value);
      const errorEl = form?.querySelector<HTMLElement>(
        "[data-testid='fleet-target-coords-error']",
      );
      if (errorEl) {
        errorEl.textContent =
          el.value.trim() && "error" in parsed ? parsed.error : "";
      }
      const select = form?.querySelector<HTMLSelectElement>("#fleet-target");
      if (select && session.view && !("error" in parsed)) {
        const value = fleetTargetValueForCoords(session.view, parsed);
        if (![...select.options].some((option) => option.value === value)) {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = value;
          select.append(option);
        }
        select.value = value;
      }
      schedulePaint();
      return;
    }
    if (el.matches("[data-galaxy-pin-note]")) {
      const slot = Number(el.getAttribute("data-galaxy-pin-note"));
      if (Number.isInteger(slot)) rememberGalaxyPinNote(slot, el.value);
      return;
    }
    if (el.matches("[data-ship-count], [data-defense-count]")) {
      syncBuildCountReason(el);
      return;
    }
    if (el.closest("[data-testid='resource-merchant']")) {
      syncResourceMerchant(root);
      return;
    }
    if (
      !el.matches(
        "[data-fleet-count], [data-cargo-metal], [data-cargo-crystal], [data-cargo-deuterium]",
      )
    ) {
      return;
    }
    const form = el.closest("form");
    if (!form || form.id !== "fleet-form") return;
    const salvaged = salvageFleetForm(root);
    if (salvaged) {
      rememberFleetDraft(salvaged);
      schedulePaint();
    }
  });

  root.addEventListener("submit", (ev) => {
    const form = ev.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.matches("[data-galaxy-jump-form]")) {
      ev.preventDefault();
      const raw = form.querySelector<HTMLInputElement>("#galaxy-jump")?.value ?? "";
      void submitGalaxyJump(raw);
      return;
    }

    if (form.id === "join-form") {
      ev.preventDefault();
      const input = form.querySelector<HTMLInputElement>("#commander");
      const value = input?.value ?? session.joinDraft;
      session.joinDraft = value;
      void doJoin(value);
      return;
    }

    if (form.id === "auth-form") {
      ev.preventDefault();
      if (session.busy) return;
      const emailInput = form.querySelector<HTMLInputElement>("#auth-email");
      const passwordInput =
        form.querySelector<HTMLInputElement>("#auth-password");
      const email = emailInput?.value ?? session.emailDraft;
      const password = passwordInput?.value ?? session.passwordDraft;
      session.emailDraft = email;
      session.passwordDraft = password;
      const submitter = (ev as SubmitEvent).submitter;
      const action =
        submitter instanceof HTMLButtonElement
          ? submitter.dataset.authAction
          : "login";
      if (action === "signup") {
        void doSignup(email, password);
      } else {
        void doLogin(email, password);
      }
      return;
    }

    if (form.id === "recover-form") {
      ev.preventDefault();
      if (session.busy) return;
      const email = form.querySelector<HTMLInputElement>("#recover-email")?.value ?? "";
      const code = form.querySelector<HTMLInputElement>("#recover-code")?.value ?? "";
      const next = form.querySelector<HTMLInputElement>("#recover-password")?.value ?? "";
      void doRecover(email, code, next);
      return;
    }

    if (form.id === "email-reset-request-form") {
      ev.preventDefault();
      if (session.busy) return;
      const email = form.querySelector<HTMLInputElement>("#email-reset-address")?.value ?? "";
      void doRequestEmailReset(email);
      return;
    }

    if (form.id === "password-reset-form") {
      ev.preventDefault();
      if (session.busy) return;
      const token =
        session.passwordResetToken ||
        form.querySelector<HTMLInputElement>("[data-testid='password-reset-token']")?.value ||
        "";
      const next = form.querySelector<HTMLInputElement>("#password-reset-password")?.value ?? "";
      void doConfirmEmailReset(token, next);
      return;
    }

    if (form.id === "security-password-form") {
      ev.preventDefault();
      if (session.busy) return;
      const current = form.querySelector<HTMLInputElement>("[data-testid='security-current-password']")?.value ?? "";
      const next = form.querySelector<HTMLInputElement>("[data-testid='security-next-password']")?.value ?? "";
      void doChangePassword(current, next);
      return;
    }

    if (form.id === "agent-key-form") {
      ev.preventDefault();
      if (session.busy) return;
      const label = form.querySelector<HTMLInputElement>("[data-testid='agent-key-label']")?.value ?? "";
      void doCreateAgentKey(label);
      return;
    }

    if (form.id === "security-recovery-form") {
      ev.preventDefault();
      if (session.busy) return;
      const current = form.querySelector<HTMLInputElement>("[data-testid='security-recovery-current']")?.value ?? "";
      void doGenerateRecoveryCodes(current);
      return;
    }

    if (form.id === "fleet-form") {
      ev.preventDefault();
      const submitter = (ev as SubmitEvent).submitter;
      const action =
        submitter instanceof HTMLButtonElement
          ? submitter.dataset.fleetAction
          : "";
      // Step 1 has one submit control (Next). Enter must not launch.
      if (form.getAttribute("data-fleet-step") !== "2" || action === "next") {
        const salvaged = salvageFleetForm(root);
        const next = salvaged ? fleetDraftAfterNext(salvaged) : null;
        if (!next) {
          setFlash("error", "Pick at least one ship.");
          schedulePaint();
          return;
        }
        form.setAttribute("data-fleet-step", "2");
        rememberFleetDraft(next);
        schedulePaint();
        return;
      }
      const draft = readFleetForm();
      if (!draft) {
        setFlash("error", "Pick a target and ships.");
        schedulePaint();
        return;
      }
      const napWarning = session.view
        ? napAttackWarning(session.view, {
            mission: draft.mission,
            planetId: draft.targetPlanetId,
            coords: draft.targetCoords,
          })
        : null;
      if (
        napAttackDecision(napWarning, (message) => globalThis.confirm(message)) ===
        "stop"
      ) {
        return;
      }
      void doLaunchFleet(draft);
      return;
    }

    if (form.id === "planet-rename-form") {
      ev.preventDefault();
      const input = form.querySelector<HTMLInputElement>(
        "#planet-rename-input",
      );
      const submitted = input?.value ?? "";
      void doRenamePlanet(submitted).then(() => {
        const applied = session.view?.planet.name;
        if (!applied || normalizedPlanetName(submitted) !== applied) return;
        if (input && normalizedPlanetName(input.value) !== normalizedPlanetName(submitted)) {
          return;
        }
        if (input) {
          input.value = applied;
          delete input.dataset.userEdited;
        }
        closePlanetRename(root, false);
      });
      return;
    }

    if (form.id === "abandon-colony-form") {
      ev.preventDefault();
      void doAbandonColony();
      return;
    }

    if (form.id === "colony-relocate-form") {
      ev.preventDefault();
      const g = Number(form.querySelector<HTMLInputElement>("#colony-relocate-galaxy")?.value ?? "");
      const s = Number(form.querySelector<HTMLInputElement>("#colony-relocate-system")?.value ?? "");
      const slot = Number(form.querySelector<HTMLInputElement>("#colony-relocate-slot")?.value ?? "");
      void doRelocateColony(g, s, slot);
      return;
    }

    if (form.id === "fortress-relocate-form") {
      ev.preventDefault();
      const gEl = form.querySelector<HTMLInputElement>("#fortress-aim-galaxy");
      const sEl = form.querySelector<HTMLInputElement>("#fortress-aim-system");
      const g = Number(gEl?.value ?? 0);
      const s = Number(sEl?.value ?? 0);
      void doRelocateFortress(g, s);
      return;
    }

    if (form.id === "alliance-create-form") {
      ev.preventDefault();
      const nameInput = form.querySelector<HTMLInputElement>(
        '[name="alliance-name"]',
      );
      const tagInput = form.querySelector<HTMLInputElement>(
        '[name="alliance-tag"]',
      );
      const modeSelect = form.querySelector<HTMLSelectElement>(
        '[name="alliance-join-mode"]',
      );
      const raw = modeSelect?.value;
      const joinMode =
        raw === "invite" || raw === "request" ? raw : "open";
      void doCreateAlliance(
        nameInput?.value ?? "",
        tagInput?.value ?? "",
        joinMode,
      );
      return;
    }

    if (form.id === "alliance-recruiting-form") {
      ev.preventDefault();
      const blurb =
        form.querySelector<HTMLInputElement>(
          '[name="alliance-recruitment-blurb"]',
        )?.value ?? "";
      const note =
        form.querySelector<HTMLTextAreaElement>(
          '[name="alliance-application-note"]',
        )?.value ?? "";
      const recruiting =
        form.querySelector<HTMLInputElement>('[name="alliance-recruiting"]')
          ?.checked ?? false;
      void doSetAllianceRecruiting(blurb, recruiting, note);
      return;
    }

    if (form.id === "alliance-invite-form") {
      ev.preventDefault();
      const input = form.querySelector<HTMLInputElement>(
        '[name="alliance-invite-id"]',
      );
      void doInviteAlliance(input?.value?.trim() ?? "");
      return;
    }

    if (form.id === "alliance-chat-form") {
      ev.preventDefault();
      const input = form.querySelector<HTMLInputElement>(
        '[name="alliance-chat-body"]',
      );
      void doPostAllianceChat(input?.value ?? "");
      return;
    }

    if (form.id === "alliance-mail-form") {
      ev.preventDefault();
      const to =
        form.querySelector<HTMLSelectElement>('[name="alliance-mail-to"]')
          ?.value ?? "";
      const body =
        form.querySelector<HTMLTextAreaElement>('[name="alliance-mail-body"]')
          ?.value ?? "";
      void doSendAllianceMail(to, body);
      return;
    }

    if (form.id === "alliance-war-capital-form") {
      ev.preventDefault();
      const planetId =
        form.querySelector<HTMLSelectElement>('[name="alliance-war-capital-planet"]')
          ?.value ?? "";
      if (planetId) void doSetWarCapital(planetId);
      return;
    }

    if (form.id === "alliance-donate-form") {
      ev.preventDefault();
      const planetId =
        form.querySelector<HTMLSelectElement>('[name="alliance-donate-planet"]')
          ?.value ?? "";
      const amount = (name: string) =>
        Number(
          form.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value ?? "0",
        );
      void doDonateAlliance(
        planetId,
        amount("alliance-donate-metal"),
        amount("alliance-donate-crystal"),
        amount("alliance-donate-deuterium"),
      );
      return;
    }
  });

  root.addEventListener("change", (ev) => {
    const el = ev.target;
    if (!(el instanceof HTMLSelectElement)) return;
    if (el.hasAttribute("data-season-title")) {
      void doSetSeasonTitle(el.value);
      return;
    }
    if (el.hasAttribute("data-season-skin")) {
      void doSetSeasonSkin(el.value);
    }
  });

  root.addEventListener("input", (ev) => {
    const el = ev.target;
    if (
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement
    ) {
      el.dataset.userEdited = "1";
    }
    if (el instanceof HTMLInputElement && el.matches("[data-colony-search]")) {
      setColonySearchQuery(el.value);
      if (session.view) applyColonyListToDom(root, session.view);
    }
    if (el instanceof HTMLInputElement && el.id === "commander") {
      session.joinDraft = el.value;
    }
    if (el instanceof HTMLInputElement && el.id === "auth-email") {
      session.emailDraft = el.value;
    }
    if (el instanceof HTMLInputElement && el.id === "auth-password") {
      session.passwordDraft = el.value;
    }
    if (
      el instanceof HTMLElement &&
      el.closest("[data-testid='logistics-panel']")
    ) {
      readLogisticsForm(root);
      clearLogisticsPreview();
    }
    if (
      el instanceof HTMLInputElement &&
      (el.id === "fortress-aim-galaxy" || el.id === "fortress-aim-system")
    ) {
      const form = el.closest("#fortress-relocate-form");
      const hint = root.querySelector<HTMLElement>(
        "[data-testid='fortress-landing-window']",
      );
      if (!form || !hint || !session.view) return;
      const g = Number(
        form.querySelector<HTMLInputElement>("#fortress-aim-galaxy")?.value ??
          0,
      );
      const s = Number(
        form.querySelector<HTMLInputElement>("#fortress-aim-system")?.value ??
          0,
      );
      const win = fortressRelocateLandingWindow(g, s);
      const cost = fortressRelocateDeutCost(session.view.planet.coords, g, s);
      hint.innerHTML = `Aim a system in an allowed galaxy. Landing window for current aim: <strong>${win.galaxy}:${win.systemMin}–${win.galaxy}:${win.systemMax}</strong> (±${MINI_FORTRESS_RELOCATE_ACCURACY} systems). Free mini slot on landing. Est. cost at current aim: ${fmt(cost)} deut.`;
    }
  });

  root.addEventListener("change", (ev) => {
    onResearchPayFromChange(ev.target);
    const el = ev.target;
    if (el instanceof HTMLElement && el.closest("[data-testid='logistics-panel']")) {
      readLogisticsForm(root);
      clearLogisticsPreview();
      schedulePaint();
    }
  });
}
