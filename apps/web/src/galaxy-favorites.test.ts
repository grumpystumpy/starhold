import "./test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { PlayerView } from "@starhold/game";
import {
  FAVORITES_FULL_NOTICE,
  GALAXY_FAVORITES_CAP,
  GALAXY_FAVORITES_KEY,
  browserFavoriteStorage,
  favoriteId,
  labelGalaxyFavorite,
  loadGalaxyFavorites,
  removeGalaxyFavorite,
  saveGalaxyFavorites,
  toggleGalaxyFavorite,
  type FavoriteStorage,
  type GalaxyFavorite,
} from "./galaxy-favorites";
import { galaxyPanel } from "./ui/render-fleets-panels";

class MemoryStorage implements FavoriteStorage {
  readonly items = new Map<string, string>();
  writes = 0;
  failGet = false;
  failSet = false;
  getItem(key: string): string | null {
    if (this.failGet) throw new Error("get blocked");
    return this.items.has(key) ? this.items.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    if (this.failSet) throw new Error("set blocked");
    this.writes += 1;
    this.items.set(key, value);
  }
}

const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

afterEach(() => {
  if (storageDescriptor) {
    Object.defineProperty(globalThis, "localStorage", storageDescriptor);
  } else {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

function installStorage(storage: FavoriteStorage): void {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage,
  });
}

function spot(
  galaxy: number,
  system: number,
  slot: number | null,
): { galaxy: number; system: number; slot: number | null } {
  return { galaxy, system, slot };
}

function slotRow(n: number, extra: Record<string, unknown> = {}) {
  return {
    coords: { galaxy: 1, system: 5, slot: n },
    planetId: null,
    playerId: null,
    playerName: null,
    allianceTag: null,
    empirePoints: 0,
    isOwn: false,
    hasMoon: false,
    moonId: null,
    debris: null,
    artId: `art-${n}`,
    artThumbUrl: "/t.webp",
    allianceMarker: null,
    ...extra,
  };
}

function galaxyView(): PlayerView {
  return {
    alliance: { id: "a1", myRole: "member", markers: [] },
    galaxy: {
      galaxy: 1,
      system: 5,
      slots: [
        slotRow(1, {
          planetId: "own",
          playerId: "p1",
          playerName: "Alpha",
          allianceTag: "ACE",
          isOwn: true,
          empirePoints: 10,
        }),
        slotRow(2, {
          planetId: "other",
          playerId: "p2",
          playerName: "Rival",
          allianceTag: "FOE",
          empirePoints: 20,
          allianceMarker: { note: "Raid target", markedBy: "Beta" },
        }),
        slotRow(3),
      ],
      minis: [
        {
          planetId: "mini-1",
          name: "Outpost",
          coords: { galaxy: 1, system: 5, slot: 21 },
          artId: "mini",
          artThumbUrl: "/m.webp",
          playerName: "Scout",
          isOwn: false,
          debris: null,
        },
      ],
      asteroids: [],
    },
  } as unknown as PlayerView;
}

describe("galaxy favorites storage", () => {
  it("adds a system and an occupied slot, then removes them", () => {
    const storage = new MemoryStorage();
    const added = toggleGalaxyFavorite(storage, spot(1, 5, null));
    assert.equal(added.notice, null);
    assert.deepEqual(added.favorites, [
      { galaxy: 1, system: 5, slot: null, label: "" },
    ]);
    const both = toggleGalaxyFavorite(storage, spot(1, 5, 2));
    assert.deepEqual(
      both.favorites.map((row) => favoriteId(row)),
      ["1:5", "1:5:2"],
    );

    const removed = removeGalaxyFavorite(storage, "1:5");
    assert.deepEqual(removed.map((row) => favoriteId(row)), ["1:5:2"]);
    const cleared = toggleGalaxyFavorite(storage, spot(1, 5, 2));
    assert.deepEqual(cleared.favorites, []);
    assert.equal(storage.getItem(GALAXY_FAVORITES_KEY), "[]");
  });

  it("refuses a 21st favorite without writing, and still removes one at the cap", () => {
    const storage = new MemoryStorage();
    for (let system = 1; system <= GALAXY_FAVORITES_CAP; system += 1) {
      const result = toggleGalaxyFavorite(storage, spot(1, system, null));
      assert.equal(result.notice, null);
      assert.equal(result.favorites.length, system);
    }
    const stored = storage.getItem(GALAXY_FAVORITES_KEY);
    const writes = storage.writes;
    const full = toggleGalaxyFavorite(storage, spot(2, 1, null));
    assert.equal(full.notice, FAVORITES_FULL_NOTICE);
    assert.equal(full.favorites.length, GALAXY_FAVORITES_CAP);
    assert.equal(storage.getItem(GALAXY_FAVORITES_KEY), stored);
    assert.equal(storage.writes, writes);

    const removed = toggleGalaxyFavorite(storage, spot(1, 1, null));
    assert.equal(removed.notice, null);
    assert.equal(removed.favorites.length, GALAXY_FAVORITES_CAP - 1);
    assert.equal(
      removed.favorites.some((row) => favoriteId(row) === "1:1"),
      false,
    );
  });

  it("clamps a label to 32 characters and ignores an unknown id", () => {
    const storage = new MemoryStorage();
    toggleGalaxyFavorite(storage, spot(3, 12, 7));
    const long = `  ${"x".repeat(40)}  `;
    labelGalaxyFavorite(storage, "3:12:7", long);
    const saved = loadGalaxyFavorites(storage);
    assert.equal(saved.length, 1);
    assert.equal(saved[0]!.label, "x".repeat(32));

    const before = storage.getItem(GALAXY_FAVORITES_KEY);
    const writes = storage.writes;
    labelGalaxyFavorite(storage, "9:9", "nope");
    labelGalaxyFavorite(storage, "not-an-id", "nope");
    assert.equal(storage.getItem(GALAXY_FAVORITES_KEY), before);
    assert.equal(storage.writes, writes);
  });

  it("drops corrupt rows and does not write them back", () => {
    const storage = new MemoryStorage();
    const rows: unknown[] = [
      { galaxy: 1, system: 5, slot: null, label: "  home  " },
      { galaxy: "1", system: 5 },
      { galaxy: 1, system: 5, slot: null, label: "dup" },
      null,
      { galaxy: 11, system: 1 },
      { galaxy: 1, system: 5, slot: 0 },
      { galaxy: 1, system: 5, slot: 30 },
      { galaxy: 1, system: 2, label: 4 },
      { galaxy: 1, system: 8, slot: 2, label: "ok" },
    ];
    for (let system = 1; system <= 25; system += 1) {
      rows.push({ galaxy: 2, system, slot: null, label: "" });
    }
    storage.setItem(GALAXY_FAVORITES_KEY, JSON.stringify(rows));
    const writes = storage.writes;
    const loaded = loadGalaxyFavorites(storage);
    assert.equal(loaded[0]!.label, "home");
    assert.equal(favoriteId(loaded[1]!), "1:8:2");
    assert.equal(loaded.length, GALAXY_FAVORITES_CAP);
    assert.equal(storage.writes, writes);
    assert.equal(storage.getItem(GALAXY_FAVORITES_KEY), JSON.stringify(rows));

    for (const raw of ["not-json", "null", "42", "{\"ok\":true}", "[]"]) {
      storage.setItem(GALAXY_FAVORITES_KEY, raw);
      assert.deepEqual(loadGalaxyFavorites(storage), []);
    }
    storage.failGet = true;
    assert.deepEqual(loadGalaxyFavorites(storage), []);
    storage.failGet = false;
    storage.failSet = true;
    assert.doesNotThrow(() => toggleGalaxyFavorite(storage, spot(1, 4, null)));
    assert.doesNotThrow(() => saveGalaxyFavorites(storage, []));
  });
});

describe("galaxy favorites panel", () => {
  it("stars the saved system and occupied slot, leaves the alliance pin alone, and escapes the label", () => {
    const storage = new MemoryStorage();
    const favorites: GalaxyFavorite[] = [
      { galaxy: 1, system: 5, slot: null, label: "" },
      { galaxy: 1, system: 5, slot: 2, label: `A<B "&` },
    ];
    saveGalaxyFavorites(storage, favorites);
    installStorage(storage);

    const html = galaxyPanel(galaxyView(), false);
    assert.match(html, /data-testid="galaxy-favorite-system"[^>]*aria-pressed="true"/);
    assert.match(html, /data-testid="galaxy-favorite-system"[^>]*>★<\/button>/);
    assert.match(html, /data-testid="galaxy-favorite-slot-2"[^>]*aria-pressed="true"/);
    assert.match(html, /data-testid="galaxy-favorite-slot-1"[^>]*aria-pressed="false"/);
    assert.match(html, /data-testid="galaxy-favorite-slot-1"[^>]*>☆<\/button>/);
    assert.doesNotMatch(html, /data-testid="galaxy-favorite-slot-3"/);
    assert.match(html, /data-testid="galaxy-favorite-slot-21"[^>]*aria-pressed="false"/);
    assert.match(html, /data-testid="galaxy-marker-2"/);
    assert.match(html, /class="galaxy-marker-pin"[^>]*>◆<\/button>/);
    assert.match(html, /<span class="galaxy-slot-label"><button type="button" class="commander-name"[^>]*>Rival<\/button> \[FOE\]/);
    assert.doesNotMatch(
      html,
      /galaxy-slot-label[^>]*>[^<]*galaxy-favorite/,
    );
    assert.match(html, /data-testid="galaxy-favorite-1:5"/);
    assert.match(html, /data-testid="galaxy-favorite-jump-1:5:2"/);
    assert.match(html, /data-galaxy-favorite-remove="1:5:2"/);
    const amp = String.fromCharCode(38, 97, 109, 112, 59);
    const lt = String.fromCharCode(38, 108, 116, 59);
    const quot = String.fromCharCode(38, 113, 117, 111, 116, 59);
    const escapedLabel = `A<B "&`.replaceAll("&", amp).replaceAll("<", lt).replaceAll('"', quot);
    assert.ok(html.includes(`value="${escapedLabel}"`));
    assert.doesNotMatch(html, /data-testid="galaxy-favorites-empty"/);

    const busy = galaxyPanel(galaxyView(), true);
    assert.match(busy, /data-testid="galaxy-favorite-system"[^>]*disabled/);
    assert.match(busy, /data-testid="galaxy-favorite-jump-1:5"[^>]*disabled/);
  });

  it("renders an empty list when localStorage is missing, corrupt, or blocked", () => {
    const view = galaxyView();
    const plain = galaxyPanel(view, false);
    assert.match(plain, /data-testid="galaxy-favorites-empty"/);
    assert.match(plain, /data-testid="galaxy-favorite-system"[^>]*aria-pressed="false"/);

    const storage = new MemoryStorage();
    storage.setItem(GALAXY_FAVORITES_KEY, "{");
    installStorage(storage);
    assert.doesNotThrow(() => galaxyPanel(view, false));
    assert.match(galaxyPanel(view, false), /data-testid="galaxy-favorites-empty"/);

    storage.failGet = true;
    assert.doesNotThrow(() => galaxyPanel(view, false));
    assert.match(galaxyPanel(view, false), /data-testid="galaxy-panel"/);

    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("blocked");
      },
    });
    assert.equal(browserFavoriteStorage(), null);
    assert.doesNotThrow(() => galaxyPanel(view, false));
    assert.match(galaxyPanel(view, false), /data-testid="galaxy-favorites"/);
  });
});

