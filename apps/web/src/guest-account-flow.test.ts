import "./test-dom";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createUniverse, joinUniverse, playerView, type ReleaseNoteEntry } from "@starhold/game";

import { session, PARKED_GUEST_KEY, SESSION_KEY } from "./session.js";
const { shellHtml, syncWhatsNewPopup, whatsNewHtml } = await import("./ui/render-shell.js");
const { flashHtml, joinScreenHtml } = await import("./ui/render-chrome-join.js");
const { doDismissWhatsNew } = await import("./main-actions-starshards.js");
const { backToGuestGame, adoptAccountForPlayer, confirmAccountSwitch, doLogin, doLogout, keepGuestCommander, openSaveProgress, stopPolling } = await import("./main-actions-session.js");
const {
  guestReleaseCovers,
  guestWhatsNewKey,
  rememberGuestWhatsNewDismiss,
  resetGuestWhatsNewForTests,
} = await import("./guest-whats-new.js");

class MemoryStorage {
  readonly items = new Map<string, string>();
  fail = false;
  getItem(key: string): string | null {
    if (this.fail) throw new Error("blocked");
    return this.items.has(key) ? this.items.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    if (this.fail) throw new Error("blocked");
    this.items.set(key, value);
  }
  removeItem(key: string): void {
    if (this.fail) throw new Error("blocked");
    this.items.delete(key);
  }
}

const storage = new MemoryStorage();
const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const fetchDescriptor = Object.getOwnPropertyDescriptor(globalThis, "fetch");

function installStorage(): void {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage,
  });
}

function resetSession(): void {
  session.account = null;
  session.view = null;
  session.busy = false;
  session.error = null;
  session.notice = null;
  session.flashUntil = 0;
  session.saveProgressOpen = false;
  session.pendingAccountSwitch = null;
  session.claimablePlayerId = null;
  session.accountMenu = null;
  session.phoneMoreOpen = false;
  session.inviteShareUrl = null;
  session.holdJoin = false;
  resetGuestWhatsNewForTests();
  storage.items.clear();
  storage.fail = false;
}

function guestView() {
  const now = 100_000_000;
  const universe = createUniverse("Guest flow", 1, 1, { lazySeed: true });
  const { player } = joinUniverse(universe, "Hold", now);
  const view = playerView(universe, player.id, now);
  return { universe, player, view };
}

function shellFor(view: ReturnType<typeof guestView>["view"]): string {
  return shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
}

function shellForError(view: ReturnType<typeof guestView>["view"], error: string): string {
  return shellHtml(view, { error, notice: null, busy: false }, "overview", "<div>Main</div>");
}

function fakeEl(testid: string | null) {
  const node: {
    testid: string | null;
    attrs: Record<string, string>;
    children: ReturnType<typeof fakeEl>[];
    parent: ReturnType<typeof fakeEl> | null;
    getAttribute: (name: string) => string | null;
    querySelector: (sel: string) => ReturnType<typeof fakeEl> | null;
    remove: () => void;
    insertAdjacentHTML: (where: string, html: string) => void;
  } = {
    testid,
    attrs: {},
    children: [],
    parent: null,
    getAttribute(name: string) {
      return this.attrs[name] ?? null;
    },
    querySelector(sel: string) {
      const id = /data-testid="([^"]+)"/.exec(sel)?.[1];
      if (!id) return null;
      if (this.testid === id) return this;
      for (const child of this.children) {
        const found = child.querySelector(sel);
        if (found) return found;
      }
      return null;
    },
    remove() {
      if (!this.parent) return;
      this.parent.children = this.parent.children.filter((child) => child !== this);
    },
    insertAdjacentHTML() {},
  };
  return node;
}

