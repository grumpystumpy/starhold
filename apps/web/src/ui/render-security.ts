import { ACCOUNT_MENU_LABELS, ACCOUNT_MENU_PATHS } from "./nav";
import { escapeHtml } from "./render-escape";

export interface SecurityPanelStatus {
  email: string;
  hasPassword: boolean;
  recoveryCodesRemaining: number;
  createdAt: number;
  lastLoginAt: number;
}

export interface AgentKeyListItem {
  id: string;
  prefix: string;
  label: string;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
}

function securityTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function formatInZone(ts: number, timeZone: string): string | null {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date(ts));
  } catch {
    return null;
  }
}

export function formatSecurityWhen(ts: number, timeZone?: string): string {
  if (!ts) return "—";
  const zone = timeZone || securityTimeZone();
  const local = formatInZone(ts, zone);
  if (local) return `${local} (${zone})`;
  const utc = formatInZone(ts, "UTC");
  if (utc) return `${utc} (UTC)`;
  return `${new Date(ts).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function vacationModeHtml(on: boolean, busy: boolean): string {
  const state = on ? "Vacation mode is on." : "Vacation mode is off.";
  const label = on ? "Turn off vacation mode" : "Turn on vacation mode";
  const next = on ? "off" : "on";
  return `
    <div data-testid="vacation-mode">
      <h3>Vacation mode</h3>
      <p data-testid="vacation-mode-state">${state}</p>
      <p class="hint">While it is on, your fleets already out finish and return home, and you cannot send new fleets. Attacks already on the way still arrive, including a Joint Strike that was already open. New attacks cannot be sent. Pirate raids skip you.</p>
      <button type="button" data-vacation-mode="${next}" data-testid="vacation-mode-toggle" ${busy ? "disabled" : ""}>${label}</button>
    </div>`;
}

function logoutThisDeviceHtml(busy: boolean): string {
  return `<p style="margin-top:1rem"><button type="button" data-logout data-testid="security-logout" ${busy ? "disabled" : ""}>Log out</button></p>
      <p class="hint">Logs this device out and returns to the sign-in screen.</p>`;
}
export function accountNavHtml(signedIn: boolean, active: boolean, href: string): string {
  if (!signedIn) return "";
  return `<li><a href="${escapeHtml(href)}" class="nav-link${active ? " active" : ""}" data-account-nav="security" data-testid="nav-security">${ACCOUNT_MENU_LABELS.security}</a></li>`;
}

function agentKeysHtml(
  keys: readonly AgentKeyListItem[] | null,
  freshKey: string | null,
  busy: boolean,
  available: boolean,
): string {
  const live = (keys ?? []).filter((row) => row.revokedAt == null);
  const list =
    live.length === 0
      ? ""
      : `<ul data-testid="agent-keys-list">${live
          .map(
            (row) => `<li data-testid="agent-key-${escapeHtml(row.id)}">
              <code>${escapeHtml(row.prefix)}…</code> ${escapeHtml(row.label)}
              <button type="button" data-agent-key-revoke="${escapeHtml(row.id)}" data-testid="agent-key-revoke-${escapeHtml(row.id)}" ${busy ? "disabled" : ""}>Revoke</button>
            </li>`,
          )
          .join("")}</ul>`;
  if (!available) {
    if (live.length === 0) return "";
    return list;
  }
  const empty =
    live.length === 0
      ? `<p class="hint" data-testid="agent-keys-empty">No agent keys yet.</p>`
      : list;
  const once = freshKey
    ? `<p data-testid="agent-key-once">Copy this key now. It will not be shown again.</p>
       <p><code data-testid="agent-key-plaintext">${escapeHtml(freshKey)}</code></p>`
    : "";
  return `
    <div data-testid="agent-keys">
      <h3>Agent keys</h3>
      <p class="hint">A key lets a Grok Bot play this commander through the MCP connector. It cannot change your password, email, or account. Revoke a key to cut that bot off.</p>
      ${once}
      ${empty}
      <form id="agent-key-form" data-testid="agent-key-form">
        <div class="join-row" style="flex-wrap:wrap;gap:0.5rem">
          <input type="text" maxlength="40" placeholder="Label" data-testid="agent-key-label" ${busy ? "disabled" : ""} />
          <button type="submit" data-testid="agent-key-create" ${busy ? "disabled" : ""}>Create agent key</button>
        </div>
      </form>
    </div>`;
}

export function securityPageHtml(
  status: SecurityPanelStatus | null,
  codes: readonly string[] | null,
  busy: boolean,
  vacationOn = false,
  timeZone?: string,
  agentKeys: readonly AgentKeyListItem[] | null = null,
  freshAgentKey: string | null = null,
  agentKeysAvailable = false,
): string {
  const vacation = vacationModeHtml(vacationOn, busy);
  const keys = agentKeysHtml(agentKeys, freshAgentKey, busy, agentKeysAvailable);
  if (!status) {
    return `<section class="panel" data-testid="security-panel"><h2>Security</h2><p>Loading security…</p>${keys}${vacation}${logoutThisDeviceHtml(busy)}</section>`;
  }
  const codeBlock =
    codes && codes.length > 0
      ? `<div data-testid="security-recovery-codes">
          <p class="hint">Copy these now. They will not be shown again.</p>
          <ul>${codes.map((code) => `<li><code>${escapeHtml(code)}</code></li>`).join("")}</ul>
        </div>`
      : "";
  return `
    <section class="panel" data-testid="security-panel">
      <h2>Security</h2>
      <p data-testid="security-email">Signed in as <strong>${escapeHtml(status.email)}</strong></p>
      <p class="hint" data-testid="security-timestamps">Created ${formatSecurityWhen(status.createdAt, timeZone)} · last login ${formatSecurityWhen(status.lastLoginAt, timeZone)}</p>
      <p data-testid="security-recovery-remaining">Recovery codes left: ${status.recoveryCodesRemaining}</p>
      ${status.hasPassword ? "" : `<p class="hint">This account has no password yet. Use a recovery code on the sign-in screen.</p>`}
      <form id="security-password-form" data-testid="security-password-form">
        <h3>Change password</h3>
        <div class="join-row" style="flex-wrap:wrap;gap:0.5rem">
          <input type="password" autocomplete="current-password" minlength="8" maxlength="128" placeholder="Current password" data-testid="security-current-password" ${busy ? "disabled" : ""} />
          <input type="password" autocomplete="new-password" minlength="8" maxlength="128" placeholder="New password" data-testid="security-next-password" ${busy ? "disabled" : ""} />
          <button type="submit" data-testid="security-password-submit" ${busy ? "disabled" : ""}>Change password</button>
        </div>
      </form>
      <p style="margin-top:1rem">
        <button type="button" data-security-revoke data-testid="security-revoke-others" ${busy ? "disabled" : ""}>Sign out other devices</button>
      </p>
      <form id="security-recovery-form" data-testid="security-recovery-form">
        <h3>Recovery codes</h3>
        <p class="hint">Generating new codes invalidates the previous ones. Each code works once.</p>
        <div class="join-row" style="flex-wrap:wrap;gap:0.5rem">
          <input type="password" autocomplete="current-password" placeholder="Current password" data-testid="security-recovery-current" ${busy ? "disabled" : ""} />
          <button type="submit" data-testid="security-recovery-generate" ${busy ? "disabled" : ""}>Generate recovery codes</button>
        </div>
      </form>
      ${codeBlock}
      ${keys}
      ${vacation}
      ${logoutThisDeviceHtml(busy)}
    </section>`;
}

/** Join-screen recovery. Hidden until Forgot password? is used. */
export function recoverFormHtml(): string {
  return `
    <form id="recover-form" data-testid="recover-form" hidden>
      <label for="recover-email">Email</label>
      <div class="join-row" style="margin-top:0.5rem;flex-wrap:wrap;gap:0.5rem">
        <input id="recover-email" name="email" type="email" maxlength="254" placeholder="you@example.com" autocomplete="email" data-testid="recover-email" />
        <input id="recover-code" name="code" type="text" maxlength="32" placeholder="recovery code" autocomplete="off" data-testid="recover-code" />
        <input id="recover-password" name="password" type="password" minlength="8" maxlength="128" placeholder="new password (8+)" autocomplete="new-password" data-testid="recover-password" />
      </div>
      <div class="join-row" style="margin-top:0.5rem">
        <button type="submit" data-testid="recover-submit">Set new password</button>
      </div>
    </form>`;
}

export function securityHref(pathQuery: string): string {
  return `${ACCOUNT_MENU_PATHS.security}${pathQuery}`;
}
