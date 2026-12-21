import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import {
  activePirateBases,
  advanceUniverse,
  applyNpcRaidOnNpc,
  applyNpcRaidOnPlanet,
  claimDailyLogin,
  createAlienBase,
  createPirateBase,
  categoryHighscoreBoards,
  createUniverse,
  emptyCategoryHighscores,
  empirePoints,
  type CategoryHighscores,
  graduateNewbieProtection,
  HIGHSCORE_RANK_HISTORY_DAYS,
  joinUniverse,
  maintenanceTickBudget,
  MAINTENANCE_TICK_FLEET_BUDGET,
  MAINTENANCE_INTERVAL_MS,
  launchFleet,
  migrateOrResetUniverse,
  MAP_GALAXIES,
  MAP_SLOTS,
  MAP_SYSTEMS,
  NEWBIE_PROTECTION_POINTS,
  PIRATE_BASES_PER_GALAXY,
  PIRATE_TARGET_BASE_COUNT,
  pickRaidTarget,
  abandonColony,
  playerView,
  queueBuildingUpgrade,
  queueResearch,
  queueShipBuild,
  resolvePirateRaidArrival,
  tickPirates,
  utcHighscoreDay,
  workersTickBudget,
  npcJobBudget,
  UNIVERSE_SCHEMA_VERSION,
  emptyDefenses,
  emptyFleetShips,
  type CombatReport,
  type FleetMission,
  type PirateBase,
  type PlanetState,
  type UniverseState,
} from "@starhold/game";
import { continueUniverseSeed } from "../../../packages/game/src/world-seed.ts";
import { hashPbkdf2 } from "./password.js";
import { createD1Store, type D1Like, type D1RunResult, type D1Stmt } from "./d1-store.js";
import type { KvStore } from "./kv.js";
import { runWithScope, setServerErrorReporter } from "./request-context.js";
import {
  HIGHSCORE_TTL_MS,
  highscoreCacheExpired,
  loadWorkingSet,
  NPC_PLAYER_PAGE,
  migrateAll,
  migrateChunk,
  migrationDone,
  ORPHAN_PIRATE_RAID_LIMIT,
  disbandOrphanPirateRaids,
  capOverduePirateRaids,
  readHighscoreMeta,
  readCombatReportByShareCode,
  rollbackRowsToLegacy,
  ensureRowTables,
  ROW_LOCK_MS,
  SaveKilledError,
  setMigrationClockForTests,
  setSaveAbortForTests,
} from "./row-store.js";
import { resetMemoryUniverse, setUniverseFaultForTests, withUniverse, withUniverseRead } from "./store.js";
import { createApp } from "./app.js";

function parseWorldShell(doc: string): UniverseState {
  if (doc.startsWith("SH2\n")) {
    const payload = doc.slice("SH2\n".length);
    const nl = payload.indexOf("\n");
    const len = Number(payload.slice(0, nl));
    const shell = payload.slice(nl + 1, nl + 1 + len);
    const parsed = JSON.parse(shell) as UniverseState;
    parsed.pirateBases = parsed.pirateBases ?? {};
    parsed.alienBases = parsed.alienBases ?? {};
    return parsed;
  }
  return JSON.parse(doc) as UniverseState;
}

// p75 of the read-shaped reference on the machine where the old tight JSON
// loop measured 2.66 ms. This sandbox measured that loop at 3.65 ms and this
// workload's p75 at 10.33 ms, so the box baseline is 10.33 * 2.66 / 3.65.
const REFERENCE_MS_ON_BOX = 7.53;
const REFERENCE_PASSES = 16;

function readShapedReference(): { galaxy: string; players: string[]; planets: string[]; reports: string[]; fleets: string[] } {
  const bases: Record<string, unknown> = {};
  for (let index = 0; index < 75; index += 1) {
    const id = `pir:1:${String(index).padStart(2, "0")}:15`;
    bases[id] = {
      id,
      name: `Raid ${index}`,
      level: 4,
      coords: { galaxy: 1, system: index + 1, slot: 15 },
      ships: { scout: 8, fighter: 4, cruiser: 1, bomber: 0 },
      defenses: { laserBattery: 6, ionCannon: 2, gaussCannon: 0 },
      resources: { metal: 12_000, crystal: 8_000, deuterium: 4_000 },
      lastGrewAt: 1_700_000_000_000,
      nextRaidAt: Number.MAX_SAFE_INTEGER,
      destroyedAt: null,
    };
  }
  const planet = JSON.stringify({
    id: "plnt-ref",
    ownerPlayerId: "plyr-ref",
    name: "Home",
    coords: { galaxy: 1, system: 4, slot: 8 },
    resources: { metal: 5_000, crystal: 5_000, deuterium: 5_000 },
    buildings: {
      metalMine: 10, crystalMine: 8, deuteriumSynth: 6, solarPlant: 12,
      roboticsFactory: 4, shipyard: 4, researchLab: 6,
    },
    ships: { scout: 40, fighter: 20, cruiser: 4, hauler: 8 },
    defenses: { rocketLauncher: 10, laserBattery: 40, ionCannon: 8 },
    lastTickAt: 1_700_000_000_000,
  });
  const player = JSON.stringify({
    id: "plyr-ref",
    name: "Big0",
    research: { energyTech: 6, computerTech: 8, weaponsTech: 5, shieldingTech: 4, armourTech: 4 },
    planetIds: ["a", "b", "c", "d", "e", "f", "g"],
    eventLog: Array.from({ length: 120 }, (_, index) => ({
      id: `ev-${index}`,
      kind: "raidAlert",
      createdAt: 1_700_000_000_000 + index,
      title: "Alert",
      body: "Kept",
    })),
  });
  const summary = "x".repeat(2400);
  const report = JSON.stringify({
    id: "rpt-ref",
    at: 1_700_000_000_000,
    summary,
    attackerBefore: { scout: 1 },
    defenderBefore: { scout: 1 },
    loot: { metal: 0, crystal: 0, deuterium: 0 },
    debrisCreated: { metal: 0, crystal: 0 },
    outcome: "defender_win",
  });
  return {
    galaxy: JSON.stringify(bases),
    players: Array.from({ length: 5 }, () => player),
    planets: Array.from({ length: 7 }, () => planet),
    reports: Array.from({ length: 12 }, () => report),
    fleets: Array.from({ length: 24 }, (_, index) => JSON.stringify({
      id: `flt-${index}`,
      ownerPlayerId: index < 4 ? "plyr-ref" : "npc_pirates",
      ships: { scout: 1 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      targetCoords: { galaxy: 1, system: 4, slot: 8 },
      arrivesAt: index + 1,
      phase: "outbound",
      mission: "raid",
    })),
  };
}

const REFERENCE_DOCS = readShapedReference();
let referenceGuard = 0;

function fingerprintReplacer(key: string, value: unknown): unknown {
  if (key === "resources" || key === "lastTickAt" || key === "eventLog") return undefined;
  if (key === "swarmProduce" && value == null) return undefined;
  return value;
}

function referenceCpuWork(): number {
  let checksum = 0;
  for (let pass = 0; pass < REFERENCE_PASSES; pass += 1) {
    const bases = JSON.parse(REFERENCE_DOCS.galaxy) as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const id of Object.keys(bases).sort()) sorted[id] = bases[id];
    checksum += JSON.stringify(sorted).length;
    for (const doc of REFERENCE_DOCS.players) {
      checksum += JSON.stringify(JSON.parse(doc), fingerprintReplacer).length;
    }
    for (const doc of REFERENCE_DOCS.planets) {
      const planet = JSON.parse(doc) as {
        resources: { metal: number };
        buildings: { metalMine: number };
        lastTickAt: number;
      };
      planet.resources.metal += planet.buildings.metalMine * 30;
      planet.lastTickAt += 1_000;
      checksum += JSON.stringify(planet, fingerprintReplacer).length;
    }
    const fleets = REFERENCE_DOCS.fleets.map((doc) => JSON.parse(doc) as { arrivesAt: number });
    fleets.sort((a, b) => a.arrivesAt - b.arrivesAt);
    const reports = REFERENCE_DOCS.reports.map((doc) => JSON.parse(doc) as { at: number; summary: string });
    reports.sort((a, b) => b.at - a.at);
    checksum += fleets.length + reports.length + reports[0]!.summary.length;
  }
  return checksum;
}

function referenceSampleMs(): number {
  const start = performance.now();
  referenceGuard += referenceCpuWork();
  return performance.now() - start;
}

function normalizeCpuMs(rawMs: number, speedFactor: number): number {
  return Number((rawMs / Math.max(1, speedFactor)).toFixed(2));
}

function assertCpuBudgets(metrics: { read: { median: number; p95: number }; write: { median: number; p95: number } }): void {
  assert.ok(metrics.read.median <= 6, `read median ${metrics.read.median}`);
  assert.ok(metrics.read.p95 <= 10, `read p95 ${metrics.read.p95}`);
  assert.ok(metrics.write.median <= 8, `write median ${metrics.write.median}`);
  assert.ok(metrics.write.p95 <= 10, `write p95 ${metrics.write.p95}`);
}

function sqliteD1(): { db: D1Like; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  let batchTail = Promise.resolve();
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
      const previous = batchTail;
      let release!: () => void;
      batchTail = new Promise<void>((resolve) => (release = resolve));
      await previous;
      raw.exec("BEGIN");
      const results: D1RunResult[] = [];
      try {
        for (const statement of statements) results.push(await statement.run());
        raw.exec("COMMIT");
        return results;
      } catch (err) {
        raw.exec("ROLLBACK");
        throw err;
      } finally {
        release();
      }
    },
  };
  return { db, raw };
}

function subrequestD1(inner: D1Like, limit = 50): D1Like & { count(): number; reset(): number } {
  let n = 0;
  let inBatch = false;
  const hit = () => {
    if (inBatch) return;
    n += 1;
    if (n > limit) throw new Error("D1 query limit");
  };
  return {
    count: () => n,
    reset() {
      const value = n;
      n = 0;
      return value;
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
      hit();
      inBatch = true;
      try {
        return await inner.batch(statements);
      } finally {
        inBatch = false;
      }
    },
  };
}

function bindLimitD1(inner: D1Like): D1Like & { maxBinds(): number } {
  let max = 0;
  return {
    maxBinds: () => max,
    prepare(sql: string): D1Stmt {
      const stmt = inner.prepare(sql);
      let bound: D1Stmt = stmt;
      const api: D1Stmt = {
        bind(...values: unknown[]) {
          max = Math.max(max, values.length);
          if (values.length > 100) throw new Error("D1_ERROR: too many SQL variables");
          bound = stmt.bind(...values);
          return api;
        },
        async first<T>() {
          return bound.first<T>();
        },
        async all<T>() {
          return bound.all<T>();
        },
        async run() {
          return bound.run();
        },
      };
      return api;
    },
    async batch(statements) {
      return inner.batch(statements);
    },
  };
}

function progress(universe: UniverseState) {
  return Object.values(universe.players)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((player) => ({
      id: player.id,
      name: player.name,
      starshards: player.starshards ?? 0,
      research: player.research,
      events: (player.eventLog ?? []).map((event) => event.id),
      planets: player.planetIds.map((id) => {
        const planet = universe.planets[id];
        return {
          id,
          kind: planet?.kind ?? "planet",
          buildings: planet?.buildings,
          resources: planet?.resources,
          owner: planet?.ownerPlayerId,
        };
      }),
      fleets: Object.values(universe.fleets ?? {})
        .filter((fleet) => fleet.ownerPlayerId === player.id)
        .map((fleet) => ({
          id: fleet.id,
          mission: fleet.mission,
          phase: fleet.phase,
          arrivesAt: fleet.arrivesAt,
        })),
    }));
}

function fixture(): UniverseState {
  const now = 1_700_000_000_000;
  const universe = createUniverse("Alpha Drift", 8, 8, { lazySeed: true });
  if (universe.seedCursor) universe.seedCursor.done = true;
  const alpha = joinUniverse(universe, "OldHand", now).player;
  const bravo = joinUniverse(universe, "Other", now + 1).player;
  alpha.starshards = 42;
  alpha.research = { ...alpha.research, energyTech: 3 };
  alpha.eventLog = [
    {
      id: "note-1",
      kind: "raidAlert",
      createdAt: now,
      readAt: null,
      title: "Contact",
      body: "Kept",
    },
  ];
  const home = universe.planets[alpha.homePlanetId]!;
  home.buildings = { ...home.buildings, metalMine: 4 };
  home.resources = { ...home.resources, metal: 4321 };
  const moon: PlanetState = {
    ...home,
    id: "moon-old",
    name: "Luna",
    kind: "moon",
    parentPlanetId: home.id,
    moonId: null,
    ownerPlayerId: alpha.id,
    buildings: { ...home.buildings, metalMine: 0, sensorArray: 1 },
    resources: { metal: 10, crystal: 20, deuterium: 30 },
  };
  home.moonId = moon.id;
  universe.planets[moon.id] = moon;
  alpha.planetIds = [...alpha.planetIds, moon.id];
  const target = universe.planets[bravo.homePlanetId]!;
  const fleet: FleetMission = {
    id: "fleet-old",
    ownerPlayerId: alpha.id,
    originPlanetId: home.id,
    targetPlanetId: target.id,
    targetPlayerId: bravo.id,
    targetCoords: target.coords,
    mission: "raid",
    ships: { scout: 1 },
    cargo: { metal: 5, crystal: 0, deuterium: 0 },
    departedAt: now,
    arrivesAt: Date.now() + 86_400_000,
    phase: "outbound",
    reportId: "rep-old",
  };
  universe.fleets[fleet.id] = fleet;
  universe.reports[fleet.reportId] = {
    id: "rep-old",
    attackerPlayerId: alpha.id,
    defenderPlayerId: bravo.id,
    at: now,
  } as CombatReport;
  universe.planets["far-mini"] = {
    ...home,
    id: "far-mini",
    name: "Far",
    ownerPlayerId: "",
    kind: "planet",
    coords: { galaxy: 2, system: 9, slot: 4 },
    moonId: null,
    parentPlanetId: null,
  };
  return universe;
}

function largeBindFixture(): { universe: UniverseState; playerIds: string[]; planetIds: string[] } {
  const now = Date.now();
  const universe = createUniverse("Alpha Drift", 8, 8, { lazySeed: true });
  if (universe.seedCursor) universe.seedCursor.done = true;
  const players = Array.from({ length: 110 }, (_, index) =>
    joinUniverse(universe, `BindPilot${index}`, now + index).player,
  );
  players[0]!.eventLog = [{
    id: "bind-event",
    kind: "raidAlert",
    createdAt: now,
    readAt: null,
    title: "Contact",
    body: "Chunk boundary",
  }];
  const planetIds = players.map((player) => player.homePlanetId);
  for (let index = 0; index < players.length; index += 1) {
    const owner = players[index]!;
    const target = players[(index + 1) % players.length]!;
    const originPlanet = universe.planets[owner.homePlanetId]!;
    const targetPlanet = universe.planets[target.homePlanetId]!;
    universe.fleets[`bind-fleet-${index}`] = {
      id: `bind-fleet-${index}`,
      ownerPlayerId: owner.id,
      originPlanetId: originPlanet.id,
      targetPlanetId: targetPlanet.id,
      targetPlayerId: target.id,
      targetCoords: targetPlanet.coords,
      mission: "raid",
      ships: emptyFleetShips(),
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: now - 60_000,
      arrivesAt: now - 1_000,
      phase: "outbound",
      reportId: null,
    };
    universe.reports[`bind-report-${index}`] = {
      id: `bind-report-${index}`,
      attackerPlayerId: owner.id,
      defenderPlayerId: target.id,
      at: now - 1_000,
    } as CombatReport;
  }
  return { universe, playerIds: players.map((player) => player.id), planetIds };
}

