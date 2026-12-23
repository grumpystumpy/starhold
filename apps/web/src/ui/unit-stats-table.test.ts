import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFENSES,
  SHIPS,
  createUniverse,
  effectiveCombatResearch,
  joinUniverse,
  playerView,
} from "@starhold/game";
import { defenseRow, shipRow } from "./render-chrome-rows";
import { setSelectedItemKey } from "./item-select";
import { defenseStatsView, shipStatsView } from "./unit-stats-table";

function commanderView() {
  const now = 1_700_000_000_000;
  const universe = createUniverse("Stats", 1);
  const { player, planet } = joinUniverse(universe, "Gunner", now);
  player.research.weaponsTech = 3;
  player.research.shieldingTech = 2;
  player.research.armourTech = 4;
  player.level = 11;
  planet.buildings.shipyard = 4;
  planet.ships.scout = 2;
  planet.defenses.laserBattery = 3;
  const view = playerView(universe, player.id, now);
  view.newbieBonusEndsAt = null;
  return view;
}

describe("base vs current unit stats", () => {
  it("applies combat research factors to a ship and a defense", () => {
    const view = commanderView();
    const research = effectiveCombatResearch(view.player)!;
    const w = 1 + (research.weaponsTech ?? 0) * 0.08;
    const s = 1 + (research.shieldingTech ?? 0) * 0.08;
    const a = 1 + (research.armourTech ?? 0) * 0.08;
    const ship = shipStatsView(view, "scout");
    const scout = SHIPS.scout;
    assert.equal(ship.rows.find((row) => row.key === "attack")?.base, scout.attack);
    assert.equal(ship.rows.find((row) => row.key === "attack")?.current, scout.attack * w);
    assert.equal(ship.rows.find((row) => row.key === "shield")?.current, scout.shield * s);
    assert.equal(ship.rows.find((row) => row.key === "armor")?.current, scout.armor * a);
    assert.equal(ship.rows.find((row) => row.key === "hull")?.current, scout.hull * a);

    const gun = defenseStatsView(view, "laserBattery");
    const laser = DEFENSES.laserBattery;
    assert.equal(gun.rows.find((row) => row.key === "attack")?.current, laser.attack * w);
    assert.equal(gun.rows.find((row) => row.key === "shield")?.current, laser.shield * s);
    assert.equal(gun.rows.find((row) => row.key === "hull")?.current, laser.hull * a);
  });

  it("puts the Base and Current table inside the ship and defense detail panels", () => {
    const view = commanderView();
    setSelectedItemKey("ship:scout");
    const ship = shipRow(
      "scout",
      view.planet,
      false,
      1,
      1,
      1,
      view.player.research,
      undefined,
      view,
    );
    const shipDetail = ship.slice(ship.indexOf('data-testid="item-detail-ship-scout"'));
    assert.match(shipDetail, /data-testid="unit-stats-ship-scout"/);
    assert.match(shipDetail, />Base</);
    assert.match(shipDetail, />Current</);

    setSelectedItemKey("defense:laserBattery");
    const defense = defenseRow("laserBattery", view.planet, false, 1, 1, undefined, view);
    const defenseDetail = defense.slice(defense.indexOf('data-testid="item-detail-defense-laserBattery"'));
    assert.match(defenseDetail, /data-testid="unit-stats-defense-laserBattery"/);
    assert.match(defenseDetail, />Base</);
    assert.match(defenseDetail, />Current</);
    setSelectedItemKey(null);
  });
});
