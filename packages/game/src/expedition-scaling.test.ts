import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EXPEDITION_SLOT, SHIP_ORDER } from "./catalog.js";
import { recordCombatReport } from "./combat-share.js";
import {
  emptyDefenses,
  emptyFleetShips,
  emptyResearch,
  empirePoints,
  fleetCargoCapacity,
  normalizeFleetShips,
  shipStockPoints,
} from "./formulas.js";
import type { CombatReport, FleetMission, FleetShips } from "./types.js";
import {
  MILESTONE_STEP_GROWTH,
  SHIPS_DESTROYED_MILESTONE_BASE,
  UNIVERSE_POINTS_MILESTONE_BASE,
  expeditionMilestoneSteps,
  milestoneStepsUnlocked,
  milestoneThreshold,
  readUniverseMilestones,
  totalUniversePoints,
} from "./universe-milestones.js";
import {
  ambushDifficultyUnit,
  ambushShipFraction,
  ambushTechDelta,
  expeditionAmbushResearch,
  expeditionBlackHoleRoll,
  expeditionKindFromRoll,
  expeditionResourceTier,
  expeditionRoll,
  resourceFind,
  resolveExpeditionArrival,
  scaleAmbushFleet,
} from "./world-expedition.js";
import { abandonColony } from "./world-abandon-colony.js";
import { destroyMiniPlanet } from "./world-mini.js";
import {
  createUniverse,
  ensureUniverseShape,
  joinUniverse,
  migrateOrResetUniverse,
} from "./world.js";

const FAST_CARGO_POINTS = 1.8;
const FAST_CARGO_HOLD = 10_000;

function fastCargoCount(pointsAtLeast: number, cargoAtLeast: number): number {
  return Math.max(
    Math.ceil(pointsAtLeast / FAST_CARGO_POINTS),
    Math.ceil(cargoAtLeast / FAST_CARGO_HOLD),
  );
}

function findSum(ships: FleetShips, roll: number, universe?: Parameters<typeof resourceFind>[2]): number {
  const found = resourceFind(ships, roll, universe);
  return found.metal + found.crystal + found.deuterium;
}

function mixedFleet(): FleetShips {
  return normalizeFleetShips({
    scout: 1,
    hauler: 3,
    cruiser: 20,
    bomber: 50,
    voidforgeTitan: 8,
    worldEater: 4,
    swarmMothership: 2,
  });
}

