import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SHIPS, type ExpeditionReport, type PlayerView } from "@starhold/game";
import {
  EXPEDITION_CARD_FLAVOR,
  expeditionCardModel,
  joinedShipValue,
} from "./expedition-report-view";
import { expeditionCardHtml } from "./expedition-report-card";
import { closeReportWindow, messagesPageHtml, openReportWindow, setReportCategory } from "./render-messages";

type Raw = Record<string, unknown>;

function report(extra: Raw = {}): ExpeditionReport {
  return {
    id: "x1",
    at: 1_700_000_000_000,
    missionId: "m1",
    playerId: "p1",
    targetCoords: { galaxy: 2, system: 105, slot: 16 },
    kind: "nothing",
    cargoGained: { metal: 0, crystal: 0, deuterium: 0 },
    shipsDelta: {},
    summary: "Empty void — instruments found nothing of value.",
    ...extra,
  } as unknown as ExpeditionReport;
}

function view(reports: ExpeditionReport[], combat: unknown[] = []): PlayerView {
  return {
    player: { id: "p1", name: "Alpha", eventLog: [] },
    planets: [],
    reports: combat,
    spyReports: [],
    expeditionReports: reports,
    fleets: [],
  } as unknown as PlayerView;
}

function page(reports: ExpeditionReport[]): string {
  setReportCategory("expeditions");
  return messagesPageHtml(view(reports), { sub: "expeditions" });
}

