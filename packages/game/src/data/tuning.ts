import type {
  BuildingDef,
  BuildingId,
  DefenseDef,
  DefenseId,
  GoalCadence,
  OnboardingNavPage,
  PlayerClassId,
  AllianceClassId,
  AllianceResearchId,
  ResearchDef,
  ResearchId,
  SeasonAchievementMetric,
  ShipDef,
  ShipId,
} from "../types.js";

/** Flat hourly income for each owned planet body, independent of all multipliers. */
export const BASE_INCOME_PER_HOUR = {
  metal: 500,
  crystal: 250,
  deuterium: 100,
} as const;

/**
 * Resource merchant. These weights are equal value:
 * 3 metal = 2 crystal = 1 deuterium.
 * The fee is a percent of the converted output, taken before delivery.
 */
export const RESOURCE_MERCHANT_VALUE = {
  metal: 3,
  crystal: 2,
  deuterium: 1,
} as const;

export const RESOURCE_MERCHANT_FEE_PERCENT = 10;

/**
 * Lane-c balance / content tuning — single source for ship, defense,
 * building, and research numbers (plus Round 2 combat/economy constants).
 *
 * Catalog modules re-export these tables. Prefer editing here when changing
 * balance; follow-up can migrate remaining economy constants from catalog.ts.
 */

/** Daily commander-rank points kept on the highscore board. Older days drop. */
export const HIGHSCORE_RANK_HISTORY_DAYS = 7;

/**
 * New commanders join the lowest galaxy whose colonized-planet count is
 * still below this. Colonized = owned non-moon, non-mini planet.
 */
export const HOME_GALAXY_FILL_TARGET = 500;
/** Rejection-sampling tries before a deterministic scan of the chosen galaxy. */
export const HOME_PLACEMENT_RANDOM_TRIES = 32;

export const SHIPS: Record<ShipId, ShipDef> = {
  scout: {
    id: "scout",
    name: "Recon Drone",
    description: "Fast recon hull. Light guns, tiny cargo.",
    cost: { metal: 220, crystal: 80, deuterium: 0 },
    buildSeconds: 15,
    shipyardLevel: 1,
    cargo: 50,
    attack: 8,
    weapons: { projectile: 1 },
    shield: 4,
    armor: 8,
    hull: 20,
    speed: 12_000,
    fuelPerDistance: 0.2,
  },
  hauler: {
    id: "hauler",
    name: "Mining Freighter",
    description: "Bulk cargo for loot and transport runs.",
    cost: { metal: 480, crystal: 480, deuterium: 0 },
    buildSeconds: 25,
    shipyardLevel: 2,
    cargo: 5000,
    attack: 4,
    weapons: { projectile: 1 },
    shield: 10,
    armor: 24,
    hull: 60,
    speed: 6_000,
    fuelPerDistance: 0.8,
  },
  fastCargo: {
    id: "fastCargo",
    name: "Light Transport",
    description: "Fast light freighter with a weak combat profile.",
    cost: { metal: 900, crystal: 900, deuterium: 0 },
    buildSeconds: 45,
    shipyardLevel: 3,
    cargo: 10_000,
    attack: 3,
    weapons: { projectile: 1 },
    shield: 8,
    armor: 20,
    hull: 50,
    speed: 9_000,
    fuelPerDistance: 0.8,
  },
  bulkCargo: {
    id: "bulkCargo",
    name: "Heavy Transport",
    description: "Slow heavy freighter built around a reinforced hull.",
    cost: { metal: 1_800, crystal: 1_200, deuterium: 0 },
    buildSeconds: 90,
    shipyardLevel: 4,
    cargo: 50_000,
    attack: 4,
    weapons: { projectile: 1 },
    shield: 16,
    armor: 48,
    hull: 120,
    speed: 4_000,
    fuelPerDistance: 1.5,
  },
  interceptor: {
    id: "interceptor",
    name: "Strike Fighter",
    description: "Light combat hull — main raid striker.",
    cost: { metal: 900, crystal: 250, deuterium: 0 },
    buildSeconds: 40,
    shipyardLevel: 3,
    cargo: 100,
    attack: 40,
    weapons: { laser: 0.6, projectile: 0.4 },
    shield: 16,
    armor: 20,
    hull: 50,
    speed: 9_000,
    fuelPerDistance: 0.5,
  },
  cruiser: {
    id: "cruiser",
    name: "Guided-Missile Cruiser",
    description: "Mid-weight combat hull — tougher line ship for contested raids.",
    cost: { metal: 2400, crystal: 1000, deuterium: 200 },
    buildSeconds: 70,
    shipyardLevel: 4,
    cargo: 400,
    attack: 90,
    weapons: { laser: 0.6, ion: 0.4 },
    shield: 50,
    armor: 72,
    hull: 180,
    speed: 5_000,
    fuelPerDistance: 1.5,
  },
  bomber: {
    id: "bomber",
    name: "Stealth Bomber",
    description: "Heavy gunship — high attack, slow cruise, deut-hungry.",
    cost: { metal: 3200, crystal: 1800, deuterium: 400 },
    buildSeconds: 95,
    shipyardLevel: 5,
    cargo: 80,
    attack: 160,
    weapons: { projectile: 0.5, ion: 0.5 },
    shield: 20,
    armor: 36,
    hull: 90,
    speed: 3_500,
    fuelPerDistance: 2.0,
  },
  probe: {
    id: "probe",
    name: "Spy Satellite",
    description: "Disposable sensor drone for espionage missions.",
    cost: { metal: 0, crystal: 100, deuterium: 0 },
    buildSeconds: 8,
    shipyardLevel: 1,
    cargo: 5,
    attack: 0,
    weapons: { projectile: 1 },
    shield: 0,
    armor: 2,
    hull: 5,
    speed: 100_000,
    fuelPerDistance: 0.05,
  },
  recycler: {
    id: "recycler",
    name: "Recovery Vessel",
    description: "Harvests metal and crystal from debris fields.",
    cost: { metal: 400, crystal: 200, deuterium: 100 },
    buildSeconds: 30,
    shipyardLevel: 2,
    cargo: 20_000,
    attack: 2,
    weapons: { projectile: 1 },
    shield: 8,
    armor: 16,
    hull: 40,
    speed: 4_000,
    fuelPerDistance: 1.0,
  },
  colonyShip: {
    id: "colonyShip",
    name: "Colonizer",
    description: "Found a new colony on an empty planet slot. Consumed on landing.",
    cost: { metal: 800, crystal: 800, deuterium: 200 },
    buildSeconds: 50,
    shipyardLevel: 2,
    cargo: 500,
    attack: 0,
    weapons: { projectile: 1 },
    shield: 20,
    armor: 40,
    hull: 100,
    speed: 3_000,
    fuelPerDistance: 1.2,
  },
  voidforgeTitan: {
    id: "voidforgeTitan",
    name: "Dreadnought",
    description:
      "3rd-largest hull — a bit faster than World Eater; very high attack and armor, low shields, large cargo. Can destroy moons.",
    cost: { metal: 1_500_000, crystal: 1_200_000, deuterium: 400_000 },
    buildSeconds: 90_000,
    shipyardLevel: 11,
    cargo: 1_000_000,
    attack: 200_000,
    weapons: { gravitational: 0.35, plasma: 0.3, ion: 0.2, laser: 0.1, projectile: 0.05 },
    shield: 50_000,
    armor: 400_000,
    hull: 1_000_000,
    speed: 100,
    fuelPerDistance: 5,
    researchReq: {
      weaponsTech: 10,
      shieldingTech: 10,
      armourTech: 10,
      gravityWell: 1,
    },
  },
  worldEater: {
    id: "worldEater",
    name: "World Eater",
    description:
      "Slowest siege hull — strongest across the board. Destroys mini planets. No cargo; cannot collect debris.",
    cost: { metal: 8_000_000, crystal: 6_500_000, deuterium: 2_500_000 },
    buildSeconds: 200_000,
    shipyardLevel: 15,
    cargo: 0,
    attack: 300_000,
    weapons: { gravitational: 0.4, plasma: 0.3, ion: 0.2, laser: 0.05, projectile: 0.05 },
    shield: 800_000,
    armor: 800_000,
    hull: 2_000_000,
    speed: 300,
    fuelPerDistance: 4,
    researchReq: {
      weaponsTech: 14,
      shieldingTech: 14,
      armourTech: 14,
      gravityWell: 1,
    },
  },
  swarmDrone: {
    id: "swarmDrone",
    name: "Swarm Drone",
    description:
      "Carried strike mite. Must ride a Mothership; intercepts fire aimed at the carrier.",
    cost: { metal: 50, crystal: 20, deuterium: 0 },
    buildSeconds: 2,
    shipyardLevel: 4,
    cargo: 20,
    attack: 25,
    weapons: { projectile: 1 },
    shield: 40,
    armor: 3,
    hull: 8,
    speed: 20_000,
    fuelPerDistance: 0,
    swarmCarried: true,
  },
  swarmHarvester: {
    id: "swarmHarvester",
    name: "Swarm Harvester",
    description:
      "Carried salvage mite. Loot feeds the mothership; kamikazes when the carrier is critical.",
    cost: { metal: 100, crystal: 75, deuterium: 25 },
    buildSeconds: 5,
    shipyardLevel: 5,
    cargo: 500,
    attack: 1,
    weapons: { projectile: 1 },
    shield: 60,
    armor: 12,
    hull: 30,
    speed: 15_000,
    fuelPerDistance: 0,
    swarmCarried: true,
  },
  swarmMothership: {
    id: "swarmMothership",
    name: "Mothership",
    description:
      "2nd-largest hull — very high shields, low attack. Carries 2,000 swarms; occupies mini planets; harvests debris.",
    cost: { metal: 2_500_000, crystal: 2_000_000, deuterium: 750_000 },
    buildSeconds: 80_000,
    shipyardLevel: 13,
    cargo: 150_050_000,
    attack: 3_000,
    weapons: { gravitational: 0.3, plasma: 0.3, ion: 0.25, laser: 0.1, projectile: 0.05 },
    shield: 450_000,
    armor: 40_000,
    hull: 100_000,
    speed: 2_500,
    fuelPerDistance: 2,
    researchReq: {
      weaponsTech: 11,
      shieldingTech: 11,
      armourTech: 11,
      gravityWell: 1,
    },
  },
  helioBuoy: {
    id: "helioBuoy",
    name: "Solar Relay Satellite",
    description:
      "Orbital energy platform. Parks in hangar; does not fly missions. Energy scales with planet temperature.",
    cost: { metal: 0, crystal: 2000, deuterium: 500 },
    buildSeconds: 30,
    shipyardLevel: 3,
    cargo: 0,
    attack: 0,
    weapons: { projectile: 1 },
    shield: 1,
    armor: 4,
    hull: 10,
    speed: 0,
    fuelPerDistance: 0,
    stationary: true,
    orbitalEnergy: true,
    noDebris: true,
  },
  keelSovereign: {
    id: "keelSovereign",
    name: "Supercarrier",
    description: "Fleet backbone — heavy line ship above Aegis Cruiser.",
    cost: { metal: 40_000, crystal: 20_000, deuterium: 10_000 },
    buildSeconds: 1800,
    shipyardLevel: 7,
    cargo: 1500,
    attack: 1000,
    weapons: { plasma: 0.3, ion: 0.4, laser: 0.3 },
    shield: 400,
    armor: 1000,
    hull: 2500,
    speed: 2500,
    fuelPerDistance: 3,
    researchReq: {
      weaponsTech: 6,
      armourTech: 5,
      shieldingTech: 5,
      combustionDrive: 4,
    },
  },
  rakeCorsair: {
    id: "rakeCorsair",
    name: "Frigate",
    description: "Fleet hunter — rapid fire vs light hulls.",
    cost: { metal: 30_000, crystal: 40_000, deuterium: 15_000 },
    buildSeconds: 1600,
    shipyardLevel: 7,
    cargo: 750,
    attack: 700,
    weapons: { laser: 0.4, ion: 0.4, projectile: 0.2 },
    shield: 250,
    armor: 480,
    hull: 1200,
    speed: 6000,
    fuelPerDistance: 2.5,
    researchReq: {
      weaponsTech: 6,
      armourTech: 5,
      shieldingTech: 5,
      combustionDrive: 4,
    },
  },
  anvilDread: {
    id: "anvilDread",
    name: "Heavy Battlecruiser",
    description: "Mobile battle platform — heavy shields and hull.",
    cost: { metal: 60_000, crystal: 25_000, deuterium: 20_000 },
    buildSeconds: 2200,
    shipyardLevel: 8,
    cargo: 2000,
    attack: 500,
    weapons: { plasma: 0.6, projectile: 0.4 },
    shield: 800,
    armor: 1200,
    hull: 3000,
    speed: 2000,
    fuelPerDistance: 4,
    researchReq: {
      weaponsTech: 6,
      armourTech: 5,
      shieldingTech: 5,
      combustionDrive: 4,
    },
  },
  wardbreaker: {
    id: "wardbreaker",
    name: "Siege Destroyer",
    description: "Anti-defense strike hull — shreds static guns.",
    cost: { metal: 50_000, crystal: 35_000, deuterium: 20_000 },
    buildSeconds: 2000,
    shipyardLevel: 8,
    cargo: 400,
    attack: 1200,
    weapons: { plasma: 0.5, ion: 0.3, projectile: 0.2 },
    shield: 150,
    armor: 360,
    hull: 900,
    speed: 3000,
    fuelPerDistance: 3.5,
    researchReq: {
      weaponsTech: 6,
      armourTech: 5,
      shieldingTech: 5,
      combustionDrive: 4,
    },
  },
  vaultScout: {
    id: "vaultScout",
    name: "Reconnaissance Corvette",
    description: "Explorer exclusive — boosts expedition yield when in the fleet.",
    cost: { metal: 2000, crystal: 4000, deuterium: 1000 },
    buildSeconds: 120,
    shipyardLevel: 5,
    cargo: 200,
    attack: 20,
    weapons: { laser: 1 },
    shield: 40,
    armor: 32,
    hull: 80,
    speed: 18_000,
    fuelPerDistance: 1,
    classExclusive: "explorer",
  },
  astrolabeWing: {
    id: "astrolabeWing",
    name: "Pathfinder Wing",
    description:
      "Explorer exclusive — parked: −8% empire research time; spy escort +1 detail.",
    cost: { metal: 3000, crystal: 5000, deuterium: 1500 },
    buildSeconds: 150,
    shipyardLevel: 6,
    cargo: 100,
    attack: 10,
    weapons: { laser: 1 },
    shield: 60,
    armor: 40,
    hull: 100,
    speed: 14_000,
    fuelPerDistance: 1.2,
    classExclusive: "explorer",
  },
  spoilSkimmer: {
    id: "spoilSkimmer",
    name: "Battle Harvester",
    description:
      "Fleeter exclusive — on attacker victory, skims 15% of the debris field into cargo.",
    cost: { metal: 4000, crystal: 2000, deuterium: 2000 },
    buildSeconds: 140,
    shipyardLevel: 6,
    cargo: 25_000,
    attack: 5,
    weapons: { projectile: 1 },
    shield: 30,
    armor: 48,
    hull: 120,
    speed: 5000,
    fuelPerDistance: 1.5,
    classExclusive: "fleeter",
  },
  lineDrummer: {
    id: "lineDrummer",
    name: "Escort Destroyer",
    description:
      "Fleeter exclusive — fleet-speed aura (+2%/hull, cap +20%) and light RF support.",
    cost: { metal: 5000, crystal: 4000, deuterium: 1000 },
    buildSeconds: 160,
    shipyardLevel: 6,
    cargo: 500,
    attack: 80,
    weapons: { laser: 0.7, projectile: 0.3 },
    shield: 40,
    armor: 80,
    hull: 200,
    speed: 8000,
    fuelPerDistance: 2,
    classExclusive: "fleeter",
  },
  veinAnchor: {
    id: "veinAnchor",
    name: "Mining Platform",
    description:
      "Miner exclusive — stationary mine booster (+3%/hull on that planet, cap +30%).",
    cost: { metal: 5000, crystal: 2500, deuterium: 0 },
    buildSeconds: 200,
    shipyardLevel: 4,
    cargo: 0,
    attack: 0,
    weapons: { projectile: 1 },
    shield: 50,
    armor: 80,
    hull: 200,
    speed: 0,
    fuelPerDistance: 0,
    stationary: true,
    classExclusive: "miner",
  },
  gridStake: {
    id: "gridStake",
    name: "Power Relay Platform",
    description:
      "Miner exclusive — stationary energy booster (+4%/hull, cap +40%) and light defense.",
    cost: { metal: 4000, crystal: 4000, deuterium: 500 },
    buildSeconds: 180,
    shipyardLevel: 5,
    cargo: 0,
    attack: 40,
    weapons: { laser: 1 },
    shield: 80,
    armor: 100,
    hull: 250,
    speed: 0,
    fuelPerDistance: 0,
    stationary: true,
    classExclusive: "miner",
  },
  foundationArk: {
    id: "foundationArk",
    name: "Outpost Carrier",
    description:
      "Expansionist exclusive — colonizer that bootstraps starting buildings (consumed on landing).",
    cost: { metal: 10_000, crystal: 10_000, deuterium: 5000 },
    buildSeconds: 600,
    shipyardLevel: 5,
    cargo: 2000,
    attack: 0,
    weapons: { projectile: 1 },
    shield: 80,
    armor: 160,
    hull: 400,
    speed: 2500,
    fuelPerDistance: 2,
    classExclusive: "expansionist",
  },
  frontierBeacon: {
    id: "frontierBeacon",
    name: "Forward Operating Beacon",
    description:
      "Expansionist exclusive — +1 colony slot empire-wide; Moon Bridge cooldown ×0.75.",
    cost: { metal: 8000, crystal: 6000, deuterium: 4000 },
    buildSeconds: 400,
    shipyardLevel: 6,
    cargo: 1000,
    attack: 30,
    weapons: { laser: 1 },
    shield: 100,
    armor: 120,
    hull: 300,
    speed: 4000,
    fuelPerDistance: 1.5,
    classExclusive: "expansionist",
  },

};

