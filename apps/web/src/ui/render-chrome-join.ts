import { storageFillBarHtml, storageFillState, storageSubHtml, storageTileClasses } from "./storage-fill";
import {
  BUILDINGS,
  CHRONO_LATHE_RIG_FOUNDRY_REQ,
  CHRONO_LATHE_SHIPYARD_REQ,
  MANTLE_LOOM_LAB_REQ,
  MANTLE_LOOM_SOLAR_REQ,
  RIG_FOUNDRY_SHIPYARD_REQ,
  SHIPS,
  SHIP_ORDER,
  activeWreckField,
  buildingUpgradeSeconds,
  levelBonuses,
  previewBuildingUpgrade,
  salvageRepairSeconds,
  salvageRecoveryPercent,
  storageCap,
  type BuildingId,
  type BuildingPreviewMods,
  type PlayerView,
  type ShipId,
} from "@starhold/game";
import { BUILDING_ART, PLANET_ART } from "./assets";
import { iconFrame } from "./icon-frame";
import { exactResourceLine, fmt, fmtCost, fmtEta } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";
import { blockedActionNote, costTooltip } from "./render-tooltips";
import {
  actionLabel,
  buildingOutputDelta,
  costIconHtml,
  flavorLine,
  outputDelta,
  plateDetail,
  plateFace,
  prereqList,
  type PlateState,
  type PrereqRow,
} from "./item-catalog";
import { isItemSelected } from "./item-select";
import { recoverFormHtml } from "./render-security";
import { applyAffordLabel, type AffordEcon } from "./affordable";

export type JoinScreenState = {
  error: string | null;
  notice: string | null;
  busy: boolean;
  joinDraft: string;
  emailDraft?: string;
  passwordDraft?: string;
  accountEmail?: string | null;
  claimablePlayerId?: string | null;
  /** When set, OAuth buttons render for these provider ids. Omit to fetch once. */
  oauthProviders?: string[];
  /** Email reset link. Omitted until GET /api/auth/providers says it is on. */
  emailReset?: boolean;
  /** `?reset=` token. Renders the one-time password form. */
  passwordResetToken?: string | null;
  /** `?invite=` code. Hint only — a bad code still joins as usual. */
  inviteCode?: string | null;
  /** Guest opened Save your progress. Sign-up stays; a new commander name does not. */
  returnToGame?: boolean;
  /** Commander name shown on Save your progress. */
  savingName?: string | null;
  /** Sign-in owns a different commander than the guest on this browser. */
  accountSwitch?: { accountName: string; guestName: string } | null;
  /** Guest id parked after switching to an account that already had a commander. */
  parkedGuestId?: string | null;
};

/** Join / sign-in markup. Auth fields stay off once an account exists. */
const OAUTH_BUTTON_LABEL: Record<string, string> = {
  google: "Continue with Google",
  discord: "Continue with Discord",
  mock: "Continue with Mock",
};

let oauthProvidersCache: string[] | null = null;
let oauthProvidersPromise: Promise<string[]> | null = null;
let emailResetCache = false;

export function resetOAuthProvidersCacheForTests(): void {
  oauthProvidersCache = null;
  oauthProvidersPromise = null;
  emailResetCache = false;
}

export function peekOAuthProviders(): string[] | null {
  return oauthProvidersCache;
}

export function peekEmailReset(): boolean {
  return emailResetCache;
}

/** Cached public board slice. `null` means the lobby route failed. */
export type LobbyTeaser = {
  commanders: number;
  top: Array<{ rank: number; name: string; points: number }>;
};

const LOBBY_TOP = 5;
let lobbyCache: LobbyTeaser | null | undefined;
let lobbyPromise: Promise<LobbyTeaser | null> | null = null;

export function resetLobbyTeaserCacheForTests(): void {
  lobbyCache = undefined;
  lobbyPromise = null;
}

/** Commander count and the top names. Omits the mothership (not on the board row). */
export function lobbyTeaserHtml(lobby: LobbyTeaser): string {
  const rows = lobby.top.slice(0, LOBBY_TOP);
  const list = rows.length
    ? `<ol class="lobby-top" data-testid="lobby-top">${rows
        .map(
          (row) =>
            `<li data-testid="lobby-commander"><span class="lobby-rank">${fmt(row.rank)}</span><span class="lobby-name">${escapeHtml(row.name)}</span><span class="lobby-points">${fmt(row.points)}</span></li>`,
        )
        .join("")}</ol>`
    : "";
  const label = lobby.commanders === 1 ? "commander" : "commanders";
  return `<aside class="lobby-teaser" data-testid="lobby-teaser">
      <p data-testid="lobby-commander-count">${fmt(lobby.commanders)} ${label}</p>
      ${list}
    </aside>`;
}

