import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { parseFleetCoords, parseGalaxyCoords } from "../galaxy-coords";
import {
  QUICK_JUMP_COMMANDER_LIMIT,
  closeQuickJump,
  quickJumpChromeHtml,
  quickJumpResults,
  reduceQuickJumpKey,
  resetQuickJumpForTests,
  setQuickJumpQuery,
  type QuickJumpSources,
} from "./quick-jump";

const home = { galaxy: 1, system: 2, slot: 3 };

function sources(extra: Partial<QuickJumpSources> = {}): QuickJumpSources {
  return { currentGalaxy: 1, ...extra };
}

describe("quick jump pages", () => {
  it("matches labels and ids, case-insensitive, exact then prefix then contains", () => {
    const ship = quickJumpResults("SHIP", sources());
    assert.deepEqual(
      ship.pages.map((hit) => hit.label),
      ["Shipyard"],
    );
    assert.equal(ship.pages[0]?.page, "shipyard");
    assert.equal(ship.ranked[0]?.kind, "page");

    const partial = quickJumpResults("yard", sources());
    assert.deepEqual(
      partial.pages.map((hit) => hit.label),
      ["Shipyard"],
    );

    const ranked = quickJumpResults("s", sources());
    assert.deepEqual(
      ranked.pages.map((hit) => hit.label),
      [
        "Shipyard",
        "Simulator",
        "Shop",
        "Seasons",
        "Goals",
        "Buildings",
        "Defenses",
        "Research",
        "Highscore",
        "Alliances",
        "Messages",
      ],
    );
    assert.ok(ranked.pages[0]!.score > ranked.pages.at(-1)!.score);
  });
});

describe("quick jump coordinates", () => {
  it("parses 1:1:7 as a slot and 1:150 as a system", () => {
    const slot = quickJumpResults("1:1:7", sources());
    assert.equal(slot.error, null);
    assert.equal(slot.pages.length, 0);
    assert.deepEqual(slot.coords[0], {
      kind: "coords",
      galaxy: 1,
      system: 1,
      slot: 7,
      label: "1:1:7",
      score: 3,
    });

    const system = quickJumpResults("1:150", sources({ currentGalaxy: 4 }));
    assert.equal(system.error, null);
    assert.equal(system.coords[0]?.slot, null);
    assert.equal(system.coords[0]?.galaxy, 1);
    assert.equal(system.coords[0]?.system, 150);
    assert.equal(system.coords[0]?.label, "1:150");

    const pair = quickJumpResults("1:1", sources());
    assert.equal(pair.coords[0]?.slot, null);
    assert.equal(pair.coords[0]?.label, "1:1");
    assert.notEqual(pair.coords[0]?.label, "1:1:7");
  });

  it("shows the parser error for out-of-range coordinates and does not jump", () => {
    const fleet = quickJumpResults("1:1:16", sources());
    const fleetParsed = parseFleetCoords("1:1:16");
    assert.ok("error" in fleetParsed);
    assert.equal(fleet.error, fleetParsed.error);
    assert.equal(fleet.ranked.length, 0);
    assert.equal(fleet.coords.length, 0);

    const galaxy = quickJumpResults("1:400", sources());
    const galaxyParsed = parseGalaxyCoords("1:400", 1);
    assert.ok("error" in galaxyParsed);
    assert.equal(galaxy.error, galaxyParsed.error);
    assert.equal(galaxy.ranked.length, 0);

    const low = quickJumpResults("0:1", sources());
    assert.equal(low.ranked.length, 0);
    assert.ok(low.error);
  });
});

describe("quick jump commanders", () => {
  const people: QuickJumpSources = sources({
    roster: [
      { id: "p1", name: "Nova", coords: home },
      { id: "p2", name: "Novak", coords: { galaxy: 2, system: 4, slot: 5 } },
    ],
    highscores: [
      { playerId: "p1", name: "Nova", coords: { galaxy: 9, system: 9, slot: 9 } },
    ],
    slots: [
      {
        playerId: "p1",
        playerName: "Nova",
        coords: { galaxy: 3, system: 3, slot: 3 },
      },
      {
        playerId: null,
        playerName: "Ghost",
        coords: { galaxy: 1, system: 5, slot: 4 },
      },
    ],
  });

  it("matches case-insensitive partial names and keeps one home row per id", () => {
    const exact = quickJumpResults("nova", people);
    assert.deepEqual(
      exact.commanders.map((hit) => hit.name),
      ["Nova", "Novak"],
    );
    assert.equal(exact.commanders[0]?.score, 3);
    assert.equal(exact.commanders[1]?.score, 2);
    assert.equal(exact.commanders[0]?.playerId, "p1");
    assert.deepEqual(
      [exact.commanders[0]?.galaxy, exact.commanders[0]?.system, exact.commanders[0]?.slot],
      [home.galaxy, home.system, home.slot],
    );

    const partial = quickJumpResults("VAK", people);
    assert.deepEqual(
      partial.commanders.map((hit) => hit.name),
      ["Novak"],
    );

    const ghost = quickJumpResults("ghost", people);
    assert.equal(ghost.commanders[0]?.playerId, null);
    assert.equal(ghost.commanders[0]?.galaxy, 1);
    assert.equal(ghost.commanders[0]?.slot, 4);
  });

  it("ranks pages before commanders and caps the commander list", () => {
    const mixed = quickJumpResults("n", {
      ...people,
      roster: [{ id: "p9", name: "Researcher", coords: home }],
    });
    const kinds = mixed.ranked.map((hit) => hit.kind);
    const firstCommander = kinds.indexOf("commander");
    const lastPage = kinds.lastIndexOf("page");
    assert.ok(lastPage >= 0 && firstCommander > lastPage);

    const many = quickJumpResults("n", sources({
      roster: Array.from({ length: QUICK_JUMP_COMMANDER_LIMIT + 1 }, (_, i) => ({
        id: `p${String(i).padStart(2, "0")}`,
        name: `N${String(i).padStart(2, "0")}`,
        coords: home,
      })),
    }));
    assert.equal(many.commanders.length, QUICK_JUMP_COMMANDER_LIMIT);
    assert.equal(many.commanders[0]?.name, "N00");
    assert.equal(many.commanders.at(-1)?.name, "N07");
  });

  it("is empty when the client has no roster, highscores, or galaxy names", () => {
    const model = quickJumpResults("nova", sources());
    assert.equal(model.commanders.length, 0);
    assert.equal(model.ranked.length, 0);
    assert.equal(model.error, null);
  });
});

