import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EXPEDITION_SLOT } from "./catalog.js";
import {
  COLONY_RELOCATE_COOLDOWN_MS,
  COLONY_RELOCATE_DEUT,
  NEWBIE_PROTECTION_POINTS,
  SALVAGE_MINE_BONUS,
  SALVAGE_MODULE_DURATION_MS,
  SALVAGE_SHIPYARD_BONUS,
} from "./data/tuning.js";
import { empirePoints } from "./formulas-travel.js";
import { emptyDefenses, emptyFleetShips } from "./formulas.js";
import type { FleetMission, FleetShips, PlanetState, UniverseState } from "./types.js";
import { playerBoosts } from "./world-boosts.js";
import {
  expeditionBlackHoleRoll,
  expeditionKindFromRoll,
  expeditionLogbookOf,
  expeditionRoll,
  resolveExpeditionArrival,
} from "./world-expedition.js";
import { queueShipBuild } from "./world-queues.js";
import { relocateColony } from "./world-relocate-colony.js";
import {
  acceptPlayerTradeOffer,
  cancelPlayerTradeOffer,
  postPlayerTradeOffer,
} from "./world-player-trade.js";
import {
  createUniverse,
  joinUniverse,
  migrateOrResetUniverse,
  moonAtCoords,
  planetAtCoords,
} from "./world.js";

const NOW = 1_700_000_000_000;

function openCoords(
  universe: UniverseState,
  galaxy: number,
): { galaxy: number; system: number; slot: number } {
  for (let system = 1; system <= 40; system++) {
    for (let slot = 1; slot <= 15; slot++) {
      const coords = { galaxy, system, slot };
      if (!planetAtCoords(universe, coords) && !moonAtCoords(universe, coords)) {
        return coords;
      }
    }
  }
  throw new Error("no open slot");
}

function addColony(universe: UniverseState, playerId: string, deut = 50_000) {
  const player = universe.players[playerId]!;
  const home = universe.planets[player.homePlanetId]!;
  const coords = openCoords(universe, home.coords.galaxy);
  const colony: PlanetState = {
    ...structuredClone(home),
    id: `colony_${playerId}`,
    name: "Far Reach",
    coords,
    kind: "planet",
    parentPlanetId: null,
    moonId: null,
    ownerPlayerId: playerId,
    resources: { metal: 111, crystal: 222, deuterium: deut },
    buildings: { ...home.buildings, metalMine: 3 },
    ships: { ...emptyFleetShips(), scout: 4 },
    defenses: { ...emptyDefenses(), laserBattery: 2 },
    flags: undefined,
  };
  const moon: PlanetState = {
    ...structuredClone(colony),
    id: `moon_${playerId}`,
    name: "Far Reach Moon",
    kind: "moon",
    parentPlanetId: colony.id,
    moonId: null,
    resources: { metal: 9, crystal: 8, deuterium: 7 },
    ships: { ...emptyFleetShips(), scout: 2 },
    buildings: { ...colony.buildings, metalMine: 0, sensorArray: 2 },
  };
  colony.moonId = moon.id;
  universe.planets[colony.id] = colony;
  universe.planets[moon.id] = moon;
  player.planetIds = [...player.planetIds, colony.id, moon.id];
  universe.players[player.id] = player;
  return { colony, moon, coords };
}

function flying(
  partial: Pick<FleetMission, "id" | "ownerPlayerId" | "originPlanetId" | "targetPlanetId" | "targetCoords">,
): FleetMission {
  return {
    targetPlayerId: partial.ownerPlayerId,
    mission: "raid",
    ships: { ...emptyFleetShips(), scout: 1 },
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    departedAt: NOW - 1000,
    arrivesAt: NOW + 60_000,
    phase: "outbound",
    reportId: null,
    ...partial,
  };
}

