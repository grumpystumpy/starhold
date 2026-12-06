import "../test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { researchUpgradeCost, type PlayerView } from "@starhold/game";
import { doResearch } from "../main-actions-build";
import { dispatchArmedResearch } from "../main-handlers-pointer";
import { session } from "../session";
import { fmt } from "./format";
import { pageHtml } from "./render-pages";
import { researchRow } from "./render-chrome-rows";
import { researchTreeMapHtml } from "./render-research-tree";
import { resetResearchPayFrom, syncResearchPayFrom } from "./research-pay";

function view(extraOwned = true): PlayerView {
  const home = {
    id: "home",
    name: "Home",
    coords: { galaxy: 1, system: 23, slot: 4 },
    resources: { metal: 12_000, crystal: 0, deuterium: 3_000 },
    buildings: { researchLab: 1 },
    buildQueue: [],
    shipQueue: [],
    defenseQueue: [],
    ships: {},
    defenses: {},
  };
  const owned = [
    {
      id: "home",
      name: "Home",
      coords: { galaxy: 1, system: 23, slot: 4 },
      isActive: true,
      isMoon: false,
      isMini: false,
      isHome: true,
      researchLab: 1,
      resources: { metal: 12_000, crystal: 0, deuterium: 3_000 },
    },
  ];
  if (extraOwned) {
    owned.push({
      id: "rich",
      name: "Rich",
      coords: { galaxy: 1, system: 23, slot: 8 },
      isActive: false,
      isMoon: false,
      isMini: false,
      isHome: false,
      researchLab: 8,
      resources: { metal: 12_000, crystal: 8_000, deuterium: 3_000 },
    });
  }
  return {
    now: 1_700_000_000_000,
    player: {
      id: "p1",
      name: "Commander",
      homePlanetId: "home",
      activePlanetId: "home",
      research: {},
      researchQueue: [],
      officers: [],
      skillsUnlocked: [],
      level: 1,
    },
    planet: home,
    ownedPlanets: owned,
    economy: {
      productionPerHour: { metal: 0, crystal: 100, deuterium: 100 },
      storage: { metal: 100_000, crystal: 100_000, deuterium: 100_000 },
    },
    universe: { id: "u", name: "U", speed: 1, fleetSpeed: 1 },
  } as unknown as PlayerView;
}

beforeEach(() => {
  resetResearchPayFrom();
  session.view = null;
  session.busy = false;
  session.error = null;
  session.notice = null;
  session.suppressClickUntil = 0;
});

