import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NAV_PAGES } from "./nav";
import { joinScreenHtml } from "./render-chrome-join";
import {
  accountNavHtml,
  recoverFormHtml,
  securityPageHtml,
  type SecurityPanelStatus,
} from "./render-security";

const status: SecurityPanelStatus = {
  email: "pilot@starhold.test",
  hasPassword: true,
  recoveryCodesRemaining: 3,
  createdAt: Date.UTC(2026, 0, 2, 3, 4),
  lastLoginAt: Date.UTC(2026, 0, 3, 5, 6),
};

describe("security page", () => {
  it("enhances every password target without changing the rendered markup", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../password-toggle.ts", import.meta.url)),
      "utf8",
    );
    assert.match(source, /#auth-password/);
    assert.match(source, /#password-reset-password/);
    assert.match(source, /#recover-password/);
    assert.match(source, /security-current-password/);
    assert.match(source, /security-next-password/);
    assert.match(source, /security-recovery-current/);
    assert.match(source, /aria-label/);
    assert.match(source, /aria-pressed/);
    assert.match(source, /MutationObserver/);

    const html = securityPageHtml(status, null, false);
    assert.match(html, /data-testid="security-current-password"/);
    assert.match(html, /data-testid="security-next-password"/);
    assert.match(html, /data-testid="security-recovery-current"/);
  });
  it("keeps security out of the game nav and shows it only when signed in", () => {
    assert.equal((NAV_PAGES as readonly string[]).includes("security"), false);
    assert.equal(accountNavHtml(false, false, "/security"), "");
    const link = accountNavHtml(true, true, "/security?playerId=p1");
    assert.match(link, /data-testid="nav-security"/);
    assert.match(link, /data-account-nav="security"/);
    assert.match(link, /class="nav-link active"/);
  });

  it("renders the password form, revoke control, and remaining codes", () => {
    const html = securityPageHtml(status, null, false, false, undefined, null, null, true);
    assert.match(html, /data-testid="security-password-form"/);
    assert.match(html, /data-testid="security-revoke-others"/);
    assert.match(html, /Sign out other devices/);
    assert.match(html, /data-testid="security-logout"/);
    assert.match(html, />Log out</);
    assert.match(html, /data-testid="security-recovery-generate"/);
    assert.match(html, /data-testid="agent-keys"/);
    assert.match(html, /data-testid="agent-key-create"/);
    assert.match(html, /Create agent key/);
    assert.match(html, /data-testid="security-recovery-remaining"/);
    assert.match(html, /Recovery codes left: 3/);
    assert.match(html, /pilot@starhold\.test/);
    assert.doesNotMatch(html, /data-testid="security-recovery-codes"/);
  });

  it("hides agent keys when the server says they are unavailable", () => {
    const html = securityPageHtml(status, null, false);
    assert.doesNotMatch(html, /data-testid="agent-keys"/);
    assert.doesNotMatch(html, /agent-key-form/);
    assert.doesNotMatch(html, /Create agent key/);
    assert.doesNotMatch(html, /Agent keys/);
    assert.doesNotMatch(html, /conclave/i);
    assert.doesNotMatch(html, /unlock/i);
    assert.doesNotMatch(html, /level/i);
  });

  it("shows only an existing key and Revoke when locked with a live key", () => {
    const html = securityPageHtml(
      status,
      null,
      false,
      false,
      undefined,
      [
        {
          id: "agk_old",
          prefix: "shk_abcd",
          label: "PlayerKiller",
          createdAt: 1,
          lastUsedAt: null,
          revokedAt: null,
        },
      ],
      null,
      false,
    );
    assert.match(html, /data-testid="agent-key-agk_old"/);
    assert.match(html, /data-testid="agent-key-revoke-agk_old"/);
    assert.match(html, />Revoke</);
    assert.doesNotMatch(html, /data-testid="agent-keys"/);
    assert.doesNotMatch(html, /data-testid="agent-key-form"/);
    assert.doesNotMatch(html, /data-testid="agent-key-create"/);
    assert.doesNotMatch(html, /Create agent key/);
    assert.doesNotMatch(html, /No agent keys yet/);
    assert.doesNotMatch(html, /A key lets a Grok Bot/);
    assert.doesNotMatch(html, /conclave/i);
    assert.doesNotMatch(html, /unlock/i);
  });

  it("shows the full agent key block when the server says it is available", () => {
    const html = securityPageHtml(status, null, false, false, undefined, null, null, true);
    assert.match(html, /data-testid="agent-keys"/);
    assert.match(html, /data-testid="agent-key-form"/);
    assert.match(html, /data-testid="agent-key-create"/);
    assert.match(html, /Create agent key/);
    assert.doesNotMatch(html, /conclave/i);
    assert.doesNotMatch(html, /unlock/i);
  });

  it("toggles vacation copy on the security page", () => {
    const off = securityPageHtml(status, null, false, false);
    assert.match(off, /data-testid="vacation-mode"/);
    assert.match(off, /data-testid="vacation-mode-state"/);
    assert.match(off, /Vacation mode is off/);
    assert.match(off, /data-vacation-mode="on"/);
    assert.match(off, /Turn on vacation mode/);
    const on = securityPageHtml(status, null, false, true);
    assert.match(on, /Vacation mode is on/);
    assert.match(on, /data-vacation-mode="off"/);
    assert.match(on, /Turn off vacation mode/);
    const busy = securityPageHtml(status, null, true, true);
    assert.match(busy, /data-testid="vacation-mode-toggle"[^>]*disabled/);
  });

  it("shows generated codes once with a copy hint", () => {
    const html = securityPageHtml(status, ["ABCD-EFGH", "IJKL-MNOP"], false);
    assert.match(html, /data-testid="security-recovery-codes"/);
    assert.match(html, /Copy these now\. They will not be shown again\./);
    assert.match(html, /ABCD-EFGH/);
    assert.match(html, /IJKL-MNOP/);
  });

  it("puts a forgot-password link and recover form on the join screen", () => {
    const recover = recoverFormHtml();
    assert.match(recover, /data-testid="recover-form"/);
    assert.match(recover, /data-testid="recover-email"/);
    assert.match(recover, /data-testid="recover-code"/);
    assert.match(recover, /data-testid="recover-password"/);
    assert.match(recover, /hidden/);

    const guest = joinScreenHtml({
      error: null,
      notice: null,
      busy: false,
      joinDraft: "",
    });
    assert.match(guest, /data-testid="auth-form"/);
    assert.match(guest, /data-testid="auth-forgot-link"/);
    assert.match(guest, /Forgot password\?/);
    assert.match(guest, /data-testid="recover-form"/);

    const signedIn = joinScreenHtml({
      error: null,
      notice: null,
      busy: false,
      joinDraft: "",
      accountEmail: "pilot@starhold.test",
    });
    assert.doesNotMatch(signedIn, /data-testid="auth-forgot-link"/);
    assert.doesNotMatch(signedIn, /data-testid="recover-form"/);
    assert.doesNotMatch(guest, /data-testid="auth-email-reset-link"/);
  });

  it("shows the email reset link only when the provider is on", () => {
    const off = joinScreenHtml({
      error: null,
      notice: null,
      busy: false,
      joinDraft: "",
      emailReset: false,
    });
    assert.match(off, /data-testid="auth-forgot-link"/);
    assert.match(off, /data-testid="recover-form"/);
    assert.doesNotMatch(off, /data-testid="auth-email-reset-link"/);
    assert.doesNotMatch(off, /Email me a reset link/);

    const on = joinScreenHtml({
      error: null,
      notice: null,
      busy: false,
      joinDraft: "",
      emailReset: true,
      oauthProviders: ["google"],
    });
    assert.match(on, /data-testid="oauth-google"/);
    assert.match(on, /data-testid="auth-forgot-link"/);
    assert.match(on, /Forgot password\?/);
    assert.match(on, /data-testid="recover-form"/);
    assert.match(on, /data-testid="auth-email-reset-link"/);
    assert.match(on, /Email me a reset link/);
    assert.match(on, /data-testid="email-reset-request-form"/);
    assert.match(on, /hidden/);

    const landing = joinScreenHtml({
      error: null,
      notice: null,
      busy: false,
      joinDraft: "",
      passwordResetToken: "tok_123",
    });
    assert.match(landing, /data-testid="password-reset-form"/);
    assert.match(landing, /data-testid="password-reset-password"/);
    assert.match(landing, /data-testid="password-reset-submit"/);
    assert.match(landing, /value="tok_123"/);
    assert.match(landing, /data-testid="auth-form"/);
  });

  it("shows created and last login in a pinned time zone with a zone label", () => {
    const utc = securityPageHtml(status, null, false, false, "UTC");
    assert.match(utc, /Created Jan 2, 2026, 3:04 AM UTC \(UTC\) · last login Jan 3, 2026, 5:06 AM UTC \(UTC\)/);
    assert.match(utc, /UTC/);
    assert.doesNotMatch(utc, /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);

    const chicago = securityPageHtml(status, null, false, false, "America/Chicago");
    assert.match(
      chicago,
      /Created Jan 1, 2026, 9:04 PM CST \(America\/Chicago\) · last login Jan 2, 2026, 11:06 PM CST \(America\/Chicago\)/,
    );
    assert.doesNotMatch(chicago, /Jan 2, 2026, 3:04 AM UTC/);
    assert.doesNotMatch(chicago, /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);

    const missing = securityPageHtml(
      { ...status, createdAt: 0, lastLoginAt: 0 },
      null,
      false,
      false,
      "UTC",
    );
    assert.match(missing, /Created — · last login —/);

    const fallback = securityPageHtml(status, null, false, false, "Not/AZone");
    assert.match(fallback, /Created Jan 2, 2026, 3:04 AM UTC \(UTC\) · last login Jan 3, 2026, 5:06 AM UTC \(UTC\)/);
  });
});
