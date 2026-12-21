import type { ActiveItemBuff } from "./types-core.js";
import { SHOP_PRICE_MULT } from "./catalog-officers.js";
import {
  SALVAGE_MINE_BONUS,
  SALVAGE_MODULE_DURATION_MS,
  SALVAGE_SHIPYARD_BONUS,
} from "./data/tuning.js";
import type {
  PlayerState,
  PlanetState,
  UniverseState,
} from "./types-view.js";
import { MINI_FIELDS_BONUS } from "./catalog.js";
import { fieldsCap } from "./formulas-build.js";

export type ShopItemCategory =
  | "fields_planet"
  | "fields_moon"
  | "buff_hull"
  | "buff_armor"
  | "buff_shield"
  | "fleet_slots"
  | "buff_mine"
  | "buff_shipyard";

export type ShopItemTier = "S" | "M" | "L";

export interface ShopItemDefinition {
  id: string;
  name: string;
  category: ShopItemCategory;
  tier: ShopItemTier;
  bonus: number; // e.g. 5, 10, 15 for fields or +5, +10, +15 for buffs (+5 = 0.05) or 1, 2, 4 slots
  baseUnitCost: number; // cost 'c' per unit of bonus for tier S in this family
  starshards: number; // calculated starshard cost
  description: string;
}

// Micah's pricing rule (approved):
// S tier cost = SHOP_PRICE_MULT * c * bonus_S
// M & L tier cost = SHOP_PRICE_MULT * round(0.95 * c * bonus_tier)
export function computeShopItemCost(
  baseUnitCost: number,
  tier: ShopItemTier,
  bonus: number,
): number {
  if (tier === "S") {
    return Math.round(baseUnitCost * bonus * SHOP_PRICE_MULT);
  }
  return Math.round(0.95 * baseUnitCost * bonus * SHOP_PRICE_MULT);
}

export function computeShopItemPerUnitCost(item: ShopItemDefinition): number {
  return item.starshards / item.bonus;
}

