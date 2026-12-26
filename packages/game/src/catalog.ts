import type { BuildingId, DefenseId, ResearchId, ShipId } from "./types.js";
import { PIRATE_BASES_PER_GALAXY } from "./data/tuning.js";

export { BUILDINGS } from "./catalog-buildings.js";
export { SHIPS, DEFENSES } from "./catalog-units.js";
export { RESEARCH } from "./catalog-research.js";
export {
  RAPID_FIRE,
  rapidFireFactor,
  type CombatUnitId,
} from "./catalog-rapid-fire.js";
export {
  OFFICERS,
  OFFICER_ORDER,
  OFFICER_DURATION_MS,
  OFFICER_DURATION_OPTIONS_HOURS,
  SHOP_PRICE_MULT,
  officerDurationCost,
  officerRenewalCost,
  officerRenewalDurationMs,
} from "./catalog-officers.js";
export { SKILLS, SKILL_ORDER } from "./catalog-skills.js";
export {
  NEWBIE_BONUS_DURATION_MS,
  NEWBIE_DEFENSE_MULT,
  NEWBIE_PRODUCTION_MULT,
  isNewbieBonusActive,
  newbieBonusRemainingMs,
} from "./world-protection.js";
export {
  DAILY_LOGIN_METAL,
  DAILY_LOGIN_CRYSTAL,
  DAILY_LOGIN_DEUTERIUM,
  ENERGY_TECH_ENERGY_PER_LEVEL,
  FLAT_BONUS_LEVELS_PER_STEP,
  OFFICER_MAX_LEVEL,
  SKILL_MAX_LEVEL,
  STORAGE_CAP_BASE,
  STORAGE_CAP_MULT,
} from "./data/tuning.js";

/** Starshards earn (non-pirate; pirate amounts live next to PIRATE_* below). */
export const STARSHARDS_DAILY_LOGIN = 15;
export const STARSHARDS_HIGHSCORE_TOP3 = 50;
/** Expedition table: 5% chance of a Starshard find. */
export const EXPEDITION_STARSHARDS_CHANCE_PCT = 5;

/** Max simultaneous fire exchanges in a raid. */
export const MAX_COMBAT_ROUNDS = 8;

/** Share of defender stockpile eligible for loot on an attacker win. */
export const RAID_LOOT_SHARE_FLEETER = 0.75;
export const RAID_LOOT_SHARE_OTHER = 0.5;
export const RAID_LOOT_SHARE = RAID_LOOT_SHARE_OTHER;

/** Fraction of destroyed ship metal/crystal that becomes debris. */
export const DEBRIS_FROM_SHIPS = 0.6;

/** Fraction of permanently lost defense metal/crystal that becomes debris. */
export const DEBRIS_FROM_DEFENSES = 0.05;

/** Defenses restored after a battle. Miner defenders use the higher rate. */
export const DEFENSE_REBUILD_RATE = 0.7;
export const DEFENSE_REBUILD_MINER_RATE = 0.9;

/** Expedition pirate ambush: debris left at slot 16. */
export const EXPEDITION_AMBUSH_DEBRIS_RATE = 0.4;

/** Minimum one-way flight seconds after speed scaling. */
export const MIN_FLIGHT_SECONDS = 8;

/**
 * Legacy flat field budget (prototype). Prefer per-planet `fieldsCap`
 * from `rollPlanetFields` (universe contract v1).
 */
export const PLANET_FIELDS = 200;

/** Half-width of the per-slot field roll band (v1 tunable). */
export const FIELD_BAND = 15;

/** Hard floor after band roll (slots 1 and 15). */
export const FIELD_MIN = 250;

/** Center field budget by planet slot (1–15). Peak at slot 8. */
export const FIELD_CENTER_BY_SLOT: Readonly<Record<number, number>> = {
  1: 265,
  2: 290,
  3: 315,
  4: 335,
  5: 350,
  6: 362,
  7: 372,
  8: 385,
  9: 372,
  10: 362,
  11: 350,
  12: 335,
  13: 315,
  14: 290,
  15: 265,
};

