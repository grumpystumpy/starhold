import {
  GALAXY_NEWS_CAP,
  GALAXY_NEWS_MAJOR_BATTLE_DEBRIS,
  GALAXY_NEWS_MAJOR_BATTLE_VALUE,
} from "./data/tuning.js";
import type {
  CombatOutcome,
  CombatReport,
  GalaxyNewsCategory,
  GalaxyNewsEntry,
  UniverseState,
} from "./types.js";

const NPC_IDS = new Set(["npc_pirates", "npc_aliens"]);

const NEWS_CATEGORIES = new Set<GalaxyNewsCategory>([
  "battle",
  "boss",
  "moon",
  "war",
]);

/** Real commanders only. Pirate and alien ids are not rivals and not PvP news. */
export function isHumanCommander(
  universe: UniverseState,
  playerId: string | null | undefined,
): boolean {
  if (!playerId || NPC_IDS.has(playerId)) return false;
  return Boolean(universe.players[playerId]);
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

function pushGalaxyNews(
  universe: UniverseState,
  draft: { at: number; category: GalaxyNewsCategory; headline: string },
): GalaxyNewsEntry {
  const entry: GalaxyNewsEntry = {
    id: `news_${Math.floor(draft.at).toString(36)}_${draft.category}_${Math.random().toString(36).slice(2, 8)}`,
    at: draft.at,
    category: draft.category,
    headline: clip(draft.headline, 180),
  };
  universe.galaxyNews = [entry, ...(universe.galaxyNews ?? [])].slice(
    0,
    GALAXY_NEWS_CAP,
  );
  return entry;
}

function battleHeadline(
  attacker: string,
  defender: string,
  outcome: CombatOutcome,
): string {
  const left = clip(attacker, 40) || "A commander";
  const right = clip(defender, 40) || "a commander";
  switch (outcome) {
    case "attacker_win":
      return `Major battle: ${left} defeated ${right}`;
    case "defender_win":
      return `Major battle: ${right} held off ${left}`;
    case "draw":
      return `Major battle: ${left} and ${right} fought to a draw`;
    default: {
      const unexpected: never = outcome;
      return unexpected;
    }
  }
}

/**
 * Public news for a high-value player-versus-player fight.
 * NPC fights and small raids are ignored. Coordinates are not included.
 */
export function noteMajorBattle(
  universe: UniverseState,
  report: CombatReport,
  attackerIds: readonly string[],
  destroyed: number,
): void {
  const humans = attackerIds.some(
    (id) => isHumanCommander(universe, id) && id !== report.defenderPlayerId,
  );
  if (!humans || !isHumanCommander(universe, report.defenderPlayerId)) return;
  const debris =
    Math.max(0, Math.floor(report.debrisCreated?.metal ?? 0)) +
    Math.max(0, Math.floor(report.debrisCreated?.crystal ?? 0));
  if (
    destroyed < GALAXY_NEWS_MAJOR_BATTLE_VALUE &&
    debris < GALAXY_NEWS_MAJOR_BATTLE_DEBRIS
  ) {
    return;
  }
  pushGalaxyNews(universe, {
    at: report.at,
    category: "battle",
    headline: battleHeadline(
      report.attackerName,
      report.defenderName,
      report.outcome,
    ),
  });
}

/** A seasonal mothership kill. Expiry without a kill does not call this. */
export function notePirateBossKilled(universe: UniverseState, at: number): void {
  pushGalaxyNews(universe, {
    at,
    category: "boss",
    headline: "The pirate mothership was destroyed",
  });
}

/** A moon formed from battle debris. The slot is not published. */
export function noteMoonFormed(universe: UniverseState, at: number): void {
  pushGalaxyNews(universe, {
    at,
    category: "moon",
    headline: "A moon formed from battle debris",
  });
}

export function noteAllianceWarDeclared(
  universe: UniverseState,
  at: number,
  fromTag: string,
  toTag: string,
): void {
  pushGalaxyNews(universe, {
    at,
    category: "war",
    headline: `[${clip(fromTag, 8)}] declared war on [${clip(toTag, 8)}]`,
  });
}

export function noteAllianceWarConcluded(
  universe: UniverseState,
  at: number,
  tags: { a: string; b: string },
  winner: "a" | "b" | "tie",
): void {
  const a = clip(tags.a, 8);
  const b = clip(tags.b, 8);
  let headline: string;
  switch (winner) {
    case "tie":
      headline = `The war between [${a}] and [${b}] ended in a tie`;
      break;
    case "a":
      headline = `[${a}] won the war against [${b}]`;
      break;
    case "b":
      headline = `[${b}] won the war against [${a}]`;
      break;
    default: {
      const unexpected: never = winner;
      headline = unexpected;
    }
  }
  pushGalaxyNews(universe, { at, category: "war", headline });
}

/** Bounded copy for the player view. Drops unknown categories. */
export function galaxyNewsView(universe: UniverseState): GalaxyNewsEntry[] {
  const out: GalaxyNewsEntry[] = [];
  for (const row of universe.galaxyNews ?? []) {
    if (!row || !NEWS_CATEGORIES.has(row.category)) continue;
    out.push({
      id: String(row.id),
      at: row.at,
      category: row.category,
      headline: String(row.headline ?? ""),
    });
    if (out.length >= GALAXY_NEWS_CAP) break;
  }
  return out;
}
