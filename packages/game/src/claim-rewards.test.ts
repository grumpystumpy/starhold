import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DAILY_CHEST_100_STARSHARDS,
  DAILY_CHEST_25_CRYSTAL,
  DAILY_CHEST_25_DEUTERIUM,
  DAILY_CHEST_25_METAL,
  DAILY_CHEST_50_CRYSTAL,
  DAILY_CHEST_50_DEUTERIUM,
  DAILY_CHEST_50_METAL,
  DAILY_CHEST_75_STARSHARDS,
  DAILY_CHEST_MILESTONE_100,
  DAILY_CHEST_MILESTONE_25,
  DAILY_CHEST_MILESTONE_50,
  DAILY_CHEST_MILESTONE_75,
  DAILY_CHEST_POINTS_PER_GOAL,
  GOAL_DAILY_BUILDINGS,
  GOAL_DAILY_EXPEDITIONS,
  GOAL_DAILY_PIRATE_WINS,
  GOAL_DAILY_RESEARCH,
  GOAL_DAILY_SHIPS,
  GOALS,
  type GoalMetric,
} from "./data/tuning.js";
import { installDeterministicInputs } from "./test-determinism.js";
import type { PlayerState, UniverseState } from "./types.js";
import { storageForPlanet } from "./world-boosts.js";
import {
  advanceUniverse,
  claimAllReadyRewards,
  claimDailyChest,
  claimGoal,
  claimOnboardingStep,
  createUniverse,
  dailyChestPoints,
  dailyChestView,
  ensureGoalBoard,
  joinUniverse,
  noteGoalMetric,
  onboardingViewFor,
} from "./world.js";

const WED = Date.UTC(2026, 9, 14, 15, 0, 0);
const THU = Date.UTC(2026, 9, 15, 1, 0, 0);

const DAILY_FINISH: Array<[GoalMetric, number]> = [
  ["pirateWin", GOAL_DAILY_PIRATE_WINS],
  ["expedition", GOAL_DAILY_EXPEDITIONS],
  ["buildingUpgrade", GOAL_DAILY_BUILDINGS],
  ["researchComplete", GOAL_DAILY_RESEARCH],
  ["shipBuild", GOAL_DAILY_SHIPS],
];

function finishDaily(player: PlayerState, count: number, now: number): void {
  for (let i = 0; i < count; i += 1) {
    const row = DAILY_FINISH[i];
    if (!row) break;
    noteGoalMetric(player, row[0], row[1], now);
  }
}

function paySnapshot(universe: UniverseState, playerId: string) {
  const player = universe.players[playerId]!;
  const planet = universe.planets[player.activePlanetId]!;
  return {
    metal: planet.resources.metal,
    crystal: planet.resources.crystal,
    deuterium: planet.resources.deuterium,
    starshards: player.starshards ?? 0,
    goals: [...(player.goals?.claimed ?? [])].sort(),
    steps: [...(player.onboarding?.claimed ?? [])].sort(),
    chest: [...(player.goals?.dailyChestClaimed ?? [])].sort(),
  };
}

