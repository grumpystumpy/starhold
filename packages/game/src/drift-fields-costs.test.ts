import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import * as catalog from "./catalog.js";
import {
  buildingUpgradeCost,
  buildingUpgradeSeconds,
  effectiveFieldsCap,
  fieldsCap,
  fieldsRemaining,
  mantleLoomFieldsBonus,
} from "./formulas.js";
import type { BuildingId, PlanetState, UniverseState } from "./types.js";
import { buyShopItem } from "./world-shop-items.js";
import { grantStarshards } from "./world-boosts.js";
import { migrateOrResetUniverse } from "./world-migrate.js";
import { previewBuildingUpgrade } from "./queue-block.js";
import { createUniverse, joinUniverse } from "./world.js";

const DRIFT: BuildingId[] = [
  "riftSiphon",
  "echoVault",
  "anomalyForge",
  "driftBeacon",
];

/** Next-upgrade cost from level 0..4, captured as the B7-146 table. */
const DRIFT_COSTS: Record<string, Array<[number, number, number]>> = {
  riftSiphon: [
    [4000, 2000, 1000],
    [8800, 4400, 2200],
    [19360, 9680, 4840],
    [42592, 21296, 10648],
    [93702, 46851, 23425],
  ],
  echoVault: [
    [6000, 4000, 0],
    [14100, 9400, 0],
    [33135, 22090, 0],
    [77867, 51911, 0],
    [182988, 121992, 0],
  ],
  anomalyForge: [
    [5000, 5000, 2000],
    [11750, 11750, 4700],
    [27612, 27612, 11045],
    [64889, 64889, 25955],
    [152490, 152490, 60996],
  ],
  driftBeacon: [
    [10000, 7500, 5000],
    [25000, 18750, 12500],
    [62500, 46875, 31250],
    [156250, 117187, 78125],
    [390625, 292968, 195312],
  ],
};

/** buildingUpgradeSeconds at levels 0..4 on 8bb07ad (old costGrowth, nanite 0, rig 0). */
const DRIFT_SECONDS: Record<string, number[]> = {
  riftSiphon: [45, 81, 145.8, 262.44000000000005, 472.3920000000001],
  echoVault: [40, 76, 144.4, 274.35999999999996, 521.2839999999999],
  anomalyForge: [50, 95, 180.5, 342.94999999999993, 651.6049999999999],
  driftBeacon: [60, 120, 240, 480, 960],
};

/** Cost and time for every non-drift building at levels 0..4 on 8bb07ad. */
const OTHER_SNAPSHOT: Record<string, { costs: Array<[number, number, number]>; times: number[] }> = {
  metalMine: { costs: [[60, 15, 0], [90, 22, 0], [135, 33, 0], [202, 50, 0], [303, 75, 0]], times: [8, 12, 18, 27, 40.5] },
  crystalMine: { costs: [[48, 24, 0], [76, 38, 0], [122, 61, 0], [196, 98, 0], [314, 157, 0]], times: [10, 16, 25.600000000000005, 40.96000000000001, 65.53600000000002] },
  deutSynth: { costs: [[225, 75, 0], [337, 112, 0], [506, 168, 0], [759, 253, 0], [1139, 379, 0]], times: [12, 18, 27, 40.5, 60.75] },
  solarPlant: { costs: [[75, 30, 0], [112, 45, 0], [168, 67, 0], [253, 101, 0], [379, 151, 0]], times: [8, 12, 18, 27, 40.5] },
  metalStorage: { costs: [[1000, 0, 0], [2000, 0, 0], [4000, 0, 0], [8000, 0, 0], [16000, 0, 0]], times: [6, 12, 24, 48, 96] },
  crystalStorage: { costs: [[1000, 500, 0], [2000, 1000, 0], [4000, 2000, 0], [8000, 4000, 0], [16000, 8000, 0]], times: [6, 12, 24, 48, 96] },
  deutTank: { costs: [[1000, 1000, 0], [2000, 2000, 0], [4000, 4000, 0], [8000, 8000, 0], [16000, 16000, 0]], times: [6, 12, 24, 48, 96] },
  shipyard: { costs: [[300, 150, 0], [600, 300, 0], [1200, 600, 0], [2400, 1200, 0], [4800, 2400, 0]], times: [20, 40, 80, 160, 320] },
  researchLab: { costs: [[180, 120, 0], [360, 240, 0], [720, 480, 0], [1440, 960, 0], [2880, 1920, 0]], times: [18, 36, 72, 144, 288] },
  lunarBase: { costs: [[2000, 4000, 0], [4000, 8000, 0], [8000, 16000, 0], [16000, 32000, 0], [32000, 64000, 0]], times: [30, 60, 120, 240, 480] },
  sensorArray: { costs: [[4000, 8000, 2000], [8000, 16000, 4000], [16000, 32000, 8000], [32000, 64000, 16000], [64000, 128000, 32000]], times: [40, 80, 160, 320, 640] },
  jumpGate: { costs: [[8000, 16000, 8000], [16000, 32000, 16000], [32000, 64000, 32000], [64000, 128000, 64000], [128000, 256000, 128000]], times: [60, 120, 240, 480, 960] },
  chronoLathe: { costs: [[1000000, 500000, 200000], [2500000, 1250000, 500000], [6250000, 3125000, 1250000], [15625000, 7812500, 3125000], [39062500, 19531250, 7812500]], times: [3600, 9000, 22500, 56250, 140625] },
  mantleLoom: { costs: [[50000, 100000, 30000], [100000, 200000, 60000], [200000, 400000, 120000], [400000, 800000, 240000], [800000, 1600000, 480000]], times: [120, 240, 480, 960, 1920] },
  rigFoundry: { costs: [[400, 200, 100], [800, 400, 200], [1600, 800, 400], [3200, 1600, 800], [6400, 3200, 1600]], times: [40, 80, 160, 320, 640] },
  salvageYard: { costs: [[2500, 1500, 500], [5000, 3000, 1000], [10000, 6000, 2000], [20000, 12000, 4000], [40000, 24000, 8000]], times: [36, 72, 144, 288, 576] },
  aiConclave: { costs: [[2000000, 1000000, 400000], [5000000, 2500000, 1000000], [12500000, 6250000, 2500000], [31250000, 15625000, 6250000], [78125000, 39062500, 15625000]], times: [7200, 18000, 45000, 112500, 281250] },
};

