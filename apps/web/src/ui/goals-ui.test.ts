import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlayerView } from "@starhold/game";
import { formatGoalResetHint, goalRewardText, goalsPageHtml, nextGoalResetAt } from "./render-goals";
import { pageHtml } from "./render-pages";

describe("goal reward text", () => {
  it("formats resource and Starshard rewards with commas and no underscores", () => {
    const resources = goalRewardText({
      starshards: 0,
      metal: 2000,
      crystal: 1000,
      deuterium: 500,
    });
    assert.equal(resources, "2k metal · 1k crystal · 500 deuterium");
    assert.equal(resources.includes("_"), false);

    const weekly = goalRewardText({
      starshards: 0,
      metal: 12000,
      crystal: 6000,
      deuterium: 3000,
    });
    assert.equal(
      weekly,
      "12k metal · 6k crystal · 3k deuterium",
    );

    const shards = goalRewardText({
      starshards: 25,
      metal: 0,
      crystal: 0,
      deuterium: 0,
    });
    assert.equal(shards, "25 Starshards");
    assert.equal(shards.includes("_"), false);
  });

  it("renders overview with count of daily missions ready to claim", () => {
    const mockView = {
      player: { id: "p1", name: "Commander", cosmetics: {}, research: {} },
      planet: {
        id: "pl1",
        name: "Home",
        coords: { galaxy: 1, system: 1, slot: 1 },
        buildings: { shipyard: 1, metalMine: 1, solarPlant: 1 },
        buildQueue: [],
        shipQueue: [],
        defenseQueue: [],
        ships: { scout: 0 },
        defenses: {},
      },
      planetArt: { artId: "earth", artUrl: "", artThumbUrl: "" },
      economy: {
        fields: { used: 10, cap: 100, remaining: 90 },
        positionMult: { metal: 1, crystal: 1, deuterium: 1, energy: 1 },
        productionPerHour: { metal: 100, crystal: 50, deuterium: 20 },
        energy: { factor: 1, produced: 100, used: 50 },
      },
      goals: [
        {
          id: "dailyBuildingUpgrades",
          cadence: "daily",
          title: "Building upgrades",
          detail: "desc",
          progress: 3,
          target: 3,
          claimed: false,
          reward: { starshards: 0, metal: 1500, crystal: 750, deuterium: 250 },
        },
        {
          id: "dailyResearch",
          cadence: "daily",
          title: "Research project",
          detail: "desc",
          progress: 1,
          target: 1,
          claimed: true, // claimed -> not ready
          reward: { starshards: 15, metal: 0, crystal: 0, deuterium: 0 },
        },
        {
          id: "dailyShips",
          cadence: "daily",
          title: "Fleet construction",
          detail: "desc",
          progress: 10,
          target: 10,
          claimed: false,
          reward: { starshards: 0, metal: 2500, crystal: 1250, deuterium: 500 },
        },
      ],
    } as unknown as PlayerView;

    const html = pageHtml("overview", mockView, false, null);
    assert.ok(!html.includes('data-testid="overview-daily-missions-ready"'));
    assert.ok(!html.includes("Daily missions ready to claim:"));
    const goals = pageHtml("goals", mockView, false, null);
    assert.ok(goals.includes('data-testid="goals-daily"'));
    // 2 daily missions ready (1 is claimed)
    assert.equal(
      mockView.goals!.filter((g) => g.cadence === "daily" && !g.claimed && g.progress >= g.target).length,
      2,
    );
  });

  it("renders goals page with all daily goals", () => {
    const mockView = {
      goals: [
        {
          id: "dailyBuildingUpgrades",
          cadence: "daily",
          title: "Building upgrades",
          detail: "desc",
          progress: 2,
          target: 3,
          claimed: false,
          reward: { starshards: 0, metal: 1500, crystal: 750, deuterium: 250 },
        },
        {
          id: "dailyResearch",
          cadence: "daily",
          title: "Research project",
          detail: "desc",
          progress: 1,
          target: 1,
          claimed: false,
          reward: { starshards: 15, metal: 0, crystal: 0, deuterium: 0 },
        },
      ],
    } as unknown as PlayerView;

    const html = goalsPageHtml(mockView, false);
    assert.ok(html.includes('data-testid="goal-dailyBuildingUpgrades"'));
    assert.ok(html.includes('data-testid="goal-dailyResearch"'));
  });

  it("renders the weekly board beside the daily ready count", () => {
    const mockView = {
      player: { id: "p1", name: "Commander", cosmetics: {}, research: {} },
      planet: {
        id: "pl1",
        name: "Home",
        coords: { galaxy: 1, system: 1, slot: 1 },
        buildings: { shipyard: 1, metalMine: 1, solarPlant: 1 },
        buildQueue: [],
        shipQueue: [],
        defenseQueue: [],
        ships: { scout: 0 },
        defenses: {},
      },
      planetArt: { artId: "earth", artUrl: "", artThumbUrl: "" },
      economy: {
        fields: { used: 10, cap: 100, remaining: 90 },
        positionMult: { metal: 1, crystal: 1, deuterium: 1, energy: 1 },
        productionPerHour: { metal: 100, crystal: 50, deuterium: 20 },
        energy: { factor: 1, produced: 100, used: 50 },
      },
      goals: [
        {
          id: "weeklyBuildingUpgrades",
          cadence: "weekly",
          title: "Weekly building upgrades",
          detail: "Finish building upgrades this week across your empire.",
          progress: 12,
          target: 12,
          claimed: false,
          reward: { starshards: 0, metal: 9000, crystal: 4500, deuterium: 1500 },
        },
        {
          id: "weeklyResearch",
          cadence: "weekly",
          title: "Weekly research projects",
          detail: "Finish research projects this week across your empire.",
          progress: 4,
          target: 4,
          claimed: true,
          reward: { starshards: 60, metal: 0, crystal: 0, deuterium: 0 },
        },
      ],
    } as unknown as PlayerView;

    const overview = pageHtml("overview", mockView, false, null);
    assert.ok(!overview.includes('data-testid="overview-daily-missions-ready"'));
    assert.ok(!overview.includes('data-testid="overview-weekly-missions-ready"'));
    assert.ok(!overview.includes("Weekly missions ready to claim:"));
    assert.ok(!overview.includes('data-testid="overview-weekly-goals-link"'));
    const goalsBoard = pageHtml("goals", mockView, false, null);
    assert.ok(goalsBoard.includes('data-testid="goals-weekly"'));
    const dailyCount = mockView.goals!.filter(
      (g) => g.cadence === "daily" && !g.claimed && g.progress >= g.target,
    ).length;
    const weeklyCount = mockView.goals!.filter(
      (g) => g.cadence === "weekly" && !g.claimed && g.progress >= g.target,
    ).length;
    assert.equal(String(dailyCount), "0");
    assert.equal(String(weeklyCount), "1");

    const now = Date.UTC(2026, 11, 18, 18, 30, 0);
    const timed = { ...mockView, now } as PlayerView;
    const chicago = goalsPageHtml(timed, false, "America/Chicago");
    assert.ok(chicago.includes('data-testid="goals-weekly"'));
    assert.ok(chicago.includes('data-testid="goal-weeklyBuildingUpgrades"'));
    assert.ok(
      chicago.includes(
        "Resets at 6:00 PM CST on Sunday (your time). Weekly counters stay when the day rolls.",
      ),
    );
    assert.ok(
      chicago.includes(
        "Resets at 6:00 PM CST on Friday (your time). Progress from flights that resolve while you are away counts in the open day.",
      ),
    );
    const tokyo = goalsPageHtml(timed, false, "Asia/Tokyo");
    assert.ok(
      tokyo.includes(
        "Resets at 9:00 AM GMT+9 (your time). Progress from flights that resolve while you are away counts in the open day.",
      ),
    );
    assert.ok(
      tokyo.includes(
        "Resets at 9:00 AM GMT+9 on Monday (your time). Weekly counters stay when the day rolls.",
      ),
    );
    assert.equal(chicago.includes("_"), false);
    assert.equal(tokyo.includes("_"), false);
    assert.equal(chicago.includes(", in "), false);
    assert.equal(tokyo.includes(", in "), false);
    assert.equal(goalsPageHtml(timed, false, "America/Chicago"), chicago);
  });
});

