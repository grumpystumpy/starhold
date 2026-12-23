import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFENSES } from "./catalog.js";
import {
  defenseCombatPower,
  effectiveCombatResearch,
  unitCombatPower,
} from "./formulas.js";
import {
  createUniverse,
  joinUniverse,
  playerView,
} from "./world.js";

describe("B7-171 empire view fields", () => {
  it("reports defense totals, strength, and cargo ships for a known colony", () => {
    const universe = createUniverse("Empire View", 4);
    const joined = joinUniverse(universe, "Counter", 10_000);
    const player = universe.players[joined.player.id]!;
    player.research.weaponsTech = 2;
    player.research.shieldingTech = 1;
    player.research.armourTech = 3;
    const planet = universe.planets[joined.planet.id]!;
    planet.ships.hauler = 3;
    planet.ships.fastCargo = 2;
    planet.ships.bulkCargo = 1;
    planet.ships.scout = 4;
    planet.ships.recycler = 2;
    planet.defenses.laserBattery = 5;
    planet.defenses.needleTurret = 2;

    const view = playerView(universe, player.id, 10_100);
    const body = view.ownedPlanets.find((row) => row.id === planet.id);
    assert.ok(body);
    assert.equal(body!.cargoShips, 6);
    assert.equal(body!.defenseTotal, 7);
    assert.deepEqual(body!.defenseStock, { laserBattery: 5, needleTurret: 2 });

    const research = effectiveCombatResearch(player);
    const expected = Math.round(defenseCombatPower(planet.defenses, research));
    assert.equal(body!.defenseStrength, expected);

    const laser = DEFENSES.laserBattery;
    const one = unitCombatPower(
      laser.attack,
      laser.shield,
      laser.armor,
      laser.hull,
      research,
    );
    assert.ok(one > 0);
    assert.equal(
      Math.round(
        5 * one +
          2 *
            unitCombatPower(
              DEFENSES.needleTurret.attack,
              DEFENSES.needleTurret.shield,
              DEFENSES.needleTurret.armor,
              DEFENSES.needleTurret.hull,
              research,
            ),
      ),
      expected,
    );
  });

  it("omits zero defense and cargo fields", () => {
    const universe = createUniverse("Quiet View", 4);
    const joined = joinUniverse(universe, "Quiet", 11_000);
    const view = playerView(universe, joined.player.id, 11_100);
    const body = view.ownedPlanets[0]!;
    assert.equal(body.defenseTotal, undefined);
    assert.equal(body.defenseStrength, undefined);
    assert.equal(body.cargoShips, undefined);
    assert.equal(body.defenseStock, undefined);
  });
});
