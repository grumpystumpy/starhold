import type {
  AcsPrefill,
  AllianceRecruitingEntry,
  BuildingId,
  DefenseId,
  PlayerView,
  ResearchId,
  ShipId,
} from "@starhold/game";
import type { AgentKeyRow, AuthAccount, SecurityStatus } from "./api";
import type { AccountMenuPage, NavPage } from "./ui/nav";
import type { FleetDraft } from "./ui/render-fleets-draft";

export const SESSION_KEY = "starhold.playerId";
/** Guest left behind when this browser switches to an account that already has a commander. */
export const PARKED_GUEST_KEY = "starhold.parkedGuestId";

export function readParkedGuestId(): string | null {
  try {
    const raw = localStorage.getItem(PARKED_GUEST_KEY);
    return raw && raw.trim() ? raw : null;
  } catch {
    return null;
  }
}
/** Keep reject/success flashes readable across background polls. */
export const FLASH_TTL_MS = 12_000;
/**
 * After pointerup, keep deferring full paints briefly so a click (or armed
 * pointerup action) can land before a background poll replaces the button.
 */
export const GESTURE_PAINT_GRACE_MS = 200;
export const MAX_BUILD_COUNT = 999_999;

const rootEl = document.querySelector<HTMLElement>("#app");
if (!rootEl) {
  throw new Error("#app missing");
}
export const root: HTMLElement = rootEl;

export const session = {
  view: null as PlayerView | null,
  error: null as string | null,
  notice: null as string | null,
  flashUntil: 0,
  busy: false,
  joinDraft: "",
  emailDraft: "",
  passwordDraft: "",
  /** Cookie session account (null = guest / anonymous). */
  account: null as AuthAccount | null,
  /** Account page (Security or Credits). Null stays on the game nav. */
  accountMenu: null as AccountMenuPage | null,
  security: null as SecurityStatus | null,
  /** Account id the security panel was loaded for. */
  securityFor: null as string | null,
  /** Plaintext recovery codes from the latest generate. Shown once. */
  recoveryCodes: null as string[] | null,
  agentKeys: null as AgentKeyRow[] | null,
  /** Server says this commander may mint a new agent key. */
  agentKeysAvailable: false,
  /** Plaintext agent key from the latest create. Shown once. */
  newAgentKey: null as string | null,
  /** Pending anonymous playerId offer for guest-save linking. */
  claimablePlayerId: null as string | null,
  pollTimer: undefined as number | undefined,
  /** No pointer, key, touch, scroll, or focus for the idle window. */
  idlePaused: false,
  flashTimer: undefined as number | undefined,
  /** Defer full paints while a pointer is down so polls cannot swallow clicks. */
  pointersDown: 0,
  paintQueued: false,
  handlersBound: false,
  gestureGraceUntil: 0,
  graceFlushTimer: undefined as number | undefined,
  /** Armed from pointerdown capture — survives button node replacement mid-gesture. */
  armedUpgrade: null as BuildingId | null,
  armedShip: null as ShipId | null,
  armedDefense: null as DefenseId | null,
  armedResearch: null as ResearchId | null,
  /** Mark-read armed the same way. `all` marks every unread alert. */
  armedEventRead: null as { kind: "one"; id: string } | { kind: "all" } | null,
  /** Last Galaxy-page scanner moons. The 30s poll does not refresh this list. */
  scannerMoons: null as PlayerView["scannerMoons"] | null,
  /** Opening Galaxy should load scanner moons on that page's state read. */
  galaxyScannersDue: false,
  /** Galaxy browser system override (null = follow active planet). */
  galaxySystem: null as number | null,
  /** Galaxy browser override (null = follow active planet). */
  galaxyGalaxy: null as number | null,
  /** Active routed page (synced to URL pathname). */
  activePage: "overview" as NavPage,
  /** Alliances-page directory from GET /api/alliance/list. Not part of the state poll. */
  alliancePageDirectory: null as AllianceRecruitingEntry[] | null,
  /** Request-mode apply panel open for this alliance id. */
  allianceRequestId: null as string | null,
  /** Fleet deep-link from Propose Joint Strike. Cleared once the form is armed. */
  pendingAcsPrefill: null as AcsPrefill | null,
  /** One-shot Fleet draft from a galaxy Colonize/Attack action. */
  pendingGalaxyFleetDraft: null as FleetDraft | null,
  /** One-shot Fleet draft from Send fleet away. Cleared once the form is armed. */
  pendingFleetSaveDraft: null as FleetDraft | null,
  /** Ignore duplicate click after pointerup already dispatched the armed action. */
  suppressClickUntil: 0,
  /** `?reset=` token for the email password-reset landing. Null hides the form. */
  passwordResetToken: null as string | null,
  /** `?invite=` code for a new home near a friend. Cleared after join. */
  inviteCode: null as string | null,
  /** Last invite URL, shown if the clipboard is unavailable. */
  inviteShareUrl: null as string | null,
  /** A 5xx or network failure must not offer a new commander. */
  holdJoin: false,
  /** Phone More sheet. A 30s state repaint must not close it. */
  phoneMoreOpen: false,
  /** Guest opened Save your progress. The view stays so Back to game can return. */
  saveProgressOpen: false,
  /**
   * Sign-in returned a different commander than the guest on this browser.
   * The guest view stays until they switch or keep it.
   */
  pendingAccountSwitch: null as null | {
    view: PlayerView;
    guestId: string;
    guestName: string;
  },
  /** Research page payer. UI only — not saved, not sent unless it is not the open world. */
  researchPayFromId: null as string | null,
  /**
   * Wall-clock ms. The first-launch banner paints until this time.
   * Not a save field.
   */
  firstLaunchUntil: 0,
};

