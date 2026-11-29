import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  allianceBonusesForPlayer,
  allianceResearchFactor,
  allianceResearchNextCost,
  effectiveCombatResearch,
  emptyDefenses,
  fleetCargoCapacity,
  flightSecondsOneWay,
  fuelCostOneWay,
  resolveCombat,
} from "./formulas.js";
import type { FleetShips, Resources, UniverseState } from "./types.js";
import { installDeterministicInputs } from "./test-determinism.js";
import { graduateNewbieProtection } from "./test-graduate.js";
import { emptyShips } from "./world-bootstrap.js";
import {
  galaxyEventDebrisMult,
  galaxyEventShieldMods,
} from "./world-galaxy-events.js";
import {
  advanceUniverse,
  buyAllianceResearch,
  createAlliance,
  createUniverse,
  donateToAlliance,
  joinAlliance,
  joinUniverse,
  launchFleet,
  leaveAlliance,
  playerView,
  setAllianceClass,
  setAllianceRole,
} from "./world.js";

function costTotal(cost: Resources): number {
  return cost.metal + cost.crystal + cost.deuterium;
}

function allianceOf(universe: UniverseState, playerId: string) {
  const id = universe.players[playerId]?.allianceId;
  assert.ok(id);
  const alliance = universe.alliances?.[id!];
  assert.ok(alliance);
  return alliance!;
}