describe("colony relocation", () => {
  it("rejects the homeworld, a moon, a mini, a bad slot, and an occupied slot", () => {
    const universe = createUniverse("Relocate guards", 1, 1, { lazySeed: true });
    const joined = joinUniverse(universe, "Mover", NOW);
    const home = universe.planets[joined.player.homePlanetId]!;
    const { colony, moon } = addColony(universe, joined.player.id);
    colony.flags = { mini: true };
    const mini = relocateColony(
      universe,
      joined.player.id,
      colony.id,
      home.coords.galaxy,
      home.coords.system,
      home.coords.slot === 15 ? 1 : home.coords.slot + 1,
      NOW,
    );
    assert.equal(mini.ok, false);
    if (!mini.ok) assert.match(mini.error, /Mini planets/);
    colony.flags = undefined;

    const homeResult = relocateColony(
      universe,
      joined.player.id,
      home.id,
      1,
      2,
      3,
      NOW,
    );
    assert.equal(homeResult.ok, false);
    if (!homeResult.ok) assert.match(homeResult.error, /homeworld/);

    const moonResult = relocateColony(
      universe,
      joined.player.id,
      moon.id,
      1,
      2,
      3,
      NOW,
    );
    assert.equal(moonResult.ok, false);
    if (!moonResult.ok) assert.match(moonResult.error, /moon/);

    const bad = relocateColony(universe, joined.player.id, colony.id, 0, 1, 1, NOW);
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.match(bad.error, /Invalid target/);

    const occupied = relocateColony(
      universe,
      joined.player.id,
      colony.id,
      home.coords.galaxy,
      home.coords.system,
      home.coords.slot,
      NOW,
    );
    assert.equal(occupied.ok, false);
    if (!occupied.ok) assert.match(occupied.error, /occupied/);
    assert.equal(universe.planets[colony.id]!.coords.slot, colony.coords.slot);
  });

  it("blocks fleets to or from the colony and a fleet already aimed at the empty slot", () => {
    const universe = createUniverse("Relocate fleets", 1, 1, { lazySeed: true });
    const joined = joinUniverse(universe, "Pilot", NOW);
    const { colony, moon } = addColony(universe, joined.player.id);
    const target = openCoords(universe, colony.coords.galaxy);
    const outbound = flying({
      id: "flt_out",
      ownerPlayerId: joined.player.id,
      originPlanetId: colony.id,
      targetPlanetId: joined.player.homePlanetId,
      targetCoords: universe.planets[joined.player.homePlanetId]!.coords,
    });
    universe.fleets[outbound.id] = outbound;
    const blocked = relocateColony(
      universe,
      joined.player.id,
      colony.id,
      target.galaxy,
      target.system,
      target.slot,
      NOW,
    );
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.match(blocked.error, /fleets to and from/);
    assert.equal(universe.planets[colony.id]!.resources.deuterium, 50_000);

    delete universe.fleets[outbound.id];
    const inbound = flying({
      id: "flt_in",
      ownerPlayerId: "other",
      originPlanetId: "far",
      targetPlanetId: moon.id,
      targetCoords: colony.coords,
    });
    universe.fleets[inbound.id] = inbound;
    const atMoon = relocateColony(
      universe,
      joined.player.id,
      colony.id,
      target.galaxy,
      target.system,
      target.slot,
      NOW,
    );
    assert.equal(atMoon.ok, false);
    if (!atMoon.ok) assert.match(atMoon.error, /fleets to and from/);

    delete universe.fleets[inbound.id];
    universe.fleets.flt_slot = flying({
      id: "flt_slot",
      ownerPlayerId: "other",
      originPlanetId: "far",
      targetPlanetId: null,
      targetCoords: target,
    });
    const aimed = relocateColony(
      universe,
      joined.player.id,
      colony.id,
      target.galaxy,
      target.system,
      target.slot,
      NOW,
    );
    assert.equal(aimed.ok, false);
    if (!aimed.ok) assert.match(aimed.error, /flying to that slot/);
    assert.equal(planetAtCoords(universe, colony.coords)?.id, colony.id);
  });

  it("moves the colony and its moon in one update, then enforces cost and cooldown", () => {
    const universe = createUniverse("Relocate move", 1, 1, { lazySeed: true });
    const joined = joinUniverse(universe, "Settler", NOW);
    const { colony, moon } = addColony(universe, joined.player.id, COLONY_RELOCATE_DEUT - 1);
    const target = openCoords(universe, colony.coords.galaxy);
    const poor = relocateColony(
      universe,
      joined.player.id,
      colony.id,
      target.galaxy,
      target.system,
      target.slot,
      NOW,
    );
    assert.equal(poor.ok, false);
    if (!poor.ok) assert.match(poor.error, /deuterium/);

    colony.resources.deuterium = COLONY_RELOCATE_DEUT;
    const from = { ...colony.coords };
    const moved = relocateColony(
      universe,
      joined.player.id,
      colony.id,
      target.galaxy,
      target.system,
      target.slot,
      NOW,
    );
    assert.equal(moved.ok, true);
    if (!moved.ok) return;
    assert.equal(moved.cost, COLONY_RELOCATE_DEUT);
    assert.equal(planetAtCoords(universe, from), null);
    assert.equal(planetAtCoords(universe, target)?.id, colony.id);
    assert.equal(moonAtCoords(universe, target)?.id, moon.id);
    assert.equal(moonAtCoords(universe, from), null);
    assert.equal(universe.planets[colony.id]!.resources.deuterium, 0);
    assert.equal(universe.planets[moon.id]!.resources.deuterium, 7);
    assert.equal(universe.planets[colony.id]!.buildings.metalMine, 3);
    assert.equal(universe.planets[moon.id]!.buildings.sensorArray, 2);
    assert.equal(
      universe.planets[colony.id]!.colonyRelocateReadyAt,
      NOW + COLONY_RELOCATE_COOLDOWN_MS,
    );

    const again = relocateColony(
      universe,
      joined.player.id,
      colony.id,
      from.galaxy,
      from.system,
      from.slot,
      NOW + 1,
    );
    assert.equal(again.ok, false);
    if (!again.ok) assert.match(again.error, /cooldown/);
    assert.deepEqual(universe.planets[colony.id]!.coords, target);
  });

  it("loads a save that never had a relocate stamp or a logbook", () => {
    const universe = createUniverse("Old colony save", 1, 1, { lazySeed: true });
    const joined = joinUniverse(universe, "Old", NOW);
    const { colony } = addColony(universe, joined.player.id);
    const raw = JSON.parse(JSON.stringify(universe)) as UniverseState;
    delete raw.planets[colony.id]!.colonyRelocateReadyAt;
    delete raw.players[joined.player.id]!.expeditionLogbook;
    delete raw.playerTradeOffers;
    const loaded = migrateOrResetUniverse(raw);
    assert.equal(loaded.didReset, false);
    assert.equal(loaded.universe.planets[colony.id]!.resources.metal, 111);
    assert.equal(loaded.universe.planets[colony.id]!.buildings.metalMine, 3);
    assert.equal(loaded.universe.planets[colony.id]!.colonyRelocateReadyAt, undefined);
    assert.equal(loaded.universe.players[joined.player.id]!.expeditionLogbook, undefined);
    assert.equal(loaded.universe.playerTradeOffers, undefined);
    assert.deepEqual(expeditionLogbookOf(loaded.universe.players[joined.player.id]), {
      total: 0,
      resourcesFound: 0,
      shipsFound: 0,
      modulesFound: 0,
      ambushes: 0,
      blackHoles: 0,
      bestHaul: 0,
    });
  });
});

