import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ALLIANCE_RELATION_CAP,
  DEFENSES,
  SHIPS,
  WAR_CAPITAL_DRIFT_INTERVAL_MS,
  WAR_CAPITAL_FRIENDLY_SPEED_MULT,
  WAR_CAPITAL_LOSS_MULT,
  WAR_DECLARE_COOLDOWN_MS,
  WAR_DEFEAT_PENALTY_MS,
  WAR_DEFEAT_RESEARCH_FACTOR,
  WAR_DURATION_MS,
  WAR_HALL_MIN_BATTLES,
  WAR_JOIN_REQUEST_TTL_MS,
  WAR_LOSER_IMMUNITY_MS,
  WAR_MAX_ALLIANCES_PER_SIDE,
  WAR_MEMBERSHIP_LOCK_AFTER_MS,
  WAR_PAST_WARS_CAP,
  WAR_POST_TRUCE_MS,
  WAR_SPOILS_SHARE,
  WAR_TIE_MARGIN,
} from "./catalog.js";
import {
  allianceBonusesForPlayer,
  allianceClassBonuses,
  allianceResearchBonusMult,
  allianceResearchFactor,
  emptyDefenses,
  flightSecondsOneWay,
  levelBonuses,
  lineDrummerFleetSpeedMult,
  normalizeFleetShips,
  recyclerHullScale,
  travelBonusMult,
} from "./formulas.js";
import { recordCombatReport } from "./combat-share.js";
import type { AllianceRecord, CombatReport, Resources, UniverseState } from "./types.js";
import { graduateNewbieProtection } from "./test-graduate.js";
import { emptyShips } from "./world-bootstrap.js";
import {
  approveJoinRequest,
  allianceViewFor,
  buyAllianceResearch,
  cancelAllianceRelation,
  createAlliance,
  createUniverse,
  declareAllianceWar,
  designateWarCapital,
  disbandAlliance,
  donateToAlliance,
  ensureAllianceWars,
  greatestWarsHall,
  inviteToAlliance,
  joinAlliance,
  joinUniverse,
  kickFromAlliance,
  launchFleet,
  leaveAlliance,
  offerAllianceNap,
  acceptAllianceNap,
  playerBoosts,
  rejectJoinRequest,
  renamePlanet,
  requestWarJoin,
  resolveWar,
  resolveWarJoin,
  setAllianceClass,
  setAllianceJoinMode,
  setAllianceRole,
  surrenderAllianceWar,
  warCapitalSpeedMult,
  advanceUniverse,
} from "./world.js";
import {
  buildingResidualCost,
  captureMiniPlanet,
  createMiniPlanet,
  defenseStockValue,
  destroyMiniPlanet,
  relocateMovingFortress,
  tickMiniDrift,
} from "./world-mini.js";

const T0 = 86_400_000;

function costOf(table: { cost: Resources }, count: number): number {
  return count * (table.cost.metal + table.cost.crystal + table.cost.deuterium);
}

function allianceOf(universe: UniverseState, playerId: string): AllianceRecord {
  const id = universe.players[playerId]?.allianceId;
  assert.ok(id);
  const alliance = universe.alliances?.[id];
  assert.ok(alliance);
  return alliance;
}

function warOf(universe: UniverseState) {
  const wars = Object.values(universe.wars ?? {});
  assert.equal(wars.length, 1);
  return wars[0]!;
}

function found(
  universe: UniverseState,
  playerId: string,
  name: string,
  tag: string,
  now: number,
  mode: "open" | "invite" | "request" = "open",
): string {
  const created = createAlliance(universe, playerId, name, tag, mode, now);
  assert.equal(created.ok, true, created.ok ? "" : created.error);
  return allianceOf(universe, playerId).id;
}

function pair(label: string, now = T0) {
  const universe = createUniverse(label, 1);
  const alpha = joinUniverse(universe, `${label} Alpha`, now);
  const beta = joinUniverse(universe, `${label} Beta`, now + 1);
  graduateNewbieProtection(universe, alpha.player);
  graduateNewbieProtection(universe, beta.player);
  const alphaId = found(universe, alpha.player.id, `${label} Alpha Pact`, "alp", now);
  const betaId = found(universe, beta.player.id, `${label} Beta Pact`, "bet", now + 1);
  return { universe, alpha, beta, alphaId, betaId, now };
}

function declare(universe: UniverseState, playerId: string, targetId: string, now: number) {
  const result = declareAllianceWar(universe, playerId, targetId, now);
  assert.equal(result.ok, true, result.ok ? "" : result.error);
  return warOf(universe);
}

function fightReport(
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
    attackerName: "Attacker",
    defenderName: "Defender",
    targetCoords: { galaxy: 1, system: 1, slot: 8 },
    attackerBefore: normalizeFleetShips({ scout: 2 }),
    attackerAfter: normalizeFleetShips({ scout: 0 }),
    defenderBefore: normalizeFleetShips({ scout: 1 }),
    defenderAfter: normalizeFleetShips({ scout: 0 }),
    defensesBefore: { ...emptyDefenses(), laserBattery: 1 },
    defensesAfter: emptyDefenses(),
    loot: { metal: 0, crystal: 0, deuterium: 0 },
    debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
    outcome: "attacker_win",
    rounds: 1,
    summary: "test",
    ...extra,
  };
}

function arm(universe: UniverseState, planetId: string, now: number, ships: Record<string, number>) {
  const planet = universe.planets[planetId]!;
  planet.lastTickAt = now;
  planet.resources = { metal: 5_000_000, crystal: 5_000_000, deuterium: 5_000_000 };
  planet.ships = emptyShips();
  Object.assign(planet.ships, ships);
}

function giveMini(
  universe: UniverseState,
  ownerId: string,
  slot: number,
  now: number,
  kind: "standard" | "fortress" = "standard",
) {
  const mini = createMiniPlanet(universe.seed ?? universe.id, 1, 40, slot, now, kind);
  mini.ownerPlayerId = ownerId;
  mini.name = `Capital ${slot}`;
  universe.planets[mini.id] = mini;
  if (!universe.miniPlanetIds) universe.miniPlanetIds = [];
  if (!universe.miniPlanetIds.includes(mini.id)) universe.miniPlanetIds.push(mini.id);
  const owner = universe.players[ownerId]!;
  if (!owner.planetIds.includes(mini.id)) owner.planetIds.push(mini.id);
  return mini;
}

