import assert from "node:assert/strict";
import { advanceUniverse, createUniverse, FULL_STATE_POLL_INCLUDE, joinUniverse, launchFleet, playerPollRevision, playerView, queueBuildingUpgrade, queueDefenseBuild, queueShipBuild, type PlayerView, type UniverseState } from "@starhold/game";
import { stateRevision } from "./state-response.js";
import { installDeterministicInputs } from "../../../packages/game/src/test-determinism.js";
import { beforeEach, describe, it } from "node:test";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import {
  memoryUniverseLoaded,
  resetMemoryUniverse,
  setUniverseFaultForTests,
  withUniverse,
} from "./store.js";

function savedTickState(universe: UniverseState) {
  return {
    planets: universe.planets,
    fleets: universe.fleets,
    reports: universe.reports,
    spyReports: universe.spyReports,
    expeditionReports: universe.expeditionReports,
    players: universe.players,
    occupations: universe.occupations,
    debris: universe.debris,
    acsGroups: universe.acsGroups,
    pirateBases: universe.pirateBases,
    alienBases: universe.alienBases,
    seasons: universe.seasons,
    miniPlanetIds: universe.miniPlanetIds,
  };
}

describe("player state payload", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    setUniverseFaultForTests(null);
  });

  it("rejects unauthenticated universe reads before loading the universe", async () => {
    const app = createApp();
    setUniverseFaultForTests("read");
    const response = await app.request("/api/universe");
    assert.equal(response.status, 401);
    assert.equal(memoryUniverseLoaded(), false);
  });

  it("serves the compact universe summary to an authenticated session", async () => {
    const app = createApp();
    const signup = await app.request("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "universe@example.com", password: "hunter2xx" }),
    });
    assert.equal(signup.status, 200);
    const cookie = (signup.headers.get("set-cookie") ?? "").split(";")[0]!;
    const join = await app.request("/api/auth/join", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ name: "UniversePilot" }),
    });
    assert.equal(join.status, 200);
    const joined = (await join.json()) as { player: { id: string; name: string; homePlanetId: string } };

    const response = await app.request("/api/universe", { headers: { Cookie: cookie } });
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      now: number; id: string; name: string; speed: number; fleetSpeed: number;
      players: Array<{ id: string; name: string; coords: unknown; planetId: string }>;
    };
    assert.equal(typeof body.now, "number");
    assert.equal(typeof body.id, "string");
    assert.equal(typeof body.name, "string");
    assert.equal(typeof body.speed, "number");
    assert.equal(typeof body.fleetSpeed, "number");
    assert.deepEqual(Object.keys(body.players[0]!).sort(), ["coords", "id", "name", "planetId"]);
    assert.equal(body.players[0]?.id, joined.player.id);
    assert.equal(body.players[0]?.name, joined.player.name);
    assert.equal(body.players[0]?.planetId, joined.player.homePlanetId);
  });

  it("adds scanner moons only when the galaxy page asks for them", async () => {
    const app = createApp();
    const join = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "ScannerPoll" }),
    });
    const joined = (await join.json()) as PlayerView;
    const poll = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
    );
    const pollBody = (await poll.json()) as PlayerView;
    assert.equal(poll.status, 200);
    assert.equal(Object.hasOwn(pollBody, "scannerMoons"), false);
    assert.equal(
      pollBody.ownedPlanets.some((planet) => "sensorArray" in planet),
      false,
    );

    const galaxy = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}&scanners=1`,
    );
    const galaxyBody = (await galaxy.json()) as PlayerView;
    assert.equal(galaxy.status, 200);
    assert.ok(Array.isArray(galaxyBody.scannerMoons));
    assert.equal(galaxyBody.scannerMoons?.length, 0);
  });

  it("seeds a scanner moon only through the local e2e grant", async () => {
    const app = createApp();
    const join = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "ScannerMoon" }),
    });
    const joined = (await join.json()) as PlayerView;
    const previous = process.env.STARHOLD_E2E;
    process.env.STARHOLD_E2E = "1";
    try {
      const grant = await app.request("/api/e2e/grant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: joined.player.id, scannerMoonLevel: 2 }),
      });
      assert.equal(grant.status, 200);
      const seeded = (await grant.json()) as PlayerView;
      const moon = seeded.ownedPlanets.find((planet) => planet.isMoon);
      assert.ok(moon);
      assert.equal(Object.hasOwn(seeded, "scannerMoons"), false);

      const poll = await app.request(
        `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
      );
      const pollBody = (await poll.json()) as PlayerView;
      assert.equal(Object.hasOwn(pollBody, "scannerMoons"), false);

      const galaxy = await app.request(
        `/api/state?playerId=${encodeURIComponent(joined.player.id)}&scanners=1`,
      );
      const galaxyBody = (await galaxy.json()) as PlayerView;
      const scanner = galaxyBody.scannerMoons?.find((entry) => entry.planetId === moon.id);
      assert.equal(scanner?.sensorArray, 2);
      assert.equal(scanner?.range, 2);
      assert.equal(scanner?.coords.system, moon.coords.system);
    } finally {
      if (previous == null) delete process.env.STARHOLD_E2E;
      else process.env.STARHOLD_E2E = previous;
    }
  });

  it("sends a tiny body for an unchanged empire and gzips when asked", async () => {
    const app = createApp();
    const join = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Rev" }),
    });
    const joined = (await join.json()) as PlayerView;
    const state = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
    );
    const full = (await state.json()) as PlayerView;
    const etag = state.headers.get("etag");
    assert.ok(etag);
    assert.equal(state.headers.get("X-Starhold-Player-View"), "built");
    let revision = "";
    await withUniverse((universe) => {
      revision = playerPollRevision(
        universe,
        joined.player.id,
        Date.now(),
        FULL_STATE_POLL_INCLUDE,
      );
    });
    assert.equal(revision, etag.replaceAll('"', ""));

    const again = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
      { headers: { "If-None-Match": etag } },
    );
    const tiny = (await again.json()) as {
      unchanged?: boolean;
      resources?: { metal: number };
      ownedPlanetResources?: Array<{ id: string; resources: unknown }>;
      player?: unknown;
    };
    assert.equal(again.status, 200);
    assert.equal(again.headers.get("X-Starhold-Player-View"), "skipped");
    assert.equal(tiny.unchanged, true);
    assert.equal(tiny.player, undefined);
    assert.equal(typeof tiny.resources?.metal, "number");
    assert.equal(tiny.ownedPlanetResources?.length, 1);
    assert.equal(tiny.ownedPlanetResources?.[0]?.id, joined.planet.id);
    assert.equal(typeof tiny.ownedPlanetResources?.[0]?.resources.metal, "number");
    assert.ok(JSON.stringify(tiny).length * 8 < JSON.stringify(full).length);

    const stripped = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
      { headers: { "X-Starhold-Have-Catalogs": "1" } },
    );
    const omitted = (await stripped.json()) as PlayerView & {
      catalogsOmitted?: boolean;
    };
    assert.equal(omitted.catalogsOmitted, true);
    assert.equal(omitted.officerCatalog, undefined);
    assert.equal(omitted.skillCatalog, undefined);
    assert.equal(omitted.player.id, joined.player.id);

    const up = await app.request("/api/upgrade", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: joined.player.id,
        buildingId: "metalMine",
      }),
    });
    assert.equal(up.status, 200);
    const changed = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
      { headers: { "If-None-Match": etag } },
    );
    const next = (await changed.json()) as { unchanged?: boolean; player?: { id: string } };
    assert.equal(next.unchanged, undefined);
    assert.equal(next.player?.id, joined.player.id);
    assert.notEqual(changed.headers.get("etag"), etag);

    const gzipped = await app.request("/api/join", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept-Encoding": "gzip",
      },
      body: JSON.stringify({ name: "Zip" }),
    });
    assert.equal(gzipped.headers.get("content-encoding"), "gzip");
    const bytes = new Uint8Array(await gzipped.arrayBuffer());
    assert.equal(bytes[0], 0x1f);
    assert.equal(bytes[1], 0x8b);
  });

  it("still advances a due tick when the client sends If-None-Match", async () => {
    const app = createApp();
    const join = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "DueEtag" }),
    });
    const joined = (await join.json()) as PlayerView;
    const first = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
    );
    const etag = first.headers.get("etag");
    assert.ok(etag);
    const upgrade = await app.request("/api/upgrade", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: joined.player.id,
        buildingId: "metalMine",
        planetId: joined.planet.id,
      }),
    });
    assert.equal(upgrade.status, 200);
    await withUniverse((universe) => {
      const item = universe.planets[joined.planet.id]!.buildQueue[0]!;
      item.completesAt = Date.now() - 1;
    });

    const response = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
      { headers: { "If-None-Match": etag } },
    );
    const view = (await response.json()) as PlayerView;

    assert.equal(response.headers.get("X-Starhold-State-Tick"), "advanced");
    assert.equal(response.headers.get("X-Starhold-Player-View"), "built");
    assert.equal(view.planet.buildings.metalMine, 2);
    assert.equal((view as { unchanged?: boolean }).unchanged, undefined);
  });

  it("omits heavy slices until the page asks for them", async () => {
    const app = createApp();
    const join = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Scoped" }),
    });
    const joined = (await join.json()) as PlayerView;
    await withUniverse((universe) => {
      const player = universe.players[joined.player.id]!;
      player.eventLog = [
        {
          id: "evt-scope",
          kind: "buildComplete",
          createdAt: Date.now(),
          readAt: null,
          title: "Ore Mine",
          body: "Finished",
        },
      ];
    });

    const overview = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}&page=overview`,
    );
    const slim = (await overview.json()) as PlayerView;
    assert.equal(overview.status, 200);
    assert.equal(overview.headers.get("X-Starhold-Player-View"), "built");
    assert.ok(slim.omitted?.includes("messages"));
    assert.ok(slim.omitted?.includes("galaxy"));
    assert.ok(slim.omitted?.includes("shop"));
    assert.equal(slim.reports.length, 0);
    assert.equal(slim.player.eventLog?.length ?? 0, 0);
    assert.equal(slim.galaxy.slots.length, 0);
    assert.equal(Object.keys(slim.shopCatalog).length, 0);
    assert.equal(slim.messagesOmitted, true);
    assert.equal(slim.inboxUnread, 1);
    assert.ok(Array.isArray(slim.fleets));
    assert.equal(slim.planet.id, joined.planet.id);

    const messages = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}&page=messages`,
    );
    const inbox = (await messages.json()) as PlayerView;
    assert.equal(inbox.messagesOmitted, false);
    assert.equal(slim.rivals, undefined);
    assert.equal(slim.galaxyNews, undefined);
    assert.ok(Array.isArray(inbox.rivals));
    assert.ok(Array.isArray(inbox.galaxyNews));
    assert.equal(inbox.player.eventLog?.length, 1);
    assert.equal(inbox.player.eventLog?.[0]?.title, "Ore Mine");
    assert.ok(inbox.omitted?.includes("galaxy"));

    const galaxy = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}&page=galaxy`,
    );
    const map = (await galaxy.json()) as PlayerView;
    assert.equal(map.rivals, undefined);
    assert.ok(Array.isArray(map.galaxyNews));
    assert.ok(map.galaxy.slots.length > 0);
    assert.equal(
      map.galaxy.slots.some((slot) => slot.planetId === joined.planet.id),
      true,
    );
  });

  it("returns seeded rivals on messages and galaxy news without colony headlines", async () => {
    const app = createApp();
    const join = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Rival Reader" }),
    });
    const joined = (await join.json()) as PlayerView;
    await withUniverse((universe) => {
      universe.galaxyNews = [
        {
          id: "news-moon",
          at: 10,
          category: "moon",
          headline: "A moon formed from battle debris",
        },
      ];
      universe.players[joined.player.id]!.rivals = [
        {
          playerId: "other",
          name: "Bravo",
          wins: 1,
          losses: 2,
          lootTaken: { metal: 10, crystal: 0, deuterium: 0 },
          lootLost: { metal: 4, crystal: 0, deuterium: 0 },
          lastAt: 10,
          lastCoords: { galaxy: 1, system: 8, slot: 4 },
          theyAttackedLast: true,
        },
      ];
    });

    const overview = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}&page=overview`,
    );
    const slim = (await overview.json()) as PlayerView;
    assert.equal(slim.rivals, undefined);
    assert.equal(slim.galaxyNews, undefined);

    const messages = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}&page=messages`,
    );
    const inbox = (await messages.json()) as PlayerView;
    assert.equal(inbox.rivals?.[0]?.name, "Bravo");
    assert.equal(inbox.rivals?.[0]?.theyAttackedLast, true);
    assert.deepEqual(inbox.rivals?.[0]?.lastCoords, { galaxy: 1, system: 8, slot: 4 });
    assert.equal(inbox.galaxyNews?.[0]?.category, "moon");
    assert.doesNotMatch(JSON.stringify(inbox.galaxyNews), /colon/i);

    const galaxy = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}&page=galaxy`,
    );
    const map = (await galaxy.json()) as PlayerView;
    assert.equal(map.rivals, undefined);
    assert.equal(map.galaxyNews?.[0]?.headline, "A moon formed from battle debris");
  });

  it("keeps the combat report when a fleet-page poll resolves the arrival", async () => {
    const now = 1_700_000_300_000;
    const originalNow = Date.now;
    Date.now = () => now;
    try {
      const app = createApp();
      const join = async (name: string) => {
        const response = await app.request("/api/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        });
        return (await response.json()) as PlayerView;
      };
      const defender = await join("FleetPageDefender");
      const attacker = await join("FleetPageAttacker");
      await withUniverse((universe) => {
        universe.planets[attacker.planet.id]!.ships.scout = 1;
        universe.planets[attacker.planet.id]!.resources.deuterium = 50_000;
        universe.players[defender.player.id]!.newbieForfeitedAt = now;
        const launch = launchFleet(
          universe,
          attacker.player.id,
          defender.planet.id,
          "raid",
          { scout: 1 },
          now,
        );
        assert.equal(launch.ok, true, launch.ok ? "" : launch.error);
        if (!launch.ok) throw new Error(launch.error);
        launch.fleet.arrivesAt = now;
      });

      const response = await app.request(
        `/api/state?playerId=${encodeURIComponent(attacker.player.id)}&page=fleet`,
      );
      const view = (await response.json()) as PlayerView;

      assert.equal(response.status, 200);
      assert.equal(response.headers.get("X-Starhold-State-Tick"), "advanced");
      assert.equal(view.messagesOmitted, false);
      assert.ok(view.reports.length >= 1);
    } finally {
      Date.now = originalNow;
    }
  });

  it("deletes messages without building a player view", async () => {
    const app = createApp();
    const join = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "DeleteSlim" }),
    });
    const joined = (await join.json()) as PlayerView;
    await withUniverse((universe) => {
      universe.players[joined.player.id]!.eventLog = [
        {
          id: "evt-del",
          kind: "fleetReturn",
          createdAt: Date.now(),
          readAt: null,
          title: "Home",
          body: "Returned",
        },
      ];
    });

    const deleted = await app.request("/api/delete-messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: joined.player.id, category: "alerts" }),
    });
    const body = (await deleted.json()) as {
      ok?: boolean;
      removed?: number;
      player?: unknown;
    };
    assert.equal(deleted.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.removed, 1);
    assert.equal(body.player, undefined);
    assert.ok(JSON.stringify(body).length < 80);

    const after = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}&page=messages`,
    );
    const view = (await after.json()) as PlayerView;
    assert.equal(view.player.eventLog?.length ?? 0, 0);
  });

  it("skips the universe tick for a quiet poll without structural writes", async () => {
    const app = createApp();
    const join = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "QuietPoll" }),
    });
    const joined = (await join.json()) as PlayerView;
    const snapshot = () =>
      withUniverse((universe: UniverseState) => {
        const player = universe.players[joined.player.id]!;
        const planet = universe.planets[joined.planet.id]!;
        return JSON.stringify({
          player: {
            research: player.research,
            researchQueue: player.researchQueue,
            officers: player.officers,
            highscoreStarshardsClaimed: player.highscoreStarshardsClaimed,
          },
          planet: {
            buildings: planet.buildings,
            ships: planet.ships,
            defenses: planet.defenses,
            buildQueue: planet.buildQueue,
            shipQueue: planet.shipQueue,
            defenseQueue: planet.defenseQueue,
          },
          fleets: universe.fleets,
          reports: universe.reports,
        });
      });
    const before = await snapshot();

    const response = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
    );

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("X-Starhold-State-Tick"), "skipped");
    assert.equal(await snapshot(), before);
  });

  it("advances a due build queue on the state poll", async () => {
    const app = createApp();
    const join = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "DuePoll" }),
    });
    const joined = (await join.json()) as PlayerView;
    const upgrade = await app.request("/api/upgrade", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: joined.player.id,
        buildingId: "metalMine",
        planetId: joined.planet.id,
      }),
    });
    assert.equal(upgrade.status, 200);
    await withUniverse((universe) => {
      const item = universe.planets[joined.planet.id]!.buildQueue[0]!;
      item.completesAt = Date.now() - 1;
    });

    const response = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
    );
    const view = (await response.json()) as PlayerView;

    assert.equal(response.headers.get("X-Starhold-State-Tick"), "advanced");
    assert.equal(view.planet.buildings.metalMine, 2);
  });

  it("keeps hostile inbound visible on a skipped state poll", async () => {
    const app = createApp();
    const join = async (name: string) => {
      const response = await app.request("/api/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      return (await response.json()) as PlayerView;
    };
    const defender = await join("QuietDefender");
    const attacker = await join("QuietAttacker");
    let inboundId = "";
    await withUniverse((universe) => {
      universe.planets[attacker.planet.id]!.ships.scout = 1;
      universe.players[defender.player.id]!.newbieForfeitedAt = Date.now();
      const launch = launchFleet(
        universe,
        attacker.player.id,
        defender.planet.id,
        "raid",
        { scout: 1 },
        Date.now(),
      );
      assert.equal(launch.ok, true, launch.ok ? "" : launch.error);
      if (!launch.ok) throw new Error(launch.error);
      inboundId = launch.fleet.id;
    });

    const response = await app.request(
      `/api/state?playerId=${encodeURIComponent(defender.player.id)}`,
    );
    const view = (await response.json()) as PlayerView;

    assert.equal(response.headers.get("X-Starhold-State-Tick"), "skipped");
    assert.ok(view.hostileInbound.some((fleet) => fleet.id === inboundId));
  });

  it("refreshes mine output on a skipped poll to match a full tick", async () => {
    const now = 1_700_000_100_000;
    const originalNow = Date.now;
    Date.now = () => now;
    try {
      const app = createApp();
      const join = await app.request("/api/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "ResourcePoll" }),
      });
      const joined = (await join.json()) as PlayerView;
      await withUniverse((universe) => {
        const planet = universe.planets[joined.planet.id]!;
        planet.lastTickAt = now - 3_600_000;
        planet.resources = { metal: 0, crystal: 0, deuterium: 0 };
      });
      let expectedMetal = 0;
      await withUniverse((universe) => {
        const clone = structuredClone(universe);
        advanceUniverse(clone, now);
        expectedMetal = clone.planets[joined.planet.id]!.resources.metal;
      });

      const response = await app.request(
        `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
      );
      const view = (await response.json()) as PlayerView;

      assert.equal(response.status, 200);
      assert.equal(response.headers.get("X-Starhold-State-Tick"), "skipped");
      assert.ok(view.planet.resources.metal > 0);
      assert.equal(view.planet.resources.metal, expectedMetal);
      assert.equal(view.planet.buildings.metalMine, joined.planet.buildings.metalMine);
    } finally {
      Date.now = originalNow;
    }
  });

  it("resolves a due attack on time and saves the same state as a full tick", async () => {
    const now = 1_700_000_200_000;
    const originalNow = Date.now;
    const originalRandom = Math.random;
    Date.now = () => now;
    try {
      const app = createApp();
      const join = async (name: string) => {
        const response = await app.request("/api/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        });
        return (await response.json()) as PlayerView;
      };
      const defender = await join("DueDefender");
      const attacker = await join("DueAttacker");
      let fleetId = "";
      let clone: UniverseState | undefined;
      await withUniverse((universe) => {
        universe.planets[attacker.planet.id]!.ships.scout = 1;
        universe.planets[attacker.planet.id]!.resources.deuterium = 50_000;
        universe.players[defender.player.id]!.newbieForfeitedAt = now;
        const launch = launchFleet(
          universe,
          attacker.player.id,
          defender.planet.id,
          "raid",
          { scout: 1 },
          now,
        );
        assert.equal(launch.ok, true, launch.ok ? "" : launch.error);
        if (!launch.ok) throw new Error(launch.error);
        launch.fleet.arrivesAt = now;
        fleetId = launch.fleet.id;
        clone = structuredClone(universe);
      });
      if (!clone) throw new Error("missing clone");
      const expected = clone;

      const restoreExpected = installDeterministicInputs(4, now);
      playerView(expected, defender.player.id, now);
      restoreExpected();

      const restoreLive = installDeterministicInputs(4, now);
      const response = await app.request(
        `/api/state?playerId=${encodeURIComponent(defender.player.id)}`,
      );
      const view = (await response.json()) as PlayerView;
      restoreLive();

      assert.equal(response.status, 200);
      assert.equal(response.headers.get("X-Starhold-State-Tick"), "advanced");
      assert.equal(
        view.hostileInbound.some((fleet) => fleet.id === fleetId),
        false,
      );
      assert.ok(view.reports.some((report) => report.missionId === fleetId));
      assert.ok(view.planet.resources.metal > 0);

      await withUniverse((universe) => {
        assert.deepEqual(savedTickState(universe), savedTickState(expected));
      });
    } finally {
      Date.now = originalNow;
      Math.random = originalRandom;
    }
  });

  it("resolves a due outbound fleet on /api/state and then the return leg", async () => {
    const app = createApp();
    const join = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "DueHauler" }),
    });
    const joined = (await join.json()) as PlayerView;
    const fleetId = "fleet-harvest-due";
    await withUniverse((universe) => {
      const home = universe.planets[joined.planet.id]!;
      home.ships.scout = (home.ships.scout ?? 0);
      universe.fleets[fleetId] = {
        id: fleetId,
        ownerPlayerId: joined.player.id,
        originPlanetId: home.id,
        targetPlanetId: null,
        targetPlayerId: null,
        targetCoords: { ...home.coords, slot: 16 },
        mission: "harvest",
        ships: { scout: 1 },
        cargo: { metal: 40, crystal: 0, deuterium: 0 },
        departedAt: Date.now() - 60_000,
        arrivesAt: Date.now() - 5,
        phase: "outbound",
        reportId: null,
      };
    });

    const outbound = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
    );
    const outboundView = (await outbound.json()) as PlayerView;
    assert.equal(outbound.status, 200);
    assert.equal(outbound.headers.get("X-Starhold-State-Tick"), "advanced");
    const turned = outboundView.fleets.find((fleet) => fleet.id === fleetId);
    assert.ok(turned, "outbound arrival should arm the return leg");
    assert.equal(turned?.phase, "returning");
    assert.ok((turned?.arrivesAt ?? 0) > Date.now() - 1_000);

    await withUniverse((universe) => {
      const live = universe.fleets[fleetId];
      assert.equal(live?.phase, "returning");
      if (live) live.arrivesAt = Date.now() - 5;
    });

    const home = await app.request(
      `/api/state?playerId=${encodeURIComponent(joined.player.id)}`,
    );
    const homeView = (await home.json()) as PlayerView;
    assert.equal(home.status, 200);
    assert.equal(home.headers.get("X-Starhold-State-Tick"), "advanced");
    assert.equal(
      homeView.fleets.some((fleet) => fleet.id === fleetId),
      false,
    );
    await withUniverse((universe) => {
      assert.equal(universe.fleets[fleetId], undefined);
      const planet = universe.planets[joined.planet.id]!;
      assert.ok((planet.ships.scout ?? 0) >= 1);
      assert.ok(planet.resources.metal >= 40);
    });
  });

  it("routes validated Shop trades in both directions", async () => {
    const originalNow = Date.now;
    Date.now = () => 1_700_000_000_000;
    try {
      const app = createApp();
      const signup = await app.request("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "shop-trader@example.com", password: "hunter2xx" }),
      });
      assert.equal(signup.status, 200);
      const cookie = (signup.headers.get("set-cookie") ?? "").split(";")[0]!;
      const join = await app.request("/api/auth/join", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ name: "ShopTrader" }),
      });
      assert.equal(join.status, 200);
      const initial = (await join.json()) as PlayerView;
      const otherJoin = await app.request("/api/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "OtherShopTrader" }),
      });
      const other = (await otherJoin.json()) as PlayerView;
      await withUniverse((universe) => {
        universe.players[initial.player.id]!.starshards = 1500;
        universe.planets[initial.planet.id]!.resources = {
          metal: 100,
          crystal: 200,
          deuterium: 300,
        };
      });

      const unauthenticated = await app.request("/api/shop/trade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: initial.player.id, direction: "buy" }),
      });
      assert.equal(unauthenticated.status, 401);

      const forbidden = await app.request("/api/shop/trade", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ playerId: other.player.id, direction: "buy" }),
      });
      assert.equal(forbidden.status, 403);

      const bought = await app.request("/api/shop/trade", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          playerId: initial.player.id,
          planetId: initial.planet.id,
          direction: "buy",
        }),
      });
      assert.equal(bought.status, 200);
      const afterBuy = (await bought.json()) as PlayerView;
      assert.equal(afterBuy.starshards, 70);
      assert.deepEqual(afterBuy.planet.resources, {
        metal: 3100,
        crystal: 2200,
        deuterium: 1300,
      });

      const sold = await app.request("/api/shop/trade", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          playerId: initial.player.id,
          planetId: initial.planet.id,
          direction: "sell",
        }),
      });
      assert.equal(sold.status, 200);
      const afterSell = (await sold.json()) as PlayerView;
      assert.equal(afterSell.starshards, 1570);
      assert.deepEqual(afterSell.planet.resources, {
        metal: 100,
        crystal: 200,
        deuterium: 300,
      });

      const invalid = await app.request("/api/shop/trade", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          playerId: initial.player.id,
          planetId: initial.planet.id,
          direction: "exchange",
        }),
      });
      assert.equal(invalid.status, 400);
    } finally {
      Date.now = originalNow;
    }
  });
});

