import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  GALAXY_NEWS_CAP,
  GALAXY_NEWS_MAJOR_BATTLE_DEBRIS,
  RIVALS_CAP,
} from "./data/tuning.js";
import { emptyDefenses, emptyFleetShips, normalizeFleetShips } from "./formulas.js";
import { notePirateBossKilled } from "./galaxy-news.js";
import { recordCombatReport } from "./combat-share.js";
import type { CombatReport, FleetMission, UniverseState } from "./types.js";
import { migrateOrResetUniverse } from "./world-migrate.js";
import {
  advanceUniverse,
  alienBaseAtCoords,
  createAlliance,
  createUniverse,
  declareAllianceWar,
  galaxyViewFor,
  joinUniverse,
  launchFleet,
  moonRoll,
  pirateBaseAtCoords,
  playerView,
  resolvePirateRaidArrival,
  resolveWar,
  tickPirates,
  tryFormMoon,
} from "./world.js";

function report(
  id: string,
  at: number,
  attackerId: string,
  defenderId: string,
  extra: Partial<CombatReport> = {},
): CombatReport {
  return {
    id,
    at,
    missionId: `mission-${id}`,
    attackerPlayerId: attackerId,
    defenderPlayerId: defenderId,
    attackerName: extra.attackerName ?? "Attacker",
    defenderName: extra.defenderName ?? "Defender",
    targetCoords: { galaxy: 2, system: 14, slot: 8 },
    attackerBefore: normalizeFleetShips({ scout: 1 }),
    attackerAfter: normalizeFleetShips({ scout: 1 }),
    defenderBefore: normalizeFleetShips({ scout: 1 }),
    defenderAfter: normalizeFleetShips({ scout: 0 }),
    defensesBefore: emptyDefenses(),
    defensesAfter: emptyDefenses(),
    loot: { metal: 0, crystal: 0, deuterium: 0 },
    debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
    outcome: "attacker_win",
    rounds: 1,
    summary: "test",
    ...extra,
  };
}

function pair(label: string, now: number) {
  const universe = createUniverse(label, 1);
  universe.skipNpcRaids = true;
  universe.skipPirateTopUp = true;
  const alpha = joinUniverse(universe, "Alpha", now);
  const beta = joinUniverse(universe, "Beta", now + 1);
  return { universe, alpha, beta };
}

