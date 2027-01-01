import "../test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  CLASS_CHANGE_BASE_COST,
  CLASS_CHANGE_COST_PER_PRIOR,
  createUniverse,
  joinUniverse,
  playerView,
  type PlayerView,
} from "@starhold/game";
import { shellHtml } from "./render-shell";
import { pageHtml } from "./render-pages";
import { NAV_PAGES } from "./nav";
import { alliancesPageHtml } from "./render-alliances";
import {
  closeReportWindow,
  messagesPageHtml,
  openReportWindow,
} from "./render-messages";

const NOW = 1_700_000_000_000;

function freshView(): { view: PlayerView; universe: ReturnType<typeof createUniverse>; playerId: string } {
  const universe = createUniverse("Batch", 1);
  const { player } = joinUniverse(universe, "Batcher", NOW);
  return { view: playerView(universe, player.id, NOW), universe, playerId: player.id };
}

function withBodies(view: PlayerView, count: number): PlayerView {
  const base = view.ownedPlanets[0]!;
  const bodies = Array.from({ length: count }, (_, i) => ({
    ...base,
    id: i === 0 ? base.id : `colony-${i}`,
    name: i === 0 ? base.name : `Colony ${i}`,
    coords: { ...base.coords, slot: base.coords.slot + i },
    isHome: i === 0,
    isActive: i === 0,
  }));
  return { ...view, ownedPlanets: bodies };
}

const css = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");

describe("B7-180 top bar cleanup", () => {
  it("drops the colony search, sort, arrange list, and move buttons from the shell", () => {
    const { view } = freshView();
    const html = shellHtml(withBodies(view, 6), { error: null, notice: null, busy: false }, "overview", "");
    assert.doesNotMatch(html, /data-colony-search/);
    assert.doesNotMatch(html, /data-colony-sort/);
    assert.doesNotMatch(html, /data-testid="colony-phone-arrange"/);
    assert.doesNotMatch(html, /Arrange colonies/);
    assert.doesNotMatch(html, /data-colony-move/);
    assert.match(html, /data-testid="planet-dropdown"/);
  });
});

