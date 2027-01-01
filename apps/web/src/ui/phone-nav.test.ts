import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createUniverse, joinUniverse, playerView, type PlayerView } from "@starhold/game";

const { root, session } = await import("../session.js");
const { shellHtml } = await import("./render-shell.js");
const { handleHelpClick } = await import("./render-help.js");
const { patchMessagesBadge, syncPhoneMore } = await import("./patch-chrome.js");
const { dismissPhoneMore, onShellKeydown, togglePhoneMore } = await import(
  "../main-handlers-click.js"
);

function unreadView(extra = false, read = false): PlayerView {
  const now = 100_000_000;
  const universe = createUniverse("BadgePatch", 1);
  const { player, planet } = joinUniverse(universe, "Defender", now);
  player.eventLog = [
    {
      id: "evt_keep",
      kind: "fleetReturn",
      createdAt: now + 1,
      readAt: read ? now + 2 : null,
      title: "Fleet returned",
      body: "home",
    },
  ];
  if (extra) {
    player.eventLog.push({
      id: "evt_two",
      kind: "fleetReturn",
      createdAt: now + 2,
      readAt: null,
      title: "Second",
      body: "home",
    });
  }
  return playerView(universe, player.id, now + 3);
}

type BadgeNode = {
  className: string;
  textContent: string;
  dataset: { testid?: string };
  remove: () => void;
};

function badgeHost(testid: string) {
  const badges: BadgeNode[] = [];
  return {
    dataset: { testid },
    badges,
    querySelector(sel: string) {
      const id = /data-testid="([^"]+)"/.exec(sel)?.[1];
      return badges.find((badge) => badge.dataset.testid === id) ?? null;
    },
    append(node: { className: string; textContent: string; dataset: { testid?: string } }) {
      const badge: BadgeNode = {
        className: node.className,
        textContent: node.textContent,
        dataset: node.dataset,
        remove() {
          const index = badges.indexOf(badge);
          if (index >= 0) badges.splice(index, 1);
        },
      };
      badges.push(badge);
    },
  };
}

