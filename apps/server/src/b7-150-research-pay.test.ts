import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  createUniverse,
  joinUniverse,
  type PlayerView,
  type UniverseState,
} from "@starhold/game";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import { createD1Store, type D1Like, type D1RunResult, type D1Stmt } from "./d1-store.js";
import { migrateAll } from "./row-store.js";
import { runWithScope } from "./request-context.js";
import {
  memoryUniverseForTests,
  resetMemoryUniverse,
  setUniverseFaultForTests,
} from "./store.js";

function sqliteD1(): { db: D1Like; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      expires_at INTEGER
    );
  `);
  const db: D1Like = {
    prepare(sql: string): D1Stmt {
      const bound: { values: unknown[] } = { values: [] };
      let stmt: ReturnType<DatabaseSync["prepare"]> | null = null;
      const compiled = () => {
        if (!stmt) stmt = raw.prepare(sql);
        return stmt;
      };
      const api: D1Stmt = {
        bind(...values: unknown[]) {
          bound.values = values;
          return api;
        },
        async first<T>() {
          const row = compiled().get(...(bound.values as never[])) as T | undefined;
          return row ?? null;
        },
        async all<T>() {
          const rows = compiled().all(...(bound.values as never[])) as T[];
          return { results: rows };
        },
        async run(): Promise<D1RunResult> {
          if (/^\s*SELECT\b/i.test(sql)) {
            return { results: compiled().all(...(bound.values as never[])) as unknown[] };
          }
          const result = compiled().run(...(bound.values as never[]));
          return { meta: { changes: Number(result.changes ?? 0) } };
        },
      };
      return api;
    },
    async batch(statements) {
      raw.exec("BEGIN");
      const results: D1RunResult[] = [];
      try {
        for (const statement of statements) results.push(await statement.run());
        raw.exec("COMMIT");
        return results;
      } catch (err) {
        raw.exec("ROLLBACK");
        throw err;
      }
    },
  };
  return { db, raw };
}

function countingD1(inner: D1Like): D1Like & { count(): number; reset(): void } {
  let n = 0;
  let inBatch = false;
  const hit = () => {
    if (!inBatch) n += 1;
  };
  return {
    count: () => n,
    reset() {
      n = 0;
    },
    prepare(sql: string): D1Stmt {
      const stmt = inner.prepare(sql);
      let bound: D1Stmt = stmt;
      const api: D1Stmt = {
        bind(...values: unknown[]) {
          bound = stmt.bind(...values);
          return api;
        },
        async first<T>() {
          hit();
          return bound.first<T>();
        },
        async all<T>() {
          hit();
          return bound.all<T>();
        },
        async run() {
          hit();
          return bound.run();
        },
      };
      return api;
    },
    async batch(statements) {
      inBatch = true;
      try {
        hit();
        return await inner.batch(statements);
      } finally {
        inBatch = false;
      }
    },
  };
}

async function join(app: ReturnType<typeof createApp>, name: string): Promise<PlayerView> {
  const response = await app.request("/api/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  assert.equal(response.status, 200);
  return (await response.json()) as PlayerView;
}

function postResearch(
  app: ReturnType<typeof createApp>,
  path: string,
  body: Record<string, unknown>,
) {
  return app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("B7-150 research routes", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    setUniverseFaultForTests(null);
  });

  it("B7-150 rejects a non-string planetId before withUniverse on both URLs", async () => {
    const app = createApp();
    setUniverseFaultForTests("busy");
    for (const path of ["/api/research", "/api/queue/research"]) {
      const response = await postResearch(app, path, {
        playerId: "plyr_missing",
        researchId: "energyTech",
        planetId: 12,
      });
      assert.equal(response.status, 400);
      const body = (await response.json()) as { error: string };
      assert.equal(body.error, "planetId must be a string.");
    }
  });

  it("B7-186 rejects a different payer and another player's world, and pays from the open colony on both URLs", async () => {
    const app = createApp();
    const owner = await join(app, "Payer");
    const other = await join(app, "Rival");
    const universe = memoryUniverseForTests();
    assert.ok(universe);
    const player = universe.players[owner.player.id]!;
    const home = universe.planets[player.activePlanetId]!;
    home.buildings.researchLab = 1;
    home.resources = { metal: 0, crystal: 50, deuterium: 500 };
    home.lastTickAt = Date.now();
    const colonyId = "col_b7150";
    const colony = structuredClone(home);
    colony.id = colonyId;
    colony.name = "Rich";
    colony.coords = { ...home.coords, slot: home.coords.slot === 15 ? 14 : home.coords.slot + 1 };
    colony.buildings = { ...home.buildings, researchLab: 8 };
    colony.resources = { metal: 5_000, crystal: 5_000, deuterium: 5_000 };
    colony.buildQueue = [];
    colony.shipQueue = [];
    colony.defenseQueue = [];
    colony.moonId = null;
    universe.planets[colonyId] = colony;
    player.planetIds.push(colonyId);

    for (const path of ["/api/research", "/api/queue/research"]) {
      const fresh = createApp();
      const again = await join(fresh, `Payer${path.length}`);
      const rival = await join(fresh, `Rival${path.length}`);
      const uni = memoryUniverseForTests()!;
      const who = uni.players[again.player.id]!;
      const open = uni.planets[who.activePlanetId]!;
      open.buildings.researchLab = 1;
      open.resources = { metal: 0, crystal: 50, deuterium: 500 };
      open.lastTickAt = Date.now();
      const id = `col_${path.length}`;
      const body = structuredClone(open);
      body.id = id;
      body.name = "Rich";
      body.coords = { ...open.coords, slot: open.coords.slot === 15 ? 14 : open.coords.slot + 1 };
      body.buildings = { ...open.buildings, researchLab: 8 };
      body.resources = { metal: 5_000, crystal: 5_000, deuterium: 5_000 };
      body.buildQueue = [];
      body.shipQueue = [];
      body.defenseQueue = [];
      body.moonId = null;
      uni.planets[id] = body;
      who.planetIds.push(id);
      const beforeCrystal = open.resources.crystal;
      const beforeActive = who.activePlanetId;

      const omitted = await postResearch(fresh, path, {
        playerId: who.id,
        researchId: "energyTech",
      });
      assert.equal(omitted.status, 400);
      const omittedBody = (await omitted.json()) as { error: string };
      assert.match(omittedBody.error, /Not enough resources/);
      assert.equal(who.researchQueue.length, 0);
      const afterMiss = open.resources.crystal;

      const foreign = await postResearch(fresh, path, {
        playerId: who.id,
        researchId: "energyTech",
        planetId: uni.players[rival.player.id]!.homePlanetId,
      });
      assert.equal(foreign.status, 400);
      const foreignBody = (await foreign.json()) as { error: string };
      assert.equal(foreignBody.error, "You do not own that planet.");
      assert.equal(who.researchQueue.length, 0);
      assert.equal(open.resources.crystal, afterMiss);

      // B7-186: a different payer is rejected; after switching to the colony, the colony pays.
      const colonyCrystal = uni.planets[id]!.resources.crystal;
      const mismatch = await postResearch(fresh, path, {
        playerId: who.id,
        researchId: "energyTech",
        planetId: id,
      });
      assert.equal(mismatch.status, 400);
      const mismatchBody = (await mismatch.json()) as { error: string };
      assert.equal(
        mismatchBody.error,
        "Research pays from the active planet. Select the planet before starting research.",
      );
      assert.equal(who.researchQueue.length, 0);
      assert.equal(uni.planets[id]!.resources.crystal, colonyCrystal);
      assert.equal(who.activePlanetId, beforeActive);

      const switched = await fresh.request("/api/select-planet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: who.id, planetId: id }),
      });
      assert.equal(switched.status, 200);
      const paid = await postResearch(fresh, path, {
        playerId: who.id,
        researchId: "energyTech",
        planetId: id,
      });
      assert.equal(paid.status, 200);
      const view = (await paid.json()) as PlayerView;
      assert.equal(view.player.activePlanetId, id);
      assert.equal(view.player.researchQueue[0]?.paidFromPlanetId, id);
      assert.ok((view.ownedPlanets.find((planet) => planet.id === id)?.resources.crystal ?? 0) < 5_000);
      const openCrystal = view.ownedPlanets.find((planet) => planet.id === open.id)?.resources.crystal ?? 0;
      assert.ok(openCrystal >= beforeCrystal);
      assert.ok(openCrystal < beforeCrystal + 1);
      assert.equal(other.player.id.length > 0, true);
      assert.equal(owner.player.id.length > 0, true);
    }
  });

  it("B7-150 a planetId request uses the same number of D1 statements as one without", async () => {
    async function count(planetId?: string): Promise<number> {
      const now = 1_700_000_000_000;
      const universe = createUniverse("B7-150 d1", 1, 1, { lazySeed: true });
      if (universe.seedCursor) universe.seedCursor.done = true;
      const player = joinUniverse(universe, "Counter", now).player;
      const home = universe.planets[player.activePlanetId]!;
      home.buildings.researchLab = 4;
      home.resources = { metal: 50_000, crystal: 50_000, deuterium: 50_000 };
      home.lastTickAt = now;
      const { db } = sqliteD1();
      await migrateAll(db, universe as UniverseState);
      const counted = countingD1(db);
      const store = createD1Store(db);
      const app = createApp();
      counted.reset();
      const response = await runWithScope(
        { kv: store, db: counted, mode: "d1", method: "POST", cpuMs: 0 },
        () =>
          app.request("/api/research", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              playerId: player.id,
              researchId: "computerTech",
              ...(planetId ? { planetId: player.homePlanetId } : {}),
            }),
          }),
      );
      assert.equal(response.status, 200);
      return counted.count();
    }
    const withoutId = await count();
    const withId = await count("use-home");
    console.log("B7-150 D1 statements", JSON.stringify({ withoutId, withId }));
    assert.equal(withId, withoutId);
    const aliasWithout = withoutId;
    async function countAlias(path: string, planetId?: string): Promise<number> {
      const now = 1_700_000_000_000;
      const universe = createUniverse("B7-150 d1 alias", 1, 1, { lazySeed: true });
      if (universe.seedCursor) universe.seedCursor.done = true;
      const player = joinUniverse(universe, "Alias", now).player;
      const home = universe.planets[player.activePlanetId]!;
      home.buildings.researchLab = 4;
      home.resources = { metal: 50_000, crystal: 50_000, deuterium: 50_000 };
      home.lastTickAt = now;
      const { db } = sqliteD1();
      await migrateAll(db, universe);
      const counted = countingD1(db);
      const app = createApp();
      counted.reset();
      const response = await runWithScope(
        { kv: createD1Store(db), db: counted, mode: "d1", method: "POST", cpuMs: 0 },
        () =>
          app.request(path, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              playerId: player.id,
              researchId: "computerTech",
              ...(planetId ? { planetId: player.homePlanetId } : {}),
            }),
          }),
      );
      assert.equal(response.status, 200, path);
      return counted.count();
    }
    const aliasPlain = await countAlias("/api/queue/research");
    const aliasPaid = await countAlias("/api/queue/research", "home-id-ignored-if-not-owned");
    console.log(
      "B7-150 D1 statements alias",
      JSON.stringify({ aliasPlain, aliasPaid, research: aliasWithout }),
    );
    assert.equal(aliasPaid, aliasPlain);
  });
});

describe("B7-186 research pays from the planet it is started on", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    setUniverseFaultForTests(null);
  });

  it("B7-186 starting research while a colony is open debits that colony only", async () => {
    for (const path of ["/api/research", "/api/queue/research"]) {
      const app = createApp();
      const owner = await join(app, "Colony" + path.length);
      const uni = memoryUniverseForTests()!;
      const who = uni.players[owner.player.id]!;
      const home = uni.planets[who.homePlanetId]!;
      home.buildings.researchLab = 4;
      home.resources = { metal: 50_000, crystal: 50_000, deuterium: 50_000 };
      home.lastTickAt = Date.now();
      const id = "col_b7186_" + path.length;
      const colony = structuredClone(home);
      colony.id = id;
      colony.name = "Colony";
      colony.coords = { ...home.coords, slot: home.coords.slot === 15 ? 14 : home.coords.slot + 1 };
      colony.resources = { metal: 50_000, crystal: 50_000, deuterium: 50_000 };
      colony.buildQueue = [];
      colony.shipQueue = [];
      colony.defenseQueue = [];
      colony.moonId = null;
      uni.planets[id] = colony;
      who.planetIds.push(id);
      who.activePlanetId = id;

      const started = await postResearch(app, path, { playerId: who.id, researchId: "energyTech" });
      assert.equal(started.status, 200, path);
      const view = (await started.json()) as PlayerView;
      assert.equal(view.player.researchQueue[0]?.paidFromPlanetId, id, path);
      const paid = view.player.researchQueue[0]!.paidCost!;
      assert.ok(paid.crystal > 0);
      const colonyAfter = uni.planets[id]!.resources;
      const homeAfter = uni.planets[home.id]!.resources;
      assert.ok(Math.abs(colonyAfter.crystal - (50_000 - paid.crystal)) < 1, path);
      assert.ok(Math.abs(colonyAfter.deuterium - (50_000 - paid.deuterium)) < 1, path);
      assert.ok(homeAfter.crystal >= 50_000 && homeAfter.crystal < 50_001, path);
      assert.ok(homeAfter.deuterium >= 50_000 && homeAfter.deuterium < 50_001, path);
    }
  });
});