function lobbyFromBody(body: unknown): LobbyTeaser | null {
  if (!body || typeof body !== "object") return null;
  const record = body as { commanders?: unknown; top?: unknown };
  if (typeof record.commanders !== "number" || !Number.isFinite(record.commanders)) {
    return null;
  }
  if (!Array.isArray(record.top)) return null;
  const top: LobbyTeaser["top"] = [];
  for (const item of record.top) {
    if (top.length >= LOBBY_TOP) break;
    if (!item || typeof item !== "object") continue;
    const row = item as { rank?: unknown; name?: unknown; points?: unknown };
    if (typeof row.name !== "string") continue;
    if (typeof row.points !== "number" || !Number.isFinite(row.points)) continue;
    top.push({
      rank:
        typeof row.rank === "number" && Number.isFinite(row.rank)
          ? row.rank
          : top.length + 1,
      name: row.name,
      points: row.points,
    });
  }
  return { commanders: record.commanders, top };
}

/** One fetch per page load. A failure leaves the join screen unchanged. */
export function loadLobbyTeaser(): Promise<LobbyTeaser | null> {
  if (lobbyCache !== undefined) return Promise.resolve(lobbyCache);
  if (!lobbyPromise) {
    lobbyPromise = fetch("/api/lobby", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return null;
        return lobbyFromBody(await res.json());
      })
      .catch(() => null)
      .then((value) => {
        lobbyCache = value;
        return value;
      });
  }
  return lobbyPromise;
}

function paintLobbyTeaser(root: HTMLElement, lobby: LobbyTeaser): void {
  if (root.querySelector("[data-testid='lobby-teaser']")) return;
  const panel = root.querySelector(".join-panel");
  if (!panel) return;
  panel.insertAdjacentHTML("afterbegin", lobbyTeaserHtml(lobby));
}

function lobbyHasCommanders(lobby: LobbyTeaser): boolean {
  return lobby.commanders > 0 || lobby.top.length > 0;
}

function queueLobbyTeaser(root: HTMLElement): void {
  if (lobbyCache && lobbyHasCommanders(lobbyCache)) {
    paintLobbyTeaser(root, lobbyCache);
    return;
  }
  if (lobbyCache !== undefined) return;
  void loadLobbyTeaser().then((lobby) => {
    if (!lobby || !lobbyHasCommanders(lobby)) return;
    if (!root.querySelector("#join-form")) return;
    paintLobbyTeaser(root, lobby);
  });
}

/** Buttons for configured providers only. An empty list renders nothing. */
export function oauthButtonsHtml(providers: readonly string[]): string {
  const buttons = providers.filter((provider) => provider in OAUTH_BUTTON_LABEL);
  if (buttons.length === 0) return "";
  return `<div class="join-row oauth-row" data-testid="oauth-buttons">${buttons
    .map(
      (provider) =>
        `<a class="oauth-btn" data-testid="oauth-${provider}" href="/api/auth/oauth/${provider}/start">${OAUTH_BUTTON_LABEL[provider]}</a>`,
    )
    .join("")}</div>`;
}

/** One fetch per page load. Failures hide the buttons. */
export function loadOAuthProviders(): Promise<string[]> {
  if (oauthProvidersCache) return Promise.resolve(oauthProvidersCache);
  if (!oauthProvidersPromise) {
    oauthProvidersPromise = fetch("/api/auth/providers", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return [] as string[];
        const body = (await res.json()) as { providers?: unknown; emailReset?: unknown };
        if (!Array.isArray(body.providers)) return [];
        emailResetCache = body.emailReset === true;
        return body.providers.filter((item): item is string => typeof item === "string");
      })
      .catch(() => [] as string[])
      .then((list) => {
        oauthProvidersCache = list;
        return list;
      });
  }
  return oauthProvidersPromise;
}

function paintOAuthButtons(root: HTMLElement, providers: readonly string[]): void {
  const html = oauthButtonsHtml(providers);
  const existing = root.querySelector("[data-testid='oauth-buttons']");
  if (!html) {
    existing?.remove();
    return;
  }
  if (existing) return;
  root.querySelector("#auth-form")?.insertAdjacentHTML("afterend", html);
}

