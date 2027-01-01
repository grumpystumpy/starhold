import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ACCOUNT_MENU,
  NAV_PAGES,
  NAV_SHORTCUTS,
  SHOP_TABS,
  ALLIANCE_TABS,
  accountMenuFromPath,
  allianceChatPollOpen,
  allianceMailFetchOpen,
  allianceMsgFromUrl,
  allianceTabFromUrl,
  navShortcutFor,
  pageFromPath,
  pathForPage,
  resolveNavPage,
  shopTabFromUrl,
} from "./nav";
import { createUniverse, joinUniverse, playerView } from "@starhold/game";
import { shopPageHtml } from "./render-shop";

describe("nav routes", () => {
  it("maps contract paths to pages", () => {
    assert.equal(pageFromPath("/"), "overview");
    assert.equal(pageFromPath("/overview"), "overview");
    assert.equal(pageFromPath("/goals"), "goals");
    assert.equal(pageFromPath("/buildings"), "buildings");
    assert.equal(pageFromPath("/defenses"), "defenses");
    assert.equal(pageFromPath("/shipyard"), "shipyard");
    assert.equal(pageFromPath("/research"), "research");
    assert.equal(pageFromPath("/fleet"), "fleet");
    assert.equal(pageFromPath("/simulator"), "simulator");
    assert.equal(pageFromPath("/galaxy"), "galaxy");
    assert.equal(pageFromPath("/shop"), "shop");
    assert.equal(pageFromPath("/officers"), "shop");
    assert.equal(pageFromPath("/skills"), "shop");
    assert.equal(pageFromPath("/highscore"), "highscore");
    assert.equal(pageFromPath("/alliances"), "alliances");
    assert.equal(pageFromPath("/seasons"), "seasons");
    assert.equal(pageFromPath("/messages"), "messages");
  });

  it("aliases Round 1 panel paths", () => {
    assert.equal(pageFromPath("/resources"), "buildings");
    assert.equal(pageFromPath("/facilities"), "buildings");
    assert.equal(pageFromPath("/defense"), "defenses");
    assert.equal(resolveNavPage("resources"), "buildings");
    assert.equal(resolveNavPage("defense"), "defenses");
  });

  it("does not expose Officers and Skills as top-level pages", () => {
    assert.ok(NAV_PAGES.includes("shop"));
    assert.ok(!(NAV_PAGES as readonly string[]).includes("officers"));
    assert.ok(!(NAV_PAGES as readonly string[]).includes("skills"));
    assert.deepEqual(SHOP_TABS, ["items", "resources", "officers", "skills", "market"]);
    assert.equal(shopTabFromUrl("/shop", "?shopTab=skills"), "skills");
    assert.equal(shopTabFromUrl("/shop", "?shopTab=market"), "market");
    assert.equal(shopTabFromUrl("/officers", ""), "officers");
    assert.equal(shopTabFromUrl("/skills", ""), "skills");
    assert.equal(shopTabFromUrl("/shop", ""), "items");
  });

  it("reads alliance sub-tabs from the URL", () => {
    assert.deepEqual(ALLIANCE_TABS, [
      "overview",
      "applications",
      "research",
      "command",
      "messaging",
      "settings",
    ]);
    assert.equal(allianceTabFromUrl("/alliances", "?allianceTab=research"), "research");
    assert.equal(allianceTabFromUrl("/alliances", "?allianceTab=command"), "command");
    assert.equal(allianceTabFromUrl("/alliances", "?allianceTab=nope"), "overview");
    assert.equal(allianceTabFromUrl("/alliances", ""), "overview");
    const previousStorage = globalThis.sessionStorage;
    const memory = new Map<string, string>();
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => {
          memory.set(key, value);
        },
      },
    });
    try {
      memory.set("starhold-alliance-tab", "settings");
      assert.equal(allianceTabFromUrl("/alliances", ""), "settings");
      assert.equal(allianceTabFromUrl("/alliances", "?allianceTab=nope"), "overview");
    } finally {
      Object.defineProperty(globalThis, "sessionStorage", {
        configurable: true,
        value: previousStorage,
      });
    }
    assert.equal(allianceMsgFromUrl("?allianceMsg=external"), "external");
    assert.equal(allianceMsgFromUrl(""), "internal");
    assert.equal(
      allianceChatPollOpen("alliances", "?allianceTab=messaging&allianceMsg=internal"),
      true,
    );
    assert.equal(
      allianceChatPollOpen("alliances", "?allianceTab=overview"),
      false,
    );
    assert.equal(
      allianceChatPollOpen("alliances", "?allianceTab=messaging&allianceMsg=external"),
      false,
    );
    assert.equal(
      allianceMailFetchOpen("alliances", "?allianceTab=messaging&allianceMsg=external"),
      true,
    );
    assert.equal(allianceMailFetchOpen("overview", "?allianceTab=messaging&allianceMsg=external"), false);
  });

  it("renders the existing Officers and Skills panels as Shop sub-tabs", () => {
    const universe = createUniverse("Shop UI", 8);
    const joined = joinUniverse(universe, "Shopper", 170_000_000);
    const view = playerView(universe, joined.player.id, 170_000_000);
    const officers = shopPageHtml(view, false, "officers");
    const skills = shopPageHtml(view, false, "skills");
    assert.match(officers, /data-testid="officers-panel"/);
    assert.equal((officers.match(/data-shop-tab=/g) ?? []).length, 5);
    assert.match(officers, /data-shop-tab="officers"/);
    assert.match(officers, /aria-selected="true"/);
    assert.match(skills, /data-testid="skills-panel"/);
    assert.match(skills, /data-shop-tab="skills"/);
    assert.match(skills, /aria-selected="true"/);
  });

  it("emits canonical paths for every nav page", () => {
    for (const page of NAV_PAGES) {
      assert.equal(pageFromPath(pathForPage(page)), page);
    }
  });

  it("lists every game page once for the desktop side nav", () => {
    // B7-240: the phone bar and More split is gone. The side nav is NAV_PAGES.
    const pages = [...NAV_PAGES];
    assert.equal(new Set(pages).size, pages.length);
    assert.equal(pages.length, 15);
    assert.deepEqual(pages, [
      "overview",
      "goals",
      "buildings",
      "defenses",
      "shipyard",
      "research",
      "empire",
      "fleet",
      "simulator",
      "galaxy",
      "shop",
      "highscore",
      "alliances",
      "seasons",
      "messages",
    ]);
    for (const page of NAV_PAGES) {
      assert.equal(pages.includes(page), true);
    }
    for (const id of ["overview", "fleet", "galaxy", "messages"]) {
      assert.equal(pages.includes(id), true);
    }
    assert.equal(accountMenuFromPath("/help"), "help");
    assert.equal(accountMenuFromPath("/help/"), "help");
    assert.equal(accountMenuFromPath("/credits"), "credits");
    assert.equal(accountMenuFromPath("/overview"), null);
    assert.equal(ACCOUNT_MENU.includes("help"), true);
    assert.equal(pages.includes("help" as (typeof pages)[number]), false);
    assert.deepEqual(
      NAV_SHORTCUTS.map((row) => [row.page, row.anchor, row.title]),
      [
        ["fleet", "fleet-movement", "Fleet movement"],
        ["research", "research-tree", "Tech tree"],
        ["buildings", "resource-energy-settings", "Resource and energy settings"],
      ],
    );
    assert.equal(navShortcutFor("fleet")?.id, "fleet-movement");
    assert.equal(navShortcutFor("galaxy"), null);
    assert.deepEqual(
      [
        "goals",
        "buildings",
        "defenses",
        "shipyard",
        "research",
        "empire",
        "simulator",
        "shop",
        "highscore",
        "alliances",
        "seasons",
      ].every((id) => pages.includes(id as (typeof pages)[number])),
      true,
    );
  });
});