afterEach(() => {
  stopPolling();
  resetSession();
  if (storageDescriptor) {
    Object.defineProperty(globalThis, "localStorage", storageDescriptor);
  } else {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
  if (fetchDescriptor) {
    Object.defineProperty(globalThis, "fetch", fetchDescriptor);
  } else {
    delete (globalThis as { fetch?: unknown }).fetch;
  }
});

describe("guest what's new", () => {
  it("Got it sends no dismiss request and hides the popup", async () => {
    installStorage();
    resetSession();
    const { view } = guestView();
    assert.equal(view.whatsNew?.releaseId, "271");
    session.view = view;
    session.account = null;
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ error: "Sign in required." }), { status: 401 });
    }) as typeof fetch;
    await doDismissWhatsNew();
    assert.deepEqual(calls, []);
    assert.equal(session.error, null);
    assert.equal(session.notice, null);
    assert.doesNotMatch(whatsNewHtml(view, false), /data-testid="whats-new"/);
    assert.equal(storage.getItem(guestWhatsNewKey(view.player.id)), "271");
  });

  it("a stored dismissal hides the popup on the next render and on sync", () => {
    installStorage();
    resetSession();
    const { view } = guestView();
    const other = guestView();
    rememberGuestWhatsNewDismiss(view.player.id, "271");
    session.account = null;
    assert.doesNotMatch(shellFor(view), /data-testid="whats-new"/);
    assert.match(shellFor(other.view), /data-testid="whats-new"/);

    const popup = fakeEl("whats-new");
    popup.attrs["data-release-id"] = "271";
    const shell = fakeEl("game-shell");
    shell.children.push(popup);
    popup.parent = shell;
    const root = fakeEl(null);
    root.children.push(shell);
    shell.parent = root;
    syncWhatsNewPopup(root as unknown as ParentNode, view, false);
    assert.equal(shell.querySelector('[data-testid="whats-new"]'), null);
  });

  it("a newer release id shows the popup again", () => {
    const notes: ReleaseNoteEntry[] = [
      { id: "271", title: "What's new", items: ["older"] },
      { id: "272", title: "What's new", items: ["newer"] },
    ];
    assert.equal(guestReleaseCovers("271", "271", notes), true);
    assert.equal(guestReleaseCovers("271", "272", notes), false);
    assert.equal(guestReleaseCovers("272", "272", notes), true);
    assert.equal(guestReleaseCovers("nope", "271", notes), false);
  });

  it("blocked storage does not throw and still hides this visit", () => {
    installStorage();
    resetSession();
    const { view } = guestView();
    storage.fail = true;
    assert.doesNotThrow(() => rememberGuestWhatsNewDismiss(view.player.id, "271"));
    session.account = null;
    assert.doesNotMatch(whatsNewHtml(view, false), /data-testid="whats-new"/);
    resetGuestWhatsNewForTests();
    assert.match(whatsNewHtml(view, false), /data-testid="whats-new"/);
  });

  it("an account dismissal still calls the server", async () => {
    installStorage();
    resetSession();
    const { view } = guestView();
    session.view = view;
    session.account = { id: "acct", email: "ada@example.com", playerId: view.player.id };
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(
        JSON.stringify({ ...view, whatsNew: null }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;
    await doDismissWhatsNew();
    assert.equal(calls.length, 1);
    assert.match(calls[0]!, /\/api\/whats-new\/dismiss$/);
    assert.equal(session.error, null);
  });

  it("a brand-new guest sees the welcome card and Got it sends no request", async () => {
    installStorage();
    resetSession();
    const { view } = guestView();
    session.view = view;
    session.account = null;
    const before = whatsNewHtml(view, false);
    assert.match(before, /data-testid="welcome-card"/);
    assert.match(before, /data-testid="whats-new-dismiss"/);
    assert.match(before, /data-whats-new-dismiss/);
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ error: "Sign in required." }), { status: 401 });
    }) as typeof fetch;
    await doDismissWhatsNew();
    assert.deepEqual(calls, []);
    assert.equal(session.error, null);
    assert.doesNotMatch(whatsNewHtml(view, false), /data-testid="whats-new"/);
    assert.doesNotMatch(whatsNewHtml(view, false), /data-testid="welcome-card"/);
  });

  it("a signed-in new account sees the welcome card and a builder sees release notes", () => {
    installStorage();
    resetSession();
    const { universe, player, view } = guestView();
    session.account = { id: "acct", email: "ada@example.com", playerId: view.player.id };
    const welcome = whatsNewHtml(view, false);
    assert.match(welcome, /data-testid="welcome-card"/);
    assert.match(welcome, /data-whats-new-dismiss/);
    universe.planets[player.homePlanetId]!.buildings.researchLab = 1;
    const built = playerView(universe, player.id, view.now);
    const notes = whatsNewHtml(built, false);
    assert.doesNotMatch(notes, /data-testid="welcome-card"/);
    assert.match(notes, /data-testid="whats-new"/);
    assert.match(notes, /home screen/);
  });
});

