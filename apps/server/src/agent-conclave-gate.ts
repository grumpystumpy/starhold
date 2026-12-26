import type { UniverseState } from "@starhold/game";

/** Any owned body at this AI Conclave level may mint agent keys. */
export const AI_CONCLAVE_CONNECTOR_LEVEL = 15;

/** Refusal for a locked create. Does not name the building, an unlock, or a level. */
export const AGENT_KEY_UNAVAILABLE = "Agent keys are not available.";

/** True when any planet this commander owns, including a mini, is at the connector level. */
export function ownsConclaveConnector(universe: UniverseState, playerId: string): boolean {
  for (const planet of Object.values(universe.planets ?? {})) {
    if (planet.ownerPlayerId !== playerId) continue;
    if ((planet.buildings.aiConclave ?? 0) >= AI_CONCLAVE_CONNECTOR_LEVEL) return true;
  }
  return false;
}

export function connectorOpenForPlayer(playerId: string): boolean {
  const raw = process.env.STARHOLD_CONNECTOR_OPEN_PLAYERS;
  if (!raw || !playerId) return false;
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .some((entry) => entry.length > 0 && entry === playerId);
}
