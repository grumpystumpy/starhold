import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  joinScreenHtml,
  reconnectScreenHtml,
  renderJoin,
  resetOAuthProvidersCacheForTests,
  type JoinScreenState,
} from "./render-chrome-join";
import { installMorphTestDom, uninstallMorphTestDom } from "./morph-dom-test-dom";

installMorphTestDom();
installInsertAdjacentHtml();
after(() => {
  uninstallMorphTestDom();
});

/** The join screen inserts OAuth buttons with insertAdjacentHTML. */
function installInsertAdjacentHtml(): void {
  const sample = document.createElement("div") as unknown as {
    insertAdjacentHTML?: unknown;
  };
  if (typeof sample.insertAdjacentHTML === "function") return;
  const proto = Object.getPrototypeOf(sample) as {
    insertAdjacentHTML: (position: string, html: string) => void;
  };
  proto.insertAdjacentHTML = function (
    this: {
      parentNode: { insertBefore(node: Node, ref: Node | null): void } | null;
      nextSibling: Node | null;
    },
    position: string,
    html: string,
  ) {
    if (position !== "afterend" || !this.parentNode) return;
    const holder = document.createElement("div");
    holder.innerHTML = html;
    const nodes = [...holder.childNodes];
    for (const node of nodes) this.parentNode.insertBefore(node, this.nextSibling);
  };
}

const base: JoinScreenState = {
  error: null,
  notice: null,
  busy: false,
  joinDraft: "",
};

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  resetOAuthProvidersCacheForTests();
  document.body.innerHTML = "";
});

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function collectedText(node: {
  textContent: string;
  childNodes: Array<{ textContent: string; childNodes: unknown[] }>;
}): string {
  if (node.childNodes.length === 0) return node.textContent;
  return node.childNodes
    .map((child) => collectedText(child as typeof node))
    .join("");
}

function mount(): HTMLElement {
  const root = document.createElement("div");
  document.body.append(root);
  return root as unknown as HTMLElement;
}

