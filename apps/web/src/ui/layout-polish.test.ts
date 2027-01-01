import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RESEARCH_ORDER, type PlayerView } from "@starhold/game";
import { readFileSync } from "node:fs";
import { buildingRow, resBlock } from "./render-chrome-join";
import { defenseRow, researchRow, shipRow } from "./render-chrome-rows";
import { messagesPageHtml, setInboxFilter, setReportCategory } from "./render-messages";
import { pageHtml } from "./render-pages";
import { setSelectedItemKey } from "./item-select";
import { setResearchViewForTests } from "../research-view";

function overviewView(): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: {
      id: "p1",
      name: "Commander",
      cosmetics: {},
      research: {},
      researchQueue: [],
    },
    planet: {
      id: "home",
      name: "Home",
      kind: "planet",
      coords: { galaxy: 1, system: 1, slot: 1 },
      resources: { metal: 2500, crystal: 400, deuterium: 50 },
      buildings: { metalMine: 1, researchLab: 1, shipyard: 1 },
      ships: { scout: 1 },
      defenses: { laserBattery: 1 },
      buildQueue: [],
      shipQueue: [],
      defenseQueue: [],
    },
    planetArt: { artId: "earth", artUrl: "", artThumbUrl: "" },
    ownedPlanets: [],
    economy: {
      fields: { used: 1, cap: 100, remaining: 99 },
      positionMult: { metal: 1, crystal: 1, deuterium: 1, energy: 1 },
      energy: { factor: 1, produced: 100, used: 50 },
      temperatureK: 250,
    },
    goals: [],
    universe: { speed: 1, fleetSpeed: 1, name: "Alpha" },
    onboarding: {
      dismissed: false,
      allClaimed: false,
      completedCount: 0,
      steps: [],
    },
  } as unknown as PlayerView;
}

function countText(html: string, text: string): number {
  return html.split(text).length - 1;
}

