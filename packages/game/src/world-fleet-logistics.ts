import {
  allianceBonusesForPlayer,
  canAfford,
  classBonuses,
  fleetCargoCapacity,
  fleetShipCount,
  flightSecondsOneWay,
  fuelCostOneWay,
  levelBonuses,
  lineDrummerFleetSpeedMult,
  maxFleetSlots,
  normalizeFleetShips,
  recyclerHullScale,
  travelBonusMult,
} from "./formulas.js";
import type {
  FleetShips,
  PlanetState,
  PlayerState,
  Resources,
  ShipId,
  UniverseState,
} from "./types.js";
import { playerBoosts } from "./world-boosts.js";
import { emptyShips, ensureUniverseShape } from "./world-bootstrap.js";
import { launchFleet } from "./world-launch.js";
import { empireDriftBeaconCount } from "./world-mini.js";
import { warCapitalSpeedMult } from "./world-alliance-war.js";

/** Hulls whose main job is cargo. Other hulls carry some cargo but are not counted. */
export const CARGO_SHIP_IDS: readonly ShipId[] = ["hauler", "fastCargo", "bulkCargo"];

const CARGO_SHIP_LARGEST_FIRST: readonly ShipId[] = ["bulkCargo", "fastCargo", "hauler"];

export type LogisticsMode = "gather" | "spread";

export interface LogisticsSpreadDest {
  planetId: string;
  metal?: number;
  crystal?: number;
  deuterium?: number;
}

export interface LogisticsPlanOpts {
  playerId: string;
  mode: LogisticsMode;
  sourcePlanetIds?: string[];
  destPlanetId?: string;
  sourcePlanetId?: string;
  destinations?: LogisticsSpreadDest[];
  splitEvenly?: boolean;
  now?: number;
}

export interface LogisticsLine {
  originPlanetId: string;
  originName: string;
  destPlanetId: string;
  destName: string;
  ships: Partial<FleetShips>;
  cargo: Resources;
  fuel: number;
  flightSeconds: number;
  arrivesAt: number;
  skipReason?: string;
}

export interface LogisticsPlan {
  mode: LogisticsMode;
  planKey: string;
  lines: LogisticsLine[];
  totals: {
    flights: number;
    skipped: number;
    ships: number;
    metal: number;
    crystal: number;
    deuterium: number;
    fuel: number;
  };
}

export type LogisticsPlanResult =
  | { ok: true; plan: LogisticsPlan }
  | { ok: false; error: string };

export type LogisticsLaunchResult =
  | {
      ok: true;
      launched: number;
      plan: LogisticsPlan;
      stoppedReason?: string;
    }
  | { ok: false; error: string; plan?: LogisticsPlan; stale?: boolean };

function ownedPlanet(
  universe: UniverseState,
  player: PlayerState,
  planetId: string | undefined,
): PlanetState | null {
  if (!planetId) return null;
  if (!player.planetIds.includes(planetId)) return null;
  const planet = universe.planets[planetId];
  if (!planet || planet.ownerPlayerId !== player.id) return null;
  return planet;
}

function cargoHangar(planet: PlanetState): FleetShips {
  const ships = emptyShips();
  for (const id of CARGO_SHIP_IDS) {
    ships[id] = Math.max(0, Math.floor(planet.ships[id] ?? 0));
  }
  return ships;
}

function cargoShipTotal(ships: Partial<FleetShips>): number {
  let n = 0;
  for (const id of CARGO_SHIP_IDS) n += Math.max(0, Math.floor(ships[id] ?? 0));
  return n;
}

function emptyCargo(): Resources {
  return { metal: 0, crystal: 0, deuterium: 0 };
}

function floorCargo(input: Partial<Resources> | undefined): Resources {
  return {
    metal: Math.max(0, Math.floor(input?.metal ?? 0)),
    crystal: Math.max(0, Math.floor(input?.crystal ?? 0)),
    deuterium: Math.max(0, Math.floor(input?.deuterium ?? 0)),
  };
}

function cargoSum(cargo: Resources): number {
  return cargo.metal + cargo.crystal + cargo.deuterium;
}

function fillCargo(stock: Resources, cap: number, fuel: number): Resources {
  const cargo = emptyCargo();
  let room = Math.max(0, cap);
  cargo.metal = Math.min(Math.max(0, Math.floor(stock.metal)), room);
  room -= cargo.metal;
  cargo.crystal = Math.min(Math.max(0, Math.floor(stock.crystal)), room);
  room -= cargo.crystal;
  const deutLeft = Math.max(0, Math.floor(stock.deuterium) - Math.max(0, fuel));
  cargo.deuterium = Math.min(deutLeft, room);
  return cargo;
}