export const DEFENSES: Record<DefenseId, DefenseDef> = {
  laserBattery: {
    id: "laserBattery",
    name: "Light Laser Turret",
    description: "Static guns that fight with the hangar on raids.",
    cost: { metal: 150, crystal: 50, deuterium: 0 },
    buildSeconds: 10,
    shipyardLevel: 1,
    attack: 16,
    weapons: { laser: 1 },
    shield: 4,
    armor: 12,
    hull: 30,
  },
  shieldDome: {
    id: "shieldDome",
    name: "Small Shield Generator",
    description: "Planetary shield — soaks fire, low attack.",
    cost: { metal: 500, crystal: 300, deuterium: 0 },
    buildSeconds: 25,
    shipyardLevel: 2,
    attack: 2,
    weapons: { laser: 1 },
    shield: 80,
    armor: 40,
    hull: 100,
  },
  needleTurret: {
    id: "needleTurret",
    name: "Missile Battery",
    description: "Cheap metal-only rocket battery. Weak alone, strong in numbers.",
    cost: { metal: 200, crystal: 0, deuterium: 0 },
    buildSeconds: 8,
    shipyardLevel: 1,
    attack: 12,
    weapons: { projectile: 1 },
    shield: 2,
    armor: 10,
    hull: 25,
  },
  prismLaser: {
    id: "prismLaser",
    name: "Directed-Energy Turret",
    description: "Crystal-focused prism emitter.",
    cost: { metal: 60, crystal: 200, deuterium: 0 },
    buildSeconds: 9,
    shipyardLevel: 2,
    attack: 22,
    weapons: { laser: 1 },
    shield: 6,
    armor: 9,
    hull: 22,
  },
  arcLattice: {
    id: "arcLattice",
    name: "Laser Defense Grid",
    description: "Light beam lattice.",
    cost: { metal: 150, crystal: 50, deuterium: 0 },
    buildSeconds: 10,
    shipyardLevel: 2,
    attack: 20,
    weapons: { laser: 1 },
    shield: 4,
    armor: 14,
    hull: 35,
  },
  pulseBastion: {
    id: "pulseBastion",
    name: "Heavy Laser Turret",
    description: "Mid-weight beam bastion.",
    cost: { metal: 600, crystal: 200, deuterium: 0 },
    buildSeconds: 25,
    shipyardLevel: 4,
    attack: 80,
    weapons: { laser: 0.7, projectile: 0.3 },
    shield: 20,
    armor: 40,
    hull: 100,
  },
  gaussRail: {
    id: "gaussRail",
    name: "Railgun Battery",
    description: "Crystal-heavy pierce rail.",
    cost: { metal: 2000, crystal: 1500, deuterium: 0 },
    buildSeconds: 50,
    shipyardLevel: 6,
    attack: 180,
    weapons: { projectile: 0.5, ion: 0.3, laser: 0.2 },
    shield: 30,
    armor: 72,
    hull: 180,
  },
  ionSheath: {
    id: "ionSheath",
    name: "Ion Cannon",
    description: "Shield-breaker ion wall.",
    cost: { metal: 1000, crystal: 500, deuterium: 200 },
    buildSeconds: 45,
    shipyardLevel: 6,
    attack: 120,
    weapons: { ion: 0.7, laser: 0.3 },
    shield: 80,
    armor: 60,
    hull: 150,
  },
  plasmaSpire: {
    id: "plasmaSpire",
    name: "Plasma Cannon",
    description: "Late heavy DPS spire.",
    cost: { metal: 5000, crystal: 3000, deuterium: 1000 },
    buildSeconds: 90,
    shipyardLevel: 8,
    attack: 450,
    weapons: { plasma: 0.6, ion: 0.3, laser: 0.1 },
    shield: 60,
    armor: 160,
    hull: 400,
  },
  flakCurtain: {
    id: "flakCurtain",
    name: "Anti-Air Flak Battery",
    description: "Anti-fighter flak with rapid fire vs light hulls.",
    cost: { metal: 400, crystal: 200, deuterium: 50 },
    buildSeconds: 18,
    shipyardLevel: 3,
    attack: 30,
    weapons: { projectile: 1 },
    shield: 10,
    armor: 24,
    hull: 60,
  },
  kineticFence: {
    id: "kineticFence",
    name: "Coilgun Perimeter",
    description: "Cheap hull wall.",
    cost: { metal: 400, crystal: 100, deuterium: 0 },
    buildSeconds: 12,
    shipyardLevel: 2,
    attack: 5,
    weapons: { projectile: 1 },
    shield: 5,
    armor: 48,
    hull: 120,
  },
  emberMortar: {
    id: "emberMortar",
    name: "Plasma Artillery",
    description: "Deut-hungry punch mortar.",
    cost: { metal: 800, crystal: 400, deuterium: 400 },
    buildSeconds: 35,
    shipyardLevel: 5,
    attack: 140,
    weapons: { plasma: 0.5, projectile: 0.5 },
    shield: 15,
    armor: 36,
    hull: 90,
  },
  rippleArray: {
    id: "rippleArray",
    name: "Ion Shield Generator",
    description: "Mid soak shield array.",
    cost: { metal: 800, crystal: 600, deuterium: 0 },
    buildSeconds: 30,
    shipyardLevel: 4,
    attack: 4,
    weapons: { ion: 1 },
    shield: 120,
    armor: 60,
    hull: 150,
  },
  haloProjector: {
    id: "haloProjector",
    name: "Planetary Shield Projector",
    description: "Small shield dome — soft-cap 1 per planet.",
    cost: { metal: 6000, crystal: 4000, deuterium: 0 },
    buildSeconds: 120,
    shipyardLevel: 5,
    attack: 1,
    weapons: { ion: 1 },
    shield: 400,
    armor: 80,
    hull: 200,
    uniqueHint: true,
  },
  crownAegis: {
    id: "crownAegis",
    name: "Large Shield Generator",
    description: "Large shield dome — soft-cap 1 per planet.",
    cost: { metal: 50_000, crystal: 40_000, deuterium: 10_000 },
    buildSeconds: 600,
    shipyardLevel: 8,
    attack: 1,
    weapons: { ion: 1 },
    shield: 5000,
    armor: 800,
    hull: 2000,
    uniqueHint: true,
  },
  siegeBlockade: {
    id: "siegeBlockade",
    name: "Ion Fortress",
    description: "Anti-capital soak wall.",
    cost: { metal: 3000, crystal: 2000, deuterium: 500 },
    buildSeconds: 70,
    shipyardLevel: 7,
    attack: 40,
    weapons: { ion: 0.5, laser: 0.5 },
    shield: 200,
    armor: 200,
    hull: 500,
  },
  frostLance: {
    id: "frostLance",
    name: "Cryo Ion Cannon",
    description: "Cold-slot preferential (+10% attack on slots 12–15).",
    cost: { metal: 900, crystal: 300, deuterium: 300 },
    buildSeconds: 40,
    shipyardLevel: 5,
    attack: 100,
    weapons: { ion: 0.6, laser: 0.4 },
    shield: 25,
    armor: 44,
    hull: 110,
    slotAttackBonus: { slots: [12, 13, 14, 15], factor: 1.1 },
  },
  voidWard: {
    id: "voidWard",
    name: "Graviton Barrier",
    description: "Elite late defense.",
    cost: { metal: 20_000, crystal: 15_000, deuterium: 5000 },
    buildSeconds: 300,
    shipyardLevel: 10,
    attack: 600,
    weapons: { gravitational: 0.4, plasma: 0.4, ion: 0.2 },
    shield: 300,
    armor: 320,
    hull: 800,
  },

};

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  metalMine: {
    id: "metalMine",
    name: "Ore Mine",
    description: "Pulls metal from the crust. Needs energy.",
    baseCost: { metal: 60, crystal: 15, deuterium: 0 },
    costGrowth: 1.5,
    baseBuildSeconds: 8,
    energyUsePerLevel: 20,
    produces: "metal",
  },
  crystalMine: {
    id: "crystalMine",
    name: "Crystalizer",
    description: "Grows crystal veins. Needs energy.",
    baseCost: { metal: 48, crystal: 24, deuterium: 0 },
    costGrowth: 1.6,
    baseBuildSeconds: 10,
    energyUsePerLevel: 24,
    produces: "crystal",
  },
  deutSynth: {
    id: "deutSynth",
    name: "Deuterium Extractor",
    description: "Condenses deuterium from the atmosphere. Needs energy.",
    baseCost: { metal: 225, crystal: 75, deuterium: 0 },
    costGrowth: 1.5,
    baseBuildSeconds: 12,
    energyUsePerLevel: 40,
    produces: "deuterium",
  },
  solarPlant: {
    id: "solarPlant",
    name: "Solar Array",
    description: "Produces energy for mines and industry.",
    baseCost: { metal: 75, crystal: 30, deuterium: 0 },
    costGrowth: 1.5,
    baseBuildSeconds: 8,
    energyProdFormula: "solar",
  },
  metalStorage: {
    id: "metalStorage",
    name: "Metal Vault",
    description:
      "Raises the metal storage cap. Capacity starts at 60,000 and doubles with each level.",
    baseCost: { metal: 1000, crystal: 0, deuterium: 0 },
    costGrowth: 2,
    baseBuildSeconds: 6,
  },
  crystalStorage: {
    id: "crystalStorage",
    name: "Crystal Vault",
    description:
      "Raises the crystal storage cap. Capacity starts at 60,000 and doubles with each level.",
    baseCost: { metal: 1000, crystal: 500, deuterium: 0 },
    costGrowth: 2,
    baseBuildSeconds: 6,
  },
  deutTank: {
    id: "deutTank",
    name: "Deut Tank",
    description:
      "Raises the deuterium storage cap. Capacity starts at 60,000 and doubles with each level.",
    baseCost: { metal: 1000, crystal: 1000, deuterium: 0 },
    costGrowth: 2,
    baseBuildSeconds: 6,
  },
  shipyard: {
    id: "shipyard",
    name: "Shipyard",
    description: "Unlocks and speeds hull construction.",
    // Metal/crystal only at L1 so the ships path is reachable before Deut Still.
    baseCost: { metal: 300, crystal: 150, deuterium: 0 },
    costGrowth: 2,
    baseBuildSeconds: 20,
  },
  researchLab: {
    id: "researchLab",
    name: "Research Lab",
    description: "Unlocks empire-wide research. Queue length grows with Yard Logistics.",
    // Metal/crystal only so mines-first sessions unlock research before Deut Still.
    baseCost: { metal: 180, crystal: 120, deuterium: 0 },
    costGrowth: 2,
    baseBuildSeconds: 18,
  },
  lunarBase: {
    id: "lunarBase",
    name: "Lunar Habitat",
    description: "Expands moon fields so more lunar structures can be built.",
    baseCost: { metal: 2000, crystal: 4000, deuterium: 0 },
    costGrowth: 2,
    baseBuildSeconds: 30,
  },
  sensorArray: {
    id: "sensorArray",
    name: "System Scanner",
    description:
      "Scans nearby systems for outbound fleets targeting planets and mini planets (cannot scan moons; moon only). Range grows with level.",
    baseCost: { metal: 4000, crystal: 8000, deuterium: 2000 },
    costGrowth: 2,
    baseBuildSeconds: 40,
  },
  jumpGate: {
    id: "jumpGate",
    name: "Moon Bridge",
    description:
      "Links your moons for near-instant fleet hops. Both moons need a Moon Bridge (moon only).",
    baseCost: { metal: 8000, crystal: 16_000, deuterium: 8000 },
    costGrowth: 2,
    baseBuildSeconds: 60,
  },
  chronoLathe: {
    id: "chronoLathe",
    name: "Nano Production",
    description:
      "Late-game assembler. Each level multiplies building, ship, and defense build times by 0.1^level. Does not affect research.",
    baseCost: { metal: 1_000_000, crystal: 500_000, deuterium: 200_000 },
    costGrowth: 2.5,
    baseBuildSeconds: 3_600,
  },
  aiConclave: {
    id: "aiConclave",
    name: "AI Conclave",
    description:
      "Specialized research facility. Each level reduces research time by 5% and research resource cost by 1%. Requires Nano Production 15 and Manufacture Line 15.",
    baseCost: { metal: 2_000_000, crystal: 1_000_000, deuterium: 400_000 },
    costGrowth: 2.5,
    baseBuildSeconds: 7_200,
  },
  mantleLoom: {
    id: "mantleLoom",
    name: "Land Reclamation",
    description:
      "Field expansion — occupies 1 field and adds 5 fields per level. Very high energy use. Planet only.",
    baseCost: { metal: 50_000, crystal: 100_000, deuterium: 30_000 },
    costGrowth: 2.0,
    baseBuildSeconds: 120,
    energyUsePerLevel: 80,
  },
  rigFoundry: {
    id: "rigFoundry",
    name: "Manufacture Line",
    description:
      "Construction plant — −15% build time per level for buildings/ships/defenses (floor ×0.10). Required for Nano Production.",
    baseCost: { metal: 400, crystal: 200, deuterium: 100 },
    costGrowth: 2.0,
    baseBuildSeconds: 40,
    energyUsePerLevel: 15,
  },
  riftSiphon: {
    id: "riftSiphon",
    name: "Rift Siphon",
    description:
      "Mini-planet special — +15% all mine output on this body per level (max 5).",
    baseCost: { metal: 4000, crystal: 2000, deuterium: 1000 },
    costGrowth: 2.2,
    timeGrowth: 1.8,
    baseBuildSeconds: 45,
    energyUsePerLevel: 25,
    maxLevel: 5,
  },
  echoVault: {
    id: "echoVault",
    name: "Data Archive",
    description:
      "Mini-planet special — +25% storage caps per level (max 5).",
    baseCost: { metal: 6000, crystal: 4000, deuterium: 0 },
    costGrowth: 2.35,
    timeGrowth: 1.9,
    baseBuildSeconds: 40,
    maxLevel: 5,
  },
  anomalyForge: {
    id: "anomalyForge",
    name: "Anomaly Lab",
    description:
      "Mini-planet special — −8% ship build time per level (max 5).",
    baseCost: { metal: 5000, crystal: 5000, deuterium: 2000 },
    costGrowth: 2.35,
    timeGrowth: 1.9,
    baseBuildSeconds: 50,
    energyUsePerLevel: 30,
    maxLevel: 5,
  },
  driftBeacon: {
    id: "driftBeacon",
    name: "Fleet Command Post",
    description:
      "Mini-planet special — +1 fleet slot and +1 expedition slot at level 1 (higher levels reserved).",
    baseCost: { metal: 10000, crystal: 7500, deuterium: 5000 },
    costGrowth: 2.5,
    timeGrowth: 2.0,
    baseBuildSeconds: 60,
    maxLevel: 5,
  },
  salvageYard: {
    id: "salvageYard",
    name: "Salvage Yard",
    description:
      "Orbital dock that rebuilds ships lost defending this world. Level 1 recovers 15% of destroyed hulls (not Spy Satellites), up to 35% at level 11. Higher levels shorten repair.",
    baseCost: { metal: 2500, crystal: 1500, deuterium: 500 },
    costGrowth: 2,
    baseBuildSeconds: 36,
    maxLevel: 11,
  },

};

