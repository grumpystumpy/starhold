import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptyDefenses, emptyFleetShips } from "./formulas.js";
import type { FleetMission } from "./types.js";
import {
  bountyBoardView,
  createAlienBase,
  createPirateBase,
  createUniverse,
  ensureBountyBoard,
  joinUniverse,
  nextUtcDayStart,
  noteBountyClear,
  pickBountySlots,
  resolveAlienRaidArrival,
  resolvePirateRaidArrival,
  settleBountyClaim,
  utcDayKey,
} from "./world.js";

const WED = Date.UTC(2026, 9, 14, 15, 0, 0);
const THU = Date.UTC(2026, 9, 15, 1, 0, 0);

function quiet(name: string) {
  const universe = createUniverse(name, 1, 1, { lazySeed: true });
  if (universe.seedCursor) universe.seedCursor.done = true;
  universe.skipNpcRaids = true;
  universe.skipPirateTopUp = true;
  return universe;
}

describe("daily pirate bounty board", () => {
  it("picks a stable 2–3 target board for the UTC day and rolls at midnight", () => {
    const universe = quiet("board");
    const { player, planet } = joinUniverse(universe, "Board", WED);
    for (let i = 0; i < 4; i++) {
      const base = createPirateBase(
        universe.seed ?? universe.id,
        planet.coords.galaxy,
        planet.coords.system + i + 1,
        3,
        WED,
        i + 1,
      );
      universe.pirateBases![base.id] = base;
    }
    const alien = createAlienBase(
      universe,
      planet.coords.galaxy,
      planet.coords.system + 1,
      8,
      WED,
      player.id,
      4,
    );
    universe.alienBases![alien.id] = alien;
    const day = utcDayKey(WED);
    const first = pickBountySlots(universe, player, day);
    const second = pickBountySlots(universe, player, day);
    assert.deepEqual(second, first);
    assert.ok(first.length >= 2 && first.length <= 3);
    const board = ensureBountyBoard(universe, player, WED);
    assert.equal(board.dayKey, day);
    assert.deepEqual(ensureBountyBoard(universe, player, WED).slots, board.slots);
    const rolled = ensureBountyBoard(universe, player, THU);
    assert.equal(rolled.dayKey, utcDayKey(THU));
    assert.deepEqual(rolled.completed, {});
    assert.deepEqual(rolled.claimed, {});
    assert.equal(nextUtcDayStart(WED), Date.UTC(2026, 9, 15));
    const view = bountyBoardView(universe, player, THU);
    assert.equal(view.resetsAt, Date.UTC(2026, 9, 16));
    assert.ok(view.slots.every((slot) => slot.threat === "low" || slot.threat === "medium" || slot.threat === "high"));
  });

  it("completes a listed pirate or alien clear and pays the bonus once", () => {
    const universe = quiet("clear");
    const { player, planet } = joinUniverse(universe, "Clear", WED);
    const pirate = createPirateBase(
      universe.seed ?? universe.id,
      planet.coords.galaxy,
      planet.coords.system + 1,
      4,
      WED,
      1,
    );
    pirate.ships = emptyFleetShips();
    pirate.defenses = emptyDefenses();
    universe.pirateBases![pirate.id] = pirate;
    const alien = createAlienBase(
      universe,
      planet.coords.galaxy,
      planet.coords.system + 2,
      5,
      WED,
      player.id,
      1,
    );
    alien.ships = emptyFleetShips();
    alien.defenses = emptyDefenses();
    alien.buildupEndsAt = WED;
    universe.alienBases![alien.id] = alien;
    ensureBountyBoard(universe, player, WED);
    assert.ok(player.bountyBoard!.slots.some((slot) => slot.baseId === pirate.id));
    const fleet: FleetMission = {
      id: "bounty-pirate",
      ownerPlayerId: player.id,
      originPlanetId: planet.id,
      targetPlanetId: null,
      targetPlayerId: null,
      targetCoords: { ...pirate.coords },
      targetPirateBaseId: pirate.id,
      mission: "pirateRaid",
      ships: { ...emptyFleetShips(), cruiser: 30 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: WED,
      arrivesAt: WED,
      phase: "outbound",
      reportId: null,
    };
    resolvePirateRaidArrival(universe, fleet, WED);
    const pirateSlot = player.bountyBoard!.slots.find((slot) => slot.baseId === pirate.id)!;
    assert.ok(player.bountyBoard!.completed?.[String(pirateSlot.slot)]);
    const alienFleet: FleetMission = {
      ...fleet,
      id: "bounty-alien",
      targetCoords: { ...alien.coords },
      targetPirateBaseId: null,
      targetAlienBaseId: alien.id,
      mission: "alienRaid",
    };
    resolveAlienRaidArrival(universe, alienFleet, WED);
    const alienSlot = player.bountyBoard!.slots.find((slot) => slot.baseId === alien.id);
    if (alienSlot) {
      assert.ok(player.bountyBoard!.completed?.[String(alienSlot.slot)]);
    }

    const before = player.starshards ?? 0;
    const paid = settleBountyClaim(universe, player.id, pirateSlot.slot, WED);
    assert.equal(paid.ok, true);
    assert.ok((player.starshards ?? 0) > before);
    const twice = settleBountyClaim(universe, player.id, pirateSlot.slot, WED);
    assert.equal(twice.ok, false);
    if (!twice.ok) assert.match(twice.error, /already claimed/i);
    assert.equal(player.starshards, before + pirateSlot.bonus.starshards);

    const nextDay = settleBountyClaim(universe, player.id, pirateSlot.slot, THU);
    assert.equal(nextDay.ok, false);
    if (!nextDay.ok) assert.match(nextDay.error, /Clear that bounty|Unknown bounty/);
    assert.equal(player.bountyBoard?.dayKey, utcDayKey(THU));
  });

  it("does not let another commander's kill complete your bounty", () => {
    const universe = quiet("stolen");
    const owner = joinUniverse(universe, "Owner", WED);
    const rival = joinUniverse(universe, "Rival", WED + 1);
    const base = createPirateBase(
      universe.seed ?? universe.id,
      owner.planet.coords.galaxy,
      owner.planet.coords.system + 1,
      6,
      WED,
      1,
    );
    universe.pirateBases![base.id] = base;
    ensureBountyBoard(universe, owner.player, WED);
    const slot = owner.player.bountyBoard!.slots.find((row) => row.baseId === base.id);
    assert.ok(slot);
    base.destroyedAt = WED + 5;
    noteBountyClear(universe, rival.player, base.id, "pirate", WED + 5);
    const view = bountyBoardView(universe, owner.player, WED);
    const row = view.slots.find((entry) => entry.slot === slot!.slot)!;
    assert.equal(row.status, "lost");
    assert.equal(row.canClaim, false);
    const claim = settleBountyClaim(universe, owner.player.id, slot!.slot, WED);
    assert.equal(claim.ok, false);
    if (!claim.ok) assert.match(claim.error, /Clear that bounty/);
  });
});