describe("rivals ledger", () => {
  it("records both perspectives, loot, and revenge when they hit last", () => {
    const now = 1_800_000_000_000;
    const { universe, alpha, beta } = pair("Rivals", now);
    const coords = { galaxy: 2, system: 14, slot: 8 };
    recordCombatReport(
      universe,
      report("hit", now, alpha.player.id, beta.player.id, {
        attackerName: "Alpha",
        defenderName: "Beta",
        targetCoords: coords,
        loot: { metal: 100, crystal: 40, deuterium: 5 },
      }),
    );

    const fromAlpha = alpha.player.rivals?.find((row) => row.playerId === beta.player.id);
    const fromBeta = beta.player.rivals?.find((row) => row.playerId === alpha.player.id);
    assert.ok(fromAlpha);
    assert.ok(fromBeta);
    assert.equal(fromAlpha.wins, 1);
    assert.equal(fromAlpha.losses, 0);
    assert.equal(fromAlpha.theyAttackedLast, false);
    assert.deepEqual(fromAlpha.lootTaken, { metal: 100, crystal: 40, deuterium: 5 });
    assert.deepEqual(fromAlpha.lootLost, { metal: 0, crystal: 0, deuterium: 0 });
    assert.deepEqual(fromAlpha.lastCoords, coords);
    assert.equal(fromAlpha.lastAt, now);
    assert.equal(fromBeta.wins, 0);
    assert.equal(fromBeta.losses, 1);
    assert.equal(fromBeta.theyAttackedLast, true);
    assert.deepEqual(fromBeta.lootLost, { metal: 100, crystal: 40, deuterium: 5 });
    assert.equal(universe.galaxyNews, undefined);

    recordCombatReport(
      universe,
      report("back", now + 10, beta.player.id, alpha.player.id, {
        attackerName: "Beta",
        defenderName: "Alpha",
        targetCoords: { galaxy: 1, system: 3, slot: 4 },
        outcome: "defender_win",
        loot: { metal: 9, crystal: 0, deuterium: 0 },
      }),
    );
    const alphaRow = alpha.player.rivals?.find((row) => row.playerId === beta.player.id);
    const betaRow = beta.player.rivals?.find((row) => row.playerId === alpha.player.id);
    assert.equal(alphaRow?.wins, 2);
    assert.equal(alphaRow?.losses, 0);
    assert.equal(alphaRow?.theyAttackedLast, true);
    assert.deepEqual(alphaRow?.lastCoords, { galaxy: 1, system: 3, slot: 4 });
    assert.equal(betaRow?.wins, 0);
    assert.equal(betaRow?.losses, 2);
    assert.equal(betaRow?.theyAttackedLast, false);
    assert.deepEqual(betaRow?.lootLost, { metal: 100, crystal: 40, deuterium: 5 });
    assert.deepEqual(betaRow?.lootTaken, { metal: 0, crystal: 0, deuterium: 0 });
  });

  it("splits loot across a joint strike and ignores npc fights", () => {
    const now = 1_810_000_000_000;
    const universe = createUniverse("Rivals ACS", 1);
    universe.skipNpcRaids = true;
    const alpha = joinUniverse(universe, "Alpha", now);
    const wing = joinUniverse(universe, "Wing", now + 1);
    const beta = joinUniverse(universe, "Beta", now + 2);
    recordCombatReport(
      universe,
      report("acs", now, alpha.player.id, beta.player.id, {
        acsParticipantIds: [alpha.player.id, wing.player.id],
        loot: { metal: 5, crystal: 1, deuterium: 0 },
      }),
    );
    const lead = alpha.player.rivals?.[0];
    const second = wing.player.rivals?.[0];
    assert.deepEqual(lead?.lootTaken, { metal: 3, crystal: 1, deuterium: 0 });
    assert.deepEqual(second?.lootTaken, { metal: 2, crystal: 0, deuterium: 0 });
    const lostLead = beta.player.rivals?.find((row) => row.playerId === alpha.player.id);
    const lostWing = beta.player.rivals?.find((row) => row.playerId === wing.player.id);
    assert.deepEqual(lostLead?.lootLost, lead?.lootTaken);
    assert.deepEqual(lostWing?.lootLost, second?.lootTaken);

    const before = alpha.player.rivals?.length ?? 0;
    recordCombatReport(
      universe,
      report("npc", now + 1, alpha.player.id, "npc_pirates", {
        defenderBefore: normalizeFleetShips({ interceptor: 1000 }),
        defenderAfter: normalizeFleetShips({}),
        debrisCreated: { metal: GALAXY_NEWS_MAJOR_BATTLE_DEBRIS, crystal: 0, deuterium: 0 },
      }),
    );
    assert.equal(alpha.player.rivals?.length ?? 0, before);
    assert.equal(universe.players.npc_pirates, undefined);
    assert.equal(
      universe.galaxyNews?.some((row) => row.category === "battle") ?? false,
      false,
    );
  });

  it("keeps only the newest rivals up to the cap", () => {
    const now = 1_820_000_000_000;
    const universe = createUniverse("Rivals cap", 1);
    universe.skipNpcRaids = true;
    const alpha = joinUniverse(universe, "Alpha", now);
    const ids: string[] = [];
    for (let i = 0; i < RIVALS_CAP + 1; i++) {
      const other = joinUniverse(universe, `Rival ${i}`, now + 10 + i);
      ids.push(other.player.id);
      recordCombatReport(
        universe,
        report(`cap-${i}`, now + 100 + i, alpha.player.id, other.player.id),
      );
    }
    assert.equal(alpha.player.rivals?.length, RIVALS_CAP);
    assert.equal(
      alpha.player.rivals?.some((row) => row.playerId === ids[0]),
      false,
    );
    assert.equal(alpha.player.rivals?.[0]?.playerId, ids[RIVALS_CAP]);
    recordCombatReport(
      universe,
      report("cap-return", now + 500, alpha.player.id, ids[0]!, {
        targetCoords: { galaxy: 4, system: 5, slot: 6 },
      }),
    );
    assert.equal(alpha.player.rivals?.length, RIVALS_CAP);
    assert.equal(alpha.player.rivals?.[0]?.playerId, ids[0]);
    assert.deepEqual(alpha.player.rivals?.[0]?.lastCoords, {
      galaxy: 4,
      system: 5,
      slot: 6,
    });
  });

  it("puts the ledger on a messages read and leaves it off overview", () => {
    const now = 1_830_000_000_000;
    const { universe, alpha, beta } = pair("Rivals view", now);
    recordCombatReport(
      universe,
      report("view", now, beta.player.id, alpha.player.id, {
        targetCoords: { galaxy: 3, system: 9, slot: 2 },
      }),
    );
    const overview = playerView(universe, alpha.player.id, now, undefined, undefined, {
      skipUniverseTick: true,
      include: {},
    });
    assert.equal(overview.rivals, undefined);
    assert.equal(overview.galaxyNews, undefined);
    const messages = playerView(universe, alpha.player.id, now, undefined, undefined, {
      skipUniverseTick: true,
      include: { messages: true },
    });
    assert.equal(messages.rivals?.[0]?.playerId, beta.player.id);
    assert.equal(messages.rivals?.[0]?.theyAttackedLast, true);
    assert.deepEqual(messages.rivals?.[0]?.lastCoords, { galaxy: 3, system: 9, slot: 2 });
    assert.ok(messages.galaxyNews);
  });
});

