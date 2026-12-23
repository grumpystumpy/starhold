import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GALAXY_EVENT_DURATION_MS,
  GALAXY_EVENTS_PER_WEEK,
} from "./data/tuning.js";
import type { UniverseState } from "./types.js";
import {
  comingUpView,
  nextDailyResetAt,
  nextScheduledGalaxyEvent,
  nextWeeklyResetAt,
  pirateBossSeasonSchedule,
  playerView,
  scheduledGalaxyEvent,
  seasonEndsAt,
  utcWeekKey,
} from "./world.js";
import { createUniverse, joinUniverse } from "./world.js";

const WEEK_MS = 7 * GALAXY_EVENT_DURATION_MS;
const SLOT_MS = Math.floor(WEEK_MS / GALAXY_EVENTS_PER_WEEK);

function bare(seed: string): UniverseState {
  return {
    id: `uni_${seed}`,
    name: "Coming up",
    speed: 1,
    fleetSpeed: 1,
    createdAt: 0,
    seed,
    players: {},
    planets: {},
    fleets: {},
    reports: {},
    spyReports: {},
    expeditionReports: {},
    debris: {},
  };
}

describe("coming up calendar", () => {
  it("matches the next galaxy event window and type from the scheduler", () => {
    const universe = bare("alpha-seed");
    const now = Date.UTC(2026, 11, 23, 16, 0, 0);
    const next = nextScheduledGalaxyEvent(universe, now);
    assert.ok(next);
    const atStart = scheduledGalaxyEvent(universe, next.startsAt);
    assert.deepEqual(atStart, next);
    const later = scheduledGalaxyEvent(universe, next.startsAt + 1_000);
    assert.equal(later?.type, next.type);
    assert.equal(later?.galaxy, next.galaxy);
    const afterEnd = nextScheduledGalaxyEvent(universe, next.endsAt);
    assert.ok(afterEnd);
    assert.ok(afterEnd.startsAt >= next.endsAt);
    assert.deepEqual(
      scheduledGalaxyEvent(universe, afterEnd.startsAt),
      afterEnd,
    );
  });

  it("lists boss next spawn from the existing boss schedule", () => {
    const universe = createUniverse("Boss clock", 1, 1, { lazySeed: true });
    const joined = joinUniverse(universe, "BossClock", Date.UTC(2026, 11, 10));
    const now = Date.UTC(2026, 11, 10, 12, 0, 0);
    universe.pirateBossNextSpawnAt = now + 3 * 86_400_000;
    const schedule = pirateBossSeasonSchedule(universe, now);
    const items = comingUpView(universe, now);
    const spawn = items.find((row) => row.kind === "bossSpawn");
    assert.ok(spawn);
    assert.equal(spawn.at, schedule.nextSpawnAt);
    const view = playerView(universe, joined.player.id, now);
    assert.equal(
      view.comingUp?.find((row) => row.kind === "bossSpawn")?.at,
      schedule.nextSpawnAt,
    );
  });

  it("uses the next UTC month start as season end", () => {
    const now = Date.UTC(2026, 11, 23, 16, 0, 0);
    assert.equal(seasonEndsAt(now), Date.UTC(2027, 0, 1));
    const universe = bare("season-end");
    const end = comingUpView(universe, now).find((row) => row.kind === "seasonEnd");
    assert.equal(end?.at, Date.UTC(2027, 0, 1));
  });

  it("rolls weekly reset across the UTC week boundary", () => {
    const sunday = Date.UTC(2026, 11, 20, 23, 0, 0);
    const monday = Date.UTC(2026, 11, 21, 0, 0, 0);
    assert.equal(utcWeekKey(sunday), "2026-W51");
    assert.equal(utcWeekKey(monday), "2026-W52");
    assert.equal(nextWeeklyResetAt(sunday), monday);
    assert.equal(nextWeeklyResetAt(monday), Date.UTC(2026, 11, 28));
    assert.equal(nextDailyResetAt(sunday), monday);
    const universe = bare("week-roll");
    const before = comingUpView(universe, sunday);
    const after = comingUpView(universe, monday);
    assert.equal(
      before.find((row) => row.kind === "weeklyReset")?.at,
      monday,
    );
    assert.equal(
      after.find((row) => row.kind === "weeklyReset")?.at,
      Date.UTC(2026, 11, 28),
    );
    assert.equal(
      after.find((row) => row.kind === "dailyReset")?.at,
      Date.UTC(2026, 11, 22),
    );
  });

  it("sorts coming-up rows soonest first and keeps the poll list compact", () => {
    const universe = createUniverse("Sort", 1, 1, { lazySeed: true });
    const joined = joinUniverse(universe, "Sorter", Date.UTC(2026, 11, 23, 16));
    const now = Date.UTC(2026, 11, 23, 16, 0, 0);
    const view = playerView(universe, joined.player.id, now);
    const items = view.comingUp ?? [];
    assert.ok(items.length >= 4);
    for (let i = 1; i < items.length; i++) {
      assert.ok(items[i]!.at >= items[i - 1]!.at);
    }
    const bytes = JSON.stringify(items).length;
    assert.ok(bytes < 1_500, `comingUp payload ${bytes} bytes`);
    void SLOT_MS;
  });
});