describe("quick jump keyboard", () => {
  it("moves the highlight, activates the highlight or the first row, and Escape closes", () => {
    const down = reduceQuickJumpKey("ArrowDown", {
      listOpen: true,
      phoneOpen: false,
      active: -1,
      count: 3,
      inInput: true,
    });
    assert.equal(down.handled, true);
    assert.equal(down.active, 0);
    assert.equal(down.activateIndex, -1);

    const next = reduceQuickJumpKey("ArrowDown", { ...down, count: 3, inInput: true });
    assert.equal(next.active, 1);
    const wrap = reduceQuickJumpKey("ArrowUp", {
      listOpen: true,
      phoneOpen: true,
      active: 0,
      count: 3,
      inInput: true,
    });
    assert.equal(wrap.active, 2);
    assert.equal(wrap.phoneOpen, true);

    const first = reduceQuickJumpKey("Enter", {
      listOpen: true,
      phoneOpen: true,
      active: -1,
      count: 3,
      inInput: true,
    });
    assert.equal(first.activateIndex, 0);
    assert.equal(first.listOpen, false);
    assert.equal(first.phoneOpen, false);

    const picked = reduceQuickJumpKey("Enter", {
      listOpen: true,
      phoneOpen: false,
      active: 2,
      count: 3,
      inInput: true,
    });
    assert.equal(picked.activateIndex, 2);

    const closed = reduceQuickJumpKey("Escape", {
      listOpen: true,
      phoneOpen: true,
      active: 1,
      count: 3,
      inInput: true,
    });
    assert.equal(closed.handled, true);
    assert.equal(closed.listOpen, false);
    assert.equal(closed.phoneOpen, false);
    assert.equal(closed.active, -1);

    const idle = reduceQuickJumpKey("Escape", {
      listOpen: false,
      phoneOpen: false,
      active: -1,
      count: 0,
      inInput: true,
    });
    assert.equal(idle.handled, false);

    const typing = reduceQuickJumpKey("ArrowDown", {
      listOpen: false,
      phoneOpen: false,
      active: -1,
      count: 0,
      inInput: true,
    });
    assert.equal(typing.handled, false);
  });
});

describe("quick jump markup", () => {
  after(() => {
    resetQuickJumpForTests();
  });

  it("keeps the query in the field, escapes names, and closes without dropping the text", () => {
    resetQuickJumpForTests();
    setQuickJumpQuery("ship");
    const open = quickJumpChromeHtml(null);
    assert.match(open, /value="ship"/);
    assert.match(open, /aria-expanded="true"/);
    assert.match(open, />Shipyard</);
    assert.match(open, /data-testid="quick-jump-list">/);

    setQuickJumpQuery("shipy");
    const updated = quickJumpChromeHtml({
      roster: [{ id: "p1", name: `<b>Shipy</b>`, coords: home }],
    });
    assert.match(updated, /value="shipy"/);
    assert.equal(updated.includes("&" + "lt;b&" + "gt;Shipy&" + "lt;/b&" + "gt;"), true);
    assert.equal(updated.includes("<b>"), false);

    closeQuickJump();
    const closed = quickJumpChromeHtml(null);
    assert.match(closed, /aria-expanded="false"/);
    assert.match(closed, /data-testid="quick-jump-list" hidden>/);
    assert.match(closed, /value="shipy"/);
  });

  it("shows the coordinate error text in the list", () => {
    resetQuickJumpForTests();
    const parsed = parseGalaxyCoords("11:1", 1);
    assert.ok("error" in parsed);
    setQuickJumpQuery("11:1");
    const html = quickJumpChromeHtml(null);
    assert.match(html, /data-testid="quick-jump-error"/);
    assert.match(html, new RegExp(parsed.error.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.doesNotMatch(html, /data-quick-jump-index=/);
  });
});

describe("quick jump list survives a page morph", () => {
  after(() => {
    resetQuickJumpForTests();
  });

  it("keeps an open list in the header when the main column is morphed", async () => {
    const { installMorphTestDom, uninstallMorphTestDom } = await import("./morph-dom-test-dom");
    installMorphTestDom();
    const app = document.createElement("div");
    app.id = "app";
    document.body.append(app);
    try {
      const { morphHtml } = await import("./morph-dom");
      const host = document.createElement("div");
      host.innerHTML = `<header><div data-quick-jump-root><ul id="quick-jump-list" data-testid="quick-jump-list"><li role="option">Shipyard</li></ul></div></header><main id="page-main">Overview</main>`;
      document.body.append(host);
      const main = host.querySelector<HTMLElement>("#page-main");
      assert.ok(main);
      morphHtml(main, "Shipyard page");
      const list = host.querySelector("[data-testid='quick-jump-list']");
      const option = list?.querySelector("li");
      assert.equal(option?.childNodes[0]?.textContent, "Shipyard");
      assert.equal(main.childNodes[0]?.textContent, "Shipyard page");
    } finally {
      uninstallMorphTestDom();
    }
  });
});
