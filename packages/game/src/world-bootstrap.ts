import {
  DEFENSE_ORDER,
  SHIP_ORDER,
  STARTING_RESOURCES,
  UNIVERSE_SCHEMA_VERSION,
} from "./catalog.js";
import {
  emptyDefenses,
  emptyFleetShips,
  emptyResearch,
  rollPlanetFields,
} from "./formulas.js";
import type {
  Coordinates,
  PlanetState,
  PlayerState,
  Resources,
  UniverseState,
} from "./types.js";
import { emptyPlayerClass } from "./formulas-round3.js";
import { seedUniverseAsteroids } from "./world-asteroids.js";
import { ensurePlayerFleetPresets } from "./world-fleet-presets.js";
import { ensureEventLog } from "./world-event-log.js";
import { ensureProgressionLevels } from "./world-progression.js";
import { seedUniverseMinis } from "./world-mini.js";
import {
  ensurePirateBaseShape,
  seedUniversePirates,
} from "./world-pirates.js";
import { rollSeasons } from "./world-seasons.js";
import { inviteSlotOpen } from "./world-invite.js";
import { nextCoords } from "./world-home-placement.js";

export { nextCoords, setHomePlacementRandomForTests } from "./world-home-placement.js";

export function emptyBuildings(): PlanetState["buildings"] {
  return {
    metalMine: 0,
    crystalMine: 0,
    deutSynth: 0,
    solarPlant: 0,
    metalStorage: 0,
    crystalStorage: 0,
    deutTank: 0,
    shipyard: 0,
    researchLab: 0,
    lunarBase: 0,
    sensorArray: 0,
    jumpGate: 0,
    chronoLathe: 0,
    mantleLoom: 0,
    rigFoundry: 0,
    riftSiphon: 0,
    echoVault: 0,
    anomalyForge: 0,
    driftBeacon: 0,
    salvageYard: 0,
    aiConclave: 0,
  };
}

export function emptyShips(): PlanetState["ships"] {
  return emptyFleetShips();
}

export function emptyCargo(): Resources {
  return { metal: 0, crystal: 0, deuterium: 0 };
}

export function fieldsSeedForCoords(
  universeSeed: string,
  coords: Coordinates,
): string {
  return `${universeSeed}:fields:${coords.galaxy}:${coords.system}:${coords.slot}`;
}

export function createUniverse(
  name = "Alpha Drift",
  speed = 1,
  fleetSpeed = speed,
  opts?: { lazySeed?: boolean },
): UniverseState {
  const now = Date.now();
  const id = `uni_${now.toString(36)}`;
  const universe: UniverseState = {
    id,
    name,
    speed,
    fleetSpeed,
    createdAt: now,
    schemaVersion: UNIVERSE_SCHEMA_VERSION,
    seed: `seed_${id}`,
    players: {},
    planets: {},
    fleets: {},
    reports: {},
    spyReports: {},
    expeditionReports: {},
    debris: {},
    asteroids: {},
    pirateBases: {},
    pirateBossNextSpawnAt: 0,
    alienBases: {},
    occupations: {},
    alliances: {},
    acsGroups: {},
    miniPlanetIds: [],
  };
  if (opts?.lazySeed) {
    universe.asteroids = {};
    universe.pirateBases = {};
    universe.alienBases = {};
    universe.miniPlanetIds = [];
    universe.seedCursor = { at: 0, ranks: [], pirates: 0 };
  } else {
    seedUniverseAsteroids(universe);
    seedUniversePirates(universe, now);
    seedUniverseMinis(universe, now);
  }
  return universe;
}

export {
  invalidatePlanetIndex,
  moonAtCoords,
  notePlanetAdded,
  notePlanetMoved,
  planetAtCoords,
} from "./planet-index.js";

const shapedUniverses = new WeakSet<UniverseState>();
const lazyPirateRosters = new WeakSet<object>();

/** The row save already shaped this roster. A page load must not walk it. */
export function noteLazyPirateRoster(bases: object | null | undefined): void {
  if (bases) lazyPirateRosters.add(bases);
}

export function isLazyPirateRoster(bases: object | null | undefined): boolean {
  return Boolean(bases && lazyPirateRosters.has(bases));
}

