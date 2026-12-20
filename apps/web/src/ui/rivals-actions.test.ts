import "../test-dom";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { PlayerView } from "@starhold/game";
import { doRivalFleetAction } from "../main-actions";
import { clearFlash, session, setBeforePaintImpl, setPaintImpl } from "../session";

const coords = { galaxy: 3, system: 9, slot: 2 };

function view(): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: { id: "p1", name: "Alpha", eventLog: [], research: {} },
    planet: {
      id: "pl1",
      name: "Home",
      coords: { galaxy: 1, system: 1, slot: 4 },
      ships: { probe: 2, interceptor: 4, cruiser: 1 },
      buildQueue: [],
      shipQueue: [],
      defenseQueue: [],
    },
    galaxy: { slots: [{ planetId: "pl2" }] },
    roster: [{ id: "p2", name: "Bravo" }],
    fleets: [],
    reports: [],
    spyReports: [],
  } as PlayerView;
}

function installWindow(): void {
  const loc = {
    href: "http://127.0.0.1:3001/messages",
    origin: "http://127.0.0.1:3001",
    pathname: "/messages",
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

describe("rival spy and attack prefill", () => {
  afterEach(() => {
    clearFlash();
    session.pendingGalaxyFleetDraft = null;
    session.view = null;
    session.activePage = "messages";
    session.busy = false;
  });

  it("prefills spy and attack from the rival coordinate string and does not launch", async () => {
    installWindow();
    const calls: string[] = [];
    const prev = globalThis.fetch;
    globalThis.fetch = (async (url: unknown) => {
      calls.push(String(url));
      throw new Error("network");
    }) as typeof fetch;
    try {
      session.view = view();
      session.activePage = "messages";
      doRivalFleetAction("3:9:2", "espionage");
      assert.equal(calls.length, 0);
      assert.equal(session.activePage, "fleet");
      assert.equal(session.pendingGalaxyFleetDraft?.mission, "espionage");
      assert.equal(session.pendingGalaxyFleetDraft?.counts.probe, 1);
      assert.deepEqual(session.pendingGalaxyFleetDraft?.targetCoords, coords);

      session.pendingGalaxyFleetDraft = null;
      session.activePage = "messages";
      session.view = view();
      doRivalFleetAction("3:9:2", "raid");
      assert.equal(calls.length, 0);
      assert.equal(session.activePage, "fleet");
      assert.equal(session.pendingGalaxyFleetDraft?.mission, "raid");
      assert.equal(session.pendingGalaxyFleetDraft?.counts.interceptor, 4);
      assert.deepEqual(session.pendingGalaxyFleetDraft?.targetCoords, coords);
      assert.equal(session.error, null);
    } finally {
      globalThis.fetch = prev;
    }
  });
});
