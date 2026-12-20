import type {
  AllianceChallengeKind,
  AllianceChallengeView,
  AllianceRecord,
  AllianceWeeklyChallenge,
  LoopReward,
  PlayerState,
  UniverseState,
} from "./types.js";
import { utcWeekKey } from "./world-goals.js";
import { grantStarshards, storageForPlanet } from "./world-boosts.js";
import { addCargoToPlanet } from "./world-tick.js";

export type LoopActionResult =
  | { ok: true }
  | { ok: false; error: string };

/**
 * One shared alliance goal per ISO week. The same kind is used by every
 * alliance (the week key picks it). The target is frozen from the member
 * count when the week opens so joins and leaves do not move the bar.
 *
 * Claim rule: a current member with a contribution greater than zero can
 * claim once. `claimedBy` stays on the alliance if they leave, and
 * `player.allianceChallengeClaimedWeek` blocks a second alliance the same
 * week. A week roll drops the old board before a claim is judged, so a
 * late request cannot collect last week's reward.
 */
export const ALLIANCE_CHALLENGE_KINDS = [
  "pirateBases",
  "expeditions",
  "alienBases",
  "debris",
] as const satisfies readonly AllianceChallengeKind[];

interface ChallengeSpec {
  baseTarget: number;
  reward: LoopReward;
}

export const ALLIANCE_CHALLENGE_CATALOG: Record<
  AllianceChallengeKind,
  ChallengeSpec
> = {
  pirateBases: {
    baseTarget: 10,
    reward: { starshards: 80, metal: 12_000, crystal: 6_000, deuterium: 2_000 },
  },
  expeditions: {
    baseTarget: 50,
    reward: { starshards: 40, metal: 15_000, crystal: 8_000, deuterium: 3_000 },
  },
  alienBases: {
    baseTarget: 5,
    reward: { starshards: 100, metal: 10_000, crystal: 10_000, deuterium: 2_500 },
  },
  debris: {
    baseTarget: 500_000,
    reward: { starshards: 50, metal: 18_000, crystal: 8_000, deuterium: 4_000 },
  },
};

