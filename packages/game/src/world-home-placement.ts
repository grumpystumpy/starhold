import {
  HOME_SLOT_PREFERENCE,
  MAP_GALAXIES,
  MAP_SLOTS,
  MAP_SYSTEMS,
} from "./catalog.js";
import {
  HOME_GALAXY_FILL_TARGET,
  HOME_PLACEMENT_RANDOM_TRIES,
} from "./data/tuning.js";
import { coordsKey } from "./formulas.js";
import type { Coordinates, UniverseState } from "./types.js";
import { activeAlienBases, activePirateBases } from "./world-pirates.js";

let placementRandomForTests: (() => number) | null = null;

export function setHomePlacementRandomForTests(
  next: (() => number) | null,
): void {
  placementRandomForTests = next;
}

function placementRandom(explicit?: () => number): () => number {
  if (explicit) return explicit;
  if (placementRandomForTests) return placementRandomForTests;
  if (process.env.NODE_TEST_CONTEXT) return () => 0;
  return Math.random;
}

function unitInterval(random: () => number): number {
  const value = random();
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 0.999999999;
  return value;
}

function colonizedCounts(universe: UniverseState): number[] {
  const counts = Array.from({ length: MAP_GALAXIES }, () => 0);
  for (const planet of Object.values(universe.planets)) {
    if (planet.kind === "moon" || planet.flags?.mini) continue;
    const ownerId = planet.ownerPlayerId;
    if (!ownerId || !universe.players[ownerId]) continue;
    const galaxy = planet.coords.galaxy;
    if (galaxy < 1 || galaxy > MAP_GALAXIES) continue;
    counts[galaxy - 1] += 1;
  }
  return counts;
}

function blockedHomeSlots(
  universe: UniverseState,
  galaxy: number,
): Set<string> {
  const blocked = new Set<string>();
  for (const planet of Object.values(universe.planets)) {
    if (planet.kind === "moon") continue;
    if (planet.coords.galaxy !== galaxy) continue;
    blocked.add(coordsKey(planet.coords));
  }
  for (const base of activePirateBases(universe)) {
    if (base.coords.galaxy !== galaxy) continue;
    blocked.add(coordsKey(base.coords));
  }
  for (const base of activeAlienBases(universe)) {
    if (base.coords.galaxy !== galaxy) continue;
    blocked.add(coordsKey(base.coords));
  }
  return blocked;
}

function firstFreeHomeSlot(
  blocked: Set<string>,
  galaxy: number,
  system: number,
): Coordinates | null {
  for (const slot of HOME_SLOT_PREFERENCE) {
    if (slot < 1 || slot > MAP_SLOTS) continue;
    const coords = { galaxy, system, slot };
    if (!blocked.has(coordsKey(coords))) return coords;
  }
  return null;
}

function scanGalaxy(
  blocked: Set<string>,
  galaxy: number,
): Coordinates | null {
  for (let system = 1; system <= MAP_SYSTEMS; system++) {
    const coords = firstFreeHomeSlot(blocked, galaxy, system);
    if (coords) return coords;
  }
  return null;
}

export function homeGalaxyForJoin(universe: UniverseState): number {
  const counts = colonizedCounts(universe);
  for (let galaxy = 1; galaxy <= MAP_GALAXIES; galaxy++) {
    if ((counts[galaxy - 1] ?? 0) < HOME_GALAXY_FILL_TARGET) {
      return galaxy;
    }
  }
  let bestGalaxy = 1;
  let bestCount = counts[0] ?? 0;
  for (let galaxy = 2; galaxy <= MAP_GALAXIES; galaxy++) {
    const count = counts[galaxy - 1] ?? 0;
    if (count < bestCount) {
      bestGalaxy = galaxy;
      bestCount = count;
    }
  }
  return bestGalaxy;
}

export function nextCoords(
  universe: UniverseState,
  random?: () => number,
): Coordinates {
  const rng = placementRandom(random);
  const galaxy = homeGalaxyForJoin(universe);
  const blocked = blockedHomeSlots(universe, galaxy);
  for (let attempt = 0; attempt < HOME_PLACEMENT_RANDOM_TRIES; attempt++) {
    const system = 1 + Math.floor(unitInterval(rng) * MAP_SYSTEMS);
    const coords = firstFreeHomeSlot(blocked, galaxy, system);
    if (coords) return coords;
  }
  const scanned = scanGalaxy(blocked, galaxy);
  if (scanned) return scanned;
  for (let other = 1; other <= MAP_GALAXIES; other++) {
    if (other === galaxy) continue;
    const coords = scanGalaxy(blockedHomeSlots(universe, other), other);
    if (coords) return coords;
  }
  throw new Error("Universe planet slots are full.");
}