let paintImpl: () => void = () => {};
let beforePaintImpl: () => void = () => {};

export function setPaintImpl(fn: () => void): void {
  paintImpl = fn;
}

export function setBeforePaintImpl(fn: () => void): void {
  beforePaintImpl = fn;
}

export function paintsDeferred(): boolean {
  return (
    session.pointersDown > 0 || Date.now() < session.gestureGraceUntil
  );
}

export function schedulePaint(): void {
  beforePaintImpl();
  if (paintsDeferred()) {
    session.paintQueued = true;
    return;
  }
  session.paintQueued = false;
  paintImpl();
}

/** Flush a poll paint that was deferred across a pointer gesture — after click. */
export function flushDeferredPaint(): void {
  if (paintsDeferred() || !session.paintQueued) return;
  session.paintQueued = false;
  beforePaintImpl();
  paintImpl();
}

export function armGestureGrace(): void {
  session.gestureGraceUntil = Date.now() + GESTURE_PAINT_GRACE_MS;
  if (session.graceFlushTimer !== undefined) {
    window.clearTimeout(session.graceFlushTimer);
  }
  session.graceFlushTimer = window.setTimeout(() => {
    session.graceFlushTimer = undefined;
    flushDeferredPaint();
  }, GESTURE_PAINT_GRACE_MS + 5);
}

export function setFlash(kind: "error" | "notice", message: string): void {
  if (kind === "error") {
    session.error = message;
    session.notice = null;
  } else {
    session.notice = message;
    session.error = null;
  }
  session.flashUntil = Date.now() + FLASH_TTL_MS;
  if (session.flashTimer !== undefined) window.clearTimeout(session.flashTimer);
  session.flashTimer = window.setTimeout(() => {
    if (Date.now() >= session.flashUntil) {
      session.error = null;
      session.notice = null;
      schedulePaint();
    }
  }, FLASH_TTL_MS + 50);
}

export function clearFlash(): void {
  session.error = null;
  session.notice = null;
  session.flashUntil = 0;
  if (session.flashTimer !== undefined) {
    window.clearTimeout(session.flashTimer);
    session.flashTimer = undefined;
  }
}

export function closestActionEl(
  target: EventTarget | null,
  selector: string,
): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  return target.closest<HTMLElement>(selector);
}

export function readShipCount(shipId: ShipId): number {
  const countInput = root.querySelector<HTMLInputElement>(
    `[data-ship-count="${shipId}"]`,
  );
  return Math.max(
    1,
    Math.min(MAX_BUILD_COUNT, Math.floor(Number(countInput?.value) || 1)),
  );
}

export function readDefenseCount(defenseId: DefenseId): number {
  const countInput = root.querySelector<HTMLInputElement>(
    `[data-defense-count="${defenseId}"]`,
  );
  return Math.max(
    1,
    Math.min(MAX_BUILD_COUNT, Math.floor(Number(countInput?.value) || 1)),
  );
}

/**
 * Drop join-only `commander` bootstrap param.
 * Deep-link `playerId` / `planet` are kept by `syncSessionUrl` after resume.
 */
export function stripJoinParams(): void {
  session.inviteCode = null;
  const url = new URL(window.location.href);
  let changed = false;
  for (const key of ["commander", "invite"]) {
    if (url.searchParams.has(key)) {
      url.searchParams.delete(key);
      changed = true;
    }
  }
  if (!changed) return;
  const next = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState({}, "", next || "/");
}