describe("B7-181 Empire tab", () => {
  it("puts Empire right after Research and before Simulator in the menus", () => {
    const pages = NAV_PAGES as readonly string[];
    assert.equal(pages.indexOf("empire"), pages.indexOf("research") + 1);
    assert.ok(pages.indexOf("empire") < pages.indexOf("simulator"));
    // B7-240: Empire stays in the desktop side nav, between Research and Fleet.
    assert.equal(pages.indexOf("fleet"), pages.indexOf("empire") + 1);
    assert.equal(pages.indexOf("simulator"), pages.indexOf("fleet") + 1);
    const { view } = freshView();
    const html = shellHtml(view, { error: null, notice: null, busy: false }, "empire", "");
    const research = html.indexOf('data-testid="nav-research"');
    const empire = html.indexOf('data-testid="nav-empire"');
    const fleet = html.indexOf('data-testid="nav-fleet"');
    assert.ok(research >= 0 && research < empire && empire < fleet);
    assert.match(html, /data-testid="nav-empire"/);
    assert.doesNotMatch(html, /data-testid="phone-more-empire"/);
  });

  it("moves the empire table off Overview and onto the Empire page with fuller detail", () => {
    const { view } = freshView();
    const many = withBodies(view, 4);
    assert.doesNotMatch(pageHtml("overview", many, false, null), /data-testid="empire-table"/);
    const empire = pageHtml("empire", many, false, null);
    assert.match(empire, /data-testid="empire-page"/);
    assert.match(empire, /data-testid="empire-table"/);
    assert.match(empire, /data-testid="empire-body-count"/);
    assert.match(empire, /Lab · Scanner/);
    assert.match(empire, /data-testid="empire-lab-/);
    assert.match(empire, /data-colony-move="up"/);
    const single = pageHtml("empire", withBodies(view, 1), false, null);
    assert.match(single, /data-testid="empire-page"/);
    assert.match(single, /data-testid="empire-table"/);
  });
});

describe("B7-204 class change cost", () => {
  it("charges 200,000 Starshards plus 100,000 per earlier change", () => {
    assert.equal(CLASS_CHANGE_BASE_COST, 200_000);
    assert.equal(CLASS_CHANGE_COST_PER_PRIOR, 100_000);
  });

  it("shows 200,000 in the class panel text", () => {
    const { view } = freshView();
    const html = pageHtml("overview", view, false, null);
    assert.match(html, /200,000/);
    assert.doesNotMatch(html, /\(200 \+ 100/);
  });
});

describe("B7-205 goals only on the Goals tab", () => {
  it("keeps goals info off Overview", () => {
    const { view } = freshView();
    const html = pageHtml("overview", view, false, null);
    assert.doesNotMatch(html, /overview-daily-missions-ready/);
    assert.doesNotMatch(html, /overview-weekly-missions-ready/);
    assert.doesNotMatch(html, /data-testid="next-goal"/);
    assert.doesNotMatch(html, /data-testid="recommended-next"/);
    assert.match(pageHtml("goals", view, false, null), /data-testid="goals-panel"/);
  });
});

describe("B7-206 alliance tabs wrap", () => {
  it("lets the alliance sub-tab bar wrap instead of scrolling Settings off", () => {
    const panels = css("styles-panels.css");
    const rule = /\n\.alliance-tabs\s*\{([^}]*)\}/.exec(panels);
    assert.ok(rule);
    assert.match(rule![1]!, /flex-wrap:\s*wrap/);
    assert.doesNotMatch(rule![1]!, /overflow-x:\s*auto/);
  });

  it("renders every alliance sub-tab including Settings", () => {
    const html = alliancesPageHtml(
      {
        now: NOW,
        player: { id: "p1", name: "Alpha" },
        planet: { id: "pl1" },
        allianceDirectory: [],
        alliance: {
          id: "ally_1",
          name: "Solar Guard",
          tag: "SOL",
          joinMode: "open",
          createdAt: 1,
          founderPlayerId: "p1",
          myRole: "founder",
          members: [{ playerId: "p1", name: "Alpha", role: "founder", joinedAt: 1, pointsHint: 100 }],
          pendingInvites: [],
          memberCount: 1,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
        },
      } as unknown as PlayerView,
      false,
    );
    for (const tab of ["overview", "applications", "research", "command", "messaging", "settings"]) {
      assert.match(html, new RegExp(`data-testid="alliance-tab-${tab}"`));
    }
  });
});

describe("B7-207 opened message close", () => {
  const reports = {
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
    ],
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
    ],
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
    ],
  };

  it("shows a close X on opened combat, spy, and expedition reports and closes them", () => {
    const view = {
      now: NOW,
      player: { id: "p1", name: "Alpha", eventLog: [] },
      planet: { id: "pl1" },
      ...reports,
    } as unknown as PlayerView;
    for (const [kind, id] of [["combat", "c1"], ["spy", "s1"], ["expedition", "e1"]] as const) {
      openReportWindow(kind, id);
      const html = messagesPageHtml(view, { busy: false });
      assert.match(html, /data-testid="report-subwindow"/, kind);
      assert.match(html, /data-close-report data-testid="close-report-window" aria-label="Close"/, kind);
      closeReportWindow();
      assert.doesNotMatch(messagesPageHtml(view, { busy: false }), /data-testid="report-subwindow"/, kind);
    }
  });

  it("keeps the report window inside the viewport and closes it with Escape", () => {
    const styles = css("styles.css");
    assert.match(styles, /#page-main:has\(\.report-subwindow-backdrop\)\s*\{\s*animation:\s*none;\s*transform:\s*none;/);
    const handlers = readFileSync(new URL("../main-handlers-click.ts", import.meta.url), "utf8");
    assert.match(handlers, /if \(currentOpenReport\(\)\) \{\s*ev\.preventDefault\(\);\s*closeReportWindow\(\);/);
  });
});