export const ENERGY_TECH_ENERGY_PER_LEVEL = 0.05;
export const CARGO_HOLD_BONUS_PER_LEVEL = 0.05;
export const FLEET_SPEED_BONUS_PER_LEVEL = 0.02;
export const FLEET_FUEL_COST_MULT = 0.25;

export const RESEARCH: Record<ResearchId, ResearchDef> = {
  energyTech: {
    id: "energyTech",
    name: "Power Discipline",
    description: "+5% energy production per level.",
    baseCost: { metal: 0, crystal: 80, deuterium: 40 },
    costGrowth: 2.5,
    baseResearchSeconds: 40,
    labLevel: 1,
  },
  combustionDrive: {
    id: "combustionDrive",
    name: "Pulse Drive",
    description: "+10% fleet cruise speed per level.",
    baseCost: { metal: 40, crystal: 0, deuterium: 60 },
    costGrowth: 2.5,
    baseResearchSeconds: 44,
    labLevel: 1,
    requires: { energyTech: 1 },
  },
  weaponsTech: {
    id: "weaponsTech",
    name: "Ordnance Doctrine",
    description: "+8% ship/defense attack per level.",
    baseCost: { metal: 80, crystal: 20, deuterium: 0 },
    costGrowth: 2.5,
    baseResearchSeconds: 48,
    labLevel: 4,
  },
  armourTech: {
    id: "armourTech",
    name: "Hull Weave",
    description: "+8% hull integrity per level.",
    baseCost: { metal: 100, crystal: 0, deuterium: 0 },
    costGrowth: 2.5,
    baseResearchSeconds: 48,
    labLevel: 2,
  },
  shieldingTech: {
    id: "shieldingTech",
    name: "Aegis Lattice",
    description: "+8% shields per level.",
    baseCost: { metal: 20, crystal: 60, deuterium: 0 },
    costGrowth: 2.5,
    baseResearchSeconds: 48,
    labLevel: 6,
    requires: { energyTech: 3 },
  },
  espionageTech: {
    id: "espionageTech",
    name: "Shadow Optics",
    description: "Deeper spy reports vs rival counter-intel.",
    baseCost: { metal: 20, crystal: 100, deuterium: 20 },
    costGrowth: 2.5,
    baseResearchSeconds: 40,
    labLevel: 3,
  },
  astrophysics: {
    id: "astrophysics",
    name: "Stellar Cartography",
    description:
      "Every 3 levels allows +1 colony beyond home. Mini planets do not count toward that cap. Each level still allows +1 concurrent expedition.",
    baseCost: { metal: 40, crystal: 80, deuterium: 40 },
    costGrowth: 2.5,
    baseResearchSeconds: 60,
    labLevel: 3,
    requires: { espionageTech: 4, combustionDrive: 3 },
  },
  computerTech: {
    id: "computerTech",
    name: "Fleet OS",
    description: "Each level allows +1 simultaneous fleet mission (base 1).",
    baseCost: { metal: 0, crystal: 40, deuterium: 80 },
    costGrowth: 2.5,
    baseResearchSeconds: 44,
    labLevel: 1,
  },
  queueLogistics: {
    id: "queueLogistics",
    name: "Yard Logistics",
    description:
      "+1 building/ship/defense queue slot per 2 levels; +1 research slot per 3 levels.",
    baseCost: { metal: 80, crystal: 120, deuterium: 40 },
    costGrowth: 2.5,
    baseResearchSeconds: 56,
    labLevel: 4,
    requires: { computerTech: 2 },
  },
  swarmHold: {
    id: "swarmHold",
    name: "Swarm Hold",
    description:
      "+15% of base (2,000) Mothership capacity per level.",
    baseCost: { metal: 200, crystal: 400, deuterium: 200 },
    costGrowth: 2.5,
    baseResearchSeconds: 80,
    labLevel: 7,
    requires: { astrophysics: 4, computerTech: 4 },
  },
  gravityWell: {
    id: "gravityWell",
    name: "Well Binding",
    description:
      "Gravity doctrine — required for Dreadnought, Mothership, and World Eater.",
    baseCost: { metal: 0, crystal: 4000, deuterium: 2000 },
    costGrowth: 2.5,
    baseResearchSeconds: 240,
    labLevel: 12,
    requires: { energyTech: 8, shieldingTech: 5 },
  },
  metallurgistTech: {
    id: "metallurgistTech",
    name: "Metallurgist",
    description: "+5% metal mine output per level.",
    baseCost: { metal: 60, crystal: 30, deuterium: 0 },
    costGrowth: 2.5,
    baseResearchSeconds: 40,
    labLevel: 1,
    requires: { energyTech: 1 },
  },
  crystalizerTech: {
    id: "crystalizerTech",
    name: "Crystal Refining",
    description: "+5% crystal mine output per level.",
    baseCost: { metal: 40, crystal: 80, deuterium: 20 },
    costGrowth: 2.5,
    baseResearchSeconds: 40,
    labLevel: 1,
    requires: { energyTech: 1 },
  },
  deutSynthesisTech: {
    id: "deutSynthesisTech",
    name: "Deut Synthesis",
    description: "+5% deuterium synthesizer output per level.",
    baseCost: { metal: 60, crystal: 60, deuterium: 40 },
    costGrowth: 2.5,
    baseResearchSeconds: 40,
    labLevel: 2,
    requires: { energyTech: 2 },
  },
  cargoHoldTech: {
    id: "cargoHoldTech",
    name: "Cargo Hold",
    description: "+5% cargo capacity per level for every ship.",
    baseCost: { metal: 80, crystal: 120, deuterium: 40 },
    costGrowth: 2.5,
    baseResearchSeconds: 48,
    labLevel: 2,
    requires: { combustionDrive: 1 },
  },
  fleetSpeedTech: {
    id: "fleetSpeedTech",
    name: "Fleet Thrusters",
    description: "+2% fleet speed per level.",
    baseCost: { metal: 100, crystal: 60, deuterium: 120 },
    costGrowth: 2.5,
    baseResearchSeconds: 52,
    labLevel: 3,
    requires: { combustionDrive: 2 },
  },

  researchNetwork: {
    id: "researchNetwork",
    name: "Research Network",
    description:
      "Links the research labs on your (level + 1) highest-lab planets; level 0 uses only the active planet.",
    baseCost: { metal: 10_000, crystal: 20_000, deuterium: 10_000 },
    costGrowth: 2.5,
    baseResearchSeconds: 360,
    labLevel: 12,
    requires: { gravityWell: 1, computerTech: 8 },
  },
};