export function ensureUniverseShape(universe: UniverseState): void {
  if (!universe.fleets) universe.fleets = {};
  if (!universe.reports) universe.reports = {};
  if (!universe.spyReports) universe.spyReports = {};
  if (!universe.expeditionReports) universe.expeditionReports = {};
  if (!universe.debris) universe.debris = {};
  if (!universe.asteroids) universe.asteroids = {};
  if (!universe.pirateBases) universe.pirateBases = {};
  if (!universe.alienBases) universe.alienBases = {};
  if (!universe.occupations) universe.occupations = {};
  if (!universe.miniPlanetIds) universe.miniPlanetIds = [];
  if (!universe.alliances) universe.alliances = {};
  if (!universe.acsGroups) universe.acsGroups = {};
  for (const alliance of Object.values(universe.alliances)) {
    if (!Array.isArray(alliance.chat)) alliance.chat = [];
    if (!Array.isArray(alliance.intel)) alliance.intel = [];
    if (!Array.isArray(alliance.markers)) alliance.markers = [];
    const challenge = alliance.weeklyChallenge;
    if (challenge) {
      if (!challenge.contributions || typeof challenge.contributions !== "object") {
        challenge.contributions = {};
      }
      if (!challenge.claimedBy || typeof challenge.claimedBy !== "object") {
        challenge.claimedBy = {};
      }
      if (!Number.isFinite(challenge.progress) || challenge.progress < 0) {
        challenge.progress = 0;
      }
    }
  }
  if (!universe.seasons) universe.seasons = {};
  if (!universe.fleetSpeed) universe.fleetSpeed = universe.speed || 1;
  if (!universe.seed) universe.seed = `seed_${universe.id}`;
  // A Workers bootstrap cursor fills minis across requests. Do not
  // dump the full 10×399 scan into the request that first touches it.
  const bootstrapping = Boolean(universe.seedCursor && !universe.seedCursor.done);
  if (universe.miniPlanetIds.length === 0 && !bootstrapping) {
    seedUniverseMinis(universe);
  }
  for (const player of Object.values(universe.players)) {
    if (!player.discoveredMiniIds) player.discoveredMiniIds = [];
    if (!player.planetIds?.length) {
      player.planetIds = [player.homePlanetId];
    }
    if (!player.activePlanetId) {
      player.activePlanetId = player.homePlanetId;
    }
    if (!player.research) player.research = emptyResearch();
    if (player.research.swarmHold === undefined) player.research.swarmHold = 0;
    if (player.research.queueLogistics === undefined) player.research.queueLogistics = 0;
    if (player.research.queueLogistics == null) player.research.queueLogistics = 0;
    if (player.research.swarmHold == null) player.research.swarmHold = 0;
    if (player.research.gravityWell == null) player.research.gravityWell = 0;
    if (player.research.metallurgistTech == null) player.research.metallurgistTech = 0;
    if (player.research.crystalizerTech == null) player.research.crystalizerTech = 0;
    if (player.research.deutSynthesisTech == null) player.research.deutSynthesisTech = 0;
    if (player.research.cargoHoldTech == null) player.research.cargoHoldTech = 0;
    if (player.research.fleetSpeedTech == null) player.research.fleetSpeedTech = 0;
    if (player.research.researchNetwork == null) {
      player.research.researchNetwork = 0;
    }
    if (!player.playerClass) player.playerClass = emptyPlayerClass();
    if (!Array.isArray(player.researchQueue)) {
      player.researchQueue = player.researchQueue
        ? [player.researchQueue as never]
        : [];
    }
    if (player.starshards === undefined) player.starshards = 0;
    if (!player.officers) player.officers = [];
    if (!player.skillsUnlocked) player.skillsUnlocked = [];
    ensureProgressionLevels(player);
    if (player.highscoreStarshardsClaimed === undefined) {
      player.highscoreStarshardsClaimed = false;
    }
    if (player.level == null || player.level < 1) player.level = 1;
    if (player.xp == null || player.xp < 0) player.xp = 0;
    if (player.xpTotal == null || player.xpTotal < 0) player.xpTotal = 0;
    if (player.allianceId === undefined) player.allianceId = null;
    const bounty = player.bountyBoard;
    if (bounty) {
      if (!Array.isArray(bounty.slots)) bounty.slots = [];
      if (!bounty.completed || typeof bounty.completed !== "object") {
        bounty.completed = {};
      }
      if (!bounty.claimed || typeof bounty.claimed !== "object") {
        bounty.claimed = {};
      }
    }
    ensureEventLog(player);
    ensurePlayerFleetPresets(player);
  }
  // Planet and pirate walks dominate CPU. Skip them once a universe has
  // been shaped in this isolate. Cheap field fills above still run so a
  // deleted chat log or event log is restored.
  if (shapedUniverses.has(universe)) return;
  if (!isLazyPirateRoster(universe.pirateBases)) {
    for (const base of Object.values(universe.pirateBases)) {
      ensurePirateBaseShape(base);
    }
  }
  const seed = universe.seed ?? universe.id;
  for (const planet of Object.values(universe.planets)) {
    if (!planet.kind) planet.kind = "planet";
    if (planet.parentPlanetId === undefined) planet.parentPlanetId = null;
    if (planet.moonId === undefined) planet.moonId = null;
    if (!planet.defenses) planet.defenses = emptyDefenses();
    for (const id of DEFENSE_ORDER) {
      if (planet.defenses[id] === undefined) planet.defenses[id] = 0;
    }
    if (!Array.isArray(planet.buildQueue)) {
      planet.buildQueue = planet.buildQueue ? [planet.buildQueue as never] : [];
    }
    if (!Array.isArray(planet.shipQueue)) {
      planet.shipQueue = planet.shipQueue ? [planet.shipQueue as never] : [];
    }
    if (!Array.isArray(planet.defenseQueue)) {
      planet.defenseQueue = planet.defenseQueue
        ? [planet.defenseQueue as never]
        : [];
    }
    if (!planet.buildings.researchLab) planet.buildings.researchLab = 0;
    if (!planet.buildings.lunarBase) planet.buildings.lunarBase = 0;
    if (!planet.buildings.sensorArray) planet.buildings.sensorArray = 0;
    if (!planet.buildings.jumpGate) planet.buildings.jumpGate = 0;
    if (!planet.buildings.chronoLathe) planet.buildings.chronoLathe = 0;
    if (!planet.buildings.mantleLoom) planet.buildings.mantleLoom = 0;
    if (!planet.buildings.rigFoundry) planet.buildings.rigFoundry = 0;
    if (!planet.buildings.riftSiphon) planet.buildings.riftSiphon = 0;
    if (!planet.buildings.echoVault) planet.buildings.echoVault = 0;
    if (!planet.buildings.anomalyForge) planet.buildings.anomalyForge = 0;
    if (!planet.buildings.driftBeacon) planet.buildings.driftBeacon = 0;
    if (!planet.buildings.salvageYard) planet.buildings.salvageYard = 0;
    if (!planet.buildings.aiConclave) planet.buildings.aiConclave = 0;
    if (planet.flags?.mini && !planet.discoveredBy) planet.discoveredBy = [];
    if (
      planet.kind !== "moon" &&
      (typeof planet.fieldsCap !== "number" || planet.fieldsCap <= 0)
    ) {
      planet.fieldsCap = rollPlanetFields(
        planet.coords.slot,
        fieldsSeedForCoords(seed, planet.coords),
      );
    }
    for (const id of SHIP_ORDER) {
      if (planet.ships[id] === undefined) planet.ships[id] = 0;
    }
    if (!planet.ownerPlayerId) {
      const owner = Object.values(universe.players).find(
        (p) =>
          p.homePlanetId === planet.id || p.planetIds?.includes(planet.id),
      );
      planet.ownerPlayerId = owner?.id ?? "";
    }
  }
  shapedUniverses.add(universe);
}