function queueOAuthButtons(root: HTMLElement, state: JoinScreenState): void {
  if (state.accountEmail || state.oauthProviders) {
    paintEmailResetOffer(root, Boolean(state.emailReset));
    return;
  }
  const cached = peekOAuthProviders();
  if (cached) {
    paintOAuthButtons(root, cached);
    paintEmailResetOffer(root, Boolean(state.emailReset));
    return;
  }
  void loadOAuthProviders().then((list) => {
    if (!root.querySelector("#auth-form")) return;
    paintOAuthButtons(root, list);
    paintEmailResetOffer(root, Boolean(state.emailReset));
  });
}

/** Shown only when email reset is configured. Hidden form until the button is used. */
export function emailResetOfferHtml(): string {
  return `<div data-testid="email-reset-offer">
      <p class="hint"><button type="button" data-testid="auth-email-reset-link" data-auth-email-reset>Email me a reset link</button></p>
      <form id="email-reset-request-form" data-testid="email-reset-request-form" hidden>
        <label for="email-reset-address">Email</label>
        <div class="join-row" style="margin-top:0.5rem;flex-wrap:wrap;gap:0.5rem">
          <input id="email-reset-address" name="email" type="email" maxlength="254" placeholder="you@example.com" autocomplete="email" data-testid="email-reset-address" />
          <button type="submit" data-testid="email-reset-request-submit">Send reset link</button>
        </div>
      </form>
    </div>`;
}

export function passwordResetFormHtml(token: string): string {
  return `<form id="password-reset-form" data-testid="password-reset-form">
      <h2>Choose a new password</h2>
      <p class="hint">This reset link works once.</p>
      <input type="hidden" data-testid="password-reset-token" value="${escapeAttr(token)}" />
      <div class="join-row" style="margin-top:0.5rem;flex-wrap:wrap;gap:0.5rem">
        <input id="password-reset-password" name="password" type="password" minlength="8" maxlength="128" placeholder="new password (8+)" autocomplete="new-password" data-testid="password-reset-password" />
        <button type="submit" data-testid="password-reset-submit">Set new password</button>
      </div>
    </form>`;
}

function paintEmailResetOffer(root: HTMLElement, enabled = false): void {
  const existing = root.querySelector("[data-testid='email-reset-offer']");
  if (!enabled && !peekEmailReset()) {
    existing?.remove();
    return;
  }
  if (existing) return;
  const forgot = root.querySelector("[data-testid='auth-forgot-link']");
  forgot?.insertAdjacentHTML("afterend", emailResetOfferHtml());
}

