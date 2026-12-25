import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { PlanetState, PlayerState, ResearchId, Resources, UniverseState } from "./types.js";
import { installDeterministicInputs } from "./test-determinism.js";
import { moonRoll, tryFormMoon } from "./world-moons.js";
import { normalizeResearchQueue } from "./world-queue-normalize.js";
import { cancelQueueItem } from "./world-queue-manage.js";
import { queueResearch } from "./world-research-queue.js";
import { migrateOrResetUniverse } from "./world-migrate.js";
import { advanceUniverse } from "./world-arrival.js";
import { createUniverse, joinUniverse, setActivePlanet } from "./world.js";

const NOW = 1_700_000_000_000;
/** SHA-256 of JSON.stringify(universe) after omit-planetId queueResearch.
 * New worlds include buildings.salvageYard = 0 and buildings.aiConclave = 0.
 * Older saves still omit both. */
const GOLDEN_OMIT_SHA256 = "5196123b5ea90f5967b2f4dd908077dc525264ca423169c6818d13bf9325a2fb";

function moonSeed(): string {
  for (let i = 0; i < 10_000; i++) {
    const seed = `b7150_${i}`;
    if (moonRoll(seed) < 20) return seed;
  }
  throw new Error("no moon seed");
}

function addPlanet(
  universe: UniverseState,
  player: PlayerState,
  template: PlanetState,
  id: string,
  labLevel: number,
  resources: Resources,
): PlanetState {
  const planet = structuredClone(template);
  planet.id = id;
  planet.name = id;
  planet.kind = "planet";
  planet.parentPlanetId = null;
  planet.moonId = null;
  planet.coords = {
    ...template.coords,
    system: template.coords.system + player.planetIds.length,
  };
  planet.buildings.researchLab = labLevel;
  planet.resources = { ...resources };
  planet.lastTickAt = NOW;
  planet.buildQueue = [];
  planet.shipQueue = [];
  planet.defenseQueue = [];
  universe.planets[id] = planet;
  player.planetIds.push(id);
  return planet;
}

function settle(universe: UniverseState): void {
  for (const planet of Object.values(universe.planets)) planet.lastTickAt = NOW;
  advanceUniverse(universe, NOW);
  for (const planet of Object.values(universe.planets)) planet.lastTickAt = NOW;
}

function buildWorlds(network: number) {
  installDeterministicInputs(150, NOW);
  const universe = createUniverse("B7-150 pay", 1);
  const joined = joinUniverse(universe, "Pay", NOW);
  const player = universe.players[joined.player.id]!;
  const home = universe.planets[player.activePlanetId]!;
  home.buildings.researchLab = 1;
  home.lastTickAt = NOW;
  const rich = addPlanet(universe, player, home, "rich", 8, {
    metal: 50_000,
    crystal: 50_000,
    deuterium: 50_000,
  });
  const poor = addPlanet(universe, player, home, "poor", 4, {
    metal: 0,
    crystal: 10,
    deuterium: 10,
  });
  const moon = tryFormMoon(
    universe,
    home,
    { metal: 5_000_000, crystal: 0, deuterium: 0 },
    moonSeed(),
    NOW,
  );
  assert.ok(moon);
  moon.buildings.researchLab = 6;
  moon.resources = { metal: 20_000, crystal: 20_000, deuterium: 20_000 };
  moon.lastTickAt = NOW;
  player.research.researchNetwork = network;
  settle(universe);
  const homeNow = universe.planets[player.homePlanetId]!;
  homeNow.buildings.researchLab = 1;
  homeNow.resources = { metal: 0, crystal: 50, deuterium: 500 };
  homeNow.lastTickAt = NOW;
  universe.planets[rich.id]!.buildings.researchLab = 8;
  universe.planets[rich.id]!.resources = {
    metal: 50_000,
    crystal: 50_000,
    deuterium: 50_000,
  };
  universe.planets[rich.id]!.lastTickAt = NOW;
  universe.planets[poor.id]!.buildings.researchLab = 4;
  universe.planets[poor.id]!.resources = { metal: 0, crystal: 10, deuterium: 10 };
  universe.planets[poor.id]!.lastTickAt = NOW;
  universe.planets[moon.id]!.buildings.researchLab = 6;
  universe.planets[moon.id]!.resources = {
    metal: 20_000,
    crystal: 20_000,
    deuterium: 20_000,
  };
  universe.planets[moon.id]!.lastTickAt = NOW;
  player.research.researchNetwork = network;
  return {
    universe,
    player,
    homeId: player.homePlanetId,
    richId: rich.id,
    poorId: poor.id,
    moonId: moon.id,
  };
}