function stampFor(
  id: string,
  want: "salvageModule" | "resources" | "blackHole" | "pirates",
): number {
  for (let time = NOW; time < NOW + 20_000; time++) {
    const black = expeditionBlackHoleRoll(id, time);
    if (want === "blackHole") {
      if (black) return time;
      continue;
    }
    if (black) continue;
    const kind = expeditionKindFromRoll(expeditionRoll(id, time));
    if (kind === want) return time;
  }
  throw new Error(`no ${want} stamp for ${id}`);
}

function expeditionFleet(
  universe: UniverseState,
  playerId: string,
  planetId: string,
  id: string,
  at: number,
): FleetMission {
  const origin = universe.planets[planetId]!;
  const fleet: FleetMission = {
    id,
    ownerPlayerId: playerId,
    originPlanetId: planetId,
    targetPlanetId: null,
    targetPlayerId: null,
    targetCoords: { ...origin.coords, slot: EXPEDITION_SLOT },
    mission: "expedition",
    ships: { ...emptyFleetShips(), scout: 1 } as FleetShips,
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    departedAt: at - 1000,
    arrivesAt: at,
    phase: "outbound",
    reportId: null,
  };
  universe.fleets[id] = fleet;
  return fleet;
}

describe("expedition salvage modules and logbook", () => {
  it("keeps the published integer bands and adds the fractional salvage band", () => {
    assert.equal(expeditionKindFromRoll(66), "nothing");
    assert.equal(expeditionKindFromRoll(66.1), "salvageModule");
    assert.equal(expeditionKindFromRoll(66.9), "salvageModule");
    assert.equal(expeditionKindFromRoll(67), "nothing");
  });

  it("installs a timed mine or shipyard buff and counts the logbook", () => {
    const universe = createUniverse("Salvage log", 1, 1, { lazySeed: true });
    const joined = joinUniverse(universe, "Diver", NOW);
    joined.player.firstExpeditionCompleted = true;
    const planet = universe.planets[joined.planet.id]!;
    planet.buildings.shipyard = 1;
    planet.resources = { metal: 5_000_000, crystal: 5_000_000, deuterium: 5_000_000 };

    const salvageAt = stampFor("flt_salvage", "salvageModule");
    const salvage = expeditionFleet(universe, joined.player.id, planet.id, "flt_salvage", salvageAt);
    resolveExpeditionArrival(universe, salvage, salvageAt);
    const salvageReport = Object.values(universe.expeditionReports ?? {}).find(
      (report) => report.missionId === "flt_salvage",
    );
    assert.ok(salvageReport);
    assert.equal(salvageReport.kind, "salvageModule");
    assert.match(salvageReport.summary, /Salvage module recovered: \+(10% mine output|15% shipyard speed) until /);
    const buffs = universe.players[joined.player.id]!.itemBuffs ?? [];
    assert.equal(buffs.length, 1);
    const buff = buffs[0]!;
    assert.equal(buff.expiresAt, salvageAt + SALVAGE_MODULE_DURATION_MS);
    if (buff.category === "buff_mine") {
      assert.equal(buff.bonus, SALVAGE_MINE_BONUS);
      assert.ok(playerBoosts(joined.player, salvageAt + 1).mineOutput >= 1.1);
    } else {
      assert.equal(buff.category, "buff_shipyard");
      assert.equal(buff.bonus, SALVAGE_SHIPYARD_BONUS);
      assert.ok(
        Math.abs(playerBoosts(joined.player, salvageAt + 1).shipyardSpeed - 1.15) < 1e-9,
      );
    }
    assert.equal(playerBoosts(joined.player, buff.expiresAt).mineOutput, 1);
    assert.equal(playerBoosts(joined.player, buff.expiresAt).shipyardSpeed, 1);
    delete universe.fleets[salvage.id];

    universe.players[joined.player.id]!.itemBuffs = [];
    const plain = queueShipBuild(universe, joined.player.id, "scout", 1, salvageAt);
    assert.equal(plain.ok, true);
    if (!plain.ok) return;
    const slowed = plain.planet.shipQueue[0]!.workSeconds;
    plain.planet.shipQueue = [];
    universe.players[joined.player.id]!.itemBuffs = [
      {
        itemId: "salvage_shipyard",
        category: "buff_shipyard",
        bonus: SALVAGE_SHIPYARD_BONUS,
        expiresAt: salvageAt + SALVAGE_MODULE_DURATION_MS,
      },
    ];
    const fast = queueShipBuild(universe, joined.player.id, "scout", 1, salvageAt);
    assert.equal(fast.ok, true);
    if (!fast.ok) return;
    const hurried = fast.planet.shipQueue[0]!.workSeconds;
    assert.ok(hurried < slowed);
    assert.ok(Math.abs(hurried * 1.15 - slowed) / slowed < 0.02);

    const resourceAt = stampFor("flt_haul", "resources");
    const haul = expeditionFleet(universe, joined.player.id, planet.id, "flt_haul", resourceAt);
    // One scout is under 1 fleet point, which is below tier 1.
    haul.ships = { ...emptyFleetShips(), hauler: 2 };
    resolveExpeditionArrival(universe, haul, resourceAt);
    delete universe.fleets[haul.id];
    const holeAt = stampFor("flt_hole", "blackHole");
    const hole = expeditionFleet(universe, joined.player.id, planet.id, "flt_hole", holeAt);
    resolveExpeditionArrival(universe, hole, holeAt);
    delete universe.fleets[hole.id];
    const pirateAt = stampFor("flt_ambush", "pirates");
    const ambush = expeditionFleet(universe, joined.player.id, planet.id, "flt_ambush", pirateAt);
    resolveExpeditionArrival(universe, ambush, pirateAt);
    delete universe.fleets[ambush.id];

    const book = universe.players[joined.player.id]!.expeditionLogbook!;
    assert.equal(book.total, 4);
    assert.equal(book.modulesFound, 1);
    assert.equal(book.blackHoles, 1);
    assert.equal(book.ambushes, 1);
    assert.ok(book.resourcesFound > 0);
    assert.equal(book.bestHaul, book.resourcesFound);
    assert.equal(expeditionLogbookOf(undefined).total, 0);
  });
});

