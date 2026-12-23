import type {
  ComingUpItem,
  UniverseState,
} from "./types.js";
import {
  galaxyEventView,
  nextScheduledGalaxyEvent,
} from "./world-galaxy-events.js";
import { nextDailyResetAt, nextWeeklyResetAt } from "./world-goals.js";
import {
  pirateBossSeasonSchedule,
  seasonEndsAt,
  seasonIdFromTime,
} from "./world-seasons.js";

const EVENT_LABEL = {
  meteor_shower: "Meteor shower",
  solar_flare: "Solar flare",
} as const;

function push(
  items: ComingUpItem[],
  item: ComingUpItem,
): void {
  items.push(item);
}

/**
 * View-only upcoming clocks. Type of the next galaxy event is included
 * because `nextScheduledGalaxyEvent` uses the same seed, week, and slot
 * as the live scheduler. No save writes.
 */
export function comingUpView(
  universe: UniverseState,
  now: number,
): ComingUpItem[] {
  const items: ComingUpItem[] = [];
  const current = galaxyEventView(universe, now);
  if (current) {
    push(items, {
      id: "galaxy-event-current",
      kind: "galaxyEvent",
      at: current.endsAt,
      label: `${current.label} in galaxy ${current.galaxy}`,
      detail: "Active now",
    });
  }
  const nextEvent = nextScheduledGalaxyEvent(universe, now);
  if (nextEvent) {
    const label = EVENT_LABEL[nextEvent.type];
    push(items, {
      id: "galaxy-event-next",
      kind: "galaxyEventNext",
      at: nextEvent.startsAt,
      label: `${label} in galaxy ${nextEvent.galaxy}`,
      detail: "Next galaxy event",
    });
  }

  const boss = pirateBossSeasonSchedule(universe, now);
  switch (boss.phase) {
    case "active":
      if (boss.activeUntil != null) {
        push(items, {
          id: "boss-phase",
          kind: "bossPhase",
          at: boss.activeUntil,
          label: boss.title,
          detail: "Mothership window ends",
        });
      }
      push(items, {
        id: "boss-spawn",
        kind: "bossSpawn",
        at: boss.nextSpawnAt,
        label: "Next mothership spawn",
      });
      break;
    case "cooldown":
      push(items, {
        id: "boss-spawn",
        kind: "bossSpawn",
        at: boss.nextSpawnAt,
        label: "Next mothership spawn",
        detail: "Cooldown",
      });
      break;
    case "due":
      push(items, {
        id: "boss-spawn",
        kind: "bossSpawn",
        at: boss.nextSpawnAt,
        label: "Mothership spawn due",
        detail: "Due on the next pirate tick",
      });
      break;
    default: {
      const exhaustive: never = boss.phase;
      return exhaustive;
    }
  }

  const seasonId = seasonIdFromTime(now);
  push(items, {
    id: "season-end",
    kind: "seasonEnd",
    at: seasonEndsAt(now),
    label: `Season ${seasonId} ends`,
  });
  push(items, {
    id: "weekly-reset",
    kind: "weeklyReset",
    at: nextWeeklyResetAt(now),
    label: "Weekly goal reset",
  });
  push(items, {
    id: "daily-reset",
    kind: "dailyReset",
    at: nextDailyResetAt(now),
    label: "Daily goal reset",
  });

  items.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  return items;
}
