import {
  SEASON_ACHIEVEMENTS,
  type SeasonAchievementTuning,
} from "./data/tuning.js";
import type {
  PlayerState,
  SeasonAchievementMetric,
  SeasonAchievementTrackView,
  SeasonPlayerCounters,
  UniverseState,
} from "./types.js";
import {
  grantOwnedCosmetic,
  rollSeasons,
  seasonIdFromTime,
} from "./world-seasons.js";

export type SeasonAchievementCounter =
  | "expeditions"
  | "shipsDestroyed"
  | "bossDamage";

function nonNeg(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.floor(value);
}

function progressOf(
  season: SeasonPlayerCounters | undefined,
  metric: SeasonAchievementMetric,
): number {
  switch (metric) {
    case "expeditions":
      return nonNeg(season?.expeditions);
    case "shipsDestroyed":
      return nonNeg(season?.shipsDestroyed);
    case "pirateBases":
      return nonNeg(season?.pirateKills);
    case "bossDamage":
      return nonNeg(season?.bossDamage);
    default: {
      const exhaustive: never = metric;
      return exhaustive;
    }
  }
}

function grantMetTiers(player: PlayerState): void {
  const season = player.season;
  for (const def of SEASON_ACHIEVEMENTS) {
    const progress = progressOf(season, def.metric);
    for (const tier of def.tiers) {
      if (progress < tier.target) continue;
      grantOwnedCosmetic(player, tier.title, tier.skinId);
    }
  }
}

/**
 * Grant cosmetic tiers from the stored month, then roll, then grant again
 * for the open month. Does not pay Starshards or resources.
 */
export function evaluateSeasonAchievements(
  universe: UniverseState,
  player: PlayerState,
  now: number,
): void {
  grantMetTiers(player);
  rollSeasons(universe, now);
  grantMetTiers(player);
  universe.players[player.id] = player;
}

/** Grant every player whose stored month is about to seal. Called from roll. */
export function grantSeasonAchievementsBeforeRoll(
  universe: UniverseState,
  seasonId: string,
): void {
  for (const player of Object.values(universe.players)) {
    if (player.season?.seasonId !== seasonId) continue;
    grantMetTiers(player);
  }
}

export function addSeasonAchievementCount(
  universe: UniverseState,
  player: PlayerState,
  key: SeasonAchievementCounter,
  amount: number,
  now: number,
): void {
  const add = Math.floor(amount);
  if (add <= 0) return;
  evaluateSeasonAchievements(universe, player, now);
  if (!player.season || player.season.seasonId !== seasonIdFromTime(now)) {
    return;
  }
  player.season[key] = nonNeg(player.season[key]) + add;
  grantMetTiers(player);
  universe.players[player.id] = player;
}

function trackView(
  def: SeasonAchievementTuning,
  season: SeasonPlayerCounters | undefined,
  player: PlayerState,
): SeasonAchievementTrackView {
  const progress = progressOf(season, def.metric);
  const titles = new Set(player.cosmetics?.titles ?? []);
  const skins = new Set(player.cosmetics?.planetSkinIds ?? []);
  return {
    id: def.id,
    metric: def.metric,
    title: def.title,
    detail: def.detail,
    progress,
    tiers: def.tiers.map((tier, index) => {
      const owned =
        (tier.title != null && titles.has(tier.title)) ||
        (tier.skinId != null && skins.has(tier.skinId));
      return {
        tier: index + 1,
        target: tier.target,
        unlocked: progress >= tier.target || owned,
        title: tier.title,
        skinId: tier.skinId,
      };
    }),
  };
}

/** Board rows for the Seasons page. Grants any newly met tiers first. */
export function seasonAchievementsView(
  universe: UniverseState,
  player: PlayerState,
  now: number,
): SeasonAchievementTrackView[] {
  grantMetTiers(player);
  const seasonId = seasonIdFromTime(now);
  const season =
    player.season?.seasonId === seasonId ? player.season : undefined;
  return SEASON_ACHIEVEMENTS.map((def) => trackView(def, season, player));
}
