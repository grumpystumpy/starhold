import "../test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  SHIPS,
  canAfford,
  createUniverse,
  defenseCost,
  fleetCargoCapacity,
  fuelCostOneWay,
  joinUniverse,
  launchFleet,
  normalizeFleetShips,
  queueDefenseBuild,
  queueShipBuild,
  scaleResourceCost,
  shipCost,
  type PlayerView,
  type Resources,
} from "@starhold/game";
import {
  cargoMaxAmount,
  fillCargoPlan,
  maxAffordableBuildCount,
  serverBuildCost,
} from "./max-build";
import {
  pressBuildMax,
  pressCargoFill,
  pressCargoMax,
  pressFleetAll,
  pressFleetMax,
} from "./max-controls";
import { QUANTITY_SELECTOR } from "./morph-dom";
import { fleetComposer } from "./render-fleets-composer";
import { blankFleetDraft, rememberFleetDraft, salvageFleetForm, type FleetDraft } from "./render-fleets-draft";
import { defenseRow, resyncBuildCounts, shipRow, syncBuildCountReason } from "./render-chrome-rows";
import { session } from "../session";

type El = {
  tag: string;
  attrs: Record<string, string>;
  value: string;
  disabled: boolean;
  hidden: boolean;
  textContent: string;
  children: El[];
  parent: El | null;
  events: string[];
  classList: { toggle: () => void };
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  hasAttribute(name: string): boolean;
  removeAttribute(name: string): void;
  closest(sel: string): El | null;
  querySelector(sel: string): El | null;
  querySelectorAll(sel: string): El[];
  dispatchEvent(ev: Event): boolean;
};

function match(el: El, sel: string): boolean {
  if (sel.startsWith("#")) return el.attrs.id === sel.slice(1);
  if (/^[a-z0-9-]+$/.test(sel)) return el.tag === sel;
  const attr = sel.match(/^([a-z]+)?\[([^\]=]+)(?:="([^"]*)")?\]$/);
  if (!attr) return false;
  const [, tag, name, val] = attr;
  if (tag && el.tag !== tag) return false;
  if (val == null) return Object.prototype.hasOwnProperty.call(el.attrs, name!);
  return el.attrs[name!] === val;
}

function el(tag: string, attrs: Record<string, string> = {}, children: El[] = []): El {
  const node = {
    tag,
    attrs: { ...attrs },
    value: attrs.value ?? "",
    disabled: false,
    hidden: false,
    textContent: "",
    children,
    parent: null as El | null,
    events: [] as string[],
    classList: { toggle() {} },
  } as El;
  node.getAttribute = (name) =>
    Object.prototype.hasOwnProperty.call(node.attrs, name) ? node.attrs[name]! : null;
  node.setAttribute = (name, value) => {
    node.attrs[name] = value;
  };
  node.hasAttribute = (name) => Object.prototype.hasOwnProperty.call(node.attrs, name);
  node.removeAttribute = (name) => {
    delete node.attrs[name];
  };
  node.closest = (sel) => {
    let cur: El | null = node;
    while (cur) {
      if (match(cur, sel)) return cur;
      cur = cur.parent;
    }
    return null;
  };
  node.querySelector = (sel) => node.querySelectorAll(sel)[0] ?? null;
  node.querySelectorAll = (sel) => {
    const parts = sel.split(",").map((part) => part.trim()).filter(Boolean);
    const out: El[] = [];
    const walk = (n: El) => {
      for (const child of n.children) {
        if (parts.some((part) => match(child, part))) out.push(child);
        walk(child);
      }
    };
    walk(node);
    return out;
  };
  node.dispatchEvent = (ev) => {
    node.events.push(ev.type);
    return true;
  };
  for (const child of children) child.parent = node;
  return node;
}

function buttonTag(html: string, testId: string): string {
  const matchTag = html.match(new RegExp(`<button\\b[^>]*data-testid="${testId}"[^>]*>`));
  assert.ok(matchTag, `missing ${testId}`);
  return matchTag[0];
}

/** Card text with tooltip bubbles and attribute values removed. */
function visibleCardText(html: string): string {
  const withoutTips = html.replace(/<span class="tip-bubble"[\s\S]*?<\/span>/g, "");
  return withoutTips.replace(/<[^>]+>/g, " ");
}

