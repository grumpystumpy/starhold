import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EXPEDITION_SLOT, SHIPS } from "./catalog.js";
import {
  expeditionBlackHoleRoll,
  expeditionKindFromRoll,
  expeditionRoll,
} from "./world-expedition.js";
import { advanceUniverse, createUniverse, joinUniverse, launchFleet } from "./world.js";
import { graduateNewbieProtection } from "./test-graduate.js";
import { publicCombatReport } from "./combat-share.js";
import { combatTargetName, combatTechSnapshot } from "./combat-report-fields.js";
import { effectiveCombatResearch } from "./formulas-progress.js";

describe("CB-91a combat report fields", () => {
  it("stores the target planet name and both sides' tech on a new raid report", () => {
    const universe = createUniverse("CB91a Raid", 8);
    const a = joinUniverse(universe, "AtkFields", 160_000_000);
    const b = joinUniverse(universe, "DefFields", 160_000_001);
    graduateNewbieProtection(universe, universe.players[b.player.id]!);
    universe.planets[a.planet.id].ships.scout = 5;
    universe.planets[a.planet.id].resources.deuterium = 500;
    universe.planets[b.planet.id].ships.scout = 2;
    universe.planets[b.planet.id].name = "Haven Ridge";

    const launch = launchFleet(universe, a.player.id, b.planet.id, "raid", { scout: 5 }, 160_000_100);
    assert.equal(launch.ok, true);
    if (!launch.ok) return;
    advanceUniverse(universe, launch.fleet.arrivesAt);
    const report = Object.values(universe.reports ?? {})[0];
    assert.ok(report);
    assert.equal(report.targetPlanetName, "Haven Ridge");
    assert.deepEqual(
      report.techSnapshot,
      combatTechSnapshot(
        effectiveCombatResearch(universe.players[a.player.id]),
        effectiveCombatResearch(universe.players[b.player.id]),
      ),
    );
    const pub = publicCombatReport(report);
    assert.ok(pub);
    assert.equal("techSnapshot" in pub, false);
    assert.equal("targetPlanetName" in pub, false);
  });

  it("links a pirate ambush expedition report to its combat report", () => {
    const universe = createUniverse("CB91a Ambush", 8);
    const p = joinUniverse(universe, "Ambushed", 100_000);
    p.player.firstExpeditionCompleted = true;
    const planet = universe.planets[p.planet.id]!;
    let timeP = 100_100;
    const fleetIdP = "flt_pirate_ambush";
    while (
      expeditionBlackHoleRoll(fleetIdP, timeP) ||
      expeditionKindFromRoll(expeditionRoll(fleetIdP, timeP)) !== "pirates"
    ) {
      timeP++;
    }
    universe.fleets[fleetIdP] = {
      id: fleetIdP,
      ownerPlayerId: p.player.id,
      mission: "expedition",
      originPlanetId: planet.id,
      targetCoords: { galaxy: 1, system: 1, slot: EXPEDITION_SLOT },
      ships: { cruiser: 10, scout: 10 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      arrivesAt: timeP,
      returnsAt: timeP + 1000,
      phase: "outbound",
    } as (typeof universe.fleets)[string];
    advanceUniverse(universe, timeP);
    const fleet = universe.fleets[fleetIdP];
    assert.ok(fleet && fleet.reportId);
    const report = universe.expeditionReports![fleet.reportId!];
    assert.equal(report.kind, "pirates");
    assert.ok(report.ambushReportId);
    const combat = universe.reports![report.ambushReportId!];
    assert.ok(combat);
    assert.equal(report.ambushOutcome, combat.outcome);
    assert.ok(combat.techSnapshot);
    assert.equal(combat.targetPlanetName, undefined);
  });

  it("keeps the recycler cargo used for Recovery Vessel counts at 20,000", () => {
    assert.equal(SHIPS.recycler.cargo, 20_000);
    assert.equal(SHIPS.recycler.name, "Recovery Vessel");
  });

  it("trims and drops empty planet names", () => {
    assert.equal(combatTargetName("  Haven  "), "Haven");
    assert.equal(combatTargetName("   "), undefined);
    assert.equal(combatTargetName(undefined), undefined);
  });
});