describe("alliance treasury and research", () => {
  it("prices the next level from the exponential formula", () => {
    assert.deepEqual(allianceResearchNextCost(0), {
      metal: 400_000,
      crystal: 200_000,
      deuterium: 100_000,
    });
    assert.equal(costTotal(allianceResearchNextCost(0)), 700_000);
    assert.deepEqual(allianceResearchNextCost(1), {
      metal: 580_000,
      crystal: 290_000,
      deuterium: 145_000,
    });
    assert.deepEqual(allianceResearchNextCost(10), {
      metal: 16_433_876,
      crystal: 8_216_938,
      deuterium: 4_108_469,
    });
    assert.deepEqual(allianceResearchNextCost(20), {
      metal: 675_180_725,
      crystal: 337_590_362,
      deuterium: 168_795_181,
    });
    // Reaching level 10 (from 9) and level 20 (from 19).
    assert.equal(costTotal(allianceResearchNextCost(9)), 19_833_986);
    assert.equal(costTotal(allianceResearchNextCost(19)), 814_873_287);
    assert.equal(allianceResearchFactor(null, 1), 1);
  });

  it("donates from an owned planet and rejects a shortfall without changing anything", () => {
    const universe = createUniverse("donate", 1);
    const now = 2_000_000;
    const member = joinUniverse(universe, "Donor", now);
    const outsider = joinUniverse(universe, "Outsider", now + 1);
    assert.equal(
      createAlliance(universe, member.player.id, "Vault", "VLT", "open", now).ok,
      true,
    );
    const alliance = allianceOf(universe, member.player.id);
    alliance.members[member.player.id]!.joinedAt = now - 86_400_000;
    const planet = universe.planets[member.planet.id]!;
    planet.resources = { metal: 1_000, crystal: 400, deuterium: 50 };
    const beforePlanet = { ...planet.resources };
    const short = donateToAlliance(
      universe,
      member.player.id,
      planet.id,
      { metal: 100, crystal: 500, deuterium: 0 },
      now + 2,
    );
    assert.equal(short.ok, false);
    if (!short.ok) assert.match(short.error, /Not enough/);
    assert.deepEqual(planet.resources, beforePlanet);
    assert.equal(allianceOf(universe, member.player.id).treasury, undefined);

    const otherPlanet = universe.planets[outsider.planet.id]!;
    const stolen = donateToAlliance(
      universe,
      member.player.id,
      otherPlanet.id,
      { metal: 10, crystal: 0, deuterium: 0 },
      now + 3,
    );
    assert.equal(stolen.ok, false);
    assert.deepEqual(planet.resources, beforePlanet);

    const rejected = donateToAlliance(
      universe,
      outsider.player.id,
      otherPlanet.id,
      { metal: 10, crystal: 0, deuterium: 0 },
      now + 4,
    );
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.match(rejected.error, /Not in an alliance/);
    assert.equal(otherPlanet.resources.metal, outsider.planet.resources.metal);

    const paid = donateToAlliance(
      universe,
      member.player.id,
      planet.id,
      { metal: 100, crystal: 40, deuterium: 5 },
      now + 5,
    );
    assert.equal(paid.ok, true);
    assert.deepEqual(planet.resources, { metal: 900, crystal: 360, deuterium: 45 });
    assert.deepEqual(allianceOf(universe, member.player.id).treasury, {
      metal: 100,
      crystal: 40,
      deuterium: 5,
    });
    assert.equal(allianceOf(universe, member.player.id).donations?.length, 1);
  });

  it("keeps the newest 50 donations", () => {
    const universe = createUniverse("donate-ring", 1);
    const now = 3_000_000;
    const member = joinUniverse(universe, "Ring", now);
    assert.equal(
      createAlliance(universe, member.player.id, "Ring", "RNG", "open", now).ok,
      true,
    );
    allianceOf(universe, member.player.id).members[member.player.id]!.joinedAt =
      now - 86_400_000;
    const planet = universe.planets[member.planet.id]!;
    planet.resources.metal = 100;
    for (let i = 0; i < 51; i += 1) {
      const result = donateToAlliance(
        universe,
        member.player.id,
        planet.id,
        { metal: 1, crystal: 0, deuterium: 0 },
        now + 10 + i,
      );
      assert.equal(result.ok, true, result.ok ? "" : result.error);
    }
    const donations = allianceOf(universe, member.player.id).donations ?? [];
    assert.equal(donations.length, 50);
    assert.equal(donations[0]?.at, now + 10 + 50);
    assert.equal(donations[49]?.at, now + 10 + 1);
    assert.equal(
      donations.some((row) => row.at === now + 10),
      false,
    );
  });

  it("lets the Leader and an Officer buy, rejects a Member, and stays atomic", () => {
    const universe = createUniverse("buy-role", 1);
    const now = 4_000_000;
    const leader = joinUniverse(universe, "Lead", now);
    const officer = joinUniverse(universe, "Off", now + 1);
    const member = joinUniverse(universe, "Mem", now + 2);
    assert.equal(
      createAlliance(universe, leader.player.id, "Lab", "LAB", "open", now).ok,
      true,
    );
    assert.equal(joinAlliance(universe, officer.player.id, { tag: "LAB" }, now + 3).ok, true);
    assert.equal(joinAlliance(universe, member.player.id, { tag: "LAB" }, now + 4).ok, true);
    assert.equal(
      setAllianceRole(universe, leader.player.id, officer.player.id, "officer", now + 5).ok,
      true,
    );
    const alliance = allianceOf(universe, leader.player.id);
    alliance.treasury = { metal: 400_000, crystal: 200_000, deuterium: 50_000 };
    const before = { ...alliance.treasury };
    const memberBuy = buyAllianceResearch(
      universe,
      member.player.id,
      "allianceWeapons",
      now + 6,
    );
    assert.equal(memberBuy.ok, false);
    if (!memberBuy.ok) assert.match(memberBuy.error, /Leader or an Officer/);
    assert.deepEqual(alliance.treasury, before);
    assert.equal(alliance.research, undefined);

    const short = buyAllianceResearch(
      universe,
      officer.player.id,
      "allianceWeapons",
      now + 7,
    );
    assert.equal(short.ok, false);
    if (!short.ok) assert.match(short.error, /cannot pay/);
    assert.deepEqual(alliance.treasury, before);
    assert.equal(alliance.research, undefined);

    alliance.treasury = { metal: 400_000, crystal: 200_000, deuterium: 100_000 };
    const bought = buyAllianceResearch(
      universe,
      officer.player.id,
      "allianceShields",
      now + 8,
    );
    assert.equal(bought.ok, true);
    assert.equal(alliance.research?.allianceShields, 1);
    assert.deepEqual(alliance.treasury, { metal: 0, crystal: 0, deuterium: 0 });

    alliance.treasury = { metal: 580_000, crystal: 290_000, deuterium: 145_000 };
    const second = buyAllianceResearch(
      universe,
      leader.player.id,
      "allianceShields",
      now + 9,
    );
    assert.equal(second.ok, true);
    assert.equal(alliance.research?.allianceShields, 2);
  });

  it("buys level 50 when the treasury can pay", () => {
    const universe = createUniverse("buy-50", 1);
    const now = 5_000_000;
    const leader = joinUniverse(universe, "Deep", now);
    assert.equal(
      createAlliance(universe, leader.player.id, "Deep", "DEEP", "open", now).ok,
      true,
    );
    const alliance = allianceOf(universe, leader.player.id);
    alliance.research = { allianceDrives: 49 };
    const cost = allianceResearchNextCost(49);
    alliance.treasury = { ...cost };
    const bought = buyAllianceResearch(
      universe,
      leader.player.id,
      "allianceDrives",
      now + 1,
    );
    assert.equal(bought.ok, true, bought.ok ? "" : bought.error);
    assert.equal(alliance.research?.allianceDrives, 50);
    assert.deepEqual(alliance.treasury, { metal: 0, crystal: 0, deuterium: 0 });
  });

  it("applies each bonus once, stacked with player research and alliance class", () => {
    const restore = installDeterministicInputs(0x138138, 6_000_000);
    try {
      const universe = createUniverse("stack-fight", 1);
      const now = 6_000_000;
      const atk = joinUniverse(universe, "Atk", now);
      const def = joinUniverse(universe, "Def", now + 1);
      graduateNewbieProtection(universe, def.player);
      assert.equal(
        createAlliance(universe, atk.player.id, "Atk Pact", "ATK", "open", now).ok,
        true,
      );
      assert.equal(
        createAlliance(universe, def.player.id, "Def Pact", "DEF", "open", now + 2).ok,
        true,
      );
      assert.equal(setAllianceClass(universe, atk.player.id, "destroyer", now + 3).ok, true);
      assert.equal(setAllianceClass(universe, def.player.id, "builder", now + 4).ok, true);
      atk.player.research.weaponsTech = 2;
      atk.player.research.armourTech = 3;
      def.player.research.armourTech = 1;
      def.player.research.shieldingTech = 1;
      const atkAlliance = allianceOf(universe, atk.player.id);
      const defAlliance = allianceOf(universe, def.player.id);
      atkAlliance.research = {
        allianceWeapons: 10,
        allianceShields: 5,
        allianceArmor: 50,
      };
      defAlliance.research = {
        allianceWeapons: 4,
        allianceShields: 8,
        allianceArmor: 50,
      };
      const origin = universe.planets[atk.planet.id]!;
      const target = universe.planets[def.planet.id]!;
      origin.resources.deuterium = 80_000;
      origin.lastTickAt = now + 20;
      target.lastTickAt = now + 20;
      origin.ships = emptyShips();
      target.ships = emptyShips();
      origin.ships.cruiser = 8;
      target.ships.cruiser = 8;
      const atkBefore = { ...origin.ships } as FleetShips;
      const defBefore = { ...target.ships } as FleetShips;
      const defensesBefore = { ...(target.defenses ?? emptyDefenses()) };
      const launched = launchFleet(
        universe,
        atk.player.id,
        target.id,
        "raid",
        { cruiser: 8 },
        now + 20,
      );
      assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
      if (!launched.ok) return;
      advanceUniverse(universe, launched.fleet.arrivesAt);
      const report = Object.values(universe.reports).find(
        (row) => row.missionId === launched.fleet.id,
      );
      assert.ok(report);
      const atkAlly = allianceBonusesForPlayer(universe, atk.player.id, launched.fleet.arrivesAt);
      const defAlly = allianceBonusesForPlayer(universe, def.player.id, launched.fleet.arrivesAt);
      assert.equal(atkAlly.shipWeapon, 1 * 1.1);
      assert.equal(atkAlly.shipShield, 1.05 * 1.05);
      assert.equal(atkAlly.shipArmor, 1.5);
      assert.equal(defAlly.shipWeapon, 0.95 * 1.04);
      assert.equal(defAlly.shipShield, 0.95 * 1.08);
      assert.equal(defAlly.shipArmor, 1.5);
      const eventShields = galaxyEventShieldMods(
        universe,
        target.coords,
        launched.fleet.arrivesAt,
        atkAlly.shipShield,
        defAlly.shipShield,
      );
      const expected = resolveCombat(
        atkBefore,
        defBefore,
        defensesBefore,
        effectiveCombatResearch(atk.player),
        effectiveCombatResearch(def.player),
        {
          defensePower: 1,
          attackMult: 1,
          defenseSlot: target.coords.slot,
          seed: `${launched.fleet.id}:${launched.fleet.arrivesAt}`,
          attackerShieldMult: eventShields.attackerShieldMult,
          defenderShieldMult: eventShields.defenderShieldMult,
          attackerArmorMult: atkAlly.shipArmor,
          defenderArmorMult: defAlly.shipArmor,
          attackerHullMult: atkAlly.shipArmor,
          defenderHullMult: defAlly.shipArmor,
          attackerWeaponMult: atkAlly.shipWeapon,
          defenderWeaponMult: defAlly.shipWeapon,
          defenderDefenseStatMult: defAlly.defenseStat,
          defenderUnitStatMult: 1,
          debrisMult: galaxyEventDebrisMult(
            universe,
            target.coords,
            launched.fleet.arrivesAt,
          ),
        },
      );
      assert.deepEqual(report!.attackerAfter, expected.attackerAfter);
      assert.deepEqual(report!.defenderAfter, expected.defenderAfter);
      const withoutArmor = resolveCombat(
        atkBefore,
        defBefore,
        defensesBefore,
        effectiveCombatResearch(atk.player),
        effectiveCombatResearch(def.player),
        {
          defensePower: 1,
          attackMult: 1,
          defenseSlot: target.coords.slot,
          seed: `${launched.fleet.id}:${launched.fleet.arrivesAt}`,
          attackerShieldMult: eventShields.attackerShieldMult,
          defenderShieldMult: eventShields.defenderShieldMult,
          attackerArmorMult: 1,
          defenderArmorMult: 1,
          attackerHullMult: 1,
          defenderHullMult: 1,
          attackerWeaponMult: atkAlly.shipWeapon,
          defenderWeaponMult: defAlly.shipWeapon,
          defenderDefenseStatMult: defAlly.defenseStat,
          defenderUnitStatMult: 1,
          debrisMult: galaxyEventDebrisMult(
            universe,
            target.coords,
            launched.fleet.arrivesAt,
          ),
        },
      );
      assert.notDeepEqual(expected.attackerAfter, withoutArmor.attackerAfter);
    } finally {
      restore();
    }
  });

  it("drops the bonuses when a member leaves, and leaves non-members unchanged", () => {
    const universe = createUniverse("leave-bonus", 1);
    const now = 7_000_000;
    const member = joinUniverse(universe, "Member", now);
    const other = joinUniverse(universe, "Other", now + 1);
    assert.equal(
      createAlliance(universe, member.player.id, "Leave", "LVE", "open", now).ok,
      true,
    );
    const alliance = allianceOf(universe, member.player.id);
    alliance.research = {
      allianceWeapons: 10,
      allianceDrives: 10,
      allianceCargo: 10,
      allianceFuel: 10,
      allianceArmor: 10,
      allianceShields: 10,
    };
    const joined = allianceBonusesForPlayer(universe, member.player.id, now);
    assert.equal(joined.shipWeapon, 1.1);
    assert.equal(joined.cargoMult, 1.2);
    assert.equal(leaveAlliance(universe, member.player.id, now + 2).ok, true);
    const left = allianceBonusesForPlayer(universe, member.player.id, now + 3);
    assert.equal(left.shipWeapon, 1);
    assert.equal(left.shipShield, 1);
    assert.equal(left.fleetSpeed, 1);
    assert.equal(left.shipArmor, 1);
    assert.equal(left.cargoMult, 1);
    assert.equal(left.fuelMult, 1);
    const outsider = allianceBonusesForPlayer(universe, other.player.id, now);
    assert.equal(outsider.shipWeapon, 1);
    assert.equal(outsider.cargoMult, 1);
    assert.equal(outsider.fuelMult, 1);
    assert.equal(outsider.shipArmor, 1);
    assert.equal(outsider.fleetSpeed, 1);
  });

  it("matches cargo, fuel, and speed between launch and the composer factors", () => {
    const universe = createUniverse("preview-match", 1);
    const now = 8_000_000;
    const pilot = joinUniverse(universe, "Pilot", now);
    const foe = joinUniverse(universe, "Foe", now + 1);
    assert.equal(
      createAlliance(universe, pilot.player.id, "Fast", "FST", "open", now).ok,
      true,
    );
    const alliance = allianceOf(universe, pilot.player.id);
    alliance.research = {
      allianceDrives: 10,
      allianceCargo: 10,
      allianceFuel: 10,
    };
    const origin = universe.planets[pilot.planet.id]!;
    const target = universe.planets[foe.planet.id]!;
    origin.coords = { galaxy: 1, system: 2, slot: 3 };
    target.coords = { galaxy: 1, system: 2, slot: 8 };
    origin.lastTickAt = now + 10;
    origin.resources = { metal: 2_000_000, crystal: 2_000_000, deuterium: 2_000_000 };
    origin.ships = emptyShips();
    origin.ships.hauler = 4;
    const ally = allianceBonusesForPlayer(universe, pilot.player.id, now + 10);
    assert.equal(ally.fleetSpeed, 1.1);
    assert.equal(ally.cargoMult, 1.2);
    assert.ok(Math.abs(ally.fuelMult - 1 / 1.2) < 1e-12);
    const ships = { hauler: 4 };
    const cap = fleetCargoCapacity(ships, pilot.player.research.cargoHoldTech ?? 0, ally.cargoMult);
    const bare = fleetCargoCapacity(ships, 0, 1);
    assert.equal(cap, Math.floor(bare * 1.2));
    const fuel = fuelCostOneWay(origin.coords, target.coords, ships, ally.fuelMult);
    const seconds = flightSecondsOneWay(
      origin.coords,
      target.coords,
      ships,
      universe.fleetSpeed * ally.fleetSpeed,
      0,
      undefined,
      0,
    );
    const deutBefore = origin.resources.deuterium;
    const launched = launchFleet(
      universe,
      pilot.player.id,
      target.id,
      "deploy",
      ships,
      now + 10,
    );
    assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
    if (!launched.ok) return;
    assert.equal(deutBefore - universe.planets[origin.id]!.resources.deuterium, fuel);
    assert.equal(
      (launched.fleet.arrivesAt - launched.fleet.departedAt) / 1000,
      seconds,
    );
    delete universe.fleets[launched.fleet.id];
    const home = universe.planets[pilot.planet.id]!;
    home.ships = emptyShips();
    home.ships.hauler = 4;
    home.resources.deuterium = 2_000_000;
    const colonyId = "plnt_preview_colony";
    universe.planets[colonyId] = {
      ...structuredClone(home),
      id: colonyId,
      name: "Colony",
      coords: { galaxy: 1, system: 2, slot: 4 },
      resources: { metal: 0, crystal: 0, deuterium: 0 },
      ships: emptyShips(),
      lastTickAt: now + 30,
    };
    pilot.player.planetIds.push(colonyId);
    home.resources.metal = cap;
    home.lastTickAt = now + 30;
    const loaded = launchFleet(
      universe,
      {
        playerId: pilot.player.id,
        mission: "transport",
        ships,
        targetPlanetId: colonyId,
        cargo: { metal: cap, crystal: 0, deuterium: 0 },
        now: now + 30,
        originPlanetId: home.id,
      },
    );
    assert.equal(loaded.ok, true, loaded.ok ? "" : loaded.error);
    if (loaded.ok) delete universe.fleets[loaded.fleet.id];
    const live = universe.planets[home.id]!;
    live.ships = emptyShips();
    live.ships.hauler = 4;
    live.resources.metal = cap + 1;
    live.resources.deuterium = 2_000_000;
    live.lastTickAt = now + 40;
    const over = launchFleet(
      universe,
      {
        playerId: pilot.player.id,
        mission: "transport",
        ships,
        targetPlanetId: colonyId,
        cargo: { metal: cap + 1, crystal: 0, deuterium: 0 },
        now: now + 40,
        originPlanetId: home.id,
      },
    );
    assert.equal(over.ok, false);
    if (!over.ok) assert.match(over.error, /Cargo exceeds/);
    const view = playerView(universe, pilot.player.id, now + 40);
    assert.equal(view.alliance?.flight?.fleetSpeed, ally.fleetSpeed);
    assert.equal(view.alliance?.flight?.cargoMult, ally.cargoMult);
    assert.equal(view.alliance?.flight?.fuelMult, ally.fuelMult);
  });
});