describe("layout polish", () => {
  it("puts the Overview planet card before the briefing", () => {
    const html = pageHtml("overview", overviewView(), false, null);
    const planet = html.indexOf('data-testid="planet-horizon"');
    const briefing = html.indexOf('data-testid="onboarding-panel"');
    assert.ok(planet >= 0);
    assert.ok(briefing > planet);
  });

  it("lists each research id once on the default Research page", () => {
    setResearchViewForTests("list");
    try {
      const html = pageHtml("research", overviewView(), false, null);
      for (const id of RESEARCH_ORDER) {
        const tile = html.split(`data-testid="research-${id}"`).length - 1;
        const node = html.split(`data-testid="research-tree-node-${id}"`).length - 1;
        assert.equal(tile, 1, id);
        assert.equal(node, 0, id);
      }
      assert.match(html, /data-testid="research-btn-energyTech"/);
      assert.match(html, /id="research-tree"/);
    } finally {
      setResearchViewForTests(null);
    }
  });

  it("shows Combat as a tab once in the inbox and still filters every category", () => {
    setInboxFilter("all");
    setReportCategory("all");
    const html = messagesPageHtml(overviewView(), { filter: "all" });
    const combatTabs = [...html.matchAll(/<button\b[^>]*>Combat/g)];
    assert.equal(combatTabs.length, 1);
    assert.match(html, /data-testid="messages-tab-fleet"/);
    assert.match(html, /data-testid="report-tab-combat"/);
    assert.match(html, /data-testid="report-tab-espionage"/);
    assert.match(html, /data-testid="report-tab-other"/);
    assert.match(html, /data-testid="report-tab-expeditions"/);
    assert.match(html, /data-testid="report-tab-transport"/);
    setReportCategory("expeditions");
    const expeditions = messagesPageHtml(overviewView(), { filter: "all" });
    assert.match(expeditions, /data-report-category="expeditions"/);
    setReportCategory("all");
    setInboxFilter("all");
  });

  it("shows each detail description once", () => {
    setSelectedItemKey("building:metalMine");
    const building = buildingRow(
      "metalMine",
      overviewView().planet,
      overviewView().player,
      1,
      1_700_000_000_000,
      false,
    );
    assert.equal(countText(building, "<em>Pulls metal from the crust. Needs energy.</em>"), 1);
    assert.doesNotMatch(building, /<p>Pulls metal from the crust\. Needs energy\.<\/p>/);
    setSelectedItemKey("ship:scout");
    const ship = shipRow("scout", overviewView().planet, false);
    const shipDesc = ship.match(/<em>([^<]+)<\/em>/)?.[1] ?? "";
    assert.ok(shipDesc.length > 0);
    assert.equal(countText(ship, `<em>${shipDesc}</em>`), 1);
    setSelectedItemKey("defense:laserBattery");
    const gun = defenseRow("laserBattery", overviewView().planet, false);
    const gunDesc = gun.match(/<em>([^<]+)<\/em>/)?.[1] ?? "";
    assert.ok(gunDesc.length > 0);
    assert.equal(countText(gun, `<em>${gunDesc}</em>`), 1);
    setSelectedItemKey("research:energyTech");
    const research = researchRow("energyTech", overviewView(), false);
    const researchDesc = research.match(/<em>([^<]+)<\/em>/)?.[1] ?? "";
    assert.ok(researchDesc.length > 0);
    assert.equal(countText(research, `<em>${researchDesc}</em>`), 1);
    setSelectedItemKey(null);
  });

  it("keeps phone resource names whole, with the full name on the label", () => {
    const crystal = resBlock("crystal", "Crystal", 400, 10, 20_000, "/icon.png");
    const deuterium = resBlock("deuterium", "Deuterium", 50, 4, 20_000, "/icon.png");
    assert.match(crystal, /aria-label="Crystal"/);
    assert.match(crystal, /class="label" title="Crystal" data-testid="res-label-crystal"/);
    assert.match(crystal, /class="res-name res-name-full">Crystal</);
    assert.match(crystal, /class="res-name res-name-short" aria-hidden="true">Crys</);
    assert.match(deuterium, /aria-label="Deuterium"/);
    assert.match(deuterium, /class="res-name res-name-short" aria-hidden="true">Deut</);
    const shellCss = readFileSync(new URL("./styles-shell.css", import.meta.url), "utf8");
    const labelRule = shellCss.match(/\.resource-bar \.res \.label \{[^}]+\}/g)?.at(-1) ?? "";
    assert.match(labelRule, /white-space:\s*nowrap/);
    assert.doesNotMatch(labelRule, /overflow-wrap:\s*anywhere/);
    assert.match(shellCss, /\.resource-bar \.res-name-short \{\s*display:\s*inline;\s*white-space:\s*nowrap;/);
  });

  it("pins the phone resource bar to one sticky five-column row", () => {
    const shellCss = readFileSync(new URL("./styles-shell.css", import.meta.url), "utf8");
    // B7-240: the 639px block is kept, but gated so it never matches a real viewport.
    const phoneBlocks = [...shellCss.matchAll(/@media\s*\(\s*max-width:\s*639px\s*\)\s*and\s*\(\s*min-width:\s*99999px\s*\)\s*\{/g)];
    assert.ok(phoneBlocks.length > 0);
    const lastOpen = phoneBlocks.at(-1);
    assert.ok(lastOpen && lastOpen.index !== undefined);
    const phone = shellCss.slice(lastOpen.index);
    assert.match(phone, /\.resource-bar,\s*#app:has\(\[data-testid="galaxy-panel"\]\) \.resource-bar \{[^}]*position:\s*sticky;/);
    assert.match(phone, /\.resource-bar,\s*#app:has\(\[data-testid="galaxy-panel"\]\) \.resource-bar \{[^}]*grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\);/);
    assert.doesNotMatch(phone, /\.resource-bar,\s*#app:has\(\[data-testid="galaxy-panel"\]\) \.resource-bar \{[^}]*repeat\(2,/);
  });

  it("keeps the desktop three-column frame at every width", () => {
    // B7-240: side nav, main, and planet rail stay put. The frame grows with the window.
    const shellCss = readFileSync(new URL("./styles-shell.css", import.meta.url), "utf8");
    const baseCss = readFileSync(new URL("./styles-base.css", import.meta.url), "utf8");
    assert.match(shellCss, /\.shell-body \{[^}]*grid-template-columns:\s*11rem minmax\(0, 1fr\) 12\.5rem;/);
    assert.match(baseCss, /html \{[^}]*min-width:\s*1280px;/);
    assert.match(shellCss, /#app \{[^}]*max-width:\s*none;/);
    assert.match(shellCss, /\.shell-main \{[^}]*width:\s*100%;/);
    assert.doesNotMatch(shellCss, /@media\s*\(\s*max-width:\s*639px\s*\)\s*\{/);
    const liveSideNav = shellCss.slice(0, shellCss.indexOf("@media (max-width: 960px) and (min-width: 99999px)"));
    assert.doesNotMatch(liveSideNav, /\.side-nav \{[^}]*display:\s*none;/);
  });
});