export function joinScreenHtml(state: JoinScreenState): string {
  const signedIn = Boolean(state.accountEmail);
  const accountLine = state.accountEmail
    ? `<p class="hint" data-testid="account-email">Signed in as <strong>${escapeHtml(state.accountEmail)}</strong> — pick a commander name to enter.</p>`
    : "";
  const claimBlock =
    state.accountEmail && state.claimablePlayerId && !state.accountSwitch
      ? `<div class="join-row" style="margin-top:0.75rem">
          <button type="button" id="claim-btn" data-testid="claim-btn" data-claim-anonymous ${state.busy ? "disabled" : ""}>Claim guest save</button>
        </div>
        <p class="hint">Links local guest <code>${escapeHtml(state.claimablePlayerId)}</code> to this account. Closing the tab will keep progress via your sign-in cookie.</p>`
      : "";
  const joinLabel = signedIn
    ? "Commander name (linked to your account)"
    : "Commander name (guest)";
  const joinBtn = signedIn ? "Enter as signed-in" : "Enter universe";
  const resetBlock = state.passwordResetToken
    ? passwordResetFormHtml(state.passwordResetToken)
    : "";
  const inviteHint = state.inviteCode
    ? `<p class="hint" data-testid="invite-join-hint">A friend invited you. If that code is still good, your new home starts near theirs. Otherwise you join as usual.</p>`
    : "";
  const backBlock = state.returnToGame
    ? `<p class="hint" data-testid="save-progress-note">${state.savingName ? `Saving <strong>${escapeHtml(state.savingName)}</strong>. ` : ""}Guest play stays on this browser only.</p>
      <p class="join-row"><button type="button" data-back-to-game data-testid="back-to-game" ${state.busy ? "disabled" : ""}>Back to game</button></p>`
    : "";
  const switchBlock = state.accountSwitch
    ? `<div data-testid="account-switch">
        <p>This account already has commander <strong>${escapeHtml(state.accountSwitch.accountName)}</strong>. It cannot also claim guest <strong>${escapeHtml(state.accountSwitch.guestName)}</strong>.</p>
        <p class="join-row" style="flex-wrap:wrap;gap:0.5rem">
          <button type="button" data-switch-account data-testid="switch-to-account" ${state.busy ? "disabled" : ""}>Play as ${escapeHtml(state.accountSwitch.accountName)}</button>
          <button type="button" data-keep-guest data-testid="keep-guest" ${state.busy ? "disabled" : ""}>Keep playing as ${escapeHtml(state.accountSwitch.guestName)}</button>
        </p>
      </div>`
    : "";
  const parkedBlock =
    !signedIn && !state.returnToGame && !state.accountSwitch && state.parkedGuestId
      ? `<p class="hint" data-testid="parked-guest-note">A guest commander is still on this browser.</p>
      <p class="join-row"><button type="button" data-resume-parked-guest data-testid="resume-parked-guest" ${state.busy ? "disabled" : ""}>Resume guest commander</button></p>`
      : "";
  const authBlock = signedIn
    ? ""
    : `<hr style="margin:1.25rem 0;border:none;border-top:1px solid rgba(255,255,255,0.12)" />
      <form id="auth-form" data-testid="auth-form">
        <label for="auth-email">Email + password</label>
        <div class="join-row" style="margin-top:0.5rem;flex-wrap:wrap;gap:0.5rem">
          <input id="auth-email" name="email" type="email" maxlength="254" placeholder="you@example.com" autocomplete="email" data-testid="auth-email" value="${escapeAttr(state.emailDraft ?? "")}" />
          <input id="auth-password" name="password" type="password" minlength="8" maxlength="128" placeholder="password (8+)" autocomplete="current-password" data-testid="auth-password" value="${escapeAttr(state.passwordDraft ?? "")}" />
        </div>
        <div class="join-row" style="margin-top:0.5rem;gap:0.5rem">
          <button type="submit" id="auth-login-btn" data-testid="auth-login-btn" data-auth-action="login" ${state.busy ? "disabled" : ""}>Log in</button>
          <button type="submit" id="auth-signup-btn" data-testid="auth-signup-btn" data-auth-action="signup" ${state.busy ? "disabled" : ""}>Sign up</button>
        </div>
      </form>
      ${oauthButtonsHtml(state.oauthProviders ?? [])}
      <p class="hint"><button type="button" data-testid="auth-forgot-link" data-auth-forgot>Forgot password?</button></p>
      ${state.emailReset ? emailResetOfferHtml() : ""}
      ${recoverFormHtml()}
      <p class="hint">Sign up with email and password to keep this commander after you close the tab. Guest play stays on this browser only.</p>
`;

  return `
    <header class="join-hero">
      <img class="thumb thumb-hero" src="${PLANET_ART.rocky}" alt="Rocky world" width="72" height="72" />
      <div>
        <h1 class="brand">Starhold</h1>
        <p class="tagline">Mine the crust, raise the yard, launch hulls — and raid rival colonies.</p>
      </div>
    </header>
    <div id="join-install-slot" data-testid="join-install-slot"></div>
    <div data-flash-slot>${flashHtml(state.error, state.notice, !signedIn)}</div>
    <section class="join-panel">
      ${accountLine}
      ${switchBlock}
      ${backBlock}
      ${parkedBlock}
      ${inviteHint}
      ${resetBlock}
      ${state.returnToGame || state.accountSwitch ? "" : `<form id="join-form" data-testid="join-form">
        <label for="commander">${joinLabel}</label>
        <div class="join-row" style="margin-top:0.5rem">
          <input id="commander" name="commander" type="text" maxlength="24" placeholder="e.g. Mira Vale" autocomplete="nickname" data-testid="commander-input" value="${escapeAttr(state.joinDraft)}" />
          <button type="submit" id="join-btn" data-testid="join-btn" ${state.busy ? "disabled" : ""}>${joinBtn}</button>
        </div>
      </form>`}
      ${claimBlock}
      ${authBlock}
      <p class="hint"><a href="/credits" data-account-nav="credits" data-testid="join-credits">Art credits</a></p>
    </section>
  `;
}

/** Shown when resume failed with a 5xx or a network error. No join form. */
export function reconnectScreenHtml(state: {
  error: string | null;
  notice: string | null;
}): string {
  return `
    <header class="join-hero">
      <img class="thumb thumb-hero" src="${PLANET_ART.rocky}" alt="Rocky world" width="72" height="72" />
      <div>
        <h1 class="brand">Starhold</h1>
        <p class="tagline">Reconnecting to the universe…</p>
      </div>
    </header>
    <div id="join-install-slot" data-testid="join-install-slot"></div>
    <div data-flash-slot>${flashHtml(state.error, null)}</div>
    <section class="join-panel" data-testid="reconnect">
      <p>Couldn't sign in — try again</p>
    </section>
  `;
}

