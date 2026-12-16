import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlayerView } from "@starhold/game";
import { goalRewardText, goalsPageHtml } from "./render-goals";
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
    assert.ok(html.includes('data-testid="overview-daily-missions-ready"'));
    assert.ok(html.includes("Daily missions ready to claim:"));
    // 2 daily missions ready (1 is claimed)
    assert.ok(html.includes("<strong>2</strong>"));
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
    assert.ok(overview.includes('data-testid="overview-daily-missions-ready"'));
    assert.ok(overview.includes('data-testid="overview-weekly-missions-ready"'));
    assert.ok(overview.includes("Weekly missions ready to claim:"));
    assert.ok(overview.includes('data-testid="overview-weekly-goals-link"'));
    const dailyCount = overview.match(
      /data-testid="overview-daily-missions-ready"[\s\S]*?<strong>([^<]+)<\/strong>/,
    );
    const weeklyCount = overview.match(
      /data-testid="overview-weekly-missions-ready"[\s\S]*?<strong>([^<]+)<\/strong>/,
    );
    assert.equal(dailyCount?.[1], "0");
    assert.equal(weeklyCount?.[1], "1");

    const goals = goalsPageHtml(mockView, false);
    assert.ok(goals.includes('data-testid="goals-weekly"'));
    assert.ok(goals.includes('data-testid="goal-weeklyBuildingUpgrades"'));
    assert.ok(goals.includes("Resets Monday 00:00 UTC"));
    assert.equal(goals.includes("_"), false);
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
