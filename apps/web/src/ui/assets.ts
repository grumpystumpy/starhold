import type { BuildingId, DefenseId, ResearchId, ShipId } from "@starhold/game";

/** Public Vite paths for plates (see public/assets/README.md and docs/ART_CREDITS.md). */
export const BUILDING_ART: Record<BuildingId, string> = {
  metalMine: "/assets/buildings/metal-mine.webp",
  crystalMine: "/assets/buildings/crystal-mine.webp",
  deutSynth: "/assets/buildings/deut-synth.webp",
  solarPlant: "/assets/buildings/solar-plant.webp",
  metalStorage: "/assets/buildings/metal-storage.webp",
  crystalStorage: "/assets/buildings/crystal-storage.webp",
  deutTank: "/assets/buildings/deut-tank.webp",
  shipyard: "/assets/buildings/shipyard.webp",
  researchLab: "/assets/buildings/research-lab.webp",
  lunarBase: "/assets/buildings/lunar-base.webp",
  sensorArray: "/assets/buildings/sensor-array.webp",
  jumpGate: "/assets/buildings/jump-gate.webp",
  chronoLathe: "/assets/buildings/chrono-lathe.webp",
  mantleLoom: "/assets/buildings/mantle-loom.webp",
  rigFoundry: "/assets/buildings/rig-foundry.webp",
  riftSiphon: "/assets/buildings/rift-siphon.webp",
  echoVault: "/assets/buildings/echo-vault.webp",
  anomalyForge: "/assets/buildings/anomaly-forge.webp",
  driftBeacon: "/assets/buildings/drift-beacon.webp",
  salvageYard: "/assets/buildings/salvage-yard.webp",
  aiConclave: "/assets/buildings/ai-conclave.webp",
};

export const SHIP_ART: Record<ShipId, string> = {
  scout: "/assets/ships/scout.webp",
  hauler: "/assets/ships/hauler.webp",
  fastCargo: "/assets/ships/fast-cargo.webp",
  bulkCargo: "/assets/ships/bulk-cargo.webp",
  interceptor: "/assets/ships/interceptor.webp",
  cruiser: "/assets/ships/cruiser.webp",
  bomber: "/assets/ships/bomber.webp",
  probe: "/assets/ships/spy-satellite.webp",
  recycler: "/assets/ships/recycler.webp",
  colonyShip: "/assets/ships/colony-ship.webp",
  helioBuoy: "/assets/ships/helio-buoy.webp",
  keelSovereign: "/assets/ships/keel-sovereign.webp",
  rakeCorsair: "/assets/ships/rake-corsair.webp",
  anvilDread: "/assets/ships/anvil-dread.webp",
  wardbreaker: "/assets/ships/wardbreaker.webp",
  vaultScout: "/assets/ships/vault-scout.webp",
  astrolabeWing: "/assets/ships/astrolabe-wing.webp",
  spoilSkimmer: "/assets/ships/spoil-skimmer.webp",
  lineDrummer: "/assets/ships/line-drummer.webp",
  veinAnchor: "/assets/ships/vein-anchor.webp",
  gridStake: "/assets/ships/grid-stake.webp",
  foundationArk: "/assets/ships/foundation-ark.webp",
  frontierBeacon: "/assets/ships/frontier-beacon.webp",
  voidforgeTitan: "/assets/ships/voidforge-titan.webp",
  worldEater: "/assets/ships/world-eater.webp",
  swarmDrone: "/assets/ships/swarm-drone.webp",
  swarmHarvester: "/assets/ships/swarm-harvester.webp",
  swarmMothership: "/assets/ships/swarm-mothership.webp",
};