describe("row save migration", () => {
  it("chunks auth/me-style due-fleet reads without changing loaded rows", async () => {
    resetMemoryUniverse();
    const { universe, playerIds, planetIds } = largeBindFixture();
    const plain = sqliteD1();
    const limited = sqliteD1();
    await migrateAll(plain.db, universe);
    await migrateAll(limited.db, universe);
    for (const raw of [plain.raw, limited.raw]) {
      raw.prepare("UPDATE save_messages SET defender_id = ? WHERE id = ?")
        .run(playerIds[playerIds.length - 1], `${playerIds[0]}:bind-event`);
    }
    const limitedDb = bindLimitD1(limited.db);
    const snapshot = (db: D1Like) => {
      const store = createD1Store(db);
      return runWithScope(
        { kv: store, db, mode: "d1", method: "GET", cpuMs: 0 },
        () =>
          withUniverseRead(
            (loaded) =>
              structuredClone({
                players: loaded.players,
                planets: loaded.planets,
                fleets: loaded.fleets,
                reports: loaded.reports,
                spyReports: loaded.spyReports,
                expeditionReports: loaded.expeditionReports,
              }),
            { playerIds },
          ),
      );
    };
    try {
      const expected = await snapshot(plain.db);
      resetMemoryUniverse();
      const actual = await snapshot(limitedDb);
      assert.deepEqual(actual, expected);
      assert.equal(Object.keys(actual.players).length, 110);
      assert.equal(Object.keys(actual.fleets).length, 110);
      assert.equal(Object.keys(actual.planets).length >= planetIds.length, true);
      assert.equal(Object.keys(actual.reports).length, 110);
      assert.ok(limitedDb.maxBinds() <= 100);
    } finally {
      resetMemoryUniverse();
    }
  });

  it("chunks /api/state working-set reads without changing loaded rows", async () => {
    resetMemoryUniverse();
    const { universe, playerIds, planetIds } = largeBindFixture();
    const requestedPlanetIds = [...planetIds, "missing-bind-planet"];
    const work = { playerIds, planetIds: requestedPlanetIds };
    const plain = sqliteD1();
    const limited = sqliteD1();
    await migrateAll(plain.db, universe);
    await migrateAll(limited.db, universe);
    for (const raw of [plain.raw, limited.raw]) {
      raw.prepare("UPDATE save_messages SET defender_id = ? WHERE id = ?")
        .run(playerIds[playerIds.length - 1], `${playerIds[0]}:bind-event`);
    }
    const limitedDb = bindLimitD1(limited.db);
    try {
      const expected = await loadWorkingSet(plain.db, work);
      const actual = await loadWorkingSet(limitedDb, work);
      assert.deepEqual(actual.universe.players, expected.universe.players);
      assert.deepEqual(actual.universe.planets, expected.universe.planets);
      assert.deepEqual(actual.universe.fleets, expected.universe.fleets);
      assert.deepEqual(actual.universe.reports, expected.universe.reports);
      assert.deepEqual(actual.universe.spyReports, expected.universe.spyReports);
      assert.deepEqual(actual.universe.expeditionReports, expected.universe.expeditionReports);
      assert.deepEqual([...actual.fullPlanetIds].sort(), [...expected.fullPlanetIds].sort());
      assert.deepEqual([...actual.absentPlanetIds].sort(), [...expected.absentPlanetIds].sort());
      assert.ok(actual.absentPlanetIds.has("missing-bind-planet"));
      assert.equal(Object.keys(actual.universe.players).length, 110);
      assert.equal(Object.keys(actual.universe.fleets).length, 110);
      assert.equal(Object.keys(actual.universe.reports).length, 110);
      assert.ok(limitedDb.maxBinds() <= 100);
    } finally {
      resetMemoryUniverse();
    }
  });

  it("GET /api/state loads one player with more than 100 due-fleet planets", async () => {
    resetMemoryUniverse();
    const now = Date.now();
    const universe = createUniverse("Alpha Drift", 8, 8, { lazySeed: true });
    if (universe.seedCursor) universe.seedCursor.done = true;
    const alpha = joinUniverse(universe, "StatePilot", now).player;
    const home = universe.planets[alpha.homePlanetId]!;
    const duePlanetIds = new Set<string>([home.id]);
    const dueFleetIds = new Set<string>();
    for (let index = 0; index < 110; index += 1) {
      const owner = joinUniverse(universe, `StateTarget${index}`, now + index + 1).player;
      const planet = universe.planets[owner.homePlanetId]!;
      duePlanetIds.add(planet.id);
      const id = `state-due-${index}`;
      dueFleetIds.add(id);
      universe.fleets[id] = {
        id,
        ownerPlayerId: alpha.id,
        originPlanetId: home.id,
        targetPlanetId: planet.id,
        targetPlayerId: owner.id,
        targetCoords: planet.coords,
        mission: "transport",
        ships: emptyFleetShips(),
        cargo: { metal: 0, crystal: 0, deuterium: 0 },
        departedAt: now - 60_000,
        arrivesAt: now - 1_000,
        phase: "outbound",
        reportId: null,
      };
    }
    const futureId = "state-future";
    const futureOwner = joinUniverse(universe, "StateLater", now + 10_000).player;
    const futurePlanet = universe.planets[futureOwner.homePlanetId]!;
    universe.fleets[futureId] = {
      id: futureId,
      ownerPlayerId: alpha.id,
      originPlanetId: home.id,
      targetPlanetId: futurePlanet.id,
      targetPlayerId: futureOwner.id,
      targetCoords: futurePlanet.coords,
      mission: "transport",
      ships: emptyFleetShips(),
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: now,
      arrivesAt: now + 86_400_000,
      phase: "outbound",
      reportId: null,
    };
    assert.ok(duePlanetIds.size > 100);
    assert.ok(dueFleetIds.size > 100);

    const { db, raw } = sqliteD1();
    await migrateAll(db, universe);
    const scanned = raw.prepare("SELECT id, owner_id, target_owner_id, doc FROM save_fleets").all() as Array<{
      id: string;
      owner_id: string;
      target_owner_id: string;
      doc: string;
    }>;
    const unchunkedFleets = new Set<string>();
    const unchunkedPlanets = new Set<string>();
    for (const row of scanned) {
      if (row.owner_id !== alpha.id && row.target_owner_id !== alpha.id) continue;
      const fleet = JSON.parse(row.doc) as FleetMission;
      if (fleet.arrivesAt > Date.now()) continue;
      unchunkedFleets.add(fleet.id);
      if (fleet.originPlanetId) unchunkedPlanets.add(fleet.originPlanetId);
      if (fleet.targetPlanetId) unchunkedPlanets.add(fleet.targetPlanetId);
    }
    assert.deepEqual([...unchunkedFleets].sort(), [...dueFleetIds].sort());
    assert.equal(unchunkedPlanets.has(futurePlanet.id), false);

    const limited = bindLimitD1(db);
    const store = createD1Store(limited);
    const loaded = await runWithScope(
      { kv: store, db: limited, mode: "d1", method: "GET", cpuMs: 0 },
      () =>
        withUniverseRead(
          (rows) => ({
            fleets: Object.keys(rows.fleets).sort(),
            planets: Object.keys(rows.planets).sort(),
          }),
          { playerIds: [alpha.id] },
        ),
    );
    for (const id of unchunkedFleets) assert.ok(loaded.fleets.includes(id), id);
    for (const id of unchunkedPlanets) assert.ok(loaded.planets.includes(id), id);
    assert.ok(limited.maxBinds() <= 100);
    assert.ok(limited.maxBinds() > 50, `expected a chunked IN list, max binds ${limited.maxBinds()}`);

    const app = createApp();
    const response = await runWithScope(
      { kv: store, db: limited, mode: "d1", method: "GET", cpuMs: 0 },
      () => app.request(`/api/state?playerId=${encodeURIComponent(alpha.id)}`),
    );
    const body = (await response.json()) as { error?: string; player?: { id: string } };
    assert.equal(response.status, 200, body.error ?? response.statusText);
    assert.equal(body.player?.id, alpha.id);
    assert.equal(response.headers.get("X-Starhold-State-Tick"), "advanced");
    assert.ok(limited.maxBinds() <= 100);
    resetMemoryUniverse();
  });

  it("batches independent world, player, and owned-planet reads for scheduled loads", async () => {
    const { db: inner } = sqliteD1();
    const source = fixture();
    await migrateAll(inner, source);
    const baseline = await loadWorkingSet(inner, { full: true });
    const batchSql: string[][] = [];
    const seenSql: string[] = [];
    const sqlByStatement = new WeakMap<D1Stmt, string>();
    const db: D1Like = {
      prepare(sql: string) {
        seenSql.push(sql);
        const statement = inner.prepare(sql);
        sqlByStatement.set(statement, sql);
        return statement;
      },
      batch(statements) {
        batchSql.push(statements.map((statement) => sqlByStatement.get(statement) ?? ""));
        return inner.batch(statements);
      },
    };
    const coreReads = [
      "SELECT version, doc FROM save_world WHERE id = 'world'",
      "SELECT id, version, doc FROM save_players",
      "SELECT id, version, doc FROM save_planets WHERE owner_id != ''",
    ];
    const npcPlayerPageSql = "SELECT id FROM save_players WHERE id > ? ORDER BY id ASC LIMIT ?";

    for (const work of [{ npc: true }, { maintenance: true }] as const) {
      batchSql.length = 0;
      seenSql.length = 0;
      const loaded = await loadWorkingSet(db, work);
      if ("maintenance" in work) {
        assert.equal(batchSql.length, 2, "scheduled load uses one core and one follow-up D1 batch");
        assert.deepEqual(batchSql[0], coreReads);
        assert.ok(batchSql[1]?.some((sql) => sql.includes("FROM save_systems")));
        assert.equal(batchSql[1]?.some((sql) => sql.includes("FROM save_fleets")), false);
        assert.equal(batchSql[1]?.some((sql) => sql.includes("FROM save_messages")), false);
      } else {
        assert.equal(seenSql.includes("SELECT id, version, doc FROM save_players"), false);
        assert.equal(seenSql.includes(npcPlayerPageSql), true);
        assert.ok(seenSql.some((sql) => sql.includes("SELECT id, version, doc FROM save_players WHERE id IN")));
        assert.ok(seenSql.some((sql) => sql.includes("FROM save_systems")));
        assert.ok(seenSql.some((sql) => sql.includes("FROM save_planets")));
        assert.equal(loaded.universe.npcPlayerPageCursor, undefined);
      }
      assert.deepEqual(
        Object.keys(loaded.universe.players).sort(),
        Object.keys(baseline.universe.players).sort(),
      );
      for (const [id, player] of Object.entries(loaded.universe.players)) {
        const expected = structuredClone(baseline.universe.players[id]!);
        if ("npc" in work) expected.eventLog = [];
        assert.deepEqual(player, expected);
      }

      const ownedPlanetIds = Object.values(baseline.universe.planets)
        .filter((planet) => planet.ownerPlayerId !== "")
        .map((planet) => planet.id)
        .sort();
      if ("npc" in work) assert.deepEqual([...loaded.fullPlanetIds].sort(), ownedPlanetIds);
      else for (const id of ownedPlanetIds) assert.ok(loaded.fullPlanetIds.has(id));
      for (const id of ownedPlanetIds) {
        assert.deepEqual(loaded.universe.planets[id], baseline.universe.planets[id]);
      }
      for (const key of loaded.loadedSystemKeys) {
        const matchesSystem = <T extends { coords: { galaxy: number; system: number } }>(
          entries: Record<string, T>,
        ) =>
          Object.fromEntries(
            Object.entries(entries).filter(([, value]) => `${value.coords.galaxy}:${value.coords.system}` === key),
          );
        assert.deepEqual(
          matchesSystem(loaded.universe.asteroids ?? {}),
          matchesSystem(baseline.universe.asteroids ?? {}),
        );
        assert.deepEqual(
          matchesSystem(loaded.universe.debris ?? {}),
          matchesSystem(baseline.universe.debris ?? {}),
        );
      }
    }
  });

  it("serves a sanitized public report with one share-code lookup", async () => {
    resetMemoryUniverse();
    const { db } = sqliteD1();
    const source = fixture();
    const attacker = Object.values(source.players).find((p) => p.name === "OldHand")!;
    const defender = Object.values(source.players).find((p) => p.name === "Other")!;
    source.reports["public-report"] = {
      id: "public-report",
      at: 1_700_000_000_000,
      missionId: "private-mission",
      attackerPlayerId: attacker.id,
      defenderPlayerId: defender.id,
      attackerName: attacker.name,
      defenderName: defender.name,
      originCoords: { galaxy: 1, system: 1, slot: 8 },
      targetCoords: { galaxy: 1, system: 2, slot: 8 },
      attackerBefore: { scout: 2 },
      attackerAfter: { scout: 1 },
      defenderBefore: { interceptor: 1 },
      defenderAfter: {},
      defensesBefore: { ...emptyDefenses(), laserBattery: 3 },
      defensesAfter: { ...emptyDefenses(), laserBattery: 1 },
      defensesDestroyed: { laserBattery: 2 },
      loot: { metal: 10, crystal: 20, deuterium: 30 },
      debrisCreated: { metal: 40, crystal: 50, deuterium: 0 },
      outcome: "attacker_win",
      rounds: 2,
      summary: "Private summary",
      shareCode: "sh_public123",
    };
    await migrateAll(db, source);
    const countedDb = subrequestD1(db);
    const store = createD1Store(countedDb);
    const app = createApp();
    const response = await runWithScope(
      { kv: store, db: countedDb, mode: "d1", method: "GET", cpuMs: 0 },
      () => app.request("/api/reports/sh_public123"),
    );
    assert.equal(response.status, 200);
    const report = await response.json() as Record<string, unknown>;
    assert.equal(report.shareCode, "sh_public123");
    assert.equal(report.attackerName, "OldHand");
    assert.equal("attackerPlayerId" in report, false);
    assert.equal("defenderPlayerId" in report, false);
    assert.equal("missionId" in report, false);
    assert.equal("summary" in report, false);
    assert.equal(countedDb.count(), 1);
    assert.equal(
      (await readCombatReportByShareCode(countedDb, "sh_missing")),
      null,
    );
    assert.equal(countedDb.count(), 2);
  });

  it("keeps progress, is idempotent, and resumes after an interrupt", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    const before = progress(source);
    const kvSentinel = JSON.stringify({ keep: "legacy-universe" });
    const store = createD1Store(db);
    await store.set("starhold:universe:v5", { id: "legacy" });
    await store.set("starhold:universe:v5:player:old", kvSentinel);

    const interrupted = await migrateChunk(db, source, 25, 1);
    assert.equal(interrupted.done, false);
    await migrateAll(db, source);
    await migrateAll(db, source);

    assert.equal(await store.get("starhold:universe:v5:player:old"), kvSentinel);
    const loaded = await loadWorkingSet(db, { maintenance: true });
    const after = progress(loaded.universe);
    assert.deepEqual(after, before);
    console.log(
      "migration compare",
      JSON.stringify({
        match: true,
        players: after.length,
        starshards: after.map((row) => row.starshards),
        metalMine: after[0]?.planets.find((planet) => planet.kind !== "moon")?.buildings,
        moon: after[0]?.planets.some((planet) => planet.kind === "moon"),
        fleets: after.reduce((sum, row) => sum + row.fleets.length, 0),
        events: after[0]?.events,
      }),
    );

    const meta = await readHighscoreMeta(db);
    assert.ok(meta && meta.rows >= 2);
    assert.equal(highscoreCacheExpired(meta!.builtAt, meta!.builtAt + HIGHSCORE_TTL_MS - 1), false);
    assert.equal(highscoreCacheExpired(meta!.builtAt, meta!.builtAt + HIGHSCORE_TTL_MS), true);
  });

  it("does not rebuild a stale highscore board on a page read", async () => {
    resetMemoryUniverse();
    const { db, raw } = sqliteD1();
    const source = fixture();
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const bravo = Object.values(source.players).find((player) => player.name === "Other")!;
    bravo.combatStats = { lostValue: 750, destroyedValue: 100, wins: 0, losses: 1 };
    source.reports["hall-fight"] = {
      id: "hall-fight",
      at: 1_700_000_100_000,
      missionId: "fight-mission",
      attackerPlayerId: alpha.id,
      defenderPlayerId: bravo.id,
      attackerName: alpha.name,
      defenderName: bravo.name,
      targetCoords: { galaxy: 1, system: 2, slot: 8 },
      attackerBefore: { scout: 2 },
      attackerAfter: { scout: 1 },
      defenderBefore: { interceptor: 1 },
      defenderAfter: {},
      defensesBefore: emptyDefenses(),
      defensesAfter: emptyDefenses(),
      loot: { metal: 0, crystal: 0, deuterium: 0 },
      debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
      outcome: "attacker_win",
      rounds: 1,
      summary: "Fight",
      shareCode: "sh_hallfight",
    };
    await migrateAll(db, source);
    const staleAt = Date.now() - HIGHSCORE_TTL_MS - 5_000;
    raw.prepare("UPDATE save_highscores SET built_at = ? WHERE id = 'board'").run(staleAt);
    const docBeforeRead = raw.prepare("SELECT doc FROM save_highscores WHERE id = 'board'").get()!.doc as string;
    const store = createD1Store(db);
    await runWithScope(
      { kv: store, db, mode: "d1", method: "GET", cpuMs: 0 },
      () =>
        withUniverseRead((universe) => {
          assert.equal(universe.players[alpha.id]?.starshards, 42);
          assert.equal(universe.planets["far-mini"], undefined);
        }, { playerIds: [alpha.id], galaxy: 1, system: 1 }),
    );
    const afterRead = await readHighscoreMeta(db);
    assert.equal(afterRead?.builtAt, staleAt);
    const docAfterRead = raw.prepare("SELECT doc FROM save_highscores WHERE id = 'board'").get()!.doc as string;
    assert.equal(docAfterRead, docBeforeRead);
    const staleCache = JSON.parse(docAfterRead) as {
      hallOfFame: Array<{ shareCode?: string }>;
      hallOfShame: Array<{ name: string; lostValue: number }>;
    };
    assert.equal(staleCache.hallOfFame[0]?.shareCode, "sh_hallfight");
    assert.equal(staleCache.hallOfShame[0]?.name, "Other");
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () => withUniverse(() => undefined, { maintenance: true }),
    );
    const rebuilt = await readHighscoreMeta(db);
    assert.ok(rebuilt && rebuilt.builtAt !== staleAt);
    assert.equal(highscoreCacheExpired(rebuilt!.builtAt), false);
    const alliances = await db
      .prepare("SELECT id, doc FROM save_highscores WHERE id = 'alliances'")
      .bind()
      .first<{ id: string; doc: string }>();
    assert.equal(alliances?.id, "alliances");
    assert.match(alliances?.doc ?? "", /^\[/);
    const rebuiltCache = JSON.parse(
      raw.prepare("SELECT doc FROM save_highscores WHERE id = 'board'").get()!.doc as string,
    ) as { hallOfFame: Array<{ shareCode?: string }>; hallOfShame: Array<{ name: string; lostValue: number }> };
    assert.equal(rebuiltCache.hallOfFame[0]?.shareCode, "sh_hallfight");
    assert.equal(rebuiltCache.hallOfShame[0]?.name, "Other");
    assert.equal(rebuiltCache.hallOfShame[0]?.lostValue, 750);
  });

  it("keeps other players on both halls when one commander is saved", async () => {
    resetMemoryUniverse();
    const { db, raw } = sqliteD1();
    const source = fixture();
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const bravo = Object.values(source.players).find((player) => player.name === "Other")!;
    alpha.combatStats = { lostValue: 100, destroyedValue: 50, wins: 1, losses: 0 };
    bravo.combatStats = { lostValue: 750, destroyedValue: 100, wins: 0, losses: 1 };
    source.reports["hall-fight"] = {
      id: "hall-fight",
      at: 1_700_000_100_000,
      missionId: "fight-mission",
      attackerPlayerId: alpha.id,
      defenderPlayerId: bravo.id,
      attackerName: alpha.name,
      defenderName: bravo.name,
      targetCoords: { galaxy: 1, system: 2, slot: 8 },
      attackerBefore: { scout: 2 },
      attackerAfter: { scout: 1 },
      defenderBefore: { interceptor: 1 },
      defenderAfter: {},
      defensesBefore: emptyDefenses(),
      defensesAfter: emptyDefenses(),
      loot: { metal: 0, crystal: 0, deuterium: 0 },
      debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
      outcome: "attacker_win",
      rounds: 1,
      summary: "Fight",
      shareCode: "sh_hallfight",
    };
    await migrateAll(db, source);
    const store = createD1Store(db);
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          const offline = universe.players[bravo.id]!;
          offline.combatStats = {
            lostValue: 9_000,
            destroyedValue: 100,
            wins: 0,
            losses: 2,
          };
          universe.reports["home-fight"] = {
            id: "home-fight",
            at: 1_700_000_200_000,
            missionId: "home-mission",
            attackerPlayerId: alpha.id,
            defenderPlayerId: bravo.id,
            attackerName: alpha.name,
            defenderName: bravo.name,
            targetCoords: { galaxy: 1, system: 1, slot: 8 },
            attackerBefore: { scout: 1 },
            attackerAfter: {},
            defenderBefore: {},
            defenderAfter: {},
            defensesBefore: emptyDefenses(),
            defensesAfter: emptyDefenses(),
            loot: { metal: 0, crystal: 0, deuterium: 0 },
            debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
            outcome: "attacker_win",
            rounds: 1,
            summary: "Home",
            shareCode: "sh_homefight",
          };
          universe.players[alpha.id]!.name = "OldHand Renamed";
        }, { playerIds: [alpha.id] }),
    );
    const board = JSON.parse(
      raw.prepare("SELECT doc FROM save_highscores WHERE id = 'board'").get()!.doc as string,
    ) as {
      hallOfFame: Array<{ shareCode?: string }>;
      hallOfShame: Array<{ name: string; lostValue: number }>;
    };
    assert.deepEqual(
      board.hallOfFame.map((fight) => fight.shareCode).sort(),
      ["sh_hallfight", "sh_homefight"],
    );
    assert.equal(board.hallOfShame[0]?.name, "Other");
    assert.equal(board.hallOfShame[0]?.lostValue, 9_000);
    assert.ok(board.hallOfShame.some((row) => row.name === "OldHand Renamed"));

    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          const player = universe.players[alpha.id];
          assert.ok(player);
          player.starshards = (player.starshards ?? 0) + 3;
        }, { npc: true }),
    );
    const afterNpc = JSON.parse(
      raw.prepare("SELECT doc FROM save_highscores WHERE id = 'board'").get()!.doc as string,
    ) as {
      hallOfFame: Array<{ shareCode?: string }>;
      hallOfShame: Array<{ name: string; lostValue: number }>;
    };
    assert.deepEqual(
      afterNpc.hallOfFame.map((fight) => fight.shareCode).sort(),
      ["sh_hallfight", "sh_homefight"],
    );
    assert.equal(afterNpc.hallOfShame[0]?.name, "Other");
    assert.equal(afterNpc.hallOfShame[0]?.lostValue, 9_000);
  });

  it("rebuilds every player's highscore after maintenance when the cache is fresh", async () => {
    resetMemoryUniverse();
    const { db: inner, raw } = sqliteD1();
    const source = fixture();
    const offline = Object.values(source.players).find((player) => player.name === "Other")!;
    const home = source.planets[offline.homePlanetId]!;
    home.resources = { metal: 9_000_000, crystal: 9_000_000, deuterium: 9_000_000 };
    const queued = queueBuildingUpgrade(
      source,
      offline.id,
      "metalMine",
      Date.now() - 86_400_000,
      home.id,
    );
    assert.ok(queued.ok);
    await migrateAll(inner, source);

    const freshAt = Date.now() - Math.floor(HIGHSCORE_TTL_MS / 2);
    raw.prepare("UPDATE save_highscores SET built_at = ? WHERE id = 'board'").run(freshAt);
    const db = subrequestD1(inner, 40);
    const store = createD1Store(db);
    let expectedPoints = 0;
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          advanceUniverse(universe);
          expectedPoints = empirePoints(universe, universe.players[offline.id]!);
        }, { maintenance: true }),
    );

    const rebuilt = await readHighscoreMeta(inner);
    assert.ok(rebuilt && rebuilt.builtAt > freshAt);
    const board = JSON.parse(
      raw.prepare("SELECT doc FROM save_highscores WHERE id = 'board'").get()!.doc as string,
    ) as { rows: Array<{ playerId: string; points: number }> };
    assert.deepEqual(
      new Set(board.rows.map((row) => row.playerId)),
      new Set(Object.keys(source.players)),
    );
    assert.equal(board.rows.find((row) => row.playerId === offline.id)?.points, expectedPoints);
    assert.ok(db.count() <= 40, `maintenance used ${db.count()} D1 queries`);
  });

  it("writes category boards only during maintenance and serves them from cache", async () => {
    resetMemoryUniverse();
    const { db, raw } = sqliteD1();
    const source = fixture();
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const home = source.planets[alpha.homePlanetId]!;
    home.ships.scout = 5;
    home.defenses = { ...home.defenses, laserBattery: 3 };
    await migrateAll(db, source);
    const ids = ["buildings", "fleet", "research", "defense"] as const;
    const countRows = () =>
      (
        raw
          .prepare(
            "SELECT COUNT(*) AS n FROM save_highscores WHERE id IN ('buildings', 'fleet', 'research', 'defense')",
          )
          .get() as { n: number }
      ).n;
    assert.equal(countRows(), 0);

    const store = createD1Store(db);
    const app = createApp();
    await runWithScope(
      { kv: store, db, mode: "d1", method: "GET", cpuMs: 0 },
      () => withUniverseRead(() => undefined, { playerIds: [alpha.id] }),
    );
    assert.equal(countRows(), 0);

    const request = (method: string, path: string) =>
      runWithScope({ kv: store, db, mode: "d1", method, cpuMs: 0 }, () => app.request(path, { method }));
    const missing = await request("GET", "/api/highscores/categories");
    assert.equal(missing.status, 200);
    const missingBody = (await missing.json()) as CategoryHighscores;
    assert.deepEqual(missingBody, emptyCategoryHighscores());

    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () => withUniverse((universe) => {
        advanceUniverse(universe);
      }, { maintenance: true }),
    );
    assert.equal(countRows(), 4);
    const loaded = await loadWorkingSet(db, { maintenance: true });
    const expected = categoryHighscoreBoards(loaded.universe);
    for (const id of ids) {
      const row = raw.prepare("SELECT doc FROM save_highscores WHERE id = ?").get(id) as { doc: string };
      assert.equal(row.doc, JSON.stringify(expected[id]));
    }

    const cached = await request("GET", "/api/highscores/categories");
    assert.equal(cached.status, 200);
    const cachedBody = (await cached.json()) as CategoryHighscores;
    assert.deepEqual(cachedBody.buildings, expected.buildings);
    assert.equal(cachedBody.fleet[0]?.playerId, alpha.id);
    assert.equal(cachedBody.research[0]?.playerId, alpha.id);
    assert.equal(cachedBody.defense[0]?.playerId, alpha.id);

    const state = await request("GET", `/api/state?playerId=${encodeURIComponent(alpha.id)}`);
    assert.equal(state.status, 200);
    const view = (await state.json()) as {
      categoryHighscores?: unknown;
      highscores: Array<Record<string, unknown>>;
    };
    assert.equal(view.categoryHighscores, undefined);
    const score = view.highscores[0];
    assert.ok(score);
    assert.equal("buildings" in score, false);
    assert.equal("fleet" in score, false);
    assert.equal("research" in score, false);
    assert.equal("defense" in score, false);

    const before = ids.map(
      (id) => (raw.prepare("SELECT doc FROM save_highscores WHERE id = ?").get(id) as { doc: string }).doc,
    );
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () => withUniverse((universe) => {
        const player = universe.players[alpha.id];
        if (player) player.starshards = (player.starshards ?? 0) + 1;
      }, { playerIds: [alpha.id] }),
    );
    const after = ids.map(
      (id) => (raw.prepare("SELECT doc FROM save_highscores WHERE id = ?").get(id) as { doc: string }).doc,
    );
    assert.deepEqual(after, before);

    const counted = subrequestD1(db, 20);
    counted.reset();
    await runWithScope(
      { kv: createD1Store(counted), db: counted, mode: "d1", method: "GET", cpuMs: 0 },
      () => app.request("/api/highscores/categories"),
    );
    assert.ok(counted.count() <= 2, `category read used ${counted.count()} queries`);

    const memory = await createApp().request("/api/highscores/categories");
    assert.equal(memory.status, 200);
    assert.deepEqual(await memory.json(), emptyCategoryHighscores());
  });

  it("locks per player and rejects a stale row", async () => {
    resetMemoryUniverse();
    const { db, raw } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const store: KvStore = createD1Store(db);
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const bravo = Object.values(source.players).find((player) => player.name === "Other")!;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      async () => {
        const held = withUniverse(async () => {
          await gate;
        }, { playerIds: [alpha.id] });
        await new Promise((resolve) => setTimeout(resolve, 20));
        const started = Date.now();
        await withUniverse((universe) => {
          const player = universe.players[bravo.id];
          assert.ok(player);
          player.name = "Moved";
        }, { playerIds: [bravo.id] });
        assert.ok(Date.now() - started < 800, "second player waited on the first lock");
        release();
        await held;
      },
    );
    const renamed = await loadWorkingSet(db, { playerIds: [bravo.id] });
    assert.equal(renamed.universe.players[bravo.id]?.name, "Moved");

    await assert.rejects(
      () =>
        runWithScope(
          { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
          () =>
            withUniverse(async (universe) => {
              const player = universe.players[alpha.id];
              assert.ok(player);
              player.name = "Nope";
              raw
                .prepare("UPDATE save_players SET version = version + 1 WHERE id = ?")
                .run(alpha.id);
            }, { playerIds: [alpha.id] }),
        ),
      /Row changed/,
    );
  });
});


function migrationState(raw: DatabaseSync): { v: number; stage: string; pass: number; cursor: string } {
  const row = raw.prepare("SELECT value FROM save_meta WHERE id = ?").get("migration") as
    | { value: string }
    | undefined;
  return JSON.parse(row?.value ?? "{}") as { v: number; stage: string; pass: number; cursor: string };
}

