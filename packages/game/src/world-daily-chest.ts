import {
  DAILY_CHEST_POINTS_PER_GOAL,
  DAILY_CHEST_REWARDS,
  GOALS,
} from "./data/tuning.js";
import type {
  DailyChestMilestoneState,
  DailyChestView,
  PlayerGoalState,
  PlayerState,
  UniverseState,
} from "./types.js";
import { grantStarshards, storageForPlanet } from "./world-boosts.js";
import { ensureGoalBoard } from "./world-goals.js";
import { addCargoToPlanet } from "./world-tick.js";

export type DailyChestActionResult =
  | { ok: true; milestone: number }
  | { ok: false; error: string };

function fmtInt(n: number): string {
  return Math.floor(n).toLocaleString("en-US");
}

export function dailyChestClaimId(points: number): string {
  return `chest-${points}`;
}

function claimedMilestones(board: PlayerGoalState): number[] {
  if (!Array.isArray(board.dailyChestClaimed)) return [];
  return board.dailyChestClaimed.filter((n) => Number.isInteger(n));
}

function finishedDailyGoals(board: PlayerGoalState): number {
  let finished = 0;
  for (const goal of GOALS) {
    if (goal.cadence !== "daily") continue;
    if (Math.floor(board.progress[goal.id] ?? 0) >= goal.target) finished += 1;
  }
  return finished;
}

export function dailyChestPoints(player: PlayerState, now: number): number {
  const board = ensureGoalBoard(player, now);
  return finishedDailyGoals(board) * DAILY_CHEST_POINTS_PER_GOAL;
}

function milestoneState(
  points: number,
  earned: number,
  claimed: ReadonlySet<number>,
): DailyChestMilestoneState {
  if (claimed.has(points)) return "claimed";
  if (earned >= points) return "ready";
  return "locked";
}

export function dailyChestView(player: PlayerState, now: number): DailyChestView {
  const board = ensureGoalBoard(player, now);
  const points = finishedDailyGoals(board) * DAILY_CHEST_POINTS_PER_GOAL;
  const claimed = new Set(claimedMilestones(board));
  const cap = DAILY_CHEST_REWARDS[DAILY_CHEST_REWARDS.length - 1]?.points ?? 100;
  return {
    points,
    pointsPerGoal: DAILY_CHEST_POINTS_PER_GOAL,
    cap,
    milestones: DAILY_CHEST_REWARDS.map((reward) => ({
      points: reward.points,
      state: milestoneState(reward.points, points, claimed),
      reward: {
        starshards: reward.starshards,
        metal: reward.metal,
        crystal: reward.crystal,
        deuterium: reward.deuterium,
      },
    })),
  };
}

function activeBody(universe: UniverseState, player: PlayerState) {
  return (
    universe.planets[player.activePlanetId] ??
    universe.planets[player.homePlanetId] ??
    null
  );
}

/**
 * Claim one reached daily-chest milestone once per UTC day.
 * Resource rewards must fit on the active world or nothing is paid.
 */
export function claimDailyChest(
  universe: UniverseState,
  playerId: string,
  milestone: number,
  now = Date.now(),
): DailyChestActionResult {
  const player = universe.players[playerId];
  if (!player) return { ok: false, error: "Unknown player." };
  const reward = DAILY_CHEST_REWARDS.find((row) => row.points === milestone);
  if (!reward) return { ok: false, error: "Unknown milestone." };

  const board = ensureGoalBoard(player, now);
  const points = finishedDailyGoals(board) * DAILY_CHEST_POINTS_PER_GOAL;
  if (points < reward.points) {
    return { ok: false, error: "Daily chest milestone is not reached yet." };
  }
  const already = claimedMilestones(board);
  if (already.includes(reward.points)) {
    return { ok: false, error: "Daily chest milestone already claimed today." };
  }

  const paysResources =
    reward.metal > 0 || reward.crystal > 0 || reward.deuterium > 0;
  const planet = paysResources ? activeBody(universe, player) : null;
  if (paysResources) {
    if (!planet) return { ok: false, error: "Planet missing." };
    const caps = storageForPlanet(universe, planet, now);
    const room = {
      metal: caps.metal - planet.resources.metal,
      crystal: caps.crystal - planet.resources.crystal,
      deuterium: caps.deuterium - planet.resources.deuterium,
    };
    if (
      reward.metal > room.metal ||
      reward.crystal > room.crystal ||
      reward.deuterium > room.deuterium
    ) {
      return {
        ok: false,
        error: `Not enough storage for ${fmtInt(reward.metal)} metal, ${fmtInt(reward.crystal)} crystal, and ${fmtInt(reward.deuterium)} deuterium. Upgrade vaults, then claim.`,
      };
    }
  }

  if (reward.starshards > 0) grantStarshards(player, reward.starshards);
  if (paysResources && planet) {
    addCargoToPlanet(universe, planet, {
      metal: reward.metal,
      crystal: reward.crystal,
      deuterium: reward.deuterium,
    }, now);
    universe.planets[planet.id] = planet;
  }

  board.dailyChestClaimed = [...already, reward.points];
  player.goals = board;
  universe.players[player.id] = player;
  return { ok: true, milestone: reward.points };
}