/** Moon field budget: base free field + per Crater Hab (`lunarBase`) level. */
export const MOON_FIELDS_BASE = 1;
export const MOON_FIELDS_PER_LUNAR_BASE = 3;

/** Debris (metal+crystal) required for each percentage point of moon chance. */
export const MOON_DEBRIS_PER_PERCENT = 250_000;

/** Cap on moon-formation chance percent. */
export const MOON_CHANCE_CAP = 20;

/** Wall-clock TTL for espionage reports before prune. */
export const SPY_REPORT_TTL_MS = 20 * 60 * 1000;

export const BUILDING_ORDER: BuildingId[] = [
  "metalMine",
  "crystalMine",
  "deutSynth",
  "solarPlant",
  "metalStorage",
  "crystalStorage",
  "deutTank",
  "shipyard",
  "researchLab",
  "lunarBase",
  "sensorArray",
  "jumpGate",
  "chronoLathe",
  "mantleLoom",
  "rigFoundry",
  "riftSiphon",
  "echoVault",
  "anomalyForge",
  "driftBeacon",
  "salvageYard",
  "aiConclave",
];

/** Buildings shown / allowed on normal planets. */
export const PLANET_BUILDING_ORDER: BuildingId[] = [
  "metalMine",
  "crystalMine",
  "deutSynth",
  "solarPlant",
  "metalStorage",
  "crystalStorage",
  "deutTank",
  "shipyard",
  "researchLab",
  "rigFoundry",
  "mantleLoom",
  "chronoLathe",
  "salvageYard",
  "aiConclave",
];

/** Buildings shown / allowed on moons. */
export const MOON_BUILDING_ORDER: BuildingId[] = [
  "lunarBase",
  "sensorArray",
  "jumpGate",
  "solarPlant",
  "metalStorage",
  "crystalStorage",
  "deutTank",
  "shipyard",
  "salvageYard",
];

/**
 * Mini planets: normal planet buildings + four specials as extras.
 * Moon-only buildings remain blocked (see buildingAllowedOn).
 */
export const MINI_SPECIAL_BUILDINGS: BuildingId[] = [
  "riftSiphon",
  "echoVault",
  "anomalyForge",
  "driftBeacon",
];

/** Full upgrade list for minis = planet order + specials. */
export const MINI_BUILDING_ORDER: BuildingId[] = [
  ...PLANET_BUILDING_ORDER,
  ...MINI_SPECIAL_BUILDINGS,
];

export const SHIP_ORDER: ShipId[] = [
  "scout",
  "hauler",
  "fastCargo",
  "bulkCargo",
  "interceptor",
  "cruiser",
  "bomber",
  "probe",
  "recycler",
  "colonyShip",
  "helioBuoy",
  "keelSovereign",
  "rakeCorsair",
  "anvilDread",
  "wardbreaker",
  "vaultScout",
  "astrolabeWing",
  "spoilSkimmer",
  "lineDrummer",
  "veinAnchor",
  "gridStake",
  "foundationArk",
  "frontierBeacon",
  "voidforgeTitan",
  "worldEater",
  "swarmDrone",
  "swarmHarvester",
  "swarmMothership",
];

export const DEFENSE_ORDER: DefenseId[] = [
  "laserBattery",
  "shieldDome",
  "needleTurret",
  "prismLaser",
  "arcLattice",
  "pulseBastion",
  "gaussRail",
  "ionSheath",
  "plasmaSpire",
  "flakCurtain",
  "kineticFence",
  "emberMortar",
  "rippleArray",
  "haloProjector",
  "crownAegis",
  "siegeBlockade",
  "frostLance",
  "voidWard",
];