function fleetSlotState(
  universe: UniverseState,
  player: PlayerState,
  now: number,
): { cap: number; used: number } {
  const boosts = playerBoosts(player, now);
  const cls = classBonuses(player.playerClass?.classId);
  const cap =
    maxFleetSlots(player.research.computerTech) +
    boosts.fleetSlots +
    cls.fleetSlots +
    empireDriftBeaconCount(universe, player.id);
  const used = Object.values(universe.fleets).filter(
    (fleet) => fleet.ownerPlayerId === player.id,
  ).length;
  return { cap, used };
}

function cargoCapacity(
  universe: UniverseState,
  player: PlayerState,
  ships: FleetShips,
  now: number,
): number {
  const ally = allianceBonusesForPlayer(universe, player.id, now);
  return fleetCargoCapacity(
    ships,
    player.research.cargoHoldTech ?? 0,
    ally.cargoMult,
  );
}

function pickShipsForCargo(
  hangar: FleetShips,
  need: number,
  universe: UniverseState,
  player: PlayerState,
  now: number,
): FleetShips | null {
  const picked = emptyShips();
  if (need < 1) return picked;
  for (const id of CARGO_SHIP_LARGEST_FIRST) {
    while ((hangar[id] ?? 0) > 0) {
      if (cargoCapacity(universe, player, picked, now) >= need) break;
      picked[id] = (picked[id] ?? 0) + 1;
      hangar[id] = (hangar[id] ?? 0) - 1;
    }
  }
  if (cargoCapacity(universe, player, picked, now) < need) {
    for (const id of CARGO_SHIP_IDS) {
      hangar[id] = (hangar[id] ?? 0) + (picked[id] ?? 0);
    }
    return null;
  }
  return picked;
}

function estimateFlightSeconds(
  universe: UniverseState,
  player: PlayerState,
  origin: PlanetState,
  target: PlanetState,
  ships: FleetShips,
  now: number,
): number {
  const boosts = playerBoosts(player, now);
  const cls = classBonuses(player.playerClass?.classId);
  const lb = levelBonuses(player.level ?? 1);
  let fleetSpeedMult =
    Math.max(0.01, boosts.fleetSpeed) *
    cls.fleetSpeed *
    lineDrummerFleetSpeedMult(ships);
  const travel = travelBonusMult(
    universe,
    player.id,
    origin.id,
    target.id,
    now,
  );
  fleetSpeedMult *= travel.fleetSpeed;
  fleetSpeedMult *= warCapitalSpeedMult(universe, player.id, target.id, now);
  const hullScale = recyclerHullScale(travel.recyclerSpeed);
  return flightSecondsOneWay(
    origin.coords,
    target.coords,
    ships,
    (universe.fleetSpeed * fleetSpeedMult) / Math.max(0.01, lb.fleetTime),
    player.research.combustionDrive ?? 0,
    hullScale,
    player.research.fleetSpeedTech ?? 0,
  );
}

function skipLine(
  origin: PlanetState,
  dest: PlanetState,
  reason: string,
): LogisticsLine {
  return {
    originPlanetId: origin.id,
    originName: origin.name,
    destPlanetId: dest.id,
    destName: dest.name,
    ships: {},
    cargo: emptyCargo(),
    fuel: 0,
    flightSeconds: 0,
    arrivesAt: 0,
    skipReason: reason,
  };
}

function planKeyFor(mode: LogisticsMode, lines: LogisticsLine[]): string {
  const launchable = lines
    .filter((line) => !line.skipReason)
    .map((line) => ({
      o: line.originPlanetId,
      d: line.destPlanetId,
      s: CARGO_SHIP_IDS.map((id) => line.ships[id] ?? 0),
      c: [line.cargo.metal, line.cargo.crystal, line.cargo.deuterium],
      f: line.fuel,
    }));
  return JSON.stringify({ mode, launchable });
}

function totalsFor(lines: LogisticsLine[]): LogisticsPlan["totals"] {
  const totals = {
    flights: 0,
    skipped: 0,
    ships: 0,
    metal: 0,
    crystal: 0,
    deuterium: 0,
    fuel: 0,
  };
  for (const line of lines) {
    if (line.skipReason) {
      totals.skipped += 1;
      continue;
    }
    totals.flights += 1;
    totals.ships += cargoShipTotal(line.ships);
    totals.metal += line.cargo.metal;
    totals.crystal += line.cargo.crystal;
    totals.deuterium += line.cargo.deuterium;
    totals.fuel += line.fuel;
  }
  return totals;
}

