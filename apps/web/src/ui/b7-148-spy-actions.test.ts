import "../test-dom";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { CombatReport, EspionageReport, PlayerView } from "@starhold/game";
import { doGalaxyFleetPreset, doSpyAgain } from "../main-actions";
import { clearFlash, session, setBeforePaintImpl, setPaintImpl } from "../session";
import { sharedCombatReportPage } from "./shared-report";
import {
  closeReportWindow,
  messagesPageHtml,
  openReportWindow,
  setInboxFilter,
  setMessagesTab,
  spyReportActionsHtml,
} from "./render-messages";

const coords = { galaxy: 1, system: 22, slot: 9 };
const ownCoords = { galaxy: 1, system: 1, slot: 4 };

function spy(partial: Partial<EspionageReport> = {}): EspionageReport {
  return {
    id: "spy-1",
    at: 300,
    missionId: "m-spy",
    spyPlayerId: "p1",
    targetPlayerId: "p2",
    targetName: "Bravo",
    targetCoords: coords,
    detail: 2,
    resources: { metal: 1, crystal: 2, deuterium: 3 },
    buildings: null,
    ships: null,
    defenses: null,
    research: null,
    summary: "Scan",
    ...partial,
  } as EspionageReport;
}

function combat(): CombatReport {
  return {
    id: "c1",
    at: 100,
    missionId: "m1",
    attackerPlayerId: "p1",
    defenderPlayerId: "p2",
    attackerName: "Alpha",
    defenderName: "Bravo",
    targetCoords: coords,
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
  } as CombatReport;
}

function view(partial: Partial<PlayerView> = {}): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: { id: "p1", name: "Alpha", eventLog: [], research: {} },
    planet: {
      id: "pl1",
      name: "Home",
      coords: ownCoords,
      ships: { probe: 2, interceptor: 4, cruiser: 1 },
      buildQueue: [],
      shipQueue: [],
      defenseQueue: [],
    },
    ownedPlanets: [
      { id: "pl1", name: "Home", coords: ownCoords, isHome: true },
    ],
    galaxy: { slots: [{ planetId: "pl2" }] },
    roster: [{ id: "p2", name: "Bravo" }],
    fleets: [],
    reports: [],
    spyReports: [],
    expeditionReports: [],
    ...partial,
  } as PlayerView;
}

function installWindow(): void {
  const loc = {
    href: "http://127.0.0.1:3001/overview",
    origin: "http://127.0.0.1:3001",
    pathname: "/overview",
    search: "",
    hash: "",
  };
  Object.assign(window, {
    location: loc,
    history: { pushState() {}, replaceState() {}, state: null },
  });
  setBeforePaintImpl(() => {});
  setPaintImpl(() => {});
}