describe("row save review fixes", () => {
  it("recopies player progress written after the players section", async () => {
    const { db, raw } = sqliteD1();
    const source = fixture();
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    for (let i = 0; i < 40; i++) {
      const step = await migrateChunk(db, source);
      const state = migrationState(raw);
      if (state.pass === 1 && state.stage === "world" && state.cursor === "") break;
      assert.equal(step.done, false);
    }
    alpha.starshards = 999;
    alpha.research = { ...alpha.research, energyTech: 5 };
    await migrateAll(db, source);
    const loaded = await loadWorkingSet(db, { full: true });
    assert.equal(loaded.universe.players[alpha.id]?.starshards, 999);
    assert.equal(loaded.universe.players[alpha.id]?.research.energyTech, 5);
  });

  it("copies every system in galaxy/system order and finishes a large save", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    source.asteroids = {};
    source.debris = {};
    for (let galaxy = 1; galaxy <= 2; galaxy++) {
      for (let system = 1; system <= 60; system++) {
        const key = `${galaxy}:${system}`;
        source.asteroids[`ast-${key}`] = {
          id: `ast-${key}`,
          coords: { galaxy, system, slot: 15 },
          metal: galaxy * 100 + system,
          crystal: 3,
          deuterium: 1,
          richness: 2,
        };
        source.debris[`deb-${key}`] = {
          coords: { galaxy, system, slot: 16 },
          metal: system,
          crystal: galaxy,
        };
      }
    }
    let steps = 0;
    for (; steps < 80; steps++) {
      const step = await migrateChunk(db, source);
      if (step.done) break;
    }
    assert.ok(steps < 80, `migration still running after ${steps} chunks`);
    const loaded = await loadWorkingSet(db, { full: true });
    for (let galaxy = 1; galaxy <= 2; galaxy++) {
      for (let system = 1; system <= 60; system++) {
        const key = `${galaxy}:${system}`;
        assert.equal(loaded.universe.asteroids?.[`ast-${key}`]?.metal, galaxy * 100 + system);
        assert.equal(loaded.universe.debris?.[`deb-${key}`]?.metal, system);
        assert.equal(loaded.universe.debris?.[`deb-${key}`]?.crystal, galaxy);
      }
    }
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    assert.equal(loaded.universe.players[alpha.id]?.starshards, 42);
  });

  it("resolves a cross-system raid without deleting the attacker's ships", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const bravo = Object.values(source.players).find((player) => player.name === "Other")!;
    const origin = source.planets[alpha.homePlanetId]!;
    const target = source.planets[bravo.homePlanetId]!;
    target.coords = { ...target.coords, system: 40 };
    target.ships = { hauler: 0 };
    const now = Date.now();
    const fleet: FleetMission = {
      id: "fleet-cross",
      ownerPlayerId: alpha.id,
      originPlanetId: origin.id,
      targetPlanetId: target.id,
      targetPlayerId: bravo.id,
      targetCoords: target.coords,
      mission: "raid",
      ships: { hauler: 2 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: now - 60_000,
      arrivesAt: now - 1_000,
      phase: "outbound",
      reportId: null,
    };
    source.fleets[fleet.id] = fleet;
    await migrateAll(db, source);
    const store = createD1Store(db);
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          const tick = Date.now();
          advanceUniverse(universe, tick);
          const live = universe.fleets["fleet-cross"];
          assert.ok(live, "defender refresh deleted the fleet");
          assert.equal(live.phase, "returning");
          assert.equal(live.ships.hauler, 2);
          assert.ok(Object.values(universe.reports).some((report) => report.attackerPlayerId === alpha.id && report.id !== "rep-old"));
          advanceUniverse(universe, tick + 30 * 24 * 60 * 60 * 1000);
          assert.equal(universe.fleets["fleet-cross"], undefined);
          assert.ok((universe.planets[origin.id]?.ships.hauler ?? 0) >= 2);
        }, { playerIds: [bravo.id] }),
    );
    const stored = await loadWorkingSet(db, { playerIds: [alpha.id] });
    assert.ok((stored.universe.planets[origin.id]?.ships.hauler ?? 0) >= 2);
    assert.equal(stored.universe.fleets["fleet-cross"], undefined);
  });

  it("resolves a due outbound fleet and its return on /api/state without skipping the tick", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const home = source.planets[alpha.homePlanetId]!;
    const now = Date.now();
    source.fleets["fleet-home"] = {
      id: "fleet-home",
      ownerPlayerId: alpha.id,
      originPlanetId: home.id,
      targetPlanetId: null,
      targetPlayerId: null,
      targetCoords: { ...home.coords, slot: 16 },
      mission: "harvest",
      ships: { scout: 2 },
      cargo: { metal: 15, crystal: 0, deuterium: 0 },
      departedAt: now - 60_000,
      arrivesAt: now - 1_000,
      phase: "outbound",
      reportId: null,
    };
    await migrateAll(db, source);
    const store = createD1Store(db);
    const app = createApp();
    const scope = {
      kv: store,
      db,
      mode: "d1" as const,
      method: "GET",
      cpuMs: 0,
      budget: workersTickBudget(),
    };
    const call = () =>
      runWithScope(scope, () =>
        app.request(`/api/state?playerId=${encodeURIComponent(alpha.id)}`),
      );

    const outbound = await call();
    const outboundBody = (await outbound.json()) as {
      error?: string;
      fleets?: Array<{ id: string; phase: string; arrivesAt: number }>;
    };
    assert.equal(outbound.status, 200, outboundBody.error ?? "");
    assert.equal(outbound.headers.get("X-Starhold-State-Tick"), "advanced");
    const turned = outboundBody.fleets?.find((fleet) => fleet.id === "fleet-home");
    assert.equal(turned?.phase, "returning");
    const afterOutbound = await loadWorkingSet(db, { playerIds: [alpha.id] });
    assert.equal(afterOutbound.universe.fleets["fleet-home"]?.phase, "returning");

    await runWithScope({ ...scope, method: "POST" }, () =>
      withUniverse((universe) => {
        const fleet = universe.fleets["fleet-home"];
        assert.ok(fleet);
        fleet.arrivesAt = Date.now() - 1_000;
      }, { playerIds: [alpha.id] }),
    );

    const back = await call();
    const backBody = (await back.json()) as {
      error?: string;
      fleets?: Array<{ id: string }>;
    };
    assert.equal(back.status, 200, backBody.error ?? "");
    assert.equal(back.headers.get("X-Starhold-State-Tick"), "advanced");
    assert.equal(backBody.fleets?.some((fleet) => fleet.id === "fleet-home"), false);
    const stored = await loadWorkingSet(db, { playerIds: [alpha.id] });
    assert.equal(stored.universe.fleets["fleet-home"], undefined);
    assert.ok((stored.universe.planets[home.id]?.ships.scout ?? 0) >= 2);
    assert.ok((stored.universe.planets[home.id]?.resources.metal ?? 0) >= 15);
  });

  it("merges debris into an unloaded system, clears a harvest, and keeps debris for 30 days", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    source.asteroids = {
      ...(source.asteroids ?? {}),
      "ast-77": {
        id: "ast-77",
        coords: { galaxy: 1, system: 77, slot: 15 },
        metal: 11,
        crystal: 0,
        deuterium: 4,
        richness: 1,
      },
    };
    source.debris = {
      ...(source.debris ?? {}),
      "deb-77": { coords: { galaxy: 1, system: 77, slot: 16 }, metal: 8, crystal: 2 },
      "deb-home": { coords: { galaxy: 1, system: 1, slot: 16 }, metal: 100, crystal: 40 },
    };
    await migrateAll(db, source);
    const store = createD1Store(db);
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          universe.debris["deb-new"] = {
            coords: { galaxy: 1, system: 77, slot: 14 },
            metal: 5,
            crystal: 1,
          };
          const home = universe.debris["deb-home"];
          assert.ok(home);
          home.metal = 40;
        }, { playerIds: [alpha.id], galaxy: 1, system: 1 }),
    );
    const merged = await loadWorkingSet(db, { full: true });
    assert.equal(merged.universe.asteroids?.["ast-77"]?.metal, 11);
    assert.equal(merged.universe.debris?.["deb-77"]?.metal, 8);
    assert.equal(merged.universe.debris?.["deb-new"]?.metal, 5);
    assert.equal(merged.universe.debris?.["deb-home"]?.metal, 40);

    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          delete universe.debris["deb-home"];
        }, { playerIds: [alpha.id], galaxy: 1, system: 1 }),
    );
    const cleared = await loadWorkingSet(db, { full: true });
    assert.equal(cleared.universe.debris?.["deb-home"], undefined);
    assert.equal(cleared.universe.debris?.["deb-77"]?.metal, 8);

    const day = 24 * 60 * 60 * 1000;
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          advanceUniverse(universe, Date.now() + 30 * day);
        }, { maintenance: true }),
    );
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () => withUniverse((universe) => tickPirates(universe, Date.now() + 30 * day), { npc: true }),
    );
    const aged = await loadWorkingSet(db, { full: true });
    assert.equal(aged.universe.debris?.["deb-77"]?.metal, 8);
    assert.equal(aged.universe.debris?.["deb-77"]?.crystal, 2);
    assert.equal(aged.universe.debris?.["deb-new"]?.metal, 5);
  });

  it("persists the NPC catch-up resume cursor in the world row", async () => {
    const { db } = sqliteD1();
    await migrateAll(db, fixture());
    const store = createD1Store(db);
    const cursor = "1700000000000:pir:resume-test";
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          universe.aiCatchUpCursor = cursor;
        }, { npc: true }),
    );
    const loaded = await loadWorkingSet(db, { full: true });
    assert.equal(loaded.universe.aiCatchUpCursor, cursor);
  });

  it("pages NPC players, keeps full maintenance loads, and still resolves raid targets", async () => {
    const { db: inner, raw } = sqliteD1();
    const source = fixture();
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const home = source.planets[alpha.homePlanetId]!;
    source.debris = {
      ...(source.debris ?? {}),
      "deb-page": { coords: { galaxy: home.coords.galaxy, system: home.coords.system, slot: 16 }, metal: 77, crystal: 3 },
    };
    await migrateAll(inner, source);
    const extraIds: string[] = [];
    const insert = raw.prepare("INSERT INTO save_players (id, version, doc) VALUES (?, 1, ?)");
    for (let index = 0; index < NPC_PLAYER_PAGE + 15; index += 1) {
      const id = `a_page_${String(index).padStart(3, "0")}`;
      extraIds.push(id);
      insert.run(
        id,
        JSON.stringify({
          id,
          name: id,
          planetIds: [],
          homePlanetId: "",
          activePlanetId: "",
          eventLog: [],
        }),
      );
    }
    const allIds = (
      raw.prepare("SELECT id FROM save_players ORDER BY id ASC").all() as Array<{ id: string }>
    ).map((row) => row.id);
    assert.equal(extraIds.length, NPC_PLAYER_PAGE + 15);
    assert.ok(allIds.length > NPC_PLAYER_PAGE);
    const firstPage = allIds.slice(0, NPC_PLAYER_PAGE);
    assert.equal(firstPage.includes(alpha.id), false);

    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const db: D1Like = {
      prepare(sql: string): D1Stmt {
        const stmt = inner.prepare(sql);
        let bound: D1Stmt = stmt;
        let values: unknown[] = [];
        const api: D1Stmt = {
          bind(...next: unknown[]) {
            values = next;
            bound = stmt.bind(...next);
            return api;
          },
          async first<T>() {
            calls.push({ sql, values });
            return bound.first<T>();
          },
          async all<T>() {
            calls.push({ sql, values });
            return bound.all<T>();
          },
          async run() {
            calls.push({ sql, values });
            return bound.run();
          },
        };
        return api;
      },
      batch(statements) {
        return inner.batch(statements);
      },
    };
    const unbounded = "SELECT id, version, doc FROM save_players";
    const pageSql = "SELECT id FROM save_players WHERE id > ? ORDER BY id ASC LIMIT ?";

    calls.length = 0;
    const paged = await loadWorkingSet(db, { npc: true });
    const npcSql = calls.map((call) => call.sql);
    assert.equal(npcSql.includes(unbounded), false);
    const pageCall = calls.find((call) => call.sql === pageSql);
    assert.ok(pageCall);
    assert.equal(pageCall.values[1], NPC_PLAYER_PAGE);
    assert.equal(Object.keys(paged.universe.players).length, NPC_PLAYER_PAGE);
    assert.deepEqual(Object.keys(paged.universe.players).sort(), [...firstPage].sort());
    assert.equal(paged.universe.npcPlayerPageCursor, firstPage[firstPage.length - 1]);
    assert.equal(paged.universe.id, source.id);
    assert.equal(paged.universe.players[alpha.id], undefined);
    assert.equal(paged.fullPlanetIds.has(alpha.homePlanetId), false);
    assert.equal(paged.universe.debris?.["deb-page"], undefined);

    calls.length = 0;
    const maintained = await loadWorkingSet(db, { maintenance: true });
    assert.equal(calls.some((call) => call.sql === unbounded), true);
    assert.deepEqual(Object.keys(maintained.universe.players).sort(), [...allIds].sort());
    calls.length = 0;
    const full = await loadWorkingSet(db, { full: true });
    assert.equal(calls.some((call) => call.sql === unbounded), true);
    assert.deepEqual(Object.keys(full.universe.players).sort(), [...allIds].sort());
    assert.equal(full.universe.fleets["fleet-old"]?.ships.scout, 1);
    assert.equal(full.universe.planets[alpha.homePlanetId]?.resources.metal, 4321);
    assert.equal(full.universe.planets[alpha.homePlanetId]?.buildings.metalMine, 4);

    const store = createD1Store(db);
    const seen: string[][] = [];
    const pass = async () => {
      await runWithScope(
        { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
        () =>
          withUniverse((universe) => {
            const ids = Object.keys(universe.players).sort();
            seen.push(ids);
            const onPage = Boolean(universe.players[alpha.id]);
            const body = universe.planets[alpha.homePlanetId];
            if (onPage) {
              assert.equal(universe.id, source.id);
              assert.equal(body?.resources.metal, 4321);
              assert.equal(body?.buildings.metalMine, 4);
              assert.equal(universe.debris?.["deb-page"]?.metal, 77);
              assert.equal(Boolean(universe.players[body?.ownerPlayerId ?? ""]), true);
              const scratch = structuredClone(universe);
              const scratchHome = scratch.planets[alpha.homePlanetId]!;
              scratch.players[alpha.id]!.createdAt = 1;
              scratchHome.buildings = { ...scratchHome.buildings, metalMine: 30, crystalMine: 30, solarPlant: 30 };
              const now = scratchHome.lastTickAt + 60_000;
              let planetHit = false;
              for (let n = 0; n < 60 && !planetHit; n += 1) {
                const base = createPirateBase(scratch.seed ?? scratch.id, home.coords.galaxy, home.coords.system, 8, now, n);
                base.lastRaidAt = now - 1;
                const target = pickRaidTarget(scratch, base, now, "pirate");
                if (target?.kind !== "planet") continue;
                planetHit = true;
                assert.equal(Boolean(scratch.players[target.planet.ownerPlayerId]), true);
                assert.equal(scratch.players[alpha.id] != null, true);
              }
              assert.equal(planetHit, true);
            } else if (body) {
              assert.equal(body.resources.metal, 0);
              assert.equal(universe.debris?.["deb-page"], undefined);
            }
          }, { npc: true }),
      );
    };
    await pass();
    await pass();
    await pass();
    assert.deepEqual(seen[0], [...firstPage].sort());
    assert.equal(seen[1]?.includes(alpha.id), true);
    assert.ok((seen[1]?.length ?? 0) < NPC_PLAYER_PAGE);
    assert.deepEqual(seen[2], [...firstPage].sort());
    const union = new Set(seen.flat());
    for (const id of allIds) assert.equal(union.has(id), true, id);
    const stored = await loadWorkingSet(inner, { full: true });
    assert.equal(stored.universe.npcPlayerPageCursor, firstPage[firstPage.length - 1]);
    assert.equal(stored.universe.fleets["fleet-old"]?.ships.scout, 1);
    assert.equal(stored.universe.planets[alpha.homePlanetId]?.resources.metal, 4321);
  });

  it("loads the NPC roster when a wreck makes cross-galaxy respawns possible", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    const bases: Record<string, PirateBase> = {};
    for (let galaxy = 1; galaxy <= MAP_GALAXIES; galaxy += 1) {
      const base = createPirateBase(source.seed ?? source.id, galaxy, 1, 15, Date.now());
      if (galaxy === 1) base.destroyedAt = Date.now();
      bases[base.id] = base;
    }
    source.pirateBases = bases;
    await migrateAll(db, source);

    const page = await loadWorkingSet(db, { npc: true });
    assert.equal(Object.keys(page.universe.pirateBases ?? {}).length, MAP_GALAXIES);
    assert.equal(page.npcBasesComplete, true);
    assert.equal(page.npcBaseGalaxy, 1);
  });

  it("keeps pirate caps when an NPC pass loads one wreck galaxy", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    const now = Date.now();
    const bases: Record<string, PirateBase> = {};
    for (let galaxy = 1; galaxy <= MAP_GALAXIES; galaxy += 1) {
      for (let system = 1; system <= PIRATE_BASES_PER_GALAXY; system += 1) {
        const base = createPirateBase(source.seed ?? source.id, galaxy, system, 15, now);
        bases[base.id] = base;
      }
    }
    const wreck = createPirateBase(source.seed ?? source.id, 1, PIRATE_BASES_PER_GALAXY + 1, 15, now);
    wreck.destroyedAt = now - 40 * 24 * 60 * 60 * 1000;
    bases[wreck.id] = wreck;
    source.pirateBases = bases;
    await migrateAll(db, source);
    const store = createD1Store(db);
    const scope = { kv: store, db, mode: "d1" as const, method: "POST", cpuMs: 0, budget: npcJobBudget() };
    await runWithScope(scope, () => withUniverse(
      (universe) => tickPirates(universe, now),
      { npc: true },
    ));

    const loaded = await loadWorkingSet(db, { full: true });
    const living = activePirateBases(loaded.universe);
    assert.equal(living.length, PIRATE_TARGET_BASE_COUNT);
    const galaxyCounts = new Map<number, number>();
    const slots = new Set<string>();
    for (const base of Object.values(loaded.universe.pirateBases ?? {})) {
      const slot = `${base.coords.galaxy}:${base.coords.system}:${base.coords.slot}`;
      assert.equal(slots.has(slot), false, `duplicate pirate slot ${slot}`);
      slots.add(slot);
      if (base.destroyedAt == null && !base.seasonalBoss) {
        galaxyCounts.set(base.coords.galaxy, (galaxyCounts.get(base.coords.galaxy) ?? 0) + 1);
      }
    }
    for (const count of galaxyCounts.values()) assert.ok(count <= PIRATE_BASES_PER_GALAXY);
  });

  it("keeps large scheduled passes under the local CPU target", async () => {
    const source = fixture();
    const now = Date.now();
    for (let i = 0; i < 38; i += 1) joinUniverse(source, `CronPilot${i}`, now + i);
    const report = Object.values(source.reports)[0]!;
    for (let i = 0; i < 500; i += 1) {
      source.reports[`cron-report-${i}`] = { ...report, id: `cron-report-${i}`, at: now - i };
    }
    const bases: Record<string, PirateBase> = {};
    for (let galaxy = 1; galaxy <= MAP_GALAXIES; galaxy += 1) {
      const base = createPirateBase(source.seed ?? source.id, galaxy, 1, 15, now);
      if (galaxy === 1) base.destroyedAt = now;
      bases[base.id] = base;
    }
    source.pirateBases = bases;
    const { db } = sqliteD1();
    await migrateAll(db, source);
    const store = createD1Store(db);
    const cpu: Record<string, { attributed: number; elapsed: number }> = {};
    const npcScope = { kv: store, db, mode: "d1" as const, method: "POST", cpuMs: 0, budget: npcJobBudget() };
    const npcStarted = performance.now();
    await runWithScope(npcScope, async () => {
      await withUniverse((universe) => tickPirates(universe, now), { npc: true });
    });
    cpu.npc = { attributed: npcScope.cpuMs, elapsed: performance.now() - npcStarted };
    const maintenanceScope = { ...npcScope, cpuMs: 0, budget: maintenanceTickBudget() };
    const maintenanceStarted = performance.now();
    await runWithScope(maintenanceScope, async () => {
      await withUniverse((universe) => advanceUniverse(universe, now), { maintenance: true });
    });
    cpu.maintenance = { attributed: maintenanceScope.cpuMs, elapsed: performance.now() - maintenanceStarted };
    console.log(`scheduled cpu ms target=500 ${JSON.stringify(cpu)}`);
    assert.ok(cpu.npc.elapsed < 500, `NPC scheduled elapsed ${cpu.npc.elapsed}ms`);
    assert.ok(cpu.maintenance.elapsed < 500, `maintenance scheduled elapsed ${cpu.maintenance.elapsed}ms`);
  });

  it("bounds maintenance on a large pirate arrival and report backlog", async () => {
    const { db, raw } = sqliteD1();
    await migrateAll(db, fixture());
    const now = Date.now();
    const fleetInsert = raw.prepare(
      "INSERT INTO save_fleets (id, owner_id, target_owner_id, version, doc) VALUES (?, 'npc_pirates', '', 1, ?)",
    );
    for (let index = 0; index < 1_400; index += 1) {
      const id = `synthetic-pirate-${String(index).padStart(4, "0")}`;
      fleetInsert.run(id, JSON.stringify({
        id,
        ownerPlayerId: "npc_pirates",
        originPlanetId: "",
        originPirateBaseId: "missing-base",
        targetPlanetId: null,
        targetPlayerId: null,
        targetCoords: { galaxy: 1, system: 1, slot: 1 },
        mission: "raid",
        ships: {},
        cargo: { metal: 0, crystal: 0, deuterium: 0 },
        departedAt: now - 2,
        arrivesAt: now - 1,
        phase: "outbound",
        reportId: null,
      }));
    }
    const messageInsert = raw.prepare(
      "INSERT INTO save_messages (id, owner_id, defender_id, kind, version, doc) VALUES (?, 'npc_pirates', 'plyr_target', 'report', 1, ?)",
    );
    for (let index = 0; index < 2_800; index += 1) {
      const id = `synthetic-report-${String(index).padStart(4, "0")}`;
      messageInsert.run(id, JSON.stringify({ id, attackerPlayerId: "npc_pirates", defenderPlayerId: "plyr_target" }));
    }
    const store = createD1Store(db);
    const dueCount = () => Number((raw.prepare(
      "SELECT COUNT(*) AS n FROM save_fleets WHERE json_extract(doc, '$.arrivesAt') <= ?",
    ).get(now) as { n: number }).n);
    const boardBefore = raw.prepare("SELECT built_at, doc FROM save_highscores WHERE id = 'board'").get() as
      | { built_at: number; doc: string }
      | undefined;
    const before = dueCount();
    const resolved = new Set<string>();
    const batch = MAINTENANCE_TICK_FLEET_BUDGET;
    for (let pass = 0; pass < 3; pass += 1) {
      const priorIds = new Set((raw.prepare(
        "SELECT id FROM save_fleets WHERE id LIKE 'synthetic-pirate-%'",
      ).all() as Array<{ id: string }>).map((row) => row.id));
      const scope = { kv: store, db, mode: "d1" as const, method: "POST", cpuMs: 0, budget: maintenanceTickBudget(performance.now()) };
      await runWithScope(scope, () => withUniverse(
        (universe) => advanceUniverse(universe, now),
        { maintenance: true },
      ));
      assert.ok(scope.cpuMs < 300, `maintenance CPU ${scope.cpuMs}ms`);
      const after = dueCount();
      assert.equal(before - after, (pass + 1) * batch);
      const nextIds = new Set((raw.prepare(
        "SELECT id FROM save_fleets WHERE id LIKE 'synthetic-pirate-%'",
      ).all() as Array<{ id: string }>).map((row) => row.id));
      const thisPass = [...priorIds].filter((id) => !nextIds.has(id));
      assert.equal(thisPass.length, batch);
      for (const id of thisPass) {
        assert.equal(resolved.has(id), false, `fleet ${id} resolved twice`);
        resolved.add(id);
      }
    }
    assert.equal(resolved.size, 3 * batch);
    assert.equal(dueCount(), 1_400 - 3 * batch);
    assert.equal(Number((raw.prepare("SELECT COUNT(*) AS n FROM save_messages WHERE id LIKE 'synthetic-report-%'").get() as { n: number }).n), 2_800);
    const boardAfter = raw.prepare("SELECT built_at, doc FROM save_highscores WHERE id = 'board'").get() as
      | { built_at: number; doc: string }
      | undefined;
    assert.equal(boardAfter?.built_at, boardBefore?.built_at);
    assert.equal(boardAfter?.doc, boardBefore?.doc);
  });

  it("disbands an overdue pirate raid whose target planet is gone and still drops a resolved player fleet", async () => {
    const source = fixture();
    const home = Object.values(source.planets).find((planet) => planet.ownerPlayerId) ?? Object.values(source.planets)[0]!;
    const now = Date.now();
    const unresolvedId = "pir:missing-target-raid";
    const resolvedId = "plyr:resolved-maintenance-fleet";
    source.fleets[unresolvedId] = {
      id: unresolvedId,
      ownerPlayerId: "npc_pirates",
      originPlanetId: "",
      originPirateBaseId: "pir:missing-origin",
      targetPlanetId: "plyr:unloaded-target",
      targetPlayerId: null,
      targetCoords: { ...home.coords },
      mission: "raid",
      ships: {},
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: now - 2,
      arrivesAt: now - 1,
      phase: "outbound",
      reportId: null,
    };
    source.fleets[resolvedId] = {
      id: resolvedId,
      ownerPlayerId: home.ownerPlayerId,
      originPlanetId: home.id,
      targetPlanetId: home.id,
      targetPlayerId: home.ownerPlayerId,
      targetCoords: { ...home.coords },
      mission: "deploy",
      ships: { scout: 1 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: now - 2,
      arrivesAt: now - 1,
      phase: "outbound",
      reportId: null,
    };
    const { db, raw } = sqliteD1();
    await migrateAll(db, source);
    const store = createD1Store(db);
    const messagesBefore = Number((raw.prepare("SELECT COUNT(*) AS n FROM save_messages").get() as { n: number }).n);
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0, budget: maintenanceTickBudget() },
      () => withUniverse((universe) => advanceUniverse(universe, now), { maintenance: true }),
    );
    const saved = await db.prepare("SELECT id FROM save_fleets WHERE id IN (?, ?)").bind(unresolvedId, resolvedId).all<{ id: string }>();
    assert.deepEqual(saved.results ?? [], []);
    assert.equal(Number((raw.prepare("SELECT COUNT(*) AS n FROM save_messages").get() as { n: number }).n), messagesBefore);
    assert.equal(
      Number((raw.prepare("SELECT COUNT(*) AS n FROM save_messages WHERE doc LIKE ?").get(`%${unresolvedId}%`) as { n: number }).n),
      0,
    );
  });

  function raidDoc(
    id: string,
    now: number,
    patch: Partial<FleetMission> & Pick<FleetMission, "ownerPlayerId" | "phase" | "targetPlanetId">,
  ): FleetMission {
    return {
      id,
      originPlanetId: patch.originPlanetId ?? "",
      originPirateBaseId: patch.originPirateBaseId,
      targetPlayerId: patch.targetPlayerId ?? null,
      targetCoords: patch.targetCoords ?? { galaxy: 1, system: 1, slot: 1 },
      mission: patch.mission ?? "raid",
      ships: patch.ships ?? {},
      cargo: patch.cargo ?? { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: patch.departedAt ?? now - 2,
      arrivesAt: patch.arrivesAt ?? now - 1,
      reportId: patch.reportId ?? null,
      ownerPlayerId: patch.ownerPlayerId,
      phase: patch.phase,
      targetPlanetId: patch.targetPlanetId,
    };
  }

  function insertFleetRow(raw: DatabaseSync, fleet: FleetMission): void {
    raw.prepare(
      "INSERT INTO save_fleets (id, owner_id, target_owner_id, version, doc) VALUES (?, ?, ?, 1, ?)",
    ).run(fleet.id, fleet.ownerPlayerId, fleet.targetPlayerId ?? "", JSON.stringify(fleet));
  }

  it("deletes overdue orphan pirate raids and leaves every other fleet", async () => {
    const source = fixture();
    const home = Object.values(source.planets).find((planet) => planet.ownerPlayerId)!;
    const now = Date.now();
    const { db, raw } = sqliteD1();
    await migrateAll(db, source);
    const messagesBefore = Number((raw.prepare("SELECT COUNT(*) AS n FROM save_messages").get() as { n: number }).n);
    insertFleetRow(raw, raidDoc("orphan-due", now, {
      ownerPlayerId: "npc_pirates",
      phase: "outbound",
      targetPlanetId: "planet-gone",
      originPirateBaseId: "pir-gone",
    }));
    insertFleetRow(raw, raidDoc("orphan-later", now, {
      ownerPlayerId: "npc_pirates",
      phase: "outbound",
      targetPlanetId: "planet-gone",
      arrivesAt: now + 60_000,
    }));
    insertFleetRow(raw, raidDoc("pirate-return", now, {
      ownerPlayerId: "npc_pirates",
      phase: "returning",
      targetPlanetId: "planet-gone",
      originPirateBaseId: "pir-home",
    }));
    insertFleetRow(raw, raidDoc("pirate-live", now, {
      ownerPlayerId: "npc_pirates",
      phase: "outbound",
      targetPlanetId: home.id,
      targetPlayerId: home.ownerPlayerId,
      targetCoords: { ...home.coords },
      originPlanetId: home.id,
    }));
    insertFleetRow(raw, raidDoc("player-missing", now, {
      ownerPlayerId: home.ownerPlayerId,
      phase: "outbound",
      targetPlanetId: "planet-gone",
      originPlanetId: home.id,
      mission: "deploy",
      ships: { scout: 1 },
    }));
    insertFleetRow(raw, raidDoc("pirate-empty-target", now, {
      ownerPlayerId: "npc_pirates",
      phase: "outbound",
      targetPlanetId: "",
    }));
    const result = await disbandOrphanPirateRaids(db, now);
    assert.equal(result.removed, 1);
    assert.equal(result.more, false);
    const left = (raw.prepare(
      "SELECT id FROM save_fleets WHERE id IN ('orphan-due', 'orphan-later', 'pirate-return', 'pirate-live', 'player-missing', 'pirate-empty-target') ORDER BY id",
    ).all() as Array<{ id: string }>).map((row) => row.id);
    assert.deepEqual(left, [
      "orphan-later",
      "pirate-empty-target",
      "pirate-live",
      "pirate-return",
      "player-missing",
    ]);
    assert.equal(Number((raw.prepare("SELECT COUNT(*) AS n FROM save_messages").get() as { n: number }).n), messagesBefore);
  });

  it("respects the orphan raid limit and continues on the next pass", async () => {
    const source = fixture();
    const home = Object.values(source.planets).find((planet) => planet.ownerPlayerId)!;
    const now = Date.now();
    const { db, raw } = sqliteD1();
    await migrateAll(db, source);
    const total = ORPHAN_PIRATE_RAID_LIMIT + 2;
    raw.exec("BEGIN");
    for (let index = 0; index < total; index += 1) {
      insertFleetRow(raw, raidDoc(`orphan-${String(index).padStart(4, "0")}`, now, {
        ownerPlayerId: "npc_pirates",
        phase: "outbound",
        targetPlanetId: "planet-gone",
        arrivesAt: now - total + index,
      }));
    }
    insertFleetRow(raw, raidDoc("keep-return", now, {
      ownerPlayerId: "npc_pirates",
      phase: "returning",
      targetPlanetId: "planet-gone",
    }));
    insertFleetRow(raw, raidDoc("keep-player", now, {
      ownerPlayerId: home.ownerPlayerId,
      phase: "outbound",
      targetPlanetId: "planet-gone",
      originPlanetId: home.id,
      mission: "deploy",
      ships: { scout: 1 },
    }));
    raw.exec("COMMIT");
    const ids = () => (raw.prepare(
      "SELECT id FROM save_fleets WHERE id LIKE 'orphan-%' ORDER BY id",
    ).all() as Array<{ id: string }>).map((row) => row.id);
    const firstPass = await disbandOrphanPirateRaids(db, now);
    assert.equal(firstPass.removed, ORPHAN_PIRATE_RAID_LIMIT);
    assert.equal(firstPass.more, true);
    const afterFirst = ids();
    assert.equal(afterFirst.length, 2);
    assert.deepEqual(afterFirst, [
      `orphan-${String(ORPHAN_PIRATE_RAID_LIMIT).padStart(4, "0")}`,
      `orphan-${String(ORPHAN_PIRATE_RAID_LIMIT + 1).padStart(4, "0")}`,
    ]);
    const secondPass = await disbandOrphanPirateRaids(db, now);
    assert.equal(secondPass.removed, 2);
    assert.equal(secondPass.more, false);
    assert.deepEqual(ids(), []);
    assert.equal(Number((raw.prepare("SELECT COUNT(*) AS n FROM save_fleets WHERE id = 'keep-return'").get() as { n: number }).n), 1);
    assert.equal(Number((raw.prepare("SELECT COUNT(*) AS n FROM save_fleets WHERE id = 'keep-player'").get() as { n: number }).n), 1);
    assert.equal(Number((raw.prepare("SELECT COUNT(*) AS n FROM save_messages WHERE doc LIKE '%orphan-%'").get() as { n: number }).n), 0);
  });

  it("still fights a pirate raid whose planet exists and leaves the next orphan batch", async () => {
    const source = fixture();
    const home = Object.values(source.planets).find((planet) => planet.ownerPlayerId)!;
    const now = Date.now();
    const base = createPirateBase(source.seed ?? source.id, home.coords.galaxy, home.coords.system, 15, now);
    base.ships = { ...emptyFleetShips(), scout: 20 };
    base.nextRaidAt = now + 86_400_000;
    base.lastGrewAt = now;
    base.lastFreeSpawnAt = now;
    source.pirateBases = { [base.id]: base };
    source.alienBases = {};
    const { db, raw } = sqliteD1();
    await migrateAll(db, source);
    const total = ORPHAN_PIRATE_RAID_LIMIT + 1;
    raw.exec("BEGIN");
    for (let index = 0; index < total; index += 1) {
      insertFleetRow(raw, raidDoc(`batch-${String(index).padStart(4, "0")}`, now, {
        ownerPlayerId: "npc_pirates",
        phase: "outbound",
        targetPlanetId: "planet-gone",
        arrivesAt: now - total + index,
        originPirateBaseId: base.id,
      }));
    }
    insertFleetRow(raw, raidDoc("live-raid", now, {
      ownerPlayerId: "npc_pirates",
      phase: "outbound",
      targetPlanetId: home.id,
      targetPlayerId: home.ownerPlayerId,
      targetCoords: { ...home.coords },
      originPlanetId: "",
      originPirateBaseId: base.id,
      ships: { scout: 4 },
      arrivesAt: now - 1,
    }));
    raw.exec("COMMIT");
    const store = createD1Store(db);
    const pass = () => runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0, budget: maintenanceTickBudget(performance.now()) },
      () => withUniverse((universe) => advanceUniverse(universe, now), { maintenance: true }),
    );
    await pass();
    const orphanLeft = Number((raw.prepare("SELECT COUNT(*) AS n FROM save_fleets WHERE id LIKE 'batch-%'").get() as { n: number }).n);
    assert.equal(orphanLeft, 1);
    assert.equal(
      (raw.prepare("SELECT id FROM save_fleets WHERE id LIKE 'batch-%'").get() as { id: string }).id,
      `batch-${String(ORPHAN_PIRATE_RAID_LIMIT).padStart(4, "0")}`,
    );
    const fought = Number((raw.prepare(
      "SELECT COUNT(*) AS n FROM save_messages WHERE kind = 'report' AND doc LIKE '%live-raid%'",
    ).get() as { n: number }).n);
    assert.equal(fought, 1);
    assert.equal(Number((raw.prepare(
      "SELECT COUNT(*) AS n FROM save_messages WHERE doc LIKE '%batch-%'",
    ).get() as { n: number }).n), 0);
    await pass();
    assert.equal(Number((raw.prepare("SELECT COUNT(*) AS n FROM save_fleets WHERE id LIKE 'batch-%'").get() as { n: number }).n), 0);
    assert.equal(Number((raw.prepare(
      "SELECT COUNT(*) AS n FROM save_messages WHERE doc LIKE '%batch-%'",
    ).get() as { n: number }).n), 0);
  });

  it("caps overdue pirate raids in SQL and leaves the other fleets", async () => {
    const source = fixture();
    const home = Object.values(source.planets).find((planet) => planet.ownerPlayerId)!;
    const now = Date.now();
    const { db, raw } = sqliteD1();
    await migrateAll(db, source);
    const overdue = now - MAINTENANCE_INTERVAL_MS - 60_000;
    const rows: FleetMission[] = [
      raidDoc("base-old", now, {
        ownerPlayerId: "npc_pirates",
        phase: "outbound",
        targetPlanetId: home.id,
        originPlanetId: "pir-base-a",
        originPirateBaseId: "pir-base-a",
        arrivesAt: overdue,
      }),
      raidDoc("base-new", now, {
        ownerPlayerId: "npc_pirates",
        phase: "outbound",
        targetPlanetId: home.id,
        originPlanetId: "pir-base-a",
        originPirateBaseId: "pir-base-a",
        arrivesAt: overdue + 1_000,
      }),
      raidDoc("planet-0", now, {
        ownerPlayerId: "npc_pirates",
        phase: "outbound",
        targetPlanetId: home.id,
        originPlanetId: "pir-base-b",
        arrivesAt: overdue + 2_000,
      }),
      raidDoc("planet-1", now, {
        ownerPlayerId: "npc_pirates",
        phase: "outbound",
        targetPlanetId: home.id,
        originPlanetId: "pir-base-c",
        arrivesAt: overdue + 3_000,
      }),
      raidDoc("planet-2", now, {
        ownerPlayerId: "npc_pirates",
        phase: "outbound",
        targetPlanetId: home.id,
        originPlanetId: "pir-base-d",
        arrivesAt: overdue + 4_000,
      }),
      raidDoc("planet-drop", now, {
        ownerPlayerId: "npc_pirates",
        phase: "outbound",
        targetPlanetId: home.id,
        originPlanetId: "pir-base-e",
        arrivesAt: overdue + 5_000,
      }),
      raidDoc("not-overdue", now, {
        ownerPlayerId: "npc_pirates",
        phase: "outbound",
        targetPlanetId: home.id,
        originPlanetId: "pir-base-a",
        arrivesAt: now - MAINTENANCE_INTERVAL_MS,
      }),
      raidDoc("pirate-return", now, {
        ownerPlayerId: "npc_pirates",
        phase: "returning",
        targetPlanetId: home.id,
        originPlanetId: "pir-base-a",
        arrivesAt: overdue,
      }),
      raidDoc("player-old", now, {
        ownerPlayerId: home.ownerPlayerId,
        phase: "outbound",
        targetPlanetId: "planet-gone",
        originPlanetId: home.id,
        mission: "deploy",
        arrivesAt: overdue,
      }),
    ];
    const messagesBefore = Number((raw.prepare("SELECT COUNT(*) AS n FROM save_messages").get() as { n: number }).n);
    raw.exec("BEGIN");
    for (const fleet of rows) insertFleetRow(raw, fleet);
    raw.exec("COMMIT");
    const result = await capOverduePirateRaids(db, now);
    assert.equal(result.removed, 3);
    assert.equal(result.more, false);
    const left = (raw.prepare(
      "SELECT id FROM save_fleets WHERE id IN ('base-old', 'base-new', 'planet-0', 'planet-1', 'planet-2', 'planet-drop', 'not-overdue', 'pirate-return', 'player-old') ORDER BY id",
    ).all() as Array<{ id: string }>).map((row) => row.id);
    assert.deepEqual(left, [
      "base-old",
      "not-overdue",
      "pirate-return",
      "planet-0",
      "planet-1",
      "player-old",
    ]);
    assert.equal(Number((raw.prepare("SELECT COUNT(*) AS n FROM save_messages").get() as { n: number }).n), messagesBefore);
  });

  it("respects the overdue raid cap limit and continues on the next pass", async () => {
    const source = fixture();
    const home = Object.values(source.planets).find((planet) => planet.ownerPlayerId)!;
    const now = Date.now();
    const { db, raw } = sqliteD1();
    await migrateAll(db, source);
    const total = ORPHAN_PIRATE_RAID_LIMIT + 2;
    raw.exec("BEGIN");
    for (let index = 0; index < total; index += 1) {
      insertFleetRow(raw, raidDoc(`cap-${String(index).padStart(4, "0")}`, now, {
        ownerPlayerId: "npc_pirates",
        phase: "outbound",
        targetPlanetId: home.id,
        originPlanetId: "pir-base-limit",
        arrivesAt: now - MAINTENANCE_INTERVAL_MS - (total - index),
      }));
    }
    raw.exec("COMMIT");
    const ids = () => (raw.prepare(
      "SELECT id FROM save_fleets WHERE id LIKE 'cap-%' ORDER BY id",
    ).all() as Array<{ id: string }>).map((row) => row.id);
    const firstPass = await capOverduePirateRaids(db, now);
    assert.equal(firstPass.removed, ORPHAN_PIRATE_RAID_LIMIT);
    assert.equal(firstPass.more, true);
    assert.deepEqual(ids(), [
      "cap-0000",
      `cap-${String(ORPHAN_PIRATE_RAID_LIMIT + 1).padStart(4, "0")}`,
    ]);
    const secondPass = await capOverduePirateRaids(db, now);
    assert.equal(secondPass.removed, 1);
    assert.equal(secondPass.more, false);
    assert.deepEqual(ids(), ["cap-0000"]);
  });

  it("loads an old row save through the NPC page without resetting progress", async () => {
    const raw = JSON.parse(
      readFileSync(fileURLToPath(new URL("./fixtures/pre-row-save.json", import.meta.url)), "utf8"),
    ) as UniverseState;
    assert.equal(raw.npcPlayerPageCursor, undefined);
    const migrated = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(migrated.didReset, false);
    assert.equal(migrated.universe.fleets.flt_fixture_outbound?.ships.scout, 4);
    assert.equal(migrated.universe.fleets.flt_fixture_outbound?.phase, "outbound");
    assert.equal(migrated.universe.planets.plnt_fixture_row?.resources.metal, 123456);
    assert.equal(migrated.universe.planets.plnt_fixture_row?.buildings.metalMine, 7);
    assert.equal(migrated.universe.players.plyr_fixture_row?.research.energyTech, 3);

    const { db } = sqliteD1();
    await migrateAll(db, migrated.universe);
    const store = createD1Store(db);
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          assert.equal(universe.id, "uni_fixture_pre_row");
          assert.equal(universe.players.plyr_fixture_row?.research.energyTech, 3);
          assert.equal(universe.planets.plnt_fixture_row?.resources.metal, 123456);
          assert.equal(universe.planets.plnt_fixture_row?.buildings.metalMine, 7);
          const scratch = structuredClone(universe);
          const owner = scratch.players.plyr_fixture_row!;
          const planet = scratch.planets.plnt_fixture_row!;
          owner.createdAt = 1;
          planet.buildings = { ...planet.buildings, metalMine: 30, crystalMine: 30, solarPlant: 30 };
          const now = planet.lastTickAt + 60_000;
          let planetHit = false;
          for (let n = 0; n < 60; n += 1) {
            const base = createPirateBase(scratch.seed ?? scratch.id, 1, 1, 8, now, n);
            base.lastRaidAt = now - 1;
            const target = pickRaidTarget(scratch, base, now, "pirate");
            if (target?.kind !== "planet") continue;
            planetHit = true;
            assert.equal(target.planet.ownerPlayerId, owner.id);
            assert.equal(Boolean(scratch.players[target.planet.ownerPlayerId]), true);
            assert.equal(target.planet.id, planet.id);
            break;
          }
          assert.equal(planetHit, true);
          assert.equal(universe.planets.plnt_fixture_row?.buildings.metalMine, 7);
        }, { npc: true }),
    );
    const kept = await loadWorkingSet(db, { full: true });
    const again = migrateOrResetUniverse(structuredClone(kept.universe));
    assert.equal(again.didReset, false);
    assert.equal(again.universe.fleets.flt_fixture_outbound?.ships.scout, 4);
    assert.equal(again.universe.fleets.flt_fixture_outbound?.phase, "outbound");
    assert.equal(again.universe.planets.plnt_fixture_row?.resources.metal, 123456);
    assert.equal(again.universe.planets.plnt_fixture_row?.buildings.metalMine, 7);
    assert.equal(again.universe.players.plyr_fixture_row?.research.energyTech, 3);
  });

  it("resolves a pirate raid dispatched on the paginated NPC path exactly once", async () => {
    const NOW = 1_700_000_000_000;
    const { db, raw } = sqliteD1();
    const source = createUniverse("Paged raid", 8, 8, { lazySeed: true });
    if (source.seedCursor) source.seedCursor.done = true;
    source.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    const { player } = joinUniverse(source, "Defender", NOW - 10 * 86_400_000);
    player.createdAt = NOW - 10 * 86_400_000;
    const body = source.planets[player.homePlanetId]!;
    body.buildings = {
      ...body.buildings,
      metalMine: 20,
      crystalMine: 20,
      solarPlant: 20,
      metalStorage: 20,
      crystalStorage: 20,
      deutTank: 20,
    };
    body.defenses = emptyDefenses();
    body.ships = { ...emptyFleetShips(), hauler: 80 };
    body.resources = { metal: 80_000, crystal: 40_000, deuterium: 20_000 };
    graduateNewbieProtection(source, player);
    assert.ok(empirePoints(source, player) >= NEWBIE_PROTECTION_POINTS);
    const base = createPirateBase(
      source.seed ?? source.id,
      body.coords.galaxy,
      Math.min(MAP_SYSTEMS, body.coords.system + 1),
      2,
      NOW,
    );
    base.ships = { ...emptyFleetShips(), hauler: 400 };
    base.nextRaidAt = NOW;
    base.lastRaidAt = NOW - 1;
    base.lastGrewAt = NOW;
    base.lastFreeSpawnAt = NOW;
    source.pirateBases = { [base.id]: base };
    source.alienBases = {};
    await migrateAll(db, source);

    const insert = raw.prepare("INSERT INTO save_players (id, version, doc) VALUES (?, 1, ?)");
    for (let index = 0; index < NPC_PLAYER_PAGE + 15; index += 1) {
      const id = `z_page_${String(index).padStart(3, "0")}`;
      insert.run(
        id,
        JSON.stringify({
          id,
          name: id,
          planetIds: [],
          homePlanetId: "",
          activePlanetId: "",
          eventLog: [],
        }),
      );
    }
    const lateId = `z_page_${String(NPC_PLAYER_PAGE + 14).padStart(3, "0")}`;
    const store = createD1Store(db);
    let fleetId = "";
    let arrivesAt = 0;
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((loaded) => {
          assert.equal(Object.keys(loaded.players).length, NPC_PLAYER_PAGE);
          assert.equal(Boolean(loaded.players[player.id]), true);
          assert.equal(loaded.players[lateId], undefined);
          assert.equal(typeof loaded.npcPlayerPageCursor, "string");
          assert.equal(Boolean(loaded.skipNpcRaids), false);
          loaded.skipPirateTopUp = true;
          loaded.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
          tickPirates(loaded, NOW);
          const fleets = Object.values(loaded.fleets).filter(
            (fleet) => fleet.ownerPlayerId === "npc_pirates" && fleet.targetPlayerId === player.id,
          );
          assert.equal(fleets.length, 1);
          const fleet = fleets[0]!;
          assert.equal(fleet.mission, "raid");
          assert.equal(fleet.phase, "outbound");
          assert.equal(fleet.originPirateBaseId, base.id);
          assert.ok(fleet.arrivesAt > fleet.departedAt);
          assert.equal(loaded.pirateBases?.[base.id]?.recentRaidTargets?.[body.id], NOW);
          assert.equal(
            Object.values(loaded.reports ?? {}).filter((report) => report.missionId === base.id).length,
            0,
          );
          fleetId = fleet.id;
          arrivesAt = fleet.arrivesAt;
        }, { npc: true }),
    );

    const reportsForBase = (loaded: UniverseState) =>
      Object.values(loaded.reports ?? {}).filter((report) => report.missionId === base.id);

    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((loaded) => {
          assert.equal(loaded.fleets[fleetId]?.phase, "outbound");
          assert.equal(loaded.fleets[fleetId]?.targetPlayerId, player.id);
          loaded.skipPirateTopUp = true;
          loaded.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
          advanceUniverse(loaded, arrivesAt);
          assert.equal(reportsForBase(loaded).length, 1);
          assert.notEqual(loaded.fleets[fleetId]?.phase, "outbound");
        }, { playerIds: [player.id] }),
    );

    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((loaded) => {
          loaded.skipPirateTopUp = true;
          loaded.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
          const before = reportsForBase(loaded).map((report) => report.id).sort();
          assert.equal(before.length, 1);
          advanceUniverse(loaded, arrivesAt);
          assert.deepEqual(reportsForBase(loaded).map((report) => report.id).sort(), before);
          assert.notEqual(loaded.fleets[fleetId]?.phase, "outbound");
        }, { playerIds: [player.id] }),
    );
  });

  it("saves battle debris for npc and player fights without blowing the query budget", async () => {
    const { db: inner } = sqliteD1();
    const source = fixture();
    source.asteroids = {
      ...(source.asteroids ?? {}),
      "ast-keep": {
        id: "ast-keep",
        coords: { galaxy: 3, system: 12, slot: 15 },
        metal: 9,
        crystal: 1,
        deuterium: 0,
        richness: 2,
      },
    };
    source.debris = {
      ...(source.debris ?? {}),
      "deb-keep": { coords: { galaxy: 3, system: 12, slot: 14 }, metal: 15, crystal: 4 },
    };
    await migrateAll(inner, source);
    const db = subrequestD1(inner, 50);
    const store = createD1Store(db);
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    db.reset();
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          const now = 1_700_000_100_000;
          const home = universe.planets[alpha.homePlanetId]!;
          const planet: PlanetState = {
            ...home,
            id: "battle-world",
            name: "Battle",
            ownerPlayerId: alpha.id,
            coords: { galaxy: 3, system: 12, slot: 2 },
            moonId: null,
            parentPlanetId: null,
            ships: emptyFleetShips(),
            defenses: emptyDefenses(),
            resources: { metal: 100, crystal: 50, deuterium: 10 },
          };
          planet.ships.scout = 2;
          planet.defenses.laserBattery = 10;
          universe.planets[planet.id] = planet;
          const raider = createPirateBase(universe.seed ?? universe.id, 3, 12, 8, now, 0);
          raider.ships = emptyFleetShips();
          raider.ships.interceptor = 40;
          raider.defenses = emptyDefenses();
          universe.pirateBases![raider.id] = raider;
          applyNpcRaidOnPlanet(universe, raider, planet, now, "pirate", () => {});

          const pirate = createPirateBase(universe.seed ?? universe.id, 3, 12, 5, now, 0);
          pirate.ships = emptyFleetShips();
          pirate.ships.scout = 2;
          pirate.defenses = emptyDefenses();
          pirate.defenses.laserBattery = 10;
          universe.pirateBases![pirate.id] = pirate;
          const ships = emptyFleetShips();
          ships.interceptor = 30;
          resolvePirateRaidArrival(
            universe,
            {
              id: "hit-pirate",
              ownerPlayerId: alpha.id,
              originPlanetId: home.id,
              targetPlanetId: null,
              targetPlayerId: null,
              targetPirateBaseId: pirate.id,
              targetCoords: { ...pirate.coords },
              mission: "pirateRaid",
              ships,
              cargo: { metal: 0, crystal: 0, deuterium: 0 },
              departedAt: now,
              arrivesAt: now,
              phase: "outbound",
              reportId: null,
            },
            now + 1,
          );

          const left = createPirateBase(universe.seed ?? universe.id, 3, 12, 6, now, 0, "coal-a");
          const right = createPirateBase(universe.seed ?? universe.id, 3, 12, 7, now, 0, "coal-b");
          left.ships = emptyFleetShips();
          left.ships.interceptor = 20;
          left.defenses = emptyDefenses();
          right.ships = emptyFleetShips();
          right.ships.scout = 3;
          right.defenses = emptyDefenses();
          right.defenses.laserBattery = 8;
          universe.pirateBases![left.id] = left;
          universe.pirateBases![right.id] = right;
          applyNpcRaidOnNpc(universe, left, right, now + 2, () => {}, () => {});
        }, { playerIds: [alpha.id] }),
    );
    const queries = db.count();
    assert.ok(queries > 0 && queries <= 20, `normal request used ${queries} queries`);
    const loaded = await loadWorkingSet(inner, { full: true });
    assert.equal(loaded.universe.asteroids?.["ast-keep"]?.metal, 9);
    assert.equal(loaded.universe.debris?.["deb-keep"]?.metal, 15);
    assert.equal(loaded.universe.debris?.["deb-keep"]?.crystal, 4);
    assert.ok((loaded.universe.debris?.["3:12:2"]?.metal ?? 0) > 0, "npc raid debris missing");
    assert.ok((loaded.universe.debris?.["3:12:5"]?.metal ?? 0) > 0, "player raid debris missing");
    assert.ok((loaded.universe.debris?.["3:12:7"]?.metal ?? 0) > 0, "npc versus npc debris missing");
  });

  it("rolls a mid-save conflict back with no partial write and no double apply", async () => {
    const { db, raw } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const store = createD1Store(db);
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const homeId = alpha.homePlanetId;
    await assert.rejects(
      () =>
        runWithScope(
          { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
          () =>
            withUniverse((universe) => {
              const player = universe.players[alpha.id]!;
              player.starshards = (player.starshards ?? 0) + 1;
              const home = universe.planets[homeId]!;
              home.buildings = { ...home.buildings, metalMine: (home.buildings.metalMine ?? 0) + 1 };
              raw.prepare("UPDATE save_planets SET version = version + 1 WHERE id = ?").run(homeId);
            }, { playerIds: [alpha.id] }),
        ),
      /Row changed/,
    );
    const loaded = await loadWorkingSet(db, { full: true });
    assert.equal(loaded.universe.players[alpha.id]?.starshards, 42);
    assert.equal(loaded.universe.planets[homeId]?.buildings.metalMine, 4);
  });

  it("writes rows back into the legacy kv save", async () => {
    const previous = process.env.STARHOLD_ROW_SAVE;
    const { db } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const store = createD1Store(db);
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    try {
      await runWithScope(
        { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
        () =>
          withUniverse((universe) => {
            universe.players[alpha.id]!.starshards = 999;
          }, { playerIds: [alpha.id] }),
      );
      const copied = await rollbackRowsToLegacy(db, store);
      let page = copied;
      while (!page.done) page = await rollbackRowsToLegacy(db, store);
      assert.ok(page.players >= 2);
      const base = `starhold:universe:v${UNIVERSE_SCHEMA_VERSION}`;
      const slice = await store.get<{ player: { starshards: number }; planets: Record<string, unknown> }>(
        `${base}:player:${alpha.id}`,
      );
      assert.equal(slice?.player.starshards, 999);
      assert.ok(slice?.planets[alpha.homePlanetId]);
      process.env.STARHOLD_ROW_SAVE = "legacy";
      resetMemoryUniverse();
      await runWithScope(
        { kv: store, db, mode: "d1", method: "GET", cpuMs: 0 },
        () =>
          withUniverseRead((universe) => {
            assert.equal(universe.players[alpha.id]?.starshards, 999);
          }, { playerIds: [alpha.id] }),
      );
    } finally {
      if (previous == null) delete process.env.STARHOLD_ROW_SAVE;
      else process.env.STARHOLD_ROW_SAVE = previous;
      resetMemoryUniverse();
    }
  });

  it("adds a new commander to the cached highscore board immediately", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const store = createD1Store(db);
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          joinUniverse(universe, "NewHand");
        }, { catalog: true }),
    );
    const board = await db
      .prepare("SELECT doc FROM save_highscores WHERE id = 'board'")
      .bind()
      .first<{ doc: string }>();
    assert.match(board?.doc ?? "", /NewHand/);
  });

  it("includes a joining commander in their response and the existing roster", async () => {
    resetMemoryUniverse();
    const { db, raw } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const existing = Object.values(source.players).find((player) => player.name === "OldHand")!;
    // Reproduce a live first join before maintenance has created the board.
    // The request scopes are separate, matching the Workers fetch lifecycle.
    raw.prepare("DELETE FROM save_highscores WHERE id = 'board'").run();
    const store = createD1Store(db);
    const app = createApp();
    const request = (method: string, fn: () => Promise<unknown>) =>
      runWithScope({ kv: store, db, mode: "d1", method, cpuMs: 0 }, fn);
    const joined = await request("POST", async () => {
        const response = await app.request("/api/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "NewHand" }),
        });
        assert.equal(response.status, 200);
        const joined = (await response.json()) as PlayerView;
        assert.ok(joined.roster.some(
          (entry) => entry.id === joined.player.id && entry.planetId === joined.player.homePlanetId,
        ));
        return joined;
    });
    // Workers create a fresh request scope for every fetch. Re-read the
    // board from D1 as an existing player would on its next /api/state.
    const existingResponse = await request("GET", () => app.request(
      `/api/state?playerId=${encodeURIComponent(existing.id)}`,
    ));
    assert.equal(existingResponse.status, 200);
    const existingView = (await existingResponse.json()) as PlayerView;
    assert.ok(existingView.roster.some(
      (entry) => entry.id === joined.player.id && entry.planetId === joined.player.homePlanetId,
    ));
  });

  it("an existing roster shows a joiner's current points after the joiner changes", async () => {
    resetMemoryUniverse();
    const { db } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const existing = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const store = createD1Store(db);
    const app = createApp();
    const previousHooks = process.env.ALLOW_E2E_HOOKS;
    process.env.ALLOW_E2E_HOOKS = "1";
    const request = (method: string, path: string, body?: unknown) =>
      runWithScope({ kv: store, db, mode: "d1", method, cpuMs: 0 }, () =>
        app.request(path, body === undefined ? { method } : {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    try {
      const join = await request("POST", "/api/join", { name: "Rival" });
      assert.equal(join.status, 200);
      const rival = (await join.json()) as PlayerView;
      // Same path as the Workers e2e: the rival graduates, then the existing
      // player reloads and needs the rival as an attackable fleet target.
      const grad = await request("POST", "/api/e2e/graduate-newbie", { playerId: rival.player.id });
      assert.equal(grad.status, 200);
      const { points } = (await grad.json()) as { points: number };
      assert.ok(points >= NEWBIE_PROTECTION_POINTS);
      const state = await request("GET", `/api/state?playerId=${encodeURIComponent(existing.id)}`);
      assert.equal(state.status, 200);
      const view = (await state.json()) as PlayerView;
      const entry = view.roster.find((row) => row.id === rival.player.id);
      assert.equal(entry?.planetId, rival.player.homePlanetId);
      assert.ok((entry?.pointsHint ?? 0) >= NEWBIE_PROTECTION_POINTS, `stale pointsHint ${entry?.pointsHint}`);
    } finally {
      if (previousHooks == null) delete process.env.ALLOW_E2E_HOOKS;
      else process.env.ALLOW_E2E_HOOKS = previousHooks;
    }
  });

  it("keeps a write made without player ids (e2e grant) for an existing player", async () => {
    resetMemoryUniverse();
    const { db } = sqliteD1();
    await migrateAll(db, fixture());
    const store = createD1Store(db);
    const app = createApp();
    const previous = process.env.STARHOLD_E2E;
    process.env.STARHOLD_E2E = "1";
    const request = (method: string, path: string, body?: unknown) =>
      runWithScope({ kv: store, db, mode: "d1", method, cpuMs: 0 }, () =>
        app.request(path, body === undefined ? { method } : {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    try {
      const join = await request("POST", "/api/join", { name: "Granted" });
      const joined = (await join.json()) as PlayerView;
      const grant = await request("POST", "/api/e2e/grant", {
        playerId: joined.player.id,
        resources: { metal: 800 },
      });
      assert.equal(grant.status, 200);
      const state = await request("GET", `/api/state?playerId=${encodeURIComponent(joined.player.id)}`);
      const view = (await state.json()) as PlayerView;
      assert.ok(view.planet.resources.metal >= 800, `grant lost: metal ${view.planet.resources.metal}`);

      const occupierJoin = await request("POST", "/api/join", { name: "Occupier" });
      assert.equal(occupierJoin.status, 200);
      const occupier = (await occupierJoin.json()) as PlayerView;
      const occupied = await request("POST", "/api/e2e/grant", {
        playerId: joined.player.id,
        occupyNonMini: true,
        occupierPlayerId: occupier.player.id,
      });
      assert.equal(occupied.status, 200);
      const occupiedView = (await occupied.json()) as PlayerView;
      assert.equal(occupiedView.planet.flags?.mini, undefined);
      assert.equal(occupiedView.occupation?.occupierPlayerId, occupier.player.id);
      const blocked = await request("POST", "/api/upgrade", {
        playerId: joined.player.id,
        planetId: occupiedView.planet.id,
        buildingId: "metalMine",
      });
      assert.equal(blocked.status, 400);
      const blockedBody = (await blocked.json()) as { error: string };
      assert.equal(blockedBody.error, "Construction blocked while planet is occupied.");
    } finally {
      if (previous == null) delete process.env.STARHOLD_E2E;
      else process.env.STARHOLD_E2E = previous;
    }
  });

  it("does not expose e2e grant in Workers when e2e hooks are off", async () => {
    const previousRuntime = process.env.STARHOLD_RUNTIME;
    const previousE2E = process.env.STARHOLD_E2E;
    const previousHooks = process.env.ALLOW_E2E_HOOKS;
    process.env.STARHOLD_RUNTIME = "workers";
    delete process.env.STARHOLD_E2E;
    delete process.env.ALLOW_E2E_HOOKS;
    try {
      const response = await createApp().request("/api/e2e/grant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId: "player",
          occupyNonMini: true,
          occupierPlayerId: "occupier",
        }),
      });
      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), {
        error: "Not found",
        path: "/api/e2e/grant",
      });
    } finally {
      if (previousRuntime == null) delete process.env.STARHOLD_RUNTIME;
      else process.env.STARHOLD_RUNTIME = previousRuntime;
      if (previousE2E == null) delete process.env.STARHOLD_E2E;
      else process.env.STARHOLD_E2E = previousE2E;
      if (previousHooks == null) delete process.env.ALLOW_E2E_HOOKS;
      else process.env.ALLOW_E2E_HOOKS = previousHooks;
    }
  });

  it("writes the loot a raid takes from a victim planet that is otherwise untouched", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const bravo = Object.values(source.players).find((player) => player.name === "Other")!;
    const origin = source.planets[alpha.homePlanetId]!;
    const target = source.planets[bravo.homePlanetId]!;
    target.ships = { hauler: 0 };
    target.defenses = {} as PlanetState["defenses"];
    target.resources = { metal: 50_000, crystal: 50_000, deuterium: 50_000 };
    const now = Date.now();
    source.fleets["fleet-loot"] = {
      id: "fleet-loot",
      ownerPlayerId: alpha.id,
      originPlanetId: origin.id,
      targetPlanetId: target.id,
      targetPlayerId: bravo.id,
      targetCoords: target.coords,
      mission: "raid",
      ships: { hauler: 5 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: now - 60_000,
      arrivesAt: now - 1_000,
      phase: "outbound",
      reportId: null,
    };
    await migrateAll(db, source);
    const store = createD1Store(db);
    let before = 0;
    let after = 0;
    let carried = 0;
    await runWithScope({ kv: store, db, mode: "d1", method: "POST", cpuMs: 0 }, () =>
      withUniverse((universe) => {
        const victim = universe.planets[target.id]!;
        before = victim.resources.metal + victim.resources.crystal + victim.resources.deuterium;
        advanceUniverse(universe, Date.now());
        const fleet = universe.fleets["fleet-loot"]!;
        carried = fleet.cargo.metal + fleet.cargo.crystal + fleet.cargo.deuterium;
        const looted = universe.planets[target.id]!;
        after = looted.resources.metal + looted.resources.crystal + looted.resources.deuterium;
      }, { playerIds: [alpha.id] }),
    );
    assert.ok(carried > 0, "raid carried no loot");
    assert.ok(after < before, "raid took nothing in memory");
    const stored = await loadWorkingSet(db, { playerIds: [bravo.id] });
    const res = stored.universe.planets[target.id]!.resources;
    const total = res.metal + res.crystal + res.deuterium;
    assert.ok(total <= after + 1, `victim kept loot: stored ${total}, after raid ${after}, carried ${carried}`);
  });

  it("writes a build cost deduction", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const home = source.planets[alpha.homePlanetId]!;
    home.resources = { metal: 100_000, crystal: 100_000, deuterium: 100_000 };
    home.buildQueue = [];
    await migrateAll(db, source);
    const store = createD1Store(db);
    let spent = 0;
    await runWithScope({ kv: store, db, mode: "d1", method: "POST", cpuMs: 0 }, () =>
      withUniverse((universe) => {
        const result = queueBuildingUpgrade(universe, alpha.id, "metalMine", Date.now(), home.id);
        assert.ok(result.ok, JSON.stringify(result));
        spent = universe.planets[home.id]!.resources.metal;
      }, { playerIds: [alpha.id] }),
    );
    assert.ok(spent < 100_000);
    const stored = await loadWorkingSet(db, { playerIds: [alpha.id] });
    assert.ok(stored.universe.planets[home.id]!.resources.metal <= spent + 1, "build cost not saved");
  });

  it("writes harvested debris delivered home when only the planet's resources change", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const home = source.planets[alpha.homePlanetId]!;
    home.resources = { metal: 1_000, crystal: 1_000, deuterium: 0 };
    const now = Date.now();
    source.fleets["fleet-harvest"] = {
      id: "fleet-harvest",
      ownerPlayerId: alpha.id,
      originPlanetId: home.id,
      targetPlanetId: null,
      targetPlayerId: null,
      targetCoords: { ...home.coords, slot: 16 },
      mission: "harvest",
      ships: { recycler: 1 },
      cargo: { metal: 7_000, crystal: 3_000, deuterium: 0 },
      departedAt: now - 120_000,
      arrivesAt: now - 1_000,
      phase: "returning",
      reportId: null,
    } as unknown as FleetMission;
    await migrateAll(db, source);
    const store = createD1Store(db);
    await runWithScope({ kv: store, db, mode: "d1", method: "POST", cpuMs: 0 }, () =>
      withUniverse((universe) => {
        advanceUniverse(universe, Date.now());
        assert.equal(universe.fleets["fleet-harvest"], undefined);
        assert.ok(universe.planets[home.id]!.resources.metal >= 8_000);
      }, { playerIds: [alpha.id] }),
    );
    const stored = await loadWorkingSet(db, { playerIds: [alpha.id] });
    assert.ok(stored.universe.planets[home.id]!.resources.metal >= 8_000, "harvest delivery lost");
  });

  it("stays inside the D1 query budget", async () => {
    const { db: inner } = sqliteD1();
    let n = 0;
    const db: D1Like & { take(): number } = {
      take() {
        const value = n;
        n = 0;
        return value;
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
            n += 1;
            return bound.first<T>();
          },
          async all<T>() {
            n += 1;
            return bound.all<T>();
          },
          async run() {
            n += 1;
            return bound.run();
          },
        };
        return api;
      },
      batch(statements) {
        return inner.batch(statements);
      },
    };
    const source = fixture();
    await migrateAll(db, source);
    db.take();
    const store = createD1Store(db);
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const bravo = Object.values(source.players).find((player) => player.name === "Other")!;
    const home = source.planets[alpha.homePlanetId]!;
    const count = async (run: () => Promise<void>) => {
      db.take();
      await runWithScope({ kv: store, db, mode: "d1", method: "POST", cpuMs: 0 }, run);
      return db.take();
    };
    const state = await count(() =>
      withUniverseRead(() => undefined, { playerIds: [alpha.id], galaxy: home.coords.galaxy, system: home.coords.system }),
    );
    const galaxy = await count(() =>
      withUniverseRead(() => undefined, { playerIds: [alpha.id], galaxy: 2, system: 9 }),
    );
    const upgrade = await count(() =>
      withUniverse((universe) => {
        const planet = universe.planets[home.id]!;
        planet.resources = { metal: 9_000_000, crystal: 9_000_000, deuterium: 9_000_000 };
        queueBuildingUpgrade(universe, alpha.id, "metalMine", Date.now(), home.id);
      }, { playerIds: [alpha.id] }),
    );
    const two = await count(() =>
      withUniverse((universe) => {
        universe.players[alpha.id]!.name = "OldHand2";
      }, { playerIds: [alpha.id, bravo.id] }),
    );
    const join = await count(() =>
      withUniverse((universe) => {
        joinUniverse(universe, "BudgetHand");
      }, { catalog: true }),
    );
    const npcStarted = performance.now();
    const npc = await count(() =>
      withUniverse((universe) => {
        tickPirates(universe, Date.now());
      }, { npc: true }),
    );
    const npcCpu = performance.now() - npcStarted;
    const migrationDb = sqliteD1();
    let migrationQueries = 0;
    const migrationCounter: D1Like = {
      prepare(sql: string): D1Stmt {
        const stmt = migrationDb.db.prepare(sql);
        let bound: D1Stmt = stmt;
        const api: D1Stmt = {
          bind(...values: unknown[]) {
            bound = stmt.bind(...values);
            return api;
          },
          async first<T>() {
            migrationQueries += 1;
            return bound.first<T>();
          },
          async all<T>() {
            migrationQueries += 1;
            return bound.all<T>();
          },
          async run() {
            migrationQueries += 1;
            return bound.run();
          },
        };
        return api;
      },
      batch(statements) {
        return migrationDb.db.batch(statements);
      },
    };
    await ensureRowTables(migrationCounter);
    migrationQueries = 0;
    await migrateChunk(migrationCounter, fixture());
    const migration = migrationQueries;
    const table = { state, galaxy, upgrade, two, join, npc, migration, npcCpu: Number(npcCpu.toFixed(2)) };
    console.log(`query counts ${JSON.stringify(table)}`);
    assert.ok(state <= 20, `state ${state}`);
    assert.ok(galaxy <= 20, `galaxy ${galaxy}`);
    assert.ok(upgrade <= 20, `upgrade ${upgrade}`);
    assert.ok(two <= 20, `two ${two}`);
    assert.ok(join <= 20, `join ${join}`);
    assert.ok(npc <= 40, `npc ${npc}`);
    assert.ok(migration <= 40, `migration ${migration}`);
  });

  it("hides rollback unless the admin token matches", async () => {
    const previous = process.env.STARHOLD_ADMIN_TOKEN;
    delete process.env.STARHOLD_ADMIN_TOKEN;
    try {
      const app = createApp();
      const hidden = await app.request("/api/admin/rollback-rows", { method: "POST" });
      assert.equal(hidden.status, 404);
      process.env.STARHOLD_ADMIN_TOKEN = "secret-token";
      const denied = await app.request("/api/admin/rollback-rows", {
        method: "POST",
        headers: { "x-starhold-admin": "nope" },
      });
      assert.equal(denied.status, 404);
    } finally {
      if (previous == null) delete process.env.STARHOLD_ADMIN_TOKEN;
      else process.env.STARHOLD_ADMIN_TOKEN = previous;
    }
  });

  it("spends no D1 queries rechecking a finished migration", async () => {
    const { db: inner } = sqliteD1();
    let n = 0;
    const db: D1Like = {
      prepare(sql: string): D1Stmt {
        const stmt = inner.prepare(sql);
        let bound: D1Stmt = stmt;
        const api: D1Stmt = {
          bind(...values: unknown[]) {
            bound = stmt.bind(...values);
            return api;
          },
          async first<T>() {
            n += 1;
            return bound.first<T>();
          },
          async all<T>() {
            n += 1;
            return bound.all<T>();
          },
          async run() {
            n += 1;
            return bound.run();
          },
        };
        return api;
      },
      batch(statements) {
        return inner.batch(statements);
      },
    };
    let now = 1_700_000_000_000;
    setMigrationClockForTests(() => now);
    try {
      await migrateAll(db, fixture());
      n = 0;
      assert.equal(await migrationDone(db), true);
      assert.equal(n, 0);
      assert.equal(await migrationDone(db), true);
      assert.equal(n, 0);
      now += 60_000;
      assert.equal(await migrationDone(db), true);
      assert.equal(n, 1);
      n = 0;
      assert.equal(await migrationDone(db), true);
      assert.equal(n, 0);
    } finally {
      setMigrationClockForTests(null);
    }
  });

  it("returns 503 busy from upgrade and still reports a real 500", async () => {
    let reported = 0;
    setServerErrorReporter(() => {
      reported += 1;
    });
    setUniverseFaultForTests("busy");
    try {
      const app = createApp();
      app.get("/api/boom", () => {
        throw new Error("real failure");
      });
      const res = await app.request("/api/upgrade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: "plyr_busy", buildingId: "metalMine" }),
      });
      assert.equal(res.status, 503);
      const body = (await res.json()) as { error?: string; code?: string };
      assert.equal(body.code, "busy");
      assert.match(body.error ?? "", /^Universe busy/);
      assert.equal(reported, 0);

      const boom = await app.request("/api/boom");
      assert.equal(boom.status, 500);
      assert.equal(reported, 1);
    } finally {
      setUniverseFaultForTests(null);
      setServerErrorReporter(null);
    }
  });

  it("a kill before commit writes nothing and the next action waits out the lock", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const store = createD1Store(db);
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const home = source.planets[alpha.homePlanetId]!;
    const readPlayer = async () => {
      const row = await db
        .prepare("SELECT version, doc FROM save_players WHERE id = ?")
        .bind(alpha.id)
        .first<{ version: number; doc: string }>();
      return { version: row?.version ?? 0, doc: JSON.parse(row?.doc ?? "{}") as { name: string; starshards: number } };
    };
    const readMine = async () => {
      const row = await db
        .prepare("SELECT doc FROM save_planets WHERE id = ?")
        .bind(home.id)
        .first<{ doc: string }>();
      return (JSON.parse(row?.doc ?? "{}") as { buildings?: { metalMine?: number } }).buildings?.metalMine;
    };
    setSaveAbortForTests("before-commit");
    try {
      await assert.rejects(
        () =>
          runWithScope({ kv: store, db, mode: "d1", method: "POST", cpuMs: 0 }, () =>
            withUniverse((universe) => {
              const player = universe.players[alpha.id]!;
              player.name = "Killed";
              player.starshards = 999;
              const planet = universe.planets[home.id]!;
              planet.buildings = { ...planet.buildings, metalMine: 9 };
            }, { playerIds: [alpha.id] }),
          ),
        (err: unknown) => err instanceof SaveKilledError,
      );
    } finally {
      setSaveAbortForTests(null);
    }
    const mid = await readPlayer();
    assert.equal(mid.doc.name, "OldHand");
    assert.equal(mid.doc.starshards, 42);
    assert.equal(await readMine(), 4);

    const started = Date.now();
    await runWithScope({ kv: store, db, mode: "d1", method: "POST", cpuMs: 0 }, () =>
      withUniverse((universe) => {
        const player = universe.players[alpha.id]!;
        player.name = "After";
        player.starshards = 49;
      }, { playerIds: [alpha.id] }),
    );
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= ROW_LOCK_MS - 100, `returned before the lock TTL (${elapsed}ms)`);
    assert.ok(elapsed < ROW_LOCK_MS + 1_500, `blocked past the lock TTL (${elapsed}ms)`);
    const after = await readPlayer();
    assert.equal(after.doc.name, "After");
    assert.equal(after.doc.starshards, 49);
    assert.equal(await readMine(), 4);
    assert.equal(after.version, mid.version + 1);
  });

  it("a kill after commit keeps the whole save and does not apply it twice", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const store = createD1Store(db);
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const home = source.planets[alpha.homePlanetId]!;
    const before = await db
      .prepare("SELECT version FROM save_players WHERE id = ?")
      .bind(alpha.id)
      .first<{ version: number }>();
    setSaveAbortForTests("after-commit");
    try {
      await assert.rejects(
        () =>
          runWithScope({ kv: store, db, mode: "d1", method: "POST", cpuMs: 0 }, () =>
            withUniverse((universe) => {
              const player = universe.players[alpha.id]!;
              player.name = "Landed";
              player.starshards = 70;
              const planet = universe.planets[home.id]!;
              planet.buildings = { ...planet.buildings, metalMine: 8 };
            }, { playerIds: [alpha.id] }),
          ),
        (err: unknown) => err instanceof SaveKilledError,
      );
    } finally {
      setSaveAbortForTests(null);
    }
    const playerRow = await db
      .prepare("SELECT version, doc FROM save_players WHERE id = ?")
      .bind(alpha.id)
      .first<{ version: number; doc: string }>();
    const planetRow = await db
      .prepare("SELECT doc FROM save_planets WHERE id = ?")
      .bind(home.id)
      .first<{ doc: string }>();
    const player = JSON.parse(playerRow?.doc ?? "{}") as { name: string; starshards: number };
    const planet = JSON.parse(planetRow?.doc ?? "{}") as { buildings?: { metalMine?: number } };
    assert.equal(player.name, "Landed");
    assert.equal(player.starshards, 70);
    assert.equal(planet.buildings?.metalMine, 8);
    assert.equal(playerRow?.version, (before?.version ?? 0) + 1);

    const started = Date.now();
    await runWithScope({ kv: store, db, mode: "d1", method: "POST", cpuMs: 0 }, () =>
      withUniverse((universe) => {
        universe.players[alpha.id]!.starshards = 71;
      }, { playerIds: [alpha.id] }),
    );
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= ROW_LOCK_MS - 100, `returned before the lock TTL (${elapsed}ms)`);
    assert.ok(elapsed < ROW_LOCK_MS + 1_500, `blocked past the lock TTL (${elapsed}ms)`);
    const next = JSON.parse(
      (await db.prepare("SELECT version, doc FROM save_players WHERE id = ?").bind(alpha.id).first<{ version: number; doc: string }>())?.doc ?? "{}",
    ) as { name: string; starshards: number };
    const nextVersion = await db
      .prepare("SELECT version FROM save_players WHERE id = ?")
      .bind(alpha.id)
      .first<{ version: number }>();
    assert.equal(next.name, "Landed");
    assert.equal(next.starshards, 71);
    assert.equal(nextVersion?.version, (before?.version ?? 0) + 2);
  });

  it("stays under the CPU budget on a shaped save and beats the legacy blob", async () => {
    const source = createUniverse("Alpha Drift", 8, 8, { lazySeed: true });
    if (source.seedCursor) source.seedCursor.done = true;
    const now = 1_700_000_000_000;
    for (let i = 0; i < 20; i++) joinUniverse(source, `Pilot${i}`, now + i);
    for (let n = 0; n < 100; n++) {
      const galaxy = 1 + Math.floor(n / 50);
      const system = (n % 50) + 1;
      const key = `${galaxy}:${system}:16`;
      source.debris[key] = { coords: { galaxy, system, slot: 16 }, metal: 1_000 + n, crystal: 400 };
      source.asteroids[key] = {
        id: key,
        coords: { galaxy, system, slot: 16 },
        metal: 800,
        crystal: 300,
        deuterium: 40,
        richness: 4,
      };
    }
    const { db } = sqliteD1();
    const stepDb = sqliteD1().db;
    const stepScope = { kv: null, db: stepDb, mode: "d1" as const, method: "POST", cpuMs: 0 };
    const steps: number[] = [];
    await runWithScope(stepScope, async () => {
      for (let i = 0; i < 10_000; i++) {
        const before = stepScope.cpuMs;
        const step = await migrateChunk(stepDb, source);
        steps.push(Number((stepScope.cpuMs - before).toFixed(3)));
        if (step.done) break;
      }
    });
    await migrateAll(db, source);
    const systems = await db.prepare("SELECT COUNT(*) AS n FROM save_systems").bind().first<{ n: number }>();
    const players = await db.prepare("SELECT COUNT(*) AS n FROM save_players").bind().first<{ n: number }>();
    assert.ok((systems?.n ?? 0) >= 100, `systems ${systems?.n}`);
    assert.ok((players?.n ?? 0) >= 20, `players ${players?.n}`);

    const store = createD1Store(db);
    const alpha = Object.values(source.players).find((player) => player.name === "Pilot0")!;
    const bravo = Object.values(source.players).find((player) => player.name === "Pilot1")!;
    const home = source.planets[alpha.homePlanetId]!;
    const target = source.planets[bravo.homePlanetId]!;
    const scope = { kv: store, db, mode: "d1" as const, method: "POST", cpuMs: 0 };
    const blob = JSON.stringify(source);
    const rich = () => ({ metal: 9_000_000, crystal: 9_000_000, deuterium: 9_000_000 });
    const calls: Record<string, (universe: UniverseState) => void> = {
      refresh: (universe) => {
        playerView(universe, alpha.id, now);
      },
      galaxy: (universe) => {
        playerView(universe, alpha.id, now, 2, 10);
      },
      upgrade: (universe) => {
        const planet = universe.planets[home.id]!;
        planet.resources = rich();
        planet.buildQueue = [];
        const result = queueBuildingUpgrade(universe, alpha.id, "metalMine", now, home.id);
        if (!result.ok) throw new Error(result.error);
      },
      research: (universe) => {
        const planet = universe.planets[home.id]!;
        planet.resources = rich();
        planet.buildings = { ...planet.buildings, researchLab: 1 };
        planet.buildQueue = [];
        universe.players[alpha.id]!.researchQueue = null;
        const result = queueResearch(universe, alpha.id, "energyTech", now);
        if (!result.ok) throw new Error(result.error);
      },
      "build-ship": (universe) => {
        const planet = universe.planets[home.id]!;
        planet.resources = rich();
        planet.buildings = { ...planet.buildings, shipyard: 1 };
        planet.shipQueue = [];
        const result = queueShipBuild(universe, alpha.id, "scout", 1, now, home.id);
        if (!result.ok) throw new Error(result.error);
      },
      "send-fleet": (universe) => {
        const planet = universe.planets[home.id]!;
        planet.resources = rich();
        planet.ships = { ...planet.ships, scout: 5 };
        for (const [id, fleet] of Object.entries(universe.fleets)) {
          if (fleet.ownerPlayerId === alpha.id) delete universe.fleets[id];
        }
        const result = launchFleet(universe, alpha.id, target.id, "deploy", { scout: 1 }, now);
        if (!result.ok) throw new Error(result.error);
      },
      login: (universe) => {
        playerView(universe, alpha.id, now);
      },
      "job-30m": (universe) => {
        advanceUniverse(universe, now);
      },
    };
    const workFor = (name: string) => {
      if (name === "galaxy") return { playerIds: [alpha.id], galaxy: 2, system: 10 };
      if (name === "job-30m") return { maintenance: true as const };
      if (name === "refresh" || name === "login") return { playerIds: [alpha.id] };
      return { playerIds: [alpha.id] };
    };
    const sampleRow = async (name: string) => {
      scope.cpuMs = 0;
      await runWithScope(scope, async () => {
        if (name === "login") await hashPbkdf2("measure:secret");
        const run = (universe: UniverseState) => calls[name]!(universe);
        if (name === "refresh" || name === "galaxy" || name === "login") {
          await withUniverseRead(run, workFor(name));
        } else {
          await withUniverse(run, workFor(name));
        }
      });
      return scope.cpuMs;
    };
    const sampleLegacy = async (name: string) => {
      const started = performance.now();
      const copy = JSON.parse(blob) as UniverseState;
      calls[name]!(copy);
      let ms = performance.now() - started;
      if (name === "login") {
        const hashStarted = performance.now();
        await hashPbkdf2("measure:secret");
        ms += performance.now() - hashStarted;
      }
      return ms;
    };
    const names = Object.keys(calls);
    for (const name of names) {
      await sampleRow(name);
      await sampleLegacy(name);
    }
    const table: Record<string, { median: number; p95: number; legacy: number }> = {};
    for (const name of names) {
      const rows: number[] = [];
      const legacies: number[] = [];
      for (let i = 0; i < 9; i++) {
        rows.push(await sampleRow(name));
        legacies.push(await sampleLegacy(name));
      }
      const sorted = [...rows].sort((a, b) => a - b);
      const legacySorted = [...legacies].sort((a, b) => a - b);
      const pick = (values: number[], p: number) => values[Math.min(values.length - 1, Math.ceil((p / 100) * values.length) - 1)]!;
      table[name] = {
        median: Number(pick(sorted, 50).toFixed(2)),
        p95: Number(pick(sorted, 95).toFixed(2)),
        legacy: Number(pick(legacySorted, 50).toFixed(2)),
      };
    }
    const stepSorted = [...steps].sort((a, b) => a - b);
    const stepMedian = stepSorted[Math.ceil(0.5 * stepSorted.length) - 1] ?? 0;
    const stepP95 = stepSorted[Math.min(stepSorted.length - 1, Math.ceil(0.95 * stepSorted.length) - 1)] ?? 0;
    console.log(`cpu ms ${JSON.stringify({ ...table, migrationSteps: steps.length, stepMedian, stepP95 })}`);
    for (const [name, row] of Object.entries(table)) {
      const limit = name === "login" ? 35 : 10;
      assert.ok(row.median <= limit, `${name} median ${row.median}`);
      assert.ok(row.p95 <= 35, `${name} p95 ${row.p95}`);
      assert.ok(row.median < row.legacy, `${name} median ${row.median} is not under legacy ${row.legacy}`);
    }
    assert.ok(steps.length > 1);
    assert.ok(stepMedian <= 10, `migration median ${stepMedian}`);
    assert.ok(stepP95 <= 20, `migration p95 ${stepP95}`);
  });

  it("keeps the same view when a small save fits the message and fleet window", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const bravo = Object.values(source.players).find((player) => player.name === "Other")!;
    const full = await loadWorkingSet(db, { full: true });
    const scopedAlpha = await loadWorkingSet(db, { playerIds: [alpha.id] });
    const scopedBravo = await loadWorkingSet(db, { playerIds: [bravo.id] });
    const now = Date.now();
    const view = (loaded: { universe: UniverseState }, playerId: string) =>
      playerView(structuredClone(loaded.universe), playerId, now);
    const same = (playerId: string, wide: ReturnType<typeof view>, narrow: ReturnType<typeof view>) => {
      assert.deepEqual(
        narrow.fleets.map((fleet) => fleet.id),
        wide.fleets.map((fleet) => fleet.id),
        `${playerId} fleets`,
      );
      assert.deepEqual(
        narrow.hostileInbound.map((fleet) => fleet.id),
        wide.hostileInbound.map((fleet) => fleet.id),
        `${playerId} hostile`,
      );
      assert.deepEqual(narrow.reports.map((report) => report.id), wide.reports.map((report) => report.id));
      assert.deepEqual(narrow.spyReports.map((report) => report.id), wide.spyReports.map((report) => report.id));
      assert.deepEqual(
        narrow.expeditionReports.map((report) => report.id),
        wide.expeditionReports.map((report) => report.id),
      );
      assert.deepEqual(
        (narrow.player.eventLog ?? []).map((event) => event.id),
        (wide.player.eventLog ?? []).map((event) => event.id),
      );
    };
    same(alpha.id, view(full, alpha.id), view(scopedAlpha, alpha.id));
    same(bravo.id, view(full, bravo.id), view(scopedBravo, bravo.id));
  });

  it("keeps CPU-budget normalization strict on the reference machine", () => {
    assert.equal(normalizeCpuMs(6, 1), 6);
    assert.equal(normalizeCpuMs(6 * 1.5, 1.5), 6);
    assert.throws(
      () => assertCpuBudgets({ read: { median: normalizeCpuMs(6 + 3, 1), p95: 0 }, write: { median: 0, p95: 0 } }),
      /read median 9/,
    );
    assert.throws(
      () => assertCpuBudgets({
        read: { median: normalizeCpuMs((6 + 3) * 1.5, 1.5), p95: 0 },
        write: { median: 0, p95: 0 },
      }),
      /read median 9/,
    );
  });

  it("stays inside the CPU budget on a big account and still deletes every message", async () => {
    const NOW = 1_700_000_000_000;
    const VIEW_AT = 1_800_000_000_000;
    const source = createUniverse("Big Account", 8, 8, { lazySeed: true });
    if (source.seedCursor) source.seedCursor.done = true;
    source.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    const players = Array.from({ length: 5 }, (_, index) => joinUniverse(source, `Big${index}`, NOW).player);
    const hero = players[0]!;
    const rival = players[1]!;
    const home = source.planets[hero.homePlanetId]!;
    home.ships = { ...emptyFleetShips(), scout: 40 };
    home.defenses = { ...emptyDefenses(), laserBattery: 40 };
    home.resources = { metal: 5_000, crystal: 5_000, deuterium: 5_000 };
    for (let i = 0; i < 6; i++) {
      const id = `colony-${i}`;
      source.planets[id] = {
        ...home,
        id,
        name: id,
        coords: { galaxy: 1, system: 200 + i, slot: 4 },
        moonId: null,
        parentPlanetId: null,
      };
      hero.planetIds = [...hero.planetIds, id];
    }
    hero.eventLog = Array.from({ length: 120 }, (_, index) => ({
      id: `ev-${index}`,
      kind: "raidAlert" as const,
      createdAt: NOW + index,
      readAt: null,
      title: "Alert",
      body: "Kept",
    }));
    const bases = [];
    for (let galaxy = 1; galaxy <= MAP_GALAXIES; galaxy++) {
      for (let system = 1; system <= PIRATE_BASES_PER_GALAXY; system++) {
        const base = createPirateBase(source.seed ?? source.id, galaxy, system, 15, NOW, 0);
        base.nextRaidAt = Number.MAX_SAFE_INTEGER;
        base.lastGrewAt = NOW;
        base.lastFreeSpawnAt = NOW;
        bases.push(base);
      }
    }
    assert.equal(bases.length, PIRATE_TARGET_BASE_COUNT);
    source.pirateBases = Object.fromEntries(bases.map((base) => [base.id, base]));
    source.alienBases = {};
    for (let i = 0; i < 4; i++) {
      source.fleets[`own-${i}`] = {
        id: `own-${i}`,
        ownerPlayerId: hero.id,
        originPlanetId: home.id,
        targetPlanetId: home.id,
        targetPlayerId: hero.id,
        targetCoords: { ...home.coords },
        mission: "deploy",
        ships: { scout: 1 },
        cargo: { metal: 0, crystal: 0, deuterium: 0 },
        departedAt: NOW,
        arrivesAt: VIEW_AT + 86_400_000,
        phase: "outbound",
        reportId: null,
      };
    }
    const { db, raw } = sqliteD1();
    await migrateAll(db, source);
    const pad = "x".repeat(2400);
    const reportStmt = raw.prepare(
      "INSERT INTO save_messages (id, owner_id, defender_id, kind, version, doc) VALUES (?, ?, ?, ?, 1, ?)",
    );
    const fleetStmt = raw.prepare(
      "INSERT INTO save_fleets (id, owner_id, target_owner_id, version, doc) VALUES (?, 'npc_pirates', ?, 1, ?)",
    );
    const baseId = bases[0]!.id;
    raw.exec("BEGIN");
    for (let i = 0; i < 2070; i++) {
      const pvp = i === 0;
      const id = pvp ? "rpt_pvp_keep" : `rpt_big_${i}`;
      const attacker = pvp ? rival.id : "npc_pirates";
      const defender = hero.id;
      reportStmt.run(
        id,
        attacker,
        defender,
        "report",
        JSON.stringify({
          id,
          at: NOW + i,
          missionId: "m",
          attackerPlayerId: attacker,
          defenderPlayerId: defender,
          attackerName: attacker,
          defenderName: hero.name,
          targetCoords: home.coords,
          attackerBefore: { scout: 1 },
          attackerAfter: {},
          defenderBefore: { scout: 1 },
          defenderAfter: { scout: 1 },
          defensesBefore: {},
          defensesAfter: {},
          loot: { metal: 0, crystal: 0, deuterium: 0 },
          debrisCreated: { metal: 0, crystal: 0 },
          outcome: "defender_win",
          rounds: 1,
          summary: pad,
        }),
      );
    }
    for (let i = 0; i < 15; i++) {
      const spyId = `spy_big_${i}`;
      reportStmt.run(
        spyId,
        hero.id,
        "",
        "spy",
        JSON.stringify({
          id: spyId,
          at: VIEW_AT - 60_000 + i,
          missionId: "m",
          spyPlayerId: hero.id,
          targetPlayerId: rival.id,
          targetName: rival.name,
          targetCoords: home.coords,
          detail: 1,
          resources: null,
          buildings: null,
          ships: null,
          defenses: null,
          research: null,
          summary: "Scan",
        }),
      );
      const expId = `exp_big_${i}`;
      reportStmt.run(
        expId,
        hero.id,
        "",
        "expedition",
        JSON.stringify({
          id: expId,
          at: VIEW_AT - 60_000 + i,
          missionId: "m",
          playerId: hero.id,
          targetCoords: { ...home.coords, slot: 16 },
          kind: "nothing",
          cargoGained: { metal: 0, crystal: 0, deuterium: 0 },
          shipsDelta: {},
          summary: "Empty",
        }),
      );
    }
    for (let i = 0; i < 420; i++) {
      const id = `npc-due-${String(i).padStart(4, "0")}`;
      fleetStmt.run(
        id,
        hero.id,
        JSON.stringify({
          id,
          ownerPlayerId: "npc_pirates",
          originPlanetId: baseId,
          originPirateBaseId: baseId,
          targetPlanetId: home.id,
          targetPlayerId: hero.id,
          targetCoords: home.coords,
          mission: "raid",
          ships: { scout: 1 },
          cargo: { metal: 0, crystal: 0, deuterium: 0 },
          departedAt: 1,
          arrivesAt: i + 1,
          phase: "outbound",
          reportId: null,
        }),
      );
    }
    raw.exec("COMMIT");
    const worldBytes = (
      await db.prepare("SELECT length(doc) AS n FROM save_world").bind().first<{ n: number }>()
    )?.n ?? 0;
    const npcRows = (
      await db.prepare("SELECT COUNT(*) AS n FROM save_npc_bases").bind().first<{ n: number }>()
    )?.n ?? 0;
    const initialWorldDoc = await db
      .prepare("SELECT doc FROM save_world WHERE id = 'world'")
      .bind()
      .first<{ doc: string }>();
    assert.ok(initialWorldDoc?.doc.startsWith("SH2\n"), "packed worlds are the default format");
    assert.ok(npcRows > 0, `save_npc_bases rows ${npcRows}`);
    assert.ok(worldBytes < 100_000, `world doc should be slim after paging bases out, got ${worldBytes}`);
    const worldVersion = async () =>
      (
        await db
          .prepare("SELECT version FROM save_world WHERE id = 'world'")
          .bind()
          .first<{ version: number }>()
      )?.version ?? 0;

    const store = createD1Store(db);
    const scope = {
      kv: store,
      db,
      mode: "d1" as const,
      method: "GET",
      cpuMs: 0,
      budget: workersTickBudget(),
    };
    const pick = (values: number[], p: number) => {
      const sorted = [...values].sort((a, b) => a - b);
      return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
    };
    const readOnce = async () => {
      scope.cpuMs = 0;
      scope.method = "GET";
      scope.budget = workersTickBudget();
      await runWithScope(scope, () =>
        withUniverseRead((universe) => {
          playerView(universe, hero.id, VIEW_AT);
        }, { playerIds: [hero.id] }),
      );
      return scope.cpuMs;
    };
    const writeOnce = async () => {
      scope.cpuMs = 0;
      scope.method = "POST";
      scope.budget = workersTickBudget();
      await runWithScope(scope, () =>
        withUniverse((universe) => {
          claimDailyLogin(universe, hero.id, VIEW_AT);
        }, { playerIds: [hero.id] }),
      );
      return scope.cpuMs;
    };
    const referenceSamples: number[] = [];
    for (let warmup = 0; warmup < 3; warmup += 1) referenceCpuWork();
    const timeReference = () => {
      referenceSamples.push(referenceSampleMs());
    };
    const coldRead = await readOnce();
    const worldVersionAfterCold = await worldVersion();
    const readSamples: number[] = [];
    for (let i = 0; i < 21; i++) {
      timeReference();
      readSamples.push(await readOnce());
    }
    assert.equal(
      await worldVersion(),
      worldVersionAfterCold,
      "repeat page loads must not rewrite the world document",
    );
    await writeOnce();
    const writeSamples: number[] = [];
    for (let i = 0; i < 21; i++) {
      timeReference();
      writeSamples.push(await writeOnce());
    }
    const referenceLevelMs = Number(pick(referenceSamples, 75).toFixed(2));
    const speedFactor = Math.max(1, referenceLevelMs / REFERENCE_MS_ON_BOX);
    const rawMetrics = {
      read: {
        median: Number(pick(readSamples, 50).toFixed(2)),
        p95: Number(pick(readSamples, 95).toFixed(2)),
        samples: readSamples.map((n) => Number(n.toFixed(2))),
      },
      write: {
        median: Number(pick(writeSamples, 50).toFixed(2)),
        p95: Number(pick(writeSamples, 95).toFixed(2)),
        samples: writeSamples.map((n) => Number(n.toFixed(2))),
      },
    };
    const after = {
      read: {
        median: normalizeCpuMs(rawMetrics.read.median, speedFactor),
        p95: normalizeCpuMs(rawMetrics.read.p95, speedFactor),
      },
      write: {
        median: normalizeCpuMs(rawMetrics.write.median, speedFactor),
        p95: normalizeCpuMs(rawMetrics.write.p95, speedFactor),
      },
    };
    process.stderr.write(`cpu ms ${JSON.stringify({ raw: rawMetrics, normalized: after, speedFactor: Number(speedFactor.toFixed(3)), referenceP75Ms: referenceLevelMs, referenceMsOnBox: REFERENCE_MS_ON_BOX, referenceSamples: referenceSamples.length })}\n`);
    assert.notEqual(referenceGuard, 0);
    console.log(`cpu ms ${JSON.stringify({ coldRead })}`);
    const packed = await loadWorkingSet(db, { playerIds: [hero.id] });
    const packedBase = packed.universe.pirateBases?.[baseId];
    assert.equal(packedBase?.destroyedAt ?? null, null);
    assert.equal(typeof packedBase?.name, "string");
    assert.ok(packedBase?.ships);
    const packedFull = await loadWorkingSet(db, { full: true });
    assert.equal(Object.keys(packedFull.universe.pirateBases ?? {}).length, bases.length);
    assertCpuBudgets(after);

    const oldWorldFlag = process.env.STARHOLD_OLD_WORLD_DOC;
    try {
      process.env.STARHOLD_OLD_WORLD_DOC = "1";
      scope.method = "POST";
      scope.budget = workersTickBudget();
      await runWithScope(scope, () =>
        withUniverse((universe) => {
          universe.npcPlayerPageCursor = "cpu-old-world-conversion";
        }, { playerIds: [hero.id] }),
      );
    } finally {
      if (oldWorldFlag == null) delete process.env.STARHOLD_OLD_WORLD_DOC;
      else process.env.STARHOLD_OLD_WORLD_DOC = oldWorldFlag;
    }
    const oldWorldDoc = await db
      .prepare("SELECT doc FROM save_world WHERE id = 'world'")
      .bind()
      .first<{ doc: string }>();
    assert.ok(oldWorldDoc?.doc && !oldWorldDoc.doc.startsWith("SH2\n"));
    scope.method = "POST";
    scope.budget = npcJobBudget();
    await runWithScope(scope, () =>
      withUniverse((universe) => tickPirates(universe, Date.now()), { npc: true }),
    );
    const convertedWorldDoc = await db
      .prepare("SELECT doc FROM save_world WHERE id = 'world'")
      .bind()
      .first<{ doc: string }>();
    assert.ok(convertedWorldDoc?.doc.startsWith("SH2\n"), "NPC cron converts a legacy world doc");

    const beforeDrain = await db
      .prepare("SELECT COUNT(*) AS n FROM save_fleets WHERE id LIKE 'npc-due-%'")
      .bind()
      .first<{ n: number }>();
    const resolved = new Set<string>();
    const stepSamples: number[] = [];
    for (let step = 0; step < 500; step++) {
      scope.cpuMs = 0;
      scope.method = "GET";
      scope.budget = workersTickBudget();
      let batch: string[] = [];
      await runWithScope(scope, () =>
        withUniverseRead((universe) => {
          const before = Object.keys(universe.fleets).filter((id) => id.startsWith("npc-due-"));
          playerView(universe, hero.id, VIEW_AT);
          batch = before.filter((id) => !universe.fleets[id]);
        }, { playerIds: [hero.id] }),
      );
      stepSamples.push(scope.cpuMs);
      if (batch.length === 0) break;
      for (const id of batch) {
        assert.equal(resolved.has(id), false, `${id} resolved twice`);
        resolved.add(id);
      }
    }
    const left = await db
      .prepare("SELECT COUNT(*) AS n FROM save_fleets WHERE id LIKE 'npc-due-%'")
      .bind()
      .first<{ n: number }>();
    assert.equal(left?.n ?? -1, 0, `overdue left ${left?.n}, resolved ${resolved.size}`);
    assert.equal(resolved.size, beforeDrain?.n ?? -1);
    const drainP95 = Number(pick(stepSamples, 95).toFixed(2));
    const drainP95Normalized = normalizeCpuMs(drainP95, speedFactor);
    assert.ok(drainP95Normalized <= 10, `drain p95 ${drainP95Normalized}`);

    const app = createApp();
    const post = (playerId: string, category: string) =>
      runWithScope({ ...scope, method: "POST", cpuMs: 0, budget: workersTickBudget() }, () =>
        app.request("/api/delete-messages", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ playerId, category }),
        }),
      );
    const combat = await post(hero.id, "combat");
    assert.equal(combat.status, 200);
    const npcLeft = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM save_messages
         WHERE kind = 'report' AND defender_id = ? AND owner_id = 'npc_pirates'`,
      )
      .bind(hero.id)
      .first<{ n: number }>();
    assert.equal(npcLeft?.n, 0);
    const expeditions = await db
      .prepare("SELECT COUNT(*) AS n FROM save_messages WHERE kind = 'expedition' AND owner_id = ?")
      .bind(hero.id)
      .first<{ n: number }>();
    assert.equal(expeditions?.n, 0);
    const pvp = await db
      .prepare("SELECT id FROM save_messages WHERE id = 'rpt_pvp_keep'")
      .bind()
      .first<{ id: string }>();
    assert.equal(pvp?.id, "rpt_pvp_keep");
    const hidden = await db
      .prepare("SELECT doc FROM save_players WHERE id = ?")
      .bind(hero.id)
      .first<{ doc: string }>();
    assert.match(hidden?.doc ?? "", /rpt_pvp_keep/);
    const spies = await db
      .prepare("SELECT COUNT(*) AS n FROM save_messages WHERE kind = 'spy' AND owner_id = ?")
      .bind(hero.id)
      .first<{ n: number }>();
    assert.equal(spies?.n, 15);
    const other = await post(rival.id, "combat");
    assert.equal(other.status, 200);
    const gone = await db
      .prepare("SELECT id FROM save_messages WHERE id = 'rpt_pvp_keep'")
      .bind()
      .first<{ id: string }>();
    assert.equal(gone, null);
  });

  it("overlapping /api/state reads and an NPC tick do not share a world", async () => {
    const NOW = 1_700_000_000_000;
    const source = createUniverse("Overlap Account", 8, 8, { lazySeed: true });
    if (source.seedCursor) source.seedCursor.done = true;
    source.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    const players = Array.from({ length: 5 }, (_, index) => joinUniverse(source, `Lap${index}`, NOW).player);
    const hero = players[0]!;
    const home = source.planets[hero.homePlanetId]!;
    home.ships = { ...emptyFleetShips(), scout: 40 };
    home.defenses = { ...emptyDefenses(), laserBattery: 40 };
    home.resources = { metal: 5_000, crystal: 5_000, deuterium: 5_000 };
    const bases = [];
    for (let galaxy = 1; galaxy <= MAP_GALAXIES; galaxy++) {
      for (let system = 1; system <= PIRATE_BASES_PER_GALAXY; system++) {
        const base = createPirateBase(source.seed ?? source.id, galaxy, system, 15, NOW, 0);
        base.nextRaidAt = Number.MAX_SAFE_INTEGER;
        base.lastGrewAt = NOW;
        base.lastFreeSpawnAt = NOW;
        bases.push(base);
      }
    }
    source.pirateBases = Object.fromEntries(bases.map((base) => [base.id, base]));
    source.alienBases = {};
    const baseId = bases[0]!.id;

    const install = async () => {
      const { db, raw } = sqliteD1();
      await migrateAll(db, structuredClone(source));
      const fleetStmt = raw.prepare(
        "INSERT INTO save_fleets (id, owner_id, target_owner_id, version, doc) VALUES (?, 'npc_pirates', ?, 1, ?)",
      );
      raw.exec("BEGIN");
      for (let i = 0; i < 420; i++) {
        const id = `npc-due-${String(i).padStart(4, "0")}`;
        fleetStmt.run(
          id,
          hero.id,
          JSON.stringify({
            id,
            ownerPlayerId: "npc_pirates",
            originPlanetId: baseId,
            originPirateBaseId: baseId,
            targetPlanetId: home.id,
            targetPlayerId: hero.id,
            targetCoords: home.coords,
            mission: "raid",
            ships: { scout: 1 },
            cargo: { metal: 0, crystal: 0, deuterium: 0 },
            departedAt: 1,
            arrivesAt: i + 1,
            phase: "outbound",
            reportId: null,
          }),
        );
      }
      raw.exec("COMMIT");
      return db;
    };

    const fleetIds = async (db: D1Like) => {
      const rows = await db
        .prepare("SELECT id FROM save_fleets WHERE id LIKE 'npc-due-%' ORDER BY id")
        .bind()
        .all<{ id: string }>();
      return (rows.results ?? []).map((row) => row.id);
    };
    const planetDoc = async (db: D1Like) => {
      const row = await db
        .prepare("SELECT doc FROM save_planets WHERE id = ?")
        .bind(home.id)
        .first<{ doc: string }>();
      const planet = JSON.parse(row?.doc ?? "{}") as { ships?: unknown; defenses?: unknown };
      return JSON.stringify({ ships: planet.ships, defenses: planet.defenses });
    };

    const play = async (db: D1Like, parallel: boolean) => {
      const store = createD1Store(db);
      const app = createApp();
      const errors: unknown[] = [];
      const stateRead = () =>
        runWithScope(
          { kv: store, db, mode: "d1", method: "GET", cpuMs: 0, budget: workersTickBudget() },
          () => app.request(`/api/state?playerId=${encodeURIComponent(hero.id)}`),
        ).catch((err: unknown) => {
          errors.push(err);
          throw err;
        });
      const npc = () =>
        runWithScope(
          { kv: store, db, mode: "d1", method: "POST", cpuMs: 0, budget: npcJobBudget() },
          () => withUniverse((universe) => {
            tickPirates(universe, Date.now());
          }, { npc: true }),
        ).catch((err: unknown) => {
          errors.push(err);
          throw err;
        });
      if (parallel) {
        const responses = await Promise.all([
          stateRead(), stateRead(), stateRead(), stateRead(),
          stateRead(), stateRead(), stateRead(), stateRead(),
          npc(),
        ]);
        for (const response of responses) {
          if (response && typeof response === "object" && "status" in response) {
            assert.equal(response.status, 200);
            const text = await (response as Response).text();
            assert.doesNotMatch(text, /Planet missing/);
          }
        }
        const settled = await stateRead();
        assert.equal(settled.status, 200);
        assert.doesNotMatch(await settled.text(), /Planet missing/);
      } else {
        for (let i = 0; i < 8; i++) {
          const response = await stateRead();
          assert.equal(response.status, 200);
          const text = await response.text();
          assert.doesNotMatch(text, /Planet missing/);
        }
        await npc();
        const settled = await stateRead();
        assert.equal(settled.status, 200);
        assert.doesNotMatch(await settled.text(), /Planet missing/);
      }
      for (const err of errors) {
        const msg = String(err && typeof err === "object" && "message" in err ? (err as { message: string }).message : err);
        assert.doesNotMatch(msg, /Planet missing/);
      }
      assert.deepEqual(errors, []);
      return { fleets: await fleetIds(db), planet: await planetDoc(db) };
    };

    const parallelDb = await install();
    const sideBySide = await play(parallelDb, true);
    const oneByOne = await play(await install(), false);
    assert.deepEqual(sideBySide.planet, oneByOne.planet);
    const reportRows = await parallelDb
      .prepare("SELECT doc FROM save_messages WHERE kind = 'report'")
      .bind()
      .all<{ doc: string }>();
    const reportCounts: Record<string, number> = {};
    for (const row of reportRows.results ?? []) {
      const doc = JSON.parse(row.doc) as { fleetId?: string };
      if (doc.fleetId && doc.fleetId.startsWith("npc-due-")) {
        reportCounts[doc.fleetId] = (reportCounts[doc.fleetId] ?? 0) + 1;
      }
    }
    assert.ok(Object.keys(reportCounts).length > 0, "expected a due fleet combat report");
    for (const [id, count] of Object.entries(reportCounts)) {
      assert.equal(count, 1, `fleet ${id} resolved exactly once`);
    }
  });

  it("returns 404 from /api/state for an unknown player and does not report it", async () => {
    let reported = 0;
    setServerErrorReporter(() => {
      reported += 1;
    });
    try {
      const app = createApp();
      const missing = await app.request("/api/state?playerId=no-such-commander");
      assert.equal(missing.status, 404);
      const body = (await missing.json()) as { error?: string };
      assert.match(body.error ?? "", /Unknown player/);
      assert.equal(reported, 0);

      setUniverseFaultForTests("both");
      const busy = await app.request("/api/state?playerId=no-such-commander");
      assert.equal(busy.status, 503);
      const busyBody = (await busy.json()) as { code?: string };
      assert.equal(busyBody.code, "busy");
      assert.equal(reported, 0);
    } finally {
      setUniverseFaultForTests(null);
      setServerErrorReporter(null);
      resetMemoryUniverse();
    }
  });

  it("finishes migration while writes and galaxy seeding keep landing", async () => {
    resetMemoryUniverse();
    const { db } = sqliteD1();
    const now = 1_700_000_000_000;
    const source = createUniverse("Alpha Drift", 8, 8, { lazySeed: true });
    const { player } = joinUniverse(source, "Seeder", now);
    const home = source.planets[player.homePlanetId]!;
    for (let i = 0; i < 40; i++) {
      const id = `extra-${i}`;
      source.planets[id] = {
        ...home,
        id,
        name: id,
        ownerPlayerId: "",
        coords: { galaxy: 2, system: i + 1, slot: 3 },
        moonId: null,
        parentPlanetId: null,
      };
    }
    const store = createD1Store(db);
    const key = `starhold:universe:v${UNIVERSE_SCHEMA_VERSION}`;
    await store.set(key, source);
    await store.set(`${key}:ver`, "seed-0");
    let requests = 0;
    let done = false;
    const bound = 80;
    while (requests < bound && !done) {
      const n = requests;
      await runWithScope(
        { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
        () =>
          withUniverse((universe) => {
            const who = universe.players[player.id];
            if (who && n % 3 === 0) {
              who.starshards = (who.starshards ?? 0) + 1;
              if (!universe.seedCursor || universe.seedCursor.done) {
                universe.seedCursor = { at: 0, ranks: [], pirates: 0 };
              }
              continueUniverseSeed(universe, now + n * 1_000, {
                systems: 1,
                minis: 2,
                pirates: 0,
              });
              universe.asteroids[`proof-${n}`] = {
                id: `proof-${n}`,
                coords: { galaxy: 1, system: 40 + (n % 20), slot: 16 },
                metal: 70 + n,
                crystal: 1,
                deuterium: 1,
                richness: 1,
              };
            }
          }),
      );
      requests += 1;
      done = await migrationDone(db);
    }
    console.log(`migration under writes requests=${requests} done=${done}`);
    assert.equal(done, true);
    assert.ok(requests < bound, `migration still running after ${requests}`);
    const loaded = await loadWorkingSet(db, { full: true });
    const who = loaded.universe.players[player.id];
    const writes = Math.floor((requests - 1) / 3) + 1;
    assert.equal(who?.starshards, writes);
    const proof = loaded.universe.asteroids?.["proof-0"];
    assert.equal(proof?.metal, 70, `proof asteroid missing after ${requests} requests`);
    assert.ok(Object.keys(loaded.universe.asteroids ?? {}).length > 0);
    resetMemoryUniverse();
  });

  it("restores destroyed pirates on a page load and keeps a base with no site", async () => {
    resetMemoryUniverse();
    const { db } = sqliteD1();
    const source = fixture();
    source.miniPlanetIds = ["already-seeded"];
    source.seed = "row-store-pirate-respawn";
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const now = 1_700_000_000_000;
    const day = 24 * 60 * 60 * 1000;
    source.pirateBases = {};
    const destroyedIds: string[] = [];
    for (let i = 0; i < 10; i++) {
      const base = createPirateBase(source.seed ?? source.id, 1, i + 1, 8, now - 40 * day, 0);
      base.destroyedAt = now - 40 * day;
      source.pirateBases[base.id] = base;
      destroyedIds.push(base.id);
    }
    const blocked = { galaxy: 3, system: 12, slot: 4 };
    const home = source.planets[alpha.homePlanetId]!;
    source.planets["hidden-rock"] = {
      ...home,
      id: "hidden-rock",
      name: "Hidden",
      ownerPlayerId: "",
      kind: "planet",
      coords: blocked,
      moonId: null,
      parentPlanetId: null,
    };
    await migrateAll(db, source);
    const store = createD1Store(db);
    await runWithScope(
      { kv: store, db, mode: "d1", method: "GET", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          advanceUniverse(universe, now);
        }, { playerIds: [alpha.id] }),
    );
    const afterPage = await loadWorkingSet(db, { full: true });
    const living = activePirateBases(afterPage.universe);
    console.log(`pirate page-load living=${living.length} destroyedLeft=${Object.values(afterPage.universe.pirateBases ?? {}).filter((b) => b.destroyedAt != null).length}`);
    assert.ok(living.length >= PIRATE_TARGET_BASE_COUNT, `living ${living.length}`);
    for (const id of destroyedIds) {
      assert.equal(afterPage.universe.pirateBases?.[id]?.destroyedAt == null, true);
    }
    assert.equal(
      living.some((base) => base.coords.galaxy === blocked.galaxy && base.coords.system === blocked.system && base.coords.slot === blocked.slot),
      false,
    );

    const packed = fixture();
    packed.miniPlanetIds = ["already-seeded"];
    const blockedGalaxy = MAP_GALAXIES;
    const blockedSystem = MAP_SYSTEMS;
    const bases: Record<string, PirateBase> = {};
    for (let galaxy = 1; galaxy <= MAP_GALAXIES; galaxy++) {
      for (let system = 1; system <= MAP_SYSTEMS; system++) {
        if (galaxy === blockedGalaxy && system === blockedSystem) continue;
        const id = `blocker-${galaxy}-${system}`;
        bases[id] = {
          id,
          coords: { galaxy, system, slot: 1 },
          destroyedAt: null,
          name: id,
          tier: 0,
          level: 0,
          ships: {},
          defenses: {},
          resources: { metal: 0, crystal: 0, deuterium: 0 },
          techs: {},
          lastGrewAt: now,
          lastRaidAt: now,
          nextRaidAt: now + day,
          lastFreeSpawnAt: now,
          coalitionId: id,
          splitDone: false,
        } as PirateBase;
      }
    }
    const wreck = createPirateBase(packed.seed ?? packed.id, 1, 1, 2, now - 40 * day, 0);
    wreck.destroyedAt = now - 40 * day;
    bases[wreck.id] = wreck;
    packed.pirateBases = bases;
    for (let slot = 1; slot <= MAP_SLOTS; slot++) {
      const id = `wall-${slot}`;
      packed.planets[id] = {
        ...packed.planets[alpha.homePlanetId]!,
        id,
        name: id,
        ownerPlayerId: "",
        kind: "planet",
        coords: { galaxy: blockedGalaxy, system: blockedSystem, slot },
        moonId: null,
        parentPlanetId: null,
      };
    }
    const packedDb = sqliteD1();
    await migrateAll(packedDb.db, packed);
    const packedStore = createD1Store(packedDb.db);
    await runWithScope(
      { kv: packedStore, db: packedDb.db, mode: "d1", method: "GET", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          tickPirates(universe, now);
        }, { playerIds: [Object.values(packed.players).find((player) => player.name === "OldHand")!.id] }),
    );
    const kept = await loadWorkingSet(packedDb.db, { full: true });
    assert.equal(kept.universe.pirateBases?.[wreck.id]?.destroyedAt != null, true);
    const livingAfter = activePirateBases(kept.universe);
    assert.equal(livingAfter.length, PIRATE_TARGET_BASE_COUNT);
    const parked = Object.values(kept.universe.pirateBases ?? {}).find(
      (base) => base.coords.galaxy === blockedGalaxy && base.coords.system === blockedSystem,
    );
    assert.equal(parked, undefined);
    resetMemoryUniverse();
  });

  it("fails a request that would exceed 50 D1 queries", async () => {
    const { db: inner } = sqliteD1();
    const db = subrequestD1(inner, 50);
    await assert.rejects(async () => {
      for (let i = 0; i < 51; i++) {
        await db.prepare("SELECT 1 AS n").bind().first();
      }
    }, /D1 query limit/);
    assert.ok(db.count() > 50);
  });

  it("keeps every migration request under 50 queries and loses no sealed write", async () => {
    resetMemoryUniverse();
    const { db: inner, raw } = sqliteD1();
    const db = subrequestD1(inner, 50);
    const now = 1_700_000_000_000;
    const source = createUniverse("Alpha Drift", 8, 8, { lazySeed: true });
    if (source.seedCursor) source.seedCursor.done = true;
    source.miniPlanetIds = ["already-seeded"];
    for (let i = 0; i < 20; i++) joinUniverse(source, `Pilot${i}`, now + i);
    for (let n = 0; n < 100; n++) {
      const galaxy = 1 + Math.floor(n / 50);
      const system = (n % 50) + 1;
      const key = `${galaxy}:${system}:16`;
      source.asteroids[key] = {
        id: key,
        coords: { galaxy, system, slot: 16 },
        metal: 800,
        crystal: 300,
        deuterium: 40,
        richness: 4,
      };
    }
    const store = createD1Store(db);
    const key = `starhold:universe:v${UNIVERSE_SCHEMA_VERSION}`;
    await store.set(key, source);
    await store.set(`${key}:ver`, "seed-0");
    db.reset();
    const who = Object.values(source.players).find((player) => player.name === "Pilot0")!;
    const counts: number[] = [];
    const sealCounts: number[] = [];
    let requests = 0;
    let done = false;
    const bound = 80;
    const sealOn = () => {
      try {
        const row = raw.prepare("SELECT value FROM save_meta WHERE id = 'migration'").get() as
          | { value: string }
          | undefined;
        if (!row) return false;
        return Boolean(JSON.parse(row.value).seal);
      } catch {
        return false;
      }
    };
    while (requests < bound && !done) {
      const n = requests;
      const sealedBefore = sealOn();
      db.reset();
      await runWithScope(
        { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
        () =>
          withUniverse((universe) => {
            const player = universe.players[who.id];
            if (player && n % 2 === 0) {
              player.starshards = (player.starshards ?? 0) + 1;
              universe.asteroids[`proof-${n}`] = {
                id: `proof-${n}`,
                coords: { galaxy: 3, system: 1 + (n % 20), slot: 15 },
                metal: 70 + n,
                crystal: 1,
                deuterium: 1,
                richness: 1,
              };
            }
          }),
      );
      const queries = db.count();
      counts.push(queries);
      if (sealedBefore || sealOn()) sealCounts.push(queries);
      requests += 1;
      done = await migrationDone(inner);
    }
    const max = counts.reduce((best, value) => Math.max(best, value), 0);
    const sealMax = sealCounts.reduce((best, value) => Math.max(best, value), 0);
    const table = {
      requests,
      max,
      sealRequests: sealCounts.length,
      sealMax,
      over50: counts.filter((value) => value > 50).length,
    };
    console.log(`migration query counts ${JSON.stringify(table)}`);
    assert.equal(done, true, `still migrating after ${requests}`);
    assert.equal(table.over50, 0);
    assert.ok(sealCounts.length > 0, "seal pass never ran");
    assert.ok(sealMax <= 30, `seal pass ${sealMax}`);
    assert.ok(max <= 50, `migration request ${max}`);
    const loaded = await loadWorkingSet(inner, { full: true });
    const writes = Math.floor((requests - 1) / 2) + 1;
    assert.equal(loaded.universe.players[who.id]?.starshards, writes);
    assert.equal(loaded.universe.asteroids?.["proof-0"]?.metal, 70);
    resetMemoryUniverse();
  });

  it("rolls a 100-player universe back under 50 queries per request", async () => {
    const previous = process.env.STARHOLD_ROW_SAVE;
    const { db: inner } = sqliteD1();
    const db = subrequestD1(inner, 50);
    const now = 1_700_000_000_000;
    const source = createUniverse("Alpha Drift", 8, 8, { lazySeed: true });
    if (source.seedCursor) source.seedCursor.done = true;
    source.miniPlanetIds = ["already-seeded"];
    for (let i = 0; i < 110; i++) joinUniverse(source, `Pilot${i}`, now + i);
    const alpha = Object.values(source.players).find((player) => player.name === "Pilot0")!;
    const last = Object.values(source.players).find((player) => player.name === "Pilot109")!;
    alpha.starshards = 4242;
    last.starshards = 109109;
    await migrateAll(inner, source);
    const counts: number[] = [];
    try {
      const store = createD1Store(db);
      let done = false;
      let pages = 0;
      let players = 0;
      while (!done && pages < 20) {
        db.reset();
        const page = await rollbackRowsToLegacy(db, store);
        const queries = db.count();
        counts.push(queries);
        assert.ok(queries <= 50, `rollback page ${pages} used ${queries}`);
        players = page.players;
        done = page.done;
        pages += 1;
      }
      const max = counts.reduce((best, value) => Math.max(best, value), 0);
      console.log(`rollback query counts ${JSON.stringify({ pages, max, players, counts })}`);
      assert.equal(done, true);
      assert.ok(players >= 110, `players ${players}`);
      assert.ok(max <= 50, `rollback ${max}`);
      process.env.STARHOLD_ROW_SAVE = "legacy";
      resetMemoryUniverse();
      const legacy = createD1Store(inner);
      await runWithScope(
        { kv: legacy, db: inner, mode: "d1", method: "GET", cpuMs: 0 },
        () =>
          withUniverseRead((universe) => {
            assert.ok(Object.keys(universe.players).length >= 110);
            assert.equal(universe.players[alpha.id]?.starshards, 4242);
            assert.equal(universe.players[last.id]?.starshards, 109109);
            assert.equal(universe.players[alpha.id]?.name, "Pilot0");
            assert.ok(universe.planets[alpha.homePlanetId]);
            assert.ok(universe.planets[last.homePlanetId]);
          }),
      );
    } finally {
      if (previous == null) delete process.env.STARHOLD_ROW_SAVE;
      else process.env.STARHOLD_ROW_SAVE = previous;
      resetMemoryUniverse();
    }
  });

  it("recopies current rows on rollback after done or restart (B2-B9)", async () => {
    const { db, raw } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const store = createD1Store(db);
    const alpha = Object.values(source.players).find((p) => p.name === "OldHand")!;

    // Initial rollback to done
    let page = await rollbackRowsToLegacy(db, store);
    while (!page.done) {
      page = await rollbackRowsToLegacy(db, store);
    }
    assert.equal(page.done, true);

    const baseKey = `starhold:universe:v${UNIVERSE_SCHEMA_VERSION}:player:${alpha.id}`;
    let slice = await store.get<{ player: { starshards: number } }>(baseKey, { fresh: true });
    assert.equal(slice?.player.starshards, 42);

    // Modify row store directly
    const row1 = raw.prepare("SELECT doc FROM save_players WHERE id = ?").get(alpha.id) as { doc: string };
    const doc1 = JSON.parse(row1.doc);
    doc1.starshards = 9999;
    raw.prepare("UPDATE save_players SET doc = ? WHERE id = ?").run(JSON.stringify(doc1), alpha.id);

    // Rollback again without restart parameter: since cursor stage was "done", it starts fresh from world page
    page = await rollbackRowsToLegacy(db, store);
    while (!page.done) {
      page = await rollbackRowsToLegacy(db, store);
    }
    slice = await store.get<{ player: { starshards: number } }>(baseKey, { fresh: true });
    assert.equal(slice?.player.starshards, 9999);

    // Modify row store again
    const row2 = raw.prepare("SELECT doc FROM save_players WHERE id = ?").get(alpha.id) as { doc: string };
    const doc2 = JSON.parse(row2.doc);
    doc2.starshards = 8888;
    raw.prepare("UPDATE save_players SET doc = ? WHERE id = ?").run(JSON.stringify(doc2), alpha.id);

    // Rollback with explicit ?restart=1
    page = await rollbackRowsToLegacy(db, store, { restart: true });
    while (!page.done) {
      page = await rollbackRowsToLegacy(db, store);
    }
    slice = await store.get<{ player: { starshards: number } }>(baseKey, { fresh: true });
    assert.equal(slice?.player.starshards, 8888);
  });

  it("restarts a partial cursor older than ROLLBACK_STALE_MS instead of resuming (B2-B9)", async () => {
    const { db, raw } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const store = createD1Store(db);
    const alpha = Object.values(source.players).find((p) => p.name === "OldHand")!;

    // Start a run, perform page 1 (world + first chunk)
    const page1 = await rollbackRowsToLegacy(db, store);
    assert.equal(page1.done, true); // fixture has only 2 players, fits in 1 page. Let's verify with 110 players to test multi-page.

    // Multi-player setup for partial cursor test
    const bigSource = createUniverse("Alpha Drift", 8, 8, { lazySeed: true });
    for (let i = 0; i < 70; i++) joinUniverse(bigSource, `Commander${i}`, 1_700_000_000_000 + i);
    const { db: bigDb, raw: bigRaw } = sqliteD1();
    await migrateAll(bigDb, bigSource);
    const bigStore = createD1Store(bigDb);

    const firstCommander = Object.values(bigSource.players).find((p) => p.name === "Commander0")!;

    // Run page 1
    const p1 = await rollbackRowsToLegacy(bigDb, bigStore);
    assert.equal(p1.done, false);

    // Change row store values
    const bigRow = bigRaw.prepare("SELECT doc FROM save_players WHERE id = ?").get(firstCommander.id) as { doc: string };
    const bigDoc = JSON.parse(bigRow.doc);
    bigDoc.starshards = 7777;
    bigRaw.prepare("UPDATE save_players SET doc = ? WHERE id = ?").run(JSON.stringify(bigDoc), firstCommander.id);

    // Make cursor stale by setting updatedAt 10 minutes in the past
    const staleTime = Date.now() - 10 * 60 * 1000;
    const metaRow = bigRaw.prepare("SELECT value FROM save_meta WHERE id = 'rollback'").get() as { value: string };
    const savedCursor = JSON.parse(metaRow.value);
    savedCursor.updatedAt = staleTime;
    bigRaw.prepare("UPDATE save_meta SET value = ? WHERE id = 'rollback'").run(JSON.stringify(savedCursor));

    // Next call should detect stale cursor and restart from page 1, picking up the updated value for Commander0
    let res = await rollbackRowsToLegacy(bigDb, bigStore);
    while (!res.done) {
      res = await rollbackRowsToLegacy(bigDb, bigStore);
    }

    const c0Key = `starhold:universe:v${UNIVERSE_SCHEMA_VERSION}:player:${firstCommander.id}`;
    const c0Slice = await bigStore.get<{ player: { starshards: number } }>(c0Key, { fresh: true });
    assert.equal(c0Slice?.player.starshards, 7777);
  });

  it("loads only page players on rollback and reports CPU & query counts at 115 players (B2-N1)", async () => {
    const { db: inner } = sqliteD1();
    const db = subrequestD1(inner, 50);
    const now = 1_700_000_000_000;
    const source = createUniverse("Alpha Drift", 8, 8, { lazySeed: true });
    if (source.seedCursor) source.seedCursor.done = true;
    for (let i = 0; i < 115; i++) joinUniverse(source, `FleetCmd${i}`, now + i);
    await migrateAll(inner, source);

    const store = createD1Store(db);
    const queryCounts: number[] = [];
    const cpuTimes: number[] = [];

    let done = false;
    let pageCount = 0;
    let totalPlayers = 0;

    while (!done) {
      db.reset();
      const started = performance.now();
      const result = await rollbackRowsToLegacy(db, store);
      const elapsed = performance.now() - started;
      const queries = db.count();

      queryCounts.push(queries);
      cpuTimes.push(elapsed);
      assert.ok(queries <= 50, `rollback page ${pageCount} used ${queries} queries (must be <= 50)`);

      totalPlayers = result.players;
      done = result.done;
      pageCount++;
    }

    const maxQueries = Math.max(...queryCounts);
    const totalCpuMs = cpuTimes.reduce((a, b) => a + b, 0);

    console.log(
      `rollback B2-N1 115 players report: pages=${pageCount}, totalPlayers=${totalPlayers}, maxQueriesPerPage=${maxQueries}, totalCpuMs=${totalCpuMs.toFixed(
        2,
      )}, queryCountsPerStep=${JSON.stringify(queryCounts)}`,
    );

    assert.equal(done, true);
    assert.ok(totalPlayers >= 115);
    assert.ok(maxQueries <= 50);
  });

  it("adds save_npc_bases without a destructive migration", () => {
    const sql = readFileSync(
      fileURLToPath(new URL("../../../migrations/0003_npc_bases.sql", import.meta.url)),
      "utf8",
    );
    assert.match(sql, /CREATE TABLE IF NOT EXISTS save_npc_bases/);
    assert.doesNotMatch(sql, /\bDROP\b/i);
    assert.doesNotMatch(sql, /\bRENAME\b/i);
    assert.doesNotMatch(sql, /\bALTER\b/i);
    console.log("MIGRATION_FILE migrations/0003_npc_bases.sql");
    console.log(sql);
  });

  it("moves blob bases into rows once and keeps an in-flight pirate fleet", async () => {
    const NOW = 1_700_000_000_000;
    const { db } = sqliteD1();
    const source = createUniverse("Blob pirates", 8, 8, { lazySeed: true });
    if (source.seedCursor) source.seedCursor.done = true;
    source.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    const { player } = joinUniverse(source, "Keeper", NOW);
    const home = source.planets[player.homePlanetId]!;
    const base = createPirateBase(source.seed ?? source.id, home.coords.galaxy, home.coords.system + 1, 4, NOW, 3);
    base.ships = { ...base.ships, hauler: 9 };
    const alien = createAlienBase(source, home.coords.galaxy, home.coords.system + 2, 5, NOW, player.id);
    alien.name = "Kept visitor";
    source.pirateBases = { [base.id]: base };
    source.alienBases = { [alien.id]: alien };
    source.fleets = {
      "raid-keep": {
        id: "raid-keep",
        ownerPlayerId: "npc_pirates",
        originPlanetId: base.id,
        originPirateBaseId: base.id,
        targetPlanetId: home.id,
        targetPlayerId: player.id,
        targetCoords: { ...home.coords },
        mission: "raid",
        ships: { hauler: 4 },
        cargo: { metal: 3, crystal: 0, deuterium: 0 },
        departedAt: NOW,
        arrivesAt: NOW + 60_000,
        phase: "outbound",
        reportId: null,
      },
    };
    await migrateAll(db, source);
    const stored = await db
      .prepare("SELECT version, doc FROM save_world WHERE id = 'world'")
      .bind()
      .first<{ version: number; doc: string }>();
    const fat = parseWorldShell(stored!.doc);
    fat.pirateBases = { [base.id]: base };
    fat.alienBases = { [alien.id]: alien };
    const fatText = JSON.stringify(fat);
    await db.prepare("UPDATE save_world SET doc = ? WHERE id = 'world'").bind(fatText).run();
    await db.prepare("DELETE FROM save_npc_bases").bind().run();

    let writes = 0;
    const counting: D1Like = {
      prepare(sql: string): D1Stmt {
        const stmt = db.prepare(sql);
        let bound: D1Stmt = stmt;
        const api: D1Stmt = {
          bind(...values: unknown[]) {
            bound = stmt.bind(...values);
            return api;
          },
          async first<T>() {
            return bound.first<T>();
          },
          async all<T>() {
            return bound.all<T>();
          },
          async run() {
            if (/\b(INSERT|UPDATE|DELETE)\b/i.test(sql)) writes += 1;
            return bound.run();
          },
        };
        return api;
      },
      async batch(statements) {
        return db.batch(statements);
      },
    };

    const firstLoad = await loadWorkingSet(counting, { full: true });
    assert.ok(writes > 0, "legacy blob did not write rows");
    const slim = await db
      .prepare("SELECT doc FROM save_world WHERE id = 'world'")
      .bind()
      .first<{ doc: string }>();
    const slimDoc = parseWorldShell(slim!.doc);
    assert.deepEqual(slimDoc.pirateBases, {});
    assert.deepEqual(slimDoc.alienBases, {});
    assert.ok(slim!.doc.length < fatText.length);
    assert.equal(firstLoad.universe.pirateBases?.[base.id]?.ships.hauler, 9);
    assert.equal(firstLoad.universe.alienBases?.[alien.id]?.name, "Kept visitor");
    assert.equal(firstLoad.universe.fleets["raid-keep"]?.phase, "outbound");
    assert.equal(firstLoad.universe.fleets["raid-keep"]?.ships.hauler, 4);
    assert.equal(firstLoad.universe.planets[home.id]?.ownerPlayerId, player.id);
    const migrated = migrateOrResetUniverse(structuredClone(firstLoad.universe));
    assert.equal(migrated.didReset, false);
    assert.equal(migrated.universe.fleets["raid-keep"]?.phase, "outbound");
    assert.equal(migrated.universe.fleets["raid-keep"]?.ships.hauler, 4);
    assert.equal(migrated.universe.players[player.id]?.name, "Keeper");
    const rowsAfter = await db
      .prepare("SELECT kind, galaxy, version, doc FROM save_npc_bases ORDER BY kind, galaxy")
      .bind()
      .all<{ kind: string; galaxy: number; version: number; doc: string }>();
    assert.equal(rowsAfter.results?.length, 2);

    writes = 0;
    const secondLoad = await loadWorkingSet(counting, { full: true });
    assert.equal(writes, 0, "second load wrote the base table again");
    const rowsAgain = await db
      .prepare("SELECT kind, galaxy, version, doc FROM save_npc_bases ORDER BY kind, galaxy")
      .bind()
      .all<{ kind: string; galaxy: number; version: number; doc: string }>();
    assert.deepEqual(rowsAgain.results, rowsAfter.results);
    assert.equal(secondLoad.universe.fleets["raid-keep"]?.ships.hauler, 4);
    assert.equal(secondLoad.universe.pirateBases?.[base.id]?.ships.hauler, 9);
    const worldAgain = await db
      .prepare("SELECT doc FROM save_world WHERE id = 'world'")
      .bind()
      .first<{ doc: string }>();
    assert.equal(worldAgain?.doc, slim!.doc);
  });

  it("stores 750 pirate bases outside the world document", async () => {
    const NOW = 1_700_000_000_000;
    const { db } = sqliteD1();
    const source = createUniverse("Seven fifty", 8, 8, { lazySeed: true });
    if (source.seedCursor) source.seedCursor.done = true;
    source.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    source.pirateBases = {};
    source.alienBases = {};
    let placed = 0;
    for (let galaxy = 1; galaxy <= MAP_GALAXIES && placed < PIRATE_TARGET_BASE_COUNT; galaxy += 1) {
      for (let system = 1; system <= 75 && placed < PIRATE_TARGET_BASE_COUNT; system += 1) {
        const base = createPirateBase(source.seed ?? source.id, galaxy, system, 8, NOW, 1);
        base.nextRaidAt = NOW + 86_400_000;
        source.pirateBases[base.id] = base;
        placed += 1;
      }
    }
    assert.equal(placed, 750);
    const fat = JSON.stringify({
      ...source,
      players: {},
      planets: {},
      fleets: {},
      reports: {},
      spyReports: {},
      expeditionReports: {},
      asteroids: {},
      debris: {},
    });
    await migrateAll(db, source);
    const stored = await db
      .prepare("SELECT doc FROM save_world WHERE id = 'world'")
      .bind()
      .first<{ doc: string }>();
    const doc = parseWorldShell(stored!.doc);
    assert.deepEqual(doc.pirateBases, {});
    assert.deepEqual(doc.alienBases, {});
    assert.ok(
      stored!.doc.length * 5 < fat.length,
      `world doc ${stored!.doc.length} bytes did not shrink from ${fat.length}`,
    );
    const count = await db
      .prepare("SELECT COUNT(*) AS n FROM save_npc_bases")
      .bind()
      .first<{ n: number }>();
    assert.equal(count?.n, MAP_GALAXIES);
    const loaded = await loadWorkingSet(db, { full: true });
    assert.equal(Object.keys(loaded.universe.pirateBases ?? {}).length, 750);
    assert.equal(loaded.universe.npcBaseCount, 750);
    console.log(
      `npc base world bytes slim=${stored!.doc.length} fat=${fat.length} galaxyRows=${count?.n}`,
    );
  });

  it("pages NPC bases and does not mint a second roster", async () => {
    const NOW = 1_700_000_000_000;
    const { db } = sqliteD1();
    const source = createUniverse("Paged bases", 8, 8, { lazySeed: true });
    if (source.seedCursor) source.seedCursor.done = true;
    source.pirateBossNextSpawnAt = Number.MAX_SAFE_INTEGER;
    source.pirateBases = {};
    const perGalaxy = 20;
    for (const galaxy of [1, 2]) {
      for (let index = 0; index < perGalaxy; index += 1) {
        const base = createPirateBase(source.seed ?? source.id, galaxy, index + 1, 8, NOW, 0);
        base.nextRaidAt = NOW + 86_400_000;
        base.lastGrewAt = NOW;
        base.lastFreeSpawnAt = NOW;
        source.pirateBases[base.id] = base;
      }
    }
    const total = perGalaxy * 2;
    await migrateAll(db, source);
    const store = createD1Store(db);
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((loaded) => {
          assert.equal(loaded.skipPirateTopUp, true);
          const seen = Object.values(loaded.pirateBases ?? {});
          assert.equal(seen.length, perGalaxy);
          assert.equal(new Set(seen.map((base) => base.coords.galaxy)).size, 1);
          tickPirates(loaded, NOW);
        }, { npc: true }),
    );
    const kept = await loadWorkingSet(db, { full: true });
    assert.equal(Object.keys(kept.universe.pirateBases ?? {}).length, total);
    const ids = Object.keys(kept.universe.pirateBases ?? {});
    assert.equal(new Set(ids).size, total);
  });

  it("loads a main 72096eb world-blob save without reset, then does not copy twice", async () => {
    const snap = JSON.parse(
      readFileSync(fileURLToPath(new URL("./fixtures/main-72096eb-npc-blob-save.json", import.meta.url)), "utf8"),
    ) as {
      builtOn: string;
      world: Array<{ id: string; version: number; doc: string }>;
      players: Array<{ id: string; version: number; doc: string }>;
      planets: Array<{ id: string; owner_id: string; galaxy: number; system: number; slot: number; kind: string; version: number; doc: string }>;
      fleets: Array<{ id: string; owner_id: string; target_owner_id: string; version: number; doc: string }>;
      meta: Array<{ id: string; value: string }>;
      expect: {
        fleet: { id: string; phase: string; ships: { hauler: number }; arrivesAt: number };
        bases: Array<{ id: string; kind: string; coords: { galaxy: number; system: number; slot: number }; level: number; name: string }>;
      };
    };
    const { db } = sqliteD1();
    await ensureRowTables(db);
    const world = snap.world[0]!;
    await db.prepare("INSERT INTO save_world (id, version, doc) VALUES (?, ?, ?)").bind(world.id, world.version, world.doc).run();
    for (const row of snap.players) {
      await db.prepare("INSERT INTO save_players (id, version, doc) VALUES (?, ?, ?)").bind(row.id, row.version, row.doc).run();
    }
    for (const row of snap.planets) {
      await db.prepare(
        "INSERT INTO save_planets (id, owner_id, galaxy, system, slot, kind, version, doc) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ).bind(row.id, row.owner_id, row.galaxy, row.system, row.slot, row.kind, row.version, row.doc).run();
    }
    for (const row of snap.fleets) {
      await db.prepare(
        "INSERT INTO save_fleets (id, owner_id, target_owner_id, version, doc) VALUES (?, ?, ?, ?, ?)",
      ).bind(row.id, row.owner_id, row.target_owner_id, row.version, row.doc).run();
    }
    for (const row of snap.meta) {
      await db.prepare("INSERT INTO save_meta (id, value) VALUES (?, ?)").bind(row.id, row.value).run();
    }

    let writes = 0;
    const counting = countingD1(db, () => {
      writes += 1;
    });
    const firstLoad = await loadWorkingSet(counting, { full: true });
    const migrated = migrateOrResetUniverse(structuredClone(firstLoad.universe));
    const fleet = migrated.universe.fleets[snap.expect.fleet.id];
    const bases = [
      ...Object.values(migrated.universe.pirateBases ?? {}).map((base) => ({
        id: base.id,
        kind: "pirate",
        coords: base.coords,
        level: base.level,
        name: base.name,
      })),
      ...Object.values(migrated.universe.alienBases ?? {}).map((base) => ({
        id: base.id,
        kind: "alien",
        coords: base.coords,
        level: base.level,
        name: base.name,
      })),
    ].sort((a, b) => a.id.localeCompare(b.id));
    const rowsAfter = await db.prepare("SELECT kind, galaxy, version, doc FROM save_npc_bases ORDER BY kind, galaxy").bind().all<{
      kind: string;
      galaxy: number;
      version: number;
      doc: string;
    }>();
    const firstReport = {
      builtOn: snap.builtOn,
      didReset: migrated.didReset,
      fleet: fleet
        ? { id: fleet.id, phase: fleet.phase, ships: fleet.ships, arrivesAt: fleet.arrivesAt, originPirateBaseId: fleet.originPirateBaseId }
        : null,
      bases,
      npcRows: rowsAfter.results?.length,
      copyWrites: writes,
    };
    console.log(`SAVE_COMPAT_FIRST ${JSON.stringify(firstReport)}`);
    assert.equal(migrated.didReset, false);
    assert.equal(fleet?.phase, "outbound");
    assert.equal(fleet?.ships.hauler, 4);
    assert.deepEqual(bases, [...snap.expect.bases].sort((a, b) => a.id.localeCompare(b.id)));
    assert.ok(writes > 0);

    writes = 0;
    const secondLoad = await loadWorkingSet(counting, { full: true });
    const rowsAgain = await db.prepare("SELECT kind, galaxy, version, doc FROM save_npc_bases ORDER BY kind, galaxy").bind().all<{
      kind: string;
      galaxy: number;
      version: number;
      doc: string;
    }>();
    const secondBases = [
      ...Object.values(secondLoad.universe.pirateBases ?? {}),
      ...Object.values(secondLoad.universe.alienBases ?? {}),
    ].map((base) => base.id).sort();
    console.log(`SAVE_COMPAT_SECOND ${JSON.stringify({ copyWrites: writes, baseIds: secondBases, rowsUnchanged: JSON.stringify(rowsAgain.results) === JSON.stringify(rowsAfter.results) })}`);
    assert.equal(writes, 0);
    assert.deepEqual(rowsAgain.results, rowsAfter.results);
    assert.equal(secondBases.length, bases.length);
    assert.equal(new Set(secondBases).size, bases.length);
  });

  it("finishes a partial npc-base copy on the next load without duplicating bases", async () => {
    const snap = JSON.parse(
      readFileSync(fileURLToPath(new URL("./fixtures/main-72096eb-npc-blob-save.json", import.meta.url)), "utf8"),
    ) as {
      world: Array<{ id: string; version: number; doc: string }>;
      players: Array<{ id: string; version: number; doc: string }>;
      planets: Array<{ id: string; owner_id: string; galaxy: number; system: number; slot: number; kind: string; version: number; doc: string }>;
      fleets: Array<{ id: string; owner_id: string; target_owner_id: string; version: number; doc: string }>;
      meta: Array<{ id: string; value: string }>;
    };
    const { db } = sqliteD1();
    await ensureRowTables(db);
    const world = snap.world[0]!;
    await db.prepare("INSERT INTO save_world (id, version, doc) VALUES (?, ?, ?)").bind(world.id, world.version, world.doc).run();
    for (const row of snap.players) {
      await db.prepare("INSERT INTO save_players (id, version, doc) VALUES (?, ?, ?)").bind(row.id, row.version, row.doc).run();
    }
    for (const row of snap.planets) {
      await db.prepare(
        "INSERT INTO save_planets (id, owner_id, galaxy, system, slot, kind, version, doc) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ).bind(row.id, row.owner_id, row.galaxy, row.system, row.slot, row.kind, row.version, row.doc).run();
    }
    for (const row of snap.fleets) {
      await db.prepare(
        "INSERT INTO save_fleets (id, owner_id, target_owner_id, version, doc) VALUES (?, ?, ?, ?, ?)",
      ).bind(row.id, row.owner_id, row.target_owner_id, row.version, row.doc).run();
    }
    const blob = JSON.parse(world.doc) as UniverseState;
    const galaxyOne = Object.values(blob.pirateBases ?? {}).filter((base) => base.coords.galaxy === 1);
    assert.ok(galaxyOne.length >= 2);
    const partial = { [galaxyOne[0]!.id]: galaxyOne[0]! };
    await db.prepare(
      "INSERT INTO save_npc_bases (kind, galaxy, destroyed, version, doc) VALUES ('pirate', 1, 0, 1, ?)",
    ).bind(JSON.stringify(partial)).run();
    console.log(`PARTIAL_BEFORE ${JSON.stringify({
      blobPirates: Object.keys(blob.pirateBases ?? {}),
      blobAliens: Object.keys(blob.alienBases ?? {}),
      storedPirateGalaxy1: Object.keys(partial),
    })}`);

    let writes = 0;
    const counting = countingD1(db, () => {
      writes += 1;
    });
    const loaded = await loadWorkingSet(counting, { full: true });
    const seen = [
      ...Object.values(loaded.universe.pirateBases ?? {}),
      ...Object.values(loaded.universe.alienBases ?? {}),
    ].map((base) => ({ id: base.id, coords: base.coords, level: base.level })).sort((a, b) => a.id.localeCompare(b.id));
    const stored = await db.prepare("SELECT kind, galaxy, doc FROM save_npc_bases ORDER BY kind, galaxy").bind().all<{
      kind: string;
      galaxy: number;
      doc: string;
    }>();
    const rowIds = (stored.results ?? []).map((row) => ({
      kind: row.kind,
      galaxy: row.galaxy,
      ids: Object.keys(JSON.parse(row.doc) as object).sort(),
    }));
    console.log(`PARTIAL_AFTER ${JSON.stringify({ bases: seen, rows: rowIds, copyWrites: writes })}`);
    assert.equal(seen.length, 4);
    assert.equal(new Set(seen.map((base) => base.id)).size, 4);
    assert.deepEqual(
      seen.map((base) => base.id),
      [...Object.keys(blob.pirateBases ?? {}), ...Object.keys(blob.alienBases ?? {})].sort(),
    );
    const pirateGalaxy = rowIds.find((row) => row.kind === "pirate" && row.galaxy === 1);
    assert.deepEqual(pirateGalaxy?.ids, galaxyOne.map((base) => base.id).sort());

    const migrated = migrateOrResetUniverse(structuredClone(loaded.universe));
    assert.equal(migrated.didReset, false);
    assert.equal(migrated.universe.fleets["raid-main"]?.phase, "outbound");

    writes = 0;
    await loadWorkingSet(counting, { full: true });
    const storedAgain = await db.prepare("SELECT kind, galaxy, version, doc FROM save_npc_bases ORDER BY kind, galaxy").bind().all();
    console.log(`PARTIAL_SECOND ${JSON.stringify({ copyWrites: writes, rowCount: storedAgain.results?.length })}`);
    assert.equal(writes, 0);
    assert.equal(storedAgain.results?.length, stored.results?.length);
  });
});

describe("highscore 7-day rank snapshots", () => {
  function boardDoc(raw: DatabaseSync): {
    rows: Array<{ playerId: string; rank: number; rankHistory?: Array<{ day: string; rank: number }> }>;
  } {
    const row = raw.prepare("SELECT doc FROM save_highscores WHERE id = 'board'").get() as { doc: string };
    return JSON.parse(row.doc) as {
      rows: Array<{ playerId: string; rank: number; rankHistory?: Array<{ day: string; rank: number }> }>;
    };
  }

  function shiftUtcDay(day: string, delta: number): string {
    const [year, month, date] = day.split("-").map(Number);
    const next = new Date(Date.UTC(year!, (month ?? 1) - 1, date ?? 1));
    next.setUTCDate(next.getUTCDate() + delta);
    return next.toISOString().slice(0, 10);
  }

  async function maintain(db: D1Like): Promise<void> {
    const store = createD1Store(db);
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () => withUniverse(() => undefined, { maintenance: true }),
    );
  }

  it("writes one UTC day on maintenance and does not duplicate that day", async () => {
    resetMemoryUniverse();
    const { db, raw } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const migrated = boardDoc(raw);
    const stripped = {
      ...migrated,
      rows: migrated.rows.map(({ rankHistory: _history, ...row }) => row),
    };
    raw.prepare("UPDATE save_highscores SET doc = ? WHERE id = 'board'").run(JSON.stringify(stripped));

    const day = utcHighscoreDay(Date.now());
    await maintain(db);
    const first = boardDoc(raw);
    assert.ok(first.rows.length >= 2);
    for (const row of first.rows) {
      assert.deepEqual(row.rankHistory, [{ day, rank: row.rank }]);
    }

    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const stored = raw.prepare("SELECT doc FROM save_highscores WHERE id = 'board'").get() as { doc: string };
    await runWithScope(
      { kv: createD1Store(db), db, mode: "d1", method: "GET", cpuMs: 0 },
      () => withUniverseRead(() => undefined, { playerIds: [alpha.id], galaxy: 1, system: 1 }),
    );
    const afterRead = raw.prepare("SELECT doc FROM save_highscores WHERE id = 'board'").get() as { doc: string };
    assert.equal(afterRead.doc, stored.doc);

    await maintain(db);
    const second = boardDoc(raw);
    for (const row of second.rows) {
      assert.equal(row.rankHistory?.length, 1);
      assert.equal(row.rankHistory?.[0]?.day, day);
      assert.equal(row.rankHistory?.[0]?.rank, row.rank);
      assert.equal(new Set(row.rankHistory?.map((point) => point.day)).size, 1);
    }
  });

  it("drops the oldest day so each commander keeps at most 7 points", async () => {
    assert.equal(HIGHSCORE_RANK_HISTORY_DAYS, 7);
    resetMemoryUniverse();
    const { db, raw } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const today = utcHighscoreDay(Date.now());
    const seeded = Array.from({ length: HIGHSCORE_RANK_HISTORY_DAYS }, (_, index) => ({
      day: shiftUtcDay(today, index - HIGHSCORE_RANK_HISTORY_DAYS),
      rank: index + 1,
    }));
    const current = boardDoc(raw);
    raw.prepare("UPDATE save_highscores SET doc = ? WHERE id = 'board'").run(JSON.stringify({
      ...current,
      rows: current.rows.map((row) => ({ ...row, rankHistory: seeded })),
    }));

    await maintain(db);
    const after = boardDoc(raw);
    const expectedDays = [...seeded.slice(1).map((point) => point.day), today];
    assert.equal(expectedDays.length, 7);
    for (const row of after.rows) {
      assert.equal(row.rankHistory?.length, 7);
      assert.deepEqual(row.rankHistory?.map((point) => point.day), expectedDays);
      assert.equal(row.rankHistory?.[0]?.day, shiftUtcDay(today, -6));
      assert.equal(row.rankHistory?.[0]?.rank, seeded[1]?.rank);
      assert.equal(row.rankHistory?.[6]?.day, today);
      assert.equal(row.rankHistory?.[6]?.rank, row.rank);
      assert.equal(new Set(row.rankHistory?.map((point) => point.day)).size, 7);
    }
  });

  it("loads a legacy board with no history and does not invent a sparkline on read", async () => {
    resetMemoryUniverse();
    const { db, raw } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const current = boardDoc(raw);
    const legacyRows = current.rows.map(({ rankHistory: _history, ...row }) => row);
    const legacyDoc = JSON.stringify(legacyRows);
    const builtAt = Date.now();
    raw.prepare("UPDATE save_highscores SET doc = ?, built_at = ? WHERE id = 'board'").run(legacyDoc, builtAt);
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    await runWithScope(
      { kv: createD1Store(db), db, mode: "d1", method: "GET", cpuMs: 0 },
      () => withUniverseRead((universe) => {
        const view = playerView(universe, alpha.id, Date.now(), 1, 1, { skipUniverseTick: true });
        assert.ok(view.highscores.length >= 2);
        for (const row of view.highscores) assert.equal(row.rankHistory, undefined);
        assert.ok(view.highscores.some((row) => row.playerId === alpha.id));
      }, { playerIds: [alpha.id], galaxy: 1, system: 1 }),
    );
    const afterRead = raw.prepare("SELECT doc FROM save_highscores WHERE id = 'board'").get() as { doc: string };
    assert.equal(afterRead.doc.includes("rankHistory"), false);

    const objectDoc = JSON.stringify({ rows: legacyRows, hallOfFame: [], hallOfShame: [] });
    raw.prepare("UPDATE save_highscores SET doc = ?, built_at = ? WHERE id = 'board'").run(objectDoc, builtAt);
    await runWithScope(
      { kv: createD1Store(db), db, mode: "d1", method: "GET", cpuMs: 0 },
      () => withUniverseRead((universe) => {
        const view = playerView(universe, alpha.id, Date.now(), 1, 1, { skipUniverseTick: true });
        assert.ok(view.highscores.every((row) => row.rankHistory === undefined));
      }, { playerIds: [alpha.id], galaxy: 1, system: 1 }),
    );
    const afterObject = raw.prepare("SELECT doc FROM save_highscores WHERE id = 'board'").get() as { doc: string };
    assert.equal(afterObject.doc.includes("rankHistory"), false);
  });

  it("keeps stored rank history when a normal save rewrites a commander row", async () => {
    resetMemoryUniverse();
    const { db, raw } = sqliteD1();
    const source = fixture();
    await migrateAll(db, source);
    const today = utcHighscoreDay(Date.now());
    const current = boardDoc(raw);
    const legacyRows = current.rows.map(({ rankHistory: _history, ...row }) => row);
    raw.prepare("UPDATE save_highscores SET doc = ? WHERE id = 'board'").run(JSON.stringify({
      ...current,
      rows: legacyRows,
    }));
    await maintain(db);
    const before = boardDoc(raw);
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    await runWithScope(
      { kv: createD1Store(db), db, mode: "d1", method: "POST", cpuMs: 0 },
      () => withUniverse((universe) => {
        const player = universe.players[alpha.id]!;
        player.starshards = (player.starshards ?? 0) + 1;
      }, { playerIds: [alpha.id] }),
    );
    const after = boardDoc(raw);
    for (const row of after.rows) {
      const previous = before.rows.find((item) => item.playerId === row.playerId);
      assert.deepEqual(row.rankHistory, previous?.rankHistory);
      assert.equal(row.rankHistory?.length, 1);
      assert.equal(row.rankHistory?.[0]?.day, today);
    }
  });
});

describe("abandon colony row save", () => {
  it("deletes the colony and its moon row and keeps debris", async () => {
    const { db } = sqliteD1();
    const source = fixture();
    const alpha = Object.values(source.players).find((player) => player.name === "OldHand")!;
    const home = source.planets[alpha.homePlanetId]!;
    let coords: { galaxy: number; system: number; slot: number } | null = null;
    for (let system = 1; system <= 40 && !coords; system++) {
      const taken = new Set(
        Object.values(source.planets)
          .filter((planet) => planet.kind !== "moon" && planet.coords.galaxy === 1 && planet.coords.system === system)
          .map((planet) => planet.coords.slot),
      );
      for (let slot = 1; slot <= 15; slot++) {
        if (!taken.has(slot)) {
          coords = { galaxy: 1, system, slot };
          break;
        }
      }
    }
    assert.ok(coords);
    const colonyId = "colony-row";
    const moonId = "colony-row-moon";
    const colony: PlanetState = {
      ...structuredClone(home),
      id: colonyId,
      name: "Far Reach",
      coords,
      kind: "planet",
      parentPlanetId: null,
      moonId,
      resources: { metal: 111, crystal: 222, deuterium: 333 },
    };
    const moon: PlanetState = {
      ...structuredClone(colony),
      id: moonId,
      name: "Far Reach Moon",
      kind: "moon",
      parentPlanetId: colonyId,
      moonId: null,
      resources: { metal: 9, crystal: 8, deuterium: 7 },
    };
    source.planets[colonyId] = colony;
    source.planets[moonId] = moon;
    alpha.planetIds = [...alpha.planetIds, colonyId, moonId];
    const debrisKey = `${coords.galaxy}:${coords.system}:${coords.slot}`;
    source.debris[debrisKey] = { coords, metal: 50, crystal: 25 };
    await migrateAll(db, source);
    const store = createD1Store(db);
    await runWithScope(
      { kv: store, db, mode: "d1", method: "POST", cpuMs: 0 },
      () =>
        withUniverse((universe) => {
          const result = abandonColony(universe, alpha.id, colonyId);
          assert.equal(result.ok, true);
        }, { playerIds: [alpha.id], planetIds: [colonyId, moonId] }),
    );
    const loaded = await loadWorkingSet(db, { full: true });
    assert.equal(loaded.universe.planets[colonyId], undefined);
    assert.equal(loaded.universe.planets[moonId], undefined);
    assert.equal(loaded.universe.players[alpha.id]?.planetIds.includes(colonyId), false);
    assert.equal(loaded.universe.players[alpha.id]?.planetIds.includes(moonId), false);
    assert.ok(loaded.universe.planets[alpha.homePlanetId]);
    assert.equal(loaded.universe.debris[debrisKey]?.metal, 50);
    assert.equal(loaded.universe.debris[debrisKey]?.crystal, 25);
  });
});


function countingD1(inner: D1Like, onWrite: () => void): D1Like {
  return {
    prepare(sql: string): D1Stmt {
      const stmt = inner.prepare(sql);
      let bound: D1Stmt = stmt;
      const api: D1Stmt = {
        bind(...values: unknown[]) {
          bound = stmt.bind(...values);
          return api;
        },
        async first<T>() {
          return bound.first<T>();
        },
        async all<T>() {
          return bound.all<T>();
        },
        async run() {
          if (/\b(INSERT|UPDATE|DELETE)\b/i.test(sql)) onWrite();
          return bound.run();
        },
      };
      return api;
    },
    async batch(statements) {
      return inner.batch(statements);
    },
  };
}

describe("B7-87 row push hook", () => {
  it("B7-87 commits push only after saveWorkingSet and drops an unchanged set", () => {
    const source = readFileSync(fileURLToPath(new URL("./row-store.ts", import.meta.url)), "utf8");
    const saveAt = source.indexOf("await saveWorkingSet(db, loaded, scoresDue, pruneMail)");
    const commitAt = source.indexOf("commitPush(loaded.universe)", saveAt);
    const unchanged = source.indexOf("if (!changed(loaded) && !scoresDue && !pruneMail)");
    assert.equal(saveAt > 0, true);
    assert.equal(commitAt > saveAt, true);
    assert.match(source.slice(unchanged, unchanged + 280), /dropPush\(loaded\.universe\)/);
    assert.match(source, /commitPush\(played\.loaded\.universe\)/);
    const idle = source.indexOf("dropPush(played.loaded.universe)");
    assert.match(source.slice(idle, idle + 220), /drainPush\(db\)/);
  });
});
