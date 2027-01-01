import { queueResearch, type ResearchId, type UniverseState } from "@starhold/game";

const PAYER_FIELDS = ["planetId", "planet", "paidFromPlanetId", "researchPayFromId"] as const;

export function queueActiveResearch(
  universe: UniverseState,
  playerId: string,
  researchId: ResearchId,
  now: number,
  input: object,
) {
  const player = universe.players[playerId];
  if (!player) return { ok: false as const, error: "Unknown player." };
  const active =
    universe.planets[player.activePlanetId || player.homePlanetId] ??
    universe.planets[player.homePlanetId];
  const body = input as Partial<Record<(typeof PAYER_FIELDS)[number], unknown>>;
  for (const field of PAYER_FIELDS) {
    const value = body[field];
    if (value == null || value === "") continue;
    if (typeof value !== "string" || !player.planetIds.includes(value) || !universe.planets[value]) {
      return { ok: false as const, error: "You do not own that planet." };
    }
    if (value !== active?.id) {
      return {
        ok: false as const,
        error: "Research pays from the active planet. Select the planet before starting research.",
      };
    }
  }
  return queueResearch(universe, playerId, researchId, now);
}
