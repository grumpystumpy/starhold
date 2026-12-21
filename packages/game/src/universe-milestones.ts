import {
  planetPoints,
  researchPoints,
  shipStockPoints,
} from "./formulas-travel.js";
import type { UniverseMilestones, UniverseState } from "./types.js";

/** Each unlocked step is this much higher than the previous threshold. */
export const MILESTONE_STEP_GROWTH = 1.6;

/** Each unlocked step on any track adds this much to tiers 6–10. */
export const MILESTONE_PERCENT_PER_STEP = 0.01;

export const UNIVERSE_POINTS_MILESTONE_BASE = 5_000_000;
export const SHIPS_DESTROYED_MILESTONE_BASE = 50_000;
export const BATTLES_FOUGHT_MILESTONE_BASE = 1_000;
export const EXPEDITIONS_COMPLETED_MILESTONE_BASE = 2_500;
export const ENEMY_MINI_PLANETS_MILESTONE_BASE = 10;

/** Stay inside the safe integer range of `base * 1.6^(step-1)`. */
const MAX_MILESTONE_STEPS = 48;

function nonNegative(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

/** Missing `milestones` and missing counters read as zero. Does not write. */
export function readUniverseMilestones(
  universe: { milestones?: UniverseMilestones },
): UniverseMilestones {
  const stored = universe.milestones;
  return {
    shipsDestroyed: nonNegative(stored?.shipsDestroyed),
    battlesFought: nonNegative(stored?.battlesFought),
    expeditionsCompleted: nonNegative(stored?.expeditionsCompleted),
    enemyMiniPlanetsDestroyed: nonNegative(stored?.enemyMiniPlanetsDestroyed),
  };
}

/**
 * Add to one cumulative counter. A non-positive amount does not create
 * the optional field, so an untouched save stays without `milestones`.
 */
export function noteUniverseMilestone(
  universe: UniverseState,
  key: keyof UniverseMilestones,
  amount: number,
): void {
  const add = nonNegative(amount);
  if (add <= 0) return;
  const next = readUniverseMilestones(universe);
  next[key] += add;
  universe.milestones = next;
}

/**
 * Step `n` (1-based) unlocks at `round(base * 1.6^(n-1))`.
 * 10, 16, 26, 41 is `base` 10. Exact halves round away from zero.
 */
export function milestoneThreshold(base: number, step: number): number {
  const n = Math.max(1, Math.floor(step));
  const k = n - 1;
  let num = BigInt(Math.max(0, Math.round(base)));
  let den = 1n;
  for (let i = 0; i < k; i++) {
    num *= 8n;
    den *= 5n;
  }
  const whole = num / den;
  const remainder = num % den;
  const rounded = remainder * 2n >= den ? whole + 1n : whole;
  return Number(rounded);
}

/** How many +60% steps `value` has unlocked. Below `base` is zero. */
export function milestoneStepsUnlocked(value: number, base: number): number {
  const v = nonNegative(value);
  const b = Math.floor(base);
  if (b <= 0 || v < b) return 0;
  let steps = 0;
  for (let step = 1; step <= MAX_MILESTONE_STEPS; step++) {
    if (v >= milestoneThreshold(b, step)) steps = step;
    else break;
  }
  return steps;
}

/**
 * Sum of each loaded commander's empire points. Recomputed from the
 * universe already in memory. Not stored, so a drop in points drops steps.
 */
export function totalUniversePoints(universe: UniverseState): number {
  const fleetByOwner = new Map<string, number>();
  for (const fleet of Object.values(universe.fleets ?? {})) {
    if (!fleet?.ownerPlayerId) continue;
    const points = shipStockPoints(fleet.ships ?? {});
    fleetByOwner.set(
      fleet.ownerPlayerId,
      (fleetByOwner.get(fleet.ownerPlayerId) ?? 0) + points,
    );
  }
  let total = 0;
  for (const player of Object.values(universe.players ?? {})) {
    if (!player) continue;
    let points = researchPoints(player.research);
    for (const id of player.planetIds ?? []) {
      const planet = universe.planets[id];
      if (planet) points += planetPoints(planet);
    }
    points += fleetByOwner.get(player.id) ?? 0;
    total += Math.floor(points);
  }
  return total;
}

/** Steps across all five tracks. Universe points are the live total. */
export function expeditionMilestoneSteps(universe: UniverseState): number {
  const counters = readUniverseMilestones(universe);
  return (
    milestoneStepsUnlocked(totalUniversePoints(universe), UNIVERSE_POINTS_MILESTONE_BASE) +
    milestoneStepsUnlocked(counters.shipsDestroyed, SHIPS_DESTROYED_MILESTONE_BASE) +
    milestoneStepsUnlocked(counters.battlesFought, BATTLES_FOUGHT_MILESTONE_BASE) +
    milestoneStepsUnlocked(counters.expeditionsCompleted, EXPEDITIONS_COMPLETED_MILESTONE_BASE) +
    milestoneStepsUnlocked(
      counters.enemyMiniPlanetsDestroyed,
      ENEMY_MINI_PLANETS_MILESTONE_BASE,
    )
  );
}

/** `1 + 0.01 * totalSteps`. One step on every track is 1.05. */
export function expeditionMilestoneMultiplier(universe: UniverseState): number {
  return 1 + MILESTONE_PERCENT_PER_STEP * expeditionMilestoneSteps(universe);
}
