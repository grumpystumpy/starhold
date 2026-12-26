import {
  EXPEDITION_AMBUSH_DEBRIS_RATE,
  EXPEDITION_SLOT,
  EXPEDITION_STARSHARD_REWARD_MULT,
  MAX_COMBAT_ROUNDS,
  SHIPS,
  SHIP_ORDER,
} from "./catalog.js";
import {
  classBonuses,
  allianceBonusesForPlayer,
  destroyedShipResources,
  emptyDefenses,
  emptyFleetShips,
  emptyResearch,
  effectiveCombatResearch,
  fleetCargoCapacity,
  fleetShipCount,
  grantPlayerXp,
  normalizeFleetShips,
  shipStockPoints,
  vaultScoutExpeditionMult,
  xpForExpedition,
  xpForMiniPlanetDiscovery,
} from "./formulas.js";
import { resolveCombat } from "./formulas-combat.js";
import { hashSeed } from "./formulas-position.js";
import {
  FIRST_EXPEDITION_CARGO,
  FIRST_EXPEDITION_SHIPS,
  GOALS,
} from "./data/tuning.js";
import type {
  CombatReport,
  Coordinates,
  ExpeditionKind,
  ExpeditionReport,
  FirstExpeditionCard,
  FleetMission,
  FleetShips,
  PlayerState,
  ResearchLevels,
  Resources,
  ShipId,
  UniverseState,
} from "./types.js";
import type { CombatOutcome } from "./types-view.js";
import {
  applyStarshardMultiplier,
  grantStarshards,
} from "./world-boosts.js";
import { recordCombatReport } from "./combat-share.js";
import { combatTechSnapshot } from "./combat-report-fields.js";
import { expeditionMilestoneSteps, noteUniverseMilestone } from "./universe-milestones.js";
import { galaxyEventShieldMods } from "./world-galaxy-events.js";
import { grantSalvageModule } from "./world-shop-items.js";
import type { ExpeditionLogbook } from "./types.js";

/** Structural hull cap still used by Starshard and ship-find scaling. */
export const EXPEDITION_STRUCTURAL_CAP = 10_000;
export const EXPEDITION_STARSHARDS_MIN = 5;
export const EXPEDITION_STARSHARDS_MAX = 25;

export const EXPEDITION_BLACK_HOLE_CHANCE = 0.002;
export const EXPEDITION_BLACK_HOLE_ROLL_SPACE = 1_000_000;

export const EXPEDITION_RESOURCES_ROLL_MAX = 40;
export const EXPEDITION_SHIPS_ROLL_MAX = 55;
export const EXPEDITION_NOTHING_ROLL_MAX = 68;
/**
 * Integer 66 stays "nothing". `expeditionRoll` turns a base of 66 into
 * 66.0–66.9, and 66.1–66.9 is the rare salvage-module band (~0.9%).
 */
export const EXPEDITION_SALVAGE_ROLL = 66;
export const EXPEDITION_MINI_PLANET_ROLL_MAX = 70;
export const EXPEDITION_STARSHARDS_ROLL_MAX = 75;
export const EXPEDITION_NEW_PIRATE_BASE_CHANCE = 0.02;
export const EXPEDITION_NEW_PIRATE_BASE_ROLL_COUNT = 2;
export const EXPEDITION_NEW_PIRATE_BASE_ROLL_MAX = 77;
export const EXPEDITION_NEW_ALIEN_BASE_CHANCE = 0.007;
export const EXPEDITION_NEW_ALIEN_BASE_ROLL_COUNT = 0.7;
export const EXPEDITION_NEW_ALIEN_BASE_ROLL_MAX = 77.7;
export const EXPEDITION_PIRATES_CHANCE = 0.223;
export const EXPEDITION_PIRATES_ROLL_MAX = 100;
export const EXPEDITION_NPC_BASE_TIER = 0;

export const EXPEDITION_PVP_BASE_CHANCE = 0.001;

export function expeditionAmbushLossFraction(
  outcome: CombatOutcome,
  rounds: number,
): number {
  const r = Math.max(1, Math.min(rounds, MAX_COMBAT_ROUNDS));
  if (outcome === "attacker_win") {
    return (r - 1) / (2 * MAX_COMBAT_ROUNDS);
  }
  if (outcome === "draw") {
    return 0.5;
  }
  return 1 - (r - 1) / (2 * MAX_COMBAT_ROUNDS);
}

export function expeditionPlayerEncounterChance(otherFleetCount: number): number {
  if (otherFleetCount <= 0) return 0;
  return Math.min(1, (1 + Math.floor(otherFleetCount)) * EXPEDITION_PVP_BASE_CHANCE);
}

export function expeditionPlayerEncounterRoll(
  fleetId: string,
  at: number,
  otherFleetCount: number,
): boolean {
  if (otherFleetCount <= 0) return false;
  const rollSpace = 1_000_000;
  const threshold = Math.floor(expeditionPlayerEncounterChance(otherFleetCount) * rollSpace);
  return (hashSeed(`pvpExped:${fleetId}:${at}`) % rollSpace) < threshold;
}

import { noteAchievementCount } from "./world-achievements.js";
import { addSeasonAchievementCount } from "./world-season-achievements.js";
import { noteAllianceChallenge } from "./world-alliance-challenge.js";
import { noteGoalMetric } from "./world-goals.js";
import { noteOnboardingRecon } from "./world-onboarding.js";
import { addDebris } from "./world-tick.js";
import {
  discoverMiniPlanet,
  empireRelicExpeditionFindMult,
  pickOrSeedMiniForDiscovery,
} from "./world-mini.js";
import {
  pirateGalaxyAcceptsSpawn,
  createAlienBase,
  createPirateBase,
  findFreeSlotInGalaxy,
  pirateEligibleShipIds,
  tryAlienExpeditionFind,
} from "./world-pirates.js";