function payIndividually(universe: UniverseState, playerId: string, now: number) {
  advanceUniverse(universe, now);
  const claimed: string[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  const player = universe.players[playerId]!;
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
  const steps = onboardingViewFor(universe, universe.players[playerId]!).steps;
  for (const step of steps) {
    if (!step.completed || step.claimed) continue;
    const result = claimOnboardingStep(universe, playerId, step.id, now);
    if (result.ok) claimed.push(step.id);
    else skipped.push({ id: step.id, reason: result.error });
  }
  const chest = dailyChestView(universe.players[playerId]!, now);
  for (const milestone of chest.milestones) {
    if (milestone.state !== "ready") continue;
    const result = claimDailyChest(universe, playerId, milestone.points, now);
    if (result.ok) claimed.push(`chest-${milestone.points}`);
    else skipped.push({ id: `chest-${milestone.points}`, reason: result.error });
  }
  return { claimed, skipped };
}

describe("daily chest points", () => {
  it("uses set B rewards and 20 points per finished daily goal", () => {
    assert.equal(DAILY_CHEST_POINTS_PER_GOAL, 20);
    assert.equal(DAILY_CHEST_25_METAL, 1_000);
    assert.equal(DAILY_CHEST_25_CRYSTAL, 500);
    assert.equal(DAILY_CHEST_25_DEUTERIUM, 250);
    assert.equal(DAILY_CHEST_50_METAL, 1_500);
    assert.equal(DAILY_CHEST_50_CRYSTAL, 750);
    assert.equal(DAILY_CHEST_50_DEUTERIUM, 375);
    assert.equal(DAILY_CHEST_75_STARSHARDS, 15);
    assert.equal(DAILY_CHEST_100_STARSHARDS, 25);

    const unlockAt = [0, 0, 25, 50, 75, 100];
    for (let finished = 0; finished <= 5; finished += 1) {
      const universe = createUniverse(`Chest points ${finished}`, 1);
      const { player } = joinUniverse(universe, `Pts${finished}`, WED);
      finishDaily(player, finished, WED);
      const view = dailyChestView(player, WED);
      assert.equal(view.points, finished * 20);
      assert.equal(dailyChestPoints(player, WED), finished * 20);
      assert.equal(view.pointsPerGoal, 20);
      assert.equal(view.cap, 100);
      for (const milestone of view.milestones) {
        const reached = view.points >= milestone.points;
        assert.equal(milestone.state, reached ? "ready" : "locked", `${finished}:${milestone.points}`);
      }
      const readyPoints = view.milestones
        .filter((row) => row.state === "ready")
        .map((row) => row.points);
      assert.equal(
        readyPoints.length,
        [25, 50, 75, 100].filter((points) => finished * 20 >= points).length,
      );
      const highest = readyPoints.length > 0 ? Math.max(...readyPoints) : 0;
      assert.equal(highest, unlockAt[finished]);
    }
  });

  it("counts a finished daily goal before its reward is claimed", () => {
    const universe = createUniverse("Chest before claim", 1);
    const { player } = joinUniverse(universe, "Unclaimed", WED);
    finishDaily(player, 2, WED);
    assert.equal(dailyChestPoints(player, WED), 40);
    const paid = claimGoal(universe, player.id, "dailyPirateWins", WED);
    assert.equal(paid.ok, true);
    assert.equal(dailyChestPoints(player, WED), 40);
  });

  it("rejects a second claim, an unknown milestone, and one that is not reached", () => {
    const universe = createUniverse("Chest reject", 1);
    const { player } = joinUniverse(universe, "Reject", WED);
    const unknown = claimDailyChest(universe, player.id, 10, WED);
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.error, "Unknown milestone.");
    const early = claimDailyChest(universe, player.id, DAILY_CHEST_MILESTONE_25, WED);
    assert.equal(early.ok, false);
    if (!early.ok) assert.match(early.error, /not reached/);

    finishDaily(player, 2, WED);
    const paid = claimDailyChest(universe, player.id, DAILY_CHEST_MILESTONE_25, WED);
    assert.equal(paid.ok, true);
    assert.deepEqual(player.goals?.dailyChestClaimed, [25]);
    const again = claimDailyChest(universe, player.id, DAILY_CHEST_MILESTONE_25, WED);
    assert.equal(again.ok, false);
    if (!again.ok) assert.match(again.error, /already claimed/);
    assert.equal(player.starshards ?? 0, 0);
    const notYet = claimDailyChest(universe, player.id, DAILY_CHEST_MILESTONE_50, WED);
    assert.equal(notYet.ok, false);
    const view = dailyChestView(player, WED);
    assert.equal(view.milestones.find((row) => row.points === 25)?.state, "claimed");
    assert.equal(view.milestones.find((row) => row.points === 50)?.state, "locked");
  });

  it("rejects a resource chest that does not fit and still pays a Starshard chest", () => {
    const universe = createUniverse("Chest storage", 1);
    const { player, planet } = joinUniverse(universe, "Vault", WED);
    finishDaily(player, 5, WED);
    const body = universe.planets[planet.id]!;
    const caps = storageForPlanet(universe, body, WED);
    body.resources.metal = caps.metal;
    body.resources.crystal = caps.crystal;
    body.resources.deuterium = caps.deuterium;
    const blocked = claimDailyChest(universe, player.id, DAILY_CHEST_MILESTONE_25, WED);
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.match(blocked.error, /1,000 metal/);
      assert.equal(blocked.error.includes("_"), false);
    }
    assert.equal(body.resources.metal, caps.metal);
    assert.equal(player.goals?.dailyChestClaimed, undefined);
    const shards = claimDailyChest(universe, player.id, DAILY_CHEST_MILESTONE_75, WED);
    assert.equal(shards.ok, true);
    assert.equal(player.starshards, DAILY_CHEST_75_STARSHARDS);
    assert.deepEqual(player.goals?.dailyChestClaimed, [75]);
    const top = claimDailyChest(universe, player.id, DAILY_CHEST_MILESTONE_100, WED);
    assert.equal(top.ok, true);
    assert.equal(player.starshards, DAILY_CHEST_75_STARSHARDS + DAILY_CHEST_100_STARSHARDS);
  });

  it("clears chest claims on the daily roll and keeps them on a weekly roll", () => {
    const universe = createUniverse("Chest roll", 1);
    const { player } = joinUniverse(universe, "Roll", WED);
    finishDaily(player, 2, WED);
    assert.equal(claimDailyChest(universe, player.id, 25, WED).ok, true);
    const weeklyBefore = player.goals?.progress.weeklyPirateWins;
    const rolledDay = ensureGoalBoard(player, THU);
    assert.equal(rolledDay.dailyKey, "2026-10-15");
    assert.equal(rolledDay.dailyChestClaimed, undefined);
    assert.equal(rolledDay.progress.dailyPirateWins, undefined);
    assert.equal(rolledDay.progress.weeklyPirateWins, weeklyBefore);
    assert.equal(dailyChestPoints(player, THU), 0);
    const missed = claimDailyChest(universe, player.id, 25, THU);
    assert.equal(missed.ok, false);

    finishDaily(player, 3, THU);
    assert.equal(claimDailyChest(universe, player.id, 25, THU).ok, true);
    assert.equal(claimDailyChest(universe, player.id, 50, THU).ok, true);
    const board = ensureGoalBoard(player, THU);
    board.weeklyKey = "2020-W01";
    board.progress.weeklyResearch = 4;
    const rolledWeek = ensureGoalBoard(player, THU);
    assert.deepEqual(rolledWeek.dailyChestClaimed, [25, 50]);
    assert.equal(rolledWeek.progress.dailyPirateWins, GOAL_DAILY_PIRATE_WINS);
    assert.equal(rolledWeek.progress.weeklyResearch, undefined);
    assert.equal(rolledWeek.weeklyKey !== "2020-W01", true);
  });
});