describe("CB-91b expedition card view model", () => {
  const cases: Array<[string, Raw, string]> = [
    ["resources", { kind: "resources", cargoGained: { metal: 500, crystal: 0, deuterium: 20 }, summary: "Anomaly yield" }, "resources"],
    ["ships", { kind: "ships", shipsDelta: { scout: 3 }, summary: "Expedition salvage joined the fleet" }, "ships"],
    ["starshards", { kind: "starshards", starshardsGained: 42, summary: "Rare stellar fragment cache" }, "starshards"],
    ["salvageModule", { kind: "salvageModule", summary: "Salvage module recovered: Mine boost until 2026-12-27T00:00:00Z." }, "salvageModule"],
    ["pirates", { kind: "pirates", shipsDelta: { scout: -2 }, summary: "Pirate ambush battle — attacker_win.", ambushOutcome: "attacker_win", ambushReportId: "combat_1" }, "ambush"],
    ["blackHole", { kind: "blackHole", shipsDelta: { scout: -5, hauler: -1 }, summary: "Fleet lost in a black hole — all ships and cargo destroyed." }, "blackHole"],
    ["nothing", { kind: "nothing" }, "nothing"],
    ["miniPlanet", { kind: "miniPlanet", miniCoords: { galaxy: 2, system: 9, slot: 4 }, summary: "Anomalous gravity well charted" }, "miniPlanet"],
    ["newPirateBase", { kind: "newPirateBase", newBaseCoords: { galaxy: 2, system: 3, slot: 7 }, summary: "New pirate base spawned" }, "newPirateBase"],
    ["newAlienBase", { kind: "newAlienBase", newBaseCoords: { galaxy: 2, system: 4, slot: 8 }, summary: "New alien base spawned" }, "newAlienBase"],
  ];

  for (const [kind, extra, outcome] of cases) {
    it("maps outcome " + kind + " to its own label, flavor and icon", () => {
      const model = expeditionCardModel(report(extra));
      assert.equal(model.outcome, outcome);
      assert.ok(model.label.length > 0);
      assert.equal(model.flavor, EXPEDITION_CARD_FLAVOR[model.outcome]);
      const html = expeditionCardHtml(report(extra));
      assert.match(html, new RegExp('data-outcome="' + outcome + '"'));
      assert.match(html, /expedition-outcome-icon-/);
      assert.match(html, /<svg /);
    });
  }

  it("gives all ten stored outcomes a distinct label and flavor", () => {
    const models = cases.map(([, extra]) => expeditionCardModel(report(extra)));
    assert.equal(new Set(models.map((m) => m.label)).size, 10);
    assert.equal(new Set(models.map((m) => m.flavor)).size, 10);
  });

  it("lists only resources actually found and omits zero ones", () => {
    const model = expeditionCardModel(report({ kind: "resources", cargoGained: { metal: 0, crystal: 1200, deuterium: 0 } }));
    assert.deepEqual(model.resources, [{ key: "crystal", label: "Crystal", amount: 1200 }]);
    const html = expeditionCardHtml(report({ kind: "resources", cargoGained: { metal: 0, crystal: 1200, deuterium: 0 } }));
    assert.match(html, /Crystal/);
    assert.doesNotMatch(html, /Metal/);
    assert.doesNotMatch(html, /Deuterium/);
  });

  it("values joined hulls from the game ship costs", () => {
    const ships = [
      { id: "scout" as const, name: SHIPS.scout.name, count: 3 },
      { id: "hauler" as const, name: SHIPS.hauler.name, count: 2 },
    ];
    const expected = {
      metal: SHIPS.scout.cost.metal * 3 + SHIPS.hauler.cost.metal * 2,
      crystal: SHIPS.scout.cost.crystal * 3 + SHIPS.hauler.cost.crystal * 2,
      deuterium: SHIPS.scout.cost.deuterium * 3 + SHIPS.hauler.cost.deuterium * 2,
    };
    assert.deepEqual(joinedShipValue(ships), expected);
    const model = expeditionCardModel(report({ kind: "ships", shipsDelta: { scout: 3, hauler: 2 } }));
    assert.deepEqual(model.shipValue, expected);
    assert.deepEqual(model.shipsFound.map((s) => [s.id, s.count]), [["scout", 3], ["hauler", 2]]);
  });

  it("closes the ship value list with a div, so the card markup stays balanced", () => {
    const html = expeditionCardHtml(report({ kind: "ships", shipsDelta: { scout: 3, hauler: 2 } }));
    assert.match(html, /expedition-ships-value/);
    assert.doesNotMatch(html, /<\/ul>/);
    const opens = (html.match(/<div\b/g) ?? []).length;
    const closes = (html.match(/<\/div>/g) ?? []).length;
    assert.equal(opens, closes);
  });

  it("never lists lost hulls, so a black hole card does not reveal the fleet sent", () => {
    const lost = report({ kind: "blackHole", shipsDelta: { scout: -5, hauler: -1 }, summary: "Fleet lost in a black hole — all ships and cargo destroyed." });
    const model = expeditionCardModel(lost);
    assert.deepEqual(model.shipsFound, []);
    const html = expeditionCardHtml(lost);
    assert.doesNotMatch(html, /expedition-ship-table/);
    assert.doesNotMatch(html, />5</);
    assert.doesNotMatch(html, /Ships Gained\/Lost/);
  });

  it("shows ambush win or loss and links the combat report when ambushReportId exists", () => {
    const win = expeditionCardModel(report({ kind: "pirates", summary: "Pirate ambush battle — attacker_win.", ambushOutcome: "attacker_win", ambushReportId: "combat_9" }));
    assert.deepEqual(win.ambush, { result: "win", reportId: "combat_9", foe: "pirates" });
    const html = expeditionCardHtml(report({ kind: "pirates", summary: "Pirate ambush battle — defender_win.", ambushOutcome: "defender_win", ambushReportId: "combat_9" }));
    assert.match(html, /Defeat/);
    assert.match(html, /data-open-report="combat:combat_9"/);
    assert.match(html, /View combat report/);
  });

  it("shows no combat report link on old ambush reports, and reads the result from the summary", () => {
    const old = report({ kind: "pirates", summary: "Alien ambush battle — draw." });
    const model = expeditionCardModel(old);
    assert.equal(model.outcome, "ambush");
    assert.deepEqual(model.ambush, { result: "draw", reportId: null, foe: "aliens" });
    const html = expeditionCardHtml(old);
    assert.match(html, /Draw/);
    assert.doesNotMatch(html, /View combat report/);
  });

  it("treats a rival expedition fight stored as nothing as a rival encounter", () => {
    const rival = report({
      kind: "nothing",
      summary: "Encountered rival expedition fleet (Bravo) in deep space — battle fought.",
      ambushOutcome: "attacker_win",
      ambushReportId: "combat_r",
    });
    const model = expeditionCardModel(rival);
    assert.equal(model.outcome, "rivalEncounter");
    assert.equal(model.ambush?.reportId, "combat_r");
    assert.equal(model.ambush?.foe, "rival");
  });

  it("treats a base spawn that fell back to an ambush as an ambush", () => {
    const model = expeditionCardModel(report({ kind: "newPirateBase", summary: "Pirate ambush battle — attacker_win." }));
    assert.equal(model.outcome, "ambush");
  });

  it("renders old reports that miss every optional field", () => {
    const old = { id: "old", at: 5, kind: "resources", summary: "Found scrap" } as unknown as ExpeditionReport;
    const model = expeditionCardModel(old);
    assert.equal(model.outcome, "resources");
    assert.deepEqual(model.resources, []);
    assert.equal(model.coords, null);
    assert.doesNotThrow(() => expeditionCardHtml(old));
    const empty = expeditionCardModel(undefined);
    assert.equal(empty.outcome, "nothing");
  });

  it("keeps the scripted first expedition story", () => {
    const first = report({ kind: "resources", firstLaunch: true, cargoGained: { metal: 2000, crystal: 1200, deuterium: 400 }, shipsDelta: { scout: 2, hauler: 1 }, summary: "First expedition — a silent derelict opened its hold." });
    const model = expeditionCardModel(first);
    assert.equal(model.outcome, "derelict");
    assert.match(model.story ?? "", /silent derelict/);
    assert.equal(model.shipsFound.length, 2);
  });
});