function visiblePhraseCount(html: string, phrase: string): number {
  let count = 0;
  let from = 0;
  const text = visibleCardText(html);
  while (from <= text.length) {
    const at = text.indexOf(phrase, from);
    if (at < 0) return count;
    count += 1;
    from = at + phrase.length;
  }
  return count;
}

function metaLine(html: string): string {
  return [...html.matchAll(/<div class="meta">([^<]*)<\/div>/g)].map((match) => match[1] ?? "").join(" ");
}

function blockedNoteText(html: string, id: string): string {
  const match = html.match(new RegExp(`id="${id}"[^>]*>([^<]*)`));
  assert.ok(match, id);
  return match[1] ?? "";
}

function blockedNoteEl(html: string, id: string): El {
  const tag = html.match(new RegExp(`<p\\b[^>]*id="${id}"[^>]*>`));
  assert.ok(tag, id);
  const attrs: Record<string, string> = {};
  for (const match of tag[0].matchAll(/([\w:-]+)="([^"]*)"/g)) {
    attrs[match[1]!] = match[2]!;
  }
  if (tag[0].includes("data-build-reason") && attrs["data-build-reason"] == null) {
    attrs["data-build-reason"] = "";
  }
  const node = el("p", attrs);
  node.textContent = blockedNoteText(html, id);
  return node;
}

function planet(partial: Record<string, unknown> = {}): PlayerView["planet"] {
  return {
    id: "pl-1",
    kind: "planet",
    fieldsCap: 200,
    buildings: { shipyard: 10 },
    resources: { metal: 0, crystal: 0, deuterium: 0 },
    buildQueue: [],
    shipQueue: [],
    defenseQueue: [],
    coords: { galaxy: 1, system: 1, slot: 4 },
    ships: { scout: 4, helioBuoy: 3 },
    defenses: {},
    ...partial,
  } as unknown as PlayerView["planet"];
}

function empire(name: string) {
  const now = 80_000_000;
  const universe = createUniverse(name, 1);
  const joined = joinUniverse(universe, name.slice(0, 12), now);
  const body = universe.planets[joined.planet.id]!;
  body.buildings.shipyard = 10;
  body.lastTickAt = now;
  body.shipQueue = [];
  body.defenseQueue = [];
  return { universe, playerId: joined.player.id, body, now };
}

function differential(
  kind: "ship" | "defense",
  id: string,
  n: number,
  mult: number,
) {
  const { universe, playerId, body, now } = empire(`${kind}-${id}`);
  if (mult !== 1) {
    const player = universe.players[playerId]!;
    player.allianceId = "ally";
    universe.alliances = {
      ally: {
        id: "ally",
        name: "Destroyers",
        tag: "DST",
        joinMode: "open",
        createdAt: now,
        founderPlayerId: playerId,
        allianceClass: "destroyer",
        members: { [playerId]: { playerId, role: "founder", joinedAt: now } },
      },
    } as typeof universe.alliances;
  }
  const have = serverBuildCost(kind, id, n, mult);
  body.resources = { ...have };
  const max = maxAffordableBuildCount({
    kind,
    id,
    have,
    shipCostMult: mult,
  });
  assert.equal(max, n, `${kind} ${id} mult ${mult}`);
  const queue = kind === "ship" ? queueShipBuild : queueDefenseBuild;
  const accepted = queue(universe, playerId, id as never, n, now);
  assert.equal(accepted.ok, true, accepted.ok ? "" : accepted.error);
  body.resources = { ...have };
  body.shipQueue = [];
  body.defenseQueue = [];
  body.lastTickAt = now;
  const rejected = queue(universe, playerId, id as never, n + 1, now);
  assert.equal(rejected.ok, false);
  if (!rejected.ok) assert.equal(rejected.error, "Not enough resources.");
  const unit = kind === "ship" ? scaleResourceCost(shipCost(id as never, 1), mult) : defenseCost(id as never, 1);
  const total = serverBuildCost(kind, id, n, mult);
  return { unit, total, diverges: unit.metal * n !== total.metal || unit.crystal * n !== total.crystal || unit.deuterium * n !== total.deuterium };
}

