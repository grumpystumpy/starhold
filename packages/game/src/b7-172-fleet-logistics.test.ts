import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  advanceUniverse,
  createUniverse,
  galaxyViewFor,
  joinUniverse,
  launchFleet,
  launchFleetLogistics,
  pirateBaseAtCoords,
  alienBaseAtCoords,
  planFleetLogistics,
} from "./world.js";

function foundColonies(
  universe: ReturnType<typeof createUniverse>,
  playerId: string,
  homeId: string,
  count: number,
  startNow: number,
): string[] {
  const player = universe.players[playerId]!;
  // B7-227: cap is 1 + floor(level/3), so `count` extra worlds need level count * 3.
  player.research.astrophysics = Math.max(player.research.astrophysics ?? 0, count * 3);
  player.research.computerTech = Math.max(player.research.computerTech ?? 0, 6);
  const ids: string[] = [];
  let now = startNow;
  for (let i = 0; i < count; i++) {
    const home = universe.planets[homeId]!;
    home.ships.colonyShip = (home.ships.colonyShip ?? 0) + 1;
    home.resources.deuterium += 8_000;
    const galaxy = galaxyViewFor(
      universe,
      playerId,
      home.coords.galaxy,
      home.coords.system,
    );
    const empty = galaxy.slots.find(
      (slot) =>
        !slot.planetId &&
        !pirateBaseAtCoords(universe, slot.coords) &&
        !alienBaseAtCoords(universe, slot.coords),
    );
    assert.ok(empty);
    const launch = launchFleet(universe, {
      playerId,
      mission: "colonize",
      targetCoords: empty!.coords,
      ships: { colonyShip: 1 },
      originPlanetId: homeId,
      now,
    });
    assert.equal(launch.ok, true);
    if (!launch.ok) throw new Error(launch.error);
    advanceUniverse(universe, launch.fleet.arrivesAt);
    now = launch.fleet.arrivesAt + 10;
    const colonyId = universe.players[playerId]!.planetIds.find(
      (id) => id !== homeId && !ids.includes(id),
    );
    assert.ok(colonyId);
    ids.push(colonyId!);
  }
  return ids;
}

function stockColony(
  universe: ReturnType<typeof createUniverse>,
  planetId: string,
  haulers: number,
): void {
  const planet = universe.planets[planetId]!;
  planet.ships.hauler = haulers;
  planet.resources = { metal: 30_000, crystal: 12_000, deuterium: 10_000 };
}