export const SHOP_ITEMS: Record<string, ShopItemDefinition> = {
  // Planet Field Expansion S/M/L
  item_planet_fields_s: {
    id: "item_planet_fields_s",
    name: "Planet Field Expansion S",
    category: "fields_planet",
    tier: "S",
    bonus: 5,
    baseUnitCost: 20,
    starshards: computeShopItemCost(20, "S", 5), // 200
    description: "Permanently adds +5 fields capacity to the target planet.",
  },
  item_planet_fields_m: {
    id: "item_planet_fields_m",
    name: "Planet Field Expansion M",
    category: "fields_planet",
    tier: "M",
    bonus: 10,
    baseUnitCost: 20,
    starshards: computeShopItemCost(20, "M", 10), // round(0.95 * 20 * 10) * 2 = 380
    description: "Permanently adds +10 fields capacity to the target planet.",
  },
  item_planet_fields_l: {
    id: "item_planet_fields_l",
    name: "Planet Field Expansion L",
    category: "fields_planet",
    tier: "L",
    bonus: 20,
    baseUnitCost: 20,
    starshards: computeShopItemCost(20, "L", 20), // round(0.95 * 20 * 20) * 2 = 760
    description: "Permanently adds +20 fields capacity to the target planet.",
  },

  // Moon Field Expansion S/M/L
  item_moon_fields_s: {
    id: "item_moon_fields_s",
    name: "Moon Field Expansion S",
    category: "fields_moon",
    tier: "S",
    bonus: 2,
    baseUnitCost: 40,
    starshards: computeShopItemCost(40, "S", 2), // 160
    description: "Permanently adds +2 fields capacity to the target moon.",
  },
  item_moon_fields_m: {
    id: "item_moon_fields_m",
    name: "Moon Field Expansion M",
    category: "fields_moon",
    tier: "M",
    bonus: 4,
    baseUnitCost: 40,
    starshards: computeShopItemCost(40, "M", 4), // round(0.95 * 40 * 4) * 2 = 304
    description: "Permanently adds +4 fields capacity to the target moon.",
  },
  item_moon_fields_l: {
    id: "item_moon_fields_l",
    name: "Moon Field Expansion L",
    category: "fields_moon",
    tier: "L",
    bonus: 8,
    baseUnitCost: 40,
    starshards: computeShopItemCost(40, "L", 8), // round(0.95 * 40 * 8) * 2 = 608
    description: "Permanently adds +8 fields capacity to the target moon.",
  },

  // 24h Hull Buff +5% / +10% / +15%
  item_buff_hull_s: {
    id: "item_buff_hull_s",
    name: "Hull Reinforced Armor S",
    category: "buff_hull",
    tier: "S",
    bonus: 5,
    baseUnitCost: 12,
    starshards: computeShopItemCost(12, "S", 5), // 120
    description: "Grants +5% Hull strength for 24 hours.",
  },
  item_buff_hull_m: {
    id: "item_buff_hull_m",
    name: "Hull Reinforced Armor M",
    category: "buff_hull",
    tier: "M",
    bonus: 10,
    baseUnitCost: 12,
    starshards: computeShopItemCost(12, "M", 10), // round(0.95 * 12 * 10) * 2 = 228
    description: "Grants +10% Hull strength for 24 hours.",
  },
  item_buff_hull_l: {
    id: "item_buff_hull_l",
    name: "Hull Reinforced Armor L",
    category: "buff_hull",
    tier: "L",
    bonus: 15,
    baseUnitCost: 12,
    starshards: computeShopItemCost(12, "L", 15), // round(0.95 * 12 * 15) * 2 = 342
    description: "Grants +15% Hull strength for 24 hours.",
  },

  // 24h Armor Buff +5% / +10% / +15%
  item_buff_armor_s: {
    id: "item_buff_armor_s",
    name: "Composite Armor Plating S",
    category: "buff_armor",
    tier: "S",
    bonus: 5,
    baseUnitCost: 12,
    starshards: computeShopItemCost(12, "S", 5), // 120
    description: "Grants +5% Armor protection for 24 hours.",
  },
  item_buff_armor_m: {
    id: "item_buff_armor_m",
    name: "Composite Armor Plating M",
    category: "buff_armor",
    tier: "M",
    bonus: 10,
    baseUnitCost: 12,
    starshards: computeShopItemCost(12, "M", 10), // round(0.95 * 12 * 10) * 2 = 228
    description: "Grants +10% Armor protection for 24 hours.",
  },
  item_buff_armor_l: {
    id: "item_buff_armor_l",
    name: "Composite Armor Plating L",
    category: "buff_armor",
    tier: "L",
    bonus: 15,
    baseUnitCost: 12,
    starshards: computeShopItemCost(12, "L", 15), // round(0.95 * 12 * 15) * 2 = 342
    description: "Grants +15% Armor protection for 24 hours.",
  },

  // 24h Shield Buff +5% / +10% / +15%
  item_buff_shield_s: {
    id: "item_buff_shield_s",
    name: "Deflector Shield Booster S",
    category: "buff_shield",
    tier: "S",
    bonus: 5,
    baseUnitCost: 12,
    starshards: computeShopItemCost(12, "S", 5), // 120
    description: "Grants +5% Shield capacity for 24 hours.",
  },
  item_buff_shield_m: {
    id: "item_buff_shield_m",
    name: "Deflector Shield Booster M",
    category: "buff_shield",
    tier: "M",
    bonus: 10,
    baseUnitCost: 12,
    starshards: computeShopItemCost(12, "M", 10), // round(0.95 * 12 * 10) * 2 = 228
    description: "Grants +10% Shield capacity for 24 hours.",
  },
  item_buff_shield_l: {
    id: "item_buff_shield_l",
    name: "Deflector Shield Booster L",
    category: "buff_shield",
    tier: "L",
    bonus: 15,
    baseUnitCost: 12,
    starshards: computeShopItemCost(12, "L", 15), // round(0.95 * 12 * 15) * 2 = 342
    description: "Grants +15% Shield capacity for 24 hours.",
  },

  // 24h Fleet Slots +1 / +2 / +4
  item_fleet_slots_s: {
    id: "item_fleet_slots_s",
    name: "Fleet Logistics License S",
    category: "fleet_slots",
    tier: "S",
    bonus: 1,
    baseUnitCost: 40,
    starshards: computeShopItemCost(40, "S", 1), // 80
    description: "Grants +1 extra fleet slot for 24 hours.",
  },
  item_fleet_slots_m: {
    id: "item_fleet_slots_m",
    name: "Fleet Logistics License M",
    category: "fleet_slots",
    tier: "M",
    bonus: 2,
    baseUnitCost: 40,
    starshards: computeShopItemCost(40, "M", 2), // round(0.95 * 40 * 2) * 2 = 152
    description: "Grants +2 extra fleet slots for 24 hours.",
  },
  item_fleet_slots_l: {
    id: "item_fleet_slots_l",
    name: "Fleet Logistics License L",
    category: "fleet_slots",
    tier: "L",
    bonus: 4,
    baseUnitCost: 40,
    starshards: computeShopItemCost(40, "L", 4), // round(0.95 * 40 * 4) * 2 = 304
    description: "Grants +4 extra fleet slots for 24 hours.",
  },
};