/** Mothership base carry capacity (drones + harvesters). */
export const SWARM_CAPACITY_BASE = 2000;
/** +15% of base capacity per Swarm Hold level. */
export const SWARM_HOLD_BONUS_PER_LEVEL = 0.15;
/** Soft safety ceiling (base is already 2000; research grows past it). */
export const SWARM_CAPACITY_HARD_CAP = 100_000;
/** Chrono Lathe: build-time multiplier = 0.1^level (buildings/ships/defenses). */
export const CHRONO_LATHE_TIME_BASE = 0.1;
/** Shipyard level required to start Chrono Lathe. */
export const CHRONO_LATHE_SHIPYARD_REQ = 10;
/** Manufacture Line level required for AI Conclave. */
export const AI_CONCLAVE_MANUFACTURE_REQ = 15;
/** Nano Production level required for AI Conclave. */
export const AI_CONCLAVE_NANO_REQ = 15;
/** Research time reduction per AI Conclave level. */
export const AI_CONCLAVE_TIME_PER_LEVEL = 0.05;
/** Maximum research time reduction from AI Conclave. */
export const AI_CONCLAVE_TIME_CAP = 0.75;
/** Research cost reduction per AI Conclave level. */
export const AI_CONCLAVE_COST_PER_LEVEL = 0.01;
/** Maximum research cost reduction from AI Conclave. */
export const AI_CONCLAVE_COST_CAP = 0.25;
/** Drones needed before swarm numbers attack bonus applies. */
export const SWARM_NUMBERS_THRESHOLD = 50;
/** Attack bonus per drone above threshold (capped). */
export const SWARM_NUMBERS_BONUS_PER = 0.002;
export const SWARM_NUMBERS_BONUS_CAP_COUNT = 2000;
/** Fraction of mothership-targeted damage intercepted by escorts. */
export const SWARM_INTERCEPT_FRACTION = 0.7;
/** When drones + harvesters both present, split intercepted damage 50/50. */
export const SWARM_INTERCEPT_SPLIT = 0.5;
/** Harvester kamikaze when mothership hull fraction falls below this. */
export const SWARM_KAMIKAZE_HULL_FRAC = 0.3;
export const SWARM_KAMIKAZE_SHIELD_DMG = 80;
export const SWARM_KAMIKAZE_HULL_DMG = 40;
/** Occupation duration (wall-clock). */
export const OCCUPATION_DURATION_MS = 2 * 24 * 60 * 60 * 1000;
/** Occupier / owner mine output split while occupied. */
export const OCCUPATION_OCCUPIER_SHARE = 0.3;
export const OCCUPATION_OWNER_SHARE = 0.7;
/** Timed galaxy events. One active window, a few per week, no overlap. */
export const GALAXY_EVENTS_PER_WEEK = 3;
export const GALAXY_EVENT_DURATION_MS = 24 * 60 * 60 * 1000;
/** Meteor shower: debris from fights in the event galaxy. */
export const GALAXY_EVENT_METEOR_DEBRIS_MULT = 1.5;
/** Solar flare: ship shields on both sides in the event galaxy. */
export const GALAXY_EVENT_SOLAR_FLARE_SHIELD_MULT = 0.8;
/**
 * World Eaters required to **destroy** a mini planet.
 * Direct capture on win: Void Titan / Mothership / World Eater (see canDirectCaptureMini).
 */
export const MINI_WORLD_EATER_MIN = 1;
/** Mini planets spawn outside normal slots 1–16. */
export const MINI_SLOT_MIN = 20;
export const MINI_SLOT_MAX = 29;
/** ~1 standard mini planet per N systems (multiple minis OK in same system). */
export const MINI_SYSTEMS_PER = 5;
/** Fields cap band for mini planets (v1). */
export const MINI_FIELDS_MIN = 80;
export const MINI_FIELDS_MAX = 140;
/** Read-time field cap added for mini planets. Never stored. */
export const MINI_FIELDS_BONUS = 50;
/** Rich output vs similar-size normals (slot-8 baseline). */
export const MINI_RICH_MINE_MULT = 1.75;
/** Destroy payout multiplier on remaining metal/crystal (never deut) — massive. */
export const MINI_DESTROY_RESOURCE_MULT = 5;
/** Debris fraction of cumulative building residual cost on destroy (metal/crystal). */
export const MINI_DESTROY_DEBRIS_FRAC = 0.75;
/** After first colonize, minis become galaxy-visible to all after this delay. */
export const MINI_GALAXY_VISIBLE_AFTER_MS = 8 * 60 * 60 * 1000;
/** Wall-clock between mini drift steps. */
export const MINI_DRIFT_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** Max |Δsystem| per drift step (same galaxy). */
export const MINI_DRIFT_SYSTEM_STEP = 2;
/** Real wall-clock time a mini stays in its system after a player finds it. */
export const MINI_FOUND_HOLD_MS = 12 * 60 * 60 * 1000;

/** Super-rare spawn: ~1 Ironwater per N systems. */
export const MINI_IRONWATER_SYSTEMS_PER = 2000;
/** Super-rare spawn: ~1 Moving Fortress per N systems. */
export const MINI_FORTRESS_SYSTEMS_PER = 2500;
/** Super-rare spawn: ~1 Relic World per N systems. */
export const MINI_RELIC_SYSTEMS_PER = 2500;
/**
 * Ironwater deut mult vs slot-8 baseline at same deutSynth.
 * Best normal slot deut mult is 1.3 (slot 15) × 10 = 13.
 */
export const MINI_IRONWATER_DEUT_MULT = 13;
/** Moving Fortress: max |Δgalaxy| per jump (current or one over). */
export const MINI_FORTRESS_RELOCATE_GALAXY_RANGE = 1;
/** Landing accuracy: final system is random within ±N of chosen (clamped 1–MAP_SYSTEMS). */
export const MINI_FORTRESS_RELOCATE_ACCURACY = 10;
/** Deut cost: base + per |Δgalaxy| + per |Δsystem| of the chosen aim. */
/**
 * Colony relocation. Deuterium is paid from the colony itself.
 * Cooldown is stored on the planet as `colonyRelocateReadyAt`, the same
 * shape as a moon's Fold Bridge `jumpReadyAt`.
 */
export const COLONY_RELOCATE_DEUT = 20_000;
export const COLONY_RELOCATE_COOLDOWN_MS = 6 * 60 * 60 * 1000;
/** Timed expedition salvage module. Plugs into `player.itemBuffs`. */
export const SALVAGE_MODULE_DURATION_MS = 24 * 60 * 60 * 1000;
export const SALVAGE_MINE_BONUS = 10;
export const SALVAGE_SHIPYARD_BONUS = 15;

export const MINI_FORTRESS_RELOCATE_DEUT_BASE = 10_000;
export const MINI_FORTRESS_RELOCATE_DEUT_PER_GALAXY = 25_000;
export const MINI_FORTRESS_RELOCATE_DEUT_PER_SYSTEM = 200;
/** @deprecated Replaced by galaxy-range + accuracy jump model. */
export const MINI_FORTRESS_RELOCATE_SYSTEMS = 8;
/** Fortress battlefield combat mods (all fleets/defenses at body). */
export const MINI_FORTRESS_SHIELD_MULT = 3;
export const MINI_FORTRESS_ATTACK_MULT = 2;
export const MINI_FORTRESS_ARMOR_MULT = 0.25;
/** Relic World empire research time factor (×0.70 = +30% speed). */
export const MINI_RELIC_RESEARCH_TIME = 0.7;
/** Relic World expedition find multiplier. */
export const MINI_RELIC_EXPEDITION_FIND = 1.25;
/** Relic Worlds get this many extra lottery tickets in pirate raid targeting. */
export const MINI_RELIC_PIRATE_WEIGHT = 4;

/** Rift Siphon: +15% mine output per level. */
export const RIFT_SIPHON_MINE_PER = 0.15;
/** Echo Vault: +25% storage caps per level. */
export const ECHO_VAULT_STORAGE_PER = 0.25;
/**
 * Vault capacity before the level doubling: `STORAGE_CAP_BASE * 2^level`.
 * `STORAGE_CAP_MULT` is 3 — a 200% increase, so every level holds triple
 * the previous formula.
 */
export const STORAGE_CAP_BASE = 20_000;
export const STORAGE_CAP_MULT = 3;
/** Skills and officers each train from level 1 through this cap. */
export const SKILL_MAX_LEVEL = 10;
export const OFFICER_MAX_LEVEL = 10;
/**
 * Flat bonuses (fleet slots, espionage detail, queue slots) stay at the
 * level-1 amount for this many levels, then step up by the same amount.
 * Level 1 matches the old single unlock. Level 10 is four steps.
 */
export const FLAT_BONUS_LEVELS_PER_STEP = 3;
/** Anomaly Forge: −8% ship build time per level. */
export const ANOMALY_FORGE_SHIP_TIME_PER = 0.08;

/** Round 3 — Rig Foundry: −15% build time per level, floor ×0.10. */
export const RIG_FOUNDRY_TIME_PER_LEVEL = 0.15;
export const RIG_FOUNDRY_TIME_FLOOR = 0.1;
/** Chrono Lathe also requires Rig Foundry this level. */
export const CHRONO_LATHE_RIG_FOUNDRY_REQ = 10;
/** Mantle Loom: +fieldsCap per level; always occupies 1 field. */
export const MANTLE_LOOM_FIELDS_PER_LEVEL = 5;
export const MANTLE_LOOM_FIELDS_USED = 1;
/** Mantle Loom gates. */
export const MANTLE_LOOM_SOLAR_REQ = 5;
export const MANTLE_LOOM_LAB_REQ = 3;
/** Rig Foundry gate. */
export const RIG_FOUNDRY_SHIPYARD_REQ = 2;

/** Slot → temperature K (v1). Slot 8 = 90K baseline for solar. */
export const SLOT_TEMPERATURE_K: Readonly<Record<number, number>> = {
  1: 220,
  2: 200,
  3: 180,
  4: 160,
  5: 140,
  6: 120,
  7: 100,
  8: 90,
  9: 80,
  10: 70,
  11: 60,
  12: 50,
  13: 40,
  14: 30,
  15: 20,
};
export const SOLAR_TEMP_BASELINE_K = 90;

/** Class change Starshards: 200,000 + 100,000 × priorChangeCount. */
export const CLASS_CHANGE_BASE_COST = 200_000;
export const CLASS_CHANGE_COST_PER_PRIOR = 100_000;
/** 7-day wall-clock cooldown after a paid class change. */
export const CLASS_CHANGE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

export const PLAYER_CLASS_ORDER: readonly PlayerClassId[] = [
  "miner",
  "explorer",
  "fleeter",
  "expansionist",
] as const;

export const PLAYER_CLASS_BONUSES: Readonly<
  Record<
    PlayerClassId,
    {
      name: string;
      mineOutput: number;
      energyOutput: number;
      defensePower: number;
      defenseBuildTime: number;
      expeditionYield: number;
      researchTime: number;
      probeSpeed: number;
      expeditionSlots: number;
      attack: number;
      fleetSpeed: number;
      shipBuildTime: number;
      fleetSlots: number;
      colonySlots: number;
      colonyShipSpeed: number;
      buildingBuildTime: number;
      jumpGateCooldown: number;
      /** Debris multiplier when this class fights a different player class. */
      debrisVsOtherClass: number;
      /** Extra max fields on colonies (not the homeworld). Read-time only. */
      colonyFields: number;
      /** Fleet speed when origin and target are both this player's worlds. */
      ownWorldFleetSpeed: number;
    }
  >
> = {
  miner: {
    name: "Miner",
    mineOutput: 1.12,
    energyOutput: 1.1,
    defensePower: 1.1,
    defenseBuildTime: 0.9,
    expeditionYield: 1,
    researchTime: 1,
    probeSpeed: 1,
    expeditionSlots: 0,
    attack: 1,
    fleetSpeed: 1,
    shipBuildTime: 1,
    fleetSlots: 0,
    colonySlots: 0,
    colonyShipSpeed: 1,
    buildingBuildTime: 1,
    jumpGateCooldown: 1,
    debrisVsOtherClass: 1,
    colonyFields: 0,
    ownWorldFleetSpeed: 1,
  },
  explorer: {
    name: "Explorer",
    mineOutput: 1,
    energyOutput: 1,
    defensePower: 1,
    defenseBuildTime: 1,
    expeditionYield: 1.2,
    researchTime: 0.9,
    probeSpeed: 1.25,
    expeditionSlots: 2,
    attack: 1,
    fleetSpeed: 1,
    shipBuildTime: 1,
    fleetSlots: 0,
    colonySlots: 0,
    colonyShipSpeed: 1,
    buildingBuildTime: 1,
    jumpGateCooldown: 1,
    debrisVsOtherClass: 1.1,
    colonyFields: 0,
    ownWorldFleetSpeed: 1,
  },
  fleeter: {
    name: "Fleeter",
    mineOutput: 1,
    energyOutput: 1,
    defensePower: 1,
    defenseBuildTime: 1,
    expeditionYield: 1,
    researchTime: 1,
    probeSpeed: 1,
    expeditionSlots: 0,
    attack: 1.08,
    fleetSpeed: 1.1,
    shipBuildTime: 0.9,
    fleetSlots: 2,
    colonySlots: 0,
    colonyShipSpeed: 1,
    buildingBuildTime: 1,
    jumpGateCooldown: 1,
    debrisVsOtherClass: 1,
    colonyFields: 0,
    ownWorldFleetSpeed: 1,
  },
  expansionist: {
    name: "Expansionist",
    mineOutput: 1,
    energyOutput: 1,
    defensePower: 1,
    defenseBuildTime: 1,
    expeditionYield: 1,
    researchTime: 1,
    probeSpeed: 1,
    expeditionSlots: 0,
    attack: 1,
    fleetSpeed: 1,
    shipBuildTime: 1,
    fleetSlots: 0,
    colonySlots: 2,
    colonyShipSpeed: 1.15,
    buildingBuildTime: 0.95,
    jumpGateCooldown: 0.85,
    debrisVsOtherClass: 1,
    colonyFields: 50,
    ownWorldFleetSpeed: 1.2,
  },
};

