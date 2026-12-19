import {
  EXPEDITION_SLOT,
  MAP_GALAXIES,
  MAP_SYSTEMS,
  SHIP_ORDER,
} from "./catalog.js";
import {
  capSwarmToCapacity,
  classBonuses,
  empireExpeditionCap,
  fleetShipCount,
  isStationaryShip,
  maxExpeditions,
  maxFleetSlots,
  normalizeFleetShips,
} from "./formulas.js";
import type { FleetMission, FleetShips, ShipId, UniverseState } from "./types.js";
import { playerBoosts } from "./world-boosts.js";
import { emptyShips, ensureUniverseShape } from "./world-bootstrap.js";
import { launchFleet } from "./world-launch.js";
import { empireDriftBeaconCount } from "./world-mini.js";

export type BatchFleetResult =
  | {
      ok: true;
      launched: FleetMission[];
      stoppedReason?: string;
    }
  | { ok: false; error: string };

function hangarHasComposition(
  hangar: Record<string, number>,
  ships: FleetShips,
): boolean {
  for (const [id, need] of Object.entries(ships)) {
    if ((need ?? 0) > 0 && (hangar[id] ?? 0) < (need ?? 0)) return false;
  }
  return fleetShipCount(ships) >= 1;
}

const QUICK_EXPEDITION_EMPTY =
  "Select at least one ship type for quick-send expeditions.";

/** Movable hulls from `ids`, in `SHIP_ORDER`. Stationary and unknown ids drop out. */
function selectedMovableShipIds(ids: readonly string[]): ShipId[] {
  const wanted = new Set(ids);
  const out: ShipId[] = [];
  for (const id of SHIP_ORDER) {
    if (!wanted.has(id) || isStationaryShip(id)) continue;
    out.push(id);
  }
  return out;
}

/**
 * Fill free expedition slots.
 * `ships` repeats one composition until the hangar or a slot limit stops it.
 * With `ships` omitted, every movable hull in orbit is split across open slots.
 * `shipTypes` limits that split to the chosen movable hulls.
 */
export function launchMaxExpeditions(
  universe: UniverseState,
  opts: {
    playerId: string;
    originPlanetId?: string;
    galaxy?: number;
    system?: number;
    /** Repeat this composition. Takes precedence over `shipTypes`. */
    ships?: Partial<FleetShips>;
    /**
     * Movable hulls to split across open expedition slots.
     * An empty list is rejected and does not send every ship.
     */
    shipTypes?: readonly ShipId[];
    presetId?: string;
    now?: number;
  },
): BatchFleetResult {
  ensureUniverseShape(universe);
  const player = universe.players[opts.playerId];
  if (!player) return { ok: false, error: "Unknown player." };

  const origin =
    (opts.originPlanetId
      ? universe.planets[opts.originPlanetId]
      : universe.planets[player.activePlanetId]) ??
    universe.planets[player.homePlanetId];
  if (!origin || origin.ownerPlayerId !== player.id) {
    return { ok: false, error: "Planet missing." };
  }

  const now = opts.now ?? Date.now();
  const galaxy = Math.min(
    MAP_GALAXIES,
    Math.max(1, Math.floor(opts.galaxy ?? origin.coords.galaxy)),
  );
  const system = Math.min(
    MAP_SYSTEMS,
    Math.max(1, Math.floor(opts.system ?? origin.coords.system)),
  );

  const launched: FleetMission[] = [];
  let stoppedReason: string | undefined;

  const swarmHoldLevel = player.research.swarmHold ?? 0;

  if (opts.ships !== undefined) {
    const rawShips = normalizeFleetShips(opts.ships);
    const cappedShips = capSwarmToCapacity(rawShips, swarmHoldLevel);
    if (fleetShipCount(cappedShips) < 1) {
      return { ok: false, error: "Expedition preset has no ships." };
    }

    for (let i = 0; i < 64; i++) {
      if (!hangarHasComposition(origin.ships, cappedShips)) {
        stoppedReason = launched.length
          ? "Not enough ships in orbit for another expedition."
          : "Not enough ships in orbit for the Expedition preset.";
        break;
      }
      const result = launchFleet(universe, {
        playerId: player.id,
        mission: "expedition",
        ships: cappedShips,
        targetCoords: { galaxy, system, slot: EXPEDITION_SLOT },
        originPlanetId: origin.id,
        now: now + i,
      });
      if (!result.ok) {
        stoppedReason = result.error;
        break;
      }
      launched.push(result.fleet);
    }

    if (launched.length < 1) {
      return {
        ok: false,
        error: stoppedReason ?? "Could not launch any expeditions.",
      };
    }
    return { ok: true, launched, stoppedReason };
  }

  // opts.ships is undefined: split hangar ships evenly across open expedition slots.
  if (opts.shipTypes !== undefined && opts.shipTypes.length === 0) {
    return { ok: false, error: QUICK_EXPEDITION_EMPTY };
  }
  const selectedTypes =
    opts.shipTypes === undefined
      ? null
      : selectedMovableShipIds(opts.shipTypes);
  if (selectedTypes && selectedTypes.length === 0) {
    return { ok: false, error: QUICK_EXPEDITION_EMPTY };
  }
  const selectedSet = selectedTypes ? new Set(selectedTypes) : null;

  const activeExpeditions = Object.values(universe.fleets).filter(
    (f) => f.ownerPlayerId === player.id && f.mission === "expedition",
  ).length;
  const driftBeaconCount = empireDriftBeaconCount(universe, player.id);
  const expeditionCap =
    empireExpeditionCap(player, maxExpeditions) +
    driftBeaconCount;
  const freeExpeditionSlots = Math.max(0, expeditionCap - activeExpeditions);

  const boosts = playerBoosts(player, now);
  const cls = classBonuses(player.playerClass?.classId);
  const fleetSlotCap =
    maxFleetSlots(player.research.computerTech) +
    boosts.fleetSlots +
    cls.fleetSlots +
    driftBeaconCount;
  const activeFleets = Object.values(universe.fleets).filter(
    (f) => f.ownerPlayerId === player.id,
  ).length;
  const freeFleetSlots = Math.max(0, fleetSlotCap - activeFleets);

  const numOpenSlots = Math.min(freeExpeditionSlots, freeFleetSlots);

  if (numOpenSlots <= 0) {
    if (activeFleets >= fleetSlotCap) {
      return {
        ok: false,
        error: `Fleet slot limit reached (Fleet OS → ${fleetSlotCap} slots).`,
      };
    }
    return {
      ok: false,
      error: `Expedition limit reached (Stellar Cartography → ${expeditionCap} concurrent).`,
    };
  }

  const availableShips: Partial<FleetShips> = {};
  let totalMovable = 0;
  for (const id of SHIP_ORDER) {
    if (isStationaryShip(id)) continue;
    if (selectedSet && !selectedSet.has(id)) continue;
    const have = Math.max(0, Math.floor(origin.ships[id] ?? 0));
    if (have > 0) {
      availableShips[id] = have;
      totalMovable += have;
    }
  }

  if (totalMovable < 1) {
    return {
      ok: false,
      error: selectedSet
        ? "None of the selected ship types are in orbit on this planet."
        : "Not enough ships in orbit for the Expedition preset.",
    };
  }

  for (let i = 0; i < numOpenSlots; i++) {
    const slotShips: FleetShips = emptyShips();
    for (const id of SHIP_ORDER) {
      if (isStationaryShip(id)) continue;
      const count = availableShips[id] ?? 0;
      if (count <= 0) continue;
      const base = Math.floor(count / numOpenSlots);
      const rem = count % numOpenSlots;
      const share = base + (i < rem ? 1 : 0);
      if (share > 0) {
        slotShips[id] = share;
      }
    }

    const finalSlotShips = capSwarmToCapacity(slotShips, swarmHoldLevel);
    if (fleetShipCount(finalSlotShips) < 1) {
      continue;
    }

    const result = launchFleet(universe, {
      playerId: player.id,
      mission: "expedition",
      ships: finalSlotShips,
      targetCoords: { galaxy, system, slot: EXPEDITION_SLOT },
      originPlanetId: origin.id,
      now: now + i,
    });

    if (!result.ok) {
      stoppedReason = result.error;
      break;
    }
    launched.push(result.fleet);
  }

  if (launched.length < 1) {
    return {
      ok: false,
      error: stoppedReason ?? "Could not launch any expeditions.",
    };
  }

  return { ok: true, launched, stoppedReason };
}