/** Deterministic 0..99 roll from fleet id + arrival time. */
export function expeditionRoll(fleetId: string, at: number): number {
  let h = at >>> 0;
  for (let i = 0; i < fleetId.length; i++) {
    h = (Math.imul(h, 31) + fleetId.charCodeAt(i)) >>> 0;
  }
  const base = h % 100;
  if (base === EXPEDITION_NEW_PIRATE_BASE_ROLL_MAX) {
    return base + (hashSeed(`alienBase:${fleetId}:${at}`) % 10) / 10;
  }
  if (base === EXPEDITION_SALVAGE_ROLL) {
    return base + (hashSeed(`salvage:${fleetId}:${at}`) % 10) / 10;
  }
  return base;
}

function isSalvageRoll(roll: number): boolean {
  return roll > EXPEDITION_SALVAGE_ROLL && roll < EXPEDITION_SALVAGE_ROLL + 1;
}

function logCount(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

function noteResolvedExpedition(
  player: PlayerState | undefined,
  input: {
    resources?: Resources;
    shipsDelta?: Partial<FleetShips>;
    module?: boolean;
    ambush?: boolean;
    blackHole?: boolean;
  },
): void {
  if (!player) return;
  const prev: ExpeditionLogbook | undefined = player.expeditionLogbook;
  const resources =
    Math.max(0, Math.floor(input.resources?.metal ?? 0)) +
    Math.max(0, Math.floor(input.resources?.crystal ?? 0)) +
    Math.max(0, Math.floor(input.resources?.deuterium ?? 0));
  let ships = 0;
  for (const count of Object.values(input.shipsDelta ?? {})) {
    if ((count ?? 0) > 0) ships += Math.floor(count ?? 0);
  }
  player.expeditionLogbook = {
    total: logCount(prev?.total) + 1,
    resourcesFound: logCount(prev?.resourcesFound) + resources,
    shipsFound: logCount(prev?.shipsFound) + ships,
    modulesFound: logCount(prev?.modulesFound) + (input.module ? 1 : 0),
    ambushes: logCount(prev?.ambushes) + (input.ambush ? 1 : 0),
    blackHoles: logCount(prev?.blackHoles) + (input.blackHole ? 1 : 0),
    bestHaul: Math.max(logCount(prev?.bestHaul), resources),
  };
}

export function emptyExpeditionLogbook(): ExpeditionLogbook {
  return {
    total: 0,
    resourcesFound: 0,
    shipsFound: 0,
    modulesFound: 0,
    ambushes: 0,
    blackHoles: 0,
    bestHaul: 0,
  };
}

/** Missing logbook reads as zeroes. Does not write the player. */
export function expeditionLogbookOf(
  player: { expeditionLogbook?: ExpeditionLogbook } | undefined,
): ExpeditionLogbook {
  const raw = player?.expeditionLogbook;
  if (!raw) return emptyExpeditionLogbook();
  return {
    total: logCount(raw.total),
    resourcesFound: logCount(raw.resourcesFound),
    shipsFound: logCount(raw.shipsFound),
    modulesFound: logCount(raw.modulesFound),
    ambushes: logCount(raw.ambushes),
    blackHoles: logCount(raw.blackHoles),
    bestHaul: logCount(raw.bestHaul),
  };
}

/** Check deterministic black hole roll before table lookup. */
export function expeditionBlackHoleRoll(fleetId: string, at: number): boolean {
  const threshold = Math.floor(EXPEDITION_BLACK_HOLE_CHANCE * EXPEDITION_BLACK_HOLE_ROLL_SPACE);
  const h = hashSeed(`blackHole:${fleetId}:${at}`);
  return (h % EXPEDITION_BLACK_HOLE_ROLL_SPACE) < threshold;
}

/**
 * Expedition outcome table (v1 + mini + new NPC bases):
 * 0–39 resources, 40–54 ships, 55–67 nothing (66.1–66.9 salvage module),
 * 68–69 miniPlanet (2%), 70–74 starshards (5%), 75–76 newPirateBase (2%),
 * 77–77.6 newAlienBase (0.7%), and 77.7–99 pirates (22.3%).
 */
export function expeditionKindFromRoll(roll: number): ExpeditionKind {
  if (roll < EXPEDITION_RESOURCES_ROLL_MAX) return "resources";
  if (roll < EXPEDITION_SHIPS_ROLL_MAX) return "ships";
  if (isSalvageRoll(roll)) return "salvageModule";
  if (roll < EXPEDITION_NOTHING_ROLL_MAX) return "nothing";
  if (roll < EXPEDITION_MINI_PLANET_ROLL_MAX) return "miniPlanet";
  if (roll < EXPEDITION_STARSHARDS_ROLL_MAX) return "starshards";
  if (roll < EXPEDITION_NEW_PIRATE_BASE_ROLL_MAX) return "newPirateBase";
  if (roll < EXPEDITION_NEW_ALIEN_BASE_ROLL_MAX) return "newAlienBase";
  return "pirates";
}

/** Alliance Explorer's shifts the table toward good outcomes and away from pirates. */
export function expeditionKindForShift(
  roll: number,
  shift: number,
): ExpeditionKind {
  if (isSalvageRoll(roll)) return "salvageModule";
  const s = Math.max(0, Math.floor(shift));
  if (s <= 0) return expeditionKindFromRoll(roll);
  if (roll < s) return "resources";
  return expeditionKindFromRoll(roll - s);
}

/** Hard ceiling on an ambush hull count, as a share of the sent count. */
export const AMBUSH_FRACTION_CAP = 0.95;

/**
 * Deterministic 0..9999 difficulty from the fleet id and arrival time.
 * Higher is a harder fight: more hulls, and a smaller tech gap for pirates
 * or a larger tech gap for aliens.
 */
export function ambushDifficultyUnit(fleetId: string, arrivesAt: number): number {
  const at = Number.isFinite(arrivesAt) ? Math.floor(arrivesAt) : 0;
  return hashSeed(`ambushDiff:${fleetId}:${at}`) % 10_000;
}

/** Pirate hulls land in 50%–90%. Alien hulls land in 75%–90%. Capped at 95%. */
export function ambushShipFraction(isAlien: boolean, unit: number): number {
  const t = Math.min(9_999, Math.max(0, Math.floor(unit))) / 9_999;
  const raw = isAlien ? 0.75 + t * 0.15 : 0.5 + t * 0.4;
  return Math.min(AMBUSH_FRACTION_CAP, raw);
}

/** Pirates are 1 or 2 levels behind. Aliens are 2 or 3 levels ahead. */
export function ambushTechDelta(isAlien: boolean, unit: number): number {
  const hard = Math.floor(unit) >= 5_000;
  if (isAlien) return hard ? 3 : 2;
  return hard ? -1 : -2;
}

function scaledAmbushCount(sent: number, fraction: number): number {
  if (sent <= 0) return 0;
  const scaled = Math.floor(sent * fraction);
  const capped = Math.min(scaled, Math.floor(sent * AMBUSH_FRACTION_CAP));
  return Math.max(1, capped);
}

/**
 * Mirror every hull the expedition actually sent. Unsent types stay at 0.
 * A sent type is never rounded below 1, and never above 95% of the sent count
 * except that single-hull floor.
 */
export function scaleAmbushFleet(
  sent: FleetShips,
  isAlien: boolean,
  fleetId: string,
  arrivesAt: number,
): FleetShips {
  const fraction = ambushShipFraction(
    isAlien,
    ambushDifficultyUnit(fleetId, arrivesAt),
  );
  const out = emptyFleetShips();
  for (const id of SHIP_ORDER) {
    const count = sent[id] ?? 0;
    if (count > 0) out[id] = scaledAmbushCount(count, fraction);
  }
  return normalizeFleetShips(out);
}

/** Combat tech for an expedition ambush, floored at 0. */
export function expeditionAmbushResearch(
  playerResearch: ResearchLevels | undefined,
  isAlien: boolean,
  fleetId: string,
  arrivesAt: number,
): ResearchLevels {
  const delta = ambushTechDelta(isAlien, ambushDifficultyUnit(fleetId, arrivesAt));
  const research = emptyResearch();
  if (playerResearch) {
    const keys = Object.keys(research) as (keyof ResearchLevels)[];
    for (const key of keys) {
      research[key] = Math.max(0, Math.floor(playerResearch[key] ?? 0));
    }
  }
  research.weaponsTech = Math.max(0, research.weaponsTech + delta);
  research.armourTech = Math.max(0, research.armourTech + delta);
  research.shieldingTech = Math.max(0, research.shieldingTech + delta);
  return research;
}

/** Total structural (hull) points of a fleet. */
export function fleetStructurePoints(ships: FleetShips): number {
  let total = 0;
  for (const id of SHIP_ORDER) {
    const count = ships[id] ?? 0;
    if (count > 0 && SHIPS[id]) {
      total += count * SHIPS[id].hull;
    }
  }
  return total;
}

export interface ExpeditionResourceTier {
  tier: number;
  /** Inclusive fleet-point floor. Tier 1 starts at 1. */
  minPoints: number;
  /** Inclusive fleet-point ceiling. Null is the open endgame tier. */
  maxPoints: number | null;
  min: number;
  max: number;
  /** Universe milestones boost tiers 6–10 only. */
  scalesWithMilestones: boolean;
}

/** Fleet-point resource bands. Tiers 1–5 ignore universe milestones. */
export const EXPEDITION_FLEET_POINT_TIERS: readonly ExpeditionResourceTier[] = [
  { tier: 1, minPoints: 1, maxPoints: 50_000, min: 1_000_000, max: 2_000_000, scalesWithMilestones: false },
  { tier: 2, minPoints: 50_001, maxPoints: 250_000, min: 2_000_000, max: 5_000_000, scalesWithMilestones: false },
  { tier: 3, minPoints: 250_001, maxPoints: 1_000_000, min: 5_000_000, max: 12_500_000, scalesWithMilestones: false },
  { tier: 4, minPoints: 1_000_001, maxPoints: 5_000_000, min: 12_500_000, max: 30_000_000, scalesWithMilestones: false },
  { tier: 5, minPoints: 5_000_001, maxPoints: 25_000_000, min: 30_000_000, max: 75_000_000, scalesWithMilestones: false },
  { tier: 6, minPoints: 25_000_001, maxPoints: 75_000_000, min: 75_000_000, max: 150_000_000, scalesWithMilestones: true },
  { tier: 7, minPoints: 75_000_001, maxPoints: 200_000_000, min: 150_000_000, max: 300_000_000, scalesWithMilestones: true },
  { tier: 8, minPoints: 200_000_001, maxPoints: 500_000_000, min: 300_000_000, max: 600_000_000, scalesWithMilestones: true },
  { tier: 9, minPoints: 500_000_001, maxPoints: 1_500_000_000, min: 600_000_000, max: 1_100_000_000, scalesWithMilestones: true },
  { tier: 10, minPoints: 1_500_000_001, maxPoints: null, min: 1_100_000_000, max: 2_000_000_000, scalesWithMilestones: true },
];

/** Points under 1 find nothing. Fractional points between integer caps stay in the higher band. */
export function expeditionResourceTier(points: number): ExpeditionResourceTier | null {
  if (!Number.isFinite(points) || points < 1) return null;
  for (const tier of EXPEDITION_FLEET_POINT_TIERS) {
    if (tier.maxPoints == null || points <= tier.maxPoints) return tier;
  }
  return EXPEDITION_FLEET_POINT_TIERS[EXPEDITION_FLEET_POINT_TIERS.length - 1] ?? null;
}

function resourceAmountForRoll(tier: ExpeditionResourceTier, roll: number): number {
  const span = tier.max - tier.min;
  if (span <= 0) return tier.min;
  const band = EXPEDITION_RESOURCES_ROLL_MAX;
  const unit = ((Math.floor(roll) % band) + band) % band;
  return tier.min + Math.floor((unit / (band - 1)) * span);
}

function emptyFind(): Resources {
  return { metal: 0, crystal: 0, deuterium: 0 };
}

export function resourceFind(
  ships: FleetShips,
  roll: number,
  universe?: UniverseState,
): Resources {
  const cap = fleetCargoCapacity(ships);
  if (cap <= 0) return emptyFind();
  const tier = expeditionResourceTier(shipStockPoints(ships));
  if (!tier) return emptyFind();
  let amount = resourceAmountForRoll(tier, roll);
  if (tier.scalesWithMilestones && universe) {
    const steps = expeditionMilestoneSteps(universe);
    if (steps > 0) amount = Math.floor((amount * (100 + steps)) / 100);
  }
  amount = Math.min(cap, Math.max(0, Math.floor(amount)));

  const resourceType = ((Math.floor(roll) % 3) + 3) % 3;
  if (resourceType === 0) return { metal: amount, crystal: 0, deuterium: 0 };
  if (resourceType === 1) return { metal: 0, crystal: amount, deuterium: 0 };
  return { metal: 0, crystal: 0, deuterium: amount };
}

function scaleFoundResources(found: Resources, amountMult: number): Resources {
  const mult = Number.isFinite(amountMult) && amountMult > 0 ? amountMult : 1;
  return {
    metal: Math.floor(found.metal * mult),
    crystal: Math.floor(found.crystal * mult),
    deuterium: Math.floor(found.deuterium * mult),
  };
}

function capFoundResources(found: Resources, cap: number): Resources {
  const room = Math.max(0, Math.floor(cap));
  return {
    metal: Math.min(room, Math.max(0, found.metal)),
    crystal: Math.min(room, Math.max(0, found.crystal)),
    deuterium: Math.min(room, Math.max(0, found.deuterium)),
  };
}

export function expeditionStarshardsFind(
  ships: FleetShips,
  roll: number,
  seed?: string,
): number {
  const intRoll = Math.floor(roll);
  const sp = fleetStructurePoints(ships);
  const effectiveSp = Math.min(sp, EXPEDITION_STRUCTURAL_CAP);
  const range = EXPEDITION_STARSHARDS_MAX - EXPEDITION_STARSHARDS_MIN + 1;
  const base = EXPEDITION_STARSHARDS_MIN + (intRoll % range);
  const scaled = (base * effectiveSp) / EXPEDITION_STRUCTURAL_CAP;
  const oldAmount = Math.max(1, Math.floor(scaled));
  return applyStarshardMultiplier(
    oldAmount,
    EXPEDITION_STARSHARD_REWARD_MULT,
    seed,
  );
}

function shipUnitCost(shipId: ShipId): number {
  const cost = SHIPS[shipId].cost;
  return cost.metal + cost.crystal + cost.deuterium;
}

export function expeditionShipsFind(
  before: FleetShips,
  roll: number,
): { shipId: ShipId; count: number } {
  const intRoll = Math.floor(roll);
  const excluded = new Set<ShipId>([
    "voidforgeTitan",
    "worldEater",
    "swarmMothership",
  ]);
  let maxSentCost = 0;
  for (const id of SHIP_ORDER) {
    if (!excluded.has(id) && (before[id] ?? 0) > 0) {
      maxSentCost = Math.max(maxSentCost, shipUnitCost(id));
    }
  }

  const pool = SHIP_ORDER.filter(
    (id) =>
      !excluded.has(id) &&
      shipUnitCost(id) > 0 &&
      shipUnitCost(id) <= maxSentCost,
  );
  if (pool.length === 0) pool.push("scout");

  const rollIndex = ((intRoll % pool.length) + pool.length) % pool.length;
  const shipId = pool[rollIndex]!;
  const structureLimit = Math.max(
    SHIPS[shipId].hull,
    Math.floor(
      Math.min(fleetStructurePoints(before), EXPEDITION_STRUCTURAL_CAP) * 0.5,
    ),
  );
  const count = Math.max(
    1,
    Math.min(1 + (intRoll % 3), Math.floor(structureLimit / SHIPS[shipId].hull)),
  );
  return { shipId, count };
}

function isGuaranteedFirstExpedition(
  player: PlayerState | undefined,
  universe: UniverseState,
): boolean {
  if (!player) return false;
  if (player.firstExpeditionCompleted === true) return false;
  return !playerHasResolvedExpedition(player, universe);
}

function applyFirstExpeditionFind(
  fleet: FleetMission,
  shipsDelta: Partial<FleetShips>,
): { cargo: Resources; summary: string } {
  const cargo: Resources = {
    metal: FIRST_EXPEDITION_CARGO.metal,
    crystal: FIRST_EXPEDITION_CARGO.crystal,
    deuterium: FIRST_EXPEDITION_CARGO.deuterium,
  };
  fleet.cargo = { ...cargo };
  const joined: string[] = [];
  for (const id of SHIP_ORDER) {
    const count = FIRST_EXPEDITION_SHIPS[id] ?? 0;
    if (count <= 0) continue;
    fleet.ships[id] = (fleet.ships[id] ?? 0) + count;
    shipsDelta[id] = count;
    joined.push(`${count}× ${SHIPS[id].name}`);
  }
  fleet.ships = normalizeFleetShips(fleet.ships);
  const hulls = joined.length
    ? ` ${joined.join(" and ")} powered up and joined the fleet.`
    : "";
  const summary =
    `First expedition — a silent derelict opened its hold. ` +
    `${cargo.metal} metal, ${cargo.crystal} crystal, and ${cargo.deuterium} deuterium came aboard.${hulls}`;
  return { cargo, summary };
}

export function resolveExpeditionArrival(
  universe: UniverseState,
  fleet: FleetMission,
  now: number,
): void {
  if (!universe.expeditionReports) universe.expeditionReports = {};
  const ownerForYield = universe.players[fleet.ownerPlayerId];
  const firstLaunch = isGuaranteedFirstExpedition(ownerForYield, universe);
  if (firstLaunch && ownerForYield) {
    ownerForYield.firstExpeditionCompleted = true;
  }
  const isBlackHole =
    !firstLaunch && expeditionBlackHoleRoll(fleet.id, fleet.arrivesAt);

  if (!firstLaunch && !isBlackHole) {
    const otherExpeditionFleets = Object.values(universe.fleets).filter(
      (f) =>
        f.id !== fleet.id &&
        f.ownerPlayerId !== fleet.ownerPlayerId &&
        f.mission === "expedition" &&
        f.phase === "outbound" &&
        f.targetCoords.galaxy === fleet.targetCoords.galaxy &&
        f.targetCoords.system === fleet.targetCoords.system,
    );
    if (
      otherExpeditionFleets.length > 0 &&
      expeditionPlayerEncounterRoll(fleet.id, fleet.arrivesAt, otherExpeditionFleets.length)
    ) {
      const before = normalizeFleetShips(fleet.ships);
      const targetIndex =
        hashSeed(`pvpTarget:${fleet.id}:${fleet.arrivesAt}`) % otherExpeditionFleets.length;
      const rivalFleet = otherExpeditionFleets[targetIndex]!;
      const rivalBefore = normalizeFleetShips(rivalFleet.ships);
      const rivalOwner = universe.players[rivalFleet.ownerPlayerId];
      const encounterShields = galaxyEventShieldMods(
        universe,
        fleet.targetCoords,
        now,
      );

      const combat = resolveCombat(
        before,
        rivalBefore,
        emptyDefenses(),
        effectiveCombatResearch(ownerForYield),
        effectiveCombatResearch(rivalOwner),
        {
          attackerShieldMult: encounterShields.attackerShieldMult,
          defenderShieldMult: encounterShields.defenderShieldMult,
        },
      );

      fleet.ships = combat.attackerAfter;
      rivalFleet.ships = combat.defenderAfter;

      if (fleetShipCount(rivalFleet.ships) < 1) {
        delete universe.fleets[rivalFleet.id];
      }

      const shipsDelta: Partial<FleetShips> = {};
      for (const id of SHIP_ORDER) {
        const delta = (combat.attackerAfter[id] ?? 0) - (before[id] ?? 0);
        if (delta !== 0) shipsDelta[id as ShipId] = delta;
      }

      const attackerLost = destroyedShipResources(before, combat.attackerAfter);
      const defenderLost = destroyedShipResources(rivalBefore, combat.defenderAfter);
      const debrisCreated: Resources = {
        metal: Math.floor((attackerLost.metal + defenderLost.metal) * EXPEDITION_AMBUSH_DEBRIS_RATE),
        crystal: Math.floor((attackerLost.crystal + defenderLost.crystal) * EXPEDITION_AMBUSH_DEBRIS_RATE),
        deuterium: Math.floor((attackerLost.deuterium + defenderLost.deuterium) * EXPEDITION_AMBUSH_DEBRIS_RATE),
      };

      addDebris(universe, {
        galaxy: fleet.targetCoords.galaxy,
        system: fleet.targetCoords.system,
        slot: EXPEDITION_SLOT,
      }, debrisCreated);

      const combatReportId = `combat_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const combatReport: CombatReport = {
        id: combatReportId,
        techSnapshot: combatTechSnapshot(
          effectiveCombatResearch(ownerForYield),
          effectiveCombatResearch(rivalOwner),
        ),
        at: now,
        missionId: fleet.id,
        attackerPlayerId: fleet.ownerPlayerId,
        defenderPlayerId: rivalFleet.ownerPlayerId,
        attackerName: ownerForYield?.name ?? "Commander",
        defenderName: rivalOwner?.name ?? "Commander",
        targetCoords: { ...fleet.targetCoords },
        attackerBefore: before,
        attackerAfter: combat.attackerAfter,
        defenderBefore: rivalBefore,
        defenderAfter: combat.defenderAfter,
        defensesBefore: emptyDefenses(),
        defensesAfter: emptyDefenses(),
        loot: { metal: 0, crystal: 0, deuterium: 0 },
        debrisCreated,
        outcome: combat.outcome,
        rounds: combat.rounds,
        summary: `Expedition fleet encounter — battle fought between ${ownerForYield?.name ?? "Commander"} and ${rivalOwner?.name ?? "Commander"}.`,
        roundLog: combat.roundLog,
      };
      recordCombatReport(universe, combatReport);

      const summary = `Encountered rival expedition fleet (${rivalOwner?.name ?? "Commander"}) in deep space — battle fought.`;

      const reportId = `xpd_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const report: ExpeditionReport = {
        id: reportId,
        at: now,
        missionId: fleet.id,
        playerId: fleet.ownerPlayerId,
        targetCoords: { ...fleet.targetCoords },
        kind: "nothing",
        cargoGained: { metal: 0, crystal: 0, deuterium: 0 },
        shipsDelta,
        debrisCreated,
        summary,
        ambushOutcome: combat.outcome,
        ambushReportId: combatReportId,
      };
      universe.expeditionReports[reportId] = report;
      fleet.reportId = reportId;
      noteResolvedExpedition(ownerForYield, {
        shipsDelta,
        ambush: true,
      });
      noteUniverseMilestone(universe, "expeditionsCompleted", 1);
      if (ownerForYield) universe.players[ownerForYield.id] = ownerForYield;
      return;
    }
  }

  const roll = expeditionRoll(fleet.id, fleet.arrivesAt);
  const ally = allianceBonusesForPlayer(universe, fleet.ownerPlayerId);
  const kind = firstLaunch
    ? "resources"
    : isBlackHole
      ? "blackHole"
      : expeditionKindForShift(roll, ally.expeditionRollShift);
  const before = normalizeFleetShips(fleet.ships);
  let cargoGained: Resources = { metal: 0, crystal: 0, deuterium: 0 };
  const shipsDelta: Partial<FleetShips> = {};
  let starshardsGained = 0;
  let debrisCreated: Resources | undefined;
  let miniPlanetId: string | undefined;
  let miniCoords: Coordinates | undefined;
  let newPirateBaseId: string | undefined;
  let newAlienBaseId: string | undefined;
  let newBaseCoords: Coordinates | undefined;
  let summary = "";
  let ambushOutcome: CombatOutcome | undefined;
  let ambushReportId: string | undefined;

  const yieldMult =
    classBonuses(ownerForYield?.playerClass?.classId).expeditionYield *
    vaultScoutExpeditionMult(before) *
    empireRelicExpeditionFindMult(universe, fleet.ownerPlayerId);
  const amountMult = yieldMult * ally.expeditionAmount;

  let ambushed = false;
  const resolveNpcAmbush = (isAlien: boolean) => {
    ambushed = true;
    const enemyShips = scaleAmbushFleet(before, isAlien, fleet.id, fleet.arrivesAt);
    const attackerResearch = effectiveCombatResearch(ownerForYield);
    const defenderResearch = expeditionAmbushResearch(
      attackerResearch,
      isAlien,
      fleet.id,
      fleet.arrivesAt,
    );

    const combat = resolveCombat(
      before,
      enemyShips,
      emptyDefenses(),
      attackerResearch,
      defenderResearch,
      {
        seed: `${fleet.id}:ambush:${fleet.arrivesAt}`,
        ...galaxyEventShieldMods(universe, fleet.targetCoords, now),
      },
    );

    let attackerSurvivingShips: FleetShips;
    if (isAlien) {
      attackerSurvivingShips = combat.attackerAfter;
    } else {
      const lossFraction = expeditionAmbushLossFraction(combat.outcome, combat.rounds);
      attackerSurvivingShips = emptyFleetShips();
      for (const id of SHIP_ORDER) {
        const count = before[id] ?? 0;
        if (count > 0) {
          const survivors = lossFraction === 1 ? 0 : count - Math.floor(count * lossFraction);
          if (survivors > 0) attackerSurvivingShips[id] = survivors;
        }
      }
      attackerSurvivingShips = normalizeFleetShips(attackerSurvivingShips);
    }

    fleet.ships = attackerSurvivingShips;

    for (const id of SHIP_ORDER) {
      const delta = (attackerSurvivingShips[id] ?? 0) - (before[id] ?? 0);
      if (delta !== 0) shipsDelta[id as ShipId] = delta;
    }

    const attackerLost = destroyedShipResources(before, attackerSurvivingShips);
    const defenderLost = destroyedShipResources(enemyShips, combat.defenderAfter);
    debrisCreated = {
      metal: Math.floor((attackerLost.metal + defenderLost.metal) * EXPEDITION_AMBUSH_DEBRIS_RATE),
      crystal: Math.floor((attackerLost.crystal + defenderLost.crystal) * EXPEDITION_AMBUSH_DEBRIS_RATE),
      deuterium: 0,
    };

    addDebris(universe, {
      galaxy: fleet.targetCoords.galaxy,
      system: fleet.targetCoords.system,
      slot: EXPEDITION_SLOT,
    }, debrisCreated);

    const reportId = `combat_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const combatReport: CombatReport = {
      id: reportId,
      techSnapshot: combatTechSnapshot(attackerResearch, defenderResearch),
      at: now,
      missionId: fleet.id,
      attackerPlayerId: fleet.ownerPlayerId,
      defenderPlayerId: isAlien ? "npc_aliens" : "npc_pirates",
      attackerName: ownerForYield?.name ?? "Commander",
      defenderName: isAlien ? "Alien Expedition Patrol" : "Pirate Ambush Fleet",
      targetCoords: { ...fleet.targetCoords },
      attackerBefore: before,
      attackerAfter: attackerSurvivingShips,
      defenderBefore: enemyShips,
      defenderAfter: combat.defenderAfter,
      defensesBefore: emptyDefenses(),
      defensesAfter: emptyDefenses(),
      loot: { metal: 0, crystal: 0, deuterium: 0 },
      debrisCreated,
      outcome: combat.outcome,
      rounds: combat.rounds,
      summary: isAlien
        ? `Alien ambush battle — ${combat.outcome}.`
        : `Pirate ambush battle — ${combat.outcome}.`,
      roundLog: combat.roundLog,
    };
    recordCombatReport(universe, combatReport);
    ambushOutcome = combat.outcome;
    ambushReportId = reportId;

    summary = isAlien
      ? `Alien ambush battle — ${combat.outcome}.`
      : `Pirate ambush battle — ${combat.outcome}.`;
  };

  if (firstLaunch) {
    const found = applyFirstExpeditionFind(fleet, shipsDelta);
    cargoGained = found.cargo;
    summary = found.summary;
  } else switch (kind) {
    case "blackHole": {
      fleet.ships = emptyFleetShips();
      fleet.cargo = { metal: 0, crystal: 0, deuterium: 0 };
      for (const id of SHIP_ORDER) {
        if ((before[id] ?? 0) > 0) {
          shipsDelta[id as ShipId] = -(before[id] ?? 0);
        }
      }
      summary = "Fleet lost in a black hole — all ships and cargo destroyed.";
      break;
    }
    case "resources": {
      cargoGained = capFoundResources(
        scaleFoundResources(resourceFind(before, roll, universe), amountMult),
        fleetCargoCapacity(before),
      );
      fleet.cargo = { ...cargoGained };
      summary = `Anomaly yield: ${cargoGained.metal}m / ${cargoGained.crystal}c / ${cargoGained.deuterium}d.`;
      break;
    }
    case "ships": {
      const found = expeditionShipsFind(before, roll);
      const n = Math.max(1, Math.floor(found.count * ally.expeditionAmount));
      fleet.ships[found.shipId] = (fleet.ships[found.shipId] ?? 0) + n;
      shipsDelta[found.shipId] = n;
      summary = `Expedition salvage joined the fleet (+${n} ${SHIPS[found.shipId].name}).`;
      fleet.ships = normalizeFleetShips(fleet.ships);
      break;
    }
    case "nothing": {
      fleet.cargo = { metal: 0, crystal: 0, deuterium: 0 };
      summary = "Empty void — instruments found nothing of value.";
      break;
    }
    case "salvageModule": {
      fleet.cargo = { metal: 0, crystal: 0, deuterium: 0 };
      const owner = universe.players[fleet.ownerPlayerId];
      const moduleKind =
        hashSeed(`salvageKind:${fleet.id}:${fleet.arrivesAt}`) % 2 === 0
          ? "mine"
          : "shipyard";
      if (owner) {
        const granted = grantSalvageModule(owner, moduleKind, now);
        const until = new Date(granted.expiresAt).toISOString().replace(/\.\d{3}Z$/, "Z");
        summary = granted.extended
          ? `Salvage module extended: ${granted.label} until ${until}.`
          : `Salvage module recovered: ${granted.label} until ${until}.`;
        universe.players[owner.id] = owner;
      } else {
        summary = "Salvage module signature faded before it could be installed.";
      }
      break;
    }
    case "starshards": {
      fleet.cargo = { metal: 0, crystal: 0, deuterium: 0 };
      const intRoll = Math.floor(roll);
      const sp = fleetStructurePoints(before);
      const effectiveSp = Math.min(sp, EXPEDITION_STRUCTURAL_CAP);
      const range = EXPEDITION_STARSHARDS_MAX - EXPEDITION_STARSHARDS_MIN + 1;
      const baseFind = EXPEDITION_STARSHARDS_MIN + (intRoll % range);
      const scaled = (baseFind * effectiveSp) / EXPEDITION_STRUCTURAL_CAP;
      const oldAmount = Math.max(1, Math.floor(scaled)) * amountMult;
      starshardsGained = applyStarshardMultiplier(
        oldAmount,
        EXPEDITION_STARSHARD_REWARD_MULT,
        `${fleet.id}:starshards:${fleet.arrivesAt}`,
      );
      const owner = universe.players[fleet.ownerPlayerId];
      if (owner) {
        grantStarshards(owner, starshardsGained);
        universe.players[owner.id] = owner;
      }
      summary = `Rare stellar fragment cache — +${starshardsGained} Starshards.`;
      break;
    }
    case "pirates": {
      resolveNpcAmbush(false);
      break;
    }
    case "newPirateBase": {
      fleet.cargo = { metal: 0, crystal: 0, deuterium: 0 };
      if (!universe.pirateBases) universe.pirateBases = {};
      const site = findFreeSlotInGalaxy(
        universe,
        fleet.targetCoords.galaxy,
        `${fleet.id}:new-pirate-base:${now}`,
      );
      if (site && pirateGalaxyAcceptsSpawn(universe, site.galaxy)) {
        const base = createPirateBase(
          universe.seed ?? universe.id,
          site.galaxy,
          site.system,
          site.slot,
          now,
          EXPEDITION_NPC_BASE_TIER,
        );
        universe.pirateBases[base.id] = base;
        newPirateBaseId = base.id;
        newBaseCoords = { ...base.coords };
        summary = `New pirate base ${base.name} spawned at ${site.galaxy}:${site.system}:${site.slot}.`;
      } else {
        resolveNpcAmbush(false);
      }
      break;
    }
    case "newAlienBase": {
      fleet.cargo = { metal: 0, crystal: 0, deuterium: 0 };
      if (!universe.alienBases) universe.alienBases = {};
      const site = findFreeSlotInGalaxy(
        universe,
        fleet.targetCoords.galaxy,
        `${fleet.id}:new-alien-base:${now}`,
      );
      if (site) {
        const base = createAlienBase(
          universe,
          site.galaxy,
          site.system,
          site.slot,
          now,
          fleet.ownerPlayerId,
          EXPEDITION_NPC_BASE_TIER,
        );
        universe.alienBases[base.id] = base;
        newAlienBaseId = base.id;
        newBaseCoords = { ...base.coords };
        summary = `New alien base ${base.name} spawned at ${site.galaxy}:${site.system}:${site.slot}.`;
      } else {
        resolveNpcAmbush(true);
      }
      break;
    }
    case "miniPlanet": {
      fleet.cargo = { metal: 0, crystal: 0, deuterium: 0 };
      const found = pickOrSeedMiniForDiscovery(
        universe,
        fleet.ownerPlayerId,
        fleet.targetCoords,
        fleet.id,
        now,
      );
      if (found) {
        discoverMiniPlanet(universe, fleet.ownerPlayerId, found.id, now);
        miniPlanetId = found.id;
        miniCoords = { ...found.coords };
        summary = `Anomalous gravity well charted — mini planet at ${found.coords.galaxy}:${found.coords.system}:${found.coords.slot} (coords to you only).`;
      } else {
        summary =
          "Sensors brushed a ghost mass, but the drift signature faded before coords locked.";
      }
      break;
    }
    default: {
      const _exhaustive: never = kind;
      throw new Error(`Unhandled expedition kind: ${_exhaustive}`);
    }
  }

  // Rare alien find (0.001%) — independent of other outcomes; settle slot-1.
  // The scripted first expedition stays the derelict and nothing else.
  if (!firstLaunch) {
    const alien = tryAlienExpeditionFind(universe, fleet, now);
    if (alien) {
      summary =
        (summary ? summary + " " : "") +
        `Alien signal traced — ${alien.name} settled at ${alien.coords.galaxy}:${alien.coords.system}:${alien.coords.slot}.`;
    }
  }

  const owner = universe.players[fleet.ownerPlayerId];
  if (owner) {
    // Non-empty expedition outcomes grant XP (contract v1).
    if (kind !== "nothing" && kind !== "blackHole") {
      grantPlayerXp(owner, xpForExpedition());
      if (kind === "miniPlanet" && miniPlanetId) {
        grantPlayerXp(owner, xpForMiniPlanetDiscovery());
      }
    }
    // Outbound arrival counts as a run, including an empty find.
    // `now` is the lazy catch-up clock, so offline flights credit the open period.
    noteGoalMetric(owner, "expedition", 1, now);
    noteAchievementCount(owner, "expeditions", 1);
    addSeasonAchievementCount(universe, owner, "expeditions", 1, now);
    noteAllianceChallenge(universe, owner.id, "expeditions", 1, now);
    noteOnboardingRecon(owner);
    noteResolvedExpedition(owner, {
      resources: cargoGained,
      shipsDelta,
      module: kind === "salvageModule",
      ambush: ambushed,
      blackHole: kind === "blackHole",
    });
    universe.players[owner.id] = owner;
  }
  noteUniverseMilestone(universe, "expeditionsCompleted", 1);

  const reportId = `xpd_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const report: ExpeditionReport = {
    id: reportId,
    at: now,
    missionId: fleet.id,
    playerId: fleet.ownerPlayerId,
    targetCoords: { ...fleet.targetCoords },
    kind,
    cargoGained,
    shipsDelta,
    debrisCreated,
    starshardsGained: starshardsGained || undefined,
    miniPlanetId,
    miniCoords,
    newPirateBaseId,
    newAlienBaseId,
    newBaseCoords,
    summary,
    firstLaunch: firstLaunch ? true : undefined,
    ambushOutcome,
    ambushReportId,
  };
  universe.expeditionReports[reportId] = report;
  fleet.reportId = reportId;
}

/**
 * True once an expedition has resolved for this commander.
 * Uses the lifetime counter, a stored report, this period's goal
 * progress, or a fleet that already has a report. No new save field.
 */
export function playerHasResolvedExpedition(
  player: PlayerState,
  universe: Pick<UniverseState, "expeditionReports" | "fleets">,
): boolean {
  if (Math.floor(player.achievements?.expeditions ?? 0) >= 1) return true;
  const reports = universe.expeditionReports;
  if (reports) {
    for (const report of Object.values(reports)) {
      if (report?.playerId === player.id) return true;
    }
  }
  const progress = player.goals?.progress;
  if (progress) {
    for (const goal of GOALS) {
      if (goal.metric === "expedition" && Math.floor(progress[goal.id] ?? 0) >= 1) {
        return true;
      }
    }
  }
  const fleets = universe.fleets;
  if (fleets) {
    for (const fleet of Object.values(fleets)) {
      if (
        fleet.ownerPlayerId === player.id &&
        fleet.mission === "expedition" &&
        typeof fleet.reportId === "string" &&
        fleet.reportId.length > 0
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Story payload for Overview. Omitted once a second expedition has resolved.
 * Scans reports only after the scripted flag is set.
 */
export function firstExpeditionCardFor(
  player: PlayerState,
  universe: Pick<UniverseState, "expeditionReports">,
): FirstExpeditionCard | null {
  if (player.firstExpeditionCompleted !== true) return null;
  if (Math.floor(player.achievements?.expeditions ?? 0) >= 2) return null;
  const reports = universe.expeditionReports;
  if (!reports) return null;
  for (const report of Object.values(reports)) {
    if (!report || report.playerId !== player.id || report.firstLaunch !== true) {
      continue;
    }
    const ships: { name: string; count: number }[] = [];
    for (const id of SHIP_ORDER) {
      const count = report.shipsDelta?.[id] ?? 0;
      if (count > 0) ships.push({ name: SHIPS[id].name, count });
    }
    return {
      reportId: report.id,
      summary: report.summary,
      cargo: { ...report.cargoGained },
      ships,
    };
  }
  return null;
}