describe("galaxy favorite jump", () => {
  it("jumps through doGalaxyJump with one state GET", async () => {
    const handlerSource = readFileSync(
      fileURLToPath(new URL("./main-handlers-click.ts", import.meta.url)),
      "utf8",
    );
    assert.match(handlerSource, /data-galaxy-favorite-jump[\s\S]{0,180}jumpToGalaxyFavorite/);
    const labelBlock = handlerSource.match(
      /data-galaxy-favorite-label[\s\S]{0,240}?return;/,
    );
    assert.ok(labelBlock, "label change saves without painting");
    assert.match(labelBlock[0], /labelGalaxyFavorite/);
    assert.doesNotMatch(labelBlock[0], /schedulePaint/);

    const { session, setPaintImpl } = await import("./session");
    const { jumpToGalaxyFavorite } = await import("./main-handlers-click");

    function located(galaxy: number, system: number): PlayerView {
      return {
        now: 1_700_000_000_000,
        player: { id: "p1", name: "Commander", research: {}, researchQueue: [] },
        planet: {
          id: "pl1",
          name: "Home",
          coords: { galaxy: 1, system: 4, slot: 1 },
          buildings: {},
          buildQueue: [],
          shipQueue: [],
          defenseQueue: [],
          ships: {},
          defenses: {},
        },
        galaxy: { galaxy, system },
        fleets: [],
      } as unknown as PlayerView;
    }

    const urls: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? "GET").toUpperCase();
      urls.push(`${method} ${url}`);
      const query = new URL(url, "http://127.0.0.1");
      return new Response(
        JSON.stringify(
          located(
            Number(query.searchParams.get("galaxy") ?? "1"),
            Number(query.searchParams.get("system") ?? "4"),
          ),
        ),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    setPaintImpl(() => {});
    session.view = located(1, 4);
    session.galaxyGalaxy = null;
    session.galaxySystem = null;
    session.busy = false;
    session.error = null;
    session.notice = null;

    const stateGets = () =>
      urls.filter((line) => line.startsWith("GET ") && line.includes("/api/state"));

    try {
      await jumpToGalaxyFavorite("nope");
      await jumpToGalaxyFavorite(null);
      assert.deepEqual(urls, []);

      await jumpToGalaxyFavorite("2:10:4");
      const jumpGets = stateGets();
      assert.equal(jumpGets.length, 1);
      assert.match(jumpGets[0]!, /[?&]galaxy=2(?:&|$)/);
      assert.match(jumpGets[0]!, /[?&]system=10(?:&|$)/);
      assert.match(jumpGets[0]!, /[?&]scanners=1(?:&|$)/);
      assert.equal(urls.filter((line) => line.startsWith("POST ")).length, 0);
      assert.equal(session.galaxyGalaxy, 2);
      assert.equal(session.galaxySystem, 10);

      urls.length = 0;
      await jumpToGalaxyFavorite("2:10");
      assert.deepEqual(stateGets(), []);
    } finally {
      globalThis.fetch = originalFetch;
      session.busy = false;
    }
  });
});