export const RESEARCH_ORDER: ResearchId[] = [
  "energyTech",
  "combustionDrive",
  "weaponsTech",
  "armourTech",
  "shieldingTech",
  "espionageTech",
  "astrophysics",
  "computerTech",
  "queueLogistics",
  "swarmHold",
  "gravityWell",
  "metallurgistTech",
  "crystalizerTech",
  "deutSynthesisTech",
  "researchNetwork",
  "cargoHoldTech",
  "fleetSpeedTech",
];

import { SHIPS, DEFENSES } from "./catalog-units.js";

function shipCombatStrength(id: ShipId): number {
  const def = SHIPS[id];
  return (def?.attack ?? 0) + (def?.shield ?? 0) + (def?.hull ?? 0);
}

function defenseCombatStrength(id: DefenseId): number {
  const def = DEFENSES[id];
  return (def?.attack ?? 0) + (def?.shield ?? 0) + (def?.hull ?? 0);
}

function shipTotalCost(id: ShipId): number {
  const c = SHIPS[id]?.cost;
  return (c?.metal ?? 0) + (c?.crystal ?? 0) + (c?.deuterium ?? 0);
}

function defenseTotalCost(id: DefenseId): number {
  const c = DEFENSES[id]?.cost;
  return (c?.metal ?? 0) + (c?.crystal ?? 0) + (c?.deuterium ?? 0);
}

const SHIP_ORDER_INDEX = new Map(SHIP_ORDER.map((id, index) => [id, index]));
const DEFENSE_ORDER_INDEX = new Map(
  DEFENSE_ORDER.map((id, index) => [id, index]),
);

function compareShipsWeakestFirst(a: ShipId, b: ShipId): number {
  const diff = shipCombatStrength(a) - shipCombatStrength(b);
  if (diff !== 0) return diff;
  const costDiff = shipTotalCost(a) - shipTotalCost(b);
  if (costDiff !== 0) return costDiff;
  return (SHIP_ORDER_INDEX.get(a) ?? 0) - (SHIP_ORDER_INDEX.get(b) ?? 0);
}

function compareDefensesWeakestFirst(a: DefenseId, b: DefenseId): number {
  const diff = defenseCombatStrength(a) - defenseCombatStrength(b);
  if (diff !== 0) return diff;
  const costDiff = defenseTotalCost(a) - defenseTotalCost(b);
  if (costDiff !== 0) return costDiff;
  return (DEFENSE_ORDER_INDEX.get(a) ?? 0) - (DEFENSE_ORDER_INDEX.get(b) ?? 0);
}

export const WEAKEST_FIRST_SHIPS: ShipId[] = [...SHIP_ORDER].sort(
  compareShipsWeakestFirst,
);

export const WEAKEST_FIRST_DEFENSES: DefenseId[] = [...DEFENSE_ORDER].sort(
  compareDefensesWeakestFirst,
);

/** Hard cap per queue kind (Round 2 contract v1). */
export const QUEUE_HARD_CAP = 8;

/** Base queue lengths before Yard Logistics / officers / skills. */
export const QUEUE_BASE_LENGTH = {
  building: 2,
  ship: 2,
  defense: 2,
  research: 1,
} as const;


