import {
  BUILDINGS,
  DEFENSES,
  CARGO_HOLD_BONUS_PER_LEVEL,
  ENERGY_TECH_ENERGY_PER_LEVEL,
  FLEET_FUEL_COST_MULT,
  FLEET_SPEED_BONUS_PER_LEVEL,
  MIN_FLIGHT_SECONDS,
  RESEARCH,
  SHIPS,
  SHIP_ORDER,
  DEFENSE_ORDER,
} from "./catalog.js";
import type {
  BuildingId,
  Coordinates,
  DefenseId,
  DefenseStock,
  EconomySnapshot,
  FleetShips,
  PlanetState,
  ResearchId,
  ResearchLevels,
  Resources,
  ShipId,
} from "./types.js";
import {
  buildingUpgradeCost,
  energyFactor,
  energyProduced,
  energyUsed,
  fieldsRemaining,
  fieldsUsed,
  effectiveFieldsCap,
  type FieldCapMods,
  productionPerHour,
  researchUpgradeCost,
  storageFor,
} from "./formulas-build.js";
import { productionMultForSlot } from "./formulas-position.js";
import {
  helioBuoyEnergy,
  mantleLoomFieldsBonus,
  planetTemperatureK,
  solarTempFactor,
} from "./formulas-round3.js";

export function clampToStorage(
  resources: Resources,
  caps: Resources,
): Resources {
  return {
    metal: Math.min(resources.metal, caps.metal),
    crystal: Math.min(resources.crystal, caps.crystal),
    deuterium: Math.min(resources.deuterium, caps.deuterium),
  };
}

export function emptyResearch(): ResearchLevels {
  return {
    energyTech: 0,
    combustionDrive: 0,
    weaponsTech: 0,
    armourTech: 0,
    shieldingTech: 0,
    espionageTech: 0,
    astrophysics: 0,
    computerTech: 0,
    queueLogistics: 0,
    swarmHold: 0,
    gravityWell: 0,
    metallurgistTech: 0,
    crystalizerTech: 0,
    deutSynthesisTech: 0,
    researchNetwork: 0,
    cargoHoldTech: 0,
    fleetSpeedTech: 0,
  };
}

export function emptyDefenses(): DefenseStock {
  const out = {} as DefenseStock;
  for (const id of DEFENSE_ORDER) out[id] = 0;
  return out;
}

/** Unfloored cost/1000 for a ship stock (docked or in flight). */
export function shipStockPoints(
  ships: Partial<Record<ShipId, number>>,
): number {
  let points = 0;
  for (const [id, count] of Object.entries(ships)) {
    const ship = SHIPS[id as ShipId];
    if (!count || !ship) continue;
    const c = ship.cost;
    points += ((c.metal + c.crystal + c.deuterium) * count) / 1000;
  }
  return points;
}

/** Unfloored building upgrade costs / 1000. The building loop from planetPoints. */
export function buildingPoints(planet: PlanetState): number {
  let points = 0;
  for (const [id, level] of Object.entries(planet.buildings)) {
    for (let L = 0; L < level; L++) {
      const c = buildingUpgradeCost(id as BuildingId, L);
      points += (c.metal + c.crystal + c.deuterium) / 1000;
    }
  }
  return points;
}

/** Unfloored defense stock costs / 1000. The defense loop from planetPoints. */
export function defenseStockPoints(planet: PlanetState): number {
  let points = 0;
  for (const [id, count] of Object.entries(planet.defenses ?? {})) {
    const c = DEFENSES[id as DefenseId].cost;
    points += ((c.metal + c.crystal + c.deuterium) * count) / 1000;
  }
  return points;
}

/** Unfloored buildings + docked ships + defenses (no research). */
export function planetPoints(planet: PlanetState): number {
  let points = buildingPoints(planet);
  points += shipStockPoints(planet.ships);
  points += defenseStockPoints(planet);
  return points;
}