/** Keep the commander input mounted so automation / IME is not wiped by re-paints. */
export function renderJoin(root: HTMLElement, state: JoinScreenState): void {
  const existingForm = root.querySelector<HTMLFormElement>("#join-form");
  const existingInput = root.querySelector<HTMLInputElement>("#commander");
  const emailInput = root.querySelector<HTMLInputElement>("#auth-email");
  const passwordInput = root.querySelector<HTMLInputElement>("#auth-password");
  const hasAuthForm = Boolean(root.querySelector("#auth-form"));
  const hasAccountLine = Boolean(
    root.querySelector("[data-testid='account-email']"),
  );
  const hasClaimBtn = Boolean(root.querySelector("#claim-btn"));
  const wantClaim = Boolean(state.accountEmail && state.claimablePlayerId && !state.accountSwitch);
  const wantAuth = !state.accountEmail;
  const hasReset = Boolean(root.querySelector("#password-reset-form"));
  const wantReset = Boolean(state.passwordResetToken);
  const hasInviteHint = Boolean(
    root.querySelector("[data-testid='invite-join-hint']"),
  );
  const wantInviteHint = Boolean(state.inviteCode);
  const hasBack = Boolean(root.querySelector("[data-testid='back-to-game']"));
  const wantBack = Boolean(state.returnToGame);
  const hasSwitch = Boolean(root.querySelector("[data-testid='account-switch']"));
  const wantSwitch = Boolean(state.accountSwitch);
  const hasParked = Boolean(root.querySelector("[data-testid='resume-parked-guest']"));
  const wantParked = Boolean(
    !state.accountEmail && !state.returnToGame && !state.accountSwitch && state.parkedGuestId,
  );
  const structureOk =
    Boolean(existingForm && existingInput) === (!wantBack && !wantSwitch) &&
    hasAuthForm === wantAuth &&
    Boolean(state.accountEmail) === hasAccountLine &&
    wantClaim === hasClaimBtn &&
    hasReset === wantReset &&
    hasInviteHint === wantInviteHint &&
    hasBack === wantBack &&
    hasSwitch === wantSwitch &&
    hasParked === wantParked;

  if (structureOk) {
    patchFlash(root, state.error, state.notice, !state.accountEmail);
    const btn = root.querySelector<HTMLButtonElement>("#join-btn");
    if (btn) btn.disabled = state.busy;
    for (const id of [
      "auth-login-btn",
      "auth-signup-btn",
    ]) {
      const authBtn = root.querySelector<HTMLButtonElement>(`#${id}`);
      if (authBtn) authBtn.disabled = state.busy;
    }
    const claimBtn = root.querySelector<HTMLButtonElement>("#claim-btn");
    if (claimBtn) claimBtn.disabled = state.busy;
    const backBtn = root.querySelector<HTMLButtonElement>("[data-testid='back-to-game']");
    if (backBtn) backBtn.disabled = state.busy;
    const switchBtn = root.querySelector<HTMLButtonElement>("[data-testid='switch-to-account']");
    if (switchBtn) switchBtn.disabled = state.busy;
    const keepBtn = root.querySelector<HTMLButtonElement>("[data-testid='keep-guest']");
    if (keepBtn) keepBtn.disabled = state.busy;
    const parkedBtn = root.querySelector<HTMLButtonElement>("[data-testid='resume-parked-guest']");
    if (parkedBtn) parkedBtn.disabled = state.busy;
    if (
      existingInput &&
      document.activeElement !== existingInput &&
      state.joinDraft !== existingInput.value
    ) {
      existingInput.value = state.joinDraft;
    }
    if (
      emailInput &&
      document.activeElement !== emailInput &&
      (state.emailDraft ?? "") !== emailInput.value
    ) {
      emailInput.value = state.emailDraft ?? "";
    }
    if (
      passwordInput &&
      document.activeElement !== passwordInput &&
      (state.passwordDraft ?? "") !== passwordInput.value
    ) {
      passwordInput.value = state.passwordDraft ?? "";
    }
    queueOAuthButtons(root, state);
    queueLobbyTeaser(root);
    return;
  }

  root.innerHTML = joinScreenHtml({
    ...state,
    oauthProviders: state.oauthProviders ?? peekOAuthProviders() ?? [],
  });
  queueOAuthButtons(root, state);
  queueLobbyTeaser(root);

  if (state.returnToGame) {
    root.querySelector<HTMLInputElement>("#auth-email")?.focus();
    return;
  }
  const input = root.querySelector<HTMLInputElement>("#commander");
  input?.focus();
  if (input && state.joinDraft) {
    input.selectionStart = input.selectionEnd = input.value.length;
  }
}