describe("galaxy news", () => {
  it("publishes a major battle by value or debris and skips a small raid", () => {
    const now = 1_840_000_000_000;
    const { universe, alpha, beta } = pair("News battle", now);
    recordCombatReport(
      universe,
      report("small", now, alpha.player.id, beta.player.id, {
        attackerName: "Alpha",
        defenderName: "Beta",
      }),
    );
    assert.equal(universe.galaxyNews, undefined);

    recordCombatReport(
      universe,
      report("debris", now + 1, alpha.player.id, beta.player.id, {
        attackerName: "Alpha",
        defenderName: "Beta",
        debrisCreated: {
          metal: GALAXY_NEWS_MAJOR_BATTLE_DEBRIS - 1,
          crystal: 0,
          deuterium: 9_999_999,
        },
      }),
    );
    assert.equal(universe.galaxyNews, undefined);

    recordCombatReport(
      universe,
      report("big-debris", now + 2, alpha.player.id, beta.player.id, {
        attackerName: "Alpha",
        defenderName: "Beta",
        outcome: "draw",
        debrisCreated: {
          metal: GALAXY_NEWS_MAJOR_BATTLE_DEBRIS,
          crystal: 0,
          deuterium: 0,
        },
      }),
    );
    assert.equal(universe.galaxyNews?.length, 1);
    assert.equal(universe.galaxyNews?.[0]?.category, "battle");
    assert.match(universe.galaxyNews?.[0]?.headline ?? "", /fought to a draw/);
    assert.doesNotMatch(universe.galaxyNews?.[0]?.headline ?? "", /\d+:\d+:\d+/);
    assert.doesNotMatch(universe.galaxyNews?.[0]?.headline ?? "", /colon/i);

    recordCombatReport(
      universe,
      report("big-loss", now + 3, alpha.player.id, beta.player.id, {
        attackerName: "Alpha",
        defenderName: "Beta",
        defenderBefore: normalizeFleetShips({ interceptor: 1000 }),
        defenderAfter: normalizeFleetShips({}),
        outcome: "attacker_win",
      }),
    );
    assert.equal(universe.galaxyNews?.[0]?.category, "battle");
    assert.match(universe.galaxyNews?.[0]?.headline ?? "", /Alpha defeated Beta/);
    assert.doesNotMatch(universe.galaxyNews?.[0]?.headline ?? "", /\d+:\d+:\d+/);
  });

  it("records a moon, a mothership kill, and a war, and caps the feed", () => {
    const now = Date.now();
    const universe = createUniverse("News milestones", 1);
    universe.skipNpcRaids = true;
    const alpha = joinUniverse(universe, "Alpha", now);
    const home = universe.planets[alpha.planet.id]!;
    let seed = "";
    for (let i = 0; i < 200; i++) {
      const candidate = `moon-news-${i}`;
      if (moonRoll(candidate) < 20) {
        seed = candidate;
        break;
      }
    }
    assert.ok(seed);
    const moon = tryFormMoon(
      universe,
      home,
      { metal: 5_000_000, crystal: 0, deuterium: 0 },
      seed,
      now,
    );
    assert.ok(moon);
    assert.equal(universe.galaxyNews?.filter((row) => row.category === "moon").length, 1);
    assert.equal(universe.galaxyNews?.[0]?.headline, "A moon formed from battle debris");
    assert.doesNotMatch(universe.galaxyNews?.[0]?.headline ?? "", /\d+:\d+:\d+/);
    assert.doesNotMatch(JSON.stringify(universe.galaxyNews), /colon/i);

    tickPirates(universe, now);
    const boss = universe.pirateBases![universe.pirateBossBaseId!]!;
    const bossCoords = `${boss.coords.galaxy}:${boss.coords.system}:${boss.coords.slot}`;
    boss.ships = { ...emptyFleetShips(), interceptor: 1 };
    boss.defenses = emptyDefenses();
    const fleet: FleetMission = {
      id: "boss-hit",
      ownerPlayerId: alpha.player.id,
      originPlanetId: home.id,
      targetPlanetId: null,
      targetPlayerId: null,
      targetCoords: { ...boss.coords },
      targetPirateBaseId: boss.id,
      mission: "pirateRaid",
      ships: { ...emptyFleetShips(), swarmMothership: 1 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: now,
      arrivesAt: now,
      phase: "outbound",
      reportId: null,
    };
    resolvePirateRaidArrival(universe, fleet, now);
    const bossNews = universe.galaxyNews?.filter((row) => row.category === "boss") ?? [];
    assert.equal(bossNews.length, 1);
    assert.equal(bossNews[0]?.headline, "The pirate mothership was destroyed");
    assert.equal(JSON.stringify(bossNews).includes(bossCoords), false);

    const cooled = createUniverse("News expiry", 1);
    cooled.skipNpcRaids = true;
    tickPirates(cooled, now);
    assert.equal(cooled.galaxyNews?.some((row) => row.category === "boss") ?? false, false);
    cooled.skipPirateTopUp = true;
    tickPirates(cooled, cooled.pirateBossActiveUntil! + 1);
    assert.equal(cooled.galaxyNews?.some((row) => row.category === "boss") ?? false, false);

    const beta = joinUniverse(universe, "Beta", now + 2);
    assert.equal(createAlliance(universe, alpha.player.id, "Alpha Pact", "ALP", "open", now + 3).ok, true);
    assert.equal(createAlliance(universe, beta.player.id, "Beta Pact", "BET", "open", now + 4).ok, true);
    const targetId = universe.players[beta.player.id]!.allianceId!;
    const declared = declareAllianceWar(universe, alpha.player.id, targetId, now + 5);
    assert.equal(declared.ok, true, declared.ok ? "" : declared.error);
    const warId = Object.keys(universe.wars ?? {})[0]!;
    const ended = resolveWar(universe, warId, "time", now + 6);
    assert.equal(ended.ok, true);
    const wars = (universe.galaxyNews ?? []).filter((row) => row.category === "war");
    assert.equal(wars.length, 2);
    assert.match(wars.map((row) => row.headline).join("\n"), /\[ALP\] declared war on \[BET\]/);
    assert.match(wars.map((row) => row.headline).join("\n"), /ended in a tie|won the war against/);
    assert.doesNotMatch(wars.map((row) => row.headline).join("\n"), /\d+:\d+:\d+/);

    const capped = createUniverse("News cap", 1);
    for (let i = 0; i < GALAXY_NEWS_CAP + 5; i++) {
      notePirateBossKilled(capped, 5_000 + i);
    }
    assert.equal(capped.galaxyNews?.length, GALAXY_NEWS_CAP);
    assert.equal(capped.galaxyNews?.[0]?.at, 5_000 + GALAXY_NEWS_CAP + 4);
  });

  it("never writes a galaxy news row when a colony is founded", () => {
    const universe = createUniverse("No colony news", 8);
    universe.skipNpcRaids = true;
    universe.skipPirateTopUp = true;
    const now = 110_000_000;
    const founder = joinUniverse(universe, "Porter", now);
    // B7-227: one extra world needs Stellar Cartography 3 (1 + floor(level/3)).
    universe.players[founder.player.id]!.research.astrophysics = 3;
    const home = universe.planets[founder.planet.id]!;
    home.ships.colonyShip = 1;
    home.resources.deuterium = 50_000;
    const galaxy = galaxyViewFor(
      universe,
      founder.player.id,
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
    const colonize = launchFleet(universe, {
      playerId: founder.player.id,
      mission: "colonize",
      targetCoords: empty.coords,
      ships: { colonyShip: 1 },
      now: now + 100,
    });
    assert.equal(colonize.ok, true, colonize.ok ? "" : colonize.error);
    if (!colonize.ok) return;
    advanceUniverse(universe, colonize.fleet.arrivesAt);
    const colonyId = universe.players[founder.player.id]!.planetIds.find(
      (id) => id !== founder.planet.id,
    );
    assert.ok(colonyId);
    assert.equal(universe.galaxyNews, undefined);
    const feed = JSON.stringify(universe.galaxyNews ?? null);
    assert.equal(feed, "null");
    assert.equal(
      feed.includes(`${empty.coords.galaxy}:${empty.coords.system}:${empty.coords.slot}`),
      false,
    );
    assert.doesNotMatch(feed, /colon/i);
    assert.equal(universe.players[founder.player.id]!.rivals, undefined);
  });

  it("loads an older save without inventing rivals or galaxy news", () => {
    const path = fileURLToPath(
      new URL("../../../apps/server/src/fixtures/pre-row-save.json", import.meta.url),
    );
    const raw = JSON.parse(readFileSync(path, "utf8")) as UniverseState;
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    const universe = loaded.universe;
    const player = universe.players.plyr_fixture_row!;
    const planet = universe.planets.plnt_fixture_row!;
    assert.equal(player.rivals, undefined);
    assert.equal(universe.galaxyNews, undefined);
    assert.equal(planet.resources.metal, 123456);
    assert.equal(planet.resources.crystal, 23456);
    assert.equal(planet.resources.deuterium, 3456);
    assert.equal(planet.buildings.metalMine, 7);
    assert.equal(universe.fleets.flt_fixture_outbound!.ships.scout, 4);
    assert.equal(player.planetIds.includes("plnt_fixture_row"), true);
    const view = playerView(universe, player.id, planet.lastTickAt || 1_700_000_000_000, undefined, undefined, {
      skipUniverseTick: true,
    });
    assert.deepEqual(view.rivals, []);
    assert.deepEqual(view.galaxyNews, []);
    assert.equal(universe.galaxyNews, undefined);
    assert.equal(player.rivals, undefined);
  });
});