/** Unfloored research tree cost/1000 (once per empire). */
export function researchPoints(research: ResearchLevels): number {
  let points = 0;
  for (const [id, level] of Object.entries(research)) {
    for (let L = 0; L < level; L++) {
      const c = researchUpgradeCost(id as ResearchId, L);
      points += (c.metal + c.crystal + c.deuterium) / 1000;
    }
  }
  return points;
}

/** Single-planet hint (optional research). Prefer empirePoints for rankings. */
export function roughPoints(
  planet: PlanetState,
  research?: ResearchLevels,
): number {
  let points = planetPoints(planet);
  if (research) points += researchPoints(research);
  return Math.floor(points);
}

/** Empire total: all planets + in-flight ships + research once. */
export function empirePoints(
  universe: {
    planets: Record<string, PlanetState>;
    fleets: Record<string, { ownerPlayerId: string; ships: FleetShips }>;
  },
  player: {
    research: ResearchLevels;
    planetIds?: string[];
    id: string;
  },
): number {
  let points = researchPoints(player.research);
  for (const id of player.planetIds ?? []) {
    const planet = universe.planets[id];
    if (planet) points += planetPoints(planet);
  }
  for (const fleet of Object.values(universe.fleets)) {
    if (fleet.ownerPlayerId === player.id) {
      points += shipStockPoints(fleet.ships);
    }
  }
  return Math.floor(points);
}

/**
 * Category totals for one commander. Research is counted once.
 * Fleet is docked ships plus that commander's fleets in flight.
 */
export function categoryPointTotals(
  universe: {
    planets: Record<string, PlanetState>;
    fleets: Record<string, { ownerPlayerId: string; ships: FleetShips }>;
  },
  player: {
    research: ResearchLevels;
    planetIds?: string[];
    id: string;
  },
): { buildings: number; fleet: number; research: number; defense: number } {
  let buildings = 0;
  let fleet = 0;
  let defense = 0;
  for (const id of player.planetIds ?? []) {
    const planet = universe.planets[id];
    if (!planet) continue;
    buildings += buildingPoints(planet);
    fleet += shipStockPoints(planet.ships);
    defense += defenseStockPoints(planet);
  }
  for (const mission of Object.values(universe.fleets)) {
    if (mission.ownerPlayerId === player.id) {
      fleet += shipStockPoints(mission.ships);
    }
  }
  return {
    buildings: Math.floor(buildings),
    fleet: Math.floor(fleet),
    research: Math.floor(researchPoints(player.research)),
    defense: Math.floor(defense),
  };
}

export function economySnapshot(
  planet: PlanetState,
  universeSpeed = 1,
  energyTechLevel = 0,
  boosts?: { mineOutput?: number; energyOutput?: number },
  research?: Partial<ResearchLevels>,
  fieldMods?: FieldCapMods,
): EconomySnapshot {
  const used = fieldsUsed(planet);
  const energyMult =
    (boosts?.energyOutput ?? 1) *
    (1 + energyTechLevel * ENERGY_TECH_ENERGY_PER_LEVEL);
  const slot = planet.coords.slot;
  return {
    productionPerHour: productionPerHour(
      planet,
      universeSpeed,
      energyTechLevel,
      boosts,
      research,
    ),
    temperatureK: planetTemperatureK(slot),
    energy: {
      produced: energyProduced(planet, energyMult),
      used: energyUsed(planet),
      factor: energyFactor(planet, energyMult),
      helioBuoy: helioBuoyEnergy(planet),
      solarTempFactor: solarTempFactor(slot),
    },
    storage: storageFor(planet),
    fields: {
      used,
      cap: effectiveFieldsCap(planet, fieldMods),
      remaining: fieldsRemaining(planet, fieldMods),
      mantleLoomBonus: mantleLoomFieldsBonus(planet),
    },
    positionMult: productionMultForSlot(slot),
  };
}

export function emptyFleetShips(): FleetShips {
  const out = {} as FleetShips;
  for (const id of SHIP_ORDER) out[id] = 0;
  return out;
}