function readUniverse(name: string): UniverseState {
  const path = fileURLToPath(
    new URL(`../../../apps/server/src/fixtures/${name}`, import.meta.url),
  );
  return JSON.parse(readFileSync(path, "utf8")) as UniverseState;
}

function zeroBuildings(planet: PlanetState): void {
  for (const id of Object.keys(planet.buildings) as BuildingId[]) {
    planet.buildings[id] = 0;
  }
}

function miniBody(): PlanetState {
  const universe = createUniverse("Drift fields", 1);
  const { planet } = joinUniverse(universe, "Drifter", 5_000);
  const body = universe.planets[planet.id]!;
  body.flags = { mini: true };
  zeroBuildings(body);
  body.fieldsCap = 80;
  return body;
}

describe("B7-145 drift field bonus", () => {
  it("B7-145 adds 50 fields at read time and leaves the stored roll alone", () => {
    assert.equal(catalog.MINI_FIELDS_BONUS, 50);
    const low = miniBody();
    assert.equal(low.fieldsCap, 80);
    assert.equal(fieldsCap(low), 130);
    assert.equal(fieldsRemaining(low), 130);
    low.fieldsCap = 140;
    assert.equal(fieldsCap(low), 190);

    const normal = miniBody();
    delete normal.flags;
    normal.fieldsCap = 163;
    assert.equal(fieldsCap(normal), 163 + mantleLoomFieldsBonus(normal));

    const moon = miniBody();
    moon.kind = "moon";
    moon.fieldsCap = 12;
    moon.buildings.lunarBase = 1;
    const plain = structuredClone(moon);
    delete plain.flags;
    assert.equal(fieldsCap(moon), fieldsCap(plain));

    const colony = miniBody();
    assert.equal(
      effectiveFieldsCap(colony, {
        homePlanetId: "somewhere-else",
        colonyFields: 10,
        colonyFieldMult: 1.1,
      }),
      Math.floor((130 + 10) * 1.1),
    );
    assert.equal(
      effectiveFieldsCap(colony, {
        homePlanetId: colony.id,
        colonyFields: 99,
        colonyFieldMult: 2,
      }),
      130,
    );
  });

  it("B7-145 blocks a build at the new cap and allows one field below it", () => {
    const universe = createUniverse("Drift queue", 1);
    const { player, planet } = joinUniverse(universe, "Yard", 6_000);
    const body = universe.planets[planet.id]!;
    body.flags = { mini: true };
    zeroBuildings(body);
    body.fieldsCap = 80;
    body.resources = { metal: 1e15, crystal: 1e15, deuterium: 1e15 };
    body.buildings.metalMine = 0;
    body.buildings.crystalMine = 129;
    const allowed = previewBuildingUpgrade(body, player, "metalMine", 8_000);
    assert.equal(allowed.ok, true, allowed.ok ? "" : allowed.error);

    body.buildings.crystalMine = 130;
    const blocked = previewBuildingUpgrade(body, player, "metalMine", 8_000);
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.match(blocked.error, /free planet fields/i);
  });

  it("B7-145 shop field purchase raises a mini stored cap by the item bonus only", () => {
    const universe = createUniverse("Drift shop", 1);
    const { player, planet } = joinUniverse(universe, "Shop", 7_000);
    const body = universe.planets[planet.id]!;
    body.flags = { mini: true };
    zeroBuildings(body);
    body.fieldsCap = 80;
    grantStarshards(player, 500);
    const bought = buyShopItem(universe, {
      playerId: player.id,
      itemId: "item_planet_fields_s",
      targetPlanetId: body.id,
    });
    assert.equal(bought.ok, true, bought.ok ? "" : bought.error);
    assert.equal(body.fieldsCap, 85);
    assert.equal(fieldsCap(body), 135);
  });

  it("B7-145 old save keeps its stored fieldsCap and reads the bonus", () => {
    const raw = readUniverse("pre-row-save.json");
    const planetId = "plnt_fixture_row";
    const source = raw.planets[planetId]!;
    const metal = source.resources.metal;
    const mine = source.buildings.metalMine;
    source.flags = { mini: true };
    source.fieldsCap = 80;
    source.buildings.riftSiphon = 1;
    source.buildings.echoVault = 2;
    source.buildings.anomalyForge = 3;
    source.buildings.driftBeacon = 1;
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    const body = loaded.universe.planets[planetId]!;
    assert.equal(body.resources.metal, metal);
    assert.equal(body.buildings.metalMine, mine);
    assert.equal(body.buildings.riftSiphon, 1);
    assert.equal(body.buildings.echoVault, 2);
    assert.equal(body.buildings.anomalyForge, 3);
    assert.equal(body.buildings.driftBeacon, 1);
    assert.equal(body.fieldsCap, 80);
    assert.equal(fieldsCap(body), 130);
    assert.deepEqual(buildingUpgradeCost("riftSiphon", 1), {
      metal: 8800,
      crystal: 4400,
      deuterium: 2200,
    });
    assert.deepEqual(buildingUpgradeCost("echoVault", 2), {
      metal: 33135,
      crystal: 22090,
      deuterium: 0,
    });
    const again = migrateOrResetUniverse(structuredClone(loaded.universe));
    assert.equal(again.didReset, false);
    assert.equal(again.universe.planets[planetId]!.fieldsCap, 80);
    assert.equal(again.universe.planets[planetId]!.buildings.anomalyForge, 3);
    assert.equal(fieldsCap(again.universe.planets[planetId]!), 130);
  });
});

