import type {
  LogisticsMode,
  LogisticsPlanOpts,
  LogisticsSpreadDest,
} from "@starhold/game";

export interface FleetLogisticsRequestBody {
  playerId?: unknown;
  mode?: unknown;
  preview?: unknown;
  planKey?: unknown;
  sourcePlanetIds?: unknown;
  destPlanetId?: unknown;
  sourcePlanetId?: unknown;
  destinations?: unknown;
  splitEvenly?: unknown;
}

export type FleetLogisticsParseResult =
  | {
      ok: true;
      playerId: string;
      preview: boolean;
      planKey: string | undefined;
      opts: LogisticsPlanOpts;
    }
  | { ok: false; error: string };

/**
 * Shared body checks for POST /api/fleet/logistics and the connector
 * `logistics` action. Keep the HTTP error strings and field rules unchanged.
 * When `playerIdOverride` is set (agent key), that commander is the actor.
 */
export function parseFleetLogisticsBody(
  raw: unknown,
  playerIdOverride?: string,
): FleetLogisticsParseResult {
  const body = (raw && typeof raw === "object" ? raw : {}) as FleetLogisticsRequestBody;
  const playerId = playerIdOverride ?? body.playerId;
  if (!playerId || (body.mode !== "gather" && body.mode !== "spread")) {
    return { ok: false, error: "playerId and mode required." };
  }
  if (
    body.sourcePlanetIds !== undefined &&
    (!Array.isArray(body.sourcePlanetIds) ||
      body.sourcePlanetIds.some((id) => typeof id !== "string"))
  ) {
    return { ok: false, error: "sourcePlanetIds must be an array of planet ids." };
  }
  if (
    body.destinations !== undefined &&
    (!Array.isArray(body.destinations) ||
      body.destinations.some(
        (row) =>
          !row ||
          typeof row !== "object" ||
          typeof (row as { planetId?: unknown }).planetId !== "string",
      ))
  ) {
    return { ok: false, error: "destinations must be an array of colony amounts." };
  }
  const opts: LogisticsPlanOpts = {
    playerId: playerId as string,
    mode: body.mode as LogisticsMode,
    sourcePlanetIds: body.sourcePlanetIds as string[] | undefined,
    destPlanetId: body.destPlanetId as string | undefined,
    sourcePlanetId: body.sourcePlanetId as string | undefined,
    destinations: body.destinations as LogisticsSpreadDest[] | undefined,
    splitEvenly: body.splitEvenly as boolean | undefined,
  };
  return {
    ok: true,
    playerId: playerId as string,
    preview: Boolean(body.preview),
    planKey: body.planKey as string | undefined,
    opts,
  };
}