function finishPlan(mode: LogisticsMode, lines: LogisticsLine[]): LogisticsPlanResult {
  const plan: LogisticsPlan = {
    mode,
    planKey: planKeyFor(mode, lines),
    lines,
    totals: totalsFor(lines),
  };
  if (plan.totals.flights < 1) {
    const reasons = [...new Set(lines.map((line) => line.skipReason).filter(Boolean))];
    return {
      ok: false,
      error:
        reasons.length > 0
          ? `Nothing can launch. ${reasons.join(" ")}`
          : "Nothing can launch.",
    };
  }
  return { ok: true, plan };
}

function tryLaunchLine(
  universe: UniverseState,
  player: PlayerState,
  origin: PlanetState,
  dest: PlanetState,
  ships: FleetShips,
  cargo: Resources,
  now: number,
  slotsLeft: { n: number },
): LogisticsLine {
  if (origin.id === dest.id) {
    return skipLine(origin, dest, "Origin and destination must be different colonies.");
  }
  if (cargoShipTotal(ships) < 1) {
    return skipLine(origin, dest, "No cargo ships docked at the origin.");
  }
  if (slotsLeft.n < 1) {
    return skipLine(origin, dest, "No free fleet slot.");
  }
  const cap = cargoCapacity(universe, player, ships, now);
  const loaded = cargoSum(cargo);
  if (loaded < 1) {
    return skipLine(origin, dest, "No resources to send.");
  }
  if (loaded > cap) {
    return skipLine(origin, dest, `Not enough cargo space (need ${loaded}, have ${cap}).`);
  }
  if (!canAfford(origin.resources, cargo)) {
    return skipLine(origin, dest, "Not enough resources to load.");
  }
  const ally = allianceBonusesForPlayer(universe, player.id, now);
  const fuel = fuelCostOneWay(origin.coords, dest.coords, ships, ally.fuelMult);
  const deutAfterCargo = Math.floor(origin.resources.deuterium) - cargo.deuterium;
  if (deutAfterCargo < fuel) {
    return skipLine(origin, dest, `Not enough deuterium for fuel (need ${fuel}).`);
  }
  const flightSeconds = estimateFlightSeconds(
    universe,
    player,
    origin,
    dest,
    ships,
    now,
  );
  slotsLeft.n -= 1;
  return {
    originPlanetId: origin.id,
    originName: origin.name,
    destPlanetId: dest.id,
    destName: dest.name,
    ships: {
      hauler: ships.hauler,
      fastCargo: ships.fastCargo,
      bulkCargo: ships.bulkCargo,
    },
    cargo,
    fuel,
    flightSeconds,
    arrivesAt: now + flightSeconds * 1000,
  };
}

function planGather(
  universe: UniverseState,
  player: PlayerState,
  opts: LogisticsPlanOpts,
  now: number,
): LogisticsPlanResult {
  const dest = ownedPlanet(universe, player, opts.destPlanetId);
  if (!opts.destPlanetId) {
    return { ok: false, error: "Choose a destination colony." };
  }
  if (!dest) {
    return { ok: false, error: "Cannot send to a colony you do not own." };
  }
  const sourceIds = [...new Set(opts.sourcePlanetIds ?? [])];
  if (sourceIds.length < 1) {
    return { ok: false, error: "Choose at least one source colony." };
  }
  const slots = fleetSlotState(universe, player, now);
  const slotsLeft = { n: Math.max(0, slots.cap - slots.used) };
  const lines: LogisticsLine[] = [];
  for (const sourceId of sourceIds) {
    const origin = ownedPlanet(universe, player, sourceId);
    if (!origin) {
      return { ok: false, error: "Cannot send from a colony you do not own." };
    }
    const ships = cargoHangar(origin);
    const ally = allianceBonusesForPlayer(universe, player.id, now);
    const fuelGuess =
      cargoShipTotal(ships) > 0
        ? fuelCostOneWay(origin.coords, dest.coords, ships, ally.fuelMult)
        : 0;
    const cap = cargoCapacity(universe, player, ships, now);
    const cargo = fillCargo(origin.resources, cap, fuelGuess);
    lines.push(
      tryLaunchLine(universe, player, origin, dest, ships, cargo, now, slotsLeft),
    );
  }
  return finishPlan("gather", lines);
}

