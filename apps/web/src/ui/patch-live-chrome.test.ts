import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createUniverse, joinUniverse, playerView } from "@starhold/game";
import { patchLiveChrome } from "./patch-chrome";

function htmlNode(initial = "") {
  let html = initial;
  let writes = 0;
  return {
    get writes() {
      return writes;
    },
    get innerHTML() {
      return html;
    },
    set innerHTML(value: string) {
      writes += 1;
      html = value;
    },
  };
}

describe("patchLiveChrome unchanged strings", () => {
  it("skips innerHTML writes when coords, selector, level, name, and status are unchanged", () => {
    const now = 1_700_000_000_000;
    const universe = createUniverse("Chrome", 1);
    const joined = joinUniverse(universe, "Patch", now);
    const view = playerView(universe, joined.player.id, now);
    const coords = htmlNode();
    const selectHtml = htmlNode();
    const level = htmlNode("<span>old</span>");
    const name = htmlNode();
    const status = htmlNode("stale");
    const body = view.ownedPlanets[0];
    assert.ok(body);
    const chipSel = `[data-select-planet="${body.id.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
    const nodes = new Map<string, unknown>([
      ['[data-testid="game-shell"]', { dataset: {} }],
      ['[data-testid="planet-coords"]', coords],
      [
        '[data-testid="planet-dropdown"]',
        {
          disabled: false,
          value: "",
          get innerHTML() {
            return selectHtml.innerHTML;
          },
          set innerHTML(value: string) {
            selectHtml.innerHTML = value;
          },
          querySelectorAll: () => [],
        },
      ],
      ['[data-testid="player-level"] .level-label', level],
      [chipSel, {
        classList: { toggle() {} },
        toggleAttribute() {},
        querySelector(sel: string) {
          if (sel === ".planet-chip-name") return name;
          if (sel === "[data-planet-status]") return status;
          return null;
        },
      }],
      ["[data-flash-slot]", htmlNode()],
    ]);
    const root = {
      querySelector: (sel: string) => nodes.get(sel) ?? null,
      querySelectorAll: () => [],
      prepend() {},
    };

    const state = { error: null, notice: null, busy: false };
    assert.equal(patchLiveChrome(root as unknown as HTMLElement, view, state), true);
    const first = {
      coords: coords.writes,
      select: selectHtml.writes,
      level: level.writes,
      name: name.writes,
      status: status.writes,
    };
    assert.equal(first.coords, 1);
    assert.equal(first.select, 1);
    assert.equal(first.level, 1);
    assert.equal(first.name, 1);
    assert.ok(coords.innerHTML.includes(view.planet.name));
    assert.ok(level.innerHTML.includes("Lv "));

    assert.equal(patchLiveChrome(root as unknown as HTMLElement, view, state), true);
    assert.equal(coords.writes, 1);
    assert.equal(selectHtml.writes, 1);
    assert.equal(level.writes, 1);
    assert.equal(name.writes, 1);
    assert.equal(status.writes, 1);

    view.planet.name = "Renamed Hold";
    const owned = view.ownedPlanets[0];
    assert.ok(owned);
    owned.name = "Renamed Hold";
    assert.equal(patchLiveChrome(root as unknown as HTMLElement, view, state), true);
    assert.equal(coords.writes, 2);
    assert.equal(name.writes, 2);
    assert.match(coords.innerHTML, /Renamed Hold/);
    assert.match(name.innerHTML, /Renamed Hold/);
  });
});
