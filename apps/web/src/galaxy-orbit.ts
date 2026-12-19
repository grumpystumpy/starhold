import {
  MAP_SLOTS,
  MAP_SYSTEMS,
  systemCoveredByScanner,
  type Coordinates,
} from "@starhold/game";

/** Systems shown on either side of the one on screen. */
export const GALAXY_NEARBY_RADIUS = 3;
/** Horizontal movement that counts as a hop, not a tap. */
export const GALAXY_SWIPE_MIN_PX = 48;
/** Inner ring holds slots 1–5. Percent of the map, not of the planet button. */
export const GALAXY_ORBIT_INNER_RADIUS = 22;
/** Outer ring holds slots 6–15. */
export const GALAXY_ORBIT_OUTER_RADIUS = 38;

const INNER_SLOTS = [1, 2, 3, 4, 5] as const;
const OUTER_SLOTS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;

export interface OrbitPoint {
  ring: "inner" | "outer";
  left: number;
  top: number;
}

export interface ScannerMoonCoords {
  coords: Coordinates;
  sensorArray: number;
}

export type GalaxySwipe = "prev" | "next" | "ignore";

export function wrapGalaxySystem(system: number): number {
  const span = MAP_SYSTEMS;
  const mod = ((Math.trunc(system) - 1) % span + span) % span;
  return mod + 1;
}

/** Only the two adjacent systems. Prefetch must not walk further. */
export function neighborSystems(system: number): [number, number] {
  return [wrapGalaxySystem(system - 1), wrapGalaxySystem(system + 1)];
}

export function nearbySystemNumbers(
  system: number,
  radius = GALAXY_NEARBY_RADIUS,
): number[] {
  const systems: number[] = [];
  for (let delta = -radius; delta <= radius; delta += 1) {
    systems.push(wrapGalaxySystem(system + delta));
  }
  return systems;
}

/**
 * Scanner coverage uses `coords.system` and `sensorArray`.
 * A moon object must not be read as `{ system }` — that field is not on the payload.
 */
export function systemInScannerRange(
  moons: readonly ScannerMoonCoords[] | null | undefined,
  galaxy: number,
  system: number,
): boolean {
  if (!moons || moons.length === 0) return false;
  return systemCoveredByScanner(moons, galaxy, system);
}

export function orbitPoint(slot: number): OrbitPoint | null {
  if (!Number.isInteger(slot) || slot < 1 || slot > MAP_SLOTS) return null;
  const innerIndex = INNER_SLOTS.indexOf(slot as (typeof INNER_SLOTS)[number]);
  if (innerIndex >= 0) {
    return place(innerIndex, INNER_SLOTS.length, GALAXY_ORBIT_INNER_RADIUS, "inner");
  }
  const outerIndex = OUTER_SLOTS.indexOf(slot as (typeof OUTER_SLOTS)[number]);
  if (outerIndex >= 0) {
    return place(outerIndex, OUTER_SLOTS.length, GALAXY_ORBIT_OUTER_RADIUS, "outer");
  }
  return null;
}

function place(
  index: number,
  count: number,
  radius: number,
  ring: OrbitPoint["ring"],
): OrbitPoint {
  const angle = ((-90 + (index * 360) / count) * Math.PI) / 180;
  return {
    ring,
    left: 50 + Math.cos(angle) * radius,
    top: 50 + Math.sin(angle) * radius,
  };
}

/**
 * Touch or pen only. Vertical movement and short drags stay with scroll,
 * text selection, and button taps. Reduced motion still hops; it does not
 * animate. Swipe left moves to the next system.
 */
export function classifyGalaxySwipe(input: {
  dx: number;
  dy: number;
  pointerType: string;
  ignoredTarget: boolean;
}): GalaxySwipe {
  if (input.ignoredTarget) return "ignore";
  if (input.pointerType !== "touch" && input.pointerType !== "pen") return "ignore";
  const adx = Math.abs(input.dx);
  const ady = Math.abs(input.dy);
  if (ady >= adx) return "ignore";
  if (adx < GALAXY_SWIPE_MIN_PX) return "ignore";
  return input.dx < 0 ? "next" : "prev";
}