export function normalizeFleetShips(ships: Partial<FleetShips>): FleetShips {
  const out = emptyFleetShips();
  for (const id of SHIP_ORDER) {
    out[id] = Math.max(0, Math.floor(ships[id] ?? 0));
  }
  return out;
}

export function fleetShipCount(ships: FleetShips): number {
  let n = 0;
  for (const id of SHIP_ORDER) n += ships[id] ?? 0;
  return n;
}

export function fleetCargoCapacity(
  ships: FleetShips,
  cargoHoldLevel = 0,
  cargoMult = 1,
): number {
  let cap = 0;
  for (const id of SHIP_ORDER) {
    cap += (ships[id] ?? 0) * SHIPS[id].cargo;
  }
  const hold =
    cargoHoldLevel <= 0
      ? 1
      : 1 + Math.max(0, cargoHoldLevel) * CARGO_HOLD_BONUS_PER_LEVEL;
  const mult = cargoMult > 0 ? cargoMult : 1;
  return Math.floor(cap * hold * mult);
}

/**
 * Map distance in abstract units.
 * Formula: |Δgalaxy|×100 + |Δsystem|×10 + |Δslot|
 */
export function coordDistance(a: Coordinates, b: Coordinates): number {
  return (
    Math.abs(a.galaxy - b.galaxy) * 100 +
    Math.abs(a.system - b.system) * 10 +
    Math.abs(a.slot - b.slot)
  );
}

export function coordsKey(c: Coordinates): string {
  return `${c.galaxy}:${c.system}:${c.slot}`;
}

/** Slowest hull in the fleet sets cruise speed (empty fleet → 1). */
export function fleetCruiseSpeed(
  ships: FleetShips,
  hullSpeedScale?: Partial<Record<ShipId, number>> | null,
): number {
  let min = Infinity;
  for (const id of SHIP_ORDER) {
    const n = ships[id] ?? 0;
    if (n > 0) {
      const scale = hullSpeedScale?.[id] ?? 1;
      min = Math.min(min, SHIPS[id].speed * scale);
    }
  }
  return Number.isFinite(min) ? min : 1;
}

export function recyclerHullScale(
  mult: number,
): Partial<Record<ShipId, number>> | undefined {
  if (mult === 1) return undefined;
  return { recycler: mult };
}

/**
 * One-way flight seconds.
 * Combustion drive research multiplies cruise speed.
 */
export function flightSecondsOneWay(
  origin: Coordinates,
  target: Coordinates,
  ships: FleetShips,
  fleetSpeed: number,
  combustionDriveLevel = 0,
  hullSpeedScale?: Partial<Record<ShipId, number>> | null,
  fleetSpeedTechLevel = 0,
): number {
  const distance = Math.max(1, coordDistance(origin, target));
  const cruise =
    fleetCruiseSpeed(ships, hullSpeedScale) *
    (1 + combustionDriveLevel * 0.1) *
    (1 + Math.max(0, fleetSpeedTechLevel) * FLEET_SPEED_BONUS_PER_LEVEL);
  const raw = Math.ceil(
    (distance * 1_000_000) / (cruise * Math.max(0.1, fleetSpeed)),
  );
  return Math.max(MIN_FLIGHT_SECONDS, raw);
}

/** Deuterium fuel for one-way leg. `fuelMult` is applied before rounding up. */
export function fuelCostOneWay(
  origin: Coordinates,
  target: Coordinates,
  ships: FleetShips,
  fuelMult = 1,
): number {
  const distance = Math.max(1, coordDistance(origin, target));
  let fuel = 0;
  for (const id of SHIP_ORDER) {
    fuel += (ships[id] ?? 0) * SHIPS[id].fuelPerDistance * distance;
  }
  const mult = fuelMult > 0 ? fuelMult : 1;
  return Math.max(1, Math.ceil(fuel * FLEET_FUEL_COST_MULT * mult));
}