describe("CB-91b expedition cards in Messages", () => {
  it("does not repeat the raw ambush summary with its internal result code", () => {
    const html = page([report({ id: "amb", kind: "pirates", summary: "Pirate ambush battle — attacker_win.", ambushOutcome: "attacker_win", ambushReportId: "combat_3" })]);
    assert.doesNotMatch(html, /attacker_win/);
    assert.doesNotMatch(html, /expedition-legacy-note/);
    assert.match(html, /Victory/);
  });

  it("uses the expedition report header with a galaxy link and shows only what was found", () => {
    const html = page([report({ kind: "resources", cargoGained: { metal: 700, crystal: 0, deuterium: 0 }, summary: "Anomaly yield: 700m / 0c / 0d." })]);
    assert.match(html, /class="message-title">Expedition report · <a [^>]*data-galaxy-coords="2:105:16"/);
    assert.match(html, /data-testid="expedition-row-x1"/);
    assert.match(html, /Resources recovered:/);
    assert.doesNotMatch(html, /Ships Gained\/Lost/);
    assert.doesNotMatch(html, /Outcome Kind/);
  });

  it("shows debris with its field and a Harvest button only when debris exists", () => {
    const withDebris = page([report({ id: "e2", kind: "pirates", debrisCreated: { metal: 400, crystal: 80, deuterium: 0 }, summary: "Pirate ambush battle — attacker_win." })]);
    assert.match(withDebris, /400 metal, 80 crystal at <a[^>]*>2:105:16<\/a>/);
    assert.match(withDebris, /data-testid="expedition-row-harvest-e2"/);
    const none = page([report({ id: "e3" })]);
    assert.doesNotMatch(none, /expedition-row-harvest-e3/);
  });

  it("renders an old nothing report with the nothing outcome", () => {
    const html = page([report({ id: "old-x", kind: "nothing", summary: "Empty void" })]);
    assert.match(html, /data-outcome="nothing"/);
    assert.match(html, /Nothing found/);
  });

  it("keeps the derelict story card on the list and in the detail window", () => {
    const first = report({ firstLaunch: true, kind: "resources", summary: "First expedition — a silent derelict opened its hold." });
    const html = page([first]);
    assert.match(html, /data-testid="first-expedition-story"/);
    assert.match(html, /Derelict cache/);
    openReportWindow("expedition", "x1");
    try {
      const windowHtml = page([first]);
      assert.match(windowHtml, /data-testid="first-expedition-report"/);
      assert.doesNotMatch(windowHtml, /Ships Gained\/Lost/);
    } finally {
      closeReportWindow();
    }
  });
});