export function joinUniverse(
  universe: UniverseState,
  playerName: string,
  now = Date.now(),
  preferred?: Coordinates | null,
  random?: () => number,
): { player: PlayerState; planet: PlanetState } {
  ensureUniverseShape(universe);
  const trimmed = playerName.trim().slice(0, 24);
  if (!trimmed) {
    throw new Error("Commander name is required.");
  }
  const existing = Object.values(universe.players).find(
    (p) => p.name.toLowerCase() === trimmed.toLowerCase(),
  );
  if (existing) {
    const planet =
      universe.planets[existing.activePlanetId] ??
      universe.planets[existing.homePlanetId];
    if (!planet) throw new Error("Player home planet missing.");
    return { player: existing, planet };
  }

  const playerId = `plyr_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const planetId = `plnt_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const coords = inviteSlotOpen(universe, preferred)
    ? preferred
    : nextCoords(universe, random);
  const seed = universe.seed ?? universe.id;
  const fieldsCap = rollPlanetFields(
    coords.slot,
    fieldsSeedForCoords(seed, coords),
  );

  const planet: PlanetState = {
    id: planetId,
    ownerPlayerId: playerId,
    name: `${trimmed} homeworld`,
    coords,
    kind: "planet",
    parentPlanetId: null,
    moonId: null,
    fieldsCap,
    resources: { ...STARTING_RESOURCES },
    lastTickAt: now,
    buildings: emptyBuildings(),
    ships: emptyShips(),
    defenses: emptyDefenses(),
    buildQueue: [],
    shipQueue: [],
    defenseQueue: [],
  };

  planet.buildings.metalMine = 1;
  planet.buildings.crystalMine = 1;
  planet.buildings.solarPlant = 1;

  const player: PlayerState = {
    id: playerId,
    name: trimmed,
    homePlanetId: planetId,
    planetIds: [planetId],
    activePlanetId: planetId,
    research: emptyResearch(),
    researchQueue: [],
    createdAt: now,
    level: 1,
    xp: 0,
    xpTotal: 0,
    starshards: 0,
    officers: [],
    skillsUnlocked: [],
    highscoreStarshardsClaimed: false,
    fleetPresets: [],
    playerClass: emptyPlayerClass(),
    discoveredMiniIds: [],
    allianceId: null,
    eventLog: [],
  };
  ensurePlayerFleetPresets(player);

  universe.players[playerId] = player;
  universe.planets[planetId] = planet;
  rollSeasons(universe, now);
  return { player, planet };
}