function evenSplit(total: number, parts: number, index: number): number {
  if (parts < 1) return 0;
  const base = Math.floor(total / parts);
  const rem = total % parts;
  return base + (index < rem ? 1 : 0);
}

function cloneCargoHangar(hangar: FleetShips): FleetShips {
  const copy = emptyShips();
  for (const id of CARGO_SHIP_IDS) copy[id] = Math.max(0, Math.floor(hangar[id] ?? 0));
  return copy;
}

function evenCargo(
  startStock: Resources,
  shippableDeuterium: number,
  parts: number,
  index: number,
): Resources {
  return {
    metal: evenSplit(startStock.metal, parts, index),
    crystal: evenSplit(startStock.crystal, parts, index),
    deuterium: evenSplit(shippableDeuterium, parts, index),
  };
}

function fuelForShips(
  universe: UniverseState,
  player: PlayerState,
  origin: PlanetState,
  dest: PlanetState,
  ships: FleetShips,
  now: number,
): number {
  const ally = allianceBonusesForPlayer(universe, player.id, now);
  return fuelCostOneWay(origin.coords, dest.coords, ships, ally.fuelMult);
}

/** Fuel for the ships each even-split line would need, without mutating the real hangar. */
function estimateEvenSplitFuel(
  universe: UniverseState,
  player: PlayerState,
  origin: PlanetState,
  destPlanets: PlanetState[],
  hangar: FleetShips,
  startStock: Resources,
  shippableDeuterium: number,
  now: number,
): number {
  const sim = cloneCargoHangar(hangar);
  let total = 0;
  for (let i = 0; i < destPlanets.length; i++) {
    const cargo = evenCargo(startStock, shippableDeuterium, destPlanets.length, i);
    const need = cargoSum(cargo);
    if (need < 1) continue;
    const ships = pickShipsForCargo(sim, need, universe, player, now);
    if (!ships || cargoShipTotal(ships) < 1) continue;
    total += fuelForShips(universe, player, origin, destPlanets[i]!, ships, now);
  }
  return total;
}

/**
 * Reserve even-split fuel, then split only the deuterium that remains.
 * Bound pass uses the fuel for the unreserved cargo size. Iterate then
 * lowers the shippable deuterium until cargo plus fuel fits the stock.
 */
function shippableEvenSplitDeuterium(
  universe: UniverseState,
  player: PlayerState,
  origin: PlanetState,
  destPlanets: PlanetState[],
  hangar: FleetShips,
  startStock: Resources,
  now: number,
): number {
  const boundFuel = estimateEvenSplitFuel(
    universe,
    player,
    origin,
    destPlanets,
    hangar,
    startStock,
    startStock.deuterium,
    now,
  );
  let shippable = Math.max(0, startStock.deuterium - boundFuel);
  for (let i = 0; i < 8; i++) {
    const fuel = estimateEvenSplitFuel(
      universe,
      player,
      origin,
      destPlanets,
      hangar,
      startStock,
      shippable,
      now,
    );
    const next = Math.max(0, startStock.deuterium - fuel);
    if (next === shippable) return shippable;
    shippable = next;
  }
  const fuel = estimateEvenSplitFuel(
    universe,
    player,
    origin,
    destPlanets,
    hangar,
    startStock,
    shippable,
    now,
  );
  return Math.max(0, Math.min(shippable, startStock.deuterium - fuel));
}

