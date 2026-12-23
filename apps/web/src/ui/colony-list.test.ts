import "../test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createUniverse, joinUniverse, playerView } from "@starhold/game";
import {
  COLONY_LIST_KEY,
  applyCustomColonyOrder,
  colonyCustomOrder,
  colonySortChoice,
  filterAndSortColonies,
  moveColonyInOrder,
  readColonyPrefs,
  resetColonyListForTests,
  setColonyCustomOrder,
  setColonySearchQuery,
  setColonySortChoice,
  visibleColonies,
  type ColonyListBody,
} from "./colony-list";
import { shellHtml } from "./render-shell";

function body(
  id: string,
  name: string,
  coords: { galaxy: number; system: number; slot: number },
  colonizedAt?: number,
): ColonyListBody {
  return { id, name, coords, colonizedAt };
}

const sample: ColonyListBody[] = [
  body("home", "Home", { galaxy: 1, system: 2, slot: 4 }),
  body("beta", "Beta", { galaxy: 1, system: 8, slot: 2 }, 200),
  body("alpha", "Alpha", { galaxy: 1, system: 3, slot: 9 }, 400),
  body("zeta", "Zeta", { galaxy: 2, system: 1, slot: 1 }, 100),
];

function memoryStore(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem(key: string) {
      return data[key] ?? null;
    },
    setItem(key: string, value: string) {
      data[key] = value;
    },
  };
}

describe("colony search and sort", () => {
  it("filters by name and by coordinates", () => {
    const byName = filterAndSortColonies(sample, { query: "alp" });
    assert.deepEqual(
      byName.map((row) => row.id),
      ["alpha"],
    );
    const byCoords = filterAndSortColonies(sample, { query: "1:8:2" });
    assert.deepEqual(
      byCoords.map((row) => row.id),
      ["beta"],
    );
  });

  it("sorts by name, coordinates, and newest, with a coords fallback", () => {
    assert.deepEqual(
      filterAndSortColonies(sample, { sort: "name" }).map((row) => row.id),
      ["alpha", "beta", "home", "zeta"],
    );
    assert.deepEqual(
      filterAndSortColonies(sample, { sort: "coords" }).map((row) => row.id),
      ["home", "alpha", "beta", "zeta"],
    );
    assert.deepEqual(
      filterAndSortColonies(sample, { sort: "newest" }).map((row) => row.id),
      ["alpha", "beta", "zeta", "home"],
    );
  });

  it("keeps the active colony selectable when the search hides it", () => {
    const rows = filterAndSortColonies(sample, { query: "zzz", activeId: "home" });
    assert.deepEqual(
      rows.map((row) => row.id),
      ["home"],
    );
  });

  it("remembers the sort choice on the device", () => {
    const store = memoryStore();
    setColonySortChoice("name");
    store.setItem(COLONY_LIST_KEY, JSON.stringify({ sort: "coords", order: ["beta"] }));
    const loaded = readColonyPrefs(store);
    assert.equal(loaded.sort, "coords");
    assert.deepEqual(loaded.order, ["beta"]);
  });

  it("hides search controls until the commander owns four bodies", () => {
    const now = 1_700_000_000_000;
    const universe = createUniverse("Few", 1);
    const { player } = joinUniverse(universe, "Solo", now);
    const html = shellHtml(playerView(universe, player.id, now), { error: null, notice: null, busy: false }, "overview", "");
    assert.doesNotMatch(html, /data-testid="colony-search-rail"/);
    assert.doesNotMatch(html, /data-testid="colony-phone-list"/);
  });

  it("keeps a hidden colony row from displaying", () => {
    const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
    assert.match(css, /\.planet-list > li\[hidden\]/);
    assert.match(css, /\.colony-phone-list > li\[hidden\]/);
    assert.match(css, /li\[hidden\][\s\S]*display:\s*none/);
  });
});

describe("custom colony order", () => {
  it("applies the saved order and appends a new colony", () => {
    const ordered = applyCustomColonyOrder(sample, ["zeta", "home"]);
    assert.deepEqual(
      ordered.map((row) => row.id),
      ["zeta", "home", "beta", "alpha"],
    );
  });

  it("ignores ids that are no longer owned", () => {
    const ordered = applyCustomColonyOrder(sample, ["gone", "alpha", "home"]);
    assert.deepEqual(
      ordered.map((row) => row.id),
      ["alpha", "home", "beta", "zeta"],
    );
  });

  it("keeps the custom order after a reload and after switching sorts", () => {
    resetColonyListForTests();
    setColonyCustomOrder(["zeta", "alpha", "beta", "home"]);
    setColonySortChoice("name");
    assert.equal(colonySortChoice(), "name");
    assert.deepEqual(colonyCustomOrder(), ["zeta", "alpha", "beta", "home"]);
    const store = memoryStore({
      [COLONY_LIST_KEY]: JSON.stringify({ sort: "coords", order: ["zeta", "alpha"] }),
    });
    const reloaded = readColonyPrefs(store);
    assert.equal(reloaded.sort, "coords");
    assert.deepEqual(reloaded.order, ["zeta", "alpha"]);
    setColonySortChoice("custom");
    resetColonyListForTests();
    setColonyCustomOrder(["zeta", "alpha", "beta", "home"]);
    setColonySortChoice("custom");
    setColonySearchQuery("");
    assert.deepEqual(
      visibleColonies(sample, "home").map((row) => row.id),
      ["zeta", "alpha", "beta", "home"],
    );
  });

  it("moves a colony up or down in the custom order", () => {
    assert.deepEqual(moveColonyInOrder(sample, ["home", "beta", "alpha", "zeta"], "alpha", "up"), [
      "home",
      "alpha",
      "beta",
      "zeta",
    ]);
  });
});
