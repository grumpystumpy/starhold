import {
  MAP_SYSTEMS,
  MOON_CHANCE_CAP,
  MOON_DEBRIS_PER_PERCENT,
  MOON_FIELDS_BASE,
} from "./catalog.js";
import { emptyDefenses } from "./formulas.js";
import type {
  Coordinates,
  PlanetState,
  Resources,
  UniverseState,
} from "./types.js";
import { noteMoonFormed } from "./galaxy-news.js";
import { emptyBuildings, emptyShips } from "./world-bootstrap.js";
import { isMiniPlanet } from "./world-mini.js";

/** Deterministic 0–99 from a seed string. */
export function moonRoll(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 100;
}

export function moonChancePercent(debris: Resources): number {
  const total = Math.max(0, debris.metal + debris.crystal);
  return Math.min(MOON_CHANCE_CAP, Math.floor(total / MOON_DEBRIS_PER_PERCENT));
}

/** Display text for debris already in hand. Does not roll or form a moon. */
export function moonChanceLabel(
  debris: { metal?: number; crystal?: number } | null | undefined,
): string {
  return `moon chance ${moonChancePercent({
    metal: debris?.metal ?? 0,
    crystal: debris?.crystal ?? 0,
    deuterium: 0,
  })}%`;
}

/**
 * Horizon Scanner (`sensorArray`) range in systems (same galaxy).
 * Level 0 → none; level N → ±N systems inclusive of own system.
 */
export function sensorPhalanxRange(level: number): number {
  return Math.max(0, Math.floor(level));
}

/** True when target coords are inside a Horizon Scanner of the given moon. */
export function inSensorPhalanxRange(
  moonCoords: Coordinates,
  targetCoords: Coordinates,
  sensorLevel: number,
): boolean {
  const range = sensorPhalanxRange(sensorLevel);
  if (range < 1) return false;
  if (moonCoords.galaxy !== targetCoords.galaxy) return false;
  return Math.abs(moonCoords.system - targetCoords.system) <= range;
}

export interface ScannerMoonLevel {
  coords: Coordinates;
  sensorArray: number;
}

export interface ScannerSystemSpan {
  from: number;
  to: number;
}

/**
 * Inclusive system spans in one galaxy covered by the commander's scanners.
 * Level 0 adds nothing. Overlapping and adjacent spans merge.
 */
export function scannerSystemSpans(
  moons: readonly ScannerMoonLevel[],
  galaxy: number,
): ScannerSystemSpan[] {
  const raw: ScannerSystemSpan[] = [];
  for (const moon of moons) {
    const range = sensorPhalanxRange(moon.sensorArray);
    if (range < 1) continue;
    if (moon.coords.galaxy !== galaxy) continue;
    const from = Math.max(1, moon.coords.system - range);
    const to = Math.min(MAP_SYSTEMS, moon.coords.system + range);
    if (from <= to) raw.push({ from, to });
  }
  raw.sort((a, b) => a.from - b.from || a.to - b.to);
  const merged: ScannerSystemSpan[] = [];
  for (const span of raw) {
    const last = merged[merged.length - 1];
    if (!last || span.from > last.to + 1) {
      merged.push({ from: span.from, to: span.to });
    } else if (span.to > last.to) {
      last.to = span.to;
    }
  }
  return merged;
}

/** True when this system is inside any owned scanner. Uses `inSensorPhalanxRange`. */
export function systemCoveredByScanner(
  moons: readonly ScannerMoonLevel[],
  galaxy: number,
  system: number,
): boolean {
  const target: Coordinates = { galaxy, system, slot: 1 };
  for (const moon of moons) {
    if (inSensorPhalanxRange(moon.coords, target, moon.sensorArray)) return true;
  }
  return false;
}

/** Non-moon bodies, including mini planets. Highscores and the midgame briefing use this. */
export function ownedPlanetCount(
  universe: UniverseState,
  playerId: string,
): number {
  const player = universe.players[playerId];
  if (!player) return 0;
  let n = 0;
  for (const id of player.planetIds ?? []) {
    const body = universe.planets[id];
    if (body && body.kind !== "moon") n++;
  }
  return n;
}

/**
 * Regular planets that spend a Stellar Cartography colony slot.
 * Moons and mini planets do not. A commander already over the cap keeps every body.
 */
export function colonyCapCount(
  universe: UniverseState,
  playerId: string,
): number {
  const player = universe.players[playerId];
  if (!player) return 0;
  let n = 0;
  for (const id of player.planetIds ?? []) {
    const body = universe.planets[id];
    if (!body || body.kind === "moon" || isMiniPlanet(body)) continue;
    n++;
  }
  return n;
}

/**
 * Maybe form a moon after raid debris. Returns the new moon or null.
 * Mutates universe / parent / owner planetIds.
 */
export function tryFormMoon(
  universe: UniverseState,
  parent: PlanetState,
  debrisCreated: Resources,
  battleSeed: string,
  now: number,
): PlanetState | null {
  if (parent.kind === "moon") return null;
  if (parent.coords.slot === 16) return null;
  if (parent.moonId && universe.planets[parent.moonId]) return null;
  const owner = universe.players[parent.ownerPlayerId];
  if (!owner) return null;
  const chance = moonChancePercent(debrisCreated);
  if (chance <= 0) return null;
  const roll = moonRoll(battleSeed);
  if (roll >= chance) return null;

  const moonId = `moon_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const moon: PlanetState = {
    id: moonId,
    ownerPlayerId: owner.id,
    name: `${parent.name} Moon`,
    coords: { ...parent.coords },
    kind: "moon",
    parentPlanetId: parent.id,
    moonId: null,
    fieldsCap: MOON_FIELDS_BASE,
    resources: { metal: 0, crystal: 0, deuterium: 0 },
    lastTickAt: now,
    buildings: emptyBuildings(),
    ships: emptyShips(),
    defenses: emptyDefenses(),
    buildQueue: [],
    shipQueue: [],
    defenseQueue: [],
  };

  universe.planets[moonId] = moon;
  parent.moonId = moonId;
  parent.kind = parent.kind ?? "planet";
  universe.planets[parent.id] = parent;
  if (!owner.planetIds.includes(moonId)) {
    owner.planetIds.push(moonId);
  }
  universe.players[owner.id] = owner;
  noteMoonFormed(universe, now);
  return moon;
}
