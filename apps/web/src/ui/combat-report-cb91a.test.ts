
import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { SHIPS, publicCombatReport, type CombatReport, type PlayerView } from "@starhold/game";
import {
  battleSideStep,
  battleSteps,
  combatPlaceLabel,
  combatTechLine,
  combatUnitsLost,
  recoveryVesselsNeeded,
  resolveBattleStep,
} from "./combat-report-view";
import { battleBoxesHtml, battleFooterHtml, battlePanelsHtml, combatRowHtml } from "./combat-report-battle";
import { closeReportWindow, messagesPageHtml, openReportWindow } from "./render-messages";
import {
  combatBattleExtrasHtml,
  resetBattleReplayForTests,
  setBattleReplayRound,
} from "./render-fleets-panels";

function fight(extra: Partial<CombatReport> = {}): CombatReport {
  return {
    id: "rpt_cb91a",
    at: 1_700_000_000_000,
    missionId: "m1",
    attackerPlayerId: "p1",
    defenderPlayerId: "p2",
    attackerName: "Alpha",
    defenderName: "Bravo",
    targetCoords: { galaxy: 1, system: 2, slot: 3 },
    attackerBefore: { scout: 10, interceptor: 4 },
    attackerAfter: { scout: 6, interceptor: 4 },
    defenderBefore: { interceptor: 5 },
    defenderAfter: { interceptor: 1 },
    defensesBefore: { laserBattery: 10 },
    defensesAfter: { laserBattery: 8 },
    defensesDestroyed: { laserBattery: 4 },
    defensesRebuilt: { laserBattery: 2 },
    defensesPermanentlyLost: { laserBattery: 2 },
    loot: { metal: 1200, crystal: 300, deuterium: 0 },
    debrisCreated: { metal: 25_000, crystal: 15_001, deuterium: 0 },
    outcome: "attacker_win",
    rounds: 2,
    summary: "Fight",
    shareCode: "sh_cb91a",
    roundLog: [
      {
        round: 1,
        attackerLosses: { ships: { scout: 1 } },
        defenderLosses: { ships: { interceptor: 2 }, defenses: { laserBattery: 1 } },
        debrisThisRound: { metal: 100, crystal: 50, deuterium: 0 },
      },
      {
        round: 2,
        attackerLosses: { ships: { scout: 3 } },
        defenderLosses: { ships: { interceptor: 2 }, defenses: { laserBattery: 3 } },
        debrisThisRound: { metal: 200, crystal: 80, deuterium: 0 },
      },
    ],
    ...extra,
  } as CombatReport;
}

function legacy(): CombatReport {
  const r = fight();
  delete (r as Partial<CombatReport>).roundLog;
  delete (r as Partial<CombatReport>).defensesDestroyed;
  delete (r as Partial<CombatReport>).defensesRebuilt;
  delete (r as Partial<CombatReport>).defensesPermanentlyLost;
  delete (r as Partial<CombatReport>).shareCode;
  return r;
}

function view(reports: CombatReport[]): PlayerView {
  return {
    player: { id: "p1", name: "Alpha" },
    reports,
    spyReports: [],
    expeditionReports: [],
    events: [],
  } as unknown as PlayerView;
}