export interface BuyShopItemParams {
  playerId: string;
  itemId: string;
  targetPlanetId?: string;
  now?: number;
}

export interface BuyShopItemResult {
  ok: boolean;
  error?: string;
}

export type SalvageModuleKind = "mine" | "shipyard";

export interface GrantedSalvageModule {
  itemId: string;
  category: "buff_mine" | "buff_shipyard";
  bonus: number;
  expiresAt: number;
  extended: boolean;
  label: string;
}

/** One timed salvage buff. A live buff of the same category is extended, not stacked. */
export function grantSalvageModule(
  player: PlayerState,
  kind: SalvageModuleKind,
  now: number,
): GrantedSalvageModule {
  const mine = kind === "mine";
  const bonus = mine ? SALVAGE_MINE_BONUS : SALVAGE_SHIPYARD_BONUS;
  const category = mine ? "buff_mine" : "buff_shipyard";
  const itemId = mine ? "salvage_mine" : "salvage_shipyard";
  const label = mine ? `+${bonus}% mine output` : `+${bonus}% shipyard speed`;
  if (!player.itemBuffs) player.itemBuffs = [];
  player.itemBuffs = player.itemBuffs.filter((buff) => buff.expiresAt > now);
  const existing = player.itemBuffs.find((buff) => buff.category === category);
  if (existing) {
    existing.itemId = itemId;
    existing.bonus = bonus;
    existing.expiresAt = Math.max(existing.expiresAt, now) + SALVAGE_MODULE_DURATION_MS;
    return {
      itemId,
      category,
      bonus,
      expiresAt: existing.expiresAt,
      extended: true,
      label,
    };
  }
  const expiresAt = now + SALVAGE_MODULE_DURATION_MS;
  player.itemBuffs.push({ itemId, category, bonus, expiresAt });
  return { itemId, category, bonus, expiresAt, extended: false, label };
}

export function buyShopItem(
  universe: UniverseState,
  params: BuyShopItemParams,
): BuyShopItemResult {
  const now = params.now ?? Date.now();
  const player: PlayerState | undefined = universe.players[params.playerId];
  if (!player) {
    return { ok: false, error: "Player not found." };
  }

  const item = SHOP_ITEMS[params.itemId];
  if (!item) {
    return { ok: false, error: "Unknown shop item." };
  }

  const shards = player.starshards ?? 0;
  if (shards < item.starshards) {
    return { ok: false, error: "Insufficient starshards." };
  }

  // Handle target validation for planet/moon field items
  if (item.category === "fields_planet" || item.category === "fields_moon") {
    const targetPlanetId = params.targetPlanetId ?? player.activePlanetId;
    if (!targetPlanetId) {
      return { ok: false, error: "Target planet or moon required." };
    }
    const planet: PlanetState | undefined =
      universe.planets[targetPlanetId];
    if (!planet || planet.ownerPlayerId !== player.id) {
      return { ok: false, error: "Target planet/moon not owned by player." };
    }

    if (item.category === "fields_planet" && planet.kind === "moon") {
      return { ok: false, error: "Planet field items cannot be applied to moons." };
    }
    if (item.category === "fields_moon" && planet.kind !== "moon") {
      return { ok: false, error: "Moon field items can only be applied to moons." };
    }

    // Deduct starshards and raise fieldsCap
    player.starshards = shards - item.starshards;
    const miniBonus =
      planet.kind !== "moon" && planet.flags?.mini ? MINI_FIELDS_BONUS : 0;
    planet.fieldsCap = fieldsCap(planet) + item.bonus - miniBonus;
    return { ok: true };
  }

  // Timed items (24h buffs or fleet slots)
  if (!player.itemBuffs) {
    player.itemBuffs = [];
  }

  // Clean up expired item buffs first
  player.itemBuffs = player.itemBuffs.filter((b: ActiveItemBuff) => b.expiresAt > now);

  // Reject if an active buff in the same category is already active
  const existingActive = player.itemBuffs.find(
    (b: ActiveItemBuff) => b.category === item.category && b.expiresAt > now,
  );
  if (existingActive) {
    return {
      ok: false,
      error: `An active buff for ${item.category.replace("_", " ")} is already active.`,
    };
  }

  // Deduct starshards and add active item buff
  player.starshards = shards - item.starshards;
  const durationMs = 24 * 60 * 60 * 1000;
  const newBuff: ActiveItemBuff = {
    itemId: item.id,
    category: item.category,
    bonus: item.bonus,
    expiresAt: now + durationMs,
  };
  player.itemBuffs.push(newBuff);

  return { ok: true };
}