export const ALLIANCE_CLASS_ORDER: readonly AllianceClassId[] = [
  "destroyer",
  "builder",
  "explorer",
] as const;

export const ALLIANCE_CLASS_BONUSES: Readonly<
  Record<
    AllianceClassId,
    {
      name: string;
      fleetSpeed: number;
      shipShield: number;
      shipWeapon: number;
      shipCost: number;
      shipTime: number;
      loot: number;
      buildingCost: number;
      buildingTime: number;
      empireMissionSpeed: number;
      /** Hull, armor, and shields of defenses (not ships). */
      defenseStat: number;
      mineOutput: number;
      expeditionAmount: number;
      /** Shift the expedition roll toward good outcomes (and away from bad). */
      expeditionRollShift: number;
      colonyFieldMult: number;
      recyclerSpeed: number;
    }
  >
> = {
  destroyer: {
    name: "Destroyer's",
    fleetSpeed: 1.05,
    shipShield: 1.05,
    shipWeapon: 1,
    shipCost: 0.95,
    shipTime: 0.95,
    loot: 1.1,
    buildingCost: 1,
    buildingTime: 1,
    empireMissionSpeed: 1,
    defenseStat: 1,
    mineOutput: 1,
    expeditionAmount: 1,
    expeditionRollShift: 0,
    colonyFieldMult: 1,
    recyclerSpeed: 1,
  },
  builder: {
    name: "Builder's",
    fleetSpeed: 1,
    shipShield: 0.95,
    shipWeapon: 0.95,
    shipCost: 1,
    shipTime: 1,
    loot: 1,
    buildingCost: 0.9,
    buildingTime: 0.9,
    empireMissionSpeed: 1.45,
    defenseStat: 1.05,
    mineOutput: 1.05,
    expeditionAmount: 1,
    expeditionRollShift: 0,
    colonyFieldMult: 1,
    recyclerSpeed: 1,
  },
  explorer: {
    name: "Explorer's",
    fleetSpeed: 1,
    shipShield: 1,
    shipWeapon: 1,
    shipCost: 1,
    shipTime: 1,
    loot: 1,
    buildingCost: 1,
    buildingTime: 1,
    empireMissionSpeed: 1,
    defenseStat: 1,
    mineOutput: 1,
    expeditionAmount: 1.05,
    expeditionRollShift: 5,
    colonyFieldMult: 1.05,
    recyclerSpeed: 1.1,
  },
};

/** ========== Pirates + Aliens (Micah redesign 2026-10-14) ==========
 * Constant names fixed by docs/design/round2-contract.md §5–5b.
 * Magnitudes are v1 placeholders except Micah overrides (75 per galaxy / hourly / 0 aliens).
 */

export const PIRATE_MAX_LEVEL = 100;
/** @deprecated Alias — prefer PIRATE_MAX_LEVEL. */
export const PIRATE_LEVEL_CAP = PIRATE_MAX_LEVEL;
/** @deprecated Alias of PIRATE_MAX_LEVEL (tier === level). */
export const PIRATE_TIER_CAP = PIRATE_MAX_LEVEL;

export const PIRATE_LEVEL_GROWTH_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** @deprecated Prefer PIRATE_LEVEL_GROWTH_INTERVAL_MS. */
export const PIRATE_GROWTH_INTERVAL_MS = PIRATE_LEVEL_GROWTH_INTERVAL_MS;

/** Living non-boss pirate bases allowed in one galaxy. */
export const PIRATE_BASES_PER_GALAXY = 75;
/**
 * Universe living cap is this value times `MAP_GALAXIES`
 * (`PIRATE_TARGET_BASE_COUNT` in catalog.ts). Not a flat 200.
 */

/** A base will not raid the same target again until this elapses. */
export const PIRATE_SAME_TARGET_COOLDOWN_MS = 4 * 60 * 60 * 1000;

/** Once per 360 minutes; each base rolls nextRaidAt = periodStart + offset. */
export const PIRATE_RAID_PERIOD_MS = 360 * 60 * 1000;
/** Wall-clock gap of the thirty-minute maintenance cron. */
export const MAINTENANCE_INTERVAL_MS = 30 * 60 * 1000;
/**
 * Overdue outbound pirate raids kept per base. A raid is overdue only after
 * it has been due for more than one maintenance interval. Micah 2026-11-22.
 */
export const PIRATE_MAX_OVERDUE_RAIDS_PER_BASE = 1;
/** Kept per target planet after the per-base cap. Oldest arrivals win. */
export const PIRATE_MAX_OVERDUE_RAIDS_PER_PLANET = 3;
export const PIRATE_FATIGUE_WINDOW_MS = 2 * 60 * 60 * 1000;
export const PIRATE_FATIGUE_FIRST_HITS = 5;
export const PIRATE_FATIGUE_EXTRA_HITS = 3;
export const PIRATE_FATIGUE_MULT = 0.5;
/** Stretch / skip factor so pirate-vs-pirate is slightly less often. */
export const PIRATE_VS_PIRATE_RAID_PERIOD_MULT = 1.25;
/** @deprecated Prefer PIRATE_RAID_PERIOD_MS. */
export const NPC_RAID_PERIOD_MS = PIRATE_RAID_PERIOD_MS;
/** @deprecated */
export const PIRATE_RAID_INTERVAL_MIN_MS = PIRATE_RAID_PERIOD_MS;
/** @deprecated */
export const PIRATE_RAID_INTERVAL_MAX_MS = PIRATE_RAID_PERIOD_MS;

export const PIRATE_FREE_SPAWN_INTERVAL_MS = 3 * 60 * 60 * 1000;
export const PIRATE_FREE_SHIP_BASE = 10;
export const PIRATE_FREE_SHIP_PER_LEVEL = 5;
/** @deprecated Prefer PIRATE_FREE_SHIP_*. */
export const PIRATE_FREE_SPAWN_BASE = PIRATE_FREE_SHIP_BASE;
/** @deprecated Prefer PIRATE_FREE_SHIP_*. */
export const PIRATE_FREE_SPAWN_PER_LEVEL = PIRATE_FREE_SHIP_PER_LEVEL;

export const PIRATE_FREE_DEFENSE_BASE = 5;
export const PIRATE_FREE_DEFENSE_PER_LEVEL = 2;
export const PIRATE_LEVEL_DEFENSE_BASE = 3;
export const PIRATE_LEVEL_DEFENSE_PER_LEVEL = 1;

/** Composition weights (relative). Ids must be DefenseId / ShipId. */
export const PIRATE_FREE_SHIP_COMPOSITION: Readonly<Record<string, number>> = {
  scout: 7,
  interceptor: 3,
};
export const PIRATE_FREE_DEFENSE_COMPOSITION: Readonly<Record<string, number>> = {
  laserBattery: 5,
  needleTurret: 3,
  arcLattice: 1,
};
export const PIRATE_LEVEL_DEFENSE_COMPOSITION: Readonly<Record<string, number>> = {
  laserBattery: 4,
  needleTurret: 3,
  arcLattice: 2,
  kineticFence: 1,
  flakCurtain: 1,
  pulseBastion: 1,
  rippleArray: 1,
  gaussRail: 1,
  ionSheath: 1,
  emberMortar: 1,
  plasmaSpire: 1,
  siegeBlockade: 1,
  voidWard: 1,
  crownAegis: 1,
};

export const PIRATE_SPLIT_LEVEL = 25;
export const PIRATE_SPLIT_CHILD_COUNT = 2;
export const PIRATE_SPLIT_CHILD_LEVEL = 1;
export const PIRATE_SPLIT_NEARBY_SYSTEM_RADIUS = 5;

export const PIRATE_EXCLUDED_SHIP_IDS = [
  "worldEater",
  "swarmMothership",
  "voidforgeTitan",
] as const;

/** After player destroy: respawn delay elsewhere (inclusive range). */
export const PIRATE_RESPAWN_DELAY_MIN_MS = 12 * 60 * 60 * 1000;
export const PIRATE_RESPAWN_DELAY_MAX_MS = 36 * 60 * 60 * 1000;

/** Seasonal pirate boss event timing and rewards. */
export const PIRATE_BOSS_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
export const PIRATE_BOSS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const PIRATE_BOSS_TIER = 50;
export const PIRATE_BOSS_STARSHARD_REWARD_MULT = 10;
export const PIRATE_BOSS_RESOURCE_REWARD_MULT = 10;
export const PIRATE_BOSS_MOTHERSHIPS = 25;

/** Share of total boss damage. Top 1 is also paid to rank 1 regardless of share. */
export const PIRATE_BOSS_TIERS = {
  top1: {
    id: "top1",
    minShare: 1,
    starshards: 500,
    resources: { metal: 100_000, crystal: 50_000, deuterium: 25_000 },
  },
  top10: {
    id: "top10",
    minShare: 0.1,
    starshards: 150,
    resources: { metal: 40_000, crystal: 20_000, deuterium: 10_000 },
  },
  participant: {
    id: "participant",
    minShare: 0.01,
    starshards: 40,
    resources: { metal: 10_000, crystal: 5_000, deuterium: 2_500 },
  },
} as const;

/** Starshards: destroy base = base + per-tier; win defense vs pirate raid. */
export const PIRATE_DESTROY_STARSHARDS_BASE = 40;
export const PIRATE_DESTROY_STARSHARDS_PER_TIER = 5;
export const PIRATE_DEFENSE_WIN_STARSHARDS = 10;

/** Starshard reward multipliers (item B7-07). */
export const PIRATE_STARSHARD_REWARD_MULT = 0.01;
export const ALIEN_STARSHARD_REWARD_MULT = 0.02;
export const EXPEDITION_STARSHARD_REWARD_MULT = 0.05;

/**
 * Scripted derelict for a commander's first resolved expedition.
 * Flat amounts. Class, relic, and alliance yield do not scale them,
 * so the story card stays exact.
 */
export const FIRST_EXPEDITION_CARGO = {
  metal: 2_000,
  crystal: 1_200,
  deuterium: 400,
} as const;

/** Starter hulls that power up with the derelict. */
export const FIRST_EXPEDITION_SHIPS: Partial<Record<ShipId, number>> = {
  scout: 2,
  hauler: 1,
};

/**
 * Soft cap for NPC raid detachment vs small empires:
 * raid power ≤ defenderPower × factor + floor.
 */
export const PIRATE_RAID_POWER_FACTOR = 1.4;
export const PIRATE_RAID_POWER_FACTOR_PLAYER = 0.70;
export const PIRATE_RAID_POWER_FLOOR = 40;
/**
 * Level term on the pirate raid power factor.
 * effective = baseFactor * (1 + PIRATE_RAID_LEVEL_POWER_BONUS * (level / PIRATE_MAX_LEVEL)).
 * Level 0 keeps baseFactor. Level PIRATE_MAX_LEVEL is 1.5× baseFactor.
 * Aliens do not use this bonus.
 */
export const PIRATE_RAID_LEVEL_POWER_BONUS = 0.5;
/**
 * Ordinary pirate hangar templates and free-spawn ship counts.
 * Raid detachments are drawn from that hangar, so they inherit this cut.
 * Seasonal boss hangar (PIRATE_BOSS_TIER / PIRATE_BOSS_MOTHERSHIPS) is exempt.
 * Does not change PIRATE_BOSS_TIERS payouts.
 */
export const PIRATE_STRENGTH_MULT = 0.5;
/**
 * Distance reference for pirate player-planet pick weight.
 * distanceWeight = 1 / (1 + (coordDistance / PIRATE_RAID_DISTANCE_REF)^2).
 * Multiplies relic, fairness, fatigue, deterrence, and cooldown weights.
 * The term itself is never zero. Aliens do not use it.
 */
export const PIRATE_RAID_DISTANCE_REF = 400;
/**
 * Hide the fleet-save reminder when a hostile raid arrives in this long or sooner.
 * The player still has to send; this only gates the suggestion.
 */
export const FLEET_SAVE_MIN_LEAD_MS = 60_000;

/** Background poll while a fleet, build, research job, or hostile inbound is due soon. */
export const POLL_INTERVAL_MS = 30_000;
/** Background poll when nothing of the player's is due inside POLL_DUE_SOON_MS. */
export const POLL_INTERVAL_QUIET_MS = 90_000;
/** Horizon that keeps the shorter poll. */
export const POLL_DUE_SOON_MS = 90_000;
/** Client retry while the universe seed cursor is still open. */
export const SEED_RETRY_MS = 50;
/** Cached highscore board. A highscore-page read refreshes it when older than this. */
export const HIGHSCORE_CACHE_MS = 5 * 60 * 1000;
/** Messages and reports older than this are deleted a few rows at a time on writes. */
export const MESSAGE_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;
/** Rows removed per write. Stays under the D1 multi-row cap when deleted in fives. */
export const RETENTION_BATCH = 24;
export const PIRATE_TECH_OFFSET = 3;