describe("B7-148 spy report actions", () => {
  afterEach(() => {
    closeReportWindow();
    setInboxFilter("all");
    setMessagesTab("inbox");
    clearFlash();
    session.pendingGalaxyFleetDraft = null;
    session.view = null;
    session.activePage = "overview";
    session.busy = false;
  });

  it("B7-148 renders Attack, Spy again, and View in Galaxy on the inbox row and the report window", () => {
    const report = spy();
    const base = view({ spyReports: [report] });
    const html = messagesPageHtml(base, { busy: false });
    assert.equal(html.match(/data-testid="spy-actions-spy-1"/g)?.length, 1);
    assert.match(html, /data-testid="spy-attack-spy-1"/);
    assert.match(html, /data-testid="spy-again-spy-1"/);
    assert.match(html, /View in Galaxy/);
    assert.match(html, /data-galaxy-coords="1:22:9"/);
    openReportWindow("spy", "spy-1");
    const open = messagesPageHtml(base, { busy: false });
    assert.equal(open.match(/data-testid="spy-actions-spy-1"/g)?.length, 2);
    assert.match(open, /data-testid="report-subwindow"/);
    const busy = messagesPageHtml(base, { busy: true });
    assert.match(busy, /data-testid="spy-attack-spy-1"[^>]*disabled/);
    assert.match(busy, /data-testid="spy-again-spy-1"[^>]*disabled/);
  });

  it("B7-148 hides Attack on the commander's own coordinates and omits the group from combat and the public share page", () => {
    const own = spy({ id: "spy-own", targetCoords: ownCoords });
    const html = messagesPageHtml(view({ spyReports: [own] }));
    assert.match(html, /data-testid="spy-actions-spy-own"/);
    assert.doesNotMatch(html, /data-spy-attack="spy-own"/);
    assert.match(html, /data-testid="spy-again-spy-own"/);
    const actions = spyReportActionsHtml(own, view());
    assert.doesNotMatch(actions, /Attack/);

    closeReportWindow();
    const fight = messagesPageHtml(view({ reports: [combat()], spyReports: [] }));
    assert.doesNotMatch(fight, /spy-actions/);
    openReportWindow("combat", "c1");
    const windowHtml = messagesPageHtml(view({ reports: [combat()] }));
    assert.doesNotMatch(windowHtml, /data-testid="spy-actions-/);
    assert.match(windowHtml, /data-testid="report-subwindow"/);

    const share = sharedCombatReportPage({
      shareCode: "code",
      attackerName: "Alpha",
      defenderName: "Bravo",
      targetCoords: coords,
      outcome: "attacker_win",
      rounds: 1,
      loot: { metal: 0, crystal: 0, deuterium: 0 },
      debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
      attackerBefore: {},
      attackerAfter: {},
      defenderBefore: {},
      defenderAfter: {},
      defensesBefore: {},
      defensesAfter: {},
    } as unknown as Parameters<typeof sharedCombatReportPage>[0]);
    assert.doesNotMatch(share, /spy-actions/);
    assert.doesNotMatch(share, /data-spy-again/);
  });

  it("B7-148 Spy again and Attack prefill and never launch", async () => {
    installWindow();
    const calls: string[] = [];
    const prev = globalThis.fetch;
    globalThis.fetch = (async (url: unknown) => {
      calls.push(String(url));
      throw new Error("network");
    }) as typeof fetch;
    try {
      session.view = view();
      session.activePage = "overview";
      doSpyAgain(coords);
      assert.equal(calls.length, 0);
      assert.equal(session.activePage, "fleet");
      assert.equal(session.pendingGalaxyFleetDraft?.mission, "espionage");
      assert.equal(session.pendingGalaxyFleetDraft?.counts.probe, 1);
      assert.deepEqual(session.pendingGalaxyFleetDraft?.targetCoords, coords);
      assert.equal(session.error, null);

      session.pendingGalaxyFleetDraft = null;
      session.activePage = "overview";
      session.view = view({
        planet: {
          id: "pl1",
          coords: ownCoords,
          ships: { probe: 0 },
        } as PlayerView["planet"],
      });
      doSpyAgain(coords);
      assert.equal(session.activePage, "overview");
      assert.equal(session.pendingGalaxyFleetDraft, null);
      assert.equal(session.error, "No Spy Satellites in orbit.");
      assert.equal(calls.length, 0);

      clearFlash();
      session.view = view();
      session.activePage = "overview";
      doGalaxyFleetPreset(coords, "raid");
      assert.equal(calls.length, 0);
      assert.equal(session.activePage, "fleet");
      assert.equal(session.pendingGalaxyFleetDraft?.mission, "raid");
      assert.equal(session.pendingGalaxyFleetDraft?.counts.interceptor, 4);
      assert.equal(session.pendingGalaxyFleetDraft?.counts.cruiser, 1);
      assert.deepEqual(session.pendingGalaxyFleetDraft?.targetCoords, coords);
      await Promise.resolve();
      assert.equal(calls.length, 0);
    } finally {
      globalThis.fetch = prev;
    }
  });
});