describe("expedition ambush scaling", () => {
  it("keeps pirate and alien fractions and tech inside the difficulty bands", () => {
    assert.equal(ambushShipFraction(false, 0), 0.5);
    assert.ok(Math.abs(ambushShipFraction(false, 9999) - 0.9) < 1e-12);
    assert.equal(ambushTechDelta(false, 0), -2);
    assert.equal(ambushTechDelta(false, 4999), -2);
    assert.equal(ambushTechDelta(false, 5000), -1);
    assert.equal(ambushTechDelta(false, 9999), -1);

    assert.equal(ambushShipFraction(true, 0), 0.75);
    assert.ok(Math.abs(ambushShipFraction(true, 9999) - 0.9) < 1e-12);
    assert.equal(ambushTechDelta(true, 0), 2);
    assert.equal(ambushTechDelta(true, 4999), 2);
    assert.equal(ambushTechDelta(true, 5000), 3);
    assert.equal(ambushTechDelta(true, 9999), 3);

    const pirateTech = new Set<number>();
    const alienTech = new Set<number>();
    const sent = mixedFleet();
    for (let n = 0; n < 2_000; n++) {
      const fleetId = `flt_ambush_${n}`;
      const at = 1_000_000 + n;
      const unit = ambushDifficultyUnit(fleetId, at);
      assert.ok(unit >= 0 && unit < 10_000);
      const pirateFraction = ambushShipFraction(false, unit);
      const alienFraction = ambushShipFraction(true, unit);
      assert.ok(pirateFraction >= 0.5 && pirateFraction <= 0.9);
      assert.ok(alienFraction >= 0.75 && alienFraction <= 0.9);
      assert.ok(pirateFraction <= 0.95 && alienFraction <= 0.95);
      pirateTech.add(ambushTechDelta(false, unit));
      alienTech.add(ambushTechDelta(true, unit));

      for (const isAlien of [false, true]) {
        const enemy = scaleAmbushFleet(sent, isAlien, fleetId, at);
        assert.deepEqual(enemy, scaleAmbushFleet(sent, isAlien, fleetId, at));
        const fraction = ambushShipFraction(isAlien, unit);
        for (const id of SHIP_ORDER) {
          const count = sent[id] ?? 0;
          const got = enemy[id] ?? 0;
          if (count <= 0) {
            assert.equal(got, 0);
            continue;
          }
          const scaled = Math.floor(count * fraction);
          const capped = Math.min(scaled, Math.floor(count * 0.95));
          assert.equal(got, Math.max(1, capped));
          assert.ok(got <= Math.max(1, Math.floor(count * 0.95)));
        }
      }
    }
    assert.deepEqual([...pirateTech].sort((a, b) => a - b), [-2, -1]);
    assert.deepEqual([...alienTech].sort((a, b) => a - b), [2, 3]);
  });

  it("floors ambush tech at 0 and mirrors heavy hulls on a resolved pirate fight", () => {
    const low = emptyResearch();
    low.weaponsTech = 0;
    low.armourTech = 1;
    low.shieldingTech = 0;
    let sawEasy = false;
    let sawHard = false;
    for (let n = 0; n < 2_000 && !(sawEasy && sawHard); n++) {
      const research = expeditionAmbushResearch(low, false, `flt_tech_${n}`, 50_000);
      const delta = ambushTechDelta(false, ambushDifficultyUnit(`flt_tech_${n}`, 50_000));
      assert.equal(research.weaponsTech, 0);
      assert.equal(research.shieldingTech, 0);
      assert.equal(research.armourTech, Math.max(0, 1 + delta));
      assert.ok(research.weaponsTech >= 0);
      if (delta === -2) sawEasy = true;
      if (delta === -1) sawHard = true;
    }
    assert.equal(sawEasy && sawHard, true);

    const high = emptyResearch();
    high.weaponsTech = 4;
    high.armourTech = 5;
    high.shieldingTech = 6;
    const alien = expeditionAmbushResearch(high, true, "flt_alien_tech", 77);
    const alienDelta = ambushTechDelta(true, ambushDifficultyUnit("flt_alien_tech", 77));
    assert.ok(alienDelta === 2 || alienDelta === 3);
    assert.equal(alien.weaponsTech, 4 + alienDelta);
    assert.equal(alien.armourTech, 5 + alienDelta);
    assert.equal(alien.shieldingTech, 6 + alienDelta);

    const universe = createUniverse("Ambush Mirror", 4);
    const joined = joinUniverse(universe, "Raider", 300_000);
    joined.player.firstExpeditionCompleted = true;
    joined.player.research.weaponsTech = 8;
    joined.player.research.armourTech = 7;
    joined.player.research.shieldingTech = 6;
    const sent = mixedFleet();
    const fleetId = "flt_mirror_pirates";
    let at = 300_100;
    while (
      expeditionBlackHoleRoll(fleetId, at) ||
      expeditionKindFromRoll(expeditionRoll(fleetId, at)) !== "pirates"
    ) {
      at += 1;
    }
    const fleet: FleetMission = {
      id: fleetId,
      ownerPlayerId: joined.player.id,
      originPlanetId: joined.planet.id,
      targetPlanetId: null,
      targetPlayerId: null,
      targetCoords: { galaxy: 1, system: 1, slot: EXPEDITION_SLOT },
      mission: "expedition",
      ships: sent,
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: at - 1_000,
      arrivesAt: at,
      phase: "outbound",
      reportId: null,
    };
    universe.fleets[fleet.id] = fleet;
    resolveExpeditionArrival(universe, fleet, at);
    const combat = Object.values(universe.reports).find(
      (report) => report.missionId === fleetId && report.defenderPlayerId === "npc_pirates",
    );
    assert.ok(combat);
    assert.deepEqual(combat.defenderBefore, scaleAmbushFleet(sent, false, fleetId, at));
    assert.ok((combat.defenderBefore.worldEater ?? 0) >= 1);
    assert.ok((combat.defenderBefore.voidforgeTitan ?? 0) >= 1);
    assert.ok((combat.defenderBefore.bomber ?? 0) >= 1);
    assert.equal(combat.defenderBefore.interceptor ?? 0, 0);
    assert.equal(readUniverseMilestones(universe).expeditionsCompleted, 1);
    assert.equal(readUniverseMilestones(universe).battlesFought, 1);
  });
});