function planSpread(
  universe: UniverseState,
  player: PlayerState,
  opts: LogisticsPlanOpts,
  now: number,
): LogisticsPlanResult {
  const origin = ownedPlanet(universe, player, opts.sourcePlanetId);
  if (!opts.sourcePlanetId) {
    return { ok: false, error: "Choose a source colony." };
  }
  if (!origin) {
    return { ok: false, error: "Cannot send from a colony you do not own." };
  }
  const destinations = opts.destinations ?? [];
  if (destinations.length < 1) {
    return { ok: false, error: "Choose at least one destination colony." };
  }
  const destPlanets: PlanetState[] = [];
  for (const dest of destinations) {
    const planet = ownedPlanet(universe, player, dest.planetId);
    if (!planet) {
      return { ok: false, error: "Cannot send to a colony you do not own." };
    }
    destPlanets.push(planet);
  }

  const hangar = cargoHangar(origin);
  const slots = fleetSlotState(universe, player, now);
  const slotsLeft = { n: Math.max(0, slots.cap - slots.used) };
  const startStock = {
    metal: Math.max(0, Math.floor(origin.resources.metal)),
    crystal: Math.max(0, Math.floor(origin.resources.crystal)),
    deuterium: Math.max(0, Math.floor(origin.resources.deuterium)),
  };
  const remainingStock = { ...startStock };
  const lines: LogisticsLine[] = [];
  const shippableDeuterium = opts.splitEvenly
    ? shippableEvenSplitDeuterium(
        universe,
        player,
        origin,
        destPlanets,
        hangar,
        startStock,
        now,
      )
    : startStock.deuterium;

  for (let i = 0; i < destPlanets.length; i++) {
    const dest = destPlanets[i]!;
    const spec = destinations[i]!;
    let cargo: Resources;
    if (opts.splitEvenly) {
      cargo = evenCargo(
        startStock,
        shippableDeuterium,
        destPlanets.length,
        i,
      );
    } else {
      cargo = floorCargo(spec);
    }
    const ships = pickShipsForCargo(
      hangar,
      cargoSum(cargo),
      universe,
      player,
      now,
    );
    if (!ships) {
      lines.push(skipLine(origin, dest, "Not enough cargo space."));
      continue;
    }
    const line = tryLaunchLine(
      universe,
      player,
      origin,
      dest,
      ships,
      cargo,
      now,
      slotsLeft,
    );
    if (!line.skipReason) {
      remainingStock.metal -= cargo.metal;
      remainingStock.crystal -= cargo.crystal;
      remainingStock.deuterium -= cargo.deuterium + line.fuel;
      origin.resources = { ...remainingStock };
    } else {
      for (const id of CARGO_SHIP_IDS) {
        hangar[id] = (hangar[id] ?? 0) + (ships[id] ?? 0);
      }
    }
    lines.push(line);
  }

  return finishPlan("spread", lines);
}

/** Build a gather or spread plan. Does not launch fleets or move resources. */
export function planFleetLogistics(
  universe: UniverseState,
  opts: LogisticsPlanOpts,
): LogisticsPlanResult {
  ensureUniverseShape(universe);
  const player = universe.players[opts.playerId];
  if (!player) return { ok: false, error: "Unknown player." };
  const now = opts.now ?? Date.now();
  if (opts.mode === "gather") return planGather(universe, player, opts, now);
  if (opts.mode === "spread") {
    const source = universe.planets[opts.sourcePlanetId ?? ""];
    const saved = source ? { ...source.resources } : null;
    try {
      return planSpread(universe, player, opts, now);
    } finally {
      if (source && saved) source.resources = saved;
    }
  }
  return { ok: false, error: "Choose gather or spread." };
}

/**
 * Recompute the plan and launch only when it still matches `planKey`.
 * A repeated confirm with a stale key launches nothing.
 */
export function launchFleetLogistics(
  universe: UniverseState,
  opts: LogisticsPlanOpts & { planKey?: string },
): LogisticsLaunchResult {
  const planned = planFleetLogistics(universe, opts);
  if (!planned.ok) return planned;
  if (!opts.planKey) {
    return { ok: false, error: "Preview the plan before confirming.", plan: planned.plan };
  }
  if (opts.planKey !== planned.plan.planKey) {
    return {
      ok: false,
      error: "The plan changed. Review the new preview before confirming.",
      plan: planned.plan,
      stale: true,
    };
  }

  const now = opts.now ?? Date.now();
  let launched = 0;
  let stoppedReason: string | undefined;
  for (let i = 0; i < planned.plan.lines.length; i++) {
    const line = planned.plan.lines[i]!;
    if (line.skipReason) continue;
    const ships = normalizeFleetShips(line.ships);
    if (fleetShipCount(ships) < 1) continue;
    const result = launchFleet(universe, {
      playerId: opts.playerId,
      mission: "transport",
      ships,
      cargo: line.cargo,
      targetPlanetId: line.destPlanetId,
      originPlanetId: line.originPlanetId,
      now: now + i,
    });
    if (!result.ok) {
      stoppedReason = result.error;
      break;
    }
    launched += 1;
  }

  if (launched < 1) {
    return {
      ok: false,
      error: stoppedReason ?? "Nothing launched.",
      plan: planned.plan,
    };
  }
  return { ok: true, launched, plan: planned.plan, stoppedReason };
}

export function cargoShipsOnPlanet(planet: PlanetState): number {
  return cargoShipTotal(planet.ships);
}

export function isCargoShipId(id: string): id is ShipId {
  return (CARGO_SHIP_IDS as readonly string[]).includes(id);
}
