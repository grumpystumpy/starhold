import { SHIPS, SHIP_ORDER } from "./catalog.js";
import type {
  FleetShips,
  PlanetState,
  ShipId,
  UniverseState,
  WreckField,
} from "./types.js";

/** Destroyed defender hull value required before a wreck is filed. */
export const SALVAGE_MIN_LOSS_VALUE = 2_500;

/** How long a filed wreck can sit before the player must start repair. */
export const WRECK_FIELD_TTL_MS = 72 * 60 * 60 * 1000;

/** Repair work is this fraction of the recovered hulls' shipyard build time. */
export const SALVAGE_REPAIR_BUILD_FRACTION = 0.2;

/** Shortest repair before the level discount, in seconds. */
export const SALVAGE_REPAIR_MIN_SECONDS = 30;

/** Each Salvage Yard level above 1 shortens repair by this share. */
export const SALVAGE_REPAIR_SHORTEN_PER_LEVEL = 0.03;

/** Repair discount cap (level 11). */
export const SALVAGE_REPAIR_SHORTEN_CAP = 0.3;

export type SalvageActionResult =
  | { ok: true; planet: PlanetState }
  | { ok: false; error: string };

export function salvageYardLevel(planet: PlanetState): number {
  return Math.max(0, Math.floor(planet.buildings?.salvageYard ?? 0));
}

/** Whole-number recovery percent. Level 1 is 15. Level 11 and above is 35. */
export function salvageRecoveryPercent(level: number): number {
  const lv = Math.floor(level);
  if (lv < 1) return 0;
  return Math.min(35, 15 + (lv - 1) * 2);
}

export function salvageRecoveryShare(level: number): number {
  return salvageRecoveryPercent(level) / 100;
}

/**
 * Seconds to repair `ships` at this yard level, before universe speed.
 * Higher levels shorten the same job. The floor is 1 second.
 */
export function salvageRepairSeconds(
  ships: Partial<Record<ShipId, number>>,
  level: number,
): number {
  let build = 0;
  for (const id of SHIP_ORDER) {
    const n = Math.max(0, Math.floor(ships[id] ?? 0));
    if (n <= 0) continue;
    build += SHIPS[id].buildSeconds * n;
  }
  const base = Math.max(SALVAGE_REPAIR_MIN_SECONDS, build * SALVAGE_REPAIR_BUILD_FRACTION);
  const extra = Math.max(0, Math.floor(level) - 1);
  const shorten = Math.min(
    SALVAGE_REPAIR_SHORTEN_CAP,
    extra * SALVAGE_REPAIR_SHORTEN_PER_LEVEL,
  );
  return Math.max(1, Math.ceil(base * (1 - shorten)));
}

function readWreck(planet: PlanetState): WreckField | null {
  const field = planet.wreckField;
  if (!field || typeof field !== "object") return null;
  if (!Number.isFinite(field.expiresAt) || !Number.isFinite(field.createdAt)) return null;
  if (!field.ships || typeof field.ships !== "object") return null;
  return field;
}

/** Wreck the player can still see. Expired unrepaired fields are hidden, not deleted. */
export function activeWreckField(planet: PlanetState, now: number): WreckField | null {
  const field = readWreck(planet);
  if (!field) return null;
  if (field.repair) {
    if (!Number.isFinite(field.repair.completesAt)) return null;
    if (field.repair.completesAt <= now) return null;
    return field;
  }
  if (field.expiresAt <= now) return null;
  return field;
}

/** View copy. Does not write the save. A live wreck is the same object. */
export function planetWithoutExpiredWreck(
  planet: PlanetState,
  now: number,
): PlanetState {
  if (!planet.wreckField) return planet;
  if (activeWreckField(planet, now)) return planet;
  const repair = planet.wreckField.repair;
  if (repair && Number.isFinite(repair.completesAt) && repair.completesAt <= now) {
    return planet;
  }
  const copy = { ...planet };
  delete copy.wreckField;
  return copy;
}

/**
 * Add ships when a repair job is due. Does not touch an unrepaired field,
 * expired or not, so a clock check never becomes a save.
 */
export function claimFinishedWreckRepair(planet: PlanetState, now: number): boolean {
  const field = readWreck(planet);
  const repair = field?.repair;
  if (!field || !repair || !Number.isFinite(repair.completesAt)) return false;
  if (repair.completesAt > now) return false;
  if (!planet.ships) planet.ships = {} as FleetShips;
  for (const id of SHIP_ORDER) {
    const n = Math.max(0, Math.floor(field.ships[id] ?? 0));
    if (n <= 0) continue;
    planet.ships[id] = (planet.ships[id] ?? 0) + n;
  }
  delete planet.wreckField;
  return true;
}