describe("CB-91a combat report view model", () => {
  it("counts Recovery Vessels from the catalog cargo, rounding up", () => {
    assert.equal(SHIPS.recycler.cargo, 20_000);
    assert.equal(recoveryVesselsNeeded({ metal: 0, crystal: 0 }), 0);
    assert.equal(recoveryVesselsNeeded(undefined), 0);
    assert.equal(recoveryVesselsNeeded({ metal: 20_000, crystal: 0 }), 1);
    assert.equal(recoveryVesselsNeeded({ metal: 20_000, crystal: 1 }), 2);
    assert.equal(recoveryVesselsNeeded({ metal: 25_000, crystal: 15_001 }), 3);
    assert.equal(recoveryVesselsNeeded({ metal: 0, crystal: 0, deuterium: 99_999 } as never), 0);
  });

  it("falls back to coordinates when an older report has no planet name", () => {
    assert.equal(combatPlaceLabel(legacy()), "[1:2:3]");
    assert.equal(combatPlaceLabel(fight({ targetPlanetName: "   " })), "[1:2:3]");
    assert.equal(combatPlaceLabel(fight({ targetPlanetName: "Haven" })), "Haven [1:2:3]");
  });

  it("builds Start, round and Result steps only when a round log exists", () => {
    assert.deepEqual(
      battleSteps(fight()).map((s) => s.kind),
      ["start", "round", "round", "result"],
    );
    assert.deepEqual(battleSteps(legacy()), []);
    assert.equal(resolveBattleStep(fight(), 0).kind, "start");
    assert.equal(resolveBattleStep(fight(), -1).kind, "result");
    assert.deepEqual(resolveBattleStep(fight(), 2), { kind: "round", index: 1, round: 2 });
    assert.deepEqual(resolveBattleStep(fight(), null), { kind: "round", index: 0, round: 1 });
  });

  it("tracks counts and losses per step from the round log", () => {
    const r = fight();
    const start = battleSideStep(r, "attacker", { kind: "start" });
    assert.equal(start.ships.find((row) => row.id === "scout")?.count, 10);
    assert.equal(start.lostThisStep, 0);
    const round1 = battleSideStep(r, "attacker", { kind: "round", index: 0, round: 1 });
    assert.equal(round1.ships.find((row) => row.id === "scout")?.count, 9);
    assert.equal(round1.ships.find((row) => row.id === "scout")?.lost, 1);
    const round2 = battleSideStep(r, "defender", { kind: "round", index: 1, round: 2 });
    assert.equal(round2.ships.find((row) => row.id === "interceptor")?.count, 1);
    assert.equal(round2.defenses.find((row) => row.id === "laserBattery")?.count, 6);
    assert.equal(round2.defenses.find((row) => row.id === "laserBattery")?.lost, 3);
    const result = battleSideStep(r, "defender", { kind: "result" });
    assert.equal(result.defenses.find((row) => row.id === "laserBattery")?.count, 6);
    assert.equal(result.ships.find((row) => row.id === "interceptor")?.count, 1);
  });

  it("uses stored end counts on Result even when the round log disagrees", () => {
    const r = fight({ attackerAfter: { scout: 2, interceptor: 4 } as CombatReport["attackerAfter"] });
    const result = battleSideStep(r, "attacker", { kind: "result" });
    assert.equal(result.ships.find((row) => row.id === "scout")?.count, 2);
    assert.equal(result.ships.find((row) => row.id === "scout")?.lost, 8);
  });

  it("counts defender losses with destroyed defenses, not rebuilt ones", () => {
    assert.equal(combatUnitsLost(fight(), "attacker"), 4);
    assert.equal(combatUnitsLost(fight(), "defender"), 8);
  });

  it("hides the tech line on older reports and shows stored levels on new ones", () => {
    assert.equal(combatTechLine(legacy(), "attacker"), null);
    const r = fight({
      techSnapshot: {
        attacker: { weapons: 3, armour: 2, shielding: 1 },
        defender: { weapons: 0, armour: 0, shielding: 0 },
      },
    });
    assert.deepEqual(combatTechLine(r, "attacker"), { weapons: 3, armour: 2, shielding: 1 });
  });

  it("shows the loot the report stored, including a capped haul", () => {
    const html = battleBoxesHtml(fight({ loot: { metal: 5, crystal: 0, deuterium: 0 } }));
    assert.match(html, /data-testid="battle-loot-box"/);
    assert.match(html, /Total 5</);
    const zero = battleBoxesHtml(fight({ debrisCreated: { metal: 0, crystal: 0, deuterium: 0 } }));
    assert.match(zero, /Recovery Vessels needed: 0/);
    assert.match(battleBoxesHtml(fight()), /Recovery Vessels needed: 3/);
  });
});