export const DEFENSE_ART: Record<DefenseId, string> = {
  laserBattery: "/assets/defenses/laser-battery.webp",
  shieldDome: "/assets/defenses/shield-dome.webp",
  needleTurret: "/assets/defenses/needle-turret.webp",
  prismLaser: "/assets/defenses/prism-laser.webp",
  arcLattice: "/assets/defenses/arc-lattice.webp",
  pulseBastion: "/assets/defenses/pulse-bastion.webp",
  gaussRail: "/assets/defenses/gauss-rail.webp",
  ionSheath: "/assets/defenses/ion-sheath.webp",
  plasmaSpire: "/assets/defenses/plasma-spire.webp",
  flakCurtain: "/assets/defenses/flak-curtain.webp",
  kineticFence: "/assets/defenses/kinetic-fence.webp",
  emberMortar: "/assets/defenses/ember-mortar.webp",
  rippleArray: "/assets/defenses/ripple-array.webp",
  haloProjector: "/assets/defenses/halo-projector.webp",
  crownAegis: "/assets/defenses/crown-aegis.webp",
  siegeBlockade: "/assets/defenses/siege-blockade.webp",
  frostLance: "/assets/defenses/frost-lance.webp",
  voidWard: "/assets/defenses/void-ward.webp",
};

export const RESOURCE_ART = {
  metal: "/assets/resources/metal.webp",
  crystal: "/assets/resources/crystal.webp",
  deuterium: "/assets/resources/deuterium.webp",
  energy: "/assets/resources/energy.webp",
} as const;

export const PLANET_ART = {
  outpost: "/assets/planets/outpost.webp",
  rocky: "/assets/planets/rocky.webp",
  moon: "/assets/planets/moon.webp",
  /** Mini planet plate. Galaxy slots still use the procedural `/planet-art/` discs. */
  mini: "/assets/planets/mini.webp",
} as const;

/** Resolve body art; prefers mini → moon → outpost/rocky. */
export function planetArtFor(opts: {
  kind?: string | null;
  isMini?: boolean;
  flags?: { mini?: boolean } | null;
  variant?: "hero" | "chip";
}): string {
  if (opts.isMini || opts.flags?.mini) return PLANET_ART.mini;
  if (opts.kind === "moon") return PLANET_ART.moon;
  return opts.variant === "chip" ? PLANET_ART.rocky : PLANET_ART.outpost;
}

export const UI_ART = {
  emptyHangar: "/assets/ui/empty-hangar.webp",
  emptyMessages: "/assets/ui/empty-messages.webp",
  emptyAlliances: "/assets/ui/empty-alliances.webp",
  emptyOrbit: "/assets/ui/empty-orbit.webp",
} as const;

/** Original message-kind icons. Nano plate, not a copied glyph set. */
export const MESSAGE_ICONS = {
  spy: "/assets/ui/msg-spy.webp",
  combat: "/assets/ui/msg-combat.webp",
  expedition: "/assets/ui/msg-expedition.webp",
  transport: "/assets/ui/msg-transport.webp",
  system: "/assets/ui/msg-system.webp",
  mail: "/assets/ui/msg-mail.webp",
  star: "/assets/ui/msg-star.webp",
  envelope: "/assets/ui/msg-envelope.webp",
} as const;

export const RESEARCH_ART: Record<ResearchId, string> = {
  energyTech: "/assets/research/power-discipline.webp",
  combustionDrive: "/assets/research/pulse-drive.webp",
  weaponsTech: "/assets/research/ordnance-doctrine.webp",
  armourTech: "/assets/research/hull-weave.webp",
  shieldingTech: "/assets/research/aegis-lattice.webp",
  espionageTech: "/assets/research/shadow-optics.webp",
  astrophysics: "/assets/research/stellar-cartography.webp",
  computerTech: "/assets/research/fleet-os.webp",
  queueLogistics: "/assets/research/yard-logistics.webp",
  swarmHold: "/assets/research/swarm-hold.webp",
  gravityWell: "/assets/research/well-binding.webp",
  metallurgistTech: "/assets/research/metallurgist.webp",
  crystalizerTech: "/assets/research/crystal-refining.webp",
  deutSynthesisTech: "/assets/research/deut-synthesis.webp",
  researchNetwork: "/assets/research/research-network.webp",
  cargoHoldTech: "/assets/research/cargo-hold.webp",
  fleetSpeedTech: "/assets/research/fleet-thrusters.webp",
};

/** Full-bleed backgrounds. Not used as HUD icons. */
export const BACKGROUND_ART = {
  galaxy: "/assets/backgrounds/starhold-space.svg",
  join: "/assets/backgrounds/nasa-earthrise.webp",
} as const;