function fnv1a(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function challengeKindForWeek(weekKey: string): AllianceChallengeKind {
  const index = fnv1a(weekKey) % ALLIANCE_CHALLENGE_KINDS.length;
  return ALLIANCE_CHALLENGE_KINDS[index] ?? "pirateBases";
}

/** 1–2 members 50%, 3–6 100%, 7–12 150%, 13+ 200% of the catalog target. */
export function allianceChallengeScale(members: number): number {
  const n = Math.max(1, Math.floor(members));
  if (n <= 2) return 0.5;
  if (n <= 6) return 1;
  if (n <= 12) return 1.5;
  return 2;
}

export function scaleChallengeTarget(
  baseTarget: number,
  members: number,
  kind: AllianceChallengeKind,
): number {
  const raw = Math.max(1, baseTarget) * allianceChallengeScale(members);
  if (kind === "debris") return Math.max(1_000, Math.round(raw / 1_000) * 1_000);
  return Math.max(1, Math.round(raw));
}

export function challengeTitle(kind: AllianceChallengeKind, target: number): string {
  const n = Math.floor(target).toLocaleString("en-US");
  switch (kind) {
    case "pirateBases":
      return `Destroy ${n} pirate bases together`;
    case "expeditions":
      return `Run ${n} expeditions together`;
    case "alienBases":
      return `Clear ${n} alien bases together`;
    case "debris":
      return `Collect ${n} debris together`;
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

export function challengeDetail(kind: AllianceChallengeKind): string {
  switch (kind) {
    case "pirateBases":
      return "Each pirate base an alliance member destroys counts, including the seasonal mothership. Only contributors can claim.";
    case "expeditions":
      return "Each expedition that finishes counts once, including an empty find. Only contributors can claim.";
    case "alienBases":
      return "Each alien base an alliance member destroys counts. Only contributors can claim.";
    case "debris":
      return "Metal and crystal picked up from debris fields counts. Only contributors can claim.";
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

/** Next Monday 00:00 UTC. Exact Monday midnight rolls forward seven days. */
export function nextUtcWeekStart(now: number): number {
  const date = new Date(now);
  const utc = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
  );
  const day = new Date(utc).getUTCDay() || 7;
  const daysToAdd = ((8 - day) % 7) || 7;
  return utc + daysToAdd * 86_400_000;
}

function isKind(value: unknown): value is AllianceChallengeKind {
  return (
    value === "pirateBases" ||
    value === "expeditions" ||
    value === "alienBases" ||
    value === "debris"
  );
}

function memberCount(alliance: AllianceRecord): number {
  return Math.max(1, Object.keys(alliance.members ?? {}).length);
}

/**
 * Open the ISO week on this alliance. A different week key replaces the
 * board (progress, contributions, and claims). The target stays put while
 * the key matches.
 */
export function ensureAllianceChallenge(
  alliance: AllianceRecord,
  now: number,
): AllianceWeeklyChallenge {
  const weekKey = utcWeekKey(now);
  const existing = alliance.weeklyChallenge;
  if (
    existing &&
    existing.weekKey === weekKey &&
    isKind(existing.kind) &&
    Number.isFinite(existing.target) &&
    existing.target > 0
  ) {
    if (!existing.contributions || typeof existing.contributions !== "object") {
      existing.contributions = {};
    }
    if (!existing.claimedBy || typeof existing.claimedBy !== "object") {
      existing.claimedBy = {};
    }
    if (!Number.isFinite(existing.progress) || existing.progress < 0) {
      existing.progress = 0;
    }
    return existing;
  }
  const kind = challengeKindForWeek(weekKey);
  const spec = ALLIANCE_CHALLENGE_CATALOG[kind];
  const members = memberCount(alliance);
  const next: AllianceWeeklyChallenge = {
    weekKey,
    kind,
    target: scaleChallengeTarget(spec.baseTarget, members, kind),
    progress: 0,
    contributions: {},
    claimedBy: {},
    memberCountAtOpen: members,
  };
  alliance.weeklyChallenge = next;
  return next;
}

/** Credit a qualifying action. No-op when the player is not in an alliance or the week's kind differs. */
export function noteAllianceChallenge(
  universe: UniverseState,
  playerId: string,
  kind: AllianceChallengeKind,
  amount: number,
  now: number,
): void {
  const add = Math.floor(amount);
  if (add <= 0) return;
  const player = universe.players[playerId];
  if (!player?.allianceId) return;
  const alliance = universe.alliances?.[player.allianceId];
  if (!alliance?.members?.[playerId]) return;
  const challenge = ensureAllianceChallenge(alliance, now);
  if (challenge.kind !== kind) return;
  challenge.contributions[playerId] =
    Math.floor(challenge.contributions[playerId] ?? 0) + add;
  challenge.progress = Math.floor(challenge.progress) + add;
  alliance.weeklyChallenge = challenge;
}

export function allianceChallengeViewFor(
  universe: UniverseState,
  alliance: AllianceRecord,
  playerId: string,
  now: number,
): AllianceChallengeView {
  const challenge = ensureAllianceChallenge(alliance, now);
  const spec = ALLIANCE_CHALLENGE_CATALOG[challenge.kind];
  const player = universe.players[playerId];
  const myContribution = Math.floor(challenge.contributions[playerId] ?? 0);
  const claimedHere = challenge.claimedBy?.[playerId] != null;
  const claimedWeek = player?.allianceChallengeClaimedWeek === challenge.weekKey;
  const claimed = claimedHere || claimedWeek;
  const member = Boolean(alliance.members?.[playerId]);
  const complete = challenge.progress >= challenge.target;
  const rows = new Map<string, { amount: number; member: boolean }>();
  for (const [id, amount] of Object.entries(challenge.contributions)) {
    rows.set(id, {
      amount: Math.floor(amount),
      member: Boolean(alliance.members?.[id]),
    });
  }
  for (const id of Object.keys(alliance.members ?? {})) {
    if (!rows.has(id)) rows.set(id, { amount: 0, member: true });
  }
  const contributions = [...rows.entries()]
    .map(([id, row]) => ({
      playerId: id,
      name: universe.players[id]?.name ?? "Former member",
      amount: row.amount,
      member: row.member,
    }))
    .sort(
      (a, b) =>
        b.amount - a.amount ||
        a.name.localeCompare(b.name) ||
        a.playerId.localeCompare(b.playerId),
    );
  return {
    weekKey: challenge.weekKey,
    kind: challenge.kind,
    title: challengeTitle(challenge.kind, challenge.target),
    detail: challengeDetail(challenge.kind),
    progress: Math.floor(challenge.progress),
    target: challenge.target,
    resetsAt: nextUtcWeekStart(now),
    contributions,
    myContribution,
    complete,
    claimed,
    canClaim: member && complete && myContribution > 0 && !claimed,
    reward: { ...spec.reward },
  };
}

function fmtInt(n: number): string {
  return Math.floor(n).toLocaleString("en-US");
}

function activeBody(universe: UniverseState, player: PlayerState) {
  return (
    universe.planets[player.activePlanetId] ??
    universe.planets[player.homePlanetId] ??
    null
  );
}

function payReward(
  universe: UniverseState,
  player: PlayerState,
  reward: LoopReward,
  now: number,
): LoopActionResult {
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
    addCargoToPlanet(
      universe,
      planet,
      {
        metal: reward.metal,
        crystal: reward.crystal,
        deuterium: reward.deuterium,
      },
      now,
    );
    universe.planets[planet.id] = planet;
  }
  universe.players[player.id] = player;
  return { ok: true };
}

/**
 * Pay the weekly reward once. Does not advance the universe — callers that
 * need offline flights to count first should tick, then call this.
 * A repeat call does not pay again.
 */
export function settleAllianceChallengeClaim(
  universe: UniverseState,
  playerId: string,
  now = Date.now(),
): LoopActionResult {
  const player = universe.players[playerId];
  if (!player) return { ok: false, error: "Unknown player." };
  if (!player.allianceId) {
    return { ok: false, error: "Join an alliance to claim the weekly challenge." };
  }
  const alliance = universe.alliances?.[player.allianceId];
  if (!alliance?.members?.[playerId]) {
    return { ok: false, error: "Join an alliance to claim the weekly challenge." };
  }
  const challenge = ensureAllianceChallenge(alliance, now);
  if (player.allianceChallengeClaimedWeek === challenge.weekKey) {
    return { ok: false, error: "Already claimed an alliance challenge this week." };
  }
  if (challenge.claimedBy?.[playerId] != null) {
    player.allianceChallengeClaimedWeek = challenge.weekKey;
    universe.players[player.id] = player;
    return { ok: false, error: "Already claimed this week's alliance challenge." };
  }
  const mine = Math.floor(challenge.contributions[playerId] ?? 0);
  if (mine <= 0) {
    return {
      ok: false,
      error: "Only members who contributed can claim this week's challenge.",
    };
  }
  if (challenge.progress < challenge.target) {
    return {
      ok: false,
      error: `Challenge not finished (${fmtInt(challenge.progress)} / ${fmtInt(challenge.target)}).`,
    };
  }
  const spec = ALLIANCE_CHALLENGE_CATALOG[challenge.kind];
  const paid = payReward(universe, player, spec.reward, now);
  if (!paid.ok) return paid;
  if (!challenge.claimedBy) challenge.claimedBy = {};
  challenge.claimedBy[playerId] = now;
  player.allianceChallengeClaimedWeek = challenge.weekKey;
  alliance.weeklyChallenge = challenge;
  universe.players[player.id] = player;
  if (universe.alliances) universe.alliances[alliance.id] = alliance;
  return { ok: true };
}