describe("goal reset clock", () => {
  const friday = Date.UTC(2026, 11, 18, 18, 30, 0);

  it("computes the next UTC midnight and the next Monday across week boundaries", () => {
    assert.equal(nextGoalResetAt("daily", friday), Date.UTC(2026, 11, 19));
    assert.equal(nextGoalResetAt("daily", Date.UTC(2026, 11, 19)), Date.UTC(2026, 11, 20));
    assert.equal(nextGoalResetAt("weekly", friday), Date.UTC(2026, 11, 21));
    assert.equal(nextGoalResetAt("weekly", Date.UTC(2026, 11, 27, 23, 30)), Date.UTC(2026, 11, 28));
    assert.equal(nextGoalResetAt("weekly", Date.UTC(2026, 11, 28)), Date.UTC(2027, 0, 4));
  });

  it("formats Chicago and Tokyo, including a daylight-saving change", () => {
    const dailyTail = "Progress from flights that resolve while you are away counts in the open day.";
    const weeklyTail = "Weekly counters stay when the day rolls.";
    assert.equal(
      formatGoalResetHint("daily", friday, "America/Chicago"),
      `Resets at 6:00 PM CST on Friday (your time). ${dailyTail}`,
    );
    assert.equal(
      formatGoalResetHint("weekly", friday, "America/Chicago"),
      `Resets at 6:00 PM CST on Sunday (your time). ${weeklyTail}`,
    );
    assert.equal(
      formatGoalResetHint("daily", friday, "Asia/Tokyo"),
      `Resets at 9:00 AM GMT+9 (your time). ${dailyTail}`,
    );
    assert.equal(
      formatGoalResetHint("weekly", friday, "Asia/Tokyo"),
      `Resets at 9:00 AM GMT+9 on Monday (your time). ${weeklyTail}`,
    );

    const spring = Date.UTC(2026, 2, 8, 7, 30, 0);
    assert.equal(
      formatGoalResetHint("daily", spring, "America/Chicago"),
      `Resets at 7:00 PM CDT on Sunday (your time). ${dailyTail}`,
    );
    const fall = Date.UTC(2026, 10, 1, 6, 30, 0);
    assert.equal(
      formatGoalResetHint("daily", fall, "America/Chicago"),
      `Resets at 6:00 PM CST on Sunday (your time). ${dailyTail}`,
    );
  });

  it("stays the same across a 30s poll and can add a countdown", () => {
    const clock = formatGoalResetHint("daily", friday, "America/Chicago");
    assert.equal(formatGoalResetHint("daily", friday + 30_000, "America/Chicago"), clock);
    assert.equal(
      formatGoalResetHint("daily", friday, "America/Chicago", { countdown: true }),
      "Resets at 6:00 PM CST on Friday (your time), in 5h, 30m. Progress from flights that resolve while you are away counts in the open day.",
    );
    assert.notEqual(
      formatGoalResetHint("daily", friday + 30_000, "America/Chicago", { countdown: true }),
      formatGoalResetHint("daily", friday, "America/Chicago", { countdown: true }),
    );
  });

  it("falls back to UTC when the zone or Intl cannot format", () => {
    const dailyTail = "Progress from flights that resolve while you are away counts in the open day.";
    assert.equal(
      formatGoalResetHint("daily", friday, "Not/AZone"),
      `Resets at 12:00 AM UTC (UTC). ${dailyTail}`,
    );
    assert.equal(
      formatGoalResetHint("daily", friday, "UTC"),
      `Resets at 12:00 AM UTC (your time). ${dailyTail}`,
    );
    const original = Intl.DateTimeFormat;
    Intl.DateTimeFormat = function DateTimeFormat() {
      throw new Error("Intl unavailable");
    } as unknown as typeof Intl.DateTimeFormat;
    try {
      assert.equal(
        formatGoalResetHint("weekly", friday, "America/Chicago"),
        "Resets at 12:00 AM UTC on Monday (UTC). Weekly counters stay when the day rolls.",
      );
    } finally {
      Intl.DateTimeFormat = original;
    }
  });

  it("shows claim all only when a reward is ready and renders the chest bar", () => {
    const chest = {
      points: 40,
      pointsPerGoal: 20,
      cap: 100,
      milestones: [
        {
          points: 25,
          state: "ready" as const,
          reward: { starshards: 0, metal: 1000, crystal: 500, deuterium: 250 },
        },
        {
          points: 50,
          state: "locked" as const,
          reward: { starshards: 0, metal: 1500, crystal: 750, deuterium: 375 },
        },
        {
          points: 75,
          state: "locked" as const,
          reward: { starshards: 15, metal: 0, crystal: 0, deuterium: 0 },
        },
        {
          points: 100,
          state: "claimed" as const,
          reward: { starshards: 25, metal: 0, crystal: 0, deuterium: 0 },
        },
      ],
    };
    const ready = {
      player: { id: "p1", name: "Commander" },
      planet: { id: "pl1", name: "Home" },
      goals: [
        {
          id: "dailyPirateWins",
          cadence: "daily",
          title: "<script>alert(1)</script>",
          detail: "Win pirate fights",
          progress: 3,
          target: 3,
          claimed: false,
          reward: { starshards: 25, metal: 0, crystal: 0, deuterium: 0 },
        },
        {
          id: "weeklyResearch",
          cadence: "weekly",
          title: "Weekly research",
          detail: "Finish research",
          progress: 4,
          target: 4,
          claimed: false,
          reward: { starshards: 60, metal: 0, crystal: 0, deuterium: 0 },
        },
      ],
      onboarding: {
        steps: [
          {
            id: "metalMine1",
            title: "Ore Mine",
            description: "Build it",
            targetNavPage: "buildings",
            completed: true,
            claimed: false,
            reward: { starshards: 0, metal: 600, crystal: 250, deuterium: 0 },
          },
        ],
        dismissed: false,
        allClaimed: false,
        completedCount: 1,
      },
      dailyChest: chest,
    } as unknown as PlayerView;

    const html = goalsPageHtml(ready, false);
    assert.ok(html.includes('data-testid="claim-all-rewards"'));
    assert.ok(html.includes("Claim all (4 ready)"));
    assert.ok(html.includes('data-testid="claim-goal-dailyPirateWins"'));
    assert.equal(html.includes("<script>"), false);
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(html.includes('data-testid="daily-chest-bar"'));
    assert.ok(html.includes('data-testid="daily-chest-points"'));
    assert.ok(html.includes("40 / 100 points"));
    assert.ok(html.includes('data-testid="daily-chest-25"'));
    assert.ok(html.includes('data-chest-state="ready"'));
    assert.ok(html.includes('data-testid="claim-chest-25"'));
    assert.ok(html.includes("1k metal"));
    assert.ok(html.includes('data-testid="daily-chest-50"'));
    assert.ok(html.includes('data-chest-state="locked"'));
    assert.ok(html.includes('data-testid="daily-chest-75"'));
    assert.ok(html.includes("15 Starshards"));
    assert.ok(html.includes('data-testid="daily-chest-100"'));
    assert.ok(html.includes('data-chest-state="claimed"'));
    assert.equal(html.includes("_"), false);

    const busy = goalsPageHtml(ready, true);
    assert.match(busy, /data-testid="claim-all-rewards"[^>]*disabled/);
    assert.match(busy, /data-testid="claim-chest-25"[^>]*disabled/);

    const idle = {
      goals: [
        {
          id: "dailyPirateWins",
          cadence: "daily",
          title: "Pirate victories",
          detail: "Win pirate fights",
          progress: 1,
          target: 3,
          claimed: false,
          reward: { starshards: 25, metal: 0, crystal: 0, deuterium: 0 },
        },
      ],
      dailyChest: {
        ...chest,
        points: 0,
        milestones: chest.milestones.map((row) => ({
          ...row,
          state: "locked" as const,
        })),
      },
    } as unknown as PlayerView;
    const quiet = goalsPageHtml(idle, false);
    assert.equal(quiet.includes('data-testid="claim-all-rewards"'), false);
    assert.ok(quiet.includes('data-testid="daily-chest-bar"'));
    assert.ok(quiet.includes("0 / 100 points"));
    assert.equal(quiet.includes("_"), false);
  });
});
