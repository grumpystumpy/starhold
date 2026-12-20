import { GOALS } from "./data/tuning.js";
import type { UniverseState } from "./types.js";
import { advanceUniverse } from "./world-arrival.js";
import {
  claimDailyChest,
  dailyChestClaimId,
  dailyChestView,
} from "./world-daily-chest.js";
import { claimGoal, ensureGoalBoard } from "./world-goals.js";
import {
  claimOnboardingStep,
  onboardingViewFor,
} from "./world-onboarding.js";

export interface ClaimAllSkipped {
  id: string;
  reason: string;
}

export type ClaimAllResult =
  | { ok: true; claimed: string[]; skipped: ClaimAllSkipped[] }
  | { ok: false; error: string };

/**
 * Claim every finished daily and weekly goal, completed onboarding step,
 * and reached daily-chest milestone. One advance. Already-claimed ids pay
 * nothing. A goal or chest that does not fit storage stays unclaimed.
 */
export function claimAllReadyRewards(
  universe: UniverseState,
  playerId: string,
  now = Date.now(),
): ClaimAllResult {
  if (!universe.players[playerId]) {
    return { ok: false, error: "Unknown player." };
  }
  advanceUniverse(universe, now);
  const player = universe.players[playerId];
  if (!player) return { ok: false, error: "Unknown player." };

  const claimed: string[] = [];
  const skipped: ClaimAllSkipped[] = [];
  const board = ensureGoalBoard(player, now);
  const readyGoalIds = GOALS.filter((goal) => {
    if (board.claimed.includes(goal.id)) return false;
    return Math.floor(board.progress[goal.id] ?? 0) >= goal.target;
  }).map((goal) => goal.id);

  for (const goalId of readyGoalIds) {
    const result = claimGoal(universe, playerId, goalId, now);
    if (result.ok) claimed.push(goalId);
    else skipped.push({ id: goalId, reason: result.error });
  }

  const steps = onboardingViewFor(
    universe,
    universe.players[playerId]!,
  ).steps;
  for (const step of steps) {
    if (!step.completed || step.claimed) continue;
    const result = claimOnboardingStep(universe, playerId, step.id, now);
    if (result.ok) claimed.push(step.id);
    else skipped.push({ id: step.id, reason: result.error });
  }

  const chest = dailyChestView(universe.players[playerId]!, now);
  for (const milestone of chest.milestones) {
    if (milestone.state !== "ready") continue;
    const result = claimDailyChest(
      universe,
      playerId,
      milestone.points,
      now,
    );
    if (result.ok) claimed.push(dailyChestClaimId(milestone.points));
    else skipped.push({
      id: dailyChestClaimId(milestone.points),
      reason: result.error,
    });
  }

  return { ok: true, claimed, skipped };
}
