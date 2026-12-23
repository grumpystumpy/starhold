import {
  SEASON_COMBAT_PVE_WIN,
  SEASON_COMBAT_WIN,
  SEASON_ECONOMY_SPEND_DIV,
  SEASON_LEADERBOARD_TOP,
  SEASON_REWARD_TOP_N,
} from "./catalog.js";
import { PIRATE_BOSS_COOLDOWN_MS } from "./data/tuning.js";
import type {
  PirateBossSeasonSchedule,
  PlayerState,
  Resources,
  SeasonBoardId,
  SeasonBoardRow,
  SeasonClaimOffer,
  SeasonClaimView,
  SeasonCosmetics,
  SeasonLeaderboardView,
  SeasonPlayerCounters,
  SeasonStanding,
  UniverseState,
} from "./types.js";
import {
  grantSeasonAchievementsBeforeRoll,
  seasonAchievementsView,
} from "./world-season-achievements.js";

export const SEASON_BOARDS = [
  "combat",
  "economy",
  "pirateKills",
] as const satisfies readonly SeasonBoardId[];

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export type SeasonActionResult = { ok: true } | { ok: false; error: string };

export function isSeasonBoard(value: unknown): value is SeasonBoardId {
  return (
    value === "combat" || value === "economy" || value === "pirateKills"
  );
}

/** Raid and ACS (when that mission exists) award PvP season points. */
export function isSeasonPvpMission(mission: string): boolean {
  return mission === "raid" || mission === "acs";
}