/**
 * Batch espionage: one Whisper Probe wave at every foreign-owned planet
 * (and moon) in the current system.
 */
export function batchScanSystem(
  universe: UniverseState,
  opts: {
    playerId: string;
    galaxy: number;
    system: number;
    probesPerTarget?: number;
    originPlanetId?: string;
    now?: number;
  },
): BatchFleetResult {
  ensureUniverseShape(universe);
  const player = universe.players[opts.playerId];
  if (!player) return { ok: false, error: "Unknown player." };

  const galaxy = Math.min(
    MAP_GALAXIES,
    Math.max(1, Math.floor(opts.galaxy)),
  );
  const system = Math.min(
    MAP_SYSTEMS,
    Math.max(1, Math.floor(opts.system)),
  );
  const probesPerTarget = Math.max(
    1,
    Math.floor(opts.probesPerTarget ?? 1),
  );
  const now = opts.now ?? Date.now();

  const origin =
    (opts.originPlanetId
      ? universe.planets[opts.originPlanetId]
      : universe.planets[player.activePlanetId]) ??
    universe.planets[player.homePlanetId];
  if (!origin || origin.ownerPlayerId !== player.id) {
    return { ok: false, error: "Planet missing." };
  }

  const targets = Object.values(universe.planets).filter(
    (p) =>
      p.coords.galaxy === galaxy &&
      p.coords.system === system &&
      p.ownerPlayerId &&
      p.ownerPlayerId !== player.id &&
      p.kind !== "moon",
  );

  if (targets.length < 1) {
    return {
      ok: false,
      error: "No foreign-owned planets in this system to scan.",
    };
  }

  const ships = normalizeFleetShips({ probe: probesPerTarget });
  const launched: FleetMission[] = [];
  let stoppedReason: string | undefined;

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i]!;
    if (!hangarHasComposition(origin.ships, ships)) {
      stoppedReason = launched.length
        ? "Out of Spy Satellites in orbit."
        : "Need Spy Satellites in orbit to scan.";
      break;
    }
    const result = launchFleet(universe, {
      playerId: player.id,
      mission: "espionage",
      ships,
      targetPlanetId: target.id,
      originPlanetId: origin.id,
      now: now + i,
    });
    if (!result.ok) {
      stoppedReason = result.error;
      break;
    }
    launched.push(result.fleet);
  }

  if (launched.length < 1) {
    return {
      ok: false,
      error: stoppedReason ?? "Could not launch any scans.",
    };
  }
  return { ok: true, launched, stoppedReason };
}
