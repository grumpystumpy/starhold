import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
  it("puts Help in the More sheet and leaves the bottom bar at four pages plus More", () => {
    session.account = null;
    session.accountMenu = null;
    session.phoneMoreOpen = true;
    const now = 100_000_000;
    const universe = createUniverse("PhoneHelp", 1, 1, { lazySeed: true });
    const { player } = joinUniverse(universe, "Guide", now);
    const view = playerView(universe, player.id, now);
    const html = shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
    const bar = html.slice(
      html.indexOf('data-testid="phone-bottom-nav"'),
      html.indexOf('data-testid="phone-more"'),
    );
    assert.equal((bar.match(/class="phone-nav-link/g) ?? []).length, 5);
    assert.match(bar, /data-testid="phone-nav-overview"/);
    assert.match(bar, /data-testid="phone-nav-fleet"/);
    assert.match(bar, /data-testid="phone-nav-galaxy"/);
    assert.match(bar, /data-testid="phone-nav-messages"/);
    assert.match(bar, /data-testid="phone-bottom-more"/);
    assert.doesNotMatch(bar, /data-account-nav="help"/);
    assert.doesNotMatch(bar, /Help/);
    assert.match(html, /data-testid="phone-more-help"/);
    assert.match(html, /data-account-nav="help"/);
    assert.match(html, />Help</);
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
  it("adds, updates, and removes the bottom-bar unread badge", () => {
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
      assert.equal(phone.badges.length, 1);
      assert.equal(side.badges[0]?.dataset.testid, "nav-messages-badge");
      assert.equal(phone.badges[0]?.dataset.testid, "phone-nav-messages-badge");
      assert.equal(side.badges[0]?.className, "nav-badge");
      assert.equal(side.badges[0]?.textContent, "1");
      assert.equal(phone.badges[0]?.textContent, "1");
      assert.equal(option.textContent, "Messages (1)");

      patchMessagesBadge(root as unknown as HTMLElement, unreadView(true, false));
      assert.equal(side.badges.length, 1);
      assert.equal(phone.badges.length, 1);
      assert.equal(side.badges[0]?.textContent, "2");
      assert.equal(phone.badges[0]?.textContent, "2");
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