describe("alliance wars", () => {
  it("scores ships plus defenses for opposite sides only, including a Joint Strike split", () => {
    const { universe, alpha, beta, now } = pair("Score");
    const ally = joinUniverse(universe, "Score Ally", now + 2);
    graduateNewbieProtection(universe, ally.player);
    assert.equal(joinAlliance(universe, ally.player.id, { tag: "ALP" }, now + 2).ok, true);
    const outsider = joinUniverse(universe, "Score Out", now + 3);
    graduateNewbieProtection(universe, outsider.player);
    const war = declare(universe, alpha.player.id, allianceOf(universe, beta.player.id).id, now + 4);
    const scout = costOf(SHIPS.scout, 1);
    const laser = costOf(DEFENSES.laserBattery, 1);
    const attackerLost = scout * 2;
    const defenderShips = scout;
    const attackerDestroyed = defenderShips + laser;

    recordCombatReport(
      universe,
      fightReport("solo", now + 5, alpha.player.id, beta.player.id),
    );
    assert.equal(war.sides.a.score[allianceOf(universe, alpha.player.id).id]!.destroyed, attackerDestroyed);
    assert.equal(war.sides.a.score[allianceOf(universe, alpha.player.id).id]!.lost, attackerLost);
    assert.equal(war.sides.a.score[allianceOf(universe, alpha.player.id).id]!.battles, 1);
    assert.equal(war.sides.a.score[allianceOf(universe, alpha.player.id).id]!.wins, 1);
    assert.equal(war.sides.b.score[allianceOf(universe, beta.player.id).id]!.lost, defenderShips);
    assert.equal(war.sides.b.score[allianceOf(universe, beta.player.id).id]!.destroyed, attackerLost);
    assert.equal(war.sides.b.score[allianceOf(universe, beta.player.id).id]!.wins, 0);
    assert.equal(war.scoredReports, 1);
    assert.ok(attackerDestroyed > defenderShips);

    const before = war.sides.a.score[allianceOf(universe, alpha.player.id).id]!.destroyed;
    recordCombatReport(
      universe,
      fightReport("npc", now + 6, alpha.player.id, "npc_pirates"),
    );
    recordCombatReport(
      universe,
      fightReport("same", now + 7, alpha.player.id, ally.player.id),
    );
    recordCombatReport(
      universe,
      fightReport("third", now + 8, outsider.player.id, beta.player.id),
    );
    assert.equal(war.sides.a.score[allianceOf(universe, alpha.player.id).id]!.destroyed, before);
    assert.equal(war.scoredReports, 1);

    recordCombatReport(
      universe,
      fightReport("late", war.endsAt, alpha.player.id, beta.player.id),
    );
    assert.equal(war.sides.a.score[allianceOf(universe, alpha.player.id).id]!.destroyed, before);
    assert.ok((alpha.player.combatStats?.destroyedValue ?? 0) > 0);

    recordCombatReport(
      universe,
      fightReport("acs", now + 9, alpha.player.id, beta.player.id, {
        acsParticipantIds: [alpha.player.id, ally.player.id],
        outcome: "defender_win",
      }),
    );
    const alphaScore = war.sides.a.score[allianceOf(universe, alpha.player.id).id]!;
    assert.equal(alphaScore.destroyed, before + attackerDestroyed);
    assert.equal(alphaScore.lost, attackerLost * 2);
    assert.equal(alphaScore.battles, 2);
    assert.equal(alphaScore.wins, 1);
    assert.equal(war.scoredReports, 2);
  });

  it("splits a Joint Strike across two alliances on the same side", () => {
    const { universe, alpha, beta, betaId, now } = pair("Split");
    const gamma = joinUniverse(universe, "Split Gamma", now + 2);
    const gammaId = found(universe, gamma.player.id, "Split Gamma Pact", "gam", now + 2);
    const war = declare(universe, alpha.player.id, betaId, now + 3);
    const joined = requestWarJoin(universe, gamma.player.id, war.id, "a", now + 4);
    assert.equal(joined.ok, true, joined.ok ? "" : joined.error);
    const accepted = resolveWarJoin(universe, alpha.player.id, war.id, gammaId, true, now + 5);
    assert.equal(accepted.ok, true, accepted.ok ? "" : accepted.error);
    recordCombatReport(
      universe,
      fightReport("split", now + 6, alpha.player.id, beta.player.id, {
        acsParticipantIds: [alpha.player.id, gamma.player.id],
      }),
    );
    const destroyed = costOf(SHIPS.scout, 1) + costOf(DEFENSES.laserBattery, 1);
    const lost = costOf(SHIPS.scout, 2);
    assert.equal(war.sides.a.score[allianceOf(universe, alpha.player.id).id]!.destroyed, Math.ceil(destroyed / 2));
    assert.equal(war.sides.a.score[gammaId]!.destroyed, Math.floor(destroyed / 2));
    assert.equal(war.sides.a.score[allianceOf(universe, alpha.player.id).id]!.lost, Math.ceil(lost / 2));
    assert.equal(war.sides.a.score[gammaId]!.lost, Math.floor(lost / 2));
    assert.equal(war.scoredReports, 1);
    assert.equal(
      (war.sides.a.score[allianceOf(universe, alpha.player.id).id]!.destroyed ?? 0) +
        (war.sides.a.score[gammaId]!.destroyed ?? 0),
      destroyed,
    );
  });

  it("ties at exactly 5% and at 0-0, and a wider gap is a win", () => {
    const { universe, alpha, beta, alphaId, betaId, now } = pair("Tie");
    const war = declare(universe, alpha.player.id, betaId, now);
    war.sides.a.score[alphaId]!.destroyed = 1000;
    war.sides.b.score[betaId]!.destroyed = 950;
    assert.equal(Math.abs(1000 - 950), WAR_TIE_MARGIN * 1000);
    const tied = resolveWar(universe, war.id, "time", war.endsAt);
    assert.equal(tied.ok, true);
    assert.equal(allianceOf(universe, alpha.player.id).pastWars?.[0]?.result, "tie");
    assert.equal(allianceOf(universe, beta.player.id).pastWars?.[0]?.result, "tie");
    assert.equal(allianceOf(universe, alpha.player.id).warAftermath?.defeatedUntil, undefined);
    assert.equal(universe.wars, undefined);

    const fresh = pair("TieZero", now + WAR_DECLARE_COOLDOWN_MS + 10);
    const zero = declare(fresh.universe, fresh.alpha.player.id, fresh.betaId, fresh.now + 20);
    const zeroEnd = resolveWar(fresh.universe, zero.id, "time", zero.endsAt);
    assert.equal(zeroEnd.ok, true);
    assert.equal(allianceOf(fresh.universe, fresh.alpha.player.id).pastWars?.[0]?.result, "tie");
    assert.equal(allianceOf(fresh.universe, fresh.alpha.player.id).pastWars?.[0]?.sideDestroyed, 0);

    const wide = pair("Wide", now);
    const decided = declare(wide.universe, wide.alpha.player.id, wide.betaId, wide.now);
    decided.sides.a.score[wide.alphaId]!.destroyed = 1000;
    decided.sides.b.score[wide.betaId]!.destroyed = 949;
    assert.ok(Math.abs(1000 - 949) > WAR_TIE_MARGIN * 1000);
    assert.equal(resolveWar(wide.universe, decided.id, "time", decided.endsAt).ok, true);
    assert.equal(allianceOf(wide.universe, wide.alpha.player.id).pastWars?.[0]?.result, "win");
    assert.equal(allianceOf(wide.universe, wide.beta.player.id).pastWars?.[0]?.result, "loss");
  });

  it("lets either original leader surrender, and refuses everyone else", () => {
    const { universe, alpha, beta, alphaId, betaId, now } = pair("Surrender");
    const gamma = joinUniverse(universe, "Surrender Gamma", now + 2);
    const gammaId = found(universe, gamma.player.id, "Surrender Gamma Pact", "gam", now + 2);
    const officer = joinUniverse(universe, "Surrender Off", now + 3);
    assert.equal(joinAlliance(universe, officer.player.id, { tag: "ALP" }, now + 3).ok, true);
    assert.equal(
      setAllianceRole(universe, alpha.player.id, officer.player.id, "officer", now + 4).ok,
      true,
    );
    allianceOf(universe, alpha.player.id).treasury = { metal: 100, crystal: 7, deuterium: 3 };
    allianceOf(universe, beta.player.id).treasury = { metal: 40, crystal: 0, deuterium: 0 };
    allianceOf(universe, gamma.player.id).treasury = { metal: 9, crystal: 9, deuterium: 9 };
    const war = declare(universe, alpha.player.id, betaId, now + 5);
    war.sides.a.score[alphaId]!.destroyed = 1_200_000;
    war.sides.b.score[betaId]!.destroyed = 800_000;
    assert.equal(requestWarJoin(universe, gamma.player.id, war.id, "b", now + 6).ok, true);
    assert.equal(resolveWarJoin(universe, beta.player.id, war.id, gammaId, true, now + 7).ok, true);

    const officerTry = surrenderAllianceWar(universe, officer.player.id, war.id, now + 8);
    assert.equal(officerTry.ok, false);
    const allyTry = surrenderAllianceWar(universe, gamma.player.id, war.id, now + 8);
    assert.equal(allyTry.ok, false);
    if (!allyTry.ok) assert.match(allyTry.error, /original alliance/);
    assert.ok(universe.wars?.[war.id]);
    assert.deepEqual(allianceOf(universe, alpha.player.id).treasury, {
      metal: 100,
      crystal: 7,
      deuterium: 3,
    });

    const surrendered = surrenderAllianceWar(universe, beta.player.id, war.id, now + 9);
    assert.equal(surrendered.ok, true, surrendered.ok ? "" : surrendered.error);
    assert.equal(universe.wars, undefined);
    const spoils = {
      metal: Math.floor(WAR_SPOILS_SHARE * 40),
      crystal: 0,
      deuterium: 0,
    };
    assert.deepEqual(allianceOf(universe, beta.player.id).treasury, {
      metal: 40 - spoils.metal,
      crystal: 0,
      deuterium: 0,
    });
    assert.deepEqual(allianceOf(universe, alpha.player.id).treasury, {
      metal: 100 + spoils.metal,
      crystal: 7,
      deuterium: 3,
    });
    assert.deepEqual(allianceOf(universe, gamma.player.id).treasury, {
      metal: 9,
      crystal: 9,
      deuterium: 9,
    });
    const alphaPast = allianceOf(universe, alpha.player.id).pastWars?.[0];
    const betaPast = allianceOf(universe, beta.player.id).pastWars?.[0];
    const gammaPast = allianceOf(universe, gamma.player.id).pastWars?.[0];
    assert.equal(alphaPast?.result, "win");
    assert.equal(betaPast?.result, "loss");
    assert.equal(gammaPast?.result, "loss");
    assert.equal(gammaPast?.spoils, undefined);
    assert.deepEqual(alphaPast?.spoils, spoils);
    assert.deepEqual(betaPast?.spoils, spoils);
    assert.equal(allianceOf(universe, beta.player.id).warAftermath?.defeatedUntil, now + 9 + WAR_DEFEAT_PENALTY_MS);
    assert.equal(allianceOf(universe, gamma.player.id).warAftermath?.defeatedUntil, now + 9 + WAR_DEFEAT_PENALTY_MS);
    assert.equal(allianceOf(universe, alpha.player.id).warAftermath?.defeatedUntil, undefined);
    const betaLog = beta.player.eventLog?.find((row) => row.kind === "warEnded");
    const alphaLog = alpha.player.eventLog?.find((row) => row.kind === "warEnded");
    assert.match(betaLog?.body ?? "", /Defeat, 800K destroyed vs 1\.2M\. Spoils -10\./);
    assert.match(alphaLog?.body ?? "", /Victory, 1\.2M destroyed vs 800K\. Spoils \+10\./);
  });

  it("moves 25% of the losing lead treasury and nothing on a tie or a missing treasury", () => {
    const { universe, alpha, betaId, alphaId, now } = pair("Spoils");
    allianceOf(universe, alpha.player.id).treasury = { metal: 9_600_000, crystal: 4, deuterium: 1 };
    const war = declare(universe, alpha.player.id, betaId, now);
    war.sides.a.score[alphaId]!.destroyed = 1_200_000;
    war.sides.b.score[betaId]!.destroyed = 800_000;
    assert.equal(surrenderAllianceWar(universe, alpha.player.id, war.id, now + 1).ok, true);
    const spoils = {
      metal: Math.floor(9_600_000 * WAR_SPOILS_SHARE),
      crystal: Math.floor(4 * WAR_SPOILS_SHARE),
      deuterium: Math.floor(1 * WAR_SPOILS_SHARE),
    };
    assert.deepEqual(spoils, { metal: 2_400_000, crystal: 1, deuterium: 0 });
    assert.equal(allianceOf(universe, alpha.player.id).treasury?.metal, 9_600_000 - 2_400_000);
    const winner = universe.alliances![betaId]!;
    assert.equal(winner.treasury?.metal, 2_400_000);
    assert.equal(winner.treasury?.crystal, 1);
    assert.equal(winner.treasury?.deuterium, 0);
    assert.match(
      Object.values(universe.players).find((player) => player.allianceId === betaId)?.eventLog?.find((row) => row.kind === "warEnded")?.body ?? "",
      /Spoils \+2\.4M/,
    );

    const tied = pair("SpoilsTie", now);
    const tieWar = declare(tied.universe, tied.alpha.player.id, tied.betaId, tied.now);
    allianceOf(tied.universe, tied.alpha.player.id).treasury = { metal: 80, crystal: 0, deuterium: 0 };
    assert.equal(resolveWar(tied.universe, tieWar.id, "time", tieWar.endsAt).ok, true);
    assert.deepEqual(allianceOf(tied.universe, tied.alpha.player.id).treasury, {
      metal: 80,
      crystal: 0,
      deuterium: 0,
    });
    assert.equal(allianceOf(tied.universe, tied.beta.player.id).treasury, undefined);

    const missing = pair("SpoilsZero", now);
    const missingWar = declare(missing.universe, missing.alpha.player.id, missing.betaId, missing.now);
    missingWar.sides.b.score[missing.betaId]!.destroyed = 10;
    assert.equal(
      surrenderAllianceWar(missing.universe, missing.alpha.player.id, missingWar.id, missing.now + 1).ok,
      true,
    );
    assert.equal(allianceOf(missing.universe, missing.beta.player.id).treasury, undefined);
    assert.equal(allianceOf(missing.universe, missing.alpha.player.id).pastWars?.[0]?.spoils, undefined);
  });

  it("refuses cancel, disband, and every membership change during a war, but still allows role changes and rejections", () => {
    const { universe, alpha, beta, alphaId, betaId, now } = pair("Lock", T0);
    const recruit = joinUniverse(universe, "Lock Recruit", now + 2);
    assert.equal(joinAlliance(universe, recruit.player.id, { tag: "ALP" }, now + 2).ok, true);
    assert.equal(setAllianceJoinMode(universe, alpha.player.id, "request", now + 3).ok, true);
    const applicant = joinUniverse(universe, "Lock Applicant", now + 4);
    assert.equal(joinAlliance(universe, applicant.player.id, { allianceId: alphaId }, now + 4).ok, true);
    const war = declare(universe, alpha.player.id, betaId, now + 5);
    const outsider = joinUniverse(universe, "Lock Outsider", now + 6);
    const blockedJoin = joinAlliance(universe, outsider.player.id, { allianceId: alphaId }, now + 6);
    assert.equal(blockedJoin.ok, false);
    if (!blockedJoin.ok) assert.match(blockedJoin.error, /Membership is locked by war until /);
    const kicked = kickFromAlliance(universe, alpha.player.id, recruit.player.id, now + 7);
    assert.equal(kicked.ok, false);
    if (!kicked.ok) assert.match(kicked.error, /Membership is locked/);
    const left = leaveAlliance(universe, recruit.player.id, now + 8);
    assert.equal(left.ok, false);
    const invited = inviteToAlliance(universe, alpha.player.id, outsider.player.id, now + 9);
    assert.equal(invited.ok, false);
    const approved = approveJoinRequest(universe, alpha.player.id, applicant.player.id, now + 10);
    assert.equal(approved.ok, false);
    const rejected = rejectJoinRequest(universe, alpha.player.id, applicant.player.id, now + 11);
    assert.equal(rejected.ok, true, rejected.ok ? "" : rejected.error);
    const disbanded = disbandAlliance(universe, alpha.player.id, now + 12);
    assert.equal(disbanded.ok, false);
    const cancelled = cancelAllianceRelation(universe, alpha.player.id, betaId, now + 13);
    assert.equal(cancelled.ok, false);
    if (!cancelled.ok) assert.equal(cancelled.error, "Wars end by surrender or when time runs out.");
    assert.equal(
      setAllianceRole(universe, alpha.player.id, recruit.player.id, "officer", now + 14).ok,
      true,
    );
    assert.ok(universe.wars?.[war.id]);
    assert.equal(allianceOf(universe, alpha.player.id).members[recruit.player.id]?.role, "officer");

    assert.equal(surrenderAllianceWar(universe, alpha.player.id, war.id, now + 15).ok, true);
    const still = leaveAlliance(universe, recruit.player.id, now + 16);
    assert.equal(still.ok, false);
    if (!still.ok) assert.match(still.error, /Membership is locked by war until /);
    const unlockAt = now + 15 + WAR_MEMBERSHIP_LOCK_AFTER_MS;
    assert.equal(disbandAlliance(universe, beta.player.id, unlockAt - 1).ok, false);
    assert.equal(leaveAlliance(universe, recruit.player.id, unlockAt).ok, true);
    assert.equal(disbandAlliance(universe, beta.player.id, unlockAt).ok, true);
  });

  it("enforces one war, the side cap, the relation cap, join TTL, cooldown, and immunity", () => {
    const { universe, alpha, beta, alphaId, betaId, now } = pair("Rules");
    const war = declare(universe, alpha.player.id, betaId, now);
    const gamma = joinUniverse(universe, "Rules Gamma", now + 1);
    const gammaId = found(universe, gamma.player.id, "Rules Gamma Pact", "gam", now + 1);
    const second = declareAllianceWar(universe, gamma.player.id, alphaId, now + 2);
    assert.equal(second.ok, false);
    if (!second.ok) assert.match(second.error, /already in a war/);
    assert.equal(Object.keys(universe.wars ?? {}).length, 1);

    const joiners: string[] = [];
    for (let i = 0; i < WAR_MAX_ALLIANCES_PER_SIDE; i += 1) {
      const player = joinUniverse(universe, `Rules Join ${i}`, now + 10 + i);
      joiners.push(found(universe, player.player.id, `Rules Join ${i}`, `j${i}`, now + 10 + i));
    }
    for (let i = 0; i < WAR_MAX_ALLIANCES_PER_SIDE - 1; i += 1) {
      const leaderId = Object.keys(universe.alliances?.[joiners[i]!]!.members)[0]!;
      assert.equal(requestWarJoin(universe, leaderId, war.id, "b", now + 20 + i).ok, true);
      assert.equal(
        resolveWarJoin(universe, beta.player.id, war.id, joiners[i]!, true, now + 30 + i).ok,
        true,
      );
    }
    const overflowLeader = Object.keys(universe.alliances?.[joiners[3]!]!.members)[0]!;
    const full = requestWarJoin(universe, overflowLeader, war.id, "b", now + 40);
    assert.equal(full.ok, false);
    if (!full.ok) assert.equal(full.error, "That side is full.");
    assert.equal(war.sides.b.allianceIds.length, WAR_MAX_ALLIANCES_PER_SIDE);

    const capped = joinUniverse(universe, "Rules Cap", now + 50);
    const cappedId = found(universe, capped.player.id, "Rules Cap Pact", "cap", now + 50);
    cappedId;
    allianceOf(universe, capped.player.id).relations = Array.from({ length: ALLIANCE_RELATION_CAP }, (_, i) => ({
      allianceId: `ghost_${i}`,
      kind: "nap" as const,
      status: "active" as const,
      initiatedBy: cappedId,
      since: 1,
    }));
    assert.equal(requestWarJoin(universe, capped.player.id, war.id, "a", now + 51).ok, true);
    const crowded = resolveWarJoin(universe, alpha.player.id, war.id, cappedId, false, now + 52);
    assert.equal(crowded.ok, true);
    assert.equal(requestWarJoin(universe, capped.player.id, war.id, "a", now + 53).ok, true);
    const rejectedCap = resolveWarJoin(universe, alpha.player.id, war.id, cappedId, true, now + 54);
    assert.equal(rejectedCap.ok, false);
    if (!rejectedCap.ok) assert.equal(rejectedCap.error, `Too many relations (${ALLIANCE_RELATION_CAP}).`);
    assert.equal(war.pendingJoins?.some((row) => row.allianceId === cappedId), true);
    assert.equal(war.sides.a.allianceIds.includes(cappedId), false);

    const expiring = joinUniverse(universe, "Rules Expire", now + 60);
    const expiringId = found(universe, expiring.player.id, "Rules Expire Pact", "exp", now + 60);
    assert.equal(requestWarJoin(universe, expiring.player.id, war.id, "a", now + 61).ok, true);
    ensureAllianceWars(universe, now + 61 + WAR_JOIN_REQUEST_TTL_MS);
    const expired = resolveWarJoin(
      universe,
      alpha.player.id,
      war.id,
      expiringId,
      true,
      now + 61 + WAR_JOIN_REQUEST_TTL_MS,
    );
    assert.equal(expired.ok, false);
    if (!expired.ok) assert.match(expired.error, /No join request/);

    const pending = joinUniverse(universe, "Rules Pending", now + 70);
    const pendingId = found(universe, pending.player.id, "Rules Pending Pact", "pnd", now + 70);
    assert.equal(requestWarJoin(universe, pending.player.id, war.id, "a", now + 71).ok, true);
    const blockedDeclare = declareAllianceWar(universe, pending.player.id, gammaId, now + 72);
    assert.equal(blockedDeclare.ok, false);
    if (!blockedDeclare.ok) assert.match(blockedDeclare.error, /join request is already pending/);
    assert.equal(resolveWarJoin(universe, alpha.player.id, war.id, pendingId, false, now + 73).ok, true);

    assert.equal(surrenderAllianceWar(universe, alpha.player.id, war.id, now + 80).ok, true);
    const cooled = declareAllianceWar(universe, alpha.player.id, gammaId, now + 81);
    assert.equal(cooled.ok, false);
    if (!cooled.ok) assert.match(cooled.error, /cooldown/);
    const immuneTarget = declareAllianceWar(universe, gamma.player.id, alphaId, now + 81);
    assert.equal(immuneTarget.ok, false);
    if (!immuneTarget.ok) assert.match(immuneTarget.error, /immune/);
    const cleared = declareAllianceWar(
      universe,
      alpha.player.id,
      gammaId,
      now + 80 + WAR_DECLARE_COOLDOWN_MS + 2,
    );
    assert.equal(cleared.ok, true, cleared.ok ? "" : cleared.error);
    assert.equal(allianceOf(universe, beta.player.id).warAftermath?.immuneUntil, undefined);
  });

  it("warns on a NAP and still accepts the join, with no withdraw afterwards", () => {
    const { universe, alpha, beta, alphaId, betaId, now } = pair("NapJoin");
    const gamma = joinUniverse(universe, "Nap Gamma", now + 2);
    const gammaId = found(universe, gamma.player.id, "Nap Gamma Pact", "gam", now + 2);
    assert.equal(offerAllianceNap(universe, gamma.player.id, betaId, now + 3).ok, true);
    assert.equal(acceptAllianceNap(universe, beta.player.id, gammaId, now + 4).ok, true);
    const war = declare(universe, alpha.player.id, betaId, now + 5);
    const card = allianceViewFor(universe, gamma.player.id, now + 6)?.wars?.[0];
    assert.match(card?.joinNapWarning ?? "", /\[BET\]/);
    assert.equal(requestWarJoin(universe, gamma.player.id, war.id, "a", now + 6).ok, true);
    assert.equal(resolveWarJoin(universe, alpha.player.id, war.id, gammaId, true, now + 7).ok, true);
    assert.equal(
      allianceOf(universe, gamma.player.id).relations?.find((row) => row.allianceId === betaId)?.kind,
      "war",
    );
    const withdraw = cancelAllianceRelation(universe, gamma.player.id, betaId, now + 8);
    assert.equal(withdraw.ok, false);
    const left = leaveAlliance(universe, gamma.player.id, now + 9);
    assert.equal(left.ok, false);
    assert.equal(war.sides.a.allianceIds.includes(gammaId), true);
    assert.equal(surrenderAllianceWar(universe, gamma.player.id, war.id, now + 10).ok, false);
    assert.ok(universe.wars?.[war.id]);
    void alphaId;
  });

  it("cuts only the research bonus by 25% for 7 days on a loss, not on a tie", () => {
    const { universe, alpha, beta, betaId, now } = pair("Penalty");
    const gamma = joinUniverse(universe, "Penalty Gamma", now + 2);
    const gammaId = found(universe, gamma.player.id, "Penalty Gamma Pact", "gam", now + 2);
    assert.equal(setAllianceClass(universe, beta.player.id, "destroyer", now + 3).ok, true);
    const war = declare(universe, alpha.player.id, betaId, now + 4);
    assert.equal(requestWarJoin(universe, gamma.player.id, war.id, "b", now + 5).ok, true);
    assert.equal(resolveWarJoin(universe, beta.player.id, war.id, gammaId, true, now + 6).ok, true);
    for (const id of [betaId, gammaId]) {
      universe.alliances![id]!.research = { allianceWeapons: 10, allianceFuel: 10 };
      universe.alliances![id]!.treasury = { metal: 2_000_000, crystal: 2_000_000, deuterium: 2_000_000 };
    }
    const ended = now + 7;
    assert.equal(surrenderAllianceWar(universe, beta.player.id, war.id, ended).ok, true);
    const loser = allianceOf(universe, beta.player.id);
    const until = ended + WAR_DEFEAT_PENALTY_MS;
    assert.equal(loser.warAftermath?.defeatedUntil, until);
    assert.equal(allianceResearchFactor(loser, until - 1), WAR_DEFEAT_RESEARCH_FACTOR);
    assert.equal(allianceResearchFactor(loser, until), 1);
    assert.equal(allianceResearchBonusMult(loser, "allianceWeapons", until - 1), 1.075);
    assert.ok(Math.abs(allianceResearchBonusMult(loser, "allianceFuel", until - 1) - 1 / 1.15) < 1e-12);
    const bonuses = allianceBonusesForPlayer(universe, beta.player.id, until - 1);
    assert.equal(bonuses.shipWeapon, 1.075);
    assert.equal(bonuses.shipShield, allianceClassBonuses("destroyer").shipShield);
    assert.equal(bonuses.fleetSpeed, allianceClassBonuses("destroyer").fleetSpeed);
    assert.equal(allianceClassBonuses(loser.allianceClass).shipCost, 0.95);
    const allyBonuses = allianceBonusesForPlayer(universe, gamma.player.id, until - 1);
    assert.equal(allyBonuses.shipWeapon, 1.075);
    const home = universe.planets[beta.player.homePlanetId]!;
    home.resources.metal += 100;
    const beforeTreasury = { ...loser.treasury! };
    assert.equal(
      donateToAlliance(universe, beta.player.id, home.id, { metal: 100, crystal: 0, deuterium: 0 }, until - 1).ok,
      true,
    );
    assert.equal(
      buyAllianceResearch(universe, beta.player.id, "allianceShields", until - 1).ok,
      true,
    );
    assert.equal(loser.research?.allianceShields, 1);
    assert.ok((loser.treasury?.metal ?? 0) < beforeTreasury.metal + 100);
    const outsider = joinUniverse(universe, "Penalty Out", until - 1);
    assert.equal(allianceBonusesForPlayer(universe, outsider.player.id, until - 1).shipWeapon, 1);

    const tied = pair("PenaltyTie", now);
    tied.universe.alliances![tied.betaId]!.research = { allianceWeapons: 10 };
    const tie = declare(tied.universe, tied.alpha.player.id, tied.betaId, tied.now);
    assert.equal(resolveWar(tied.universe, tie.id, "time", tie.endsAt).ok, true);
    const tiedAlliance = allianceOf(tied.universe, tied.beta.player.id);
    assert.equal(tiedAlliance.warAftermath?.defeatedUntil, undefined);
    assert.equal(allianceResearchFactor(tiedAlliance, tie.endsAt + 1), 1);
    assert.equal(allianceResearchBonusMult(tiedAlliance, "allianceWeapons", tie.endsAt + 1), 1.1);
  });

  it("blocks hostile launches both ways for 5 days and still allows spy, transport, and deploy", () => {
    const { universe, alpha, beta, betaId, now } = pair("Truce");
    const gamma = joinUniverse(universe, "Truce Gamma", now + 2);
    const gammaId = found(universe, gamma.player.id, "Truce Gamma Pact", "gam", now + 2);
    const war = declare(universe, alpha.player.id, betaId, now + 3);
    assert.equal(requestWarJoin(universe, gamma.player.id, war.id, "b", now + 4).ok, true);
    assert.equal(resolveWarJoin(universe, beta.player.id, war.id, gammaId, true, now + 5).ok, true);
    const ended = now + 6;
    assert.equal(surrenderAllianceWar(universe, alpha.player.id, war.id, ended).ok, true);
    const at = ended + 10;
    for (const planetId of [alpha.player.homePlanetId, beta.player.homePlanetId, gamma.player.homePlanetId]) {
      arm(universe, planetId, at, { scout: 4, probe: 1, swarmMothership: 1, hauler: 2 });
    }
    const raid = launchFleet(universe, alpha.player.id, beta.player.homePlanetId, "raid", { scout: 1 }, at);
    assert.equal(raid.ok, false);
    if (!raid.ok) assert.match(raid.error, /Post-war truce with \[BET\]/);
    const back = launchFleet(universe, gamma.player.id, alpha.player.homePlanetId, "raid", { scout: 1 }, at);
    assert.equal(back.ok, false);
    if (!back.ok) assert.match(back.error, /Post-war truce with \[ALP\]/);
    const mini = giveMini(universe, beta.player.id, 21, at);
    const occupy = launchFleet(
      universe,
      alpha.player.id,
      mini.id,
      "occupy",
      { swarmMothership: 1 },
      at,
    );
    assert.equal(occupy.ok, false);
    if (!occupy.ok) assert.match(occupy.error, /Post-war truce/);
    const spy = launchFleet(
      universe,
      alpha.player.id,
      beta.player.homePlanetId,
      "espionage",
      { probe: 1 },
      at,
    );
    assert.equal(spy.ok, true, spy.ok ? "" : spy.error);
    universe.fleets = {};
    const colony = giveMini(universe, alpha.player.id, 22, at);
    const deployed = launchFleet(universe, alpha.player.id, colony.id, "deploy", { hauler: 1 }, at);
    assert.equal(deployed.ok, true, deployed.ok ? "" : deployed.error);
    universe.fleets = {};
    const colony2 = giveMini(universe, alpha.player.id, 23, at);
    arm(universe, alpha.player.homePlanetId, at, { hauler: 2 });
    universe.planets[alpha.player.homePlanetId]!.resources.metal = 50;
    const shipped = launchFleet(universe, {
      playerId: alpha.player.id,
      mission: "transport",
      ships: { hauler: 1 },
      targetPlanetId: colony2.id,
      cargo: { metal: 10, crystal: 0, deuterium: 0 },
      now: at,
      originPlanetId: alpha.player.homePlanetId,
    });
    assert.equal(shipped.ok, true, shipped.ok ? "" : shipped.error);
    universe.fleets = {};
    const openAt = ended + WAR_POST_TRUCE_MS;
    arm(universe, alpha.player.homePlanetId, openAt, { scout: 2 });
    const later = launchFleet(
      universe,
      alpha.player.id,
      beta.player.homePlanetId,
      "raid",
      { scout: 1 },
      openAt,
    );
    assert.equal(later.ok, true, later.ok ? "" : later.error);
  });

  it("designates one capital, keeps its name across a 12h drift, and scores a loss once", () => {
    const { universe, alpha, beta, betaId, now } = pair("Capital");
    const ally = joinUniverse(universe, "Capital Ally", now + 2);
    assert.equal(joinAlliance(universe, ally.player.id, { tag: "ALP" }, now + 2).ok, true);
    const first = giveMini(universe, alpha.player.id, 24, now + 3);
    const second = giveMini(universe, ally.player.id, 25, now + 3);
    const memberSet = designateWarCapital(universe, ally.player.id, first.id, now + 4);
    assert.equal(memberSet.ok, false);
    const planetSet = designateWarCapital(universe, alpha.player.id, alpha.player.homePlanetId, now + 4);
    assert.equal(planetSet.ok, false);
    assert.equal(designateWarCapital(universe, alpha.player.id, first.id, now + 4).ok, true);
    assert.equal(designateWarCapital(universe, alpha.player.id, second.id, now + 5).ok, true);
    assert.equal(allianceOf(universe, alpha.player.id).warCapital?.planetId, second.id);
    const war = declare(universe, alpha.player.id, betaId, now + 6);
    const changed = designateWarCapital(universe, alpha.player.id, first.id, now + 7);
    assert.equal(changed.ok, false);
    if (!changed.ok) assert.match(changed.error, /cannot be changed/);
    const renamed = renamePlanet(universe, ally.player.id, second.id, "Renamed Capital", now + 8);
    assert.equal(renamed.ok, false);
    if (!renamed.ok) assert.equal(renamed.error, "A war capital cannot be renamed.");
    const fortress = giveMini(universe, alpha.player.id, 26, now + 8, "fortress");
    assert.equal(designateWarCapital(universe, alpha.player.id, fortress.id, now + 9).ok, false);
    universe.alliances![allianceOf(universe, alpha.player.id).id]!.warCapital = {
      planetId: fortress.id,
      lockedName: "Locked Fort",
      designatedAt: now + 9,
    };
    fortress.name = "Locked Fort";
    const moved = relocateMovingFortress(universe, alpha.player.id, fortress.id, 1, 80, now + 10);
    assert.equal(moved.ok, false);
    if (!moved.ok) assert.equal(moved.error, "A war capital cannot be moved.");

    fortress.lastDriftAt = now + 10;
    const beforeSystem = fortress.coords.system;
    tickMiniDrift(universe, now + 10 + 6 * 60 * 60 * 1000);
    assert.equal(fortress.lastDriftAt, now + 10);
    assert.equal(fortress.coords.system, beforeSystem);
    tickMiniDrift(universe, now + 10 + WAR_CAPITAL_DRIFT_INTERVAL_MS);
    assert.ok((fortress.lastDriftAt ?? 0) > now + 10);
    assert.equal(fortress.name, "Locked Fort");

    fortress.defenses.laserBattery = 1;
    const invested =
      buildingResidualCost(fortress).metal +
      buildingResidualCost(fortress).crystal +
      buildingResidualCost(fortress).deuterium +
      defenseStockValue(fortress.defenses);
    assert.ok(invested > 0);
    assert.equal(captureMiniPlanet(universe, beta.player.id, fortress, invested, now + 11).ok, true);
    const points = WAR_CAPITAL_LOSS_MULT * invested;
    assert.equal(war.sides.b.score[betaId]!.destroyed, points);
    assert.equal(war.sides.a.score[allianceOf(universe, alpha.player.id).id]!.lost, points);
    assert.equal(war.capitalLosses?.[allianceOf(universe, alpha.player.id).id], 1);
    assert.equal(allianceOf(universe, alpha.player.id).warCapital, undefined);
    assert.equal(allianceOf(universe, alpha.player.id).warCapitalVacated, true);
    const again = captureMiniPlanet(universe, beta.player.id, fortress, invested, now + 12);
    assert.equal(again.ok, false);
    assert.equal(war.sides.b.score[betaId]!.destroyed, points);
    const replacement = designateWarCapital(universe, alpha.player.id, first.id, now + 13);
    assert.equal(replacement.ok, false);
    if (!replacement.ok) assert.match(replacement.error, /rest of this war/);

    const other = giveMini(universe, beta.player.id, 27, now + 14);
    other.defenses.laserBattery = 2;
    assert.equal(designateWarCapital(universe, beta.player.id, other.id, now + 14).ok, true);
    const defenseBefore = defenseStockValue(other.defenses);
    const destroyPoints =
      WAR_CAPITAL_LOSS_MULT *
      (buildingResidualCost(other).metal +
        buildingResidualCost(other).crystal +
        buildingResidualCost(other).deuterium +
        defenseBefore);
    destroyMiniPlanet(
      universe,
      emptyShips(),
      { metal: 0, crystal: 0, deuterium: 0 },
      other,
      undefined,
      0,
      alpha.player.id,
      defenseBefore,
      now + 15,
    );
    assert.equal(war.sides.a.score[allianceOf(universe, alpha.player.id).id]!.destroyed, destroyPoints);
    assert.equal(war.capitalLosses?.[betaId], 1);
    assert.equal(allianceOf(universe, beta.player.id).warCapital, undefined);
    assert.equal(allianceOf(universe, beta.player.id).warCapitalVacated, true);
  });

  it("flies own members to their capital at 1.5x outbound only, and only during the war", () => {
    const { universe, alpha, beta, betaId, now } = pair("Speed");
    const ally = joinUniverse(universe, "Speed Ally", now + 2);
    graduateNewbieProtection(universe, ally.player);
    assert.equal(joinAlliance(universe, ally.player.id, { tag: "ALP" }, now + 2).ok, true);
    const joiner = joinUniverse(universe, "Speed Join", now + 3);
    const joinerId = found(universe, joiner.player.id, "Speed Join Pact", "spd", now + 3);
    const capital = giveMini(universe, ally.player.id, 28, now + 4);
    capital.coords = { galaxy: 2, system: 50, slot: 8 };
    const war = declare(universe, alpha.player.id, betaId, now + 5);
    assert.equal(requestWarJoin(universe, joiner.player.id, war.id, "a", now + 6).ok, true);
    assert.equal(resolveWarJoin(universe, alpha.player.id, war.id, joinerId, true, now + 7).ok, true);
    assert.equal(designateWarCapital(universe, alpha.player.id, capital.id, now + 8).ok, true);
    const at = now + 9;
    arm(universe, alpha.player.homePlanetId, at, { hauler: 2, probe: 1 });
    universe.planets[alpha.player.homePlanetId]!.coords = { galaxy: 1, system: 1, slot: 1 };
    const ships = normalizeFleetShips({ hauler: 1, probe: 1 });
    const launched = launchFleet(
      universe,
      alpha.player.id,
      capital.id,
      "espionage",
      { hauler: 1, probe: 1 },
      at,
    );
    assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
    if (!launched.ok) return;
    const boosts = playerBoosts(alpha.player, at);
    const lb = levelBonuses(alpha.player.level ?? 1);
    const travel = travelBonusMult(universe, alpha.player.id, alpha.player.homePlanetId, capital.id, at);
    const capitalMult = warCapitalSpeedMult(universe, alpha.player.id, capital.id, at);
    assert.equal(capitalMult, WAR_CAPITAL_FRIENDLY_SPEED_MULT);
    const outboundSpeed =
      (universe.fleetSpeed *
        Math.max(0.01, boosts.fleetSpeed) *
        lineDrummerFleetSpeedMult(ships) *
        travel.fleetSpeed *
        capitalMult) /
      Math.max(0.01, lb.fleetTime);
    const expectedOut = flightSecondsOneWay(
      universe.planets[alpha.player.homePlanetId]!.coords,
      capital.coords,
      ships,
      outboundSpeed,
      0,
      recyclerHullScale(travel.recyclerSpeed),
      0,
    );
    assert.equal((launched.fleet.arrivesAt - launched.fleet.departedAt) / 1000, expectedOut);
    const slow = flightSecondsOneWay(
      universe.planets[alpha.player.homePlanetId]!.coords,
      capital.coords,
      ships,
      outboundSpeed / capitalMult,
      0,
      recyclerHullScale(travel.recyclerSpeed),
      0,
    );
    assert.ok(expectedOut < slow);

    arm(universe, joiner.player.homePlanetId, at, { hauler: 2, probe: 1 });
    universe.planets[joiner.player.homePlanetId]!.coords = { galaxy: 1, system: 1, slot: 1 };
    assert.equal(warCapitalSpeedMult(universe, joiner.player.id, capital.id, at), 1);
    const allyLaunch = launchFleet(
      universe,
      joiner.player.id,
      capital.id,
      "espionage",
      { hauler: 1, probe: 1 },
      at,
    );
    assert.equal(allyLaunch.ok, true, allyLaunch.ok ? "" : allyLaunch.error);
    if (!allyLaunch.ok) return;
    const allyTravel = travelBonusMult(
      universe,
      joiner.player.id,
      joiner.player.homePlanetId,
      capital.id,
      at,
    );
    const allySpeed =
      (universe.fleetSpeed *
        Math.max(0.01, playerBoosts(joiner.player, at).fleetSpeed) *
        lineDrummerFleetSpeedMult(ships) *
        allyTravel.fleetSpeed *
        warCapitalSpeedMult(universe, joiner.player.id, capital.id, at)) /
      Math.max(0.01, levelBonuses(joiner.player.level ?? 1).fleetTime);
    assert.equal(
      (allyLaunch.fleet.arrivesAt - allyLaunch.fleet.departedAt) / 1000,
      flightSecondsOneWay(
        universe.planets[joiner.player.homePlanetId]!.coords,
        capital.coords,
        ships,
        allySpeed,
        0,
        recyclerHullScale(allyTravel.recyclerSpeed),
        0,
      ),
    );
    assert.ok(allyLaunch.fleet.arrivesAt - allyLaunch.fleet.departedAt > launched.fleet.arrivesAt - launched.fleet.departedAt);

    advanceUniverse(universe, launched.fleet.arrivesAt);
    const returning = universe.fleets[launched.fleet.id];
    assert.equal(returning?.phase, "returning");
    const returnTravel = travelBonusMult(
      universe,
      alpha.player.id,
      alpha.player.homePlanetId,
      capital.id,
      launched.fleet.arrivesAt,
    );
    const returnSpeed =
      (universe.fleetSpeed * Math.max(0.01, playerBoosts(alpha.player, launched.fleet.arrivesAt).fleetSpeed)) /
      Math.max(0.01, lb.fleetTime);
    const expectedReturn = flightSecondsOneWay(
      launched.fleet.targetCoords,
      universe.planets[alpha.player.homePlanetId]!.coords,
      returning!.ships,
      returnSpeed * returnTravel.fleetSpeed,
      0,
      recyclerHullScale(returnTravel.recyclerSpeed),
      0,
    );
    assert.equal((returning!.arrivesAt - launched.fleet.arrivesAt) / 1000, expectedReturn);
    assert.ok(expectedReturn > expectedOut);

    assert.equal(surrenderAllianceWar(universe, alpha.player.id, war.id, launched.fleet.arrivesAt + 1).ok, true);
    assert.equal(warCapitalSpeedMult(universe, alpha.player.id, capital.id, launched.fleet.arrivesAt + 2), 1);
  });

  it("adopts one legacy war for 7 days and ends a duplicate as a quiet tie", () => {
    const { universe, alpha, beta, alphaId, betaId, now } = pair("Legacy");
    const gamma = joinUniverse(universe, "Legacy Gamma", now + 2);
    const gammaId = found(universe, gamma.player.id, "Legacy Gamma Pact", "gam", now + 2);
    const older = now - 5_000;
    const newer = now - 1_000;
    for (const [left, right, since, by] of [
      [alphaId, betaId, older, alphaId],
      [alphaId, gammaId, newer, alphaId],
    ] as const) {
      const row = {
        allianceId: right,
        kind: "war" as const,
        status: "active" as const,
        initiatedBy: by,
        since,
      };
      const back = {
        allianceId: left,
        kind: "war" as const,
        status: "active" as const,
        initiatedBy: by,
        since,
      };
      universe.alliances![left]!.relations = [...(universe.alliances![left]!.relations ?? []), row];
      universe.alliances![right]!.relations = [...(universe.alliances![right]!.relations ?? []), back];
    }
    delete universe.wars;
    allianceOf(universe, alpha.player.id).treasury = { metal: 80, crystal: 0, deuterium: 0 };
    ensureAllianceWars(universe, now);
    const wars = Object.values(universe.wars ?? {});
    assert.equal(wars.length, 1);
    assert.equal(wars[0]!.startedAt, older);
    assert.equal(wars[0]!.endsAt, now + WAR_DURATION_MS);
    assert.equal(wars[0]!.sides.a.leadAllianceId, alphaId);
    assert.equal(wars[0]!.sides.b.leadAllianceId, betaId);
    assert.equal(
      allianceOf(universe, alpha.player.id).relations?.some((row) => row.allianceId === betaId && row.kind === "war"),
      true,
    );
    assert.equal(
      allianceOf(universe, alpha.player.id).relations?.some((row) => row.allianceId === gammaId),
      false,
    );
    assert.equal(allianceOf(universe, gamma.player.id).pastWars?.[0]?.result, "tie");
    assert.equal(allianceOf(universe, gamma.player.id).pastWars?.[0]?.spoils, undefined);
    assert.equal(allianceOf(universe, gamma.player.id).warAftermath, undefined);
    assert.equal(allianceOf(universe, alpha.player.id).treasury?.metal, 80);
    assert.equal(gamma.player.eventLog?.some((row) => row.kind === "warEnded"), false);
    assert.equal(allianceOf(universe, alpha.player.id).warAftermath?.defeatedUntil, undefined);
  });

  it("ranks finished wars of at least 3 battles and caps past wars at 10", () => {
    const { universe, alpha, beta, betaId, alphaId, now } = pair("Hall");
    let cursor = now;
    for (let i = 0; i < WAR_PAST_WARS_CAP + 1; i += 1) {
      const war = declare(universe, alpha.player.id, betaId, cursor);
      war.scoredReports = i === 0 ? WAR_HALL_MIN_BATTLES - 1 : WAR_HALL_MIN_BATTLES + i;
      war.sides.a.score[alphaId]!.destroyed = (i + 1) * 1_000;
      war.sides.b.score[betaId]!.destroyed = 100;
      const ended = surrenderAllianceWar(universe, alpha.player.id, war.id, cursor + 1);
      assert.equal(ended.ok, true, ended.ok ? "" : ended.error);
      cursor += WAR_DECLARE_COOLDOWN_MS + 10;
    }
    const past = allianceOf(universe, alpha.player.id).pastWars ?? [];
    assert.equal(past.length, WAR_PAST_WARS_CAP);
    assert.equal(past.some((row) => row.battles < WAR_HALL_MIN_BATTLES), false);
    const hall = greatestWarsHall(universe);
    assert.equal(hall.length, 5);
    assert.equal(hall[0]?.destroyed, 11_000 + 100);
    assert.equal(hall[0]?.battles, WAR_HALL_MIN_BATTLES + WAR_PAST_WARS_CAP);
    assert.ok(hall.every((row) => row.battles >= WAR_HALL_MIN_BATTLES));
    assert.deepEqual(hall[0]?.tags, ["ALP", "BET"]);
    const view = allianceViewFor(universe, alpha.player.id, cursor);
    assert.equal(view?.pastWars.length, WAR_PAST_WARS_CAP);
    assert.ok(view?.wars.length === 0);
  });
});
