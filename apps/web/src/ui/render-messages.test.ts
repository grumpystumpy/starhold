import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { CombatReport, EspionageReport, PlayerView } from "@starhold/game";
import { createUniverse, joinUniverse, playerView } from "@starhold/game";
import {
  categoryLabel,
  closeReportWindow,
  collectInbox,
  combatLossSummary,
  combatReadoutHtml,
  inboxBucket,
  inboxUnreadCount,
  messagesPageHtml,
  collectCommanderNames,
  matchCommanderSuggestions,
  setMailReplyTo,
  openReportWindow,
  previousSpyReport,
  setCompareSpy,
  setConfirmDelete,
  setCommanderMail,
  setMessagesTab,
  spyReportActionsHtml,
  setInboxFilter,
  setMessagePage,
  setMessageSection,
  openTabDeleteIds,
  toggleMessageStar,
  spyCompareSections,
  setReportCategory,
  setReportSort,
} from "./render-messages";
import { fmt, fmtCompact } from "./format";
import { combatBattleExtrasHtml } from "./render-fleets-panels";
import { placementForKind, resetMessageBoardForTests } from "./message-board";

function baseView(overrides: Partial<PlayerView> = {}): PlayerView {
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

function inboxRow(html: string, id: string): string {
  const start = html.indexOf(`id="${id}"`);
  assert.ok(start >= 0, id);
  const open = html.lastIndexOf("<li", start);
  const next = html.indexOf('<li class="message-row', start + 1);
  const end = next === -1 ? html.indexOf("</ul>", start) : next;
  assert.ok(open >= 0 && end > open, id);
  return html.slice(open, end);
}

function badgeLabels(row: string): string[] {
  const sub = row.match(/data-message-sub="([^"]+)"/);
  return sub ? [sub[1] ?? ""] : [];
}