export function seasonIdFromTime(now: number): string {
  const when = Number.isFinite(now) ? now : Date.now();
  const date = new Date(when);
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${date.getUTCFullYear()}-${month}`;
}

function isSeasonId(id: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(id);
}

function nonNegInt(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.floor(value);
}

function normalizeClaims(value: unknown): SeasonBoardId[] {
  if (!Array.isArray(value)) return [];
  const out: SeasonBoardId[] = [];
  for (const item of value) {
    if (isSeasonBoard(item) && !out.includes(item)) out.push(item);
  }
  return out;
}

function emptySeason(seasonId: string): SeasonPlayerCounters {
  return {
    seasonId,
    combat: 0,
    economy: 0,
    pirateKills: 0,
    economyRemainder: 0,
    claimedBoards: [],
  };
}

function copySeason(season: SeasonPlayerCounters): SeasonPlayerCounters {
  const copied: SeasonPlayerCounters = {
    seasonId: season.seasonId,
    combat: season.combat,
    economy: season.economy,
    pirateKills: season.pirateKills,
    economyRemainder: season.economyRemainder ?? 0,
    claimedBoards: [...(season.claimedBoards ?? [])],
  };
  if (season.expeditions != null) copied.expeditions = nonNegInt(season.expeditions);
  if (season.shipsDestroyed != null) {
    copied.shipsDestroyed = nonNegInt(season.shipsDestroyed);
  }
  if (season.bossDamage != null) copied.bossDamage = nonNegInt(season.bossDamage);
  return copied;
}

function normalizeSeason(
  raw: SeasonPlayerCounters | undefined,
  fallbackId: string,
): SeasonPlayerCounters {
  if (!raw) return emptySeason(fallbackId);
  const seasonId =
    typeof raw.seasonId === "string" && isSeasonId(raw.seasonId)
      ? raw.seasonId
      : fallbackId;
  return {
    seasonId,
    combat: nonNegInt(raw.combat),
    economy: nonNegInt(raw.economy),
    pirateKills: nonNegInt(raw.pirateKills),
    economyRemainder: nonNegInt(raw.economyRemainder),
    claimedBoards: normalizeClaims(raw.claimedBoards),
    ...(raw.expeditions != null
      ? { expeditions: nonNegInt(raw.expeditions) }
      : {}),
    ...(raw.shipsDestroyed != null
      ? { shipsDestroyed: nonNegInt(raw.shipsDestroyed) }
      : {}),
    ...(raw.bossDamage != null ? { bossDamage: nonNegInt(raw.bossDamage) } : {}),
  };
}

/** First instant of the next UTC month. */
export function seasonEndsAt(now: number): number {
  const when = Number.isFinite(now) ? now : Date.now();
  const date = new Date(when);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

/** Add a title or skin without changing the player's active selection. */
export function grantOwnedCosmetic(
  player: PlayerState,
  title: string | null,
  skinId: string | null,
): void {
  const cosmetics = ensureCosmetics(player);
  if (title && !cosmetics.titles.includes(title)) cosmetics.titles.push(title);
  if (skinId && !cosmetics.planetSkinIds.includes(skinId)) {
    cosmetics.planetSkinIds.push(skinId);
  }
}

function ensureCosmetics(player: PlayerState): SeasonCosmetics {
  const raw = player.cosmetics;
  const titles = Array.isArray(raw?.titles)
    ? raw.titles.filter((title) => typeof title === "string" && title.trim())
    : [];
  const planetSkinIds = Array.isArray(raw?.planetSkinIds)
    ? raw.planetSkinIds.filter((id) => typeof id === "string" && id.trim())
    : [];
  const activeTitle =
    typeof raw?.activeTitle === "string" && titles.includes(raw.activeTitle)
      ? raw.activeTitle
      : null;
  const activePlanetSkinId =
    typeof raw?.activePlanetSkinId === "string" &&
    planetSkinIds.includes(raw.activePlanetSkinId)
      ? raw.activePlanetSkinId
      : null;
  player.cosmetics = {
    titles,
    activeTitle,
    planetSkinIds,
    activePlanetSkinId,
  };
  return player.cosmetics;
}

function scoreOf(
  season: SeasonPlayerCounters,
  board: SeasonBoardId,
): number {
  switch (board) {
    case "combat":
      return season.combat;
    case "economy":
      return season.economy;
    case "pirateKills":
      return season.pirateKills;
    default: {
      const exhaustive: never = board;
      return exhaustive;
    }
  }
}

function standingsFor(
  universe: UniverseState,
  seasonId: string,
  board: SeasonBoardId,
): SeasonBoardRow[] {
  const rows: SeasonBoardRow[] = [];
  for (const player of Object.values(universe.players)) {
    if (player.season?.seasonId !== seasonId) continue;
    const score = scoreOf(player.season, board);
    if (score <= 0) continue;
    rows.push({ playerId: player.id, name: player.name, score });
  }
  rows.sort(
    (a, b) => b.score - a.score || a.playerId.localeCompare(b.playerId),
  );
  return rows;
}

function ranked(
  rows: SeasonBoardRow[],
  limit: number,
): SeasonStanding[] {
  return rows.slice(0, limit).map((row, index) => ({
    ...row,
    rank: index + 1,
  }));
}

function rankOf(rows: SeasonBoardRow[], playerId: string): number | null {
  const index = rows.findIndex((row) => row.playerId === playerId);
  return index >= 0 ? index + 1 : null;
}

export function seasonPilotTitle(seasonId: string): string {
  const month = Number(seasonId.slice(5, 7));
  const label = MONTHS[month - 1] ?? seasonId;
  return `Season Pilot ${label}`;
}

export function placementReward(
  seasonId: string,
  rank: number | null,
  score: number,
): { title: string; skinId: string | null } | null {
  if (score <= 0) return null;
  if (rank === 1) {
    return {
      title: "Season Champion",
      skinId: `season-champion-${seasonId}`,
    };
  }
  if (rank != null && rank >= 2 && rank <= SEASON_REWARD_TOP_N) {
    return {
      title: "Season Contender",
      skinId: `season-contender-${seasonId}`,
    };
  }
  return { title: seasonPilotTitle(seasonId), skinId: null };
}

function archiveSeason(player: PlayerState, season: SeasonPlayerCounters): void {
  if (!player.seasonArchive) player.seasonArchive = {};
  if (player.seasonArchive[season.seasonId]) return;
  player.seasonArchive[season.seasonId] = copySeason(season);
}

function sealSeason(
  universe: UniverseState,
  seasonId: string,
  now: number,
): void {
  if (!universe.seasons) universe.seasons = {};
  if (universe.seasons[seasonId]?.sealedAt != null) return;
  const storeN = Math.max(SEASON_LEADERBOARD_TOP, SEASON_REWARD_TOP_N);
  universe.seasons[seasonId] = {
    id: seasonId,
    sealedAt: now,
    boards: {
      combat: standingsFor(universe, seasonId, "combat").slice(0, storeN),
      economy: standingsFor(universe, seasonId, "economy").slice(0, storeN),
      pirateKills: standingsFor(universe, seasonId, "pirateKills").slice(
        0,
        storeN,
      ),
    },
  };
}

/**
 * Lazy month roll. On the first read or write in a new UTC month, seal every
 * open earlier season (once) and zero those players onto the new month.
 * Players already sitting on a later month are left alone so a test seal
 * is not undone by a clock that is still in the previous month.
 */
export function rollSeasons(universe: UniverseState, now: number): void {
  if (!universe.seasons) universe.seasons = {};
  const current = seasonIdFromTime(now);
  const pending = new Set<string>();
  for (const player of Object.values(universe.players)) {
    ensureCosmetics(player);
    if (!player.seasonArchive) player.seasonArchive = {};
    player.season = normalizeSeason(player.season, current);
    if (player.season.seasonId < current) pending.add(player.season.seasonId);
  }
  const ids = [...pending].sort();
  for (const seasonId of ids) {
    sealSeason(universe, seasonId, now);
    grantSeasonAchievementsBeforeRoll(universe, seasonId);
    for (const player of Object.values(universe.players)) {
      if (player.season?.seasonId !== seasonId) continue;
      archiveSeason(player, player.season);
      player.season = emptySeason(current);
    }
  }
}

export function addSeasonEconomySpend(
  player: PlayerState,
  cost: Resources | null | undefined,
  now: number,
): void {
  if (!cost) return;
  if (!player.season || !isSeasonId(player.season.seasonId)) {
    player.season = emptySeason(seasonIdFromTime(now));
  }
  const spend =
    nonNegInt(cost.metal) + nonNegInt(cost.crystal) + nonNegInt(cost.deuterium);
  if (spend <= 0) return;
  const div = Math.max(1, SEASON_ECONOMY_SPEND_DIV);
  const bank = (player.season.economyRemainder ?? 0) + spend;
  player.season.economy += Math.floor(bank / div);
  player.season.economyRemainder = bank % div;
}

export function awardSeasonPvpWin(
  universe: UniverseState,
  player: PlayerState,
  now: number,
): void {
  rollSeasons(universe, now);
  if (!player.season) return;
  player.season.combat += SEASON_COMBAT_WIN;
}

/** Pirate and alien combat wins (player beat the NPC). */
export function awardSeasonPveWin(
  universe: UniverseState,
  player: PlayerState,
  now: number,
): void {
  rollSeasons(universe, now);
  if (!player.season) return;
  player.season.combat += SEASON_COMBAT_PVE_WIN;
}

export function awardSeasonPirateKill(
  universe: UniverseState,
  player: PlayerState,
  now: number,
): void {
  rollSeasons(universe, now);
  if (!player.season) return;
  player.season.pirateKills += 1;
}

/** Test / e2e hook — adds already-converted points on the open season. */
export function grantSeasonPoints(
  universe: UniverseState,
  playerId: string,
  delta: { combat?: number; economy?: number; pirateKills?: number },
  now = Date.now(),
): SeasonActionResult {
  const player = universe.players[playerId];
  if (!player) return { ok: false, error: "Unknown player." };
  rollSeasons(universe, now);
  if (!player.season) return { ok: false, error: "Season missing." };
  const add = (value: unknown) =>
    Math.min(1_000_000, nonNegInt(value));
  player.season.combat += add(delta.combat);
  player.season.economy += add(delta.economy);
  player.season.pirateKills += add(delta.pirateKills);
  return { ok: true };
}

function newestSealedId(
  player: PlayerState,
  universe: UniverseState,
): string | null {
  const ids = Object.keys(player.seasonArchive ?? {})
    .filter((id) => universe.seasons?.[id]?.sealedAt != null)
    .sort();
  return ids.length > 0 ? ids[ids.length - 1]! : null;
}

function grantCosmetic(
  player: PlayerState,
  title: string,
  skinId: string | null,
): void {
  const cosmetics = ensureCosmetics(player);
  if (!cosmetics.titles.includes(title)) cosmetics.titles.push(title);
  cosmetics.activeTitle = title;
  if (skinId) {
    if (!cosmetics.planetSkinIds.includes(skinId)) {
      cosmetics.planetSkinIds.push(skinId);
    }
    cosmetics.activePlanetSkinId = skinId;
  }
}

export function claimSeasonReward(
  universe: UniverseState,
  playerId: string,
  board: unknown,
  now = Date.now(),
  seasonId?: string,
): SeasonActionResult {
  if (!isSeasonBoard(board)) return { ok: false, error: "Unknown board." };
  rollSeasons(universe, now);
  const player = universe.players[playerId];
  if (!player) return { ok: false, error: "Unknown player." };
  const id = seasonId?.trim() || newestSealedId(player, universe);
  if (!id) return { ok: false, error: "This season has not sealed yet." };
  const snapshot = universe.seasons?.[id];
  if (snapshot?.sealedAt == null) {
    return { ok: false, error: "This season has not sealed yet." };
  }
  const archived = player.seasonArchive?.[id];
  if (!archived) return { ok: false, error: "No score on that season." };
  const claimed = archived.claimedBoards ?? [];
  if (claimed.includes(board)) {
    return { ok: false, error: "Already claimed for this board." };
  }
  const score = scoreOf(archived, board);
  const rank = rankOf(snapshot.boards[board], playerId);
  const reward = placementReward(id, rank, score);
  if (!reward) return { ok: false, error: "No reward on that board." };
  archived.claimedBoards = [...claimed, board];
  grantCosmetic(player, reward.title, reward.skinId);
  return { ok: true };
}

export function setSeasonTitle(
  universe: UniverseState,
  playerId: string,
  title: string | null,
  now = Date.now(),
): SeasonActionResult {
  rollSeasons(universe, now);
  const player = universe.players[playerId];
  if (!player) return { ok: false, error: "Unknown player." };
  const cosmetics = ensureCosmetics(player);
  if (title == null || title.trim() === "") {
    cosmetics.activeTitle = null;
    return { ok: true };
  }
  if (!cosmetics.titles.includes(title)) {
    return { ok: false, error: "You have not earned that title." };
  }
  cosmetics.activeTitle = title;
  return { ok: true };
}

export function setSeasonSkin(
  universe: UniverseState,
  playerId: string,
  skinId: string | null,
  now = Date.now(),
): SeasonActionResult {
  rollSeasons(universe, now);
  const player = universe.players[playerId];
  if (!player) return { ok: false, error: "Unknown player." };
  const cosmetics = ensureCosmetics(player);
  if (skinId == null || skinId.trim() === "") {
    cosmetics.activePlanetSkinId = null;
    return { ok: true };
  }
  if (!cosmetics.planetSkinIds.includes(skinId)) {
    return { ok: false, error: "You have not earned that planet skin." };
  }
  cosmetics.activePlanetSkinId = skinId;
  return { ok: true };
}

function claimOffers(
  universe: UniverseState,
  player: PlayerState,
  seasonId: string,
): SeasonClaimOffer[] {
  const archived = player.seasonArchive?.[seasonId];
  const snapshot = universe.seasons?.[seasonId];
  if (!archived || snapshot?.sealedAt == null) return [];
  const claimed = archived.claimedBoards ?? [];
  return SEASON_BOARDS.map((board) => {
    const score = scoreOf(archived, board);
    const rank = rankOf(snapshot.boards[board], player.id);
    const reward = placementReward(seasonId, rank, score);
    return {
      board,
      score,
      rank,
      title: reward?.title ?? null,
      skinId: reward?.skinId ?? null,
      claimed: claimed.includes(board),
    };
  });
}

const BOSS_MONTH_FLAVOR = [
  ["January Frost Hunt", "January's frost mothership"],
  ["February Rift Hunt", "February's rift mothership"],
  ["March Thaw Hunt", "March's thaw mothership"],
  ["April Drift Hunt", "April's drift mothership"],
  ["May Flare Hunt", "May's flare mothership"],
  ["June Solstice Hunt", "June's solstice mothership"],
  ["July Ember Hunt", "July's ember mothership"],
  ["August Dust Hunt", "August's dust mothership"],
  ["September Equinox Hunt", "September's equinox mothership"],
  ["October Harvest Hunt", "October's harvest mothership"],
  ["November Veil Hunt", "November's veil mothership"],
  ["December Long Night Hunt", "December's long-night mothership"],
] as const;

/** Month hunt name and sentence. Copy only; tier pay is unchanged. */
export function pirateBossSeasonFlavor(seasonId: string): {
  title: string;
  line: string;
} {
  const month = Number(String(seasonId).slice(5, 7));
  const row = BOSS_MONTH_FLAVOR[month - 1];
  if (!row) {
    return {
      title: "Seasonal Drift Hunt",
      line: "This month's mothership is in the drift. Participation pay stays on the same three tiers.",
    };
  }
  return {
    title: row[0],
    line: `${row[1]} is the target. Participation pay stays on the same three tiers.`,
  };
}

const noSeasonalBossFlags = new WeakSet<object>();

/** A roster edit can add a boss the negative scan cache has not seen. */
export function invalidateSeasonalBossScan(bases: object | null | undefined): void {
  if (bases) noSeasonalBossFlags.delete(bases);
}

/** The saved roster has no seasonal boss, so a page tick must not walk it. */
export function armNoSeasonalBoss(bases: object | null | undefined): void {
  if (bases) noSeasonalBossFlags.add(bases);
}

/**
 * Bases with `seasonalBoss` set. An empty result is remembered on the
 * object so a page tick does not walk every pirate base again.
 */
export function seasonalBossRecords<T extends { seasonalBoss?: boolean }>(
  bases: Record<string, T> | undefined,
): T[] {
  if (!bases) return [];
  if (noSeasonalBossFlags.has(bases)) return [];
  const found: T[] = [];
  for (const base of Object.values(bases)) {
    if (base?.seasonalBoss === true) found.push(base);
  }
  if (found.length === 0) noSeasonalBossFlags.add(bases);
  return found;
}

function seasonalBossIsUp(universe: UniverseState): boolean {
  const bases = universe.pirateBases;
  if (!bases) return false;
  const trackedId = universe.pirateBossBaseId;
  if (trackedId) {
    const tracked = bases[trackedId];
    if (tracked?.seasonalBoss === true && tracked.destroyedAt == null) {
      return true;
    }
  }
  return seasonalBossRecords(bases).some((base) => base.destroyedAt == null);
}

/** Active window, cooldown, and next spawn for the open month. Does not write the save. */
export function pirateBossSeasonSchedule(
  universe: UniverseState,
  now: number,
): PirateBossSeasonSchedule {
  const seasonId = seasonIdFromTime(now);
  const flavor = pirateBossSeasonFlavor(seasonId);
  if (seasonalBossIsUp(universe)) {
    const activeUntil = universe.pirateBossActiveUntil ?? now;
    return {
      seasonId,
      title: flavor.title,
      line: flavor.line,
      phase: "active",
      activeUntil,
      nextSpawnAt: activeUntil + PIRATE_BOSS_COOLDOWN_MS,
    };
  }
  const next = universe.pirateBossNextSpawnAt ?? 0;
  if (next > now) {
    return {
      seasonId,
      title: flavor.title,
      line: flavor.line,
      phase: "cooldown",
      nextSpawnAt: next,
    };
  }
  return {
    seasonId,
    title: flavor.title,
    line: flavor.line,
    phase: "due",
    nextSpawnAt: now,
  };
}

export function seasonLeaderboardView(
  universe: UniverseState,
  player: PlayerState,
  now: number,
): SeasonLeaderboardView {
  rollSeasons(universe, now);
  const seasonId = seasonIdFromTime(now);
  const mine =
    player.season?.seasonId === seasonId ? player.season : emptySeason(seasonId);
  const full = {
    combat: standingsFor(universe, seasonId, "combat"),
    economy: standingsFor(universe, seasonId, "economy"),
    pirateKills: standingsFor(universe, seasonId, "pirateKills"),
  };
  const claims: SeasonClaimView[] = Object.keys(player.seasonArchive ?? {})
    .filter((id) => universe.seasons?.[id]?.sealedAt != null)
    .sort()
    .reverse()
    .map((id) => ({ seasonId: id, offers: claimOffers(universe, player, id) }));
  return {
    seasonId,
    scores: {
      combat: mine.combat,
      economy: mine.economy,
      pirateKills: mine.pirateKills,
    },
    economyRemainder: mine.economyRemainder ?? 0,
    ranks: {
      combat: rankOf(full.combat, player.id),
      economy: rankOf(full.economy, player.id),
      pirateKills: rankOf(full.pirateKills, player.id),
    },
    boards: {
      combat: ranked(full.combat, SEASON_LEADERBOARD_TOP),
      economy: ranked(full.economy, SEASON_LEADERBOARD_TOP),
      pirateKills: ranked(full.pirateKills, SEASON_LEADERBOARD_TOP),
    },
    claims,
    bossSchedule: pirateBossSeasonSchedule(universe, now),
    seasonAchievements: seasonAchievementsView(universe, player, now),
  };
}