function freezeRandom(): void {
  Math.random = () => 0.42;
}

function firstDiff(a: unknown, b: unknown, path = "$", depth = 0): string | null {
  if (Object.is(a, b)) return null;
  if (
    depth > 6 ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    a == null ||
    b == null
  ) {
    return `${path}: ${JSON.stringify(a)?.slice(0, 100)} != ${JSON.stringify(b)?.slice(0, 100)}`;
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
    const diff = firstDiff(left[key], right[key], `${path}.${key}`, depth + 1);
    if (diff) return diff;
  }
  return null;
}

function stripPaidFrom(universe: UniverseState): UniverseState {
  const copy = structuredClone(universe);
  for (const player of Object.values(copy.players)) {
    for (const item of player.researchQueue ?? []) {
      delete item.paidFromPlanetId;
    }
  }
  return copy;
}

function fillQueue(universe: UniverseState, playerId: string): void {
  const player = universe.players[playerId]!;
  player.researchQueue.push({
    id: "q_full",
    kind: "research",
    researchId: "energyTech",
    targetLevel: 1,
    enqueuedAt: NOW,
    workSeconds: 999_999,
    startedAt: NOW,
    completesAt: NOW + 86_400_000_000,
    paidCost: { metal: 0, crystal: 1, deuterium: 0 },
  });
}