function syncInput(input: HTMLInputElement | null, value: string): void {
  if (!input) return;
  if (document.activeElement === input) return;
  if (input.value !== value) input.value = value;
}

export function patchFlash(
  root: HTMLElement,
  error: string | null,
  notice: string | null,
  signInLink = false,
): void {
  let slot = root.querySelector<HTMLElement>("[data-flash-slot]");
  if (!slot) {
    slot = document.createElement("div");
    slot.dataset.flashSlot = "";
    const panel = root.querySelector(".join-panel, .topbar");
    if (panel?.parentElement) {
      panel.parentElement.insertBefore(slot, panel);
    } else {
      root.prepend(slot);
    }
  }
  slot.innerHTML = flashHtml(error, notice, signInLink);
}

export function flashHtml(
  error: string | null,
  notice: string | null,
  signInLink = false,
): string {
  if (error) {
    const signIn =
      signInLink && error === "Sign in required."
        ? ` <button type="button" class="flash-action" data-save-progress data-testid="flash-sign-in">Sign up or log in</button>`
        : "";
    return `<p class="flash flash-error" role="alert" aria-live="assertive" data-testid="flash-error">${escapeHtml(error)}${signIn} <button type="button" class="flash-dismiss" data-dismiss-flash aria-label="Dismiss">×</button></p>`;
  }
  if (notice) {
    return `<p class="flash flash-ok" role="status" aria-live="polite" data-testid="flash-ok">${escapeHtml(notice)} <button type="button" class="flash-dismiss" data-dismiss-flash aria-label="Dismiss">×</button></p>`;
  }
  return "";
}

const EXACT_RESOURCES = new Set(["metal", "crystal", "deuterium"]);

export function resBlock(
  cls: string,
  label: string,
  amount: number,
  perHour: number,
  cap: number,
  icon: string,
): string {
  const exact = EXACT_RESOURCES.has(cls);
  const exactName =
    cls === "metal" ? "Metal" : cls === "crystal" ? "Crystal" : "Deuterium";
  const exactAttrs = exact
    ? ` data-res-exact="${cls}" tabindex="0" aria-expanded="false" aria-controls="res-exact-${cls}"`
    : "";
  const exactHtml = exact
    ? `<span class="res-exact" id="res-exact-${cls}" data-testid="res-exact-${cls}" role="note" hidden><span class="res-exact-name">${exactName}</span> <span class="res-exact-figures">${escapeHtml(exactResourceLine(amount, cap, perHour))}</span></span>`
    : "";
  const state = storageFillState(amount, cap, perHour);
  const tileClass = storageTileClasses(`res ${cls}`, state);
  const sub = storageSubHtml(cls, perHour, cap, state);
  const fill = storageFillBarHtml(cls, amount, cap);
  return `
    <div class="${tileClass}" data-testid="res-${cls}"${exactAttrs}>
      <span class="res-head"><img class="icon" src="${icon}" alt="" width="28" height="28" /><span class="label">${label}</span></span>
      <span class="value">${fmt(amount)}</span>
      <span class="sub">${sub}</span>
      ${fill}
      ${exactHtml}
    </div>
  `;
}

function isRequirementLock(error: string): boolean {
  return (
    /needs /i.test(error) ||
    error.includes("cannot be built") ||
    error.includes("can only be built")
  );
}

/** Standing catalog gates. Shown even when the next upgrade is allowed. */
function buildingGateLines(
  id: BuildingId,
  planet: PlayerView["planet"],
): string[] {
  const have = (buildingId: BuildingId): number =>
    planet.buildings[buildingId] ?? 0;
  const need = (buildingId: BuildingId, required: number): string =>
    `${BUILDINGS[buildingId].name} L${fmt(required)}+ (current L${fmt(have(buildingId))})`;
  if (id === "sensorArray" || id === "jumpGate") {
    return [need("lunarBase", 1)];
  }
  if (id === "rigFoundry") {
    return [need("shipyard", RIG_FOUNDRY_SHIPYARD_REQ)];
  }
  if (id === "mantleLoom") {
    return [
      need("solarPlant", MANTLE_LOOM_SOLAR_REQ),
      need("researchLab", MANTLE_LOOM_LAB_REQ),
    ];
  }
  if (id === "chronoLathe") {
    return [
      need("shipyard", CHRONO_LATHE_SHIPYARD_REQ),
      need("rigFoundry", CHRONO_LATHE_RIG_FOUNDRY_REQ),
    ];
  }
  return [];
}

