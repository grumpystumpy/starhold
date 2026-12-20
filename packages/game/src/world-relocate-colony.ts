import {
  COLONY_RELOCATE_COOLDOWN_MS,
  COLONY_RELOCATE_DEUT,
} from "./data/tuning.js";
import { MAP_GALAXIES, MAP_SLOTS, MAP_SYSTEMS } from "./catalog.js";
import type { Coordinates, PlanetState, UniverseState } from "./types.js";
import { moonAtCoords, notePlanetMoved, planetAtCoords } from "./planet-index.js";

export type ColonyRelocateResult =
  | {
      ok: true;
      planet: PlanetState;
      moonId: string | null;
      cost: number;
      readyAt: number;
      coords: Coordinates;
    }
  | { ok: false; error: string };

const FLEET_BLOCK =
  "Wait for fleets to and from this colony to finish before relocating.";

function wholeCoord(value: number, max: number): number | null {
  if (!Number.isInteger(value) || value < 1 || value > max) return null;
  return value;
}

function sameCoords(a: Coordinates, b: Coordinates): boolean {
  return a.galaxy === b.galaxy && a.system === b.system && a.slot === b.slot;
}

function linkedMoon(
  universe: UniverseState,
  planet: PlanetState,
): PlanetState | null {
  const moonId = planet.moonId;
  if (!moonId) return null;
  const moon = universe.planets[moonId];
  if (!moon || moon.kind !== "moon" || moon.parentPlanetId !== planet.id) return null;
  return moon;
}

/**
 * Move a non-home colony, and its moon, onto an empty galaxy slot.
 * One mutation: deuterium, coordinates, and the cooldown stamp. No timer.
 */
export function relocateColony(
  universe: UniverseState,
  playerId: string,
  planetId: string,
  targetGalaxy: number,
  targetSystem: number,
  targetSlot: number,
  now: number,
): ColonyRelocateResult {
  const player = universe.players[playerId];
  if (!player) return { ok: false, error: "Unknown player." };
  const planet = universe.planets[planetId];
  if (!planet) return { ok: false, error: "Planet missing." };
  const owned =
    planet.ownerPlayerId === playerId &&
    (player.planetIds ?? []).includes(planetId);
  if (!owned) return { ok: false, error: "You do not own that colony." };
  if (planet.kind === "moon") {
    return { ok: false, error: "Relocate the planet. Its moon moves with it." };
  }
  if (planetId === player.homePlanetId) {
    return { ok: false, error: "Cannot relocate your homeworld." };
  }
  if (planet.flags?.mini) {
    return { ok: false, error: "Mini planets cannot use colony relocation." };
  }
  if (!Number.isFinite(now)) return { ok: false, error: "Invalid time." };

  const galaxy = wholeCoord(targetGalaxy, MAP_GALAXIES);
  const system = wholeCoord(targetSystem, MAP_SYSTEMS);
  const slot = wholeCoord(targetSlot, MAP_SLOTS);
  if (galaxy == null || system == null || slot == null) {
    return { ok: false, error: "Invalid target coordinates." };
  }
  const target: Coordinates = { galaxy, system, slot };
  if (sameCoords(planet.coords, target)) {
    return { ok: false, error: "That colony is already at those coordinates." };
  }
  if (planetAtCoords(universe, target) || moonAtCoords(universe, target)) {
    return { ok: false, error: "That slot is occupied." };
  }

  const moon = linkedMoon(universe, planet);
  const bodyIds = new Set<string>([planet.id]);
  if (moon) bodyIds.add(moon.id);
  for (const fleet of Object.values(universe.fleets ?? {})) {
    if (bodyIds.has(fleet.originPlanetId)) {
      return { ok: false, error: FLEET_BLOCK };
    }
    if (fleet.targetPlanetId && bodyIds.has(fleet.targetPlanetId)) {
      return { ok: false, error: FLEET_BLOCK };
    }
    if (sameCoords(fleet.targetCoords, planet.coords)) {
      return { ok: false, error: FLEET_BLOCK };
    }
    if (sameCoords(fleet.targetCoords, target)) {
      return { ok: false, error: "A fleet is already flying to that slot." };
    }
  }

  const readyAt = planet.colonyRelocateReadyAt ?? 0;
  if (readyAt > now) {
    return {
      ok: false,
      error: `Colony relocation is on cooldown until ${new Date(readyAt).toISOString()}.`,
    };
  }
  const cost = COLONY_RELOCATE_DEUT;
  if (Math.floor(planet.resources.deuterium) < cost) {
    return { ok: false, error: `Need ${cost} deuterium on the colony.` };
  }

  const prev = { ...planet.coords };
  const prevMoon = moon ? { ...moon.coords } : null;
  planet.resources.deuterium -= cost;
  planet.coords = target;
  planet.colonyRelocateReadyAt = now + COLONY_RELOCATE_COOLDOWN_MS;
  universe.planets[planet.id] = planet;
  notePlanetMoved(universe, planet, prev);
  if (moon && prevMoon) {
    moon.coords = { ...target };
    universe.planets[moon.id] = moon;
    notePlanetMoved(universe, moon, prevMoon);
  }
  return {
    ok: true,
    planet,
    moonId: moon?.id ?? null,
    cost,
    readyAt: planet.colonyRelocateReadyAt,
    coords: { ...target },
  };
}

export { COLONY_RELOCATE_COOLDOWN_MS, COLONY_RELOCATE_DEUT };