describe("B7-150 pay for research from any owned world", () => {
  it("B7-150 differential: paying from P matches switch-then-research", () => {
    const projects: ResearchId[] = ["energyTech", "computerTech", "gravityWell", "armourTech"];
    const prices: Record<string, Resources | undefined> = {};
    for (const network of [0, 2]) {
      const built = buildWorlds(network);
      const payers = [built.homeId, built.richId, built.poorId, built.moonId];
      for (const researchId of projects) {
        for (const payerId of payers) {
          const start = structuredClone(built.universe);
          if (researchId === "armourTech") fillQueue(start, built.player.id);
          const open = start.players[built.player.id]!.activePlanetId;
          const direct = structuredClone(start);
          const switched = structuredClone(start);
          freezeRandom();
          const directResult = queueResearch(direct, built.player.id, researchId, NOW, payerId);
          freezeRandom();
          const switchedOpen = setActivePlanet(switched, built.player.id, payerId, NOW);
          const switchedResult = queueResearch(switched, built.player.id, researchId, NOW);
          const restored = setActivePlanet(switched, built.player.id, open, NOW);
          const label = `network ${network} ${researchId} from ${payerId}`;
          assert.equal(switchedOpen.ok, true, label);
          assert.equal(directResult.ok, switchedResult.ok, label);
          assert.equal(directResult.ok ? "" : directResult.error, switchedResult.ok ? "" : switchedResult.error, label);
          if (directResult.ok) {
            assert.equal(restored.ok, true, label);
            assert.equal(direct.players[built.player.id]!.activePlanetId, open, label);
            const diff = firstDiff(direct, switched);
            assert.equal(diff, null, `${label} ${diff}`);
            const item = direct.players[built.player.id]!.researchQueue.at(-1)!;
            assert.equal(item.paidFromPlanetId, payerId, label);
            if (researchId === "computerTech" && (payerId === built.homeId || payerId === built.richId)) {
              prices[`${network}:${payerId}`] = item.paidCost;
            }
            if (researchId === "energyTech" && payerId === built.richId) {
              assert.equal(direct.planets[built.homeId]!.resources.crystal, 50, label);
              assert.ok(direct.planets[built.richId]!.resources.crystal < 50_000, label);
            }
          }
        }
      }
    }
    const homeCost = prices[`0:${buildWorlds(0).homeId}`];
    const richCost = prices["0:rich"];
    assert.ok(homeCost && richCost);
    assert.notDeepEqual(homeCost, richCost);
    console.log(
      "B7-150 differential prices",
      JSON.stringify({ home: homeCost, rich: richCost }),
    );
    const net2 = buildWorlds(2);
    const homeTime = prices[`2:${net2.homeId}`];
    assert.ok(homeTime);
  });

  it("B7-150 golden: omitting planetId matches main aside from paidFromPlanetId", () => {
    const restore = installDeterministicInputs(150, NOW);
    try {
      const universe = createUniverse("B7-150 golden", 1);
      const joined = joinUniverse(universe, "Golden", NOW);
      const player = universe.players[joined.player.id]!;
      const home = universe.planets[player.activePlanetId]!;
      home.buildings.researchLab = 1;
      home.resources = { metal: 10_000, crystal: 10_000, deuterium: 10_000 };
      home.lastTickAt = NOW;
      const result = queueResearch(universe, player.id, "computerTech", NOW);
      assert.equal(result.ok, true);
      const item = player.researchQueue[0]!;
      assert.equal(item.paidFromPlanetId, player.activePlanetId);
      assert.equal(item.researchId, "computerTech");
      assert.deepEqual(item.paidCost, { metal: 0, crystal: 39, deuterium: 79 });
      const stripped = stripPaidFrom(universe);
      assert.equal(
        Object.hasOwn(stripped.players[player.id]!.researchQueue[0]!, "paidFromPlanetId"),
        false,
      );
      const hash = createHash("sha256").update(JSON.stringify(stripped)).digest("hex");
      assert.equal(hash, GOLDEN_OMIT_SHA256);
      console.log("B7-150 golden", hash);
    } finally {
      restore();
    }
  });

  it("B7-150 unowned and other-player planetId leave the universe unchanged", () => {
    const restore = installDeterministicInputs(151, NOW);
    try {
      const universe = createUniverse("B7-150 deny", 1, 1, { lazySeed: true });
      if (universe.seedCursor) universe.seedCursor.done = true;
      const owner = joinUniverse(universe, "Owner", NOW).player;
      const other = joinUniverse(universe, "Other", NOW + 1).player;
      const home = universe.planets[owner.activePlanetId]!;
      home.buildings.researchLab = 1;
      home.resources = { metal: 10_000, crystal: 10_000, deuterium: 10_000 };
      home.lastTickAt = NOW;
      const before = JSON.stringify(universe);
      const missing = queueResearch(universe, owner.id, "computerTech", NOW, "plnt_missing");
      assert.equal(missing.ok, false);
      assert.equal(missing.error, "You do not own that planet.");
      assert.equal(JSON.stringify(universe), before);
      const foreign = queueResearch(universe, owner.id, "computerTech", NOW, other.homePlanetId);
      assert.equal(foreign.ok, false);
      assert.equal(foreign.error, "You do not own that planet.");
      assert.equal(JSON.stringify(universe), before);
      assert.equal(owner.activePlanetId, home.id);
    } finally {
      restore();
    }
  });

  it("B7-150 refund returns to the world that paid", () => {
    const restore = installDeterministicInputs(152, NOW);
    try {
      const universe = createUniverse("B7-150 refund", 1, 1, { lazySeed: true });
      if (universe.seedCursor) universe.seedCursor.done = true;
      const player = joinUniverse(universe, "Refund", NOW).player;
      const home = universe.planets[player.activePlanetId]!;
      home.buildings.researchLab = 1;
      home.resources = { metal: 0, crystal: 50, deuterium: 500 };
      home.lastTickAt = NOW;
      const rich = addPlanet(universe, player, home, "rich", 8, {
        metal: 10_000,
        crystal: 10_000,
        deuterium: 10_000,
      });
      const stocks = (id: string) => universe.planets[id]!.resources;
      const started = queueResearch(universe, player.id, "energyTech", NOW, rich.id);
      assert.equal(started.ok, true);
      const front = player.researchQueue[0]!;
      assert.equal(front.paidFromPlanetId, rich.id);
      const paid = { ...front.paidCost };
      assert.equal(stocks(home.id).crystal, 50);
      assert.equal(stocks(rich.id).crystal, 10_000 - paid.crystal);
      front.startedAt = NOW - 1_000;
      front.completesAt = NOW + 86_400_000_000;
      const cancelNow = NOW + 5_000;
      for (const planet of Object.values(universe.planets)) planet.lastTickAt = cancelNow;
      const cancelled = cancelQueueItem(
        universe,
        player.id,
        { kind: "research", itemId: front.id },
        cancelNow,
      );
      assert.equal(cancelled.ok, true);
      assert.equal(
        stocks(rich.id).crystal,
        10_000 - paid.crystal + Math.floor(paid.crystal * 0.5),
      );
      assert.equal(
        stocks(rich.id).deuterium,
        10_000 - paid.deuterium + Math.floor(paid.deuterium * 0.5),
      );
      assert.equal(stocks(home.id).crystal, 50);

      player.researchQueue = [
        {
          id: "q_front",
          kind: "research",
          researchId: "energyTech",
          targetLevel: 1,
          enqueuedAt: NOW,
          workSeconds: 999_999,
          startedAt: NOW,
          completesAt: NOW + 86_400_000_000,
          paidCost: { metal: 0, crystal: 2, deuterium: 0 },
          paidFromPlanetId: home.id,
        },
        {
          id: "q_pending",
          kind: "research",
          researchId: "computerTech",
          targetLevel: 1,
          enqueuedAt: NOW,
          workSeconds: 999_999,
          startedAt: null,
          completesAt: NOW + 86_400_000_000,
          paidCost: { metal: 4, crystal: 6, deuterium: 8 },
          paidFromPlanetId: rich.id,
        },
      ];
      const richBefore = { ...stocks(rich.id) };
      const pendingNow = cancelNow + 1_000;
      for (const planet of Object.values(universe.planets)) planet.lastTickAt = pendingNow;
      const pending = cancelQueueItem(
        universe,
        player.id,
        { kind: "research", itemId: "q_pending" },
        pendingNow,
      );
      assert.equal(pending.ok, true);
      assert.equal(stocks(rich.id).metal, richBefore.metal + 4);
      assert.equal(stocks(rich.id).crystal, richBefore.crystal + 6);
      assert.equal(stocks(rich.id).deuterium, richBefore.deuterium + 8);

      setActivePlanet(universe, player.id, rich.id, pendingNow);
      player.researchQueue = [
        {
          id: "q_old",
          kind: "research",
          researchId: "computerTech",
          targetLevel: 1,
          enqueuedAt: NOW,
          workSeconds: 999_999,
          startedAt: null,
          completesAt: NOW + 86_400_000_000,
          paidCost: { metal: 10, crystal: 0, deuterium: 0 },
        },
      ];
      const openBefore = universe.planets[rich.id]!.resources.metal;
      const homeBefore = universe.planets[home.id]!.resources.metal;
      const oldNow = pendingNow + 1_000;
      for (const planet of Object.values(universe.planets)) planet.lastTickAt = oldNow;
      const old = cancelQueueItem(universe, player.id, { kind: "research", itemId: "q_old" }, oldNow);
      assert.equal(old.ok, true);
      assert.equal(universe.planets[rich.id]!.resources.metal, openBefore + 10);
      assert.equal(universe.planets[home.id]!.resources.metal, homeBefore);

      setActivePlanet(universe, player.id, home.id, oldNow);
      player.researchQueue = [
        {
          id: "q_gone",
          kind: "research",
          researchId: "computerTech",
          targetLevel: 1,
          enqueuedAt: NOW,
          workSeconds: 999_999,
          startedAt: null,
          completesAt: NOW + 86_400_000_000,
          paidCost: { metal: 7, crystal: 0, deuterium: 0 },
          paidFromPlanetId: "rich-sold",
        },
      ];
      const fallbackBefore = universe.planets[home.id]!.resources.metal;
      const goneNow = oldNow + 1_000;
      for (const planet of Object.values(universe.planets)) planet.lastTickAt = goneNow;
      const gone = cancelQueueItem(
        universe,
        player.id,
        { kind: "research", itemId: "q_gone" },
        goneNow,
      );
      assert.equal(gone.ok, true);
      assert.equal(universe.planets[home.id]!.resources.metal, fallbackBefore + 7);
    } finally {
      restore();
    }
  });

  it("B7-150 normalize keeps paidFromPlanetId and does not invent it", () => {
    const now = NOW;
    const round = normalizeResearchQueue(
      [
        {
          id: "q_new",
          kind: "research",
          researchId: "energyTech",
          targetLevel: 2,
          enqueuedAt: now,
          completesAt: now + 1_000,
          workSeconds: 10,
          startedAt: now,
          paidCost: { metal: 1, crystal: 2, deuterium: 3 },
          paidFromPlanetId: "plnt_payer",
        },
        {
          id: "q_old",
          kind: "research",
          researchId: "computerTech",
          targetLevel: 1,
          enqueuedAt: now,
          completesAt: now + 1_000,
          workSeconds: 10,
          startedAt: null,
          paidCost: { metal: 0, crystal: 1, deuterium: 0 },
        },
      ],
      now,
    );
    assert.equal(round[0]!.paidFromPlanetId, "plnt_payer");
    assert.equal(Object.hasOwn(round[1]!, "paidFromPlanetId"), false);
    const again = normalizeResearchQueue(JSON.parse(JSON.stringify(round)), now);
    assert.deepEqual(again, round);
    assert.equal(Object.hasOwn(again[1]!, "paidFromPlanetId"), false);

    const raw = JSON.parse(
      readFileSync(
        fileURLToPath(new URL("../../../apps/server/src/fixtures/pre-row-save.json", import.meta.url)),
        "utf8",
      ),
    ) as UniverseState;
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    const player = loaded.universe.players.plyr_fixture_row!;
    const item = player.researchQueue[0]!;
    assert.equal(item.id, "q_fixture_energy");
    assert.equal(item.researchId, "energyTech");
    assert.equal(item.targetLevel, 4);
    assert.equal(Object.hasOwn(item, "paidFromPlanetId"), false);
    const planet = loaded.universe.planets.plnt_fixture_row!;
    const crystal = planet.resources.crystal;
    const deuterium = planet.resources.deuterium;
    const metal = planet.resources.metal;
    for (const body of Object.values(loaded.universe.planets)) body.lastTickAt = item.startedAt ?? NOW;
    const cancelled = cancelQueueItem(
      loaded.universe,
      player.id,
      { kind: "research", itemId: item.id },
      item.startedAt ?? NOW,
    );
    assert.equal(cancelled.ok, true);
    assert.equal(player.researchQueue.length, 0);
    assert.equal(planet.resources.crystal, crystal + item.paidCost.crystal);
    assert.equal(planet.resources.deuterium, deuterium + item.paidCost.deuterium);
    assert.equal(planet.resources.metal, metal);
    assert.equal(player.research.energyTech, 3);
  });
});