/** Round 2 combat/economy constants — defined in `data/tuning.ts` (lane c). */
export {
  SWARM_CAPACITY_BASE,
  SWARM_HOLD_BONUS_PER_LEVEL,
  SWARM_CAPACITY_HARD_CAP,
  CHRONO_LATHE_TIME_BASE,
  CHRONO_LATHE_SHIPYARD_REQ,
  CHRONO_LATHE_RIG_FOUNDRY_REQ,
  AI_CONCLAVE_NANO_REQ,
  AI_CONCLAVE_MANUFACTURE_REQ,
  AI_CONCLAVE_TIME_PER_LEVEL,
  AI_CONCLAVE_TIME_CAP,
  AI_CONCLAVE_COST_PER_LEVEL,
  AI_CONCLAVE_COST_CAP,
  RIG_FOUNDRY_TIME_PER_LEVEL,
  RIG_FOUNDRY_TIME_FLOOR,
  RIG_FOUNDRY_SHIPYARD_REQ,
  MANTLE_LOOM_FIELDS_PER_LEVEL,
  MANTLE_LOOM_FIELDS_USED,
  MANTLE_LOOM_SOLAR_REQ,
  MANTLE_LOOM_LAB_REQ,
  SLOT_TEMPERATURE_K,
  SOLAR_TEMP_BASELINE_K,
  CLASS_CHANGE_BASE_COST,
  CLASS_CHANGE_COST_PER_PRIOR,
  CLASS_CHANGE_COOLDOWN_MS,
  PLAYER_CLASS_ORDER,
  PLAYER_CLASS_BONUSES,
  ALLIANCE_CLASS_ORDER,
  ALLIANCE_CLASS_BONUSES,
  JUMP_GATE_BASE_COOLDOWN_MS,
  VAULT_SCOUT_YIELD_PER,
  VAULT_SCOUT_YIELD_CAP,
  ASTROLABE_RESEARCH_TIME,
  SPOIL_SKIMMER_DEBRIS_FRAC,
  LINE_DRUMMER_SPEED_PER,
  LINE_DRUMMER_SPEED_CAP,
  VEIN_ANCHOR_MINE_PER,
  VEIN_ANCHOR_MINE_CAP,
  GRID_STAKE_ENERGY_PER,
  GRID_STAKE_ENERGY_CAP,
  FRONTIER_BEACON_JUMP_CD,
  SEASON_COMBAT_WIN,
  SEASON_COMBAT_PVE_WIN,
  SEASON_ECONOMY_SPEND_DIV,
  SEASON_LEADERBOARD_TOP,
  SEASON_REWARD_TOP_N,
  FOUNDATION_ARK_BOOTSTRAP,
  CARGO_HOLD_BONUS_PER_LEVEL,
  FLEET_SPEED_BONUS_PER_LEVEL,
  FLEET_FUEL_COST_MULT,
  SWARM_NUMBERS_THRESHOLD,
  SWARM_NUMBERS_BONUS_PER,
  SWARM_NUMBERS_BONUS_CAP_COUNT,
  SWARM_INTERCEPT_FRACTION,
  SWARM_INTERCEPT_SPLIT,
  SWARM_KAMIKAZE_HULL_FRAC,
  SWARM_KAMIKAZE_SHIELD_DMG,
  SWARM_KAMIKAZE_HULL_DMG,
  OCCUPATION_DURATION_MS,
  OCCUPATION_OCCUPIER_SHARE,
  OCCUPATION_OWNER_SHARE,
  MINI_WORLD_EATER_MIN,
  MINI_SLOT_MIN,
  MINI_SLOT_MAX,
  MINI_SYSTEMS_PER,
  MINI_FIELDS_MIN,
  MINI_FIELDS_MAX,
  MINI_FIELDS_BONUS,
  MINI_RICH_MINE_MULT,
  MINI_DESTROY_RESOURCE_MULT,
  MINI_DESTROY_DEBRIS_FRAC,
  MINI_GALAXY_VISIBLE_AFTER_MS,
  MINI_DRIFT_INTERVAL_MS,
  MINI_DRIFT_SYSTEM_STEP,
  MINI_FOUND_HOLD_MS,
  MINI_IRONWATER_SYSTEMS_PER,
  MINI_FORTRESS_SYSTEMS_PER,
  MINI_RELIC_SYSTEMS_PER,
  MINI_IRONWATER_DEUT_MULT,
  MINI_FORTRESS_RELOCATE_GALAXY_RANGE,
  MINI_FORTRESS_RELOCATE_ACCURACY,
  MINI_FORTRESS_RELOCATE_DEUT_BASE,
  MINI_FORTRESS_RELOCATE_DEUT_PER_GALAXY,
  MINI_FORTRESS_RELOCATE_DEUT_PER_SYSTEM,
  MINI_FORTRESS_RELOCATE_SYSTEMS,
  MINI_FORTRESS_SHIELD_MULT,
  MINI_FORTRESS_ATTACK_MULT,
  MINI_FORTRESS_ARMOR_MULT,
  MINI_RELIC_RESEARCH_TIME,
  MINI_RELIC_EXPEDITION_FIND,
  MINI_RELIC_PIRATE_WEIGHT,
  RIFT_SIPHON_MINE_PER,
  ECHO_VAULT_STORAGE_PER,
  ANOMALY_FORGE_SHIP_TIME_PER,
  PIRATE_MAX_LEVEL,
  PIRATE_LEVEL_CAP,
  PIRATE_TIER_CAP,
  PIRATE_LEVEL_GROWTH_INTERVAL_MS,
  PIRATE_GROWTH_INTERVAL_MS,
  PIRATE_SAME_TARGET_COOLDOWN_MS,
  PIRATE_RAID_PERIOD_MS,
  PIRATE_FATIGUE_WINDOW_MS,
  PIRATE_FATIGUE_FIRST_HITS,
  PIRATE_FATIGUE_EXTRA_HITS,
  PIRATE_FATIGUE_MULT,
  PIRATE_VS_PIRATE_RAID_PERIOD_MULT,
  NPC_RAID_PERIOD_MS,
  PIRATE_RAID_INTERVAL_MIN_MS,
  PIRATE_RAID_INTERVAL_MAX_MS,
  PIRATE_FREE_SPAWN_INTERVAL_MS,
  PIRATE_FREE_SHIP_BASE,
  PIRATE_FREE_SHIP_PER_LEVEL,
  PIRATE_FREE_SPAWN_BASE,
  PIRATE_FREE_SPAWN_PER_LEVEL,
  PIRATE_FREE_DEFENSE_BASE,
  PIRATE_FREE_DEFENSE_PER_LEVEL,
  PIRATE_LEVEL_DEFENSE_BASE,
  PIRATE_LEVEL_DEFENSE_PER_LEVEL,
  PIRATE_FREE_SHIP_COMPOSITION,
  PIRATE_FREE_DEFENSE_COMPOSITION,
  PIRATE_LEVEL_DEFENSE_COMPOSITION,
  PIRATE_SPLIT_LEVEL,
  PIRATE_SPLIT_CHILD_COUNT,
  PIRATE_SPLIT_CHILD_LEVEL,
  PIRATE_SPLIT_NEARBY_SYSTEM_RADIUS,
  PIRATE_EXCLUDED_SHIP_IDS,
  PIRATE_RESPAWN_DELAY_MIN_MS,
  PIRATE_RESPAWN_DELAY_MAX_MS,
  PIRATE_DESTROY_STARSHARDS_BASE,
  PIRATE_DESTROY_STARSHARDS_PER_TIER,
  PIRATE_DEFENSE_WIN_STARSHARDS,
  PIRATE_STARSHARD_REWARD_MULT,
  ALIEN_STARSHARD_REWARD_MULT,
  EXPEDITION_STARSHARD_REWARD_MULT,
  PIRATE_RAID_POWER_FACTOR,
  PIRATE_RAID_POWER_FLOOR,
  NPC_RAID_CATCHUP_MAX,
  NPC_AI_BATCH_SIZE,
  WORKERS_TICK_RAID_BUDGET,
  WORKERS_TICK_LEVELUP_BUDGET,
  WORKERS_TICK_FLEET_BUDGET,
  WORKERS_TICK_DRIFT_BUDGET,
  WORKERS_TICK_SEED_SYSTEMS,
  WORKERS_TICK_SEED_MINIS,
  WORKERS_TICK_SEED_PIRATES,
  WORKERS_SEED_SLICE_MS,
  POLL_INTERVAL_MS,
  POLL_INTERVAL_QUIET_MS,
  POLL_DUE_SOON_MS,
  SEED_RETRY_MS,
  HIGHSCORE_CACHE_MS,
  MESSAGE_RETENTION_MS,
  RETENTION_BATCH,
  NPC_JOB_LEVELUP_BUDGET,
  NPC_JOB_FLEET_BUDGET,
  ALIEN_INITIAL_BASE_COUNT,
  ALIEN_EXPEDITION_FIND_CHANCE,
  ALIEN_SETTLE_SLOT,
  ALIEN_BUILDUP_MS,
  ALIEN_MAX_LEVEL,
  ALIEN_SPLIT_LEVEL,
  ALIEN_SPLIT_CHILD_COUNT,
  ALIEN_SPLIT_CHILD_LEVEL,
  ALIEN_SPLIT_NEARBY_SYSTEM_RADIUS,
  ALIEN_RAID_PERIOD_MS,
  ALIEN_VS_ALIEN_RAID_PERIOD_MULT,
  ALIEN_FREE_SPAWN_INTERVAL_MS,
  ALIEN_STRENGTH_MULT,
  ALIEN_FREE_SHIP_BASE,
  ALIEN_FREE_SHIP_PER_LEVEL,
  ALIEN_FREE_DEFENSE_BASE,
  ALIEN_FREE_DEFENSE_PER_LEVEL,
  ALIEN_LEVEL_DEFENSE_BASE,
  ALIEN_LEVEL_DEFENSE_PER_LEVEL,
  ALIEN_MAX_BASE_COUNT,
  ALIEN_TECH_ABOVE_TOP_PLAYER,
  ALIEN_EXCLUDED_SHIP_IDS,
  ALIEN_FREE_SHIP_COMPOSITION,
  ALIEN_FREE_DEFENSE_COMPOSITION,
  ALIEN_LEVEL_DEFENSE_COMPOSITION,
  ALIEN_FIND_CHANCE_DENOM,
  ALIEN_MAX_LIVING,
  ALIEN_SHIP_MULT,
  ALIEN_DEFENSE_MULT,
  ALIEN_FREE_SPAWN_MULT,
  ALIEN_TECH_TOP_PLUS,
  ALIEN_LEVEL_CAP,
  ALLIANCE_TAG_MIN,
  ALLIANCE_TAG_MAX,
  ALLIANCE_NAME_MIN,
  ALLIANCE_NAME_MAX,
  ALLIANCE_MAX_MEMBERS,
  ALLIANCE_MAX_OFFICERS,
  ALLIANCE_CREATE_MIN_POINTS,
  ALLIANCE_PENDING_REQUEST_CAP,
  ALLIANCE_RELATION_CAP,
  ALLIANCE_RANK_CAP,
  HIGHSCORE_CATEGORY_CAP,
  ALLIANCE_JOIN_MODE_DEFAULT,
  ALLIANCE_RECRUITMENT_BLURB_MAX,
  ALLIANCE_APPLICATION_NOTE_MAX,
  ALLIANCE_RESEARCH,
  ALLIANCE_RESEARCH_BASE_COST,
  ALLIANCE_RESEARCH_COST_GROWTH,
  ALLIANCE_RESEARCH_ORDER,
  ALLIANCE_DONATION_LOG_CAP,
  ALLIANCE_DONATE_TENURE_MS,
  ALLIANCE_DONATE_ATTACK_LOCK_MS,
  WAR_DURATION_MS,
  WAR_TIE_MARGIN,
  WAR_MAX_ALLIANCES_PER_SIDE,
  WAR_JOIN_REQUEST_TTL_MS,
  WAR_CAPITAL_DRIFT_INTERVAL_MS,
  WAR_CAPITAL_LOSS_MULT,
  WAR_CAPITAL_FRIENDLY_SPEED_MULT,
  WAR_SPOILS_SHARE,
  WAR_DECLARE_COOLDOWN_MS,
  WAR_LOSER_IMMUNITY_MS,
  WAR_POST_TRUCE_MS,
  WAR_MEMBERSHIP_LOCK_AFTER_MS,
  WAR_DEFEAT_PENALTY_MS,
  WAR_DEFEAT_RESEARCH_FACTOR,
  WAR_PAST_WARS_CAP,
  WAR_HALL_LIMIT,
  WAR_HALL_MIN_BATTLES,
  NEWBIE_PROTECTION_POINTS,
  PIRATE_FAIRNESS_POINTS_MAX,
  PIRATE_FAIRNESS_PENALTY_PER_RAID,
  PIRATE_RAID_DETERRENCE_STEP_UNITS,
  PIRATE_RAID_DETERRENCE_PENALTY,
  ALIEN_RAID_DETERRENCE_STEP_UNITS,
  ALIEN_RAID_DETERRENCE_PENALTY,
  NPC_RAID_DETERRENCE_FLOOR,
  ACS_MAX_FLEETS,
  ACS_JOIN_WINDOW_MS,
  ACS_HOLD_MAX_MS,
  ACS_MIN_FLEETS_TO_RESOLVE,
  ACS_GROUP_PRUNE_MS,
  EVENT_LOG_MAX,
  EVENT_LOG_MINI_NEARBY_SYSTEM_RADIUS,
  EVENT_LOG_UNREAD_BADGE,
  ALLIANCE_CHAT_MAX_MESSAGES,
  ALLIANCE_CHAT_RETURN_MAX,
  ALLIANCE_CHAT_MAX_CHARS,
  ALLIANCE_CHAT_RATE_PER_MIN,
  COMMANDER_MAIL_MAX_CHARS,
  COMMANDER_MAIL_MAX_PER_RECIPIENT,
  COMMANDER_MAIL_RATE_PER_MIN,
  ALLIANCE_MAIL_MAX_CHARS,
  ALLIANCE_MAIL_MAX_PER_ALLIANCE,
  ALLIANCE_MAIL_RATE_PER_MIN,
  ALLIANCE_INTEL_MAX_REPORTS,
  ALLIANCE_MARKERS_MAX,
  ALLIANCE_MARKER_TTL_MS,
  ALLIANCE_MARKER_NOTE_MAX,
  PLAYER_ACTIVITY_STAMP_MS,
  PLAYER_INACTIVE_MS,
  PLAYER_LONG_INACTIVE_MS,
  FLEET_SAVE_MIN_LEAD_MS,
} from "./data/tuning.js";

