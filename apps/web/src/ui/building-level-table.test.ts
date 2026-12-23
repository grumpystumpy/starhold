import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createUniverse,
  energyProduced,
  joinUniverse,
  mineOutputPerHour,
  playerView,
  storageCap,
} from "@starhold/game";
import { fmt } from "./format";
import { buildingLevelRows, buildingLevelStat } from "./building-level-table";
import { buildingRow } from "./render-chrome-join";
import { setSelectedItemKey } from "./item-select";

function liveView() {
  const now = 1_700_000_000_000;
  const universe = createUniverse("Levels", 1);
  const { player, planet } = joinUniverse(universe, "Builder", now);
  planet.buildings.metalMine = 4;
  planet.buildings.metalStorage = 3;
  planet.buildings.solarPlant = 5;
  planet.coords.slot = 8;
  player.research.metallurgistTech = 0;
  player.research.energyTech = 0;
  return playerView(universe, player.id, now);
}

describe("building level table", () => {
  it("matches game formulas for a metal mine, a vault, and the solar array", () => {
    const view = liveView();
    for (const level of [1, 4, 7]) {
      const minePlanet = { ...view.planet, buildings: { ...view.planet.buildings, metalMine: level } };
      const expectedMine = buildingLevelStat({ ...view, planet: minePlanet }, "metalMine", level);
      assert.equal(expectedMine.label, "Metal/h");
      assert.ok(mineOutputPerHour("metal", level) > 0);
      assert.equal(buildingLevelStat(view, "metalMine", level).value, expectedMine.value);

      const store = buildingLevelStat(view, "metalStorage", level);
      assert.equal(store.label, "Capacity");
      assert.equal(store.value, fmt(storageCap(level)));

      const solarPlanet = { ...view.planet, buildings: { ...view.planet.buildings, solarPlant: level } };
      const solar = buildingLevelStat({ ...view, planet: solarPlanet }, "solarPlant", level);
      assert.equal(solar.label, "Energy/h");
      assert.equal(solar.value, fmt(energyProduced(solarPlanet, 1)));
    }
  });

  it("marks the current and next levels and keeps storage as capacity", () => {
    const view = liveView();
    const rows = buildingLevelRows(view, "metalMine");
    assert.ok(rows.some((row) => row.level === 4 && row.current));
    assert.ok(rows.some((row) => row.level === 5 && row.next));
    const storage = buildingLevelRows(view, "metalStorage");
    assert.equal(storage[0]?.statLabel, "Capacity");
    setSelectedItemKey("building:metalMine");
    const html = buildingRow(
      "metalMine",
      view.planet,
      view.player,
      1,
      view.now,
      false,
      undefined,
      view.economy.energy,
      view.economy,
      view,
    );
    assert.match(html, /data-testid="item-detail-building-metalMine"/);
    assert.match(html, /data-testid="level-table-metalMine"/);
    assert.match(html, /data-level-mark="current"/);
    assert.match(html, /data-testid="item-delta-building-metalMine"/);
    setSelectedItemKey(null);
  });
});
