import "./test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlayerView } from "@starhold/game";
import { fetchState } from "./api";
import {
  classifyGalaxySwipe,
  GALAXY_SWIPE_MIN_PX,
  neighborSystems,
  nearbySystemNumbers,
  orbitPoint,
  systemInScannerRange,
  wrapGalaxySystem,
} from "./galaxy-orbit";
import { doGalaxyNav } from "./main-actions-session";
import { session, setPaintImpl } from "./session";

describe("galaxy orbit math", () => {
  it("wraps neighbors to the two adjacent systems only", () => {
    assert.deepEqual(neighborSystems(10), [9, 11]);
    assert.deepEqual(neighborSystems(1), [399, 2]);
    assert.deepEqual(neighborSystems(399), [398, 1]);
    assert.equal(wrapGalaxySystem(0), 399);
    assert.equal(wrapGalaxySystem(400), 1);
    const nearby = nearbySystemNumbers(1, 3);
    assert.deepEqual(nearby, [397, 398, 399, 1, 2, 3, 4]);
    assert.equal(nearby.includes(5), false);
  });

  it("places slot 1 at the top of the inner ring and ignores mini slots", () => {
    const top = orbitPoint(1);
    assert.ok(top);
    assert.equal(top.ring, "inner");
    assert.ok(Math.abs(top.left - 50) < 0.01);
    assert.ok(top.top < 50);
    const outer = orbitPoint(6);
    assert.equal(outer?.ring, "outer");
    assert.equal(orbitPoint(16), null);
    assert.equal(orbitPoint(0), null);
  });

  it("marks scanner range from coords.system, not a top-level system field", () => {
    const moons = [
      {
        coords: { galaxy: 1, system: 10, slot: 2 },
        sensorArray: 1,
        system: 99,
      },
    ];
    assert.equal(systemInScannerRange(moons, 1, 9), true);
    assert.equal(systemInScannerRange(moons, 1, 10), true);
    assert.equal(systemInScannerRange(moons, 1, 11), true);
    assert.equal(systemInScannerRange(moons, 1, 8), false);
    assert.equal(systemInScannerRange(moons, 1, 99), false);
    assert.equal(systemInScannerRange(moons, 2, 10), false);
  });

  it("treats a horizontal touch swipe as a hop and leaves scroll, taps, and mouse alone", () => {
    assert.equal(
      classifyGalaxySwipe({
        dx: -(GALAXY_SWIPE_MIN_PX + 4),
        dy: 4,
        pointerType: "touch",
        ignoredTarget: false,
      }),
      "next",
    );
    assert.equal(
      classifyGalaxySwipe({
        dx: GALAXY_SWIPE_MIN_PX + 4,
        dy: 6,
        pointerType: "pen",
        ignoredTarget: false,
      }),
      "prev",
    );
    assert.equal(
      classifyGalaxySwipe({
        dx: 80,
        dy: 90,
        pointerType: "touch",
        ignoredTarget: false,
      }),
      "ignore",
    );
    assert.equal(
      classifyGalaxySwipe({
        dx: 80,
        dy: 2,
        pointerType: "touch",
        ignoredTarget: true,
      }),
      "ignore",
    );
    assert.equal(
      classifyGalaxySwipe({
        dx: 12,
        dy: 1,
        pointerType: "touch",
        ignoredTarget: false,
      }),
      "ignore",
    );
    assert.equal(
      classifyGalaxySwipe({
        dx: -80,
        dy: 0,
        pointerType: "mouse",
        ignoredTarget: false,
      }),
      "ignore",
    );
  });
});

describe("instant galaxy hop", () => {
  function viewFor(system: number, now: number): PlayerView {
    return {
      now,
      player: { id: "hopper", research: {}, researchQueue: [] },
      planet: {
        id: "pl",
        kind: "planet",
        name: "Home",
        coords: { galaxy: 1, system: 1, slot: 1 },
        resources: { metal: 1, crystal: 0, deuterium: 0 },
        buildings: {},
        buildQueue: [],
        shipQueue: [],
        defenseQueue: [],
      },
      ownedPlanets: [],
      fleets: [],
      hostileInbound: [],
      galaxy: { galaxy: 1, system, slots: [], minis: [], asteroids: [] },
    } as unknown as PlayerView;
  }

  function json(system: number, now: number): Response {
    return new Response(JSON.stringify(viewFor(system, now)), {
      status: 200,
      headers: { "content-type": "application/json", etag: `e-${system}-${now}` },
    });
  }

  it("shows the cached neighbor before the refresh returns and ignores a slower older system", async () => {
    const originalFetch = globalThis.fetch;
    const originalTimeout = window.setTimeout;
    window.setTimeout = (() => 0) as typeof window.setTimeout;
    setPaintImpl(() => {});
    const pending: Array<{ system: string; resolve: (res: Response) => void }> = [];

    try {
      globalThis.fetch = async (input) => {
        const system = Number(new URL(String(input), "http://127.0.0.1").searchParams.get("system"));
        return json(system, system);
      };
      await fetchState("hopper", 1, 5, { scanners: true, page: "galaxy" });
      await fetchState("hopper", 1, 6, { scanners: true, page: "galaxy" });
      await fetchState("hopper", 1, 7, { scanners: true, page: "galaxy" });

      globalThis.fetch = (input) => {
        const system = new URL(String(input), "http://127.0.0.1").searchParams.get("system") ?? "";
        return new Promise<Response>((resolve) => {
          pending.push({ system, resolve });
        });
      };

      session.view = viewFor(5, 5);
      session.galaxyGalaxy = 1;
      session.galaxySystem = 5;
      session.activePage = "galaxy";
      session.busy = true;
      session.busy = false;

      const toSix = doGalaxyNav("next");
      assert.equal(session.view.galaxy.system, 6);
      assert.equal(session.busy, false);
      assert.equal(session.galaxySystem, 6);

      const toSeven = doGalaxyNav("next");
      assert.equal(session.view.galaxy.system, 7);
      assert.equal(session.busy, false);

      const seven = pending.find((entry) => entry.system === "7");
      const six = pending.find((entry) => entry.system === "6");
      assert.ok(seven);
      assert.ok(six);
      seven.resolve(json(7, 70));
      await toSeven;
      assert.equal(session.view.galaxy.system, 7);
      assert.equal(session.view.now, 70);
      six.resolve(json(6, 60));
      await toSix;
      assert.equal(session.view.galaxy.system, 7);
      assert.equal(session.view.now, 70);
      assert.equal(session.busy, false);
    } finally {
      globalThis.fetch = originalFetch;
      window.setTimeout = originalTimeout;
      session.busy = false;
      session.activePage = "overview";
      setPaintImpl(() => {});
    }
  });
});