describe("CB-91a combat report rendering", () => {
  beforeEach(() => {
    resetBattleReplayForTests();
    closeReportWindow();
  });

  it("renders a two-column combat row with totals, share and harvest buttons", () => {
    const html = messagesPageHtml(view([fight()]), { sub: "combat" } as never);
    assert.match(html, /data-testid="combat-row-sides-rpt_cb91a"/);
    assert.match(html, /data-testid="combat-row-attacker-rpt_cb91a"/);
    assert.match(html, /data-testid="combat-row-defender-rpt_cb91a"/);
    assert.match(html, /data-testid="combat-row-loot-rpt_cb91a"[^>]*>Loot 1.5k</);
    assert.match(html, /data-testid="combat-row-debris-rpt_cb91a"[^>]*title="25k metal · 15k crystal · 0 deuterium"/);
    assert.match(html, /data-testid="combat-row-repaired-rpt_cb91a"[^>]*>Defenses repaired 2</);
    assert.match(html, /data-testid="combat-row-share-rpt_cb91a"/);
    assert.match(html, /data-testid="combat-row-harvest-rpt_cb91a"/);
    assert.match(html, /data-testid="combat-loss-attacker"/);
    assert.match(html, /Raid at <a[^>]*>1:2:3<\/a> — victory/);
  });

  it("hides harvest with no debris, share without a code, and repaired on legacy reports", () => {
    const html = messagesPageHtml(
      view([legacy()].map((r) => ({ ...r, debrisCreated: { metal: 0, crystal: 0, deuterium: 0 } }))),
      { sub: "combat" } as never,
    );
    assert.doesNotMatch(html, /combat-row-harvest-/);
    assert.doesNotMatch(html, /combat-row-share-/);
    assert.doesNotMatch(html, /combat-row-repaired-/);
    assert.match(html, /combat-row-sides-rpt_cb91a/);
  });

  it("keeps NPC names as plain text", () => {
    const html = combatRowHtml(fight({ defenderPlayerId: "npc_pirates", defenderName: "Pirate Ambush Fleet" }), "Win", "win");
    assert.match(html, /<span class="combat-npc-name">Pirate Ambush Fleet<\/span>/);
    assert.doesNotMatch(html, /combat-row-defender-name-rpt_cb91a/);
    assert.match(html, /combat-row-attacker-name-rpt_cb91a/);
  });

  it("adds Start and Result tabs around the round tabs", () => {
    const html = combatBattleExtrasHtml(fight());
    const start = html.indexOf('data-testid="battle-step-start"');
    const r1 = html.indexOf('data-testid="battle-round-tab-1"');
    const result = html.indexOf('data-testid="battle-step-result"');
    assert.ok(start >= 0 && r1 > start && result > r1);
    assert.match(combatBattleExtrasHtml(legacy()), /data-testid="battle-replay-legacy"/);
    assert.doesNotMatch(combatBattleExtrasHtml(legacy()), /battle-step-start/);
  });

  it("renders side-by-side panels for the selected step in the report window", () => {
    openReportWindow("combat", "rpt_cb91a");
    const html = messagesPageHtml(view([fight({ targetPlanetName: "Haven" })]), { sub: "combat" } as never);
    assert.match(html, /data-testid="report-subwindow"/);
    assert.match(html, /data-testid="battle-place"[^>]*><strong>Haven<\/strong>/);
    assert.match(html, /data-testid="battle-loot-box"/);
    assert.match(html, /data-testid="battle-debris-box"/);
    assert.match(html, /data-testid="battle-panel-attacker"/);
    assert.match(html, /data-testid="battle-panel-defender"/);
    assert.match(html, /data-testid="battle-footer"/);
    assert.match(html, /data-battle-step="round"/);
    setBattleReplayRound("rpt_cb91a", 0);
    assert.match(battlePanelsHtml(fight()), /data-battle-step="start"/);
    assert.match(battlePanelsHtml(fight()), />Start · fleet value/);
    setBattleReplayRound("rpt_cb91a", -1);
    assert.match(battlePanelsHtml(fight()), /data-battle-step="result"/);
    assert.match(battlePanelsHtml(fight()), /battle-unit-lost">-4</);
  });

  it("marks only the selected Start or Result tab active", () => {
    const active = (html: string) =>
      [...html.matchAll(/<button[^>]*class="battle-round-tab[^"]*is-active[^"]*"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
    setBattleReplayRound("rpt_cb91a", 0);
    assert.deepEqual(active(combatBattleExtrasHtml(fight())), ["Start"]);
    setBattleReplayRound("rpt_cb91a", -1);
    assert.deepEqual(active(combatBattleExtrasHtml(fight())), ["Result"]);
    setBattleReplayRound("rpt_cb91a", 1);
    assert.deepEqual(active(combatBattleExtrasHtml(fight())), ["R1"]);
  });

  it("renders older reports without planet name, tech or round log", () => {
    openReportWindow("combat", "rpt_cb91a");
    const html = messagesPageHtml(view([legacy()]), { sub: "combat" } as never);
    assert.match(html, /data-testid="battle-place"/);
    assert.doesNotMatch(html, /battle-place"[^>]*><strong>/);
    assert.doesNotMatch(html, /battle-tech-/);
    assert.doesNotMatch(html, /battle-panel-attacker/);
    assert.match(html, /data-testid="battle-replay-legacy"/);
    assert.match(html, /data-testid="battle-ship-totals-attacker"/);
    assert.match(html, /Recovery Vessels needed: 3/);
  });

  it("shows tech lines in the private window only", () => {
    const r = fight({
      techSnapshot: {
        attacker: { weapons: 3, armour: 2, shielding: 1 },
        defender: { weapons: 4, armour: 4, shielding: 4 },
      },
    });
    openReportWindow("combat", "rpt_cb91a");
    const html = messagesPageHtml(view([r]), { sub: "combat" } as never);
    assert.match(html, /data-testid="battle-tech-attacker">Weapons 3 \(\+24%\)/);
    assert.match(html, /data-testid="battle-tech-defender"/);
    const pub = publicCombatReport(r);
    assert.ok(pub);
    assert.equal("techSnapshot" in (pub as object), false);
    assert.equal("targetPlanetName" in (pub as object), false);
  });

  it("writes a footer with the winner and units lost", () => {
    const html = battleFooterHtml(fight(), "Win");
    assert.match(html, /Alpha won/);
    assert.match(html, /Units lost: attacker 4, defender 8/);
    assert.match(html, /2 rounds/);
  });
});
