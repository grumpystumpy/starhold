import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MINI_DRIFT_INTERVAL_MS,
  MINI_FOUND_HOLD_MS,
  WAR_CAPITAL_DRIFT_INTERVAL_MS,
  MAP_SYSTEMS,
} from "./catalog.js";
import {
  advanceUniverse,
  createAlliance,
  createUniverse,
  designateWarCapital,
  joinUniverse,
  playerStateTickDue,
} from "./world.js";
import {
  discoverMiniPlanet,
  miniDriftClock,
  relocateMovingFortress,
  tickMiniDrift,
} from "./world-mini.js";

const H = 60 * 60 * 1000;
const M = 60 * 1000;

function setup(name: string, now: number) {
  const universe = createUniverse(name, 8);
  const a = joinUniverse(universe, "Finder A", now);
  const b = joinUniverse(universe, "Finder B", now);
  return { universe, a: a.player.id, b: b.player.id };
}

function freshMini(universe: ReturnType<typeof createUniverse>, now: number, skip = 0) {
  const id = universe.miniPlanetIds![skip]!;
  const mini = universe.planets[id]!;
  mini.lastDriftAt = now;
  delete mini.driftHoldUntil;
  return mini;
}

describe("mini discovery hold (CB-90)", () => {
  it("hold is 12 real hours and drift interval is unchanged", () => {
    assert.equal(MINI_FOUND_HOLD_MS, 12 * H);
    assert.equal(MINI_DRIFT_INTERVAL_MS, 6 * H);
  });

  it("a found mini stays put for 11h59m, even across many drift intervals", () => {
    const t0 = 400_000_000;
    const { universe, a } = setup("Hold Stay", t0);
    const mini = freshMini(universe, t0);
    const sys = mini.coords.system;
    discoverMiniPlanet(universe, a, mini.id, t0);
    assert.equal(mini.driftHoldUntil, t0 + 12 * H);
    for (let t = t0 + 15 * M; t <= t0 + 11 * H + 59 * M; t += 15 * M) {
      tickMiniDrift(universe, t);
      assert.equal(universe.planets[mini.id]!.coords.system, sys, "moved at +" + (t - t0));
      assert.equal(universe.planets[mini.id]!.lastDriftAt, t0);
    }
    tickMiniDrift(universe, t0 + 12 * H - 1);
    assert.equal(universe.planets[mini.id]!.coords.system, sys);
  });

  it("the drift clock used by the state poll check is paused during a hold", () => {
    const t0 = 401_000_000;
    const { universe, a } = setup("Hold Due", t0);
    const mini = freshMini(universe, t0 - 7 * H);
    discoverMiniPlanet(universe, a, mini.id, t0);
    assert.equal(miniDriftClock(universe, mini, t0 + 7 * H), null);
    assert.equal(miniDriftClock(universe, mini, t0 + 12 * H - 1), null);
    assert.equal(miniDriftClock(universe, mini, t0 + 12 * H), t0 + 12 * H - MINI_DRIFT_INTERVAL_MS);
    assert.equal(miniDriftClock(universe, mini, t0 + 18 * H), t0 + 12 * H - MINI_DRIFT_INTERVAL_MS);
    const old = freshMini(universe, t0 - 7 * H, 1);
    assert.equal(miniDriftClock(universe, old, t0), t0 - 7 * H);
  });

  it("at the hold end the mini takes exactly one drift step, then the normal interval continues", () => {
    const t0 = 402_000_000;
    const { universe, a } = setup("Hold Resume", t0);
    const mini = freshMini(universe, t0 - 5 * H);
    discoverMiniPlanet(universe, a, mini.id, t0);
    const holdEnd = t0 + 12 * H;
    const at = () => universe.planets[mini.id]!.lastDriftAt;
    tickMiniDrift(universe, holdEnd - 1);
    assert.equal(at(), t0 - 5 * H);
    tickMiniDrift(universe, holdEnd);
    assert.equal(at(), holdEnd);
    tickMiniDrift(universe, holdEnd + MINI_DRIFT_INTERVAL_MS - 1);
    assert.equal(at(), holdEnd);
    tickMiniDrift(universe, holdEnd + MINI_DRIFT_INTERVAL_MS);
    assert.equal(at(), holdEnd + MINI_DRIFT_INTERVAL_MS);
    tickMiniDrift(universe, holdEnd + 2 * MINI_DRIFT_INTERVAL_MS);
    assert.equal(at(), holdEnd + 2 * MINI_DRIFT_INTERVAL_MS);
  });

  it("a late tick after the hold end takes only the one hold-end step, no burst", () => {
    const t0 = 410_000_000;
    const { universe, a } = setup("Hold Late", t0);
    const mini = freshMini(universe, t0 - 5 * H);
    discoverMiniPlanet(universe, a, mini.id, t0);
    const holdEnd = t0 + 12 * H;
    tickMiniDrift(universe, holdEnd + 5 * H);
    assert.equal(universe.planets[mini.id]!.lastDriftAt, holdEnd);
    tickMiniDrift(universe, holdEnd + MINI_DRIFT_INTERVAL_MS);
    assert.equal(universe.planets[mini.id]!.lastDriftAt, holdEnd + MINI_DRIFT_INTERVAL_MS);
  });

  it("hold-end timing: first step happens right at the 12-hour mark (Micah 12/25)", () => {
    const t0 = 403_000_000;
    const holdEnd = t0 + 12 * H;
    const immediate = holdEnd;
    const intervalLater = holdEnd + MINI_DRIFT_INTERVAL_MS;
    const { universe, a } = setup("Hold Proto", t0);
    const mini = freshMini(universe, t0);
    discoverMiniPlanet(universe, a, mini.id, t0);
    tickMiniDrift(universe, immediate);
    // A hold-end step sets lastDriftAt to the hold end; no step leaves it at t0.
    const movedAtHoldEnd = universe.planets[mini.id]!.lastDriftAt === holdEnd;
    const stayedAtHoldEnd = universe.planets[mini.id]!.lastDriftAt === t0;
    tickMiniDrift(universe, intervalLater);
    const steppedOneIntervalLater = mini.lastDriftAt === intervalLater;
    console.log(
      "CB90_PROTO immediate-at-hold-end moved=" + movedAtHoldEnd +
        " | interval-after-hold-end stayed=" + stayedAtHoldEnd +
        " stepped=" + steppedOneIntervalLater,
    );
    assert.equal(mini.driftHoldUntil, holdEnd);
    assert.equal(movedAtHoldEnd, true);
    assert.equal(stayedAtHoldEnd, false);
    assert.equal(steppedOneIntervalLater, true);
  });

  it("a second finder does not extend an active hold; a find after it ends starts a new one", () => {
    const t0 = 404_000_000;
    const { universe, a, b } = setup("Hold Second", t0);
    const mini = freshMini(universe, t0);
    discoverMiniPlanet(universe, a, mini.id, t0);
    discoverMiniPlanet(universe, b, mini.id, t0 + 6 * H);
    assert.equal(mini.driftHoldUntil, t0 + 12 * H);
    discoverMiniPlanet(universe, a, mini.id, t0 + 11 * H);
    assert.equal(mini.driftHoldUntil, t0 + 12 * H);
    discoverMiniPlanet(universe, b, mini.id, t0 + 13 * H);
    assert.equal(mini.driftHoldUntil, t0 + 13 * H + 12 * H);
  });

  it("an owned mini is held the same way", () => {
    const t0 = 405_000_000;
    const { universe, a } = setup("Hold Owned", t0);
    const mini = freshMini(universe, t0);
    mini.ownerPlayerId = a;
    const sys = mini.coords.system;
    discoverMiniPlanet(universe, a, mini.id, t0);
    tickMiniDrift(universe, t0 + 11 * H + 59 * M);
    assert.equal(mini.coords.system, sys);
    assert.equal(mini.driftHoldUntil, t0 + 12 * H);
  });

  it("an old save without driftHoldUntil drifts exactly as before", () => {
    const t0 = 406_000_000;
    const { universe } = setup("Hold Old", t0);
    const mini = freshMini(universe, t0);
    assert.equal("driftHoldUntil" in mini, false);
    tickMiniDrift(universe, t0 + MINI_DRIFT_INTERVAL_MS - 1);
    assert.equal(mini.lastDriftAt, t0);
    tickMiniDrift(universe, t0 + 3 * MINI_DRIFT_INTERVAL_MS);
    assert.equal(mini.lastDriftAt, t0 + 3 * MINI_DRIFT_INTERVAL_MS);
  });

  it("a war capital keeps its 12h rule even if found", () => {
    const t0 = 407_000_000;
    const { universe, a, b } = setup("Hold Capital", t0);
    const mini = freshMini(universe, t0);
    mini.ownerPlayerId = a;
    universe.players[a]!.planetIds.push(mini.id);
    assert.equal(createAlliance(universe, a, "Hold Pact", "hld", "open", t0).ok, true);
    assert.equal(designateWarCapital(universe, a, mini.id, t0).ok, true);
    discoverMiniPlanet(universe, b, mini.id, t0);
    assert.equal(mini.driftHoldUntil, undefined);
    mini.driftHoldUntil = t0 + 40 * H;
    tickMiniDrift(universe, t0 + MINI_DRIFT_INTERVAL_MS);
    assert.equal(mini.lastDriftAt, t0);
    tickMiniDrift(universe, t0 + WAR_CAPITAL_DRIFT_INTERVAL_MS);
    assert.ok((universe.planets[mini.id]!.lastDriftAt ?? 0) >= t0 + WAR_CAPITAL_DRIFT_INTERVAL_MS);
  });

  it("48h deterministic simulation: held minis stay 12h, unfound minis keep drifting", () => {
    const t0 = 408_000_000;
    const { universe, a } = setup("Hold Sim", t0);
    const ids = universe.miniPlanetIds!.slice(0, 40);
    for (const id of ids) universe.planets[id]!.lastDriftAt = t0;
    const held = ids.slice(0, 20);
    const free = ids.slice(20);
    const startSys = new Map(ids.map((id) => [id, universe.planets[id]!.coords.system]));
    for (const id of held) discoverMiniPlanet(universe, a, id, t0);
    let freeMovesBefore12 = 0;
    let heldMovesBefore12 = 0;
    let heldMovesAfter = 0;
    let heldMovesAt12 = 0;
    let heldLastAt12 = 0;
    const step = 30 * M;
    for (let t = t0 + step; t <= t0 + 48 * H; t += step) {
      const before = new Map(ids.map((id) => [id, universe.planets[id]!.coords.system]));
      advanceUniverse(universe, t);
      for (const id of held) {
        if (universe.planets[id]!.coords.system !== before.get(id)) {
          if (t < t0 + 12 * H) heldMovesBefore12++;
          else heldMovesAfter++;
          if (t === t0 + 12 * H) heldMovesAt12++;
        }
      }
      if (t === t0 + 12 * H) {
        for (const id of held) if (universe.planets[id]!.lastDriftAt === t0 + 12 * H) heldLastAt12++;
      }
      for (const id of free) {
        if (t < t0 + 12 * H && universe.planets[id]!.coords.system !== before.get(id)) freeMovesBefore12++;
      }
    }
    const freeMovedTotal = free.filter((id) => universe.planets[id]!.coords.system !== startSys.get(id)).length;
    const heldMovedTotal = held.filter((id) => universe.planets[id]!.coords.system !== startSys.get(id)).length;
    console.log(
      "CB90_SIM48H held=" + held.length + " unfound=" + free.length +
        " heldMovesBefore12h=" + heldMovesBefore12 +
        " unfoundMovesBefore12h=" + freeMovesBefore12 +
        " heldMovesAfter12h=" + heldMovesAfter +
        " heldMovesAtExactly12h=" + heldMovesAt12 +
        " heldClockAtHoldEndAfterTick=" + heldLastAt12 +
        " heldDifferFromStartAt48h=" + heldMovedTotal +
        " unfoundDifferFromStartAt48h=" + freeMovedTotal,
    );
    assert.equal(heldMovesBefore12, 0);
    assert.ok(freeMovesBefore12 > 0);
    assert.ok(heldMovesAfter > 0);
    assert.equal(heldLastAt12, held.length);
  });

  it("a Moving Fortress manual relocation clears its discovery hold", () => {
    const t0 = 409_000_000;
    const { universe, a } = setup("Hold Fortress", t0);
    const fortId = universe.miniPlanetIds!.find(
      (id) => universe.planets[id]!.flags?.miniKind === "fortress",
    );
    const id = fortId ?? universe.miniPlanetIds![3]!;
    if (!fortId) universe.planets[id]!.flags = { mini: true, miniKind: "fortress" };
    const fortId2 = id;
    const fort = universe.planets[fortId2]!;
    fort.ownerPlayerId = a;
    universe.players[a]!.planetIds.push(fortId2);
    fort.resources.deuterium = 10_000_000;
    discoverMiniPlanet(universe, a, fortId2, t0);
    assert.equal(universe.planets[fortId2]!.driftHoldUntil, t0 + 12 * H);
    const res = relocateMovingFortress(universe, a, fortId2, fort.coords.galaxy, fort.coords.system + 5 <= MAP_SYSTEMS ? fort.coords.system + 5 : fort.coords.system - 5, t0 + H);
    console.log("CB90_FORTRESS relocate ok=" + res.ok + (res.ok ? "" : " error=" + res.error));
    assert.equal(res.ok, true);
    assert.equal(universe.planets[fortId2]!.driftHoldUntil, undefined);
    assert.equal(universe.planets[fortId2]!.lastDriftAt, t0 + H);
  });
});