describe("B7-147 Max build counts", () => {
  it("B7-147 Max metal-only, all-three, zero-cost, and 0.95 totals pass the server and n+1 does not", () => {
    const metal = differential("defense", "needleTurret", 5, 1);
    assert.equal(metal.total.crystal, 0);
    assert.equal(metal.total.deuterium, 0);
    assert.equal(metal.total.metal, 1000);

    const allThree = differential("defense", "flakCurtain", 3, 1);
    assert.ok(allThree.total.metal > 0 && allThree.total.crystal > 0 && allThree.total.deuterium > 0);

    const zeroDeut = differential("ship", "scout", 3, 1);
    assert.equal(shipCost("scout", 1).deuterium, 0);
    assert.equal(zeroDeut.total.deuterium, 0);

    const scaled = differential("ship", "swarmHarvester", 4, 0.95);
    assert.equal(scaled.diverges, true);
    assert.equal(scaled.unit.crystal * 4, 284);
    assert.equal(scaled.total.crystal, 285);
    assert.ok(canAfford(scaled.total, scaled.total));
    assert.equal(maxAffordableBuildCount({
      kind: "ship",
      id: "swarmHarvester",
      have: { metal: 0, crystal: 0, deuterium: 0 },
      shipCostMult: 0.95,
    }), 0);
    assert.equal(maxAffordableBuildCount({
      kind: "defense",
      id: "needleTurret",
      have: { metal: 200 * 999_999, crystal: 0, deuterium: 0 },
    }), 999_999);
  });

  it("B7-147 locked, queue-full, and unaffordable rows disable Max", () => {
    const locked = shipRow("cruiser", planet({ buildings: { shipyard: 1 } }), false);
    assert.match(buttonTag(locked, "ship-max-cruiser"), /disabled/);
    assert.match(buttonTag(locked, "build-cruiser"), /disabled/);
    const full = defenseRow(
      "needleTurret",
      planet({
        resources: { metal: 9_000, crystal: 0, deuterium: 0 },
        defenseQueue: Array.from({ length: 8 }, () => ({ id: "q" })),
      }),
      false,
    );
    assert.match(buttonTag(full, "defense-max-needleTurret"), /disabled/);
    assert.match(full, /Defense queue is full/);
    const poor = shipRow("scout", planet({ resources: { metal: 0, crystal: 0, deuterium: 0 } }), false);
    assert.match(buttonTag(poor, "ship-max-scout"), /disabled/);
    assert.match(poor, /Not enough resources/);
  });

  it("says Needs Shipyard level once on a locked ship and a locked defense", () => {
    const rich = { metal: 9_000_000, crystal: 9_000_000, deuterium: 9_000_000 };
    const lockedShip = shipRow(
      "cruiser",
      planet({ buildings: { shipyard: 1 }, resources: rich }),
      false,
    );
    const lockedDefense = defenseRow(
      "laserBattery",
      planet({ buildings: { shipyard: 0 }, resources: rich }),
      false,
    );
    assert.equal(visiblePhraseCount(lockedShip, "Needs Shipyard level"), 1);
    assert.equal(visiblePhraseCount(lockedDefense, "Needs Shipyard level"), 1);
    assert.match(lockedShip, /aria-describedby="blocked-build-cruiser"/);
    assert.match(lockedDefense, /aria-describedby="blocked-defense-laserBattery"/);
    assert.match(visibleCardText(lockedShip), /yard L4\+/);
    assert.match(visibleCardText(lockedDefense), /yard L1\+/);
    assert.match(
      blockedNoteText(lockedShip, "blocked-build-cruiser"),
      /Needs Shipyard level 4 \(you have 1\)\./,
    );
    assert.match(
      blockedNoteText(lockedDefense, "blocked-defense-laserBattery"),
      /Needs Shipyard level 1/,
    );
    assert.doesNotMatch(metaLine(lockedShip), /Needs Shipyard level/);
    assert.doesNotMatch(metaLine(lockedDefense), /Needs Shipyard level/);

    const openShip = shipRow("cruiser", planet({ buildings: { shipyard: 4 }, resources: rich }), false);
    assert.equal(visiblePhraseCount(openShip, "Needs Shipyard level"), 0);
    assert.match(visibleCardText(openShip), /yard L4\+/);

    const fullShip = shipRow(
      "scout",
      planet({
        resources: rich,
        shipQueue: Array.from({ length: 8 }, () => ({ id: "q" })),
      }),
      false,
    );
    assert.equal(visiblePhraseCount(fullShip, "Ship queue is full."), 1);
    const fullDefense = defenseRow(
      "needleTurret",
      planet({
        resources: rich,
        defenseQueue: Array.from({ length: 8 }, () => ({ id: "q" })),
      }),
      false,
    );
    assert.equal(visiblePhraseCount(fullDefense, "Defense queue is full."), 1);
    const poorShip = shipRow("scout", planet({ resources: { metal: 0, crystal: 0, deuterium: 0 } }), false);
    assert.equal(visiblePhraseCount(poorShip, "Not enough resources."), 1);

    const shipNote = blockedNoteEl(lockedShip, "blocked-build-cruiser");
    const shipInput = el("input", { "data-ship-count": "cruiser", value: "1" });
    const shipBuild = el("button", { "data-ship": "cruiser", "aria-describedby": "blocked-build-cruiser" });
    const shipMax = el("button", {
      "data-ship-max": "cruiser",
      "data-cost-mult": "1",
      disabled: "",
    });
    const shipArticle = el("article", {}, [shipInput, shipMax, shipBuild, shipNote]);
    pressBuildMax(shipMax as unknown as HTMLElement);
    assert.equal(shipInput.value, "1");
    assert.equal(shipNote.textContent, "Needs Shipyard level 4 (you have 1).");
    shipInput.value = "40";
    syncBuildCountReason(shipInput as unknown as HTMLInputElement);
    resyncBuildCounts(shipArticle as unknown as ParentNode);
    assert.equal(shipNote.textContent, "Needs Shipyard level 4 (you have 1).");
    assert.equal(shipNote.hidden, false);
    assert.equal(shipBuild.disabled, true);
    assert.equal(shipBuild.getAttribute("aria-describedby"), "blocked-build-cruiser");
    assert.equal(visiblePhraseCount(shipNote.textContent, "Needs Shipyard level"), 1);

    const defenseNote = blockedNoteEl(lockedDefense, "blocked-defense-laserBattery");
    const defenseInput = el("input", { "data-defense-count": "laserBattery", value: "3" });
    const defenseBuild = el("button", { "data-defense": "laserBattery" });
    const defenseArticle = el("article", {}, [defenseInput, defenseBuild, defenseNote]);
    resyncBuildCounts(defenseArticle as unknown as ParentNode);
    assert.equal(defenseNote.textContent, "Needs Shipyard level 1");
    assert.equal(defenseBuild.disabled, true);
    assert.equal(defenseBuild.getAttribute("aria-describedby"), "blocked-defense-laserBattery");
    assert.equal(visiblePhraseCount(defenseNote.textContent, "Needs Shipyard level"), 1);
  });

  it("B7-147 clicking Max sets the box, updates Build, and does not build or fetch", () => {
    const calls: string[] = [];
    const prev = globalThis.fetch;
    globalThis.fetch = (async (url: unknown) => {
      calls.push(String(url));
      throw new Error("network");
    }) as typeof fetch;
    session.armedShip = null;
    session.armedDefense = null;
    try {
      const affordable = shipRow(
        "scout",
        planet({ resources: { metal: 660, crystal: 240, deuterium: 0 } }),
        false,
      );
      const maxBtn = buttonTag(affordable, "ship-max-scout");
      assert.match(maxBtn, /data-ship-max="scout"/);
      assert.doesNotMatch(maxBtn, /\sdata-ship="/);
      assert.ok(affordable.indexOf('data-testid="ship-max-scout"') < affordable.indexOf('data-testid="build-scout"'));
      assert.match(affordable, /data-testid="ship-count-scout"/);
      const pointer = readFileSync(
        fileURLToPath(new URL("../main-handlers-pointer.ts", import.meta.url)),
        "utf8",
      );
      assert.match(pointer, /closestActionEl\(ev\.target, "\[data-ship\]"\)/);
      const click = readFileSync(
        fileURLToPath(new URL("../main-handlers-click.ts", import.meta.url)),
        "utf8",
      );
      const maxAt = click.indexOf('closestActionEl(target, "[data-ship-max]")');
      const buildAt = click.indexOf('closestActionEl(target, "[data-ship]")');
      assert.ok(maxAt > 0 && maxAt < buildAt);

      const note = el("p", {
        "data-build-reason": "",
        "data-cost-metal": "220",
        "data-cost-crystal": "80",
        "data-cost-deuterium": "0",
        "data-have-metal": "660",
        "data-have-crystal": "240",
        "data-have-deuterium": "0",
        id: "blocked-build-scout",
      });
      const input = el("input", { "data-ship-count": "scout", value: "1" });
      const build = el("button", { "data-ship": "scout" });
      const max = el("button", { "data-ship-max": "scout", "data-cost-mult": "1" });
      const article = el("article", {}, [input, max, build, note]);
      pressBuildMax(max as unknown as HTMLElement);
      assert.equal(input.value, "3");
      assert.equal(build.disabled, false);
      assert.equal(calls.length, 0);
      assert.equal(session.armedShip, null);
      syncBuildCountReason(input as unknown as HTMLInputElement);
      assert.equal(build.disabled, false);

      input.value = "9";
      resyncBuildCounts(article as unknown as ParentNode);
      assert.equal(input.value, "9");
      assert.equal(build.disabled, true);
      assert.match(QUANTITY_SELECTOR, /\[data-ship-count\]/);
      assert.match(QUANTITY_SELECTOR, /\[data-defense-count\]/);
      assert.match(QUANTITY_SELECTOR, /\[data-fleet-count\]/);
    } finally {
      globalThis.fetch = prev;
    }
  });
});

function fleetView(partial: Record<string, unknown> = {}): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: { id: "p1", name: "Alpha", research: {} },
    planet: {
      id: "pl1",
      name: "Home",
      kind: "planet",
      coords: { galaxy: 1, system: 1, slot: 8 },
      ships: { scout: 5, helioBuoy: 3, hauler: 10 },
      buildings: {},
      resources: { metal: 8000, crystal: 4000, deuterium: 50000 },
    },
    roster: [],
    ownedPlanets: [
      {
        id: "pl1",
        name: "Home",
        coords: { galaxy: 1, system: 1, slot: 8 },
        isHome: true,
        isActive: true,
        isMoon: false,
      },
      {
        id: "pl9",
        name: "Far",
        coords: { galaxy: 1, system: 1, slot: 3 },
        isHome: false,
        isActive: false,
        isMoon: false,
      },
    ],
    galaxy: { galaxy: 1, system: 1, slots: [], asteroids: [], pirateBase: null, alienBase: null },
    fleets: [],
    fleetSlotCap: 5,
    expeditionSlotCap: 2,
    universe: { speed: 1, fleetSpeed: 1 },
    ...partial,
  } as unknown as PlayerView;
}