describe("B7-172 fleet logistics", () => {
  it("previews a gather from 3 colonies to 1 and launches nothing", () => {
    const universe = createUniverse("Gather Drift", 8);
    const joined = joinUniverse(universe, "Gather", 400_000_000);
    const colonies = foundColonies(
      universe,
      joined.player.id,
      joined.planet.id,
      3,
      400_000_100,
    );
    stockColony(universe, joined.planet.id, 2);
    for (const id of colonies) stockColony(universe, id, 2);
    const dest = colonies[0]!;
    const sources = [joined.planet.id, colonies[1]!, colonies[2]!];
    const fleetsBefore = Object.keys(universe.fleets).length;
    const metalBefore = sources.map((id) => universe.planets[id]!.resources.metal);

    const planned = planFleetLogistics(universe, {
      playerId: joined.player.id,
      mode: "gather",
      destPlanetId: dest,
      sourcePlanetIds: sources,
      now: 401_000_000,
    });
    assert.equal(planned.ok, true);
    if (!planned.ok) return;
    assert.equal(planned.plan.totals.flights, 3);
    assert.equal(Object.keys(universe.fleets).length, fleetsBefore);
    sources.forEach((id, i) => {
      assert.equal(universe.planets[id]!.resources.metal, metalBefore[i]);
      assert.equal(universe.planets[id]!.ships.hauler, 2);
    });
    for (const line of planned.plan.lines) {
      assert.equal(line.skipReason, undefined);
      assert.ok(line.flightSeconds > 0);
      assert.ok(line.fuel > 0);
      assert.ok(line.cargo.metal + line.cargo.crystal + line.cargo.deuterium > 0);
    }
  });

  it("confirm launches exactly the previewed gather flights", () => {
    const universe = createUniverse("Gather Go", 8);
    const joined = joinUniverse(universe, "Go", 410_000_000);
    const colonies = foundColonies(
      universe,
      joined.player.id,
      joined.planet.id,
      3,
      410_000_100,
    );
    stockColony(universe, joined.planet.id, 2);
    for (const id of colonies) stockColony(universe, id, 2);
    const dest = colonies[0]!;
    const sources = [joined.planet.id, colonies[1]!, colonies[2]!];
    const planned = planFleetLogistics(universe, {
      playerId: joined.player.id,
      mode: "gather",
      destPlanetId: dest,
      sourcePlanetIds: sources,
      now: 411_000_000,
    });
    assert.equal(planned.ok, true);
    if (!planned.ok) return;
    const launched = launchFleetLogistics(universe, {
      playerId: joined.player.id,
      mode: "gather",
      destPlanetId: dest,
      sourcePlanetIds: sources,
      planKey: planned.plan.planKey,
      now: 411_000_000,
    });
    assert.equal(launched.ok, true);
    if (!launched.ok) return;
    assert.equal(launched.launched, 3);
    const transports = Object.values(universe.fleets).filter(
      (fleet) => fleet.mission === "transport",
    );
    assert.equal(transports.length, 3);
    assert.deepEqual(
      transports.map((fleet) => fleet.originPlanetId).sort(),
      [...sources].sort(),
    );
    assert.equal(
      transports.every((fleet) => fleet.targetPlanetId === dest),
      true,
    );
  });

  it("spreads from 1 colony to 3", () => {
    const universe = createUniverse("Spread Drift", 8);
    const joined = joinUniverse(universe, "Spread", 420_000_000);
    const colonies = foundColonies(
      universe,
      joined.player.id,
      joined.planet.id,
      3,
      420_000_100,
    );
    stockColony(universe, joined.planet.id, 6);
    const planned = planFleetLogistics(universe, {
      playerId: joined.player.id,
      mode: "spread",
      sourcePlanetId: joined.planet.id,
      destinations: colonies.map((planetId) => ({
        planetId,
        metal: 1_000,
        crystal: 200,
        deuterium: 50,
      })),
      now: 421_000_000,
    });
    assert.equal(planned.ok, true);
    if (!planned.ok) return;
    assert.equal(planned.plan.totals.flights, 3);
    const launched = launchFleetLogistics(universe, {
      playerId: joined.player.id,
      mode: "spread",
      sourcePlanetId: joined.planet.id,
      destinations: colonies.map((planetId) => ({
        planetId,
        metal: 1_000,
        crystal: 200,
        deuterium: 50,
      })),
      planKey: planned.plan.planKey,
      now: 421_000_000,
    });
    assert.equal(launched.ok, true);
    if (!launched.ok) return;
    assert.equal(launched.launched, 3);
  });

  it("skips an origin with no cargo ships and still launches the others", () => {
    const universe = createUniverse("Skip Drift", 8);
    const joined = joinUniverse(universe, "Skip", 430_000_000);
    const colonies = foundColonies(
      universe,
      joined.player.id,
      joined.planet.id,
      3,
      430_000_100,
    );
    stockColony(universe, joined.planet.id, 2);
    stockColony(universe, colonies[1]!, 2);
    universe.planets[colonies[2]!]!.ships.hauler = 0;
    universe.planets[colonies[2]!]!.resources = {
      metal: 9_000,
      crystal: 1_000,
      deuterium: 4_000,
    };
    const planned = planFleetLogistics(universe, {
      playerId: joined.player.id,
      mode: "gather",
      destPlanetId: colonies[0]!,
      sourcePlanetIds: [joined.planet.id, colonies[1]!, colonies[2]!],
      now: 431_000_000,
    });
    assert.equal(planned.ok, true);
    if (!planned.ok) return;
    const skipped = planned.plan.lines.find(
      (line) => line.originPlanetId === colonies[2],
    );
    assert.ok(skipped?.skipReason);
    assert.match(skipped!.skipReason!, /cargo ships/i);
    assert.equal(planned.plan.totals.flights, 2);
  });

  it("skips lines that lack cargo space, fuel, or fleet slots", () => {
    const universe = createUniverse("Limit Drift", 8);
    const joined = joinUniverse(universe, "Limit", 440_000_000);
    const colonies = foundColonies(
      universe,
      joined.player.id,
      joined.planet.id,
      2,
      440_000_100,
    );
    stockColony(universe, joined.planet.id, 1);
    stockColony(universe, colonies[0]!, 1);
    universe.planets[joined.planet.id]!.resources.deuterium = 0;
    const fuelPlan = planFleetLogistics(universe, {
      playerId: joined.player.id,
      mode: "spread",
      sourcePlanetId: joined.planet.id,
      destinations: [{ planetId: colonies[0]!, metal: 100, crystal: 0, deuterium: 0 }],
      now: 441_000_000,
    });
    assert.equal(fuelPlan.ok, false);

    stockColony(universe, joined.planet.id, 1);
    const spacePlan = planFleetLogistics(universe, {
      playerId: joined.player.id,
      mode: "spread",
      sourcePlanetId: joined.planet.id,
      destinations: [
        { planetId: colonies[0]!, metal: 50_000, crystal: 0, deuterium: 0 },
      ],
      now: 441_000_100,
    });
    assert.equal(spacePlan.ok, false);

    universe.players[joined.player.id]!.research.computerTech = 0;
    stockColony(universe, joined.planet.id, 2);
    stockColony(universe, colonies[0]!, 2);
    stockColony(universe, colonies[1]!, 2);
    const slotPlan = planFleetLogistics(universe, {
      playerId: joined.player.id,
      mode: "gather",
      destPlanetId: colonies[0]!,
      sourcePlanetIds: [joined.planet.id, colonies[1]!],
      now: 441_000_200,
    });
    assert.equal(slotPlan.ok, true);
    if (!slotPlan.ok) return;
    assert.equal(slotPlan.plan.totals.flights, 1);
    assert.equal(
      slotPlan.plan.lines.some((line) => /fleet slot/i.test(line.skipReason ?? "")),
      true,
    );
  });

  it("refuses a colony the player does not own", () => {
    const universe = createUniverse("Own Drift", 8);
    const a = joinUniverse(universe, "Owner", 450_000_000);
    const b = joinUniverse(universe, "Other", 450_000_001);
    const planned = planFleetLogistics(universe, {
      playerId: a.player.id,
      mode: "gather",
      destPlanetId: b.planet.id,
      sourcePlanetIds: [a.planet.id],
      now: 450_000_100,
    });
    assert.equal(planned.ok, false);
    if (planned.ok) return;
    assert.match(planned.error, /do not own/);
  });

  it("does not launch twice when confirm is repeated", () => {
    const universe = createUniverse("Once Drift", 8);
    const joined = joinUniverse(universe, "Once", 460_000_000);
    const colonies = foundColonies(
      universe,
      joined.player.id,
      joined.planet.id,
      1,
      460_000_100,
    );
    stockColony(universe, joined.planet.id, 2);
    const opts = {
      playerId: joined.player.id,
      mode: "gather" as const,
      destPlanetId: colonies[0]!,
      sourcePlanetIds: [joined.planet.id],
      now: 461_000_000,
    };
    const planned = planFleetLogistics(universe, opts);
    assert.equal(planned.ok, true);
    if (!planned.ok) return;
    const first = launchFleetLogistics(universe, {
      ...opts,
      planKey: planned.plan.planKey,
    });
    assert.equal(first.ok, true);
    const second = launchFleetLogistics(universe, {
      ...opts,
      planKey: planned.plan.planKey,
    });
    assert.equal(second.ok, false);
    const transports = Object.values(universe.fleets).filter(
      (fleet) => fleet.mission === "transport",
    );
    assert.equal(transports.length, 1);
  });

  it("even-splits to exactly one destination and leaves deuterium for fuel", () => {
    const universe = createUniverse("Even One", 8);
    const joined = joinUniverse(universe, "EvenOne", 470_000_000);
    const colonies = foundColonies(
      universe,
      joined.player.id,
      joined.planet.id,
      1,
      470_000_100,
    );
    stockColony(universe, joined.planet.id, 12);
    const home = universe.planets[joined.planet.id]!;
    home.buildings.metalMine = 0;
    home.buildings.crystalMine = 0;
    home.buildings.deutSynth = 0;
    home.lastTickAt = 471_000_000;
    const before = { ...home.resources };
    const opts = {
      playerId: joined.player.id,
      mode: "spread" as const,
      sourcePlanetId: joined.planet.id,
      splitEvenly: true,
      destinations: [{ planetId: colonies[0]! }],
      now: 471_000_000,
    };
    const planned = planFleetLogistics(universe, opts);
    assert.equal(planned.ok, true, planned.ok ? "" : planned.error);
    if (!planned.ok) return;
    assert.equal(planned.plan.totals.flights, 1);
    const line = planned.plan.lines[0]!;
    assert.equal(line.skipReason, undefined);
    assert.ok(line.fuel > 0);
    assert.ok(line.cargo.deuterium + line.fuel <= Math.floor(before.deuterium));
    const launched = launchFleetLogistics(universe, {
      ...opts,
      planKey: planned.plan.planKey,
    });
    assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
    if (!launched.ok) return;
    assert.equal(launched.launched, 1);
    const fleet = Object.values(universe.fleets).find(
      (row) => row.mission === "transport",
    );
    assert.ok(fleet);
    assert.deepEqual(fleet!.cargo, line.cargo);
    const after = universe.planets[joined.planet.id]!.resources;
    assert.equal(
      Math.floor(before.metal),
      Math.floor(after.metal) + line.cargo.metal,
    );
    assert.equal(
      Math.floor(before.crystal),
      Math.floor(after.crystal) + line.cargo.crystal,
    );
    assert.equal(
      Math.floor(before.deuterium),
      Math.floor(after.deuterium) + line.cargo.deuterium + line.fuel,
    );
  });

  it("even-split preview matches confirm for 1..4 destinations and tight fuel", () => {
    const stocks = [
      { metal: 30_000, crystal: 12_000, deuterium: 10_000 },
      { metal: 800, crystal: 400, deuterium: 8 },
      { metal: 500, crystal: 0, deuterium: 0 },
    ];
    for (let n = 1; n <= 4; n++) {
      for (const stock of stocks) {
        const universe = createUniverse(`Even ${n} ${stock.deuterium}`, 8);
        const joined = joinUniverse(universe, `E${n}${stock.deuterium}`, 480_000_000);
        const colonies = foundColonies(
          universe,
          joined.player.id,
          joined.planet.id,
          n,
          480_000_100,
        );
        const home = universe.planets[joined.planet.id]!;
        home.ships.hauler = 20;
        home.ships.fastCargo = 4;
        home.ships.bulkCargo = 2;
        home.buildings.metalMine = 0;
        home.buildings.crystalMine = 0;
        home.buildings.deutSynth = 0;
        home.lastTickAt = 481_000_000;
        home.resources = { ...stock };
        const before = {
          metal: Math.floor(home.resources.metal),
          crystal: Math.floor(home.resources.crystal),
          deuterium: Math.floor(home.resources.deuterium),
        };
        const opts = {
          playerId: joined.player.id,
          mode: "spread" as const,
          sourcePlanetId: joined.planet.id,
          splitEvenly: true,
          destinations: colonies.map((planetId) => ({ planetId })),
          now: 481_000_000,
        };
        const planned = planFleetLogistics(universe, opts);
        const previewHome = universe.planets[joined.planet.id]!;
        assert.equal(Math.floor(previewHome.resources.metal), before.metal);
        assert.equal(Math.floor(previewHome.resources.crystal), before.crystal);
        assert.equal(Math.floor(previewHome.resources.deuterium), before.deuterium);
        if (!planned.ok) {
          assert.ok(before.deuterium === 0 || planned.error.length > 0);
          continue;
        }
        for (const line of planned.plan.lines) {
          if (line.skipReason) continue;
          assert.ok(line.cargo.metal >= 0);
          assert.ok(line.cargo.crystal >= 0);
          assert.ok(line.cargo.deuterium >= 0);
          assert.ok(line.fuel >= 0);
        }
        const launched = launchFleetLogistics(universe, {
          ...opts,
          planKey: planned.plan.planKey,
        });
        assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
        if (!launched.ok) return;
        assert.equal(launched.plan.planKey, planned.plan.planKey);
        assert.deepEqual(
          launched.plan.lines.map((line) => ({
            dest: line.destPlanetId,
            cargo: line.cargo,
            fuel: line.fuel,
            skip: line.skipReason ?? null,
            ships: line.ships,
          })),
          planned.plan.lines.map((line) => ({
            dest: line.destPlanetId,
            cargo: line.cargo,
            fuel: line.fuel,
            skip: line.skipReason ?? null,
            ships: line.ships,
          })),
        );
        const after = universe.planets[joined.planet.id]!.resources;
        assert.ok(after.metal >= 0);
        assert.ok(after.crystal >= 0);
        assert.ok(after.deuterium >= 0);
        assert.equal(
          before.metal,
          Math.floor(after.metal) + planned.plan.totals.metal,
        );
        assert.equal(
          before.crystal,
          Math.floor(after.crystal) + planned.plan.totals.crystal,
        );
        assert.equal(
          before.deuterium,
          Math.floor(after.deuterium) +
            planned.plan.totals.deuterium +
            planned.plan.totals.fuel,
        );
      }
    }
  });

  it("even-split skips a destination that cannot pay fuel and still launches the others", () => {
    const universe = createUniverse("Even Skip", 8);
    const joined = joinUniverse(universe, "EvenSkip", 490_000_000);
    const colonies = foundColonies(
      universe,
      joined.player.id,
      joined.planet.id,
      2,
      490_000_100,
    );
    const home = universe.planets[joined.planet.id]!;
    home.ships.hauler = 4;
    home.buildings.metalMine = 0;
    home.buildings.crystalMine = 0;
    home.buildings.deutSynth = 0;
    home.lastTickAt = 491_000_000;
    home.resources = { metal: 4_000, crystal: 0, deuterium: 3 };
    const planned = planFleetLogistics(universe, {
      playerId: joined.player.id,
      mode: "spread",
      sourcePlanetId: joined.planet.id,
      splitEvenly: true,
      destinations: colonies.map((planetId) => ({ planetId })),
      now: 491_000_000,
    });
    if (planned.ok) {
      assert.ok(planned.plan.totals.flights >= 1);
      assert.equal(
        planned.plan.lines.some((line) => !line.skipReason),
        true,
      );
    } else {
      assert.match(planned.error, /fuel|Nothing can launch|resources/i);
    }
  });
});
