import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { CombatReport, FleetMission, UniverseState } from "./types.js";
import { migrateOrResetUniverse } from "./world-migrate.js";
import { graduateNewbieProtection } from "./test-graduate.js";
import {
  createUniverse,
  joinUniverse,
  launchFleet,
  setVacationMode,
} from "./world.js";
import {
  PUSH_DEVICE_CAP,
  PUSH_SENDS_PER_INVOCATION,
  pushIntentsBetween,
  pushSnap,
} from "./push-intents.js";

function raidReady() {
  const now = 50_000_000;
  const universe = createUniverse("Push alerts", 1);
  const attacker = joinUniverse(universe, "Raider", now);
  const defender = joinUniverse(universe, "Victim", now + 1);
  graduateNewbieProtection(universe, universe.players[defender.player.id]!);
  graduateNewbieProtection(universe, universe.players[attacker.player.id]!);
  universe.players[attacker.player.id]!.research.computerTech = 2;
  const origin = universe.planets[attacker.planet.id]!;
  origin.ships.scout = 4;
  origin.ships.probe = 1;
  origin.resources.deuterium = 50_000;
  return { now, universe, attacker, defender };
}

function fleet(partial: Partial<FleetMission> & Pick<FleetMission, "id">): FleetMission {
  return {
    ownerPlayerId: "npc_pirates",
    originPlanetId: "base",
    targetPlanetId: null,
    targetPlayerId: null,
    targetCoords: { galaxy: 1, system: 1, slot: 1 },
    mission: "raid",
    ships: { scout: 1 },
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    departedAt: 1,
    arrivesAt: 2,
    phase: "outbound",
    reportId: null,
    ...partial,
  };
}