export function activePlanet(
  universe: UniverseState,
  player: PlayerState,
): PlanetState | null {
  const id = player.activePlanetId || player.homePlanetId;
  return universe.planets[id] ?? universe.planets[player.homePlanetId] ?? null;
}

export function bestLabLevel(universe: UniverseState, player: PlayerState): number {
  let best = 0;
  for (const id of player.planetIds) {
    const p = universe.planets[id];
    if (p) best = Math.max(best, p.buildings.researchLab ?? 0);
  }
  return best;
}

export function linkedResearchLabLevel(
  universe: UniverseState,
  player: PlayerState,
  planet: PlanetState,
): number {
  const networkLevel = player.research?.researchNetwork ?? 0;
  if (networkLevel < 1) return planet.buildings.researchLab ?? 0;

  return (player.planetIds ?? [])
    .map((id) => universe.planets[id])
    .filter(
      (candidate): candidate is PlanetState =>
        candidate !== undefined && candidate.kind !== "moon",
    )
    .map((candidate) => candidate.buildings.researchLab ?? 0)
    .sort((a, b) => b - a)
    .slice(0, networkLevel + 1)
    .reduce((total, level) => total + level, 0);
}

export function linkedAiConclaveLevel(
  universe: UniverseState,
  player: PlayerState,
  planet: PlanetState,
): number {
  const networkLevel = player.research?.researchNetwork ?? 0;
  if (networkLevel < 1) return planet.buildings.aiConclave ?? 0;

  return (player.planetIds ?? [])
    .map((id) => universe.planets[id])
    .filter(
      (candidate): candidate is PlanetState =>
        candidate !== undefined && candidate.kind !== "moon",
    )
    .map((candidate) => candidate.buildings.aiConclave ?? 0)
    .sort((a, b) => b - a)
    .slice(0, networkLevel + 1)
    .reduce((total, level) => total + level, 0);
}