describe("B7-149 stateRevision queue heads", () => {
  it("B7-149 two quiet reads with running build, ship, and defense queues share a revision", () => {
    const now = 210_000_000;
    const universe = createUniverse("Quiet queues", 1);
    const { player, planet } = joinUniverse(universe, "Quiet", now);
    const body = universe.planets[planet.id]!;
    body.buildings.shipyard = 8;
    body.resources = { metal: 9_000_000, crystal: 9_000_000, deuterium: 9_000_000 };
    body.lastTickAt = now;
    assert.equal(queueBuildingUpgrade(universe, player.id, "metalMine", now).ok, true);
    assert.equal(queueShipBuild(universe, player.id, "scout", 2, now).ok, true);
    assert.equal(queueDefenseBuild(universe, player.id, "needleTurret", 3, now).ok, true);
    const read = () =>
      playerView(universe, player.id, now, undefined, undefined, { skipUniverseTick: true });
    read();
    const first = read();
    const second = read();
    const owned = first.ownedPlanets.find((row) => row.id === planet.id)!;
    assert.equal(typeof owned.buildQueueHead?.completesAt, "number");
    assert.equal(typeof owned.shipQueueHead?.completesAt, "number");
    assert.equal(typeof owned.defenseQueueHead?.completesAt, "number");
    assert.equal(stateRevision(first), stateRevision(second));
    universe.planets[planet.id]!.buildQueue[0]!.buildingId = "crystalMine";
    const changed = read();
    assert.notEqual(stateRevision(changed), stateRevision(first));
    assert.equal(changed.ownedPlanets.find((row) => row.id === planet.id)!.buildQueueHead?.buildingId, "crystalMine");
  });
});
