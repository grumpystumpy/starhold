import { MAP_GALAXIES, MAP_SLOTS, MAP_SYSTEMS } from "@starhold/game";

export type GalaxySystem = {
  galaxy: number;
  system: number;
};

export type ParseGalaxyCoordsResult =
  | GalaxySystem
  | { error: string };

const ERROR_MESSAGE = `Use galaxy:system, like 9:143 (galaxy 1–${MAP_GALAXIES}, system 1–${MAP_SYSTEMS})`;

const PAIR_RE = /^(-?\d+)[\s:.,]+(-?\d+)$/;

export function parseGalaxyCoords(
  text: string,
  currentGalaxy: number,
): ParseGalaxyCoordsResult {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { error: ERROR_MESSAGE };
  }

  const pair = PAIR_RE.exec(trimmed);
  if (pair !== null) {
    const galaxy = parseInt(pair[1], 10);
    const system = parseInt(pair[2], 10);

    if (
      galaxy < 1 ||
      galaxy > MAP_GALAXIES ||
      system < 1 ||
      system > MAP_SYSTEMS
    ) {
      return { error: ERROR_MESSAGE };
    }

    return { galaxy, system };
  }

  // No separator found - check if it's just a system number
  if (!/^-?\d+$/.test(trimmed)) {
    return { error: ERROR_MESSAGE };
  }

  const system = parseInt(trimmed, 10);
  if (system < 1 || system > MAP_SYSTEMS) {
    return { error: ERROR_MESSAGE };
  }

  // Galaxy defaults to currentGalaxy if it's in valid range
  if (currentGalaxy < 1 || currentGalaxy > MAP_GALAXIES) {
    return { error: ERROR_MESSAGE };
  }

  return { galaxy: currentGalaxy, system };
}

export type FleetSlotCoords = {
  galaxy: number;
  system: number;
  slot: number;
};

export type ParseFleetCoordsResult = FleetSlotCoords | { error: string };

const FLEET_ERROR = `Use galaxy:system:position, like 1:12:8 (galaxy 1–${MAP_GALAXIES}, system 1–${MAP_SYSTEMS}, position 1–${MAP_SLOTS})`;

const TRIPLE_RE = /^(-?\d+)[\s:.,]+(-?\d+)[\s:.,]+(-?\d+)$/;

/** Three parts required. Position is 1..MAP_SLOTS, not deep-space or NPC slots. */
export function parseFleetCoords(text: string): ParseFleetCoordsResult {
  const trimmed = text.trim();
  if (trimmed.length === 0) return { error: FLEET_ERROR };
  const match = TRIPLE_RE.exec(trimmed);
  if (!match) return { error: FLEET_ERROR };
  const galaxy = parseInt(match[1]!, 10);
  const system = parseInt(match[2]!, 10);
  const slot = parseInt(match[3]!, 10);
  if (
    galaxy < 1 ||
    galaxy > MAP_GALAXIES ||
    system < 1 ||
    system > MAP_SYSTEMS ||
    slot < 1 ||
    slot > MAP_SLOTS
  ) {
    return { error: FLEET_ERROR };
  }
  return { galaxy, system, slot };
}