describe("B7-87 push intents", () => {
  it("B7-87 alerts the defender when a player raid launches and ignores espionage", () => {
    const { now, universe, attacker, defender } = raidReady();
    const before = pushSnap(universe);
    const launched = launchFleet(
      universe,
      attacker.player.id,
      defender.planet.id,
      "raid",
      { scout: 1 },
      now,
    );
    assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
    const intents = pushIntentsBetween(universe, before, now);
    assert.equal(intents.length, 1);
    const alert = intents[0]!;
    assert.equal(alert.playerId, defender.player.id);
    assert.equal(alert.kind, "hostile-inbound");
    assert.equal(alert.urgency, "high");
    assert.equal(alert.playerId === attacker.player.id, false);
    assert.equal(alert.body.includes("scout"), false);
    assert.equal(/Raider/.test(alert.title + alert.body), false);
    assert.match(alert.body, /Victim/);
    assert.equal(alert.ttlSec > 0, true);
    assert.equal(alert.topic.length <= 32, true);
    const again = pushIntentsBetween(universe, pushSnap(universe), now + 1);
    assert.deepEqual(again, []);

    const spyBefore = pushSnap(universe);
    const spy = launchFleet(
      universe,
      attacker.player.id,
      defender.planet.id,
      "espionage",
      { probe: 1 },
      now + 2,
    );
    assert.equal(spy.ok, true, spy.ok ? "" : spy.error);
    assert.deepEqual(pushIntentsBetween(universe, spyBefore, now + 2), []);
  });

  it("B7-87 alerts only the defender for an NPC pirate fleet and skips a fortress", () => {
    const { now, universe, defender } = raidReady();
    const before = pushSnap(universe);
    const planet = universe.planets[defender.planet.id]!;
    const inbound = fleet({
      id: "flt_npc_1",
      targetPlanetId: planet.id,
      targetPlayerId: defender.player.id,
      targetCoords: planet.coords,
      arrivesAt: now + 120_000,
    });
    universe.fleets[inbound.id] = inbound;
    const intents = pushIntentsBetween(universe, before, now);
    assert.equal(intents.length, 1);
    assert.equal(intents[0]!.playerId, defender.player.id);
    assert.equal(intents.some((row) => row.playerId === "npc_pirates"), false);

    const hidden = pushSnap(universe);
    planet.flags = { mini: true, miniKind: "fortress" };
    universe.fleets.flt_fort = fleet({
      id: "flt_fort",
      targetPlanetId: planet.id,
      targetPlayerId: defender.player.id,
      targetCoords: planet.coords,
      arrivesAt: now + 90_000,
    });
    assert.deepEqual(pushIntentsBetween(universe, hidden, now), []);
  });

  it("B7-87 vacation raids stay blocked the same way combat already blocks them", () => {
    const { now, universe, attacker, defender } = raidReady();
    setVacationMode(universe, defender.player.id, true, now);
    const before = pushSnap(universe);
    const launched = launchFleet(
      universe,
      attacker.player.id,
      defender.planet.id,
      "raid",
      { scout: 1 },
      now,
    );
    assert.equal(launched.ok, false);
    assert.deepEqual(pushIntentsBetween(universe, before, now), []);
  });

  it("B7-87 tells the owner a fleet returned without listing hulls", () => {
    const { now, universe, attacker } = raidReady();
    const before = pushSnap(universe);
    const player = universe.players[attacker.player.id]!;
    player.eventLog = [
      {
        id: "evt_back",
        kind: "fleetReturn",
        createdAt: now,
        title: "Fleet returned to Home",
        body: "raid · 4× Recon Drone",
        meta: { fleetId: "flt_home", planetId: attacker.planet.id, mission: "raid" },
      },
    ];
    const intents = pushIntentsBetween(universe, before, now);
    assert.equal(intents.length, 1);
    assert.equal(intents[0]!.kind, "fleet-return");
    assert.equal(intents[0]!.playerId, attacker.player.id);
    assert.equal(intents[0]!.urgency, "normal");
    assert.equal(intents[0]!.body.includes("Recon"), false);
    assert.equal(intents[0]!.body.includes("4"), false);
    assert.equal(pushIntentsBetween(universe, pushSnap(universe), now).length, 0);
  });

  it("B7-87 sends a combat report only to the commanders on that report", () => {
    const { now, universe, attacker, defender } = raidReady();
    const ally = joinUniverse(universe, "Ally", now + 3);
    const before = pushSnap(universe);
    const report = {
      id: "rpt_1",
      at: now,
      missionId: "flt_x",
      attackerPlayerId: attacker.player.id,
      defenderPlayerId: defender.player.id,
      attackerName: "Raider",
      defenderName: "Victim",
      targetCoords: defender.planet.coords,
      attackerBefore: { scout: 9 },
      attackerAfter: { scout: 1 },
      defenderBefore: {},
      defenderAfter: {},
      defensesBefore: {},
      defensesAfter: {},
      loot: { metal: 10, crystal: 0, deuterium: 0 },
      debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
      outcome: "attacker_win",
      rounds: 1,
      summary: "9 scouts lost",
      acsParticipantIds: [attacker.player.id, ally.player.id],
    } as CombatReport;
    universe.reports[report.id] = report;
    const intents = pushIntentsBetween(universe, before, now);
    const ids = intents.map((row) => row.playerId).sort();
    assert.deepEqual(ids, [ally.player.id, attacker.player.id, defender.player.id].sort());
    for (const row of intents) {
      assert.equal(row.kind, "combat-report");
      assert.equal(row.body.includes("scout"), false);
      assert.equal(row.body.includes("9"), false);
      assert.equal(row.dedupeKey, `${row.playerId}:combat-report:${report.id}`);
    }
    const npcBefore = pushSnap(universe);
    universe.reports.rpt_npc = {
      ...report,
      id: "rpt_npc",
      attackerPlayerId: "npc_aliens",
      defenderPlayerId: defender.player.id,
      acsParticipantIds: undefined,
    };
    const npc = pushIntentsBetween(universe, npcBefore, now);
    assert.deepEqual(npc.map((row) => row.playerId), [defender.player.id]);
  });

  it("B7-87 keeps the send and device caps explicit", () => {
    assert.equal(PUSH_DEVICE_CAP, 4);
    assert.equal(PUSH_SENDS_PER_INVOCATION, 20);
  });
});

describe("B7-87 old saves", () => {
  it("B7-87 loads an old save and the in-flight fleet fixture unchanged", () => {
    function read(name: string, fromServer = false): UniverseState {
      const path = fileURLToPath(
        new URL(
          fromServer
            ? `../../../apps/server/src/fixtures/${name}`
            : `./fixtures/${name}`,
          import.meta.url,
        ),
      );
      return JSON.parse(readFileSync(path, "utf8")) as UniverseState;
    }

    for (const raw of [read("pre-row-save.json", true), read("in-flight-fleet-save.json")]) {
      const first = migrateOrResetUniverse(structuredClone(raw));
      assert.equal(first.didReset, false);
      const fleetIds = Object.keys(first.universe.fleets).sort();
      const metal = Object.values(first.universe.planets)[0]?.resources.metal;
      const again = migrateOrResetUniverse(structuredClone(first.universe));
      assert.equal(again.didReset, false);
      assert.deepEqual(Object.keys(again.universe.fleets).sort(), fleetIds);
      assert.equal(Object.values(again.universe.planets)[0]?.resources.metal, metal);
      assert.equal("pushSubscriptions" in again.universe, false);
      assert.deepEqual(pushIntentsBetween(again.universe, pushSnap(again.universe), 1), []);
    }
  });
});
