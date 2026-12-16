import "../test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createUniverse, joinUniverse, playerView, type FleetMission, type PlayerView } from "@starhold/game";
import { patchLiveChrome } from "./patch-chrome";
import { planetOptionText, planetStatusInnerHtml } from "./planet-status";
import { shellHtml } from "./render-shell";

type El = {
  tag: string;
  attrs: Record<string, string>;
  textContent: string;
  innerHTML: string;
  value: string;
  disabled: boolean;
  selected: boolean;
  hidden: boolean;
  dataset: Record<string, string>;
  style: { width: string };
  classList: { toggle: () => void };
  children: El[];
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  toggleAttribute(name: string, on?: boolean): void;
  querySelector(sel: string): El | null;
  querySelectorAll(sel: string): El[];
};

function match(el: El, sel: string): boolean {
  if (sel.startsWith(".")) {
    return (el.attrs.class ?? "").split(/\s+/).includes(sel.slice(1));
  }
  if (!sel.includes("[") && !sel.startsWith(".")) return el.tag === sel;
  const attr = sel.match(/^([a-z]+)?\[([^\]=]+)(?:="([^"]*)")?\]$/);
  if (!attr) return false;
  const [, tag, name, val] = attr;
  if (tag && el.tag !== tag) return false;
  if (val == null) return Object.prototype.hasOwnProperty.call(el.attrs, name!);
  return el.attrs[name!] === val;
}

function el(tag: string, attrs: Record<string, string> = {}, children: El[] = []): El {
  const node: El = {
    tag,
    attrs: { ...attrs },
    textContent: "",
    innerHTML: "",
    value: "",
    disabled: false,
    selected: false,
    hidden: false,
    dataset: {},
    style: { width: "" },
    classList: { toggle() {} },
    children,
    setAttribute(name, value) {
      node.attrs[name] = value;
    },
    getAttribute(name) {
      return node.attrs[name] ?? null;
    },
    hasAttribute(name) {
      return Object.prototype.hasOwnProperty.call(node.attrs, name);
    },
    toggleAttribute(name, on) {
      const next = on ?? !node.hasAttribute(name);
      if (next) node.attrs[name] = "";
      else delete node.attrs[name];
    },
    querySelector(sel) {
      return node.querySelectorAll(sel)[0] ?? null;
    },
    querySelectorAll(sel) {
      const out: El[] = [];
      const walk = (n: El) => {
        for (const child of n.children) {
          if (match(child, sel)) out.push(child);
          walk(child);
        }
      };
      walk(node);
      return out;
    },
  };
  return node;
}

function fleet(partial: Partial<FleetMission>): FleetMission {
  return {
    id: "flt",
    ownerPlayerId: "p2",
    originPlanetId: "other",
    targetPlanetId: "home",
    targetPlayerId: "p1",
    targetCoords: { galaxy: 1, system: 1, slot: 4 },
    mission: "raid",
    ships: {} as FleetMission["ships"],
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    departedAt: 1,
    arrivesAt: 1_700_000_250_000,
    phase: "outbound",
    reportId: null,
    ...partial,
  };
}

function baseView(): PlayerView {
  const now = 100_000_000;
  const universe = createUniverse("Colonies", 1);
  const { player } = joinUniverse(universe, "Rail", now);
  return playerView(universe, player.id, now, undefined, undefined, { skipUniverseTick: true });
}