/** Max catch-up raid firings per base per tick (lazy Hobby path). */
export const NPC_RAID_CATCHUP_MAX = 24;
/** Max AI bases visited by one budgeted grow or raid slice. */
export const NPC_AI_BATCH_SIZE = 50;
/** Wall-clock period used to alternate grow and raid-only NPC slices. */
export const NPC_AI_SLICE_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Workers free plan allows 10ms of CPU per request. These caps spread a
 * long-idle catch-up across later requests. Vercel does not install a
 * tick budget, so it still runs the full tick. See docs/cloudflare.md.
 */
export const WORKERS_TICK_RAID_BUDGET = 2;
export const WORKERS_TICK_LEVELUP_BUDGET = 40;
export const WORKERS_TICK_FLEET_BUDGET = 2;
export const MAINTENANCE_TICK_FLEET_BUDGET = 96;
export const SCHEDULED_PASS_TOTAL_BUDGET_MS = 300;
export const SCHEDULED_PASS_SAVE_RESERVE_MS = 55;
export const WORKERS_TICK_DRIFT_BUDGET = 8;
/** Systems of asteroids + minis visited per Workers request. */
export const WORKERS_TICK_SEED_SYSTEMS = 8;
/** Stop a seed slice after this many new mini bodies. */
export const WORKERS_TICK_SEED_MINIS = 1;
/** Pirate bases placed per Workers request once the map scan finishes. */
export const WORKERS_TICK_SEED_PIRATES = 4;
/** Stop a seed slice before this much wall time so the request stays under 10 ms CPU. */
export const WORKERS_SEED_SLICE_MS = 4;

/**
 * Npc-job level-ups, applied on grow slices. Raid count stays derived in
 * catalog.ts from the living pirate cap (`NPC_JOB_RAID_BUDGET`) and is
 * spent on raid slices only.
 */
export const NPC_JOB_LEVELUP_BUDGET = 80;
export const NPC_JOB_FLEET_BUDGET = 8;

/* ---- Aliens ---- */

export const ALIEN_INITIAL_BASE_COUNT = 0;
/** 0.001% per expedition. */
export const ALIEN_EXPEDITION_FIND_CHANCE = 0.00001;
export const ALIEN_SETTLE_SLOT = 1;
export const ALIEN_BUILDUP_MS = 4 * 60 * 60 * 1000;
export const ALIEN_MAX_LEVEL = 100;
export const ALIEN_SPLIT_LEVEL = 50;
export const ALIEN_SPLIT_CHILD_COUNT = 2;
export const ALIEN_SPLIT_CHILD_LEVEL = 1;
export const ALIEN_SPLIT_NEARBY_SYSTEM_RADIUS = 5;
export const ALIEN_RAID_PERIOD_MS = 60 * 60 * 1000;
export const ALIEN_VS_ALIEN_RAID_PERIOD_MULT = 1.25;
export const ALIEN_FREE_SPAWN_INTERVAL_MS = 3 * 60 * 60 * 1000;
export const ALIEN_STRENGTH_MULT = 1.5;
export const ALIEN_FREE_SHIP_BASE = 15;
export const ALIEN_FREE_SHIP_PER_LEVEL = 8;
export const ALIEN_FREE_DEFENSE_BASE = 8;
export const ALIEN_FREE_DEFENSE_PER_LEVEL = 3;
export const ALIEN_LEVEL_DEFENSE_BASE = 5;
export const ALIEN_LEVEL_DEFENSE_PER_LEVEL = 2;
export const ALIEN_MAX_BASE_COUNT = 12;
export const ALIEN_TECH_ABOVE_TOP_PLAYER = 1;
export const ALIEN_EXCLUDED_SHIP_IDS = PIRATE_EXCLUDED_SHIP_IDS;

export const ALIEN_FREE_SHIP_COMPOSITION: Readonly<Record<string, number>> = {
  scout: 6,
  interceptor: 4,
};
export const ALIEN_FREE_DEFENSE_COMPOSITION: Readonly<Record<string, number>> = {
  laserBattery: 4,
  needleTurret: 3,
  arcLattice: 2,
  flakCurtain: 1,
};
export const ALIEN_LEVEL_DEFENSE_COMPOSITION: Readonly<Record<string, number>> =
  PIRATE_LEVEL_DEFENSE_COMPOSITION;

/** @deprecated Prefer ALIEN_EXPEDITION_FIND_CHANCE. */
export const ALIEN_FIND_CHANCE_DENOM = Math.round(1 / ALIEN_EXPEDITION_FIND_CHANCE);
/** @deprecated Prefer ALIEN_MAX_BASE_COUNT. */
export const ALIEN_MAX_LIVING = ALIEN_MAX_BASE_COUNT;
/** @deprecated Prefer ALIEN_STRENGTH_MULT. */
export const ALIEN_SHIP_MULT = ALIEN_STRENGTH_MULT;
/** @deprecated Prefer ALIEN_STRENGTH_MULT. */
export const ALIEN_DEFENSE_MULT = ALIEN_STRENGTH_MULT;
/** @deprecated Prefer ALIEN_STRENGTH_MULT. */
export const ALIEN_FREE_SPAWN_MULT = ALIEN_STRENGTH_MULT;
/** @deprecated Prefer ALIEN_TECH_ABOVE_TOP_PLAYER. */
export const ALIEN_TECH_TOP_PLUS = ALIEN_TECH_ABOVE_TOP_PLAYER;
/** @deprecated Prefer ALIEN_MAX_LEVEL. */
export const ALIEN_LEVEL_CAP = ALIEN_MAX_LEVEL;

/** Fold Bridge base cooldown (wall-clock). Class / Beacon multiply. */
export const JUMP_GATE_BASE_COOLDOWN_MS = 300_000;

/** Class ship effect constants. */
export const VAULT_SCOUT_YIELD_PER = 0.05;
export const VAULT_SCOUT_YIELD_CAP = 10;
export const ASTROLABE_RESEARCH_TIME = 0.92;
export const SPOIL_SKIMMER_DEBRIS_FRAC = 0.15;
export const LINE_DRUMMER_SPEED_PER = 0.02;
export const LINE_DRUMMER_SPEED_CAP = 10;
export const VEIN_ANCHOR_MINE_PER = 0.03;
export const VEIN_ANCHOR_MINE_CAP = 10;
export const GRID_STAKE_ENERGY_PER = 0.04;
export const GRID_STAKE_ENERGY_CAP = 10;
export const FRONTIER_BEACON_JUMP_CD = 0.75;

/** Monthly season scoring. Calendar month is UTC `YYYY-MM`. */
export const SEASON_COMBAT_WIN = 10;
export const SEASON_COMBAT_PVE_WIN = 3;
/** Economy points = resources spent on completed buildings, ships, defenses, and research / this. */
export const SEASON_ECONOMY_SPEND_DIV = 1000;
export const SEASON_LEADERBOARD_TOP = 20;
export const SEASON_REWARD_TOP_N = 5;

/** Foundation Ark bootstrap building levels on successful colonize. */
export const FOUNDATION_ARK_BOOTSTRAP: Readonly<
  Partial<Record<BuildingId, number>>
> = {
  metalMine: 5,
  crystalMine: 5,
  deutSynth: 5,
  solarPlant: 5,
  metalStorage: 5,
  crystalStorage: 5,
  deutTank: 5,
  rigFoundry: 6,
};

/** Alliances foundation (backlog #7) — friends-scale social groups. */
export const ALLIANCE_TAG_MIN = 2;
export const ALLIANCE_TAG_MAX = 4;
export const ALLIANCE_NAME_MIN = 3;
export const ALLIANCE_NAME_MAX = 30;
export const ALLIANCE_MAX_MEMBERS = 16;
export const ALLIANCE_MAX_OFFICERS = 3;
export const ALLIANCE_CREATE_MIN_POINTS = 0;
/** Pending join requests stored on one alliance. */
export const ALLIANCE_PENDING_REQUEST_CAP = 20;
/** NAP and war rows stored on one alliance. */
export const ALLIANCE_RELATION_CAP = 20;
/** Alliance rank rows kept on the cached board. */
export const ALLIANCE_RANK_CAP = 100;
/** Category highscore rows kept on each cached board. */
export const HIGHSCORE_CATEGORY_CAP = 100;
/** Default join mode when creating an alliance. */
export const ALLIANCE_JOIN_MODE_DEFAULT: "open" | "invite" | "request" = "open";
/** Public recruitment blurb. Optional; older saves omit it. */
export const ALLIANCE_RECRUITMENT_BLURB_MAX = 160;
/** Note shown when a commander opens a request-mode apply. Optional. */
export const ALLIANCE_APPLICATION_NOTE_MAX = 400;

/** Cost of alliance research level 1 (from level 0). Each later level multiplies by the growth. */
export const ALLIANCE_RESEARCH_BASE_COST = {
  metal: 400_000,
  crystal: 200_000,
  deuterium: 100_000,
} as const;

/** Level L → L+1 costs base × growth^L, floored per resource. */
export const ALLIANCE_RESEARCH_COST_GROWTH = 1.45;

/** Newest donations kept on one alliance. Older rows drop off. */
export const ALLIANCE_DONATION_LOG_CAP = 50;

/** How long a member, including the founder, waits after joinedAt before donating. */
export const ALLIANCE_DONATE_TENURE_MS = 86_400_000;

/** After a hostile fight on a planet, donations from that planet wait this long. */
export const ALLIANCE_DONATE_ATTACK_LOCK_MS = 600_000;

const WAR_DAY_MS = 24 * 60 * 60 * 1000;

/** Scored war length. Either side can win when the clock runs out. */
export const WAR_DURATION_MS = 7 * WAR_DAY_MS;
/** |A − B| ≤ this × max(A, B) is a tie. 0–0 is a tie. */
export const WAR_TIE_MARGIN = 0.05;
/** Alliances on one side, including the original lead. */
export const WAR_MAX_ALLIANCES_PER_SIDE = 4;
/** Unanswered join requests drop off. */
export const WAR_JOIN_REQUEST_TTL_MS = WAR_DAY_MS;
/** War capitals drift on this interval instead of the 6h mini drift. */
export const WAR_CAPITAL_DRIFT_INTERVAL_MS = 12 * 60 * 60 * 1000;
/** Capturing or destroying a war capital scores this × invested cost once. */
export const WAR_CAPITAL_LOSS_MULT = 20;
/** Own members flying to their alliance capital during a war. Outbound only. */
export const WAR_CAPITAL_FRIENDLY_SPEED_MULT = 1.5;
/** Share of the losing lead alliance's treasury paid to the winning lead. */
export const WAR_SPOILS_SHARE = 0.25;
/** After any war, before that alliance may declare or join another. */
export const WAR_DECLARE_COOLDOWN_MS = WAR_DAY_MS;
/** Losing side cannot be declared on. Declaring a war clears it early. */
export const WAR_LOSER_IMMUNITY_MS = 5 * WAR_DAY_MS;
/** No hostile launch between the two sides. */
export const WAR_POST_TRUCE_MS = 5 * WAR_DAY_MS;
/** Membership stays locked this long after the war ends. */
export const WAR_MEMBERSHIP_LOCK_AFTER_MS = 5 * WAR_DAY_MS;
/** Losing-side research bonuses stay reduced until this long after the end. */
export const WAR_DEFEAT_PENALTY_MS = 7 * WAR_DAY_MS;
/** Scales the research bonus portion only. +10% becomes +7.5%. */
export const WAR_DEFEAT_RESEARCH_FACTOR = 0.75;
/** Newest finished wars kept on one alliance. */
export const WAR_PAST_WARS_CAP = 10;
/** Greatest-wars hall length. Wars under the battle minimum are omitted. */
export const WAR_HALL_LIMIT = 5;
export const WAR_HALL_MIN_BATTLES = 3;

export const ALLIANCE_RESEARCH_ORDER = [
  "allianceWeapons",
  "allianceShields",
  "allianceArmor",
  "allianceDrives",
  "allianceCargo",
  "allianceFuel",
] as const satisfies readonly AllianceResearchId[];

/**
 * Linear per-level bonuses. The cost grows exponentially, so there is no hard max.
 * `add` is `1 + perLevel × level × factor`. `fuel` is `1 / (1 + perLevel × level × factor)`.
 */
export const ALLIANCE_RESEARCH: Readonly<
  Record<
    AllianceResearchId,
    {
      name: string;
      category: "Combat" | "Fleet";
      perLevel: number;
      mode: "add" | "fuel";
      appliesTo: string;
    }
  >
> = {
  allianceWeapons: {
    name: "Weapons",
    category: "Combat",
    perLevel: 0.01,
    mode: "add",
    appliesTo: "ship weapons",
  },
  allianceShields: {
    name: "Shields",
    category: "Combat",
    perLevel: 0.01,
    mode: "add",
    appliesTo: "ship shields",
  },
  allianceArmor: {
    name: "Armor",
    category: "Combat",
    perLevel: 0.01,
    mode: "add",
    appliesTo: "ship armor and hull",
  },
  allianceDrives: {
    name: "Drives",
    category: "Fleet",
    perLevel: 0.01,
    mode: "add",
    appliesTo: "fleet speed",
  },
  allianceCargo: {
    name: "Cargo",
    category: "Fleet",
    perLevel: 0.02,
    mode: "add",
    appliesTo: "cargo capacity",
  },
  allianceFuel: {
    name: "Fuel",
    category: "Fleet",
    perLevel: 0.02,
    mode: "fuel",
    appliesTo: "fuel cost",
  },
};