export const STARTING_RESOURCES = {
  metal: 500,
  crystal: 500,
  /** Enough for a few early fleet launches before Deut Still comes online. */
  deuterium: 100,
} as const;

/**
 * Temporary playtest tuning: multiplies mine income only (not build/fleet timers).
 * Remove or set to 1 when session economy no longer needs the boost.
 */
export const PRODUCTION_MULT = 4;

/** Base hourly rates at level 1 before energy factor (invented curve). */
export const MINE_BASE_PER_HOUR = {
  metal: 30,
  crystal: 20,
  deuterium: 10,
} as const;

export const MINE_GROWTH = 1.1;

/** Map bounds (universe contract v1): 10×399×15 + deep space. */
export const MAP_GALAXIES = 10;
/**
 * Living pirate cap. One source of truth: `PIRATE_BASES_PER_GALAXY` times the
 * live galaxy count. The flat 200 cap is retired. The seasonal boss may exceed
 * this by one base until the post-spawn cull.
 */
export { PIRATE_BASES_PER_GALAXY };
export const PIRATE_TARGET_BASE_COUNT = PIRATE_BASES_PER_GALAXY * MAP_GALAXIES;
/**
 * Raid-only slices of the Workers npc job (every other 10 minutes). One raid
 * per 180 minutes is about 1/18 of the living cap, plus slack. A slice can
 * leave a remainder; `aiRaidCatchUpCursor` resumes it. Page-load raid budget
 * stays `WORKERS_TICK_RAID_BUDGET`.
 */
