import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ExpeditionReport, PlayerView } from "@starhold/game";
import {
  expeditionSummaryHtml,
  summarizeExpeditions,
} from "./expedition-summary";
import {
  messagesPageHtml,
  setMessagesTab,
  setReportCategory,
} from "./render-messages";

function report(
  partial: Partial<ExpeditionReport> & Pick<ExpeditionReport, "id" | "kind">,
): ExpeditionReport {
  return {
    at: 1_700_000_000_000,
    missionId: "m1",
    playerId: "p1",
    targetCoords: { galaxy: 1, system: 1, slot: 16 },
    cargoGained: { metal: 0, crystal: 0, deuterium: 0 },
    shipsDelta: {},
    summary: partial.kind,
    ...partial,
  };
}

function view(overrides: Partial<PlayerView> = {}): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: {
      id: "p1",
      name: "Alpha",
      eventLog: [],
    } as PlayerView["player"],
    planet: { id: "pl1" } as PlayerView["planet"],
    reports: [],
    spyReports: [],
    expeditionReports: [],
    ...overrides,
  } as PlayerView;
}

describe("expedition summary", () => {
  it("counts finds by kind and totals gained from known reports and the logbook", () => {
    const reports = [
      report({
        id: "r1",
        kind: "resources",
        cargoGained: { metal: 100, crystal: 40, deuterium: 10 },
      }),
      report({
        id: "r2",
        kind: "ships",
        shipsDelta: { scout: 2, hauler: 1 },
      }),
      report({
        id: "r3",
        kind: "starshards",
        starshardsGained: 12,
      }),
      report({ id: "r4", kind: "salvageModule" }),
      report({
        id: "r5",
        kind: "pirates",
        shipsDelta: { scout: -1 },
        cargoGained: { metal: 5, crystal: 0, deuterium: 0 },
      }),
      report({ id: "r6", kind: "blackHole" }),
      report({ id: "r7", kind: "nothing" }),
      report({ id: "r8", kind: "miniPlanet" }),
      report({ id: "r9", kind: "newPirateBase" }),
      report({ id: "r10", kind: "newAlienBase" }),
    ];
    const playerView = view({
      expeditionReports: reports,
      player: {
        id: "p1",
        name: "Alpha",
        eventLog: [],
        expeditionLogbook: {
          total: 40,
          resourcesFound: 9000,
          shipsFound: 8,
          modulesFound: 2,
          ambushes: 3,
          blackHoles: 1,
          bestHaul: 1200,
        },
      } as PlayerView["player"],
    });

    const summary = summarizeExpeditions(playerView);
    assert.equal(summary.empty, false);
    assert.equal(summary.expeditionsRun, 40);
    assert.equal(summary.lifetime.resourcesFound, 9000);
    assert.equal(summary.lifetime.shipsFound, 8);
    assert.equal(summary.lifetime.modulesFound, 2);
    assert.equal(summary.lifetime.ambushes, 3);
    assert.equal(summary.lifetime.blackHoles, 1);
    assert.equal(summary.lifetime.bestHaul, 1200);
    assert.equal(summary.recent.reportCount, 10);
    assert.equal(summary.recent.kinds.resources, 1);
    assert.equal(summary.recent.kinds.ships, 1);
    assert.equal(summary.recent.kinds.starshards, 1);
    assert.equal(summary.recent.kinds.salvageModule, 1);
    assert.equal(summary.recent.kinds.pirates, 1);
    assert.equal(summary.recent.kinds.blackHole, 1);
    assert.equal(summary.recent.kinds.nothing, 1);
    assert.equal(summary.recent.kinds.miniPlanet, 1);
    assert.equal(summary.recent.kinds.newPirateBase, 1);
    assert.equal(summary.recent.kinds.newAlienBase, 1);
    assert.equal(summary.recent.cargo.metal, 105);
    assert.equal(summary.recent.cargo.crystal, 40);
    assert.equal(summary.recent.cargo.deuterium, 10);
    assert.equal(summary.recent.starshards, 12);
    assert.equal(summary.recent.ships.scout, 2);
    assert.equal(summary.recent.ships.hauler, 1);

    const html = expeditionSummaryHtml(playerView);
    assert.match(html, /data-testid="expedition-summary"/);
    assert.match(html, /data-testid="expedition-summary-run">Expeditions run 40</);
    assert.match(html, /data-testid="expedition-summary-kind-resources">Resources 1</);
    assert.match(html, /data-testid="expedition-summary-kind-starshards">Starshards 1</);
    assert.match(html, /data-testid="expedition-summary-kind-salvageModule">Salvage module 1</);
    assert.match(html, /data-testid="expedition-summary-kind-pirates">Ambush 1</);
    assert.match(html, /data-testid="expedition-summary-kind-nothing">Nothing 1</);
    assert.match(html, /data-testid="expedition-summary-recent-label">From 10 recent reports/);
    assert.match(html, /data-testid="expedition-summary-metal">Metal 105</);
    assert.match(html, /data-testid="expedition-summary-crystal">Crystal 40</);
    assert.match(html, /data-testid="expedition-summary-deuterium">Deuterium 10</);
    assert.match(html, /data-testid="expedition-summary-starshards">Starshards 12</);
    assert.match(html, /2× Recon Drone/);
    assert.match(html, /1× Mining Freighter/);
    assert.doesNotMatch(html, /data-testid="expedition-summary-empty"/);
  });

  it("shows a short empty line when no expeditions have run", () => {
    const html = expeditionSummaryHtml(view());
    assert.match(html, /data-testid="expedition-summary-empty"/);
    assert.match(html, /No expeditions yet/);
    assert.doesNotMatch(html, /Expeditions run 0/);
    assert.doesNotMatch(html, /Metal 0/);
  });

  it("renders the card in the Expeditions category and not in others", () => {
    setMessagesTab("inbox");
    const filled = view({
      expeditionReports: [
        report({
          id: "e1",
          kind: "resources",
          cargoGained: { metal: 20, crystal: 0, deuterium: 0 },
        }),
      ],
    });
    try {
      setReportCategory("expeditions");
      const expeditions = messagesPageHtml(filled);
      assert.match(expeditions, /data-testid="expedition-summary"/);
      assert.match(expeditions, /data-testid="expedition-summary-run">Expeditions run 1</);
      assert.match(expeditions, /data-testid="expedition-summary-kind-resources">Resources 1</);
      assert.doesNotMatch(expeditions, /data-testid="expedition-summary-kind-ships"/);
      assert.match(expeditions, /data-testid="report-tab-expeditions"/);

      for (const category of ["all", "espionage", "combat", "transport"] as const) {
        setReportCategory(category);
        const html = messagesPageHtml(filled);
        assert.doesNotMatch(html, /data-testid="expedition-summary"/, category);
      }
    } finally {
      setReportCategory("all");
    }
  });
});