function buildingPrereqRows(id: BuildingId, planet: PlayerView["planet"]): PrereqRow[] {
  const have = (buildingId: BuildingId): number => planet.buildings[buildingId] ?? 0;
  const row = (buildingId: BuildingId, required: number): PrereqRow => ({
    label: `${BUILDINGS[buildingId].name} L${fmt(required)}+`,
    met: have(buildingId) >= required,
  });
  if (id === "sensorArray" || id === "jumpGate") return [row("lunarBase", 1)];
  if (id === "rigFoundry") return [row("shipyard", RIG_FOUNDRY_SHIPYARD_REQ)];
  if (id === "mantleLoom") {
    return [row("solarPlant", MANTLE_LOOM_SOLAR_REQ), row("researchLab", MANTLE_LOOM_LAB_REQ)];
  }
  if (id === "chronoLathe") {
    return [row("shipyard", CHRONO_LATHE_SHIPYARD_REQ), row("rigFoundry", CHRONO_LATHE_RIG_FOUNDRY_REQ)];
  }
  return [];
}

function upgradeButtonLabel(error: string | null): string {
  if (!error) return "Upgrade";
  if (isRequirementLock(error)) return "Locked";
  if (error.startsWith("Not enough")) return "Can't afford";
  if (error.includes("queue is full")) return "Queue full";
  if (error.includes("fields")) return "No fields";
  if (error.includes("maxed")) return "Maxed";
  return "Unavailable";
}

function wreckShipLine(ships: Partial<Record<ShipId, number>>): string {
  const parts: string[] = [];
  for (const id of SHIP_ORDER) {
    const n = Math.max(0, Math.floor(ships[id] ?? 0));
    if (n <= 0) continue;
    parts.push(`${fmt(n)}× ${SHIPS[id].name}`);
  }
  return parts.join(", ");
}

function wreckFieldHtml(
  id: BuildingId,
  planet: PlayerView["planet"],
  speed: number,
  now: number,
): string {
  if (id !== "salvageYard") return "";
  const field = activeWreckField(planet, now);
  if (!field) return "";
  const level = planet.buildings.salvageYard ?? 0;
  const hulls = wreckShipLine(field.ships);
  const repairing = Boolean(field.repair);
  const eta = repairing
    ? field.repair!.completesAt
    : field.expiresAt;
  const etaLabel = repairing ? "Repair finishes" : "Expires";
  const repairSecs = Math.max(
    1,
    Math.ceil(salvageRepairSeconds(field.ships, level) / Math.max(0.0001, speed || 1)),
  );
  const start = repairing
    ? ""
    : `<button type="button" data-salvage-repair="1" data-planet-id="${escapeAttr(planet.id)}" data-testid="salvage-start-repair">Start Repair</button>`;
  return `
    <div class="wreck-field" data-testid="wreck-field" data-wreck-expires="${field.expiresAt}" data-wreck-repair="${repairing ? "1" : "0"}">
      <p data-testid="wreck-ships">Recoverable: ${escapeHtml(hulls)} · ${fmt(salvageRecoveryPercent(level))}% at this yard</p>
      <p class="meta">${etaLabel} <span data-eta-until="${eta}" data-testid="wreck-eta">${fmtEta(Math.max(0, (eta - now) / 1000))}</span>${repairing ? "" : ` · repair ${fmtEta(repairSecs)}`}</p>
      <div class="wreck-actions">
        ${start}
        <button type="button" data-salvage-burn="1" data-planet-id="${escapeAttr(planet.id)}" data-testid="salvage-burn-wreck">Clear Wreck</button>
      </div>
    </div>`;
}