export const NPC_JOB_RAID_BUDGET = Math.ceil(PIRATE_TARGET_BASE_COUNT / 18) + 6;
export const MAP_SYSTEMS = 399;
export const MAP_SLOTS = 15;

/** Deep-space / expedition slot — not colonizable. */
export const DEEP_SPACE_SLOT = 16;
export const EXPEDITION_SLOT = DEEP_SPACE_SLOT;

/**
 * KV / UniverseState schema version.
 * Prototype blobs without this field are treated as `1`.
 * Contract map resize (1×9×8 → 10×399×15) requires reset at `2`.
 * Round 2 (queues / levels / ships / mini / pirates) bumps to `3` via
 * additive migrator — no map reset.
 * Round 3 (classes / catalog / temp) bumps to `4` via additive migrator.
 * Pirates+Aliens redesign bumps to `5` via additive migrator (top-up pirates, alienBases).
 */
export const UNIVERSE_SCHEMA_VERSION = 5;

/** Homeworld join: prefer mid slots, then fall outward. */
export const HOME_SLOT_PREFERENCE: readonly number[] = [
  4, 5, 6, 7, 8, 9, 10, 11, 12, 3, 13, 2, 14, 1, 15,
];

/** Asteroids per system roll weights (v1): 0 / 1 / 2. */
export const ASTEROID_COUNT_WEIGHTS = [
  { count: 0, weight: 70 },
  { count: 1, weight: 25 },
  { count: 2, weight: 5 },
] as const;