describe("expedition fleet-point resource tiers", () => {
  const bands: Array<[number, number, number | null, number, number, boolean]> = [
    [1, 1, 50_000, 1_000_000, 2_000_000, false],
    [2, 50_001, 250_000, 2_000_000, 5_000_000, false],
    [3, 250_001, 1_000_000, 5_000_000, 12_500_000, false],
    [4, 1_000_001, 5_000_000, 12_500_000, 30_000_000, false],
    [5, 5_000_001, 25_000_000, 30_000_000, 75_000_000, false],
    [6, 25_000_001, 75_000_000, 75_000_000, 150_000_000, true],
    [7, 75_000_001, 200_000_000, 150_000_000, 300_000_000, true],
    [8, 200_000_001, 500_000_000, 300_000_000, 600_000_000, true],
    [9, 500_000_001, 1_500_000_000, 600_000_000, 1_100_000_000, true],
    [10, 1_500_000_001, null, 1_100_000_000, 2_000_000_000, true],
  ];

  it("maps every tier boundary and pays the rolled band when cargo can hold it", () => {
    assert.equal(expeditionResourceTier(0.96), null);
    assert.equal(findSum({ hauler: 1 }, 0), 0);
    for (const [tier, minPoints, maxPoints, minPay, maxPay, scales] of bands) {
      const atMin = expeditionResourceTier(minPoints);
      assert.equal(atMin?.tier, tier);
      assert.equal(atMin?.min, minPay);
      assert.equal(atMin?.max, maxPay);
      assert.equal(atMin?.scalesWithMilestones, scales);
      if (maxPoints != null) {
        assert.equal(expeditionResourceTier(maxPoints)?.tier, tier);
        assert.equal(expeditionResourceTier(maxPoints + 0.5)?.tier, tier === 10 ? 10 : tier + 1);
      }
      const count = fastCargoCount(minPoints, maxPay);
      const ships = normalizeFleetShips({ fastCargo: count });
      const points = shipStockPoints(ships);
      assert.equal(expeditionResourceTier(points)?.tier, tier);
      assert.ok(fleetCargoCapacity(ships) >= maxPay);
      assert.equal(findSum(ships, 0), minPay);
      assert.equal(findSum(ships, 39), maxPay);
      const mid = findSum(ships, 10);
      assert.ok(mid >= minPay && mid <= maxPay);
    }
    assert.equal(expeditionResourceTier(1_500_000_001)?.tier, 10);
    const tooHeavy = normalizeFleetShips({ worldEater: 200 });
    assert.ok(shipStockPoints(tooHeavy) > 1_000_000);
    assert.equal(findSum(tooHeavy, 0), 0);
    assert.equal(fleetCargoCapacity(tooHeavy), 0);
  });

  it("caps a find at cargo and leaves tiers 1–5 unchanged when milestones step up", () => {
    const small = normalizeFleetShips({ hauler: 2 });
    assert.ok(shipStockPoints(small) >= 1);
    assert.equal(findSum(small, 39), fleetCargoCapacity(small));

    const universe = createUniverse("Milestone scale", 2);
    const joined = joinUniverse(universe, "Hauler", 400_000);
    universe.milestones = {
      shipsDestroyed: SHIPS_DESTROYED_MILESTONE_BASE,
      battlesFought: 1_000,
      expeditionsCompleted: 2_500,
      enemyMiniPlanetsDestroyed: 10,
    };
    const beforePoints = totalUniversePoints(universe);
    assert.ok(beforePoints < UNIVERSE_POINTS_MILESTONE_BASE);
    assert.equal(expeditionMilestoneSteps(universe), 4);

    const perTitan = shipStockPoints({ voidforgeTitan: 1 });
    const titans = Math.ceil((UNIVERSE_POINTS_MILESTONE_BASE - beforePoints) / perTitan);
    universe.planets[joined.planet.id]!.ships.voidforgeTitan = titans;
    const boostedPoints = totalUniversePoints(universe);
    assert.ok(boostedPoints >= UNIVERSE_POINTS_MILESTONE_BASE);
    assert.ok(boostedPoints < milestoneThreshold(UNIVERSE_POINTS_MILESTONE_BASE, 2));
    assert.equal(expeditionMilestoneSteps(universe), 5);
    let summed = 0;
    for (const player of Object.values(universe.players)) {
      summed += empirePoints(universe, player);
    }
    assert.equal(summed, boostedPoints);

    const tier6 = normalizeFleetShips({
      fastCargo: fastCargoCount(25_000_001, 150_000_000),
    });
    assert.equal(expeditionResourceTier(shipStockPoints(tier6))?.tier, 6);
    assert.equal(findSum(tier6, 0), 75_000_000);
    assert.equal(findSum(tier6, 0, universe), 78_750_000);

    for (const minPoints of [1, 50_001, 250_001, 1_000_001, 5_000_001]) {
      const tier = expeditionResourceTier(minPoints);
      assert.ok(tier && tier.tier <= 5);
      const ships = normalizeFleetShips({
        fastCargo: fastCargoCount(minPoints, tier.max),
      });
      assert.equal(expeditionResourceTier(shipStockPoints(ships))?.tier, tier.tier);
      assert.equal(findSum(ships, 0, universe), findSum(ships, 0));
      assert.equal(findSum(ships, 39, universe), findSum(ships, 39));
    }

    universe.planets[joined.planet.id]!.ships.voidforgeTitan = 0;
    assert.ok(totalUniversePoints(universe) < UNIVERSE_POINTS_MILESTONE_BASE);
    assert.equal(expeditionMilestoneSteps(universe), 4);
    assert.equal(findSum(tier6, 0, universe), 78_000_000);
  });

  it("keeps a class yield from loading more than the fleet can carry", () => {
    const universe = createUniverse("Cargo cap yield", 2);
    const joined = joinUniverse(universe, "Explorer", 500_000);
    joined.player.firstExpeditionCompleted = true;
    joined.player.playerClass = {
      classId: "explorer",
      chosenAt: 1,
      changeCount: 0,
      lastChangeAt: null,
    };
    const ships = normalizeFleetShips({ fastCargo: 100 });
    const cap = fleetCargoCapacity(ships);
    assert.equal(cap, 1_000_000);
    const fleetId = "flt_cargo_cap";
    let at = 500_100;
    while (
      expeditionBlackHoleRoll(fleetId, at) ||
      expeditionKindFromRoll(expeditionRoll(fleetId, at)) !== "resources"
    ) {
      at += 1;
    }
    const fleet: FleetMission = {
      id: fleetId,
      ownerPlayerId: joined.player.id,
      originPlanetId: joined.planet.id,
      targetPlanetId: null,
      targetPlayerId: null,
      targetCoords: { ...joined.planet.coords, slot: EXPEDITION_SLOT },
      mission: "expedition",
      ships,
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: at - 1_000,
      arrivesAt: at,
      phase: "outbound",
      reportId: null,
    };
    resolveExpeditionArrival(universe, fleet, at);
    const hauled = fleet.cargo.metal + fleet.cargo.crystal + fleet.cargo.deuterium;
    assert.equal(hauled, cap);
    assert.equal(readUniverseMilestones(universe).expeditionsCompleted, 1);
  });
});