describe("B7-146 drift special costs", () => {
  it("B7-146 matches the cost table and keeps the old build times", () => {
    for (const id of DRIFT) {
      assert.equal(catalog.BUILDINGS[id].timeGrowth, { riftSiphon: 1.8, echoVault: 1.9, anomalyForge: 1.9, driftBeacon: 2.0 }[id]);
      for (let level = 0; level < 5; level += 1) {
        const cost = buildingUpgradeCost(id, level);
        const [metal, crystal, deuterium] = DRIFT_COSTS[id]![level]!;
        assert.deepEqual(cost, { metal, crystal, deuterium }, `${id} L${level + 1}`);
        assert.equal(buildingUpgradeSeconds(id, level), DRIFT_SECONDS[id]![level], `${id} time ${level}`);
      }
    }
    const ids = Object.keys(catalog.BUILDINGS);
    assert.deepEqual(ids.filter((id) => !DRIFT.includes(id as BuildingId)).sort(), Object.keys(OTHER_SNAPSHOT).sort());
    for (const id of Object.keys(OTHER_SNAPSHOT) as BuildingId[]) {
      const snap = OTHER_SNAPSHOT[id]!;
      for (let level = 0; level < 5; level += 1) {
        const cost = buildingUpgradeCost(id, level);
        const [metal, crystal, deuterium] = snap.costs[level]!;
        assert.deepEqual(cost, { metal, crystal, deuterium }, `${id} cost ${level}`);
        assert.equal(buildingUpgradeSeconds(id, level), snap.times[level], `${id} time ${level}`);
      }
    }
  });
});