function tradeUniverse(): UniverseState {
  const created = createUniverse("Pledges", 1, 1, { lazySeed: true });
  created.seedCursor = { at: 0, pirates: 0, done: true };
  return created;
}

function veteran(created: UniverseState, name: string) {
  const joined = joinUniverse(created, name, NOW);
  const planet = created.planets[joined.planet.id]!;
  planet.ships.hauler = 5000;
  planet.resources = { metal: 20_000, crystal: 20_000, deuterium: 5_000 };
  planet.lastTickAt = NOW;
  assert.ok(empirePoints(created, joined.player) >= NEWBIE_PROTECTION_POINTS);
  return { playerId: joined.player.id, planetId: planet.id };
}

describe("supply pledges", () => {
  it("escrows the offer, fills through the market accept path, and refunds on cancel", () => {
    const created = tradeUniverse();
    const poster = veteran(created, "Needy");
    const filler = veteran(created, "Hauler");
    const short = postPlayerTradeOffer(
      created,
      poster.playerId,
      poster.planetId,
      "crystal",
      100_000,
      "metal",
      10_000,
      NOW,
      "pledge",
    );
    assert.equal(short.ok, false);
    if (!short.ok) assert.match(short.error, /Not enough crystal/);
    assert.equal(created.planets[poster.planetId]!.resources.crystal, 20_000);

    const posted = postPlayerTradeOffer(
      created,
      poster.playerId,
      poster.planetId,
      "crystal",
      4_000,
      "metal",
      10_000,
      NOW,
      "pledge",
    );
    assert.equal(posted.ok, true);
    if (!posted.ok) return;
    const row = created.playerTradeOffers?.[posted.offerId!];
    assert.equal(row?.kind, "pledge");
    assert.equal(created.planets[poster.planetId]!.resources.crystal, 16_000);

    const filled = acceptPlayerTradeOffer(
      created,
      filler.playerId,
      posted.offerId,
      filler.planetId,
      NOW,
    );
    assert.equal(filled.ok, true);
    assert.equal(created.playerTradeOffers?.[posted.offerId!], undefined);
    assert.equal(created.planets[filler.planetId]!.resources.metal, 10_000);
    assert.equal(created.planets[filler.planetId]!.resources.crystal, 20_000 + 3_600);
    assert.equal(created.planets[poster.planetId]!.resources.metal, 20_000 + 9_000);

    const second = postPlayerTradeOffer(
      created,
      poster.playerId,
      poster.planetId,
      "deuterium",
      1_000,
      "metal",
      2_000,
      NOW,
      "pledge",
    );
    assert.equal(second.ok, true);
    if (!second.ok) return;
    const before = created.planets[poster.planetId]!.resources.deuterium;
    const cancelled = cancelPlayerTradeOffer(created, poster.playerId, second.offerId, NOW);
    assert.equal(cancelled.ok, true);
    if (!cancelled.ok) return;
    assert.equal(cancelled.refunded, 1_000);
    assert.equal(created.planets[poster.planetId]!.resources.deuterium, before + 1_000);
    assert.equal(created.playerTradeOffers?.[second.offerId!], undefined);

    const ordinary = postPlayerTradeOffer(
      created,
      poster.playerId,
      poster.planetId,
      "metal",
      1_000,
      "crystal",
      1_000,
      NOW,
    );
    assert.equal(ordinary.ok, true);
    if (!ordinary.ok) return;
    assert.equal(created.playerTradeOffers?.[ordinary.offerId!]?.kind, undefined);
  });
});
