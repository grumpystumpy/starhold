import { escapeAttr } from "./render-escape";

/** City-light tiers from the sum of building levels on this body. */
export type CityLightTier = 0 | 1 | 2 | 3 | 4;

export interface LivingPlanetState {
  tier: CityLightTier;
  totalLevels: number;
  lowEnergy: boolean;
  constructing: boolean;
  hasMoon: boolean;
  hasDebris: boolean;
  classes: string;
}

const CITY_LIGHTS: ReadonlyArray<readonly [number, number]> = [
  [36, 44],
  [58, 38],
  [47, 58],
  [66, 56],
  [34, 64],
  [54, 70],
  [70, 46],
  [42, 50],
];

export function totalBuildingLevels(
  buildings: Record<string, number> | null | undefined,
): number {
  if (!buildings) return 0;
  let total = 0;
  for (const level of Object.values(buildings)) {
    if (!Number.isFinite(level) || level <= 0) continue;
    total += Math.floor(level);
  }
  return total;
}

export function cityLightTier(totalLevels: number): CityLightTier {
  if (!Number.isFinite(totalLevels) || totalLevels <= 0) return 0;
  if (totalLevels <= 15) return 1;
  if (totalLevels <= 45) return 2;
  if (totalLevels <= 90) return 3;
  return 4;
}

export function cityLightCount(tier: CityLightTier): number {
  switch (tier) {
    case 0:
      return 0;
    case 1:
      return 2;
    case 2:
      return 4;
    case 3:
      return 6;
    case 4:
      return 8;
    default: {
      const unexpected: never = tier;
      return unexpected;
    }
  }
}

export function livingPlanetState(input: {
  buildings?: Record<string, number> | null;
  energyProduced?: number;
  energyUsed?: number;
  buildQueue?: number;
  shipQueue?: number;
  defenseQueue?: number;
  researchQueue?: number;
  moonId?: string | null;
  debris?: { metal: number; crystal: number } | null;
}): LivingPlanetState {
  const totalLevels = totalBuildingLevels(input.buildings);
  const tier = cityLightTier(totalLevels);
  const produced = Number.isFinite(input.energyProduced) ? Math.floor(input.energyProduced ?? 0) : 0;
  const used = Number.isFinite(input.energyUsed) ? Math.floor(input.energyUsed ?? 0) : 0;
  const lowEnergy = produced - used < 0;
  const constructing =
    (input.buildQueue ?? 0) > 0 ||
    (input.shipQueue ?? 0) > 0 ||
    (input.defenseQueue ?? 0) > 0 ||
    (input.researchQueue ?? 0) > 0;
  const hasMoon = Boolean(input.moonId);
  const hasDebris = Boolean(
    input.debris && (input.debris.metal > 0 || input.debris.crystal > 0),
  );
  const classes = [
    "living-planet",
    `tier-${tier}`,
    lowEnergy ? "is-low-energy" : "",
    constructing ? "is-constructing" : "",
    hasMoon ? "has-moon" : "",
    hasDebris ? "has-debris" : "",
  ]
    .filter((part) => part.length > 0)
    .join(" ");
  return { tier, totalLevels, lowEnergy, constructing, hasMoon, hasDebris, classes };
}

/** Debris already on the view, else the galaxy slot for this body when that system is loaded. */
export function orbitalDebrisFor(view: {
  orbitalDebris?: { metal: number; crystal: number } | null;
  planet?: { coords?: { galaxy: number; system: number; slot: number } };
  galaxy?: {
    slots?: Array<{
      coords: { galaxy: number; system: number; slot: number };
      debris: { metal: number; crystal: number } | null;
    }>;
  };
}): { metal: number; crystal: number } | null {
  const direct = view.orbitalDebris;
  if (direct && (direct.metal > 0 || direct.crystal > 0)) return direct;
  const coords = view.planet?.coords;
  if (!coords) return null;
  const slot = view.galaxy?.slots?.find(
    (row) =>
      row.coords.galaxy === coords.galaxy &&
      row.coords.system === coords.system &&
      row.coords.slot === coords.slot,
  );
  if (!slot?.debris || (slot.debris.metal <= 0 && slot.debris.crystal <= 0)) return null;
  return slot.debris;
}

/** Atmosphere, city lights, construction, energy, moon, and debris around the overview disc. */
export function livingPlanetHtml(disc: string, state: LivingPlanetState, size: number): string {
  const lights = CITY_LIGHTS.slice(0, cityLightCount(state.tier))
    .map(
      ([left, top]) =>
        `<span class="living-planet-light" data-testid="living-planet-light" style="left:${left}%;top:${top}%"></span>`,
    )
    .join("");
  const ring = state.constructing
    ? `<span class="living-planet-ring" data-testid="living-planet-construct" aria-hidden="true"></span>`
    : "";
  const energy = state.lowEnergy
    ? `<span class="living-planet-energy" data-testid="living-planet-energy" aria-hidden="true"></span>`
    : "";
  const moon = state.hasMoon
    ? `<span class="living-planet-moon" data-testid="living-planet-moon" aria-hidden="true"></span>`
    : "";
  const debris = state.hasDebris
    ? `<span class="living-planet-debris" data-testid="living-planet-debris" aria-hidden="true"></span>`
    : "";
  return `<div class="${state.classes}" data-testid="living-planet" data-city-tier="${state.tier}" style="width:${size}px;height:${size}px"><span class="living-planet-atmosphere" aria-hidden="true"></span>${disc}<span class="living-planet-lights" aria-hidden="true">${lights}</span>${ring}${energy}${moon}${debris}</div>`;
}

/** Circular planet disc. Lists lazy-load; the overview hero does not. */
export function planetDiscHtml(opts: {
  src: string;
  artId: string;
  size: number;
  className?: string;
  testId?: string;
  lazy?: boolean;
}): string {
  const loading = opts.lazy === false ? "eager" : "lazy";
  const cls = ["thumb", "planet-disc", opts.className ?? ""]
    .filter((part) => part.length > 0)
    .join(" ");
  const testId = opts.testId
    ? ` data-testid="${escapeAttr(opts.testId)}"`
    : "";
  return `<img class="${cls}" src="${escapeAttr(opts.src)}" alt="" width="${opts.size}" height="${opts.size}" loading="${loading}" decoding="async"${testId} data-art-id="${escapeAttr(opts.artId)}" />`;
}