describe("messages inbox", () => {
  it("merges reports and alerts newest-first", () => {
    const view = baseView({
      reports: [
        {
          id: "c1",
          at: 100,
          missionId: "m1",
          attackerPlayerId: "p1",
          defenderPlayerId: "p2",
          attackerName: "Alpha",
          defenderName: "Bravo",
          targetCoords: { galaxy: 1, system: 22, slot: 8 },
          attackerBefore: {},
          attackerAfter: {},
          defenderBefore: {},
          defenderAfter: {},
          defensesBefore: {},
          defensesAfter: {},
          loot: { metal: 10, crystal: 0, deuterium: 0 },
          debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
          outcome: "attacker_win",
          rounds: 2,
          summary: "Raid won",
        },
      ] as PlayerView["reports"],
      spyReports: [
        {
          id: "s1",
          at: 300,
          missionId: "m2",
          spyPlayerId: "p1",
          targetPlayerId: "p2",
          targetName: "Bravo",
          targetCoords: { galaxy: 1, system: 22, slot: 9 },
          detail: 3,
          resources: { metal: 1, crystal: 2, deuterium: 3 },
          buildings: null,
          ships: null,
          defenses: null,
          research: null,
          summary: "Probes returned",
        },
      ] as PlayerView["spyReports"],
      expeditionReports: [
        {
          id: "e1",
          at: 150,
          missionId: "m3",
          playerId: "p1",
          targetCoords: { galaxy: 1, system: 1, slot: 16 },
          kind: "resources",
          cargoGained: { metal: 5, crystal: 0, deuterium: 0 },
          shipsDelta: {},
          summary: "Found scrap",
        },
      ] as PlayerView["expeditionReports"],
      player: {
        id: "p1",
        name: "Alpha",
        eventLog: [
          {
            id: "evt1",
            kind: "buildComplete",
            createdAt: 250,
            readAt: null,
            title: "Ore Mine → level 12",
            body: "Finished on Home.",
          },
          {
            id: "evt2",
            kind: "fleetReturn",
            createdAt: 50,
            readAt: 400,
            title: "Fleet returned to Home",
            body: "deploy · 2× Recon Drone",
          },
        ],
      } as PlayerView["player"],
    });

    const items = collectInbox(view);
    assert.deepEqual(
      items.map((item) => item.kind),
      ["spy", "buildComplete", "expedition", "combat", "fleetReturn"],
    );
    assert.equal(items[0]?.title, "Espionage of 1:22:9");
    assert.equal(items[3]?.title, "Raid at 1:22:8 — victory");
    assert.equal(items[1]?.unread, true);
    assert.equal(items[4]?.unread, false);
  });

  it("hides only raid alerts duplicated by a visible combat report", () => {
    const report = {
      id: "pvp-report",
      at: 100,
      missionId: "pvp-mission",
      attackerPlayerId: "p1",
      defenderPlayerId: "p2",
      attackerName: "Alpha",
      defenderName: "Bravo",
      targetCoords: { galaxy: 1, system: 2, slot: 3 },
      attackerBefore: {},
      attackerAfter: {},
      defenderBefore: {},
      defenderAfter: {},
      defensesBefore: {},
      defensesAfter: {},
      loot: { metal: 0, crystal: 0, deuterium: 0 },
      debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
      outcome: "attacker_win",
      rounds: 1,
      summary: "Raid won",
    } as PlayerView["reports"][number];
    const npcReport = {
      ...report,
      id: "npc-report",
      at: 200,
      missionId: "pir:1:2:3",
      attackerPlayerId: "npc_pirates",
      defenderPlayerId: "p1",
    };
    const view = baseView({
      reports: [report, npcReport],
      player: {
        id: "p1",
        name: "Alpha",
        eventLog: [
          {
            id: "pvp-alert",
            kind: "raidAlert",
            createdAt: 100,
            readAt: null,
            title: "Hostile raid resolved",
            body: "Raid won",
            meta: { reportId: "pvp-report" },
          },
          {
            id: "npc-alert",
            kind: "raidAlert",
            createdAt: 200,
            readAt: null,
            title: "Hostile raid resolved",
            body: "Pirate raid",
            meta: { pirateBaseId: "pir:1:2:3" },
          },
          {
            id: "missing-report-alert",
            kind: "raidAlert",
            createdAt: 150,
            readAt: null,
            title: "Report not in inbox",
            body: "Keep when the report is hidden",
            meta: { reportId: "missing-report" },
          },
          {
            id: "stale-npc-alert",
            kind: "raidAlert",
            createdAt: 201,
            readAt: null,
            title: "Pirate raid later",
            body: "Timestamp does not match the report",
            meta: { pirateBaseId: "pir:1:2:3" },
          },
          {
            id: "other-alert",
            kind: "raidAlert",
            createdAt: 300,
            readAt: null,
            title: "Unlinked alert",
            body: "Keep this alert",
          },
          {
            id: "fleet-warning",
            kind: "fleetReturn",
            createdAt: 400,
            readAt: null,
            title: "Fleet warning",
            body: "Unrelated fleet notification",
          },
        ],
      } as PlayerView["player"],
    });

    assert.deepEqual(
      collectInbox(view).map((item) => item.id),
      [
        "fleet-warning",
        "other-alert",
        "stale-npc-alert",
        "npc-report",
        "missing-report-alert",
        "pvp-report",
      ],
    );
    assert.equal(inboxUnreadCount(view), 4);
    const bystander = baseView({
      reports: [npcReport],
      player: {
        id: "p9",
        name: "Other",
        eventLog: [
          {
            id: "npc-alert",
            kind: "raidAlert",
            createdAt: 200,
            readAt: null,
            title: "Hostile raid resolved",
            body: "Pirate raid",
            meta: { pirateBaseId: "pir:1:2:3" },
          },
        ],
      } as PlayerView["player"],
    });
    assert.deepEqual(
      collectInbox(bystander).map((item) => item.id),
      ["npc-alert", "npc-report"],
    );
  });

  it("renders filters, unread rows, and an empty state", () => {
    const empty = messagesPageHtml(baseView(), { filter: "all" });
    assert.match(empty, /data-testid="messages-panel"/);
    assert.match(empty, /data-testid="messages-empty"/);
    assert.match(empty, /No messages here\./);
    assert.match(empty, /data-testid="messages-tab-fleet"/);
    assert.match(empty, /data-testid="report-tab-espionage"/);
    assert.match(empty, /data-testid="report-tab-combat"/);
    assert.match(empty, /data-testid="report-tab-expeditions"/);
    assert.doesNotMatch(empty, /messages-stub/);

    const filled = messagesPageHtml(
      baseView({
        player: {
          id: "p1",
          name: "Alpha",
          eventLog: [
            {
              id: "evt9",
              kind: "fleetReturn",
              createdAt: 80,
              readAt: null,
              title: "Fleet returned to Home",
              body: "expedition",
            },
          ],
        } as PlayerView["player"],
        reports: [
          {
            id: "c9",
            at: 90,
            missionId: "m9",
            attackerPlayerId: "p2",
            defenderPlayerId: "p1",
            attackerName: "Bravo",
            defenderName: "Alpha",
            targetCoords: { galaxy: 2, system: 3, slot: 4 },
            attackerBefore: {},
            attackerAfter: {},
            defenderBefore: {},
            defenderAfter: {},
            defensesBefore: {},
            defensesAfter: {},
            loot: { metal: 0, crystal: 0, deuterium: 0 },
            debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
            outcome: "defender_win",
            rounds: 1,
            summary: "Held the line",
          },
        ] as PlayerView["reports"],
      }),
      { sub: "other" },
    );
    assert.match(filled, /data-testid="message-fleetReturn-evt9"/);
    assert.match(filled, /data-unread="1"/);
    assert.match(filled, /data-testid="mark-all-read"/);
    assert.match(filled, /data-testid="mark-read-evt9"/);
    assert.doesNotMatch(filled, /message-combat-c9/);
    assert.match(filled, /Fleet returned to Home/);
    assert.match(filled, /data-message-sub="other"/);
    assert.match(filled, /Your fleet returned to Home/);

    const combat = messagesPageHtml(
      baseView({
        reports: [
          {
            id: "c9",
            at: 90,
            missionId: "m9",
            attackerPlayerId: "p2",
            defenderPlayerId: "p1",
            attackerName: "Bravo",
            defenderName: "Alpha",
            targetCoords: { galaxy: 2, system: 3, slot: 4 },
            attackerBefore: {},
            attackerAfter: {},
            defenderBefore: {},
            defenderAfter: {},
            defensesBefore: {},
            defensesAfter: {},
            loot: { metal: 0, crystal: 0, deuterium: 0 },
            debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
            outcome: "defender_win",
            rounds: 1,
            summary: "Held the line",
          },
        ] as PlayerView["reports"],
      }),
      { filter: "combat" },
    );
    assert.match(combat, /Raid at <a[^>]*>2:3:4<\/a> — victory/);
    assert.match(combat, /message-combat-c9/);
    assert.match(combat, /data-message-sub="combat"/);
    assert.deepEqual(badgeLabels(inboxRow(combat, "msg-combat-c9")), ["combat"]);
  });

  it("renders visible category badges matching filter buckets for all message kinds", () => {
    const view = baseView({
      reports: [
        {
          id: "c1",
          at: 100,
          missionId: "m1",
          attackerPlayerId: "p1",
          defenderPlayerId: "p2",
          attackerName: "Alpha",
          defenderName: "Bravo",
          targetCoords: { galaxy: 1, system: 22, slot: 8 },
          attackerBefore: {},
          attackerAfter: {},
          defenderBefore: {},
          defenderAfter: {},
          defensesBefore: {},
          defensesAfter: {},
          loot: { metal: 0, crystal: 0, deuterium: 0 },
          debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
          outcome: "attacker_win",
          rounds: 1,
          summary: "Raid won",
        },
      ] as PlayerView["reports"],
      spyReports: [
        {
          id: "s1",
          at: 200,
          missionId: "m2",
          spyPlayerId: "p1",
          targetPlayerId: "p2",
          targetName: "Bravo",
          targetCoords: { galaxy: 1, system: 22, slot: 9 },
          detail: 1,
          resources: null,
          buildings: null,
          ships: null,
          defenses: null,
          research: null,
          summary: "Spy report",
        },
      ] as PlayerView["spyReports"],
      expeditionReports: [
        {
          id: "e1",
          at: 300,
          missionId: "m3",
          playerId: "p1",
          targetCoords: { galaxy: 1, system: 1, slot: 16 },
          kind: "resources",
          cargoGained: { metal: 10, crystal: 0, deuterium: 0 },
          shipsDelta: {},
          summary: "Expedition report",
        },
      ] as PlayerView["expeditionReports"],
      player: {
        id: "p1",
        name: "Alpha",
        eventLog: [
          {
            id: "evt1",
            kind: "buildComplete",
            createdAt: 400,
            readAt: null,
            title: "Build done",
            body: "Done",
          },
          {
            id: "evt2",
            kind: "fleetReturn",
            createdAt: 410,
            readAt: null,
            title: "Fleet returned",
            body: "Returned",
          },
          {
            id: "evt3",
            kind: "raidAlert",
            createdAt: 420,
            readAt: null,
            title: "Raid incoming",
            body: "Alert",
          },
          {
            id: "evt4",
            kind: "miniNearby",
            createdAt: 430,
            readAt: null,
            title: "Mini spotted",
            body: "Spotted",
          },
        ],
      } as PlayerView["player"],
    });

    const htmlAll = [
      messagesPageHtml(view, { sub: "spy" }),
      messagesPageHtml(view, { sub: "combat" }),
      messagesPageHtml(view, { sub: "expeditions" }),
      messagesPageHtml(view, { sub: "production" }),
      messagesPageHtml(view, { sub: "other" }),
      messagesPageHtml(view, { sub: "alerts" }),
      messagesPageHtml(view, { sub: "events" }),
    ].join("\n");

    // Category label function
    assert.equal(categoryLabel("combat"), "Combat");
    assert.equal(categoryLabel("spy"), "Spy");
    assert.equal(categoryLabel("alerts"), "Alerts");

    // Buckets
    assert.equal(inboxBucket("combat"), "combat");
    assert.equal(inboxBucket("expedition"), "combat");
    assert.equal(inboxBucket("spy"), "spy");
    assert.equal(inboxBucket("buildComplete"), "alerts");
    assert.equal(inboxBucket("fleetReturn"), "alerts");
    assert.equal(inboxBucket("raidAlert"), "alerts");
    assert.equal(inboxBucket("miniNearby"), "alerts");

    // Message rows have category badges matching bucket
    // Expedition row (kind = expedition, bucket = combat)
    assert.match(
      htmlAll,
      /id="msg-expedition-e1"[^>]*data-bucket="combat"[^>]*data-message-sub="expeditions"/,
    );

    // Combat row (kind = combat, bucket = combat) — one badge when the labels match
    const combatRow = inboxRow(htmlAll, "msg-combat-c1");
    assert.match(combatRow, /data-bucket="combat"/);
    assert.match(combatRow, /data-kind="combat"/);
    assert.match(
      combatRow,
      /data-message-sub="combat"/,
    );
    assert.deepEqual(badgeLabels(combatRow), ["combat"]);

    // Spy row (kind = spy, bucket = spy) — one badge when the labels match
    const spyRow = inboxRow(htmlAll, "msg-spy-s1");
    assert.match(spyRow, /data-bucket="spy"/);
    assert.match(spyRow, /data-kind="spy"/);
    assert.match(
      spyRow,
      /data-message-sub="spy"/,
    );
    assert.deepEqual(badgeLabels(spyRow), ["spy"]);

    // Build row (kind = buildComplete, bucket = alerts)
    assert.match(
      htmlAll,
      /id="msg-buildComplete-evt1"[^>]*data-bucket="alerts"[^>]*data-message-sub="production"/,
    );

    // Fleet row (kind = fleetReturn, bucket = alerts)
    assert.match(
      htmlAll,
      /id="msg-fleetReturn-evt2"[^>]*data-bucket="alerts"[^>]*data-message-sub="other"/,
    );

    // Raid alert row (kind = raidAlert, bucket = alerts)
    assert.match(
      htmlAll,
      /id="msg-raidAlert-evt3"[^>]*data-bucket="alerts"[^>]*data-message-sub="alerts"/,
    );

    // Mini nearby row (kind = miniNearby, bucket = alerts)
    assert.match(
      htmlAll,
      /id="msg-miniNearby-evt4"[^>]*data-bucket="alerts"[^>]*data-message-sub="events"/,
    );

    // Test filter views isolate the expected buckets
    const combatFilterHtml = messagesPageHtml(view, { filter: "combat" });
    assert.match(combatFilterHtml, /id="msg-combat-c1"/);
    assert.doesNotMatch(combatFilterHtml, /id="msg-expedition-e1"/);
    assert.doesNotMatch(combatFilterHtml, /id="msg-spy-s1"/);
    assert.doesNotMatch(combatFilterHtml, /id="msg-buildComplete-evt1"/);

    const spyFilterHtml = messagesPageHtml(view, { filter: "spy" });
    assert.match(spyFilterHtml, /id="msg-spy-s1"/);
    assert.doesNotMatch(spyFilterHtml, /id="msg-combat-c1"/);
    assert.doesNotMatch(spyFilterHtml, /id="msg-expedition-e1"/);
    assert.doesNotMatch(spyFilterHtml, /id="msg-buildComplete-evt1"/);

    const alertsFilterHtml = messagesPageHtml(view, { filter: "alerts" });
    assert.match(messagesPageHtml(view, { sub: "production" }), /id="msg-buildComplete-evt1"/);
    assert.match(messagesPageHtml(view, { sub: "other" }), /id="msg-fleetReturn-evt2"/);
    assert.match(alertsFilterHtml, /id="msg-raidAlert-evt3"/);
    assert.match(messagesPageHtml(view, { sub: "events" }), /id="msg-miniNearby-evt4"/);
    assert.doesNotMatch(alertsFilterHtml, /id="msg-combat-c1"/);
    assert.doesNotMatch(alertsFilterHtml, /id="msg-spy-s1"/);

    assert.deepEqual(badgeLabels(inboxRow(htmlAll, "msg-expedition-e1")), ["expeditions"]);
    assert.deepEqual(badgeLabels(inboxRow(htmlAll, "msg-buildComplete-evt1")), ["production"]);
    assert.deepEqual(badgeLabels(inboxRow(htmlAll, "msg-fleetReturn-evt2")), ["other"]);
    assert.deepEqual(badgeLabels(inboxRow(htmlAll, "msg-raidAlert-evt3")), ["alerts"]);
    assert.deepEqual(badgeLabels(inboxRow(htmlAll, "msg-miniNearby-evt4")), ["events"]);
  });

  it("renders debris and rebuilt defenses, and still renders legacy reports", () => {
    const debrisView = baseView({
        reports: [
          {
            id: "c2",
            at: 200,
            missionId: "m2",
            attackerPlayerId: "p1",
            defenderPlayerId: "p2",
            attackerName: "Alpha",
            defenderName: "Bravo",
            targetCoords: { galaxy: 1, system: 4, slot: 8 },
            attackerBefore: {},
            attackerAfter: {},
            defenderBefore: {},
            defenderAfter: {},
            defensesBefore: {},
            defensesAfter: {},
            defensesDestroyed: { laserBattery: 10 },
            defensesRebuilt: { laserBattery: 7 },
            defensesPermanentlyLost: { laserBattery: 3 },
            loot: { metal: 0, crystal: 0, deuterium: 0 },
            debrisCreated: { metal: 1200, crystal: 800, deuterium: 0 },
            outcome: "attacker_win",
            rounds: 3,
            summary: "Guns down",
          },
        ] as PlayerView["reports"],
        expeditionReports: [
          {
            id: "e2",
            at: 180,
            missionId: "m4",
            playerId: "p1",
            targetCoords: { galaxy: 1, system: 4, slot: 16 },
            kind: "pirates",
            cargoGained: { metal: 0, crystal: 0, deuterium: 0 },
            shipsDelta: {},
            debrisCreated: { metal: 400, crystal: 80, deuterium: 0 },
            summary: "Pirate ambush",
          },
        ] as PlayerView["expeditionReports"],
      });
    const combat =
      messagesPageHtml(debrisView, { sub: "combat" }) +
      messagesPageHtml(debrisView, { sub: "expeditions" });
    assert.match(combat, /1\.2k metal, 800 crystal/);
    assert.match(combat, /Defenses destroyed: 10× Light Laser Turret/);
    assert.match(combat, /Rebuilt: 7× Light Laser Turret/);
    assert.match(combat, /Permanently lost: 3× Light Laser Turret/);
    assert.match(combat, /400 metal, 80 crystal at <a[^>]*>1:4:16<\/a>/);

    const legacyView = baseView({
        reports: [
          {
            id: "old",
            at: 10,
            missionId: "old-m",
            attackerPlayerId: "p1",
            defenderPlayerId: "p2",
            attackerName: "Alpha",
            defenderName: "Bravo",
            targetCoords: { galaxy: 1, system: 1, slot: 1 },
            attackerBefore: {},
            attackerAfter: {},
            defenderBefore: {},
            defenderAfter: {},
            defensesBefore: {},
            defensesAfter: {},
            loot: { metal: 0, crystal: 0, deuterium: 0 },
            debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
            outcome: "draw",
            rounds: 1,
            summary: "Old report",
          },
        ] as PlayerView["reports"],
        expeditionReports: [
          {
            id: "old-x",
            at: 9,
            missionId: "old-e",
            playerId: "p1",
            targetCoords: { galaxy: 2, system: 2, slot: 16 },
            kind: "nothing",
            cargoGained: { metal: 0, crystal: 0, deuterium: 0 },
            shipsDelta: {},
            summary: "Empty void",
          },
        ] as PlayerView["expeditionReports"],
      });
    const legacy =
      messagesPageHtml(legacyView, { sub: "combat" }) +
      messagesPageHtml(legacyView, { sub: "expeditions" });
    assert.match(legacy, /Old report/);
    assert.match(legacy, /data-outcome="nothing"/);
    assert.match(legacy, /Nothing found/);
    assert.doesNotMatch(legacy, /Defenses destroyed/);
    assert.doesNotMatch(legacy, /Debris:/);
  });

  it("asks before deleting the current category only", () => {
    setConfirmDelete(null);
    setInboxFilter("alerts");
    const view = baseView({
      player: {
        id: "p1",
        name: "Alpha",
        eventLog: [
          {
            id: "evt1",
            kind: "raidAlert",
            createdAt: 5,
            readAt: 6,
            title: "Raid incoming",
            body: "Hold",
          },
        ],
      } as PlayerView["player"],
    });
    const html = messagesPageHtml(view);
    assert.equal(html.match(/Delete all/g)?.length, 1);
    assert.match(html, /data-testid="delete-all-alerts"/);
    assert.doesNotMatch(html, /data-testid="delete-all-combat"/);
    assert.doesNotMatch(html, /data-testid="delete-all-all"/);
    assert.doesNotMatch(html, /delete-all-alerts-confirm/);

    setConfirmDelete("alerts");
    const confirm = messagesPageHtml(view);
    assert.match(confirm, /data-testid="delete-confirm-alerts"/);
    assert.match(confirm, /Delete every alert\?/);
    assert.match(confirm, /data-testid="delete-all-alerts-confirm"/);
    assert.match(confirm, />Confirm</);
    assert.match(confirm, />Cancel</);
    assert.equal(confirm.match(/Delete all/g)?.length ?? 0, 0);
    setConfirmDelete(null);
    setInboxFilter("all");
  });

  it("renders open report buttons and opens sub-window for combat, spy, and expedition reports", () => {
    closeReportWindow();
    const combatReport = {
      id: "c_test_1",
      at: 1000,
      missionId: "m_test_1",
      attackerPlayerId: "p1",
      defenderPlayerId: "p2",
      attackerName: "Alpha",
      defenderName: "Bravo",
      originCoords: { galaxy: 1, system: 10, slot: 2 },
      targetCoords: { galaxy: 1, system: 20, slot: 5 },
      attackerBefore: { scout: 10, cruiser: 2 },
      attackerAfter: { scout: 8, cruiser: 2 },
      defenderBefore: { interceptor: 5 },
      defenderAfter: { interceptor: 0 },
      defensesBefore: { laserBattery: 4 },
      defensesAfter: { laserBattery: 1 },
      defensesDestroyed: { laserBattery: 3 },
      defensesRebuilt: { laserBattery: 2 },
      defensesPermanentlyLost: { laserBattery: 1 },
      loot: { metal: 500, crystal: 300, deuterium: 100 },
      debrisCreated: { metal: 1200, crystal: 800, deuterium: 0 },
      outcome: "attacker_win",
      rounds: 2,
      summary: "Battle summary text",
      shareCode: "sh_test1",
      roundLog: [
        {
          round: 1,
          attackerLosses: { ships: { scout: 1 } },
          defenderLosses: { ships: { interceptor: 3 }, defenses: { laserBattery: 2 } },
          debrisThisRound: { metal: 800, crystal: 500, deuterium: 0 },
          shieldsAbsorbed: { attacker: 40, defender: 120 },
        },
        {
          round: 2,
          attackerLosses: { ships: { scout: 1 } },
          defenderLosses: { ships: { interceptor: 2 }, defenses: { laserBattery: 1 } },
          debrisThisRound: { metal: 400, crystal: 300, deuterium: 0 },
        },
      ],
    };

    const spyReport = {
      id: "s_test_1",
      at: 2000,
      missionId: "m_test_2",
      spyPlayerId: "p1",
      targetPlayerId: "p2",
      targetName: "Bravo",
      targetCoords: { galaxy: 1, system: 20, slot: 5 },
      detail: 3,
      resources: { metal: 1000, crystal: 500, deuterium: 200 },
      buildings: { mineMetal: 5 },
      ships: { scout: 2 },
      defenses: { laserBattery: 1 },
      research: { weaponsTech: 2 },
      summary: "Spy summary text",
    };

    const expeditionReport = {
      id: "e_test_1",
      at: 3000,
      missionId: "m_test_3",
      playerId: "p1",
      targetCoords: { galaxy: 1, system: 1, slot: 16 },
      kind: "resources" as const,
      cargoGained: { metal: 1500, crystal: 800, deuterium: 0 },
      shipsDelta: {},
      summary: "Expedition summary text",
    };

    const view = baseView({
      reports: [combatReport] as PlayerView["reports"],
      spyReports: [spyReport] as PlayerView["spyReports"],
      expeditionReports: [expeditionReport] as PlayerView["expeditionReports"],
    });

    const pageHtml = [
      messagesPageHtml(view, { sub: "combat" }),
      messagesPageHtml(view, { sub: "spy" }),
      messagesPageHtml(view, { sub: "expeditions" }),
    ].join("\n");
    assert.match(pageHtml, /data-testid="open-report-combat-c_test_1"/);
    assert.match(pageHtml, /data-testid="open-report-spy-s_test_1"/);
    assert.match(pageHtml, /data-testid="open-report-expedition-e_test_1"/);
    assert.doesNotMatch(pageHtml, /data-testid="report-subwindow"/);

    assert.match(pageHtml, /data-testid="battle-replay-play"/);
    assert.match(pageHtml, /Shields absorbed: attacker 40, defender 120/);
    assert.match(pageHtml, /data-testid="battle-details-c_test_1"/);
    assert.match(pageHtml, /data-copy-battle-share="c_test_1"/);

    // Open Combat Report
    openReportWindow("combat", "c_test_1");
    const combatWinHtml = messagesPageHtml(view, { sub: "combat" });
    assert.match(combatWinHtml, /data-testid="report-subwindow"/);
    assert.match(combatWinHtml, /data-testid="close-report-window"/);
    assert.match(combatWinHtml, /combat-report-win/);
    assert.match(combatWinHtml, /data-combat-result="win"/);
    assert.match(combatWinHtml, /Alpha/);
    assert.match(combatWinHtml, /Bravo/);
    assert.match(combatWinHtml, /Total ships lost: 2/);
    assert.match(combatWinHtml, /Total ships lost: 5/);
    assert.match(combatWinHtml, /Points lost:/);
    assert.match(combatWinHtml, /coord-link/);
    assert.match(combatWinHtml, /1\.2k metal, 800 crystal/);
    assert.match(combatWinHtml, /<th scope="row">Recon Drone<\/th><td>10<\/td><td>8<\/td><td>2<\/td>/);
    assert.match(combatWinHtml, /<th scope="row">Guided-Missile Cruiser<\/th><td>2<\/td><td>2<\/td><td>0<\/td>/);
    assert.match(combatWinHtml, /<th scope="row">Strike Fighter<\/th><td>5<\/td><td>0<\/td><td>5<\/td>/);
    assert.match(combatWinHtml, /data-testid="battle-ship-totals-attacker"/);
    assert.match(combatWinHtml, /data-testid="battle-ship-totals-defender"/);
    assert.match(combatWinHtml, /data-copy-battle-share="c_test_1"/);
    assert.match(combatWinHtml, /data-testid="battle-replay-play"/);
    assert.match(combatWinHtml, /data-testid="battle-replay-pause"/);
    assert.match(combatWinHtml, /data-testid="battle-replay-restart"/);
    assert.match(combatWinHtml, /data-testid="battle-details-c_test_1"/);
    assert.match(combatWinHtml, /Shields absorbed: attacker 40, defender 120/);
    assert.match(combatWinHtml, /Shields absorbed: attacker 0, defender 0/);

    const inboxDetails = messagesPageHtml(view, { sub: "combat" });
    assert.match(inboxDetails, /data-testid="inbox-combat-details-c_test_1"/);
    assert.match(inboxDetails, /<th scope="row">Recon Drone<\/th><td>10<\/td><td>8<\/td><td>2<\/td>/);
    assert.match(inboxDetails, /<th scope="row">Strike Fighter<\/th><td>5<\/td><td>0<\/td><td>5<\/td>/);
    assert.equal(
      combatWinHtml.match(/<th scope="row">Recon Drone<\/th><td>10<\/td><td>8<\/td><td>2<\/td>/g)?.length,
      2,
    );
    assert.match(
      combatBattleExtrasHtml(combatReport as CombatReport),
      /data-copy-battle-share="c_test_1"/,
    );
    const replay = combatBattleExtrasHtml(combatReport as CombatReport);
    assert.match(replay, /data-testid="battle-details-c_test_1"/);
    assert.match(replay, /data-testid="battle-replay-play"/);
    assert.match(replay, /data-testid="battle-replay-pause"/);
    assert.match(replay, /data-testid="battle-replay-restart"/);
    assert.match(replay, /data-testid="battle-fire-1"/);
    assert.match(replay, /data-testid="battle-shields-1"/);
    assert.match(replay, /Shields absorbed: attacker 40, defender 120/);
    assert.match(replay, /data-testid="battle-shields-2"/);
    assert.match(replay, /Shields absorbed: attacker 0, defender 0/);
    assert.doesNotMatch(
      combatBattleExtrasHtml({ ...combatReport, shareCode: undefined } as CombatReport),
      /data-copy-battle-share=/,
    );

    // Open Spy Report
    openReportWindow("spy", "s_test_1");
    const spyWinHtml = messagesPageHtml(view);
    assert.match(spyWinHtml, /data-testid="report-subwindow"/);
    assert.match(spyWinHtml, /Espionage Report/);
    assert.match(spyWinHtml, /Bravo/);
    assert.match(spyWinHtml, /1k metal, 500 crystal, 200 deuterium/);

    // Open Expedition Report
    openReportWindow("expedition", "e_test_1");
    const expWinHtml = messagesPageHtml(view);
    assert.match(expWinHtml, /data-testid="report-subwindow"/);
    assert.match(expWinHtml, /Expedition report/);
    assert.match(expWinHtml, /expedition-found-amount">1\.5k<\/span>/);
    assert.match(expWinHtml, /expedition-found-name">Crystal<\/span> <span class="expedition-found-amount">800</);

    closeReportWindow();
  });

  it("renders legacy combat report without originCoords, roundLog, or defensesDestroyed cleanly in sub-window", () => {
    closeReportWindow();
    const legacyReport = {
      id: "c_legacy_1",
      at: 500,
      missionId: "m_legacy_1",
      attackerPlayerId: "p1",
      defenderPlayerId: "p2",
      attackerName: "AlphaLegacy",
      defenderName: "BravoLegacy",
      targetCoords: { galaxy: 2, system: 15, slot: 3 },
      attackerBefore: { scout: 5 },
      attackerAfter: { scout: 5 },
      defenderBefore: {},
      defenderAfter: {},
      defensesBefore: {},
      defensesAfter: {},
      loot: { metal: 100, crystal: 50, deuterium: 0 },
      debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
      outcome: "attacker_win" as const,
      rounds: 1,
      summary: "Legacy combat summary",
    };

    const view = baseView({
      reports: [legacyReport] as PlayerView["reports"],
    });

    openReportWindow("combat", "c_legacy_1");
    const legacyHtml = messagesPageHtml(view);
    assert.match(legacyHtml, /data-testid="report-subwindow"/);
    assert.match(legacyHtml, /combat-report-win/);
    assert.match(legacyHtml, /data-combat-result="win"/);
    assert.match(legacyHtml, /AlphaLegacy/);
    assert.match(legacyHtml, /BravoLegacy/);
    assert.match(legacyHtml, /coord-link/);
    assert.doesNotMatch(legacyHtml, /Defenses destroyed:/);
    assert.doesNotMatch(legacyHtml, /data-copy-battle-share="c_legacy_1"/);
    assert.match(legacyHtml, /data-testid="battle-replay-legacy"/);
    assert.match(legacyHtml, /Summary only — older reports have no round replay/);
    assert.doesNotMatch(legacyHtml, /data-testid="battle-replay-play"/);

    closeReportWindow();
  });

  it("compares survivors and losses and separates loot from debris", () => {
    closeReportWindow();
    const win = {
      id: "c_read_win",
      at: 1000,
      missionId: "m_read_win",
      attackerPlayerId: "p1",
      defenderPlayerId: "p2",
      attackerName: "Alpha",
      defenderName: "Bravo",
      originCoords: { galaxy: 1, system: 10, slot: 2 },
      targetCoords: { galaxy: 1, system: 20, slot: 5 },
      attackerBefore: { scout: 2_500_000 },
      attackerAfter: { scout: 1_000_000 },
      defenderBefore: { interceptor: 4_000 },
      defenderAfter: { interceptor: 0 },
      defensesBefore: {},
      defensesAfter: {},
      loot: { metal: 0, crystal: 0, deuterium: 0 },
      debrisCreated: { metal: 9_999_000, crystal: 0, deuterium: 1_500 },
      outcome: "attacker_win" as const,
      rounds: 6,
      summary: "Large battle",
      shareCode: "sh_read_win",
    };
    const lossView = baseView({
      player: { id: "p2", name: "Bravo", eventLog: [] } as PlayerView["player"],
      reports: [win] as PlayerView["reports"],
    });
    setMessagesTab("inbox");
    openReportWindow("combat", "c_read_win");
    const lossHtml = messagesPageHtml(lossView, { sub: "combat" });
    assert.match(lossHtml, /combat-report-loss/);
    assert.match(lossHtml, /data-combat-result="loss"/);
    assert.match(lossHtml, /data-testid="report-tab-combat"/);
    assert.match(lossHtml, /data-copy-battle-share="c_read_win"/);
    assert.match(lossHtml, /<th>Before<\/th><th>After<\/th><th>Lost<\/th>/);
    const attacker = lossHtml.match(/data-testid="combat-side-attacker"[\s\S]*?<\/section>/)?.[0] ?? "";
    const defender = lossHtml.match(/data-testid="combat-side-defender"[\s\S]*?<\/section>/)?.[0] ?? "";
    assert.doesNotMatch(attacker, /data-viewer="self"/);
    assert.match(defender, /data-viewer="self"/);
    assert.match(attacker, /Ships before: 2\.5M/);
    assert.match(attacker, /Survivors: 1M/);
    assert.match(attacker, /Total ships lost: 1\.5M/);
    assert.match(defender, /Survivors: 0/);
    assert.match(defender, /Total ships lost: 4k/);
    const loss = combatLossSummary(win as CombatReport);
    assert.ok(attacker.includes(`Points lost: ${fmtCompact(loss.attackerPointsLost)}`));
    assert.ok(defender.includes(`Points lost: ${fmtCompact(loss.defenderPointsLost)}`));
    const loot = lossHtml.match(/data-testid="combat-loot"[\s\S]*?<\/section>/)?.[0] ?? "";
    const debris = lossHtml.match(/data-testid="combat-debris"[\s\S]*?<\/section>/)?.[0] ?? "";
    assert.match(loot, /Loot/);
    assert.equal(loot.includes(`${fmt(0)} metal, ${fmt(0)} crystal, ${fmt(0)} deuterium`), true);
    assert.doesNotMatch(loot, /9\.9M/);
    assert.match(debris, /Debris/);
    assert.match(debris, /9\.9M metal, 0 crystal, 1\.5k deuterium/);
    assert.doesNotMatch(debris, /<h4>Loot<\/h4>/);
    assert.equal(lossHtml.match(/data-testid="combat-side-compare"/g)?.length, 2);
    assert.equal(lossHtml.match(/data-testid="combat-loot"/g)?.length, 2);
    assert.equal(lossHtml.match(/data-testid="combat-debris"/g)?.length, 2);
    assert.equal(lossHtml.match(/Ships before: 2\.5M/g)?.length, 2);
    assert.equal(lossHtml.match(/9\.9M metal, 0 crystal, 1\.5k deuterium/g)?.length, 2);
    assert.equal(
      lossHtml.match(/data-testid="combat-side-defender"[^>]*data-viewer="self"/g)?.length,
      2,
    );

    const draw = {
      ...win,
      id: "c_read_draw",
      attackerPlayerId: "p1",
      defenderPlayerId: "p2",
      attackerBefore: {},
      attackerAfter: {},
      defenderBefore: {},
      defenderAfter: {},
      loot: { metal: 0, crystal: 0, deuterium: 0 },
      debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
      outcome: "draw" as const,
      shareCode: "sh_read_draw",
    };
    const drawView = baseView({
      reports: [draw] as PlayerView["reports"],
    });
    openReportWindow("combat", "c_read_draw");
    const drawHtml = messagesPageHtml(drawView, { sub: "combat" });
    assert.match(drawHtml, /combat-report-draw/);
    assert.match(drawHtml, /data-combat-result="draw"/);
    assert.match(drawHtml, /data-testid="combat-side-attacker"[^>]*data-viewer="self"/);
    assert.match(drawHtml, /Survivors: 0/);
    assert.match(drawHtml, /Total ships lost: 0/);
    assert.match(drawHtml, /data-copy-battle-share="c_read_draw"/);
    const drawLoot = drawHtml.match(/data-testid="combat-loot"[\s\S]*?<\/section>/)?.[0] ?? "";
    const drawDebris = drawHtml.match(/data-testid="combat-debris"[\s\S]*?<\/section>/)?.[0] ?? "";
    assert.match(drawLoot, /0 metal, 0 crystal, 0 deuterium/);
    assert.match(drawDebris, /0 metal, 0 crystal, 0 deuterium/);
    assert.notEqual(drawLoot.includes("<h4>Loot</h4>"), drawDebris.includes("<h4>Loot</h4>"));
    assert.equal(drawHtml.match(/data-testid="combat-side-compare"/g)?.length, 2);
    assert.equal(drawHtml.match(/data-testid="combat-loot"/g)?.length, 2);
    assert.equal(drawHtml.match(/0 metal, 0 crystal, 0 deuterium/g)?.length, 4);

    const defenderWin = {
      ...win,
      id: "c_read_def",
      outcome: "defender_win" as const,
      shareCode: undefined,
    };
    openReportWindow("combat", "c_read_def");
    const defenderWinHtml = messagesPageHtml(
      baseView({ reports: [defenderWin] as PlayerView["reports"] }),
      { sub: "combat" },
    );
    assert.match(defenderWinHtml, /combat-report-loss/);
    assert.match(defenderWinHtml, /data-combat-result="loss"/);
    assert.doesNotMatch(defenderWinHtml, /data-copy-battle-share="c_read_def"/);
    closeReportWindow();
  });

  it("shows moon chance on combat debris at 0%, mid, and the 20% cap", () => {
    closeReportWindow();
    const report = (
      id: string,
      debrisCreated: { metal: number; crystal: number; deuterium: number },
    ) =>
      ({
        id,
        at: 1000,
        missionId: `m_${id}`,
        attackerPlayerId: "p1",
        defenderPlayerId: "p2",
        attackerName: "Alpha",
        defenderName: "Bravo",
        targetCoords: { galaxy: 1, system: 2, slot: 4 },
        attackerBefore: {},
        attackerAfter: {},
        defenderBefore: {},
        defenderAfter: {},
        defensesBefore: {},
        defensesAfter: {},
        loot: { metal: 0, crystal: 0, deuterium: 0 },
        debrisCreated,
        outcome: "attacker_win" as const,
        rounds: 1,
        summary: "Debris field",
      }) as CombatReport;

    const zero = report("c_moon_0", {
      metal: 249_999,
      crystal: 0,
      deuterium: 8_000_000,
    });
    const mid = report("c_moon_mid", {
      metal: 1_000_000,
      crystal: 0,
      deuterium: 0,
    });
    const cap = report("c_moon_cap", {
      metal: 6_000_000,
      crystal: 2_500_000,
      deuterium: 0,
    });

    const section = (html: string) =>
      html.match(/data-testid="combat-debris"[\s\S]*?<\/section>/)?.[0] ?? "";

    const zeroHtml = combatReadoutHtml(zero, "p1");
    const zeroDebris = section(zeroHtml);
    assert.match(zeroDebris, /249\.9k metal, 0 crystal, 8M deuterium/);
    assert.match(zeroDebris, /data-testid="combat-moon-chance"/);
    assert.match(zeroDebris, /moon chance 0%/);
    assert.doesNotMatch(zeroDebris, /moon chance 32%/);

    const midDebris = section(combatReadoutHtml(mid, "p1"));
    assert.match(midDebris, /1M metal, 0 crystal, 0 deuterium/);
    assert.match(midDebris, /moon chance 4%/);

    const capDebris = section(combatReadoutHtml(cap, "p1"));
    assert.match(capDebris, /6M metal, 2\.5M crystal, 0 deuterium/);
    assert.match(capDebris, /moon chance 20%/);
    assert.doesNotMatch(capDebris, /moon chance 3[0-9]%/);

    const inbox = messagesPageHtml(
      baseView({ reports: [zero, mid, cap] as PlayerView["reports"] }),
      { sub: "combat" },
    );
    assert.match(inbox, /Debris: 249\.9k metal, 8M deuterium · moon chance 0%/);
    assert.match(inbox, /Debris: 1M metal · moon chance 4%/);
    assert.match(inbox, /Debris: 6M metal, 2\.5M crystal · moon chance 20%/);
  });
});

function spyReport(overrides: Partial<EspionageReport> & Pick<EspionageReport, "id" | "at">): EspionageReport {
  return {
    missionId: "m",
    spyPlayerId: "p1",
    targetPlayerId: "p2",
    targetName: "Bravo",
    targetCoords: { galaxy: 1, system: 22, slot: 8 },
    detail: 5,
    resources: null,
    buildings: null,
    ships: null,
    defenses: null,
    research: null,
    summary: "Scan",
    ...overrides,
  };
}

describe("spy report compare", () => {
  it("picks the previous scan on the same coordinates and ignores other targets", () => {
    const oldest = spyReport({ id: "a-old", at: 100 });
    const middle = spyReport({ id: "a-mid", at: 200, resources: { metal: 100, crystal: 40, deuterium: 10 } });
    const newest = spyReport({ id: "a-new", at: 400, resources: { metal: 600, crystal: 10, deuterium: 10 } });
    const betweenOtherSlot = spyReport({
      id: "b-between",
      at: 300,
      targetCoords: { galaxy: 1, system: 22, slot: 9 },
      resources: { metal: 9999, crystal: 0, deuterium: 0 },
    });
    const laterOtherGalaxy = spyReport({
      id: "c-later",
      at: 500,
      targetCoords: { galaxy: 2, system: 22, slot: 8 },
      resources: { metal: 1, crystal: 1, deuterium: 1 },
    });
    const tieCoords = { galaxy: 4, system: 4, slot: 4 };
    const tiedOlderId = spyReport({ id: "tie-b", at: 700, targetCoords: tieCoords });
    const tiedNewerId = spyReport({ id: "tie-a", at: 700, targetCoords: tieCoords });
    const reports = [laterOtherGalaxy, newest, betweenOtherSlot, middle, oldest, tiedOlderId, tiedNewerId];

    assert.equal(previousSpyReport(reports, "a-new")?.id, "a-mid");
    assert.equal(previousSpyReport(reports, "a-mid")?.id, "a-old");
    assert.equal(previousSpyReport(reports, "a-old"), null);
    assert.equal(previousSpyReport(reports, "b-between"), null);
    assert.equal(previousSpyReport(reports, "c-later"), null);
    assert.equal(previousSpyReport(reports, "tie-a")?.id, "tie-b");
    assert.equal(previousSpyReport(reports, "tie-b"), null);
    assert.equal(previousSpyReport(reports, "missing"), null);

    const sections = spyCompareSections(middle, newest);
    const resources = sections.find((section) => section.id === "resources");
    assert.ok(resources);
    const metal = resources.rows.find((row) => row.key === "metal");
    const crystal = resources.rows.find((row) => row.key === "crystal");
    const deuterium = resources.rows.find((row) => row.key === "deuterium");
    assert.equal(metal?.delta, 500);
    assert.equal(metal?.tone, "up");
    assert.equal(metal?.change, "+500");
    assert.equal(crystal?.delta, -30);
    assert.equal(crystal?.tone, "down");
    assert.equal(crystal?.change, "-30");
    assert.equal(deuterium?.delta, 0);
    assert.equal(deuterium?.tone, "same");
    assert.equal(sections.some((section) => section.id === "fleet"), false);
  });

  it("diffs fleet, defense, buildings, and research, and marks an unscanned layer", () => {
    const previous = spyReport({
      id: "prev",
      at: 10,
      resources: { metal: 1500, crystal: 0, deuterium: 0 },
      ships: { scout: 4 },
      defenses: { laserBattery: 8 },
      buildings: { metalMine: 3 },
      research: { weaponsTech: 2 },
    });
    const current = spyReport({
      id: "curr",
      at: 20,
      resources: { metal: 1500, crystal: 0, deuterium: 25 },
      ships: { scout: 1, interceptor: 2 },
      defenses: null,
      buildings: { metalMine: 5 },
      research: { weaponsTech: 2 },
    });
    const sections = spyCompareSections(previous, current);
    const byId = Object.fromEntries(sections.map((section) => [section.id, section]));
    assert.deepEqual(
      byId.fleet?.rows.map((row) => [row.key, row.delta, row.tone]),
      [
        ["scout", -3, "down"],
        ["interceptor", 2, "up"],
      ],
    );
    assert.equal(byId.fleet?.rows[0]?.previous, "4");
    assert.equal(byId.fleet?.rows[0]?.current, "1");
    assert.equal(byId.fleet?.rows[0]?.label, "Recon Drone");
    const defense = byId.defense?.rows.find((row) => row.key === "laserBattery");
    assert.equal(defense?.delta, null);
    assert.equal(defense?.tone, "unknown");
    assert.equal(defense?.previous, "8");
    assert.equal(defense?.current, "—");
    assert.equal(defense?.change, "not scanned");
    assert.equal(byId.buildings?.rows.find((row) => row.key === "metalMine")?.delta, 2);
    assert.equal(byId.research?.rows.find((row) => row.key === "weaponsTech")?.delta, 0);
    assert.equal(byId.resources?.rows.find((row) => row.key === "metal")?.change, "0");
    assert.equal(byId.resources?.rows.find((row) => row.key === "deuterium")?.change, "+25");
    assert.equal(byId.resources?.rows.find((row) => row.key === "metal")?.current, "1.5k");
  });

  it("hides the compare button when the target has only one report", () => {
    setCompareSpy(null);
    closeReportWindow();
    const alone = spyReport({
      id: "solo",
      at: 5,
      resources: { metal: 1, crystal: 0, deuterium: 0 },
    });
    const other = spyReport({
      id: "other",
      at: 9,
      targetCoords: { galaxy: 3, system: 1, slot: 1 },
      resources: { metal: 4, crystal: 0, deuterium: 0 },
    });
    const one = messagesPageHtml(baseView({ spyReports: [alone] }));
    assert.doesNotMatch(one, /Compare with previous/);
    assert.doesNotMatch(one, /data-testid="compare-spy-/);
    assert.doesNotMatch(one, /data-testid="spy-compare-/);

    const split = messagesPageHtml(baseView({ spyReports: [alone, other] }));
    assert.doesNotMatch(split, /Compare with previous/);
    assert.doesNotMatch(split, /data-testid="compare-spy-/);
  });

  it("renders the side-by-side panel only after compare is opened", () => {
    setCompareSpy(null);
    closeReportWindow();
    const previous = spyReport({
      id: "prev-ui",
      at: 10,
      resources: { metal: 100, crystal: 0, deuterium: 0 },
      ships: { scout: 2 },
      defenses: { laserBattery: 1 },
      buildings: { metalMine: 1 },
      research: null,
    });
    const current = spyReport({
      id: "curr-ui",
      at: 30,
      resources: { metal: 250, crystal: 0, deuterium: 0 },
      ships: { scout: 5 },
      defenses: { laserBattery: 1 },
      buildings: { metalMine: 1 },
      research: null,
    });
    const view = baseView({ spyReports: [current, previous] });
    const closed = messagesPageHtml(view);
    assert.match(closed, /data-testid="compare-spy-curr-ui"/);
    assert.match(closed, /aria-expanded="false"/);
    assert.doesNotMatch(closed, /data-testid="compare-spy-prev-ui"/);
    assert.doesNotMatch(closed, /data-testid="spy-compare-curr-ui"/);

    setCompareSpy("curr-ui");
    const open = messagesPageHtml(view);
    assert.match(open, /data-testid="spy-compare-curr-ui"/);
    assert.match(open, /data-testid="spy-compare-inbox-previous"/);
    assert.match(open, /data-testid="spy-compare-inbox-current"/);
    assert.match(open, /aria-expanded="true"/);
    assert.match(open, /data-testid="spy-delta-inbox-curr-ui-resources-metal"[^>]*data-delta="150"/);
    assert.match(open, /data-testid="spy-delta-inbox-curr-ui-fleet-scout"[^>]*data-delta="3"/);
    assert.match(open, /data-testid="spy-delta-inbox-curr-ui-defense-laserBattery"[^>]*data-delta="0"/);
    assert.match(open, /data-testid="spy-delta-inbox-curr-ui-buildings-metalMine"[^>]*data-delta="0"/);
    assert.doesNotMatch(open, /spy-delta-inbox-curr-ui-research-/);
    assert.match(open, /class="spy-delta spy-delta-up"/);
    assert.match(open, />\+150</);
    assert.match(open, />\+3</);

    openReportWindow("spy", "curr-ui");
    const windowHtml = messagesPageHtml(view);
    assert.match(windowHtml, /data-testid="compare-spy-window-curr-ui"/);
    assert.match(windowHtml, /data-testid="spy-compare-window-curr-ui"/);
    assert.match(windowHtml, /data-testid="spy-delta-window-curr-ui-resources-metal"[^>]*data-delta="150"/);
    assert.match(windowHtml, /spy-compare-columns/);

    setCompareSpy(null);
    closeReportWindow();
    const again = messagesPageHtml(view);
    assert.doesNotMatch(again, /data-testid="spy-compare-curr-ui"/);
    assert.doesNotMatch(again, /data-testid="spy-compare-window-curr-ui"/);
  });

  it("renders a mail tab with escaped compose, reply, and delete", () => {
    setMessagesTab("inbox");
    const inbox = messagesPageHtml(baseView());
    assert.match(inbox, /data-testid="messages-tab-comms"/);
    assert.match(inbox, /data-testid="messages-inbox"|data-testid="messages-empty"/);
    assert.doesNotMatch(inbox, /data-testid="commander-mail-compose"/);

    setMessagesTab("mail");
    const rawName = "<" + "Admin>";
    const rawBody = "<" + "script>alert(1)</" + "script>";
    setCommanderMail([
      {
        id: "mail-1",
        fromName: rawName,
        body: rawBody,
        createdAt: 1_700_000_000_000,
      },
    ]);
    const mail = messagesPageHtml(baseView());
    const escapedName = "&" + "lt;Admin&" + "gt;";
    const escapedBody = "&" + "lt;script&" + "gt;alert(1)&" + "lt;/script&" + "gt;";
    assert.match(mail, /data-testid="messages-tab-mail"/);
    assert.match(mail, /data-testid="commander-mail-compose"/);
    assert.match(mail, /data-testid="commander-mail-send"/);
    assert.ok(mail.includes(`data-mail-reply="${escapedName}"`));
    assert.match(mail, /data-testid="commander-mail-delete"/);
    assert.ok(mail.includes(escapedBody));
    assert.equal(mail.includes(rawBody), false);
    setMessagesTab("inbox");
    setCommanderMail([]);
  });
});

describe("commander name suggestions", () => {
  it("matches prefix then substring, case-insensitive, limits to 8", () => {
    const names = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "AlphaTwo"];
    const matches = matchCommanderSuggestions("a", names);
    assert.ok(matches.includes("Alpha"));
    assert.ok(matches.length <= 8);
    const lower = matchCommanderSuggestions("ALP", names);
    assert.equal(lower[0], "Alpha");
    const none = matchCommanderSuggestions("zzz", names);
    assert.equal(none.length, 0);
  });

  it("collects names from view and skips own", () => {
    const view = baseView() as any;
    view.player = { name: "Me" };
    view.roster = [{ name: "Ally" }, { name: "Me" }];
    view.highscores = [{ name: "Top" }];
    view.galaxy = { slots: [{ playerName: "Gal" }] };
    view.spyReports = [{ targetName: "SpyTarget" }];
    const names = collectCommanderNames(view, "Me");
    assert.ok(names.includes("Ally"));
    assert.ok(names.includes("Top"));
    assert.ok(names.includes("Gal"));
    assert.ok(names.includes("SpyTarget"));
    assert.ok(!names.includes("Me"));
  });

  it("renders the suggestion datalist on the mail tab", () => {
    const view = baseView() as any;
    view.player = { name: "Me" };
    view.roster = [{ name: "CommanderA" }];
    setMessagesTab("mail");
    setMailReplyTo("");
    const html = messagesPageHtml(view);
    assert.match(html, /data-testid="commander-mail-suggestions"/);
    assert.match(html, /value="CommanderA"/);
    setMessagesTab("inbox");
  });

  it("opens a rivals tab without leaving the inbox markup on the other tabs", () => {
    const view = baseView({
      rivals: [
        {
          playerId: "p9",
          name: "Rival",
          wins: 1,
          losses: 0,
          lootTaken: { metal: 1, crystal: 0, deuterium: 0 },
          lootLost: { metal: 0, crystal: 0, deuterium: 0 },
          lastAt: 1_700_000_000_000,
          lastCoords: { galaxy: 1, system: 8, slot: 4 },
          theyAttackedLast: true,
        },
      ],
    });
    setMessagesTab("inbox");
    const inbox = messagesPageHtml(view);
    assert.match(inbox, /data-testid="messages-tab-comms"/);
    assert.match(inbox, /data-testid="messages-summary"/);
    assert.doesNotMatch(inbox, /data-testid="rivals-ledger"/);
    setMessagesTab("rivals");
    const rivals = messagesPageHtml(view);
    assert.match(rivals, /data-testid="messages-tab-rivals"/);
    assert.match(rivals, /data-messages-tab="rivals"/);
    assert.match(rivals, /data-testid="rivals-ledger"/);
    assert.match(rivals, /data-testid="rival-spy-p9"/);
    assert.match(rivals, /data-rival-mission="espionage"/);
    assert.match(rivals, /data-testid="rival-attack-p9"/);
    assert.match(rivals, /data-rival-mission="raid"/);
    assert.match(rivals, /data-rival-coords="1:8:4"/);
    assert.doesNotMatch(rivals, /data-testid="messages-summary"/);
    setMessagesTab("inbox");
  });
});

describe("first expedition story", () => {
  it("renders a derelict card in the inbox and the report window", () => {
    const view = baseView({
      expeditionReports: [
        {
          id: "x1",
          at: 500,
          missionId: "flt_1",
          playerId: "p1",
          targetCoords: { galaxy: 1, system: 1, slot: 16 },
          kind: "resources",
          cargoGained: { metal: 2000, crystal: 1200, deuterium: 400 },
          shipsDelta: { scout: 2, hauler: 1 },
          summary: "First expedition — a silent derelict opened its hold.",
          firstLaunch: true,
        },
      ] as PlayerView["expeditionReports"],
    });
    setReportCategory("expeditions");
    const html = messagesPageHtml(view);
    assert.match(html, /data-testid="first-expedition-story"/);
    assert.match(html, /Derelict cache/);
    assert.match(html, /silent derelict/);
    assert.doesNotMatch(html, /Empty void/);
    openReportWindow("expedition", "x1");
    try {
      const windowHtml = messagesPageHtml(view);
      assert.match(windowHtml, /data-testid="first-expedition-report"/);
    } finally {
      closeReportWindow();
    }
  });
});

describe("message report categories", () => {
  const combat = {
    id: "c-late",
    at: 500,
    missionId: "m1",
    attackerPlayerId: "p1",
    defenderPlayerId: "p2",
    attackerName: "Zed",
    defenderName: "Quill",
    targetCoords: { galaxy: 3, system: 4, slot: 5 },
    attackerBefore: {},
    attackerAfter: {},
    defenderBefore: {},
    defenderAfter: {},
    defensesBefore: {},
    defensesAfter: {},
    loot: { metal: 100, crystal: 0, deuterium: 0 },
    debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
    outcome: "attacker_win",
    rounds: 1,
    summary: "Raid won",
  } as PlayerView["reports"][number];
  const spy = {
    id: "s-early",
    at: 100,
    missionId: "m2",
    spyPlayerId: "p1",
    targetPlayerId: "p2",
    targetName: "Alpha Target",
    targetCoords: { galaxy: 1, system: 2, slot: 3 },
    detail: 1,
    resources: { metal: 9, crystal: 0, deuterium: 0 },
    buildings: null,
    ships: null,
    defenses: null,
    research: null,
    summary: "Scan",
  } as PlayerView["spyReports"][number];
  const expedition = {
    id: "e-mid",
    at: 300,
    missionId: "m3",
    playerId: "p1",
    targetCoords: { galaxy: 1, system: 1, slot: 16 },
    kind: "resources",
    cargoGained: { metal: 40, crystal: 0, deuterium: 0 },
    shipsDelta: {},
    summary: "Cache",
  } as PlayerView["expeditionReports"][number];

  function indexedView(): PlayerView {
    return baseView({
      reports: [combat],
      spyReports: [spy],
      expeditionReports: [expedition],
      player: {
        id: "p1",
        name: "Alpha",
        eventLog: [
          {
            id: "haul",
            kind: "fleetReturn",
            createdAt: 200,
            readAt: null,
            title: "Hauler returned",
            body: "Metal delivered",
          },
        ],
      } as PlayerView["player"],
    });
  }

  it("filters report categories and sorts columns without dropping the inbox", () => {
    setReportCategory("all");
    setReportSort("age", "desc");
    try {
      const fleet = messagesPageHtml(indexedView());
      assert.match(fleet, /data-testid="report-tab-espionage"/);
      assert.match(fleet, /data-testid="report-tab-combat"/);
      assert.match(fleet, /data-testid="report-tab-expeditions"/);
      assert.match(fleet, /data-testid="report-tab-transport"/);
      assert.match(fleet, /data-testid="report-tab-other"/);
      assert.match(fleet, /data-testid="report-tab-unread-other">1</);
      assert.match(fleet, /data-testid="message-section-unread-fleet">1</);
      assert.match(fleet, /data-testid="messages-inbox"/);
      assert.match(fleet, /Alpha Target/);
      assert.doesNotMatch(fleet, /Metal delivered/);
      assert.match(fleet, /data-inbox-filter="spy"/);
      assert.match(fleet, /data-testid="message-spy-s-early"/);
      assert.doesNotMatch(fleet, /data-testid="open-report-combat-c-late"/);
      assert.match(fleet, /data-spy-attack/);
      assert.match(fleet, /data-spy-message/);
      assert.ok(fleet.indexOf("message-spy-s-early") > 0);

      const other = messagesPageHtml(indexedView(), { sub: "other" });
      assert.match(other, /Metal delivered/);
      assert.match(other, /data-testid="message-fleetReturn-haul"/);
      assert.doesNotMatch(other, /Alpha Target/);

      const combat = messagesPageHtml(indexedView(), { sub: "combat" });
      assert.match(combat, /data-testid="open-report-combat-c-late"/);
      assert.doesNotMatch(combat, /data-testid="message-spy-s-early"/);

      setReportCategory("espionage");
      const spies = messagesPageHtml(indexedView());
      assert.match(spies, /data-testid="message-spy-s-early"/);
      assert.doesNotMatch(spies, /data-testid="message-combat-c-late"/);
      assert.doesNotMatch(spies, /data-testid="message-fleetReturn-haul"/);

      const newer = indexedView();
      newer.spyReports = [
        ...newer.spyReports,
        {
          ...newer.spyReports[0]!,
          id: "s-late",
          at: 900,
          targetName: "Zulu Target",
        },
      ];
      const ordered = messagesPageHtml(newer, { sub: "spy" });
      const late = ordered.indexOf("message-spy-s-late");
      const early = ordered.indexOf("message-spy-s-early");
      assert.ok(late > 0 && early > late, "newest spy card is first");
    } finally {
      setReportCategory("all");
      setReportSort("age", "desc");
    }
  });

  it("stacks the report table on a narrow screen without a horizontal scroller", () => {
    const css = readFileSync(new URL("./styles-panels.css", import.meta.url), "utf8");
    const wrap = css.slice(css.indexOf(".report-table-wrap {"), css.indexOf(".report-table {"));
    assert.match(wrap, /overflow-x:\s*visible/);
    assert.doesNotMatch(wrap, /overflow-x:\s*auto/);
    const cells = css.slice(css.indexOf(".report-table th,\n.report-table td {"), css.indexOf(".report-table th button {"));
    assert.match(cells, /overflow-wrap:\s*anywhere/);
    assert.match(cells, /white-space:\s*normal/);
    // B7-240: the narrow report-table rules stay in source but never match.
    const phoneStart = css.indexOf("@media (max-width: 720px) and (min-width: 99999px) {\n  .report-table-wrap {");
    assert.ok(phoneStart >= 0);
    const phone = css.slice(phoneStart, css.indexOf(".queue-list ol {"));
    assert.match(phone, /\.report-table-wrap \{\s*overflow-x:\s*visible;/);
    assert.match(phone, /display:\s*block/);
    assert.match(phone, /content:\s*attr\(data-label\)/);
    assert.doesNotMatch(phone, /overflow-x:\s*auto/);
    assert.doesNotMatch(phone, /text-overflow:\s*ellipsis/);
    assert.doesNotMatch(phone, /white-space:\s*nowrap/);
  });
});

describe("spy report Message button", () => {
  it("includes a Message button", () => {
    const report = {
      id: "spy-1",
      targetName: "TargetCmd",
      targetCoords: { galaxy: 1, system: 2, slot: 3 },
    } as any;
    const view = baseView() as any;
    const html = spyReportActionsHtml(report, view, false);
    assert.match(html, /data-testid="spy-message-spy-1"/);
    assert.match(html, />Message</);
  });
});

describe("B7-192 message board", () => {
  it("places every inbox kind in exactly one sub-tab", () => {
    const kinds = [
      "combat",
      "spy",
      "expedition",
      "buildComplete",
      "fleetReturn",
      "raidAlert",
      "miniNearby",
      "warEnded",
      "delivery",
    ] as const;
    const seen = new Map<string, string>();
    for (const kind of kinds) {
      const place = placementForKind(kind, kind === "fleetReturn" ? "Fleet returned" : "Note");
      const key = `${place.section}/${place.sub}`;
      assert.equal(seen.has(key), false, key);
      seen.set(key, kind);
    }
    assert.deepEqual(placementForKind("fleetReturn", "Market refund"), {
      section: "economy",
      sub: "market",
    });
    assert.deepEqual(placementForKind("fleetReturn", "Fleet returned to Home"), {
      section: "fleet",
      sub: "other",
    });
    assert.equal(seen.size, kinds.length);
  });

  it("pages 101 messages at 100 per page above and below", () => {
    setMessageSection("fleet");
    setMessagePage(1);
    const spyReports = Array.from({ length: 101 }, (_, index) => ({
      id: `s${String(index).padStart(3, "0")}`,
      at: 1_000 + index,
      missionId: "m",
      spyPlayerId: "p1",
      targetPlayerId: "p2",
      targetName: "Bravo",
      targetCoords: { galaxy: 1, system: 1, slot: 1 },
      detail: 1,
      resources: null,
      buildings: null,
      ships: null,
      defenses: null,
      research: null,
      summary: `Scan ${index}`,
    }));
    const view = baseView({ spyReports: spyReports as PlayerView["spyReports"] });
    const first = messagesPageHtml(view, { sub: "spy" });
    assert.match(first, /data-testid="message-pager-top"/);
    assert.match(first, /data-testid="message-pager-bottom"/);
    assert.match(first, /data-testid="message-page-label-top">1\/2</);
    assert.match(first, />«</);
    assert.match(first, />‹</);
    assert.match(first, />›</);
    assert.equal(first.match(/data-testid="message-spy-/g)?.length, 100);
    assert.match(first, /message-spy-s100/);
    assert.doesNotMatch(first, /message-spy-s000/);
    setMessagePage(2);
    const second = messagesPageHtml(view, { sub: "spy" });
    assert.match(second, /data-testid="message-page-label-top">2\/2</);
    assert.match(second, /message-spy-s000/);
    assert.equal(second.match(/data-testid="message-spy-/g)?.length, 1);
    setMessagePage(1);
  });

  it("stars and unstars a card into the Starred tab", () => {
    resetMessageBoardForTests();
    const view = baseView({
      spyReports: [
        {
          id: "star-spy",
          at: 5,
          missionId: "m",
          spyPlayerId: "p1",
          targetPlayerId: "p2",
          targetName: "Bravo",
          targetCoords: { galaxy: 1, system: 2, slot: 3 },
          detail: 1,
          resources: { metal: 10, crystal: 0, deuterium: 0 },
          buildings: null,
          ships: null,
          defenses: null,
          research: null,
          summary: "Scan",
        },
      ] as PlayerView["spyReports"],
    });
    assert.equal(toggleMessageStar("p1", "star-spy"), true);
    setMessageSection("starred");
    const starred = messagesPageHtml(view);
    assert.match(starred, /data-testid="message-spy-star-spy"/);
    assert.match(starred, /data-testid="message-star-star-spy"[^>]*aria-pressed="true"/);
    assert.equal(toggleMessageStar("p1", "star-spy"), false);
    const cleared = messagesPageHtml(view);
    assert.match(cleared, /No messages here\./);
    assert.doesNotMatch(cleared, /message-spy-star-spy/);
    setMessageSection("fleet");
    resetMessageBoardForTests();
  });

  it("deletes one card and delete-all spares starred messages", () => {
    resetMessageBoardForTests();
    setMessageSection("fleet");
    const view = baseView({
      spyReports: [
        {
          id: "keep",
          at: 2,
          missionId: "m",
          spyPlayerId: "p1",
          targetPlayerId: "p2",
          targetName: "Bravo",
          targetCoords: { galaxy: 1, system: 1, slot: 1 },
          detail: 1,
          resources: null,
          buildings: null,
          ships: null,
          defenses: null,
          research: null,
          summary: "Keep",
        },
        {
          id: "drop",
          at: 1,
          missionId: "m",
          spyPlayerId: "p1",
          targetPlayerId: "p2",
          targetName: "Bravo",
          targetCoords: { galaxy: 1, system: 1, slot: 2 },
          detail: 1,
          resources: null,
          buildings: null,
          ships: null,
          defenses: null,
          research: null,
          summary: "Drop",
        },
      ] as PlayerView["spyReports"],
    });
    const html = messagesPageHtml(view, { sub: "spy" });
    assert.match(html, /data-message-delete="spy:drop"/);
    assert.match(html, /data-testid="delete-all-spy"/);
    toggleMessageStar("p1", "keep");
    setMessageSection("fleet");
    const ids = openTabDeleteIds(view);
    assert.deepEqual(ids, ["drop"]);
    setMessageSection("starred");
    assert.deepEqual(openTabDeleteIds(view), ["keep"]);
    setMessageSection("fleet");
    resetMessageBoardForTests();
  });

  it("shows a one-line combat summary and a Details button for the full report", () => {
    const html = messagesPageHtml(
      baseView({
        reports: [
          {
            id: "c-line",
            at: 9,
            missionId: "m",
            attackerPlayerId: "p2",
            defenderPlayerId: "p1",
            attackerName: "Bravo",
            defenderName: "Alpha",
            targetCoords: { galaxy: 1, system: 4, slot: 8 },
            attackerBefore: { scout: 4 },
            attackerAfter: { scout: 1 },
            defenderBefore: { interceptor: 2 },
            defenderAfter: { interceptor: 2 },
            defensesBefore: {},
            defensesAfter: {},
            defensesRebuilt: { laserBattery: 2 },
            loot: { metal: 500, crystal: 0, deuterium: 0 },
            debrisCreated: { metal: 1200, crystal: 0, deuterium: 0 },
            outcome: "attacker_win",
            rounds: 1,
            summary: "Won",
          },
        ] as PlayerView["reports"],
      }),
      { sub: "combat" },
    );
    assert.match(html, /data-testid="combat-loss-attacker"/);
    assert.match(html, /class="loss-attacker"/);
    assert.match(html, /class="loss-defender"/);
    assert.match(html, /data-testid="combat-card-loot"/);
    assert.match(html, /data-testid="combat-card-debris"/);
    assert.match(html, /data-testid="combat-card-repaired"/);
    assert.match(html, /data-testid="open-report-combat-c-line"/);
    assert.match(html, />Details</);
    assert.match(html, /Bravo won at <a[^>]*>1:4:8<\/a>/);
  });

  it("loads an old-format save and puts every kind in its sub-tab", () => {
    const universe = createUniverse("Old messages", 8);
    const joined = joinUniverse(universe, "Alpha", 180_000_000);
    const player = universe.players[joined.player.id]!;
    player.eventLog = [
      { id: "b1", kind: "buildComplete", createdAt: 1, readAt: null, title: "Ore Mine ready", body: "Level 2" },
      { id: "f1", kind: "fleetReturn", createdAt: 2, readAt: null, title: "Fleet returned to Home", body: "2× Recon Drone" },
      { id: "m1", kind: "fleetReturn", createdAt: 3, readAt: null, title: "Market refund", body: "1,000 metal could not fit" },
      { id: "r1", kind: "raidAlert", createdAt: 4, readAt: null, title: "Hostile fleet", body: "Incoming" },
      { id: "n1", kind: "miniNearby", createdAt: 5, readAt: null, title: "Mini spotted", body: "A mini planet" },
      { id: "w1", kind: "warEnded", createdAt: 6, readAt: null, title: "War ended", body: "The war is over" },
      { id: "d1", kind: "delivery", createdAt: 7, readAt: null, title: "Delivery arrived at Forge [1:60:7]", body: "12k metal, 4k crystal" },
    ];
    const now = 180_000_100;
    universe.reports.oldCombat = {
      id: "oldCombat",
      at: now - 3_000,
      missionId: "m",
      attackerPlayerId: player.id,
      defenderPlayerId: "other",
      attackerName: "Alpha",
      defenderName: "Bravo",
      targetCoords: { galaxy: 1, system: 2, slot: 3 },
      attackerBefore: {},
      attackerAfter: {},
      defenderBefore: {},
      defenderAfter: {},
      defensesBefore: {},
      defensesAfter: {},
      loot: { metal: 0, crystal: 0, deuterium: 0 },
      debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
      outcome: "draw",
      rounds: 1,
      summary: "Old combat",
    };
    universe.spyReports.oldSpy = {
      id: "oldSpy",
      at: now - 2_000,
      missionId: "m",
      spyPlayerId: player.id,
      targetPlayerId: "other",
      targetName: "Bravo",
      targetCoords: { galaxy: 1, system: 22, slot: 9 },
      detail: 1,
      resources: { metal: 40_000, crystal: 12_000, deuterium: 3_000 },
      buildings: null,
      ships: null,
      defenses: null,
      research: null,
      summary: "Old spy",
    };
    universe.expeditionReports.oldExp = {
      id: "oldExp",
      at: now - 1_000,
      missionId: "m",
      playerId: player.id,
      targetCoords: { galaxy: 1, system: 9, slot: 16 },
      kind: "nothing",
      cargoGained: { metal: 0, crystal: 0, deuterium: 0 },
      shipsDelta: {},
      summary: "Old expedition",
    };
    const view = playerView(universe, player.id, now);
    assert.equal(Object.prototype.hasOwnProperty.call(view.player, "starredMessageIds"), false);
    const expectIn = (
      sub: "spy" | "combat" | "expeditions" | "transport" | "other" | "market" | "production" | "alerts" | "events" | "alliance",
      id: string,
    ) => {
      const html = messagesPageHtml(view, { sub });
      assert.match(html, new RegExp(id), sub);
    };
    expectIn("spy", "message-spy-oldSpy");
    expectIn("combat", "message-combat-oldCombat");
    expectIn("expeditions", "message-expedition-oldExp");
    expectIn("transport", "message-delivery-d1");
    expectIn("other", "message-fleetReturn-f1");
    expectIn("market", "message-fleetReturn-m1");
    expectIn("production", "message-buildComplete-b1");
    expectIn("alerts", "message-raidAlert-r1");
    expectIn("events", "message-miniNearby-n1");
    expectIn("alliance", "message-warEnded-w1");
    assert.match(messagesPageHtml(view, { sub: "spy" }), /Your probes scanned Bravo at <a[^>]*>1:22:9<\/a> and found 40k metal, 12k crystal, 3k deuterium/);
    assert.match(messagesPageHtml(view, { sub: "transport" }), /Your fleet reached its colony and unloaded/);
  });
});