/**
 * Newbie protection (Micah CHANGE #15): empire points below this are
 * protected from player raids and pirate NPC raids. Ends permanently
 * once empire points reach the threshold (no re-entry).
 */
export const NEWBIE_PROTECTION_POINTS = 2500;

/**
 * Player trade market (resource for resource, not Starshards).
 * 3 metal = 2 crystal = 1 deuterium, same weights the merchant notes use.
 */
export const PLAYER_TRADE_MIN_AMOUNT = 1000;
export const PLAYER_TRADE_FEE_PERCENT = 10;
export const PLAYER_TRADE_EXPIRE_MS = 48 * 60 * 60 * 1000;
export const PLAYER_TRADE_MAX_OPEN_PER_PLAYER = 3;
export const PLAYER_TRADE_MAX_OPEN_TOTAL = 100;
/** Metal-equivalent a commander may receive from accepts per UTC day. */
export const PLAYER_TRADE_DAILY_ACCEPT_VALUE_CAP = 1_000_000;
export const PLAYER_TRADE_METAL_WEIGHT = 1;
export const PLAYER_TRADE_CRYSTAL_WEIGHT = 1.5;
export const PLAYER_TRADE_DEUTERIUM_WEIGHT = 3;
/** Expired offers refunded per advanceUniverse call. The book is at most 100. */
export const PLAYER_TRADE_EXPIRE_PER_TICK = 20;

/**
 * Pirate raid fairness (Micah CHANGE #18): players under this empire
 * points total get a reduced pick weight after each successful pirate
 * raid that UTC day. Does not apply to aliens.
 */
export const PIRATE_FAIRNESS_POINTS_MAX = 100_000;
/** Additive penalty per successful pirate raid that day (1% of original). */
export const PIRATE_FAIRNESS_PENALTY_PER_RAID = 0.01;

/**
 * Raid deterrence (Micah B7-04): NPC pirate raid chance drops by 0.5 percentage points
 * per full 1,500 ships+defenses on that planet; alien drops by 0.5 percentage points
 * per full 3,000 ships+defenses. Floor 3%.
 */
export const PIRATE_RAID_DETERRENCE_STEP_UNITS = 1500;
export const PIRATE_RAID_DETERRENCE_PENALTY = 0.005;
export const ALIEN_RAID_DETERRENCE_STEP_UNITS = 3000;
export const ALIEN_RAID_DETERRENCE_PENALTY = 0.005;
export const NPC_RAID_DETERRENCE_FLOOR = 0.03;
/** ACS / Joint Strike (backlog #8) — same-alliance synced raids. */
export const ACS_MAX_FLEETS = 8;
export const ACS_JOIN_WINDOW_MS = 15 * 60 * 1000;
export const ACS_HOLD_MAX_MS = 30 * 60 * 1000;
export const ACS_MIN_FLEETS_TO_RESOLVE = 1;
/** Drop resolved/cancelled ACS groups after this age on tick. */
export const ACS_GROUP_PRUNE_MS = 24 * 60 * 60 * 1000;
/** Daily login resource rewards granted to currently selected (or home) planet. */
export const DAILY_LOGIN_METAL = 2_000;
export const DAILY_LOGIN_CRYSTAL = 1_000;
export const DAILY_LOGIN_DEUTERIUM = 500;

/**
 * Daily / weekly goals. Targets and rewards live here so balance edits
 * do not touch rules code. Display titles are original (no underscores).
 */
export type GoalMetric =
  | "pirateWin"
  | "expedition"
  | "buildingUpgrade"
  | "researchComplete"
  | "shipBuild";

export interface GoalTuning {
  id: string;
  cadence: GoalCadence;
  metric: GoalMetric;
  title: string;
  detail: string;
  target: number;
  starshards: number;
  metal: number;
  crystal: number;
  deuterium: number;
}

export const GOAL_DAILY_PIRATE_WINS = 3;
export const GOAL_DAILY_PIRATE_STARSHARDS = 25;
export const GOAL_DAILY_EXPEDITIONS = 5;
export const GOAL_DAILY_EXPEDITION_METAL = 2_000;
export const GOAL_DAILY_EXPEDITION_CRYSTAL = 1_000;
export const GOAL_DAILY_EXPEDITION_DEUTERIUM = 500;

export const GOAL_DAILY_BUILDINGS = 3;
export const GOAL_DAILY_BUILDING_METAL = 1_500;
export const GOAL_DAILY_BUILDING_CRYSTAL = 750;
export const GOAL_DAILY_BUILDING_DEUTERIUM = 250;

export const GOAL_DAILY_RESEARCH = 1;
export const GOAL_DAILY_RESEARCH_STARSHARDS = 15;

export const GOAL_DAILY_SHIPS = 10;
export const GOAL_DAILY_SHIP_METAL = 2_500;
export const GOAL_DAILY_SHIP_CRYSTAL = 1_250;
export const GOAL_DAILY_SHIP_DEUTERIUM = 500;

export const GOAL_WEEKLY_PIRATE_WINS = 12;
export const GOAL_WEEKLY_PIRATE_STARSHARDS = 100;
export const GOAL_WEEKLY_EXPEDITIONS = 20;
export const GOAL_WEEKLY_EXPEDITION_METAL = 12_000;
export const GOAL_WEEKLY_EXPEDITION_CRYSTAL = 6_000;
export const GOAL_WEEKLY_EXPEDITION_DEUTERIUM = 3_000;

export const GOAL_WEEKLY_BUILDINGS = 12;
export const GOAL_WEEKLY_BUILDING_METAL = 9_000;
export const GOAL_WEEKLY_BUILDING_CRYSTAL = 4_500;
export const GOAL_WEEKLY_BUILDING_DEUTERIUM = 1_500;

export const GOAL_WEEKLY_RESEARCH = 4;
export const GOAL_WEEKLY_RESEARCH_STARSHARDS = 60;

export const GOAL_WEEKLY_SHIPS = 40;
export const GOAL_WEEKLY_SHIP_METAL = 15_000;
export const GOAL_WEEKLY_SHIP_CRYSTAL = 7_500;
export const GOAL_WEEKLY_SHIP_DEUTERIUM = 3_000;

export const GOALS: readonly GoalTuning[] = [
  {
    id: "dailyPirateWins",
    cadence: "daily",
    metric: "pirateWin",
    title: "Pirate victories",
    detail: "Win pirate fights today. A win is destroying a pirate base or holding your colony against a pirate raid.",
    target: GOAL_DAILY_PIRATE_WINS,
    starshards: GOAL_DAILY_PIRATE_STARSHARDS,
    metal: 0,
    crystal: 0,
    deuterium: 0,
  },
  {
    id: "dailyExpeditions",
    cadence: "daily",
    metric: "expedition",
    title: "Expedition runs",
    detail: "Finish expedition flights today. The outbound arrival counts, including an empty find.",
    target: GOAL_DAILY_EXPEDITIONS,
    starshards: 0,
    metal: GOAL_DAILY_EXPEDITION_METAL,
    crystal: GOAL_DAILY_EXPEDITION_CRYSTAL,
    deuterium: GOAL_DAILY_EXPEDITION_DEUTERIUM,
  },
  {
    id: "dailyBuildingUpgrades",
    cadence: "daily",
    metric: "buildingUpgrade",
    title: "Building upgrades",
    detail: "Finish building upgrades today across your empire.",
    target: GOAL_DAILY_BUILDINGS,
    starshards: 0,
    metal: GOAL_DAILY_BUILDING_METAL,
    crystal: GOAL_DAILY_BUILDING_CRYSTAL,
    deuterium: GOAL_DAILY_BUILDING_DEUTERIUM,
  },
  {
    id: "dailyResearch",
    cadence: "daily",
    metric: "researchComplete",
    title: "Research project",
    detail: "Finish research projects today across your empire.",
    target: GOAL_DAILY_RESEARCH,
    starshards: GOAL_DAILY_RESEARCH_STARSHARDS,
    metal: 0,
    crystal: 0,
    deuterium: 0,
  },
  {
    id: "dailyShips",
    cadence: "daily",
    metric: "shipBuild",
    title: "Fleet construction",
    detail: "Build ships of any type today across your shipyards.",
    target: GOAL_DAILY_SHIPS,
    starshards: 0,
    metal: GOAL_DAILY_SHIP_METAL,
    crystal: GOAL_DAILY_SHIP_CRYSTAL,
    deuterium: GOAL_DAILY_SHIP_DEUTERIUM,
  },
  {
    id: "weeklyPirateWins",
    cadence: "weekly",
    metric: "pirateWin",
    title: "Weekly pirate victories",
    detail: "Win pirate fights this week. A win is destroying a pirate base or holding your colony against a pirate raid.",
    target: GOAL_WEEKLY_PIRATE_WINS,
    starshards: GOAL_WEEKLY_PIRATE_STARSHARDS,
    metal: 0,
    crystal: 0,
    deuterium: 0,
  },
  {
    id: "weeklyExpeditions",
    cadence: "weekly",
    metric: "expedition",
    title: "Weekly expedition runs",
    detail: "Finish expedition flights this week. The outbound arrival counts, including an empty find.",
    target: GOAL_WEEKLY_EXPEDITIONS,
    starshards: 0,
    metal: GOAL_WEEKLY_EXPEDITION_METAL,
    crystal: GOAL_WEEKLY_EXPEDITION_CRYSTAL,
    deuterium: GOAL_WEEKLY_EXPEDITION_DEUTERIUM,
  },
  {
    id: "weeklyBuildingUpgrades",
    cadence: "weekly",
    metric: "buildingUpgrade",
    title: "Weekly building upgrades",
    detail: "Finish building upgrades this week across your empire.",
    target: GOAL_WEEKLY_BUILDINGS,
    starshards: 0,
    metal: GOAL_WEEKLY_BUILDING_METAL,
    crystal: GOAL_WEEKLY_BUILDING_CRYSTAL,
    deuterium: GOAL_WEEKLY_BUILDING_DEUTERIUM,
  },
  {
    id: "weeklyResearch",
    cadence: "weekly",
    metric: "researchComplete",
    title: "Weekly research projects",
    detail: "Finish research projects this week across your empire.",
    target: GOAL_WEEKLY_RESEARCH,
    starshards: GOAL_WEEKLY_RESEARCH_STARSHARDS,
    metal: 0,
    crystal: 0,
    deuterium: 0,
  },
  {
    id: "weeklyShips",
    cadence: "weekly",
    metric: "shipBuild",
    title: "Weekly fleet construction",
    detail: "Build ships of any type this week across your shipyards.",
    target: GOAL_WEEKLY_SHIPS,
    starshards: 0,
    metal: GOAL_WEEKLY_SHIP_METAL,
    crystal: GOAL_WEEKLY_SHIP_CRYSTAL,
    deuterium: GOAL_WEEKLY_SHIP_DEUTERIUM,
  },
];

/**
 * One-time commander tutorial. Order is the checklist order.
 * Completion is evaluated live; these rows are rewards and copy only.
 */
export interface OnboardingStepTuning {
  id: string;
  title: string;
  description: string;
  targetNavPage: OnboardingNavPage;
  metal: number;
  crystal: number;
  deuterium: number;
  starshards: number;
}

/**
 * Mid-game milestones shown after the commander briefing is finished
 * or dismissed. Copy only. Completion is computed on read. No rewards.
 * `jointStrike` is an info card and does not complete.
 */
export const MIDGAME_BRIEFING_CARDS = [
  {
    id: "extraColony",
    title: "First extra colony",
    unlocks:
      "A second world for mines, storage, and fleets. Stellar Cartography, a Colonizer, then an empty galaxy slot.",
    targetNavPage: "galaxy",
  },
  {
    id: "firstMoon",
    title: "First moon",
    unlocks:
      "A moon for Lunar Habitat, System Scanner, and Moon Bridge. Moons form from combat debris at a colony.",
    targetNavPage: "fleets",
  },
  {
    id: "systemScanner",
    title: "System Scanner",
    unlocks:
      "Scans nearby systems for outbound fleets heading to planets and mini planets. Built on a moon.",
    targetNavPage: "buildings",
  },
  {
    id: "moonBridge",
    title: "Moon Bridge",
    unlocks:
      "Near-instant fleet hops between your moons. Both moons need a Moon Bridge.",
    targetNavPage: "buildings",
  },
  {
    id: "jointStrike",
    title: "Joint Strike",
    unlocks:
      "Alliance mates join one attack. The join window is 15 minutes and the hold lasts up to 30 minutes.",
    targetNavPage: "fleets",
  },
] as const satisfies readonly {
  id: string;
  title: string;
  unlocks: string;
  targetNavPage: OnboardingNavPage;
}[];

export type MidgameCardId = (typeof MIDGAME_BRIEFING_CARDS)[number]["id"];