/** Harvest cycles before an asteroid field despawns. */
export const ASTEROID_RICHNESS = 3;

/**
 * Position production multipliers by slot (slot 8 = 1.0× on all axes).
 * Applied after mine level / energy factor / PRODUCTION_MULT.
 */
export const SLOT_PRODUCTION_MULT: Readonly<
  Record<
    number,
    {
      metal: number;
      crystal: number;
      deuterium: number;
      energy: number;
    }
  >
> = {
  1: { metal: 1.0, crystal: 1.3, deuterium: 0.7, energy: 1.3 },
  2: { metal: 1.0, crystal: 1.25, deuterium: 0.75, energy: 1.25 },
  3: { metal: 1.0, crystal: 1.2, deuterium: 0.8, energy: 1.2 },
  4: { metal: 1.0, crystal: 1.15, deuterium: 0.85, energy: 1.15 },
  5: { metal: 1.0, crystal: 1.1, deuterium: 0.9, energy: 1.1 },
  6: { metal: 1.0, crystal: 1.05, deuterium: 0.95, energy: 1.05 },
  7: { metal: 1.0, crystal: 1.02, deuterium: 0.98, energy: 1.02 },
  8: { metal: 1.0, crystal: 1.0, deuterium: 1.0, energy: 1.0 },
  9: { metal: 1.0, crystal: 0.98, deuterium: 1.02, energy: 0.98 },
  10: { metal: 1.0, crystal: 0.95, deuterium: 1.05, energy: 0.95 },
  11: { metal: 1.0, crystal: 0.9, deuterium: 1.1, energy: 0.9 },
  12: { metal: 1.0, crystal: 0.85, deuterium: 1.15, energy: 0.85 },
  13: { metal: 1.0, crystal: 0.8, deuterium: 1.2, energy: 0.8 },
  14: { metal: 1.0, crystal: 0.75, deuterium: 1.25, energy: 0.75 },
  15: { metal: 1.0, crystal: 0.7, deuterium: 1.3, energy: 0.7 },
};

/* Pirate / alien balance constants live in data/tuning.ts and are re-exported above. */
