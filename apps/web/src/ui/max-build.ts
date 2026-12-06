import {
  canAfford,
  defenseCost,
  scaleResourceCost,
  shipCost,
  type DefenseId,
  type Resources,
  type ShipId,
} from "@starhold/game";

/** Largest batch the ship and defense yards accept in one order. */
export const MAX_BUILD_COUNT = 999_999;

const RESOURCE_KEYS = ["metal", "crystal", "deuterium"] as const;

function floored(have: Resources): Resources {
  return {
    metal: Math.floor(have.metal),
    crystal: Math.floor(have.crystal),
    deuterium: Math.floor(have.deuterium),
  };
}

function rawUnit(kind: "ship" | "defense", id: string): Resources {
  if (kind === "ship") return shipCost(id as ShipId, 1);
  return defenseCost(id as DefenseId, 1);
}

/** Server batch price. Ships use the scaled total, not a rounded unit times n. */
export function serverBuildCost(
  kind: "ship" | "defense",
  id: string,
  count: number,
  shipCostMult = 1,
): Resources {
  if (kind === "defense") return defenseCost(id as DefenseId, count);
  return scaleResourceCost(shipCost(id as ShipId, count), shipCostMult);
}

function closedMax(base: number, mult: number, budget: number): number {
  if (!(base > 0)) return MAX_BUILD_COUNT;
  if (!(budget >= 0)) return 0;
  if (mult === 1) return Math.min(MAX_BUILD_COUNT, Math.floor(budget / base));
  const denom = base * mult;
  if (!(denom > 0)) return MAX_BUILD_COUNT;
  let n = Math.floor((budget + 1) / denom - 1e-9);
  if (!Number.isFinite(n)) n = 0;
  n = Math.max(0, Math.min(MAX_BUILD_COUNT, Math.floor(n)));
  const priced = (count: number) => Math.floor(base * count * mult);
  let guard = 0;
  while (n > 0 && priced(n) > budget && guard++ < 8) n -= 1;
  guard = 0;
  while (n < MAX_BUILD_COUNT && priced(n + 1) <= budget && guard++ < 8) n += 1;
  return n;
}

/**
 * Largest count in 1..999,999 that `canAfford` accepts for the server total.
 * Returns 0 when even one unit is out of reach. Zero-cost resources are ignored.
 */
export function maxAffordableBuildCount(opts: {
  kind: "ship" | "defense";
  id: string;
  have: Resources;
  shipCostMult?: number;
}): number {
  const mult = opts.kind === "ship" ? (opts.shipCostMult ?? 1) : 1;
  const have = floored(opts.have);
  const unit = rawUnit(opts.kind, opts.id);
  let n = MAX_BUILD_COUNT;
  for (const key of RESOURCE_KEYS) {
    if (!(unit[key] > 0)) continue;
    n = Math.min(n, closedMax(unit[key], mult, have[key]));
  }
  n = Math.max(0, Math.min(MAX_BUILD_COUNT, n));
  const ok = (count: number) =>
    count >= 1 &&
    count <= MAX_BUILD_COUNT &&
    canAfford(have, serverBuildCost(opts.kind, opts.id, count, mult));
  let guard = 0;
  while (n > 0 && !ok(n) && guard++ < 8) n -= 1;
  guard = 0;
  while (n < MAX_BUILD_COUNT && ok(n + 1) && guard++ < 8) n += 1;
  return n;
}

export type CargoResource = "metal" | "crystal" | "deuterium";

/** How much of one cargo resource still fits in the hold and the stock. */
export function cargoMaxAmount(opts: {
  resource: CargoResource;
  stock: number;
  otherHeld: number;
  capacity: number;
  /** Deuterium kept for launch fuel. Ignored for metal and crystal. */
  reserve: number;
}): number {
  const reserve = opts.resource === "deuterium" ? Math.max(0, opts.reserve) : 0;
  const avail = Math.max(0, Math.floor(opts.stock) - reserve);
  const room = Math.max(0, Math.floor(opts.capacity) - Math.max(0, Math.floor(opts.otherHeld)));
  return Math.max(0, Math.min(avail, room));
}

/** Metal, then crystal, then deuterium, stopping at capacity and the fuel reserve. */
export function fillCargoPlan(opts: {
  stock: Resources;
  capacity: number;
  reserve: number;
}): Resources {
  let left = Math.max(0, Math.floor(opts.capacity));
  const take = (stock: number, reserve: number) => {
    const n = Math.max(0, Math.min(left, Math.max(0, Math.floor(stock) - reserve)));
    left -= n;
    return n;
  };
  return {
    metal: take(opts.stock.metal, 0),
    crystal: take(opts.stock.crystal, 0),
    deuterium: take(opts.stock.deuterium, Math.max(0, opts.reserve)),
  };
}