describe("B7-149 colony list status", () => {
  it("B7-149 shows the soonest queue, a raid, a scan, a moon, and a mini", () => {
    const view = baseView();
    const home = view.ownedPlanets[0]!;
    const soon = view.now + 60_000;
    const later = view.now + 180_000;
    home.buildQueueHead = { buildingId: "metalMine", targetLevel: 5, completesAt: later };
    home.shipQueueHead = { shipId: "scout", count: 2, completesAt: soon };
    home.defenseQueueHead = null;
    const moon = {
      ...home,
      id: "moon-1",
      name: "Luna",
      isMoon: true,
      isMini: false,
      isHome: false,
      isActive: false,
      buildQueueHead: null,
      shipQueueHead: null,
      defenseQueueHead: { defenseId: "needleTurret", count: 4, completesAt: later },
    };
    const mini = {
      ...home,
      id: "mini-1",
      name: "Drift",
      isMoon: false,
      isMini: true,
      isHome: false,
      isActive: false,
      buildQueueHead: null,
      shipQueueHead: null,
      defenseQueueHead: null,
    };
    view.ownedPlanets = [home, moon, mini];
    view.hostileInbound = [
      fleet({ id: "raid-moon", targetPlanetId: moon.id, arrivesAt: view.now + 250_000 }),
      fleet({
        id: "scan-mini",
        mission: "espionage",
        targetPlanetId: mini.id,
        arrivesAt: view.now + 90_000,
      }),
      fleet({ id: "pirate", mission: "pirateRaid", targetPlanetId: home.id }),
    ];
    const html = shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
    assert.match(html, /Building 2 Recon Drone/);
    assert.match(html, /data-eta-until="/);
    assert.match(html, /\+1 more/);
    assert.match(html, /data-testid="planet-attack-moon-1"/);
    assert.match(html, /aria-label="Attack inbound"/);
    assert.match(html, /Attack inbound/);
    assert.match(html, /data-testid="planet-scan-mini-1"/);
    assert.match(html, /Scan inbound/);
    assert.match(html, /Luna · Moon/);
    assert.match(html, /Drift · Mini/);
    assert.match(html, / · idle · ATTACK/);  // build queue empty → idle even with defense queue
    assert.match(html, / · ATTACK/);
    const dropdown = html.slice(html.indexOf('data-testid="planet-dropdown"'), html.indexOf("</select>"));
    assert.doesNotMatch(dropdown, /data-eta-until/);
    assert.doesNotMatch(dropdown, /Attack inbound/);
    assert.match(html, /data-planet-status="moon-1"/);

    const bare = planetStatusInnerHtml(
      {
        id: home.id,
        name: home.name,
        coords: home.coords,
        buildQueueHead: { buildingId: "metalMine", targetLevel: 5 },
      },
      [],
      view.now,
    );
    assert.match(bare, /Building Ore Mine to L5/);
    assert.doesNotMatch(bare, /data-eta-until/);
    const option = planetOptionText(
      {
        id: moon.id,
        name: "Luna",
        coords: moon.coords,
        isMoon: true,
        defenseQueueHead: { defenseId: "needleTurret", count: 1 },
      },
      [fleet({ targetPlanetId: moon.id })],
    );
    assert.match(option, / · Moon/);
    assert.match(option, / · idle · ATTACK/);  // build empty
    assert.doesNotMatch(option, /\d+m /);
  });

  it("B7-149 the live patch updates a chip and a dropdown option", () => {
    const view = baseView();
    const home = view.ownedPlanets[0]!;
    home.buildQueueHead = null;
    home.shipQueueHead = null;
    home.defenseQueueHead = null;
    view.hostileInbound = [];
    const option = el("option", { value: home.id });
    option.textContent = "stale";
    const select = el("select", { "data-testid": "planet-dropdown" }, [option]);
    const name = el("span", { class: "planet-chip-name" });
    const status = el("span", { "data-planet-status": home.id, class: "planet-chip-status" });
    const chip = el(
      "button",
      { "data-select-planet": home.id, class: "planet-chip" },
      [name, status],
    );
    const flash = el("div", { "data-flash-slot": "" });
    const shell = el("div", { "data-testid": "game-shell" }, [select, chip]);
    const root = el("div", {}, [shell, flash]);
    assert.equal(
      patchLiveChrome(
        root as unknown as HTMLElement,
        view,
        { error: null, notice: null, busy: false },
      ),
      true,
    );
    assert.match(status.innerHTML, /idle-marker/);  // empty build queue shows Idle
    assert.match(option.textContent, / · idle/);  // idle marker in dropdown

    home.buildQueueHead = { buildingId: "metalMine", targetLevel: 5, completesAt: view.now + 90_000 };
    view.hostileInbound = [fleet({ targetPlanetId: home.id, arrivesAt: view.now + 120_000 })];
    assert.equal(
      patchLiveChrome(
        root as unknown as HTMLElement,
        view,
        { error: null, notice: null, busy: false },
      ),
      true,
    );
    assert.match(status.innerHTML, /Building Ore Mine to L5/);
    assert.match(status.innerHTML, /data-eta-until="/);
    assert.match(status.innerHTML, /data-testid="planet-attack-/);
    assert.match(option.textContent, / · building · ATTACK/);
    assert.doesNotMatch(option.textContent, /data-eta-until/);
  });

  it("B7-149 chip status stays on two lines", () => {
    const css = readFileSync(fileURLToPath(new URL("./styles-shell.css", import.meta.url)), "utf8");
    const block = css.slice(css.indexOf(".planet-chip {"), css.indexOf(".planet-chip.active"));
    assert.match(block, /max-width:\s*100%/);
    assert.match(block, /overflow:\s*hidden/);
    assert.match(block, /\.planet-chip-text \{[^}]*max-height:\s*2\.4em/);
    assert.match(block, /\.planet-chip-name \{[^}]*text-overflow:\s*ellipsis/);
    assert.match(block, /\.planet-chip-status \{[^}]*text-overflow:\s*ellipsis/);
    assert.match(block, /\.planet-attack \{[^}]*font-weight:\s*700/);
  });
});