describe("claim all rewards", () => {
  it("pays the same amounts as claiming each ready reward by hand and pays nothing twice", () => {
    const now = WED;
    const universe = createUniverse("Claim all match", 1);
    const { player } = joinUniverse(universe, "Matcher", now);
    noteGoalMetric(player, "pirateWin", GOAL_DAILY_PIRATE_WINS, now);
    noteGoalMetric(player, "researchComplete", GOAL_DAILY_RESEARCH, now);
    const left = structuredClone(universe);
    const right = structuredClone(universe);
    const restoreLeft = installDeterministicInputs(7, now);
    const all = claimAllReadyRewards(left, player.id, now);
    restoreLeft();
    const restoreRight = installDeterministicInputs(7, now);
    const manual = payIndividually(right, player.id, now);
    restoreRight();

    assert.equal(all.ok, true);
    if (!all.ok) return;
    assert.deepEqual(all.claimed, manual.claimed);
    assert.deepEqual(all.skipped, manual.skipped);
    assert.deepEqual(paySnapshot(left, player.id), paySnapshot(right, player.id));
    assert.ok(all.claimed.includes("dailyPirateWins"));
    assert.ok(all.claimed.includes("dailyResearch"));
    assert.ok(all.claimed.includes("metalMine1"));
    assert.ok(all.claimed.includes("solarPlant1"));
    assert.ok(all.claimed.includes("crystalMine1"));
    assert.ok(all.claimed.includes("chest-25"));
    assert.equal(all.claimed.includes("dailyExpeditions"), false);
    assert.equal(all.skipped.length, 0);
    assert.equal(left.players[player.id]!.starshards, 40);

    const again = claimAllReadyRewards(left, player.id, now);
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.deepEqual(again.claimed, []);
    assert.deepEqual(again.skipped, []);
    assert.equal(left.players[player.id]!.starshards, 40);
    const repeat = claimGoal(left, player.id, "dailyPirateWins", now);
    assert.equal(repeat.ok, false);
    if (!repeat.ok) assert.match(repeat.error, /already claimed/);
  });

  it("skips storage-blocked goals and chests and leaves onboarding clamped", () => {
    const now = WED;
    const universe = createUniverse("Claim all storage", 1);
    const { player, planet } = joinUniverse(universe, "Packed", now);
    noteGoalMetric(player, "pirateWin", GOAL_DAILY_PIRATE_WINS, now);
    noteGoalMetric(player, "researchComplete", GOAL_DAILY_RESEARCH, now);
    noteGoalMetric(player, "expedition", GOAL_DAILY_EXPEDITIONS, now);
    const body = universe.planets[planet.id]!;
    const caps = storageForPlanet(universe, body, now);
    body.resources.metal = caps.metal;
    body.resources.crystal = caps.crystal;
    body.resources.deuterium = caps.deuterium;
    const probe = structuredClone(universe);
    const goalBlock = claimGoal(probe, player.id, "dailyExpeditions", now);
    assert.equal(goalBlock.ok, false);
    const chestBlock = claimDailyChest(probe, player.id, 25, now);
    assert.equal(chestBlock.ok, false);

    const paid = claimAllReadyRewards(universe, player.id, now);
    assert.equal(paid.ok, true);
    if (!paid.ok) return;
    assert.ok(paid.claimed.includes("dailyPirateWins"));
    assert.ok(paid.claimed.includes("dailyResearch"));
    assert.ok(paid.claimed.includes("metalMine1"));
    assert.ok(paid.claimed.includes("firstReconOrExpedition"));
    assert.equal(paid.claimed.includes("dailyExpeditions"), false);
    assert.equal(paid.claimed.includes("chest-25"), false);
    assert.equal(paid.claimed.includes("chest-50"), false);
    assert.ok(paid.skipped.some((row) => row.id === "chest-50"));
    const expedition = paid.skipped.find((row) => row.id === "dailyExpeditions");
    const chest = paid.skipped.find((row) => row.id === "chest-25");
    assert.ok(expedition);
    assert.ok(chest);
    if (!goalBlock.ok) assert.equal(expedition?.reason, goalBlock.error);
    if (!chestBlock.ok) assert.equal(chest?.reason, chestBlock.error);
    assert.equal(universe.planets[planet.id]!.resources.metal, caps.metal);
    assert.equal(universe.players[player.id]!.starshards, 60);
    assert.equal(
      universe.players[player.id]!.goals?.dailyChestClaimed,
      undefined,
    );

    const before = paySnapshot(universe, player.id);
    const again = claimAllReadyRewards(universe, player.id, now);
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.deepEqual(again.claimed, []);
    assert.ok(again.skipped.some((row) => row.id === "dailyExpeditions"));
    assert.deepEqual(paySnapshot(universe, player.id), before);
  });
});