export function buildingRow(
  id: BuildingId,
  planet: PlayerView["planet"],
  player: PlayerView["player"],
  speed: number,
  now: number,
  _busy: boolean,
  mods?: BuildingPreviewMods & { timeMult?: number },
  energy?: { used: number; produced: number },
  econ?: AffordEcon,
): string {
  const def = BUILDINGS[id];
  const preview = previewBuildingUpgrade(planet, player, id, now, mods);
  const level = planet.buildings[id] ?? 0;
  const cost = preview.cost;
  const naniteLevel =
    id === "chronoLathe"
      ? 0
      : Math.max(0, Math.floor(planet.buildings.chronoLathe ?? 0));
  const rigLevel =
    id === "chronoLathe" || id === "rigFoundry"
      ? 0
      : Math.max(0, Math.floor(planet.buildings.rigFoundry ?? 0));
  const lb = levelBonuses(player.level ?? 1);
  const secs = Math.max(
    1,
    Math.ceil(
      (buildingUpgradeSeconds(id, preview.current, naniteLevel, rigLevel) *
        lb.buildTime *
        (mods?.timeMult ?? 1)) /
        speed,
    ),
  );
  // Disable only when the server would reject. Client busy stays clickable
  // so a second tap surfaces "Still applying…" instead of a silent no-op.
  const blocked = preview.ok ? null : preview.error;
  const afford = applyAffordLabel({
    label: upgradeButtonLabel(blocked),
    reason: blocked,
    cost,
    current: planet.resources,
    econ,
    now,
  });
  const label = afford.label;
  const shownReason = afford.reason;
  const storageLine =
    id === "metalStorage" || id === "crystalStorage" || id === "deutTank"
      ? `Capacity ${fmt(storageCap(level))} now, ${fmt(storageCap(preview.current + 1))} at the next level. Each level doubles the cap.`
      : null;
  let energyPreview: { text: string; deficit: boolean } | null = null;
  if (def.energyUsePerLevel && energy) {
    const nextUsed = energy.used + def.energyUsePerLevel;
    const isDeficit = nextUsed > energy.produced;
    const text = isDeficit
      ? `Energy ${fmt(energy.used)} → ${fmt(nextUsed)} / ${fmt(energy.produced)}, deficit`
      : `Energy ${fmt(energy.used)} → ${fmt(nextUsed)} / ${fmt(energy.produced)}`;
    energyPreview = { text, deficit: isDeficit };
  }
  const energyLine = energyPreview ? energyPreview.text : null;
  const tip = costTooltip({
    action: `Upgrade ${def.name} → L${fmt(preview.current + 1)}`,
    cost,
    timeSecs: secs,
    detail: [def.description, storageLine].filter(Boolean).join(" "),
    requires: [
      `Current L${fmt(level)}`,
      ...buildingGateLines(id, planet),
      ...(def.energyUsePerLevel
        ? [
            `Energy use +${fmt(def.energyUsePerLevel)}/level`,
            ...(energyLine ? [energyLine] : []),
          ]
        : []),
    ],
    blocked: shownReason,
    icon: BUILDING_ART[id],
  });
  const energyHtml = energyPreview
    ? ` · <span class="building-energy-preview${energyPreview.deficit ? " deficit" : ""}" data-testid="building-energy-preview-${id}">${escapeHtml(energyPreview.text)}</span>`
    : "";
  const wreckHtml = wreckFieldHtml(id, planet, speed, now);
  const selected = isItemSelected(`building:${id}`);
  const state: PlateState = label === "Locked" ? "locked" : blocked ? "dimmed" : "affordable";
  return `
    <article class="item item-thumb catalog-row" data-building-id="${id}" data-testid="building-${id}" data-item-key="building:${id}" data-item-state="${state}" data-selected="${selected ? "1" : "0"}">
      ${plateFace({
        kind: "building",
        id,
        selected,
        label: def.name,
        artHtml: iconFrame("building", `<img class="thumb" src="${BUILDING_ART[id]}" alt="${escapeAttr(def.name)}" width="48" height="48" />`),
        badgeHtml: `<span class="item-level-badge" data-testid="building-level-${id}">L${fmt(level)}</span>`,
      })}
      ${plateDetail(
        "building",
        id,
        BUILDING_ART[id],
        `<div class="item-detail-copy">
        <h3>${escapeHtml(def.name)} <span class="meta">L${fmt(level)}</span> ${tip.html}</h3>
        <p>${escapeHtml(def.description)}</p>
        <div class="meta">Next: ${costIconHtml(cost)} ${fmtCost(cost)} · ${fmtEta(secs)}${energyHtml}${storageLine ? `<span class="catalog-phone-extra"> · ${escapeHtml(storageLine)}</span>` : ""}</div>
        ${prereqList("building", id, buildingPrereqRows(id, planet))}
        ${outputDelta("building", id, buildingOutputDelta(id, level, def.produces, def.energyUsePerLevel))}
        ${flavorLine("building", id, def.description)}
        ${wreckHtml}
      </div>`,
      )}
      <div class="actions">
        <button type="button" data-upgrade="${id}" data-building-id="${id}" data-locked="${blocked ? "1" : "0"}" data-testid="upgrade-${id}" ${blocked ? "disabled" : ""} ${blocked ? `aria-describedby="blocked-upgrade-${id}"` : ""} title="${tip.title}">${actionLabel(label, "building", id, state === "affordable")}</button>
        ${blockedActionNote(`blocked-upgrade-${id}`, shownReason)}
      </div>
    </article>
  `;
}