export const ONBOARDING_STEPS: readonly OnboardingStepTuning[] = [
  {
    id: "metalMine1",
    title: "Ore Mine",
    description: "Raise an Ore Mine to level 1 on any world you own.",
    targetNavPage: "buildings",
    metal: 600,
    crystal: 250,
    deuterium: 0,
    starshards: 0,
  },
  {
    id: "solarPlant1",
    title: "Solar Array",
    description: "Raise a Solar Array to level 1 on any world you own.",
    targetNavPage: "buildings",
    metal: 700,
    crystal: 300,
    deuterium: 0,
    starshards: 0,
  },
  {
    id: "crystalMine1",
    title: "Crystalizer",
    description: "Raise a Crystalizer to level 1 on any world you own.",
    targetNavPage: "buildings",
    metal: 800,
    crystal: 400,
    deuterium: 0,
    starshards: 0,
  },
  {
    id: "deutSynth1",
    title: "Deuterium Extractor",
    description: "Raise a Deuterium Extractor to level 1 on any world you own.",
    targetNavPage: "buildings",
    metal: 900,
    crystal: 500,
    deuterium: 250,
    starshards: 0,
  },
  {
    id: "researchLab1",
    title: "First research",
    description: "Build a Research Lab to level 1 and finish any research at level 1.",
    targetNavPage: "research",
    metal: 1_200,
    crystal: 800,
    deuterium: 300,
    starshards: 15,
  },
  {
    id: "shipyardScout1",
    title: "First hull",
    description: "Build a Shipyard to level 1 and field at least one ship in orbit or in a fleet.",
    targetNavPage: "shipyard",
    metal: 1_500,
    crystal: 1_000,
    deuterium: 400,
    starshards: 15,
  },
  {
    id: "firstReconOrExpedition",
    title: "Look outward",
    description: "Finish an expedition, own a Spy Satellite, or complete a scan.",
    targetNavPage: "galaxy",
    metal: 2_000,
    crystal: 1_200,
    deuterium: 600,
    starshards: 20,
  },
  {
    id: "colonyFoundation",
    title: "Colony foundation",
    description: "On one world, reach Ore Mine 4, Crystalizer 3, and Solar Array 3.",
    targetNavPage: "buildings",
    metal: 3_000,
    crystal: 2_000,
    deuterium: 1_000,
    starshards: 50,
  },
];

/**
 * One-time achievements. Rewards are Starshards only and stay small
 * next to the daily and weekly goal payouts. `highscoreRank` uses
 * `target` as the best rank that still counts (10 means 10th or better).
 */
export type AchievementMetric =
  | "moons"
  | "colonies"
  | "shipsDestroyed"
  | "pirateBases"
  | "highscoreRank"
  | "expeditions"
  | "victories"
  | "research"
  | "alliance"
  | "officer"
  | "commanderLevel";

export interface AchievementTuning {
  id: string;
  metric: AchievementMetric;
  title: string;
  detail: string;
  target: number;
  starshards: number;
}

export const ACHIEVEMENTS: readonly AchievementTuning[] = [
  {
    id: "firstMoon",
    metric: "moons",
    title: "First moon",
    detail: "Own a moon.",
    target: 1,
    starshards: 15,
  },
  {
    id: "firstColony",
    metric: "colonies",
    title: "First colony",
    detail: "Own a planet that is not your homeworld and not a moon.",
    target: 1,
    starshards: 15,
  },
  {
    id: "shipsDestroyed1000",
    metric: "shipsDestroyed",
    title: "Thousand hulls",
    detail: "Destroy 1,000 enemy ships. Defenses do not count.",
    target: 1000,
    starshards: 25,
  },
  {
    id: "firstPirateBase",
    metric: "pirateBases",
    title: "Pirate base",
    detail: "Destroy a pirate base.",
    target: 1,
    starshards: 20,
  },
  {
    id: "highscoreTop10",
    metric: "highscoreRank",
    title: "Top 10",
    detail: "Place 10th or better on the commander board, with at least one other commander.",
    target: 10,
    starshards: 20,
  },
  {
    id: "expeditions10",
    metric: "expeditions",
    title: "Ten expeditions",
    detail: "Finish 10 expedition flights. An empty find still counts.",
    target: 10,
    starshards: 15,
  },
  {
    id: "firstVictory",
    metric: "victories",
    title: "First victory",
    detail: "Win a battle.",
    target: 1,
    starshards: 10,
  },
  {
    id: "victories10",
    metric: "victories",
    title: "Ten victories",
    detail: "Win 10 battles.",
    target: 10,
    starshards: 20,
  },
  {
    id: "firstResearch",
    metric: "research",
    title: "First research",
    detail: "Finish any research at level 1.",
    target: 1,
    starshards: 10,
  },
  {
    id: "firstAlliance",
    metric: "alliance",
    title: "Alliance",
    detail: "Join or found an alliance.",
    target: 1,
    starshards: 10,
  },
  {
    id: "officerHired",
    metric: "officer",
    title: "Officer",
    detail: "Hire an officer.",
    target: 1,
    starshards: 10,
  },
  {
    id: "commanderLevel5",
    metric: "commanderLevel",
    title: "Commander level 5",
    detail: "Reach commander level 5.",
    target: 5,
    starshards: 15,
  },
];

export interface SeasonAchievementTierTuning {
  target: number;
  title: string | null;
  skinId: string | null;
}

export interface SeasonAchievementTuning {
  id: string;
  metric: SeasonAchievementMetric;
  title: string;
  detail: string;
  tiers: readonly SeasonAchievementTierTuning[];
}

/**
 * Season-long tracks. Each tier grants a title or a planet skin once.
 * Rewards are cosmetic only: no Starshards, resources, or combat power.
 * Thresholds and cosmetics are defaults for Micah to retune.
 */
export const SEASON_ACHIEVEMENTS: readonly SeasonAchievementTuning[] = [
  {
    id: "seasonExpeditions",
    metric: "expeditions",
    title: "Far-lane runs",
    detail: "Finish expeditions this month. An empty find still counts.",
    tiers: [
      { target: 3, title: "Lane Cadet", skinId: null },
      { target: 8, title: null, skinId: "drift-lane-pennant" },
      { target: 15, title: "Lane Veteran", skinId: null },
      { target: 25, title: null, skinId: "drift-lane-banner" },
    ],
  },
  {
    id: "seasonHulls",
    metric: "shipsDestroyed",
    title: "Hull tally",
    detail: "Destroy enemy ships this month. Defenses do not count.",
    tiers: [
      { target: 50, title: "Hull Spotter", skinId: null },
      { target: 200, title: null, skinId: "ember-hull-rim" },
      { target: 500, title: "Hull Reaper", skinId: null },
      { target: 1500, title: null, skinId: "ember-hull-crown" },
    ],
  },
  {
    id: "seasonNests",
    metric: "pirateBases",
    title: "Nest clears",
    detail: "Destroy pirate or alien bases this month.",
    tiers: [
      { target: 2, title: "Nest Raider", skinId: null },
      { target: 5, title: null, skinId: "ash-nest-band" },
      { target: 10, title: "Nest Warden", skinId: null },
      { target: 20, title: null, skinId: "ash-nest-seal" },
    ],
  },
  {
    id: "seasonScars",
    metric: "bossDamage",
    title: "Mothership scars",
    detail: "Deal hull damage to the seasonal pirate mothership this month.",
    tiers: [
      { target: 10_000, title: "Scar Initiate", skinId: null },
      { target: 50_000, title: null, skinId: "veil-scar-mark" },
      { target: 150_000, title: "Scar Captain", skinId: null },
      { target: 400_000, title: null, skinId: "veil-scar-halo" },
    ],
  },
];

/** Per-player ring buffer for synthetic empire alerts (builds, returns, raids, minis). */
export const EVENT_LOG_MAX = 100;
/**
 * Head-to-head PvP rivals stored on each commander, newest encounter first.
 * Keeps the player row small.
 */
export const RIVALS_CAP = 16;
/** Public galaxy headlines on the universe document, newest first. */
export const GALAXY_NEWS_CAP = 40;
/**
 * A player-versus-player fight is public news when ships and defenses
 * destroyed reach this metal+crystal+deuterium cost.
 * Micah: raise this if ordinary raids are crowding the feed.
 */
export const GALAXY_NEWS_MAJOR_BATTLE_VALUE = 1_000_000;
/**
 * Or when that fight's metal + crystal debris reaches one moon-chance
 * percent (the same 250,000 as `MOON_DEBRIS_PER_PERCENT`). Deuterium debris
 * does not count. Micah can split this from the moon formula if he wants
 * news earlier or later than a 1% moon chance.
 */
export const GALAXY_NEWS_MAJOR_BATTLE_DEBRIS = 250_000;
/** Same-galaxy system distance that counts as “nearby” for mini-planet sightings. */
export const EVENT_LOG_MINI_NEARBY_SYSTEM_RADIUS = 5;
/** Show an unread count on the Messages nav item. */
export const EVENT_LOG_UNREAD_BADGE = true;
/** Alliance chat + shared intel (backlog #12). */
export const ALLIANCE_CHAT_MAX_MESSAGES = 200;
/** Chat lines returned to the client. Stored history stays at the cap above. */
export const ALLIANCE_CHAT_RETURN_MAX = 50;
export const ALLIANCE_CHAT_MAX_CHARS = 500;
export const ALLIANCE_CHAT_RATE_PER_MIN = 20;
/** Private commander mail. Not stored on the universe document. */
export const COMMANDER_MAIL_MAX_CHARS = 500;
export const COMMANDER_MAIL_MAX_PER_RECIPIENT = 100;
export const COMMANDER_MAIL_RATE_PER_MIN = 20;
/** Alliance-to-alliance messages. Not stored on the universe document. */
export const ALLIANCE_MAIL_MAX_CHARS = 1000;
export const ALLIANCE_MAIL_MAX_PER_ALLIANCE = 100;
export const ALLIANCE_MAIL_RATE_PER_MIN = 20;
/** Friends list on the player. Missing on older saves. Not on the 30s poll. */
export const FRIENDS_CAP = 40;
/** Pending friend requests, incoming and outgoing counted separately. */
export const FRIEND_REQUEST_CAP = 20;
/** Commanders this player will not accept mail from. */
export const BLOCKED_COMMANDERS_CAP = 40;
/** Pinned alliance notices. Leader and Officers edit them. */
export const ALLIANCE_NOTICE_CAP = 5;
export const ALLIANCE_NOTICE_MAX_CHARS = 280;
/** Cosmetic roster label. Does not change Leader / Officer / Member. */
export const ALLIANCE_TITLE_MAX_CHARS = 24;
export const ALLIANCE_INTEL_MAX_REPORTS = 50;
export const ALLIANCE_MARKERS_MAX = 30;
/** Galaxy marker lifetime. Lazy purge on read — no cron. */
export const ALLIANCE_MARKER_TTL_MS = 72 * 60 * 60 * 1000;
/** Marker / strike note cap. */
export const ALLIANCE_MARKER_NOTE_MAX = 80;

/**
 * Galaxy inactivity. `player.lastActiveAt` is the last authenticated
 * `/api/state` read. A missing value is not inactive.
 */
/** Minimum gap between writes of `player.lastActiveAt`. */
export const PLAYER_ACTIVITY_STAMP_MS = 60 * 60 * 1000;
/** Galaxy mark `i`. */
export const PLAYER_INACTIVE_MS = 7 * 24 * 60 * 60 * 1000;
/** Galaxy mark `I`. */
export const PLAYER_LONG_INACTIVE_MS = 28 * 24 * 60 * 60 * 1000;

/**
 * Daily bonus chest (set B, medium).
 * About half of one full day of daily-goal rewards.
 * 20 points per finished daily goal. Milestones at 25 / 50 / 75 / 100.
 */
export const DAILY_CHEST_POINTS_PER_GOAL = 20;

export const DAILY_CHEST_MILESTONE_25 = 25;
export const DAILY_CHEST_MILESTONE_50 = 50;
export const DAILY_CHEST_MILESTONE_75 = 75;
export const DAILY_CHEST_MILESTONE_100 = 100;

export const DAILY_CHEST_25_METAL = 1_000;
export const DAILY_CHEST_25_CRYSTAL = 500;
export const DAILY_CHEST_25_DEUTERIUM = 250;

export const DAILY_CHEST_50_METAL = 1_500;
export const DAILY_CHEST_50_CRYSTAL = 750;
export const DAILY_CHEST_50_DEUTERIUM = 375;

export const DAILY_CHEST_75_STARSHARDS = 15;
export const DAILY_CHEST_100_STARSHARDS = 25;

export interface DailyChestRewardTuning {
  points: number;
  starshards: number;
  metal: number;
  crystal: number;
  deuterium: number;
}

export const DAILY_CHEST_REWARDS: readonly DailyChestRewardTuning[] = [
  {
    points: DAILY_CHEST_MILESTONE_25,
    starshards: 0,
    metal: DAILY_CHEST_25_METAL,
    crystal: DAILY_CHEST_25_CRYSTAL,
    deuterium: DAILY_CHEST_25_DEUTERIUM,
  },
  {
    points: DAILY_CHEST_MILESTONE_50,
    starshards: 0,
    metal: DAILY_CHEST_50_METAL,
    crystal: DAILY_CHEST_50_CRYSTAL,
    deuterium: DAILY_CHEST_50_DEUTERIUM,
  },
  {
    points: DAILY_CHEST_MILESTONE_75,
    starshards: DAILY_CHEST_75_STARSHARDS,
    metal: 0,
    crystal: 0,
    deuterium: 0,
  },
  {
    points: DAILY_CHEST_MILESTONE_100,
    starshards: DAILY_CHEST_100_STARSHARDS,
    metal: 0,
    crystal: 0,
    deuterium: 0,
  },
];
