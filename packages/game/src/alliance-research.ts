import {
  ALLIANCE_RESEARCH,
  ALLIANCE_RESEARCH_BASE_COST,
  ALLIANCE_RESEARCH_COST_GROWTH,
  ALLIANCE_RESEARCH_ORDER,
  WAR_DEFEAT_RESEARCH_FACTOR,
} from "./catalog.js";
import type {
  AllianceRecord,
  AllianceResearchId,
  Resources,
} from "./types.js";

export function isAllianceResearchId(id: string): id is AllianceResearchId {
  return (ALLIANCE_RESEARCH_ORDER as readonly string[]).includes(id);
}

/**
 * Scales the bonus portion of every alliance research.
 * Returns 0.75 while `warAftermath.defeatedUntil` is still in the future.
 * Class bonuses are not scaled.
 */
export function allianceResearchFactor(
  alliance: AllianceRecord | null | undefined,
  now: number,
): number {
  const until = alliance?.warAftermath?.defeatedUntil ?? 0;
  if (until > now) return WAR_DEFEAT_RESEARCH_FACTOR;
  return 1;
}

export function allianceResearchLevel(
  alliance: AllianceRecord | null | undefined,
  id: AllianceResearchId,
): number {
  const raw = alliance?.research?.[id] ?? 0;
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.floor(raw));
}

/** Cost to go from level L to L+1. Each resource is floored. */
export function allianceResearchNextCost(level: number): Resources {
  const current = Math.max(0, Math.floor(level));
  const scale = ALLIANCE_RESEARCH_COST_GROWTH ** current;
  return {
    metal: Math.floor(ALLIANCE_RESEARCH_BASE_COST.metal * scale),
    crystal: Math.floor(ALLIANCE_RESEARCH_BASE_COST.crystal * scale),
    deuterium: Math.floor(ALLIANCE_RESEARCH_BASE_COST.deuterium * scale),
  };
}

/** Multiplier for one research at its current level. Non-members and level 0 are 1. */
export function allianceResearchBonusMult(
  alliance: AllianceRecord | null | undefined,
  id: AllianceResearchId,
  now: number,
): number {
  const spec = ALLIANCE_RESEARCH[id];
  const scaled =
    spec.perLevel *
    allianceResearchLevel(alliance, id) *
    allianceResearchFactor(alliance, now);
  if (spec.mode === "fuel") return 1 / (1 + scaled);
  return 1 + scaled;
}

export function allianceResearchBonusText(
  alliance: AllianceRecord | null | undefined,
  id: AllianceResearchId,
  now: number,
): string {
  const spec = ALLIANCE_RESEARCH[id];
  const level = allianceResearchLevel(alliance, id);
  const factor = allianceResearchFactor(alliance, now);
  if (spec.mode === "fuel") {
    const mult = 1 / (1 + spec.perLevel * level * factor);
    return `Fuel ×${trimFactor(mult)}`;
  }
  const pct = spec.perLevel * level * factor * 100;
  return `+${trimFactor(pct)}% ${spec.appliesTo}`;
}

function trimFactor(n: number): string {
  const rounded = Math.round(n * 1000) / 1000;
  return String(rounded);
}
