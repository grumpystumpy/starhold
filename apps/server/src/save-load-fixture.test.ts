import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { DEFENSE_ORDER, SHIP_ORDER, UNIVERSE_SCHEMA_VERSION, onboardingViewFor, playerView } from "@starhold/game";
import { fileURLToPath } from "node:url";
import { resetMemoryUniverse, withUniverseRead } from "./store.js";
import { runWithScope } from "./request-context.js";
import type { KvStore } from "./kv.js";

describe("catalog-complete old save fixture", () => {
  it("loads through the store path and preserves every catalog count", async () => {
    const path = fileURLToPath(new URL("./fixtures/catalog-complete-save.json", import.meta.url));
    const fixture = JSON.parse(readFileSync(path, "utf8")) as {
      universe: { id: string; schemaVersion: number; planets: Record<string, { defenses: Record<string, number> }>; fleets: Record<string, { ships: Record<string, number> }> };
      planetId: string;
    };
    const planet = fixture.universe.planets[fixture.planetId];
    const fleet = fixture.universe.fleets["fixture-fleet"];
    assert.ok(planet, "fixture planet exists");
    assert.ok(fleet, "fixture fleet exists");
    for (const id of SHIP_ORDER) {
      if (id === "fastCargo" || id === "bulkCargo") continue;
      assert.ok(Object.hasOwn(fleet.ships, id), `fixture missing fleet ship ${id}`);
    }
    for (const id of DEFENSE_ORDER) {
      if (id === "prismLaser") {
        assert.ok(!Object.hasOwn(planet.defenses, id), "raw fixture unexpectedly has prismLaser");
      } else {
        assert.ok(Object.hasOwn(planet.defenses, id), `fixture missing defense ${id}`);
      }
    }

    const key = `starhold:universe:v${UNIVERSE_SCHEMA_VERSION}`;
    const values = new Map<string, unknown>([[key, fixture.universe], [`${key}:ver`, "fixture-v1"]]);
    const store: KvStore = {
      async get<T>(requested: string) { return (values.get(requested) as T | undefined) ?? null; },
      async set() { return "OK"; },
      async del() {},
    };
    resetMemoryUniverse();
    try {
      const counts = await runWithScope(
        { kv: store, mode: "upstash", method: "GET", cpuMs: 0 },
        () => withUniverseRead((universe) => {
          const loaded = universe.planets[fixture.planetId];
          return {
            ships: Object.fromEntries(SHIP_ORDER.map((id) => [id, universe.fleets["fixture-fleet"]?.ships[id] ?? 0])),
            defenses: Object.fromEntries(DEFENSE_ORDER.map((id) => [id, loaded.defenses[id]])),
          };
        }),
      );
      for (const id of SHIP_ORDER) {
        const expected = id === "fastCargo" || id === "bulkCargo" ? 0 : fleet.ships[id];
        assert.equal(counts.ships[id], expected, `fleet ship ${id} count preserved`);
      }
      for (const id of DEFENSE_ORDER) {
        if (id === "prismLaser") assert.equal(counts.defenses[id], 0, "missing prismLaser defaults to zero");
        else assert.equal(counts.defenses[id], fixture.universe.planets[fixture.planetId].defenses[id], `defense ${id} count preserved`);
      }
    } finally {
      resetMemoryUniverse();
    }
  });

  it("loads an old alliance with no pendingRequests and keeps the empire", async () => {
    const path = fileURLToPath(new URL("./fixtures/catalog-complete-save.json", import.meta.url));
    const fixture = JSON.parse(readFileSync(path, "utf8")) as {
      universe: {
        id: string;
        players: Record<string, {
          id: string;
          research: unknown;
          officers?: unknown;
          skillsUnlocked?: unknown;
          starshards?: number;
          allianceId?: string | null;
        }>;
        planets: Record<string, { id: string; defenses: Record<string, number> }>;
        fleets: Record<string, { ships: Record<string, number> }>;
        alliances?: Record<string, unknown>;
      };
      planetId: string;
    };
    const universe = structuredClone(fixture.universe);
    const player = Object.values(universe.players)[0]!;
    const research = player.research as Record<string, number>;
    research.weaponsTech = 4;
    player.starshards = 11;
    const before = {
      planetIds: Object.keys(universe.planets).sort(),
      ships: { ...universe.fleets["fixture-fleet"]!.ships },
      defenses: { ...universe.planets[fixture.planetId]!.defenses },
      research: structuredClone(player.research),
      officers: structuredClone(player.officers ?? []),
      skills: structuredClone(player.skillsUnlocked ?? []),
      starshards: player.starshards ?? 0,
    };
    universe.alliances = {
      ally_old: {
        id: "ally_old",
        name: "Old Guard",
        tag: "OLD",
        joinMode: "open",
        createdAt: 1,
        founderPlayerId: player.id,
        members: {
          [player.id]: { playerId: player.id, role: "founder", joinedAt: 1 },
        },
      },
    };
    player.allianceId = "ally_old";

    const key = `starhold:universe:v${UNIVERSE_SCHEMA_VERSION}`;
    const values = new Map<string, unknown>([[key, universe], [`${key}:ver`, "fixture-ally"]]);
    const store: KvStore = {
      async get<T>(requested: string) { return (values.get(requested) as T | undefined) ?? null; },
      async set() { return "OK"; },
      async del() {},
    };
    resetMemoryUniverse();
    try {
      const loaded = await runWithScope(
        { kv: store, mode: "upstash", method: "GET", cpuMs: 0 },
        () => withUniverseRead((live) => {
          const view = playerView(live, player.id);
          const home = live.planets[fixture.planetId];
          return {
            planetIds: Object.keys(live.planets).sort(),
            ships: { ...live.fleets["fixture-fleet"]!.ships },
            defenses: { ...home.defenses },
            research: view.player.research,
            officers: view.player.officers ?? [],
            skills: view.player.skillsUnlocked ?? [],
            starshards: view.player.starshards ?? 0,
            allianceId: view.player.allianceId,
            tag: view.alliance?.tag ?? null,
            role: view.alliance?.myRole ?? null,
          };
        }),
      );
      assert.ok(loaded.planetIds.length >= before.planetIds.length);
      for (const id of before.planetIds) {
        assert.ok(loaded.planetIds.includes(id), `lost planet ${id}`);
      }
      for (const id of SHIP_ORDER) {
        assert.equal(loaded.ships[id] ?? 0, before.ships[id] ?? 0, `ship ${id}`);
      }
      for (const id of DEFENSE_ORDER) {
        assert.equal(loaded.defenses[id] ?? 0, before.defenses[id] ?? 0, `defense ${id}`);
      }
      const beforeResearch = before.research as Record<string, number>;
      const loadedResearch = loaded.research as Record<string, number>;
      for (const [id, level] of Object.entries(beforeResearch)) {
        assert.equal(loadedResearch[id], level, `lost research ${id}`);
      }
      assert.ok(
        Object.keys(loadedResearch).length >= Object.keys(beforeResearch).length,
        "research catalog shrank",
      );
      assert.deepEqual(loaded.officers, before.officers);
      assert.deepEqual(loaded.skills, before.skills);
      // Retro achievements pay once for research already on the save and the alliance attached above.
      assert.equal(loaded.starshards, before.starshards + 10 + 10);
      assert.equal(loaded.allianceId, "ally_old");
      assert.equal(loaded.tag, "OLD");
      assert.equal(loaded.role, "founder");
    } finally {
      resetMemoryUniverse();
    }
  });

  it("loads a save with no onboarding field and keeps the empire", async () => {
    const path = fileURLToPath(new URL("./fixtures/catalog-complete-save.json", import.meta.url));
    const fixture = JSON.parse(readFileSync(path, "utf8")) as {
      universe: {
        id: string;
        players: Record<string, {
          id: string;
          research: Record<string, number>;
          researchQueue?: unknown;
          officers?: unknown;
          skillsUnlocked?: unknown;
          starshards?: number;
          onboarding?: unknown;
        }>;
        planets: Record<string, {
          id: string;
          resources: { metal: number; crystal: number; deuterium: number };
          defenses: Record<string, number>;
          ships: Record<string, number>;
          buildQueue: unknown;
          shipQueue: unknown;
          defenseQueue: unknown;
        }>;
        fleets: Record<string, { ships: Record<string, number> }>;
        alliances?: Record<string, unknown>;
      };
      planetId: string;
    };
    const universe = structuredClone(fixture.universe);
    const player = Object.values(universe.players)[0]!;
    assert.equal(player.onboarding, undefined);
    const home = universe.planets[fixture.planetId]!;
    const before = {
      planetIds: Object.keys(universe.planets).sort(),
      resources: { ...home.resources },
      buildQueue: structuredClone(home.buildQueue),
      shipQueue: structuredClone(home.shipQueue),
      defenseQueue: structuredClone(home.defenseQueue),
      researchQueue: structuredClone(player.researchQueue ?? []),
      ships: { ...home.ships },
      fleetShips: { ...universe.fleets["fixture-fleet"]!.ships },
      defenses: { ...home.defenses },
      research: structuredClone(player.research),
      officers: structuredClone(player.officers ?? []),
      skills: structuredClone(player.skillsUnlocked ?? []),
      starshards: player.starshards ?? 0,
      alliances: structuredClone(universe.alliances ?? {}),
    };

    const key = `starhold:universe:v${UNIVERSE_SCHEMA_VERSION}`;
    const values = new Map<string, unknown>([[key, universe], [`${key}:ver`, "fixture-onboarding"]]);
    const store: KvStore = {
      async get<T>(requested: string) { return (values.get(requested) as T | undefined) ?? null; },
      async set() { return "OK"; },
      async del() {},
    };
    resetMemoryUniverse();
    try {
      const loaded = await runWithScope(
        { kv: store, mode: "upstash", method: "GET", cpuMs: 0 },
        () => withUniverseRead((live) => {
          const livePlayer = live.players[player.id]!;
          const liveHome = live.planets[fixture.planetId]!;
          const checklist = onboardingViewFor(live, livePlayer);
          return {
            planetIds: Object.keys(live.planets).sort(),
            resources: { ...liveHome.resources },
            buildQueue: liveHome.buildQueue,
            shipQueue: liveHome.shipQueue,
            defenseQueue: liveHome.defenseQueue,
            researchQueue: livePlayer.researchQueue ?? [],
            ships: { ...liveHome.ships },
            fleetShips: { ...live.fleets["fixture-fleet"]!.ships },
            defenses: { ...liveHome.defenses },
            research: { ...livePlayer.research },
            officers: livePlayer.officers ?? [],
            skills: livePlayer.skillsUnlocked ?? [],
            starshards: livePlayer.starshards ?? 0,
            alliances: live.alliances ?? {},
            onboarding: livePlayer.onboarding,
            steps: checklist.steps.length,
          };
        }),
      );
      for (const id of before.planetIds) {
        assert.ok(loaded.planetIds.includes(id), `lost planet ${id}`);
      }
      assert.deepEqual(loaded.resources, before.resources);
      assert.deepEqual(loaded.buildQueue, before.buildQueue);
      assert.deepEqual(loaded.shipQueue, before.shipQueue);
      assert.deepEqual(loaded.defenseQueue, before.defenseQueue);
      assert.deepEqual(loaded.researchQueue, before.researchQueue);
      for (const id of SHIP_ORDER) {
        assert.equal(loaded.ships[id] ?? 0, before.ships[id] ?? 0, `planet ship ${id}`);
        assert.equal(loaded.fleetShips[id] ?? 0, before.fleetShips[id] ?? 0, `fleet ship ${id}`);
      }
      for (const id of DEFENSE_ORDER) {
        assert.equal(loaded.defenses[id] ?? 0, before.defenses[id] ?? 0, `defense ${id}`);
      }
      for (const [id, level] of Object.entries(before.research)) {
        assert.equal(loaded.research[id], level, `lost research ${id}`);
      }
      assert.deepEqual(loaded.officers, before.officers);
      assert.deepEqual(loaded.skills, before.skills);
      assert.equal(loaded.starshards, before.starshards);
      assert.deepEqual(loaded.alliances, before.alliances);
      assert.equal(loaded.onboarding, undefined);
      assert.equal(loaded.steps, 8);
    } finally {
      resetMemoryUniverse();
    }
  });

  it("B7-149 loads a pre-row save through the store and keeps queue progress", async () => {
    const path = fileURLToPath(new URL("./fixtures/pre-row-save.json", import.meta.url));
    const raw = JSON.parse(readFileSync(path, "utf8")) as {
      schemaVersion: number;
      planets: Record<string, { resources: { metal: number }; buildings: { metalMine?: number } }>;
    };
    assert.equal(raw.schemaVersion, 2);
    const key = `starhold:universe:v${UNIVERSE_SCHEMA_VERSION}`;
    const values = new Map<string, unknown>([[key, raw], [`${key}:ver`, "pre-row"]]);
    const store: KvStore = {
      async get<T>(requested: string) { return (values.get(requested) as T | undefined) ?? null; },
      async set() { return "OK"; },
      async del() {},
    };
    resetMemoryUniverse();
    try {
      const loaded = await runWithScope(
        { kv: store, mode: "upstash", method: "GET", cpuMs: 0 },
        () => withUniverseRead((universe) => {
          const planet = universe.planets.plnt_fixture_row!;
          const t = planet.lastTickAt;
          planet.shipQueue.push({
            id: "q_fixture_ship",
            kind: "ship",
            shipId: "scout",
            count: 2,
            enqueuedAt: t,
            workSeconds: 100,
            startedAt: t,
            completesAt: t + 100_000,
            unitSeconds: 50,
            paidCost: { metal: 440, crystal: 160, deuterium: 0 },
          });
          planet.defenseQueue.push({
            id: "q_fixture_def",
            kind: "defense",
            defenseId: "needleTurret",
            count: 4,
            enqueuedAt: t,
            workSeconds: 80,
            startedAt: t,
            completesAt: t + 80_000,
            unitSeconds: 20,
            paidCost: { metal: 800, crystal: 0, deuterium: 0 },
          });
          const view = playerView(universe, "plyr_fixture_row", t, undefined, undefined, {
            skipUniverseTick: true,
          });
          const owned = view.ownedPlanets.find((body) => body.id === "plnt_fixture_row");
          return {
            schema: universe.schemaVersion,
            metal: planet.resources.metal,
            mine: planet.buildings.metalMine,
            build: owned?.buildQueueHead,
            ship: owned?.shipQueueHead,
            defense: owned?.defenseQueueHead,
            shipAt: t + 100_000,
            defenseAt: t + 80_000,
          };
        }),
      );
      assert.equal(loaded.schema, UNIVERSE_SCHEMA_VERSION);
      assert.equal(loaded.metal, 123456);
      assert.equal(loaded.mine, 7);
      assert.equal(loaded.build?.buildingId, "metalMine");
      assert.equal(typeof loaded.build?.completesAt, "number");
      assert.equal(loaded.ship?.shipId, "scout");
      assert.equal(loaded.ship?.completesAt, loaded.shipAt);
      assert.equal(loaded.defense?.defenseId, "needleTurret");
      assert.equal(loaded.defense?.completesAt, loaded.defenseAt);
    } finally {
      resetMemoryUniverse();
    }
  });
});