describe("join lobby teaser", () => {
  it("omits the public player list from the guest join screen", () => {
    const html = joinScreenHtml(base);
    assert.equal(html.includes('data-testid="lobby-teaser"'), false);
    assert.equal(html.includes('data-testid="lobby-top"'), false);
    assert.equal(html.includes('data-testid="lobby-commander"'), false);
    assert.equal(html.includes('data-testid="lobby-commander-count"'), false);
    assert.equal(html.includes("lobby-teaser"), false);
    assert.equal(html.includes("lobby-top"), false);
    assert.equal(html.includes("lobby-rank"), false);
    assert.equal(html.includes("lobby-name"), false);
    assert.equal(html.includes("lobby-points"), false);
    assert.equal((html.match(/lobby-commander/g) ?? []).length, 0);
    assert.match(html, /data-testid="join-form"/);
    assert.match(html, /data-testid="auth-form"/);
    assert.match(html, /data-testid="commander-input"/);
    assert.match(html, /data-testid="join-btn"/);
    assert.match(html, /Enter universe/);
  });

  it("omits the public player list from every join-screen variant", () => {
    const signedIn = joinScreenHtml({
      ...base,
      accountEmail: "pilot@starhold.test",
      oauthProviders: ["google"],
    });
    assert.equal(signedIn.includes("lobby-teaser"), false);
    assert.equal(signedIn.includes("lobby-top"), false);
    assert.equal(signedIn.includes("lobby-commander"), false);
    assert.equal(signedIn.includes("lobby-commander-count"), false);
    assert.match(signedIn, /data-testid="account-email"/);
    assert.doesNotMatch(signedIn, /data-testid="auth-form"/);

    const saving = joinScreenHtml({
      ...base,
      returnToGame: true,
      savingName: "Mira <Vale>",
    });
    assert.equal(saving.includes("lobby-teaser"), false);
    assert.equal(saving.includes("lobby-top"), false);
    assert.equal(saving.includes("lobby-commander"), false);
    assert.equal(saving.includes("lobby-commander-count"), false);
    assert.doesNotMatch(saving, /data-testid="join-form"/);
    assert.match(saving, /data-testid="back-to-game"/);
    assert.match(saving, /Mira &lt;Vale&gt;/);
    assert.doesNotMatch(saving, /<Vale>/);

    const switched = joinScreenHtml({
      ...base,
      accountSwitch: { accountName: "Ada", guestName: "Gus" },
    });
    assert.equal(switched.includes("lobby-teaser"), false);
    assert.equal(switched.includes("lobby-top"), false);
    assert.equal(switched.includes("lobby-commander"), false);
    assert.equal(switched.includes("lobby-commander-count"), false);
    assert.match(switched, /data-testid="account-switch"/);
    assert.doesNotMatch(switched, /data-testid="join-form"/);

    const parked = joinScreenHtml({ ...base, parkedGuestId: "guest_1" });
    assert.equal(parked.includes("lobby-teaser"), false);
    assert.equal(parked.includes("lobby-top"), false);
    assert.equal(parked.includes("lobby-commander"), false);
    assert.equal(parked.includes("lobby-commander-count"), false);
    assert.match(parked, /data-testid="resume-parked-guest"/);

    const invited = joinScreenHtml({ ...base, inviteCode: "ABCDEFGH" });
    assert.equal(invited.includes("lobby-teaser"), false);
    assert.equal(invited.includes("lobby-commander"), false);
    assert.match(invited, /data-testid="invite-join-hint"/);
    assert.match(invited, /data-testid="join-form"/);

    const reset = joinScreenHtml({ ...base, passwordResetToken: "tok" });
    assert.equal(reset.includes("lobby-teaser"), false);
    assert.equal(reset.includes("lobby-top"), false);
    assert.equal(reset.includes("lobby-commander"), false);
    assert.match(reset, /data-testid="password-reset-form"/);

    const reconnect = reconnectScreenHtml({ error: "offline", notice: null });
    assert.equal(reconnect.includes("lobby-teaser"), false);
    assert.equal(reconnect.includes("lobby-top"), false);
    assert.equal(reconnect.includes("lobby-commander"), false);
    assert.equal(reconnect.includes("lobby-commander-count"), false);
    assert.equal(reconnect.includes("lobby-rank"), false);
    assert.match(reconnect, /data-testid="reconnect"/);
    assert.doesNotMatch(reconnect, /data-testid="join-form"/);
  });

  it("does not fetch /api/lobby when the join screen renders or repaints", async () => {
    const urls: string[] = [];
    globalThis.fetch = async (input) => {
      urls.push(requestUrl(input));
      return new Response(
        JSON.stringify({
          commanders: 7,
          top: [
            { rank: 1, name: "ShouldNotRender", points: 1500 },
            { rank: 2, name: "Mira & Vale", points: 1200 },
            { rank: 3, name: "Cleo", points: 900 },
            { rank: 4, name: "Dax", points: 40 },
            { rank: 5, name: "Eve", points: 10 },
            { rank: 6, name: "HiddenSixth", points: 1 },
          ],
          providers: ["google"],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const root = mount();
    renderJoin(root, { ...base, oauthProviders: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(urls.length, 0);
    assert.equal(urls.includes("/api/lobby"), false);
    assert.equal(urls.filter((url) => url.includes("/api/lobby")).length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-teaser"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-top"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-commander"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-commander-count"]').length, 0);
    assert.equal(root.querySelectorAll(".lobby-teaser").length, 0);
    assert.equal(root.querySelectorAll(".lobby-top").length, 0);
    assert.equal(root.querySelectorAll(".lobby-rank").length, 0);
    assert.equal(root.querySelectorAll(".lobby-name").length, 0);
    assert.equal(root.querySelectorAll(".lobby-points").length, 0);
    assert.equal(root.querySelectorAll('[data-testid="join-form"]').length, 1);
    assert.equal(collectedText(root as unknown as Parameters<typeof collectedText>[0]).includes("ShouldNotRender"), false);
    assert.equal(collectedText(root as unknown as Parameters<typeof collectedText>[0]).includes("HiddenSixth"), false);
    assert.equal(collectedText(root as unknown as Parameters<typeof collectedText>[0]).includes("Mira & Vale"), false);

    renderJoin(root, { ...base, oauthProviders: [], joinDraft: "Nova" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(urls.length, 0);
    assert.equal(urls.filter((url) => url.includes("/api/lobby")).length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-teaser"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-top"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-commander"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-commander-count"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="join-form"]').length, 1);

    const signed = mount();
    renderJoin(signed, { ...base, accountEmail: "pilot@starhold.test" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(urls.length, 0);
    assert.equal(signed.querySelectorAll('[data-testid="lobby-teaser"]').length, 0);
    assert.equal(signed.querySelectorAll('[data-testid="lobby-commander"]').length, 0);
    assert.equal(signed.querySelectorAll('[data-testid="account-email"]').length, 1);
    assert.equal(signed.querySelectorAll('[data-testid="join-form"]').length, 1);
  });

  it("loads auth providers without requesting the public board", async () => {
    const urls: string[] = [];
    globalThis.fetch = async (input) => {
      const url = requestUrl(input);
      urls.push(url);
      assert.equal(url.includes("/api/lobby"), false);
      assert.notEqual(url, "/api/lobby");
      return new Response(
        JSON.stringify({
          providers: ["discord"],
          emailReset: false,
          commanders: 4,
          top: [{ rank: 1, name: "BoardName", points: 99 }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const root = mount();
    renderJoin(root, base);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(urls, ["/api/auth/providers"]);
    assert.equal(urls.filter((url) => url.includes("/api/lobby")).length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-teaser"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-top"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-commander"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-commander-count"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="oauth-discord"]').length, 1);
    assert.equal(collectedText(root as unknown as Parameters<typeof collectedText>[0]).includes("BoardName"), false);

    renderJoin(root, base);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(urls, ["/api/auth/providers"]);
    assert.equal(root.querySelectorAll('[data-testid="lobby-teaser"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-commander"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="oauth-discord"]').length, 1);
  });

  it("stays on the join screen when provider fetch fails", async () => {
    let calls = 0;
    globalThis.fetch = async (input) => {
      calls += 1;
      const url = requestUrl(input);
      assert.equal(url, "/api/auth/providers");
      assert.equal(url.includes("/api/lobby"), false);
      throw new Error("offline");
    };
    const root = mount();
    renderJoin(root, base);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(calls, 1);
    assert.equal(root.querySelectorAll('[data-testid="lobby-teaser"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-top"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-commander"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="lobby-commander-count"]').length, 0);
    assert.equal(root.querySelectorAll('[data-testid="join-form"]').length, 1);
    assert.equal(root.querySelectorAll('[data-testid="auth-form"]').length, 1);
    assert.equal(root.querySelectorAll('[data-testid="oauth-buttons"]').length, 0);
  });

  it("removes the unused lobby list rules from the base stylesheet", () => {
    const css = readFileSync(
      fileURLToPath(new URL("./styles-base.css", import.meta.url)),
      "utf8",
    );
    assert.equal(css.includes(".lobby-teaser"), false);
    assert.equal(css.includes(".lobby-top"), false);
    assert.equal(css.includes(".lobby-rank"), false);
    assert.equal(css.includes(".lobby-name"), false);
    assert.equal(css.includes(".lobby-points"), false);
    assert.equal(css.includes("lobby-commander"), false);
    assert.match(css, /\.join-panel \{/);
    assert.match(css, /\.join-row \{/);
  });

  it("uses the finished tagline and parks an install slot under the title", () => {
    const html = joinScreenHtml(base);
    assert.match(html, /Mine the crust, raise the yard, launch hulls — and raid rival colonies\./);
    assert.doesNotMatch(html, /open another tab for attacking another rival/);
    const hero = html.indexOf('class="join-hero"');
    const slot = html.indexOf('data-testid="join-install-slot"');
    const panel = html.indexOf('class="join-panel"');
    assert.ok(hero >= 0 && slot > hero && panel > slot);
    assert.equal(html.includes("lobby-teaser"), false);
    assert.equal(html.includes("lobby-top"), false);
    const reconnect = reconnectScreenHtml({ error: null, notice: null });
    assert.match(reconnect, /Reconnecting to the universe…/);
    assert.doesNotMatch(reconnect, /raid rival colonies/);
    assert.match(reconnect, /data-testid="join-install-slot"/);
    assert.equal(reconnect.includes("lobby-teaser"), false);
    assert.equal(reconnect.includes("lobby-commander"), false);
  });
});