describe("phone Help link", () => {
  it("puts Help in the desktop side nav with Overview, Fleet, Galaxy, and Messages", () => {
    // B7-240: Help and the former phone-bar pages stay reachable from the side nav.
    session.account = null;
    session.accountMenu = null;
    session.phoneMoreOpen = true;
    const now = 100_000_000;
    const universe = createUniverse("PhoneHelp", 1, 1, { lazySeed: true });
    const { player } = joinUniverse(universe, "Guide", now);
    const view = playerView(universe, player.id, now);
    const html = shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
    const nav = html.slice(
      html.indexOf('data-testid="side-nav"'),
      html.indexOf('class="shell-main"'),
    );
    assert.match(nav, /data-testid="nav-overview"/);
    assert.match(nav, /data-testid="nav-fleet"/);
    assert.match(nav, /data-testid="nav-galaxy"/);
    assert.match(nav, /data-testid="nav-messages"/);
    assert.match(nav, /data-account-nav="help"/);
    assert.match(nav, />Help</);
    assert.doesNotMatch(html, /data-testid="phone-bottom-nav"/);
    assert.doesNotMatch(html, /data-testid="phone-bottom-more"/);
    assert.doesNotMatch(html, /data-testid="phone-more-help"/);
    assert.doesNotMatch(html, /class="phone-nav-link/);
  });

  it("a Help click closes the More sheet and opens the guide without adding a bar item", () => {
    session.accountMenu = null;
    session.phoneMoreOpen = true;
    session.activePage = "overview";
    Object.assign(window, {
      location: {
        href: "http://starhold.local/overview",
        pathname: "/overview",
        search: "",
        hash: "",
      },
      history: { pushState() {}, replaceState() {} },
    });
    const sheetAttrs = new Map<string, string>();
    const buttonAttrs = new Map<string, string>([["aria-expanded", "true"]]);
    const previous = document.querySelector;
    document.querySelector = ((sel: string) => {
      if (sel === '[data-testid="phone-more"]') {
        return {
          toggleAttribute(name: string, force?: boolean) {
            const on = force ?? !sheetAttrs.has(name);
            if (on) sheetAttrs.set(name, "");
            else sheetAttrs.delete(name);
            return on;
          },
        };
      }
      if (sel === '[data-testid="phone-bottom-more"]') {
        return {
          setAttribute(name: string, value: string) {
            buttonAttrs.set(name, value);
          },
        };
      }
      return previous.call(document, sel);
    }) as typeof document.querySelector;
    const link = {
      closest(sel: string) {
        return sel === '[data-account-nav="help"]' ? link : null;
      },
    };
    let prevented = false;
    try {
      assert.equal(
        handleHelpClick({
          target: link as unknown as EventTarget,
          preventDefault() {
            prevented = true;
          },
        }),
        true,
      );
      assert.equal(prevented, true);
      assert.equal(session.phoneMoreOpen, false);
      assert.equal(session.accountMenu, "help");
      assert.equal(sheetAttrs.has("hidden"), true);
      assert.equal(buttonAttrs.get("aria-expanded"), "false");

      const back = {
        closest(sel: string) {
          return sel === "[data-help-back]" ? back : null;
        },
      };
      assert.equal(
        handleHelpClick({
          target: back as unknown as EventTarget,
          preventDefault() {},
        }),
        true,
      );
      assert.equal(session.accountMenu, null);
    } finally {
      document.querySelector = previous;
      session.accountMenu = null;
      session.phoneMoreOpen = false;
    }
  });
});

describe("phone More sheet state", () => {
  it("closes on navigate, backdrop, and Escape, and toggles open", () => {
    const sheetAttrs = new Map<string, string>([["hidden", ""]]);
    const buttonAttrs = new Map<string, string>([["aria-expanded", "false"]]);
    const sheet = {
      toggleAttribute(name: string, force?: boolean) {
        const on = force ?? !sheetAttrs.has(name);
        if (on) sheetAttrs.set(name, "");
        else sheetAttrs.delete(name);
        return on;
      },
      hasAttribute(name: string) {
        return sheetAttrs.has(name);
      },
    };
    const button = {
      setAttribute(name: string, value: string) {
        buttonAttrs.set(name, value);
      },
      getAttribute(name: string) {
        return buttonAttrs.get(name) ?? null;
      },
    };
    const previous = root.querySelector;
    root.querySelector = ((sel: string) => {
      if (sel === '[data-testid="phone-more"]') return sheet;
      if (sel === '[data-testid="phone-bottom-more"]') return button;
      return null;
    }) as typeof root.querySelector;

    try {
      session.phoneMoreOpen = false;
      togglePhoneMore();
      assert.equal(session.phoneMoreOpen, true);
      assert.equal(sheet.hasAttribute("hidden"), false);
      assert.equal(button.getAttribute("aria-expanded"), "true");
      assert.equal(dismissPhoneMore(), true);
      assert.equal(session.phoneMoreOpen, false);
      assert.equal(sheet.hasAttribute("hidden"), true);
      assert.equal(button.getAttribute("aria-expanded"), "false");
      assert.equal(dismissPhoneMore(), false);

      session.phoneMoreOpen = true;
      sheet.toggleAttribute("hidden", true);
      button.setAttribute("aria-expanded", "false");
      syncPhoneMore(root);
      assert.equal(sheet.hasAttribute("hidden"), false);
      assert.equal(button.getAttribute("aria-expanded"), "true");

      let prevented = false;
      onShellKeydown({
        key: "Enter",
        preventDefault() {
          prevented = true;
        },
      });
      assert.equal(session.phoneMoreOpen, true);
      assert.equal(prevented, false);
      onShellKeydown({
        key: "Escape",
        preventDefault() {
          prevented = true;
        },
      });
      assert.equal(session.phoneMoreOpen, false);
      assert.equal(sheet.hasAttribute("hidden"), true);
      assert.equal(button.getAttribute("aria-expanded"), "false");
      assert.equal(prevented, true);
    } finally {
      root.querySelector = previous;
      session.phoneMoreOpen = false;
    }
  });
});

describe("patchMessagesBadge", () => {
  it("adds, updates, and removes the side-nav unread badge", () => {
    // B7-240: the phone bar badge is gone. The side-nav badge still adds, updates, and removes.
    const side = badgeHost("nav-messages");
    const phone = badgeHost("phone-nav-messages");
    const option = { textContent: "Messages" };
    const root = {
      querySelector(sel: string) {
        if (sel === '[data-testid="nav-messages"]') return side;
        if (sel === '[data-testid="phone-nav-messages"]') return phone;
        if (sel === '[data-testid="nav-dropdown"] option[value="messages"]') return option;
        return null;
      },
    };
    const previous = document.createElement;
    document.createElement = ((tag: string) => {
      assert.equal(tag, "span");
      return { className: "", textContent: "", dataset: {} };
    }) as typeof document.createElement;

    try {
      patchMessagesBadge(root as unknown as HTMLElement, unreadView(false, false));
      assert.equal(side.badges.length, 1);
      assert.equal(phone.badges.length, 0);
      assert.equal(side.badges[0]?.dataset.testid, "nav-messages-badge");
      assert.equal(side.badges[0]?.className, "nav-badge");
      assert.equal(side.badges[0]?.textContent, "1");
      assert.equal(option.textContent, "Messages (1)");

      patchMessagesBadge(root as unknown as HTMLElement, unreadView(true, false));
      assert.equal(side.badges.length, 1);
      assert.equal(phone.badges.length, 0);
      assert.equal(side.badges[0]?.textContent, "2");
      assert.equal(option.textContent, "Messages (2)");

      patchMessagesBadge(root as unknown as HTMLElement, unreadView(false, true));
      assert.equal(side.badges.length, 0);
      assert.equal(phone.badges.length, 0);
      assert.equal(option.textContent, "Messages");
    } finally {
      document.createElement = previous;
      session.phoneMoreOpen = false;
    }
  });
});

describe("desktop frame at a 390px viewport", () => {
  it("keeps the scrollable 1280px desktop frame and side nav without a phone bottom nav", () => {
    const win = window as unknown as Record<string, unknown>;
    const keys = ["innerWidth", "innerHeight", "matchMedia"];
    const previous = new Map(keys.map((key) => [key, Object.getOwnPropertyDescriptor(win, key)]));
    const previousMore = session.phoneMoreOpen;

    function mediaMatches(query: string, width: number): boolean {
      return query.split(",").some((group) =>
        group.trim().split(/\s+and\s+/i).every((part) => {
          const condition = part.trim();
          const m = /^\(\s*(min|max)-width\s*:\s*([\d.]+)px\s*\)$/.exec(condition);
          if (m) return m[1] === "min" ? width >= Number(m[2]) : width <= Number(m[2]);
          return condition === "screen" || condition === "all";
        }),
      );
    }

    try {
      Object.assign(win, {
        innerWidth: 390,
        innerHeight: 844,
        matchMedia: (query: string) => ({ matches: mediaMatches(query, 390), media: query }),
      });
      session.phoneMoreOpen = true;
      const now = 100_000_000;
      const universe = createUniverse("NarrowDesktop", 1, 1, { lazySeed: true });
      const { player } = joinUniverse(universe, "Narrow", now);
      const view = playerView(universe, player.id, now);
      const html = shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");

      const sideStart = html.indexOf('data-testid="side-nav"');
      const mainStart = html.indexOf('class="shell-main"');
      const railStart = html.indexOf('data-testid="planet-switch"');
      assert.ok(sideStart >= 0 && sideStart < mainStart && mainStart < railStart);
      const side = html.slice(sideStart, mainStart);
      for (const id of ["overview", "fleet", "galaxy", "messages", "research", "shop"]) {
        assert.match(side, new RegExp(`data-testid="nav-${id}"`));
      }
      assert.equal((html.match(/data-testid="side-nav"/g) ?? []).length, 1);
      assert.doesNotMatch(html, /data-testid="phone-bottom-nav"|class="phone-bottom-nav|data-testid="phone-bottom-more"|class="phone-nav-link/);
      const sideTag = html.slice(html.lastIndexOf("<", sideStart), html.indexOf(">", sideStart) + 1);
      assert.doesNotMatch(sideTag, /\shidden(?:[\s=>])|display\s*:\s*none/);

      const styles = new Map<string, Record<string, string>>();
      function parse(css: string, active: boolean): void {
        let i = 0;
        while (i < css.length) {
          const open = css.indexOf("{", i);
          if (open < 0) break;
          let depth = 1;
          let close = open + 1;
          for (; close < css.length && depth > 0; close++) {
            if (css[close] === "{") depth++;
            else if (css[close] === "}") depth--;
          }
          const prelude = css.slice(i, open).split(";").pop()!.trim();
          const body = css.slice(open + 1, close - 1);
          if (active) {
            if (prelude.startsWith("@media")) {
              parse(body, mediaMatches(prelude.slice("@media".length), 390));
            } else if (!prelude.startsWith("@")) {
              for (const selector of prelude.split(",").map((part) => part.trim().replace(/\s+/g, " "))) {
                const declarations = styles.get(selector) ?? {};
                for (const declaration of body.split(";")) {
                  const colon = declaration.indexOf(":");
                  if (colon > 0) {
                    declarations[declaration.slice(0, colon).trim()] = declaration.slice(colon + 1).trim();
                  }
                }
                styles.set(selector, declarations);
              }
            }
          }
          i = close;
        }
      }
      function load(url: URL): void {
        const css = readFileSync(url, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
        for (const imported of css.matchAll(/@import\s+"([^"]+)";/g)) load(new URL(imported[1]!, url));
        parse(css, true);
      }
      load(new URL("./styles.css", import.meta.url));

      assert.equal(styles.get("html")?.["min-width"], "1280px");
      assert.equal(styles.get(".shell-body")?.display, "grid");
      assert.equal(styles.get(".shell-body")?.["grid-template-columns"], "11rem minmax(0, 1fr) 12.5rem");
      assert.ok(styles.has(".side-nav"));
      assert.notEqual(styles.get(".side-nav")?.display, "none");
      assert.notEqual(styles.get(".side-nav")?.visibility, "hidden");
      assert.notEqual(styles.get(".planet-rail")?.display, "none");
      assert.equal(styles.get("body")?.["overflow-x"], "auto");
      assert.equal(styles.get("body")?.["overflow-y"], "auto");

      const index = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
      const viewport = [...index.matchAll(/<script>([\s\S]*?)<\/script>/g)]
        .map((m) => m[1]!)
        .find((script) => script.includes("starhold-viewport"));
      assert.ok(viewport);
      const initial = /id="starhold-viewport"[\s\S]*?content="([^"]+)"/.exec(index)?.[1];
      assert.ok(initial);
      for (const webdriver of [false, true]) {
        let actual = initial;
        runInNewContext(viewport, {
          navigator: { webdriver },
          window: { innerWidth: 390, screen: { width: 390 } },
            screen: { width: 390 },
          document: {
            getElementById: (id: string) => id === "starhold-viewport"
              ? { setAttribute: (_name: string, value: string) => { actual = value; } }
              : null,
          },
        });
        assert.equal(actual, webdriver ? initial : initial.replace("width=device-width", "width=1280"));
        assert.match(actual, /user-scalable=yes/);
        assert.match(actual, /maximum-scale=5/);
      }
    } finally {
      for (const key of keys) {
        const descriptor = previous.get(key);
        if (descriptor) Object.defineProperty(win, key, descriptor);
        else delete win[key];
      }
      session.phoneMoreOpen = previousMore;
    }
  });
});