function draft(partial: Partial<FleetDraft> = {}): FleetDraft {
  return { ...blankFleetDraft(), ...partial, counts: partial.counts ?? {}, cargo: partial.cargo ?? {} };
}

describe("B7-147 fleet Max and cargo", () => {
  it("B7-147 All ships and per-row Max skip stationary hulls, emit input, and stay on step 1", () => {
    const html = fleetComposer(fleetView(), false, draft({ step: 1 }));
    assert.match(html, /data-testid="fleet-max-scout"/);
    assert.match(html, /data-testid="fleet-max-hauler"/);
    assert.doesNotMatch(html, /data-fleet-count="helioBuoy"/);
    assert.doesNotMatch(html, /data-testid="fleet-max-helioBuoy"/);
    assert.doesNotMatch(buttonTag(html, "fleet-all-ships"), /disabled/);
    assert.match(html, /data-testid="fleet-count-scout"/);
    const onlyBuoy = fleetComposer(
      fleetView({
        planet: {
          id: "pl1",
          name: "Home",
          kind: "planet",
          coords: { galaxy: 1, system: 1, slot: 8 },
          ships: { helioBuoy: 2 },
          buildings: {},
          resources: { metal: 1, crystal: 1, deuterium: 1 },
        },
      }),
      false,
      draft({ step: 1 }),
    );
    assert.match(buttonTag(onlyBuoy, "fleet-all-ships"), /disabled/);

    const scout = el("input", { "data-fleet-count": "scout", max: "5", value: "0" });
    const hauler = el("input", { "data-fleet-count": "hauler", max: "10", value: "1" });
    const form = el("form", { id: "fleet-form", "data-fleet-step": "1" }, [scout, hauler]);
    const max = el("button", { "data-fleet-max": "scout" });
    max.parent = form;
    form.children.push(max);
    pressFleetMax(max as unknown as HTMLElement);
    assert.equal(scout.value, "5");
    assert.deepEqual(scout.events, ["input"]);
    const all = el("button", { "data-fleet-all": "" });
    all.parent = form;
    form.children.push(all);
    pressFleetAll(all as unknown as HTMLElement);
    assert.equal(hauler.value, "10");
    assert.ok(hauler.events.includes("input"));
    rememberFleetDraft(blankFleetDraft());
    const saved = salvageFleetForm(el("div", {}, [form]) as unknown as HTMLElement);
    assert.ok(saved);
    assert.equal(saved.step, 1);
    assert.equal(saved.counts.scout, 5);
    assert.equal(saved.counts.hauler, 10);
    assert.equal(saved.counts.helioBuoy ?? 0, 0);
  });

  it("B7-147 cargo Max and Fill cargo respect capacity and the fuel reserve", () => {
    const shapes: Array<{ stock: Resources; cap: number; reserve: number; expect: Resources }> = [
      {
        stock: { metal: 1000, crystal: 1000, deuterium: 1000 },
        cap: 100,
        reserve: 10,
        expect: { metal: 100, crystal: 0, deuterium: 0 },
      },
      {
        stock: { metal: 10, crystal: 20, deuterium: 30 },
        cap: 5000,
        reserve: 5,
        expect: { metal: 10, crystal: 20, deuterium: 25 },
      },
      {
        stock: { metal: 50, crystal: 50, deuterium: 3 },
        cap: 1000,
        reserve: 10,
        expect: { metal: 50, crystal: 50, deuterium: 0 },
      },
      {
        stock: { metal: 0, crystal: 0, deuterium: 0 },
        cap: 400,
        reserve: 2,
        expect: { metal: 0, crystal: 0, deuterium: 0 },
      },
    ];
    for (const shape of shapes) {
      assert.deepEqual(
        fillCargoPlan({ stock: shape.stock, capacity: shape.cap, reserve: shape.reserve }),
        shape.expect,
      );
    }
    assert.equal(cargoMaxAmount({
      resource: "deuterium",
      stock: 3,
      otherHeld: 0,
      capacity: 1000,
      reserve: 10,
    }), 0);
    assert.equal(cargoMaxAmount({
      resource: "metal",
      stock: 80,
      otherHeld: 30,
      capacity: 100,
      reserve: 10,
    }), 70);

    const root = el("div", {
      "data-cargo-cap": "100",
      "data-cargo-fuel": "10",
      "data-stock-metal": "1000",
      "data-stock-crystal": "40",
      "data-stock-deuterium": "25",
    });
    const metal = el("input", { "data-cargo-metal": "", value: "0" });
    const crystal = el("input", { "data-cargo-crystal": "", value: "30" });
    const deuterium = el("input", { "data-cargo-deuterium": "", value: "0" });
    root.children.push(metal, crystal, deuterium);
    for (const child of root.children) child.parent = root;
    const metalMax = el("button", { "data-cargo-max": "metal" });
    metalMax.parent = root;
    root.children.push(metalMax);
    pressCargoMax(metalMax as unknown as HTMLElement);
    assert.equal(metal.value, "70");
    assert.deepEqual(metal.events, ["input"]);
    const fill = el("button", { "data-cargo-fill": "" });
    fill.parent = root;
    root.children.push(fill);
    pressCargoFill(fill as unknown as HTMLElement);
    assert.equal(metal.value, "100");
    assert.equal(crystal.value, "0");
    assert.equal(deuterium.value, "0");
    assert.ok(metal.events.includes("input"));
    assert.ok(crystal.events.includes("input"));
    assert.ok(deuterium.events.includes("input"));
  });

  it("B7-147 send uses cruise fuel, not the speed-scaled preview", () => {
    const origin = { galaxy: 1, system: 1, slot: 8 };
    const target = { galaxy: 1, system: 1, slot: 3 };
    const ships = normalizeFleetShips({ hauler: 10 });
    const cruiseFuel = fuelCostOneWay(origin, target, ships);
    const previewFuel = Math.max(1, Math.ceil(cruiseFuel * 0.1));
    assert.ok(cruiseFuel > previewFuel);
    const view = fleetView();
    view.planet.resources = { metal: 100, crystal: 100, deuterium: previewFuel };
    const html = fleetComposer(
      view,
      false,
      draft({
        step: 2,
        mission: "transport",
        targetPlanetId: "pl9",
        counts: { hauler: 10 },
        speedPercent: 10,
        cargo: { metal: 0, crystal: 0, deuterium: 0 },
      }),
    );
    assert.match(html, new RegExp(`data-cargo-fuel="${cruiseFuel}"`));
    assert.match(html, new RegExp(`data-cargo-cap="${fleetCargoCapacity(ships, 0)}"`));
    assert.match(html, /data-testid="cargo-max-metal"/);
    assert.match(html, /data-testid="cargo-max-crystal"/);
    assert.match(html, /data-testid="cargo-max-deuterium"/);
    assert.match(html, /data-testid="cargo-fill"/);
    assert.match(html, /data-testid="cargo-fuel-hint"/);
    assert.match(html, new RegExp(`Not enough deuterium for fuel \\(need ${cruiseFuel}\\)`));
    assert.match(buttonTag(html, "launch-fleet"), /disabled/);
    assert.doesNotMatch(html, new RegExp(`Not enough deuterium for fuel \\(need ${previewFuel}\\)`));

    const rich = fleetView();
    const cap = fleetCargoCapacity(ships, 0);
    rich.planet.resources = { metal: cap, crystal: cap, deuterium: cruiseFuel + cap };
    const allowed = fleetComposer(
      rich,
      false,
      draft({
        step: 2,
        mission: "transport",
        targetPlanetId: "pl9",
        counts: { hauler: 10 },
        speedPercent: 10,
        cargo: fillCargoPlan({
          stock: rich.planet.resources,
          capacity: cap,
          reserve: cruiseFuel,
        }),
      }),
    );
    assert.doesNotMatch(buttonTag(allowed, "launch-fleet"), /disabled/);
    assert.doesNotMatch(allowed, /data-testid="cargo-fuel-hint"/);

    const now = 160_000_000;
    const universe = createUniverse("Client cargo", 1);
    const joined = joinUniverse(universe, "Client", now);
    const home = universe.planets[joined.planet.id]!;
    const colony = structuredClone(home);
    colony.id = `${home.id}-far`;
    colony.coords = { galaxy: home.coords.galaxy, system: home.coords.system, slot: home.coords.slot === 3 ? 4 : 3 };
    colony.moonId = null;
    universe.planets[colony.id] = colony;
    universe.players[joined.player.id]!.planetIds.push(colony.id);
    home.ships.hauler = 10;
    home.lastTickAt = now;
    const liveFuel = fuelCostOneWay(home.coords, colony.coords, ships);
    const liveCap = fleetCargoCapacity(ships, 0);
    const stock = { metal: 50, crystal: 40, deuterium: liveFuel + 20 };
    home.resources = { ...stock };
    const plan = fillCargoPlan({ stock, capacity: liveCap, reserve: liveFuel });
    assert.ok(stock.deuterium - plan.deuterium >= liveFuel);
    const launched = launchFleet(universe, {
      playerId: joined.player.id,
      targetPlanetId: colony.id,
      mission: "transport",
      ships: { hauler: 10 },
      cargo: plan,
      now,
    });
    assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
    assert.ok(universe.planets[home.id]!.resources.deuterium >= 0);
    assert.equal(SHIPS.helioBuoy.stationary, true);
  });
});

describe("B7-147 Max layout", () => {
  it("B7-147 Max controls are at least 44px and the rows can shrink", () => {
    const base = readFileSync(fileURLToPath(new URL("./styles-base.css", import.meta.url)), "utf8");
    assert.match(base, /\.build-max,\s*\.fleet-max,\s*\.cargo-max \{[^}]*min-height:\s*44px/);
    assert.match(base, /\.fleet-ship \{[^}]*grid-template-columns:\s*auto minmax\(0, 1fr\) auto/);
    assert.match(base, /@media \(max-width: 420px\)/);
    const panels = readFileSync(fileURLToPath(new URL("./styles-panels.css", import.meta.url)), "utf8");
    const cargo = panels.slice(panels.indexOf(".cargo-load {"));
    assert.match(cargo, /\.cargo-load input \{[^}]*min-width:\s*0/);
    assert.match(cargo, /@media \(max-width: 640px\)/);
    assert.match(cargo, /\.spy-actions button \{[^}]*min-height:\s*44px/);
  });
});