function lossOf(before: FleetShips, after: FleetShips): {
  value: number;
  lost: Partial<Record<ShipId, number>>;
} {
  let value = 0;
  const lost: Partial<Record<ShipId, number>> = {};
  for (const id of SHIP_ORDER) {
    if (id === "probe") continue;
    const n = Math.max(0, Math.floor((before[id] ?? 0) - (after[id] ?? 0)));
    if (n <= 0) continue;
    lost[id] = n;
    const cost = SHIPS[id].cost;
    value += n * (cost.metal + cost.crystal + cost.deuterium);
  }
  return { value, lost };
}

function recoverableFrom(
  lost: Partial<Record<ShipId, number>>,
  share: number,
): Partial<Record<ShipId, number>> {
  const ships: Partial<Record<ShipId, number>> = {};
  for (const id of SHIP_ORDER) {
    const n = lost[id] ?? 0;
    if (n <= 0) continue;
    const rec = Math.floor(n * share);
    if (rec > 0) ships[id] = rec;
  }
  return ships;
}

function mergeShips(
  base: Partial<Record<ShipId, number>>,
  add: Partial<Record<ShipId, number>>,
): Partial<Record<ShipId, number>> {
  const ships: Partial<Record<ShipId, number>> = {};
  for (const id of SHIP_ORDER) {
    const n = Math.floor(base[id] ?? 0) + Math.floor(add[id] ?? 0);
    if (n > 0) ships[id] = n;
  }
  return ships;
}

/**
 * File one wreck on the defender after combat. No-op below the loss
 * threshold, without a Salvage Yard, or while a repair is already running.
 * A second unrepaired wreck merges into the same object and keeps its clock.
 */
export function maybeRecordDefenderWreck(
  planet: PlanetState,
  before: FleetShips,
  after: FleetShips,
  now: number,
): boolean {
  if (!planet.ownerPlayerId) return false;
  claimFinishedWreckRepair(planet, now);
  const level = salvageYardLevel(planet);
  if (level < 1) return false;
  const { value, lost } = lossOf(before, after);
  if (value < SALVAGE_MIN_LOSS_VALUE) return false;
  const recovered = recoverableFrom(lost, salvageRecoveryShare(level));
  if (Object.keys(recovered).length === 0) return false;

  const existing = readWreck(planet);
  if (existing?.repair && existing.repair.completesAt > now) return false;
  if (existing && !existing.repair && existing.expiresAt > now) {
    existing.ships = mergeShips(existing.ships, recovered);
    planet.wreckField = existing;
    return true;
  }
  planet.wreckField = {
    ships: recovered,
    createdAt: now,
    expiresAt: now + WRECK_FIELD_TTL_MS,
  };
  return true;
}

function ownedPlanet(
  universe: UniverseState,
  playerId: string,
  planetId: string | undefined,
): { ok: true; planet: PlanetState } | { ok: false; error: string } {
  const player = universe.players[playerId];
  if (!player) return { ok: false, error: "Unknown player." };
  const id = planetId || player.activePlanetId || player.homePlanetId;
  if (!player.planetIds.includes(id)) {
    return { ok: false, error: "You do not own that planet." };
  }
  const planet = universe.planets[id];
  if (!planet) return { ok: false, error: "Planet missing." };
  return { ok: true, planet };
}

export function startWreckRepair(
  universe: UniverseState,
  playerId: string,
  now = Date.now(),
  planetId?: string,
): SalvageActionResult {
  const owned = ownedPlanet(universe, playerId, planetId);
  if (!owned.ok) return owned;
  const planet = owned.planet;
  claimFinishedWreckRepair(planet, now);
  const field = activeWreckField(planet, now);
  if (!field) return { ok: false, error: "No wreck field to repair." };
  if (field.repair) return { ok: false, error: "Repair already started." };
  const level = salvageYardLevel(planet);
  if (level < 1) return { ok: false, error: "Salvage Yard level 1 required." };
  const speed = Math.max(0.0001, universe.speed || 1);
  const seconds = Math.max(1, Math.ceil(salvageRepairSeconds(field.ships, level) / speed));
  field.repair = { startedAt: now, completesAt: now + seconds * 1000 };
  planet.wreckField = field;
  universe.planets[planet.id] = planet;
  return { ok: true, planet };
}

export function burnWreckField(
  universe: UniverseState,
  playerId: string,
  now = Date.now(),
  planetId?: string,
): SalvageActionResult {
  const owned = ownedPlanet(universe, playerId, planetId);
  if (!owned.ok) return owned;
  const planet = owned.planet;
  if (claimFinishedWreckRepair(planet, now)) {
    universe.planets[planet.id] = planet;
    return { ok: true, planet };
  }
  if (!readWreck(planet)) return { ok: false, error: "No wreck field." };
  delete planet.wreckField;
  universe.planets[planet.id] = planet;
  return { ok: true, planet };
}