describe("B7-150 research pay selector", () => {
  it("B7-150 renders the selector only with more than one body and keeps the choice across a repaint", () => {
    const one = pageHtml("research", view(false), false, null);
    assert.equal(one.includes('data-testid="research-pay-from"'), false);

    const base = view(true);
    const first = pageHtml("research", base, false, null);
    assert.match(first, /id="research-pay-from"/);
    assert.match(first, /data-testid="research-pay-from"/);
    assert.match(first, /Pay from/);
    assert.match(first, new RegExp(`<option value="home" selected>Home \\(1:23:4\\) · ${fmt(12_000)} / ${fmt(0)} / ${fmt(3_000)}</option>`));
    assert.match(first, /Rich \(1:23:8\) · 12k \/ 8k \/ 3k/);
    assert.equal(syncResearchPayFrom(base), "home");

    session.researchPayFromId = "rich";
    const again = researchPayFrom(base);
    assert.match(again, /<option value="rich" selected>/);
    assert.doesNotMatch(again, /<option value="home" selected>/);

    const missing = view(true);
    missing.ownedPlanets = missing.ownedPlanets.map((planet) =>
      planet.id === "rich"
        ? { ...planet, id: "moon", name: "Moon" }
        : planet,
    );
    const fellBack = researchPayFrom(missing);
    assert.match(fellBack, /<option value="home" selected>/);
    assert.equal(session.researchPayFromId, "home");

    const switched = view(true);
    switched.planet = {
      ...switched.planet,
      id: "rich",
      name: "Rich",
      resources: { metal: 12_000, crystal: 8_000, deuterium: 3_000 },
      buildings: { researchLab: 8 },
    };
    session.researchPayFromId = "home";
    const reset = researchPayFrom(switched);
    assert.match(reset, /<option value="rich" selected>/);
    assert.equal(session.researchPayFromId, "rich");
  });

  it("B7-150 rows and tree nodes price against the payer and skip the countdown off-world", () => {
    const base = view(true);
    const openRow = researchRow("energyTech", base, false);
    assert.match(openRow, /Affordable in/);
    assert.match(openRow, /Not enough resources on active planet/);
    assert.match(openRow, /Pays from Home/);
    assert.match(openRow, /disabled/);

    session.researchPayFromId = "rich";
    const paidRow = researchRow("energyTech", base, false);
    const cost = researchUpgradeCost("energyTech", 0, 8);
    assert.match(paidRow, />Research</);
    assert.doesNotMatch(paidRow, /disabled/);
    assert.doesNotMatch(paidRow, /Affordable in/);
    assert.match(paidRow, /Pays from Rich/);
    assert.match(paidRow, new RegExp(String(cost.crystal)));
    assert.match(paidRow, new RegExp(String(cost.deuterium)));

    const broke = view(true);
    const poor = broke.ownedPlanets.find((planet) => planet.id === "rich")!;
    poor.resources = { metal: 0, crystal: 0, deuterium: 0 };
    session.researchPayFromId = "rich";
    const poorRow = researchRow("energyTech", broke, false);
    assert.match(poorRow, />Can't afford</);
    assert.doesNotMatch(poorRow, /Affordable in/);

    resetResearchPayFrom();
    const lockedTree = researchTreeMapHtml(base, false);
    const lockedNode = buttonHtml(lockedTree, "energyTech");
    assert.match(lockedNode, /data-locked="1"/);
    assert.match(lockedTree, /Pays from Home/);

    session.researchPayFromId = "rich";
    const openTree = researchTreeMapHtml(base, false);
    const openNode = buttonHtml(openTree, "energyTech");
    assert.match(openNode, /data-locked="0"/);
    assert.match(openTree, /Pays from Rich/);
  });

  it("B7-150 doResearch and dispatchArmedResearch send planetId only when the payer is not open", async () => {
    const bodies: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (_input, init) => {
      bodies.push(String(init?.body ?? ""));
      return new Response(JSON.stringify(session.view), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    try {
      session.view = view(true);
      session.researchPayFromId = "home";
      await doResearch("energyTech");
      session.busy = false;
      session.view = view(true);
      session.researchPayFromId = null;
      await doResearch("computerTech");
      session.busy = false;
      session.view = view(true);
      session.researchPayFromId = "rich";
      await dispatchArmedResearch("armourTech");
      for (let i = 0; i < 10 && bodies.length < 3; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      session.busy = false;
    } finally {
      globalThis.fetch = original;
    }
    assert.equal(JSON.parse(bodies[0]!).planetId, undefined);
    assert.equal(JSON.parse(bodies[1]!).planetId, undefined);
    assert.equal(JSON.parse(bodies[2]!).planetId, "rich");
    assert.equal(JSON.parse(bodies[2]!).researchId, "armourTech");
  });

  it("B7-150 the click path sends planetId only for a non-open payer", async () => {
    const { root } = await import("../session");
    const listeners: Array<(ev: { target: unknown; preventDefault(): void; stopPropagation(): void }) => void> = [];
    root.addEventListener = ((type: string, fn: (ev: { target: unknown; preventDefault(): void; stopPropagation(): void }) => void) => {
      if (type === "click") listeners.push(fn);
    }) as typeof root.addEventListener;
    class FakeEl {
      constructor(private attrs: Record<string, string>) {}
      getAttribute(name: string) {
        return this.attrs[name] ?? null;
      }
      hasAttribute(name: string) {
        return name in this.attrs;
      }
      closest(selector: string) {
        if (selector === "[data-research]" && this.attrs["data-research"]) return this;
        return null;
      }
    }
    (globalThis as { Element?: unknown }).Element = FakeEl;
    const ctor = class DomStub {};
    const globals = globalThis as Record<string, unknown>;
    for (const name of [
      "HTMLElement",
      "HTMLButtonElement",
      "HTMLSelectElement",
      "HTMLInputElement",
      "HTMLTextAreaElement",
      "HTMLDialogElement",
      "HTMLFormElement",
    ]) {
      globals[name] = ctor;
    }
    const { bindClickHandlers } = await import("../main-handlers-click");
    bindClickHandlers();
    const bodies: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (_input, init) => {
      bodies.push(String(init?.body ?? ""));
      return new Response(JSON.stringify(session.view), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    try {
      session.view = view(true);
      session.researchPayFromId = "rich";
      session.busy = false;
      const ev = {
        target: new FakeEl({ "data-research": "computerTech" }),
        preventDefault() {},
        stopPropagation() {},
      };
      for (const listener of listeners) listener(ev);
      for (let i = 0; i < 10 && bodies.length < 1; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } finally {
      globalThis.fetch = original;
    }
    assert.equal(bodies.length, 1);
    assert.equal(JSON.parse(bodies[0]!).planetId, "rich");
    assert.equal(JSON.parse(bodies[0]!).researchId, "computerTech");
  });

  it("B7-150 selector CSS shrinks to the page at 360px", () => {
    const css = readFileSync(fileURLToPath(new URL("./styles-base.css", import.meta.url)), "utf8");
    assert.match(css, /\.research-pay select,\s*#research-pay-from \{[^}]*width: 100%/s);
    assert.match(css, /#research-pay-from \{[^}]*max-width: 100%/s);
    assert.match(css, /#research-pay-from \{[^}]*min-width: 0/s);
    assert.match(css, /#research-pay-from \{[^}]*box-sizing: border-box/s);
    assert.match(css, /#research-pay-from \{[^}]*min-height: 44px/s);
  });
});

function buttonHtml(html: string, id: string): string {
  const marker = `data-testid="research-tree-node-${id}"`;
  const at = html.indexOf(marker);
  return html.slice(Math.max(0, at - 500), at + marker.length);
}

function researchPayFrom(next: PlayerView): string {
  return pageHtml("research", next, false, null);
}