describe("save your progress and log out", () => {
  it("shows Save your progress for guests only and Log out for signed-in players only", () => {
    installStorage();
    resetSession();
    const { view } = guestView();
    session.account = null;
    const guest = shellFor(view);
    assert.match(guest, /data-testid="nav-save-progress"/);
    assert.match(guest, /Save your progress/);
    // B7-240: Save your progress and Log out live on the desktop side nav only.
    assert.doesNotMatch(guest, /data-testid="phone-more-save-progress"/);
    assert.doesNotMatch(guest, /data-testid="nav-logout"/);
    assert.doesNotMatch(guest, /data-testid="phone-more-logout"/);

    session.account = { id: "acct", email: "ada@example.com", playerId: view.player.id };
    const signed = shellFor(view);
    assert.match(signed, /data-testid="nav-logout"/);
    assert.match(signed, />Log out</);
    assert.doesNotMatch(signed, /data-testid="phone-more-logout"/);
    assert.doesNotMatch(signed, /data-testid="nav-save-progress"/);
    assert.doesNotMatch(signed, /data-testid="phone-more-save-progress"/);
  });

  it("opens sign-up from Save your progress and Back to game keeps the guest", () => {
    installStorage();
    resetSession();
    const { view } = guestView();
    session.view = view;
    session.account = null;
    openSaveProgress();
    assert.equal(session.saveProgressOpen, true);
    assert.equal(session.claimablePlayerId, view.player.id);
    assert.equal(storage.getItem(SESSION_KEY), view.player.id);
    const html = joinScreenHtml({
      error: null,
      notice: null,
      busy: false,
      joinDraft: view.player.name,
      returnToGame: true,
    });
    assert.match(html, /data-testid="auth-signup-btn"/);
    assert.match(html, /data-testid="auth-login-btn"/);
    assert.match(html, /data-testid="back-to-game"/);
    assert.match(html, /data-testid="save-progress-note"/);
    assert.match(html, /Guest play stays on this browser only/);
    const named = joinScreenHtml({
      error: null,
      notice: null,
      busy: false,
      joinDraft: view.player.name,
      returnToGame: true,
      savingName: view.player.name,
    });
    assert.match(named, new RegExp(`Saving <strong>${view.player.name}</strong>`));
    assert.doesNotMatch(html, /data-testid="join-btn"/);
    backToGuestGame();
    assert.equal(session.saveProgressOpen, false);
    assert.equal(session.view?.player.id, view.player.id);
    assert.equal(storage.getItem(SESSION_KEY), view.player.id);
  });

  it("adds Sign up or log in on a guest Sign in required notice only", () => {
    installStorage();
    resetSession();
    const { view } = guestView();
    session.account = null;
    const guest = shellForError(view, "Sign in required.");
    assert.match(guest, /data-testid="flash-sign-in"/);
    assert.match(guest, /data-save-progress/);
    assert.match(guest, /Sign up or log in/);
    const guestJoin = joinScreenHtml({
      error: "Sign in required.",
      notice: null,
      busy: false,
      joinDraft: "",
    });
    assert.match(guestJoin, /data-testid="flash-sign-in"/);
    session.account = { id: "acct", email: "ada@example.com", playerId: "p1" };
    const signed = shellForError(view, "Sign in required.");
    assert.doesNotMatch(signed, /data-testid="flash-sign-in"/);
    assert.match(signed, /Sign in required\./);
    const signedJoin = joinScreenHtml({
      error: "Sign in required.",
      notice: null,
      busy: false,
      joinDraft: "",
      accountEmail: "ada@example.com",
    });
    assert.doesNotMatch(signedJoin, /data-testid="flash-sign-in"/);
    session.account = null;
    assert.doesNotMatch(shellForError(view, "Could not join."), /flash-sign-in/);
    assert.doesNotMatch(flashHtml("Sign in required.", null), /flash-sign-in/);
    assert.match(flashHtml("Sign in required.", null, true), /data-testid="flash-sign-in"/);
  });

  it("clears the saved player id and account after Log out", async () => {
    installStorage();
    resetSession();
    const { view } = guestView();
    session.view = view;
    session.account = { id: "acct", email: "ada@example.com", playerId: view.player.id };
    session.activePage = "overview";
    storage.setItem(SESSION_KEY, view.player.id);
    let href = `http://127.0.0.1:8791/overview?playerId=${view.player.id}&planet=${view.planet.id}`;
    const win = globalThis.window as Window & {
      location: { href: string; pathname: string; search: string; hash: string };
      history: { replaceState: (s: unknown, t: string, next: string) => void; pushState: (s: unknown, t: string, next: string) => void };
    };
    Object.defineProperty(win, "location", {
      configurable: true,
      value: {
        get href() { return href; },
        get pathname() { return new URL(href).pathname; },
        get search() { return new URL(href).search; },
        get hash() { return new URL(href).hash; },
      },
    });
    Object.defineProperty(win, "history", {
      configurable: true,
      value: {
        replaceState(_s: unknown, _t: string, next: string) {
          href = new URL(next, href).href;
        },
        pushState(_s: unknown, _t: string, next: string) {
          href = new URL(next, href).href;
        },
      },
    });
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;
    await doLogout();
    assert.ok(calls.some((url) => url.includes("/api/auth/logout")));
    assert.equal(session.account, null);
    assert.equal(session.view, null);
    assert.equal(storage.getItem(SESSION_KEY), null);
    assert.equal(new URL(href).searchParams.get("playerId"), null);
    assert.equal(session.notice, "Logged out.");
  });

  it("does not clear the session when Log out fails", async () => {
    installStorage();
    resetSession();
    const { view } = guestView();
    session.view = view;
    session.account = { id: "acct", email: "ada@example.com", playerId: view.player.id };
    storage.setItem(SESSION_KEY, view.player.id);
    globalThis.fetch = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    await doLogout();
    assert.equal(session.account?.id, "acct");
    assert.equal(session.view?.player.id, view.player.id);
    assert.equal(storage.getItem(SESSION_KEY), view.player.id);
    assert.match(session.error ?? "", /still signed in/);
  });

  it("restores Log out after reload only when the cookie owns this commander", async () => {
    installStorage();
    resetSession();
    const { view } = guestView();
    session.view = view;
    session.claimablePlayerId = view.player.id;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          account: { id: "acct", email: "ada@example.com", playerId: view.player.id },
          view: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;
    await adoptAccountForPlayer(view.player.id);
    assert.equal(session.account?.email, "ada@example.com");
    assert.equal(session.claimablePlayerId, null);

    resetSession();
    session.view = view;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          account: { id: "other", email: "other@example.com", playerId: "someone-else" },
          view: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;
    await adoptAccountForPlayer(view.player.id);
    assert.equal(session.account, null);

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ account: null, view: null }), { status: 401 })) as typeof fetch;
    await adoptAccountForPlayer(view.player.id);
    assert.equal(session.account, null);
    assert.equal(session.view?.player.id, view.player.id);
  });

  it("asks before a sign-in replaces a different guest, and both choices keep someone", async () => {
    installStorage();
    resetSession();
    const guest = guestView();
    const other = guestView();
    session.view = guest.view;
    session.saveProgressOpen = true;
    session.claimablePlayerId = guest.view.player.id;
    storage.setItem(SESSION_KEY, guest.view.player.id);
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("/api/auth/login")) {
        return new Response(
          JSON.stringify({
            ok: true,
            account: {
              id: "acct",
              email: "ada@example.com",
              playerId: other.view.player.id,
            },
            view: other.view,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/auth/logout")) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.includes("/api/state")) {
        return new Response(JSON.stringify(guest.view), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;
    await doLogin("ada@example.com", "password1");
    assert.equal(session.view?.player.id, guest.view.player.id);
    assert.equal(session.pendingAccountSwitch?.guestId, guest.view.player.id);
    assert.equal(session.pendingAccountSwitch?.view.player.id, other.view.player.id);
    assert.equal(storage.getItem(SESSION_KEY), guest.view.player.id);
    const choice = joinScreenHtml({
      error: null,
      notice: null,
      busy: false,
      joinDraft: "",
      accountEmail: "ada@example.com",
      accountSwitch: {
        accountName: other.view.player.name,
        guestName: guest.view.player.name,
      },
    });
    assert.match(choice, /data-testid="switch-to-account"/);
    assert.match(choice, /data-testid="keep-guest"/);
    assert.doesNotMatch(choice, /data-testid="join-btn"/);

    confirmAccountSwitch();
    assert.equal(session.pendingAccountSwitch, null);
    assert.equal(session.view?.player.id, other.view.player.id);
    assert.equal(storage.getItem(SESSION_KEY), other.view.player.id);
    assert.equal(storage.getItem(PARKED_GUEST_KEY), guest.view.player.id);
    const parked = joinScreenHtml({
      error: null,
      notice: null,
      busy: false,
      joinDraft: "",
      parkedGuestId: guest.view.player.id,
    });
    assert.match(parked, /data-testid="resume-parked-guest"/);

    session.view = guest.view;
    session.account = { id: "acct", email: "ada@example.com", playerId: other.view.player.id };
    session.pendingAccountSwitch = {
      view: other.view,
      guestId: guest.view.player.id,
      guestName: guest.view.player.name,
    };
    storage.setItem(SESSION_KEY, guest.view.player.id);
    await keepGuestCommander();
    assert.equal(session.account, null);
    assert.equal(session.pendingAccountSwitch, null);
    assert.equal(session.view?.player.id, guest.view.player.id);
    assert.equal(storage.getItem(SESSION_KEY), guest.view.player.id);
    assert.match(session.notice ?? "", /Still playing as/);
    assert.ok(calls.some((url) => url.includes("/api/auth/logout")));
  });

  it("copies a guest What's new dismissal onto the same commander at sign-in", async () => {
    installStorage();
    resetSession();
    const { view } = guestView();
    rememberGuestWhatsNewDismiss(view.player.id, "271");
    session.view = view;
    storage.setItem(SESSION_KEY, view.player.id);
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("/api/auth/login")) {
        return new Response(
          JSON.stringify({
            ok: true,
            account: { id: "acct", email: "ada@example.com", playerId: view.player.id },
            view,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/whats-new/dismiss")) {
        return new Response(JSON.stringify({ ...view, whatsNew: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;
    await doLogin("ada@example.com", "password1");
    assert.ok(calls.some((url) => url.includes("/api/whats-new/dismiss")));
    assert.equal(session.view?.player.id, view.player.id);
    assert.equal(session.view?.whatsNew ?? null, null);
    assert.equal(session.pendingAccountSwitch, null);
  });
});