describe("universe milestone counters", () => {
  it("steps each track by +60% and rounds the mini-planet thresholds", () => {
    assert.equal(MILESTONE_STEP_GROWTH, 1.6);
    assert.deepEqual(
      [1, 2, 3, 4].map((step) => milestoneThreshold(5_000_000, step)),
      [5_000_000, 8_000_000, 12_800_000, 20_480_000],
    );
    assert.deepEqual(
      [1, 2, 3, 4].map((step) => milestoneThreshold(50_000, step)),
      [50_000, 80_000, 128_000, 204_800],
    );
    assert.deepEqual(
      [1, 2, 3, 4].map((step) => milestoneThreshold(1_000, step)),
      [1_000, 1_600, 2_560, 4_096],
    );
    assert.deepEqual(
      [1, 2, 3, 4].map((step) => milestoneThreshold(2_500, step)),
      [2_500, 4_000, 6_400, 10_240],
    );
    assert.deepEqual(
      [1, 2, 3, 4].map((step) => milestoneThreshold(10, step)),
      [10, 16, 26, 41],
    );
    assert.equal(milestoneStepsUnlocked(49_999, 50_000), 0);
    assert.equal(milestoneStepsUnlocked(50_000, 50_000), 1);
    assert.equal(milestoneStepsUnlocked(79_999, 50_000), 1);
    assert.equal(milestoneStepsUnlocked(80_000, 50_000), 2);
    assert.equal(milestoneStepsUnlocked(15, 10), 1);
    assert.equal(milestoneStepsUnlocked(16, 10), 2);
    assert.equal(milestoneStepsUnlocked(25, 10), 2);
    assert.equal(milestoneStepsUnlocked(26, 10), 3);
    assert.equal(milestoneStepsUnlocked(40, 10), 3);
    assert.equal(milestoneStepsUnlocked(41, 10), 4);
  });

  it("counts destroyed hulls and battles, and ignores a self-destroyed or abandoned mini", () => {
    const universe = createUniverse("Milestone counters", 5);
    const owner = joinUniverse(universe, "Owner", 600_000);
    const other = joinUniverse(universe, "Other", 600_001);
    const report: CombatReport = {
      id: "rpt_ms",
      at: 600_100,
      missionId: "flt_ms",
      attackerPlayerId: other.player.id,
      defenderPlayerId: owner.player.id,
      attackerName: "Other",
      defenderName: "Owner",
      targetCoords: { galaxy: 1, system: 1, slot: 1 },
      attackerBefore: normalizeFleetShips({ scout: 5 }),
      attackerAfter: normalizeFleetShips({ scout: 2 }),
      defenderBefore: normalizeFleetShips({ cruiser: 4 }),
      defenderAfter: normalizeFleetShips({ cruiser: 1 }),
      defensesBefore: emptyDefenses(),
      defensesAfter: emptyDefenses(),
      loot: { metal: 0, crystal: 0, deuterium: 0 },
      debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
      outcome: "attacker_win",
      rounds: 2,
      summary: "fight",
    };
    recordCombatReport(universe, report);
    assert.equal(readUniverseMilestones(universe).battlesFought, 1);
    assert.equal(readUniverseMilestones(universe).shipsDestroyed, 6);
    recordCombatReport(universe, { ...report, id: "rpt_ms_2" });
    assert.equal(readUniverseMilestones(universe).battlesFought, 2);
    assert.equal(readUniverseMilestones(universe).shipsDestroyed, 12);

    const ids = [...(universe.miniPlanetIds ?? [])];
    assert.ok(ids.length >= 4);
    const [selfId, enemyId, abandonId, emptyId] = ids;
    const selfMini = universe.planets[selfId!]!;
    const enemyMini = universe.planets[enemyId!]!;
    const abandonMini = universe.planets[abandonId!]!;
    const emptyMini = universe.planets[emptyId!]!;
    for (const mini of [selfMini, enemyMini, abandonMini]) {
      mini.ownerPlayerId = owner.player.id;
      mini.flags = { ...(mini.flags ?? {}), mini: true, miniKind: "standard" };
      owner.player.planetIds.push(mini.id);
    }
    destroyMiniPlanet(
      universe,
      emptyFleetShips(),
      { metal: 0, crystal: 0, deuterium: 0 },
      selfMini,
      undefined,
      0,
      owner.player.id,
    );
    assert.equal(readUniverseMilestones(universe).enemyMiniPlanetsDestroyed, 0);
    assert.equal(universe.planets[selfId!], undefined);

    destroyMiniPlanet(
      universe,
      emptyFleetShips(),
      { metal: 0, crystal: 0, deuterium: 0 },
      emptyMini,
      undefined,
      0,
      other.player.id,
    );
    assert.equal(readUniverseMilestones(universe).enemyMiniPlanetsDestroyed, 0);

    destroyMiniPlanet(
      universe,
      emptyFleetShips(),
      { metal: 0, crystal: 0, deuterium: 0 },
      enemyMini,
      undefined,
      0,
      other.player.id,
    );
    assert.equal(readUniverseMilestones(universe).enemyMiniPlanetsDestroyed, 1);

    const abandoned = abandonColony(universe, owner.player.id, abandonMini.id);
    assert.equal(abandoned.ok, true);
    assert.equal(universe.planets[abandonId!], undefined);
    assert.equal(readUniverseMilestones(universe).enemyMiniPlanetsDestroyed, 1);
  });

  it("loads an older save without milestones and does not invent the field", () => {
    const universe = createUniverse("Legacy expedition save", 3);
    const joined = joinUniverse(universe, "Keeper", 700_000);
    const planet = universe.planets[joined.planet.id]!;
    planet.resources.metal = 123_456;
    planet.buildings.metalMine = 7;
    planet.ships.scout = 4;
    const fleet: FleetMission = {
      id: "flt_keep",
      ownerPlayerId: joined.player.id,
      originPlanetId: planet.id,
      targetPlanetId: null,
      targetPlayerId: null,
      targetCoords: { galaxy: 1, system: 2, slot: EXPEDITION_SLOT },
      mission: "expedition",
      ships: normalizeFleetShips({ scout: 1 }),
      cargo: { metal: 10, crystal: 0, deuterium: 0 },
      departedAt: 700_000,
      arrivesAt: 780_000,
      phase: "outbound",
      reportId: null,
    };
    universe.fleets[fleet.id] = fleet;
    delete universe.milestones;
    const raw = structuredClone(universe);
    assert.equal(raw.milestones, undefined);

    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    assert.equal(loaded.universe.milestones, undefined);
    ensureUniverseShape(loaded.universe);
    assert.equal(loaded.universe.milestones, undefined);
    assert.equal(loaded.universe.players[joined.player.id]?.name, "Keeper");
    assert.equal(loaded.universe.planets[planet.id]?.resources.metal, 123_456);
    assert.equal(loaded.universe.planets[planet.id]?.buildings.metalMine, 7);
    assert.equal(loaded.universe.planets[planet.id]?.ships.scout, 4);
    assert.equal(loaded.universe.fleets[fleet.id]?.cargo.metal, 10);
    assert.equal(Object.keys(loaded.universe.players).length, Object.keys(raw.players).length);
  });
});
