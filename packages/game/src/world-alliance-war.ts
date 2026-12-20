import {
  ALLIANCE_RELATION_CAP,
  WAR_CAPITAL_FRIENDLY_SPEED_MULT,
  WAR_CAPITAL_LOSS_MULT,
  WAR_DECLARE_COOLDOWN_MS,
  WAR_DEFEAT_PENALTY_MS,
  WAR_DURATION_MS,
  WAR_HALL_LIMIT,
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
import type {
  AlliancePastWar,
  AllianceRecord,
  AllianceRelation,
  AllianceRole,
  AllianceWar,
  AllianceWarAftermathView,
  AllianceWarCapitalView,
  AllianceWarCardView,
  AllianceWarJoinRequest,
  AllianceWarSideView,
  Coordinates,
  GreatestWarEntry,
  Resources,
  UniverseState,
  WarScore,
  WarSide,
} from "./types.js";
import {
  noteAllianceWarConcluded,
  noteAllianceWarDeclared,
} from "./galaxy-news.js";
import { pushEventLog } from "./world-event-log.js";

type ActionResult = { ok: true } | { ok: false; error: string };
type WarSideId = "a" | "b";

const WAR_CANCEL_ERROR = "Wars end by surrender or when time runs out.";

function alliances(universe: UniverseState): Record<string, AllianceRecord> {
  if (!universe.alliances) universe.alliances = {};
  return universe.alliances;
}

function wars(universe: UniverseState): Record<string, AllianceWar> {
  if (!universe.wars) universe.wars = {};
  return universe.wars;
}

function blankScore(): WarScore {
  return { destroyed: 0, lost: 0, battles: 0, wins: 0 };
}

function freshSide(allianceId: string, now: number): WarSide {
  return {
    leadAllianceId: allianceId,
    allianceIds: [allianceId],
    joinedAt: { [allianceId]: now },
    score: { [allianceId]: blankScore() },
  };
}

export function warUntilLabel(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function membershipLockedUntil(ms: number): string {
  return `Membership is locked by war until ${warUntilLabel(ms)}.`;
}

function zeroResources(): Resources {
  return { metal: 0, crystal: 0, deuterium: 0 };
}

function treasuryOf(alliance: AllianceRecord | undefined): Resources {
  return {
    metal: Math.max(0, Math.floor(alliance?.treasury?.metal ?? 0)),
    crystal: Math.max(0, Math.floor(alliance?.treasury?.crystal ?? 0)),
    deuterium: Math.max(0, Math.floor(alliance?.treasury?.deuterium ?? 0)),
  };
}

function playerAllianceId(
  universe: UniverseState,
  playerId: string | null | undefined,
): string | null {
  if (!playerId) return null;
  const player = universe.players[playerId];
  const allianceId = player?.allianceId;
  if (!allianceId) return null;
  const alliance = universe.alliances?.[allianceId];
  if (!alliance?.members[playerId]) return null;
  return allianceId;
}

export function activeWarForAlliance(
  universe: UniverseState,
  allianceId: string,
): AllianceWar | null {
  for (const war of Object.values(universe.wars ?? {})) {
    if (sideOf(war, allianceId)) return war;
  }
  return null;
}

function sideOf(war: AllianceWar, allianceId: string): WarSideId | null {
  if (war.sides.a.allianceIds.includes(allianceId)) return "a";
  if (war.sides.b.allianceIds.includes(allianceId)) return "b";
  return null;
}

function otherSide(side: WarSideId): WarSideId {
  return side === "a" ? "b" : "a";
}

function liveWar(war: AllianceWar, now: number): boolean {
  return now < war.endsAt;
}

function pendingJoin(
  universe: UniverseState,
  allianceId: string,
  now: number,
): { war: AllianceWar; request: AllianceWarJoinRequest } | null {
  for (const war of Object.values(universe.wars ?? {})) {
    const request = (war.pendingJoins ?? []).find(
      (row) => row.allianceId === allianceId && now - row.requestedAt < WAR_JOIN_REQUEST_TTL_MS,
    );
    if (request) return { war, request };
  }
  return null;
}

function dropExpiredJoins(war: AllianceWar, now: number): void {
  if (!war.pendingJoins?.length) return;
  const next = war.pendingJoins.filter(
    (row) => now - row.requestedAt < WAR_JOIN_REQUEST_TTL_MS,
  );
  if (next.length === 0) delete war.pendingJoins;
  else war.pendingJoins = next;
}

function relationRows(alliance: AllianceRecord): AllianceRelation[] {
  return (alliance.relations ?? []).filter(
    (row) => row && row.kind === "war" && row.status === "active" && row.allianceId,
  );
}

function dropRelation(universe: UniverseState, leftId: string, rightId: string): void {
  const map = alliances(universe);
  for (const [id, other] of [
    [leftId, rightId],
    [rightId, leftId],
  ] as const) {
    const record = map[id];
    if (!record?.relations) continue;
    const next = record.relations.filter((row) => row?.allianceId !== other);
    if (next.length === 0) delete record.relations;
    else record.relations = next;
  }
}

function upsertWarRelation(
  universe: UniverseState,
  leftId: string,
  rightId: string,
  initiatedBy: string,
  since: number,
): void {
  const map = alliances(universe);
  const write = (id: string, otherId: string) => {
    const record = map[id];
    if (!record) return;
    const next = (record.relations ?? []).filter((row) => row?.allianceId !== otherId);
    next.push({
      allianceId: otherId,
      kind: "war",
      status: "active",
      initiatedBy,
      since,
    });
    next.sort((a, b) => a.allianceId.localeCompare(b.allianceId));
    record.relations = next;
  };
  write(leftId, rightId);
  write(rightId, leftId);
}

function pairKey(left: string, right: string): string {
  return left < right ? `${left}|${right}` : `${right}|${left}`;
}

/**
 * An old save can have war tags and no `universe.wars`.
 * Keep the oldest war per alliance. End the rest as ties with no spoils or penalty.
 */
function adoptLegacyWars(universe: UniverseState, now: number): void {
  const map = universe.alliances ?? {};
  const pairs = new Map<string, { a: string; b: string; since: number; initiatedBy: string }>();
  for (const alliance of Object.values(map)) {
    for (const row of relationRows(alliance)) {
      const key = pairKey(alliance.id, row.allianceId);
      const prev = pairs.get(key);
      if (!prev || row.since < prev.since) {
        pairs.set(key, {
          a: alliance.id,
          b: row.allianceId,
          since: row.since,
          initiatedBy: row.initiatedBy,
        });
      }
    }
  }
  const covered = new Set<string>();
  for (const war of Object.values(universe.wars ?? {})) {
    for (const id of [...war.sides.a.allianceIds, ...war.sides.b.allianceIds]) {
      covered.add(id);
    }
  }
  const ordered = [...pairs.values()].sort(
    (a, b) => a.since - b.since || a.a.localeCompare(b.a) || a.b.localeCompare(b.b),
  );
  for (const pair of ordered) {
    const existing = Object.values(universe.wars ?? {}).find(
      (war) =>
        (sideOf(war, pair.a) === "a" && sideOf(war, pair.b) === "b") ||
        (sideOf(war, pair.a) === "b" && sideOf(war, pair.b) === "a"),
    );
    if (existing) {
      covered.add(pair.a);
      covered.add(pair.b);
      continue;
    }
    if (covered.has(pair.a) || covered.has(pair.b)) {
      endLegacyPairAsTie(universe, pair.a, pair.b, pair.since, now);
      continue;
    }
    const declarer = map[pair.initiatedBy] ? pair.initiatedBy : pair.a;
    const target = declarer === pair.a ? pair.b : pair.a;
    const war = makeWar(declarer, target, pair.since, now + WAR_DURATION_MS);
    wars(universe)[war.id] = war;
    covered.add(pair.a);
    covered.add(pair.b);
  }
}

function endLegacyPairAsTie(
  universe: UniverseState,
  leftId: string,
  rightId: string,
  startedAt: number,
  now: number,
): void {
  dropRelation(universe, leftId, rightId);
  const map = alliances(universe);
  for (const [id, enemyId] of [
    [leftId, rightId],
    [rightId, leftId],
  ] as const) {
    const alliance = map[id];
    const enemy = map[enemyId];
    if (!alliance) continue;
    rememberPastWar(alliance, {
      warId: `legacy_${pairKey(leftId, rightId)}`,
      enemyTags: enemy ? [enemy.tag] : [],
      startedAt,
      endedAt: now,
      sideDestroyed: 0,
      enemyDestroyed: 0,
      battles: 0,
      result: "tie",
      reason: "time",
      capitalLosses: 0,
    });
  }
}

function makeWar(
  declarerId: string,
  targetId: string,
  startedAt: number,
  endsAt: number,
): AllianceWar {
  const id = `war_${Math.floor(startedAt).toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    startedAt,
    endsAt,
    sides: {
      a: freshSide(declarerId, startedAt),
      b: freshSide(targetId, startedAt),
    },
    scoredReports: 0,
  };
}

function declareBlock(
  universe: UniverseState,
  alliance: AllianceRecord,
  target: AllianceRecord,
  now: number,
): string | null {
  if (activeWarForAlliance(universe, alliance.id)) return "Already in a war.";
  if (pendingJoin(universe, alliance.id, now)) return "A join request is already pending.";
  const cooldown = alliance.warAftermath?.declareCooldownUntil ?? 0;
  if (now < cooldown) {
    return `War declarations are on cooldown until ${warUntilLabel(cooldown)}.`;
  }
  if (activeWarForAlliance(universe, target.id)) return "That alliance is already in a war.";
  const immune = target.warAftermath?.immuneUntil ?? 0;
  if (now < immune) return `That alliance is immune to war until ${warUntilLabel(immune)}.`;
  return null;
}

export function ensureAllianceWars(universe: UniverseState, now: number): void {
  adoptLegacyWars(universe, now);
  for (const war of Object.values(universe.wars ?? {})) dropExpiredJoins(war, now);
  const ids = Object.keys(universe.wars ?? {});
  for (const id of ids) {
    const war = universe.wars?.[id];
    if (war && now >= war.endsAt) resolveWar(universe, id, "time", now);
  }
  for (const alliance of Object.values(universe.alliances ?? {})) {
    clearCapitalIfUnowned(universe, alliance);
  }
}

export function warCancelError(): string {
  return WAR_CANCEL_ERROR;
}

export function scoredWarGate(
  universe: UniverseState,
  alliance: AllianceRecord,
  target: AllianceRecord,
  now: number,
): ActionResult | null {
  const blocked = declareBlock(universe, alliance, target, now);
  if (blocked) return { ok: false, error: blocked };
  return null;
}

export function commitScoredWar(
  universe: UniverseState,
  alliance: AllianceRecord,
  target: AllianceRecord,
  now: number,
): void {
  if ((alliance.warAftermath?.immuneUntil ?? 0) > 0) {
    delete alliance.warAftermath?.immuneUntil;
  }
  const war = makeWar(alliance.id, target.id, now, now + WAR_DURATION_MS);
  wars(universe)[war.id] = war;
  noteAllianceWarDeclared(universe, now, alliance.tag, target.tag);
}

function scoreBucket(side: WarSide, allianceId: string): WarScore {
  const row = side.score[allianceId] ?? blankScore();
  side.score[allianceId] = row;
  return row;
}

function sideDestroyed(side: WarSide): number {
  let total = 0;
  for (const id of side.allianceIds) total += side.score[id]?.destroyed ?? 0;
  return total;
}

function compareTotals(a: number, b: number): "a" | "b" | "tie" {
  const max = Math.max(a, b);
  if (Math.abs(a - b) <= WAR_TIE_MARGIN * max) return "tie";
  return a > b ? "a" : "b";
}

function spoilsShare(resources: Resources): Resources {
  return {
    metal: Math.floor(WAR_SPOILS_SHARE * resources.metal),
    crystal: Math.floor(WAR_SPOILS_SHARE * resources.crystal),
    deuterium: Math.floor(WAR_SPOILS_SHARE * resources.deuterium),
  };
}

function addResources(alliance: AllianceRecord, delta: Resources, sign: 1 | -1): void {
  const current = treasuryOf(alliance);
  alliance.treasury = {
    metal: current.metal + sign * delta.metal,
    crystal: current.crystal + sign * delta.crystal,
    deuterium: current.deuterium + sign * delta.deuterium,
  };
}

function rememberPastWar(alliance: AllianceRecord, row: AlliancePastWar): void {
  const next = [row, ...(alliance.pastWars ?? [])].slice(0, WAR_PAST_WARS_CAP);
  alliance.pastWars = next;
}

function compact(n: number): string {
  const v = Math.floor(Math.abs(n));
  const sign = n < 0 ? "-" : "";
  const trim = (value: number) => String(Math.round(value * 10) / 10);
  if (v >= 1_000_000_000) return `${sign}${trim(v / 1_000_000_000)}B`;
  if (v >= 1_000_000) return `${sign}${trim(v / 1_000_000)}M`;
  if (v >= 1_000) return `${sign}${trim(v / 1_000)}K`;
  return `${sign}${v}`;
}

function resourceTotal(resources: Resources): number {
  return resources.metal + resources.crystal + resources.deuterium;
}

function allianceTag(universe: UniverseState, allianceId: string): string {
  return universe.alliances?.[allianceId]?.tag ?? "?";
}

function tagsOf(universe: UniverseState, ids: string[]): string[] {
  return ids.map((id) => allianceTag(universe, id));
}

export function resolveWar(
  universe: UniverseState,
  warId: string,
  reason: "time" | "surrender",
  now: number,
  surrenderSide?: WarSideId,
): ActionResult {
  const war = universe.wars?.[warId];
  if (!war) return { ok: false, error: "War not found." };
  const totalA = sideDestroyed(war.sides.a);
  const totalB = sideDestroyed(war.sides.b);
  let winner: WarSideId | "tie";
  if (reason === "surrender") {
    if (surrenderSide !== "a" && surrenderSide !== "b") {
      return { ok: false, error: "Only an original alliance can surrender." };
    }
    winner = otherSide(surrenderSide);
  } else {
    winner = compareTotals(totalA, totalB);
  }
  const loser: WarSideId | null = winner === "tie" ? null : otherSide(winner);
  let spoils = zeroResources();
  if (loser && winner !== "tie") {
    const losingLead = universe.alliances?.[war.sides[loser].leadAllianceId];
    const winningLead = universe.alliances?.[war.sides[winner].leadAllianceId];
    spoils = spoilsShare(treasuryOf(losingLead));
    if (losingLead && resourceTotal(spoils) > 0) addResources(losingLead, spoils, -1);
    if (winningLead && resourceTotal(spoils) > 0) addResources(winningLead, spoils, 1);
  }
  const lockUntil = now + WAR_MEMBERSHIP_LOCK_AFTER_MS;
  const truceUntil = now + WAR_POST_TRUCE_MS;
  const cooldownUntil = now + WAR_DECLARE_COOLDOWN_MS;
  const sides: WarSideId[] = ["a", "b"];
  for (const sideId of sides) {
    const enemyId = otherSide(sideId);
    const result: AlliancePastWar["result"] =
      winner === "tie" ? "tie" : winner === sideId ? "win" : "loss";
    for (const allianceId of war.sides[sideId].allianceIds) {
      const alliance = universe.alliances?.[allianceId];
      if (!alliance) continue;
      const enemyIds = war.sides[enemyId].allianceIds;
      const aftermath = alliance.warAftermath ?? {};
      aftermath.lastWarEndedAt = now;
      aftermath.declareCooldownUntil = cooldownUntil;
      aftermath.membershipLockUntil = lockUntil;
      aftermath.truceWith = enemyIds.map((id) => ({ allianceId: id, until: truceUntil }));
      if (result === "loss") {
        aftermath.immuneUntil = now + WAR_LOSER_IMMUNITY_MS;
        aftermath.defeatedUntil = now + WAR_DEFEAT_PENALTY_MS;
      } else {
        delete aftermath.immuneUntil;
        delete aftermath.defeatedUntil;
      }
      alliance.warAftermath = aftermath;
      delete alliance.warCapitalVacated;
      const sideTotal = sideDestroyed(war.sides[sideId]);
      const enemyTotal = sideDestroyed(war.sides[enemyId]);
      const row: AlliancePastWar = {
        warId: war.id,
        enemyTags: tagsOf(universe, enemyIds),
        startedAt: war.startedAt,
        endedAt: now,
        sideDestroyed: sideTotal,
        enemyDestroyed: enemyTotal,
        battles: war.scoredReports ?? 0,
        result,
        reason,
        capitalLosses: war.capitalLosses?.[allianceId] ?? 0,
      };
      if (allianceId === war.sides[sideId].leadAllianceId && resourceTotal(spoils) > 0 && result !== "tie") {
        row.spoils = { ...spoils };
      }
      rememberPastWar(alliance, row);
      const enemyTags = row.enemyTags.map((tag) => `[${tag}]`).join(" ");
      const headline =
        result === "win" ? "Victory" : result === "loss" ? "Defeat" : "Tie";
      const spoilsBit =
        row.spoils && result === "win"
          ? ` Spoils +${compact(resourceTotal(row.spoils))}.`
          : row.spoils && result === "loss"
            ? ` Spoils -${compact(resourceTotal(row.spoils))}.`
            : "";
      const body = `War vs ${enemyTags} ended: ${headline}, ${compact(sideTotal)} destroyed vs ${compact(enemyTotal)}.${spoilsBit}`;
      for (const memberId of Object.keys(alliance.members)) {
        const player = universe.players[memberId];
        if (!player) continue;
        pushEventLog(player, {
          kind: "warEnded",
          title: "War ended",
          body,
          createdAt: now,
          href: "#alliances",
        });
      }
    }
  }
  for (const left of war.sides.a.allianceIds) {
    for (const right of war.sides.b.allianceIds) dropRelation(universe, left, right);
  }
  noteAllianceWarConcluded(
    universe,
    now,
    {
      a: allianceTag(universe, war.sides.a.leadAllianceId),
      b: allianceTag(universe, war.sides.b.leadAllianceId),
    },
    winner,
  );
  delete universe.wars?.[warId];
  if (universe.wars && Object.keys(universe.wars).length === 0) delete universe.wars;
  return { ok: true };
}

export function surrenderAllianceWar(
  universe: UniverseState,
  playerId: string,
  warId: string,
  now = Date.now(),
): ActionResult {
  ensureAllianceWars(universe, now);
  const player = universe.players[playerId];
  const allianceId = playerAllianceId(universe, playerId);
  if (!player || !allianceId) return { ok: false, error: "Not in an alliance." };
  const alliance = alliances(universe)[allianceId];
  if (alliance?.members[playerId]?.role !== "founder") {
    return { ok: false, error: "Only the Leader can surrender." };
  }
  const war = universe.wars?.[warId];
  if (!war) return { ok: false, error: "War not found." };
  const side = sideOf(war, allianceId);
  if (!side || war.sides[side].leadAllianceId !== allianceId) {
    return { ok: false, error: "Only the Leader of an original alliance can surrender." };
  }
  return resolveWar(universe, warId, "surrender", now, side);
}

function joinBlock(
  universe: UniverseState,
  alliance: AllianceRecord,
  now: number,
  exceptWarId?: string,
): string | null {
  if (activeWarForAlliance(universe, alliance.id)) return "Already in a war.";
  const pending = pendingJoin(universe, alliance.id, now);
  if (pending && pending.war.id !== exceptWarId) return "A join request is already pending.";
  const cooldown = alliance.warAftermath?.declareCooldownUntil ?? 0;
  if (now < cooldown) {
    return `War declarations are on cooldown until ${warUntilLabel(cooldown)}.`;
  }
  return null;
}

function relationRoom(alliance: AllianceRecord, otherId: string): boolean {
  const has = (alliance.relations ?? []).some((row) => row?.allianceId === otherId);
  if (has) return true;
  return (alliance.relations?.length ?? 0) < ALLIANCE_RELATION_CAP;
}

export function requestWarJoin(
  universe: UniverseState,
  playerId: string,
  warId: string,
  side: string,
  now = Date.now(),
): ActionResult {
  ensureAllianceWars(universe, now);
  if (side !== "a" && side !== "b") return { ok: false, error: "Pick side A or side B." };
  const allianceId = playerAllianceId(universe, playerId);
  if (!allianceId) return { ok: false, error: "Not in an alliance." };
  const alliance = alliances(universe)[allianceId]!;
  if (alliance.members[playerId]?.role !== "founder") {
    return { ok: false, error: "Only the Leader can request to join a war." };
  }
  const war = universe.wars?.[warId];
  if (!war || !liveWar(war, now)) return { ok: false, error: "War not found." };
  if (sideOf(war, allianceId)) return { ok: false, error: "Already in that war." };
  const blocked = joinBlock(universe, alliance, now);
  if (blocked) return { ok: false, error: blocked };
  if (war.sides[side].allianceIds.length >= WAR_MAX_ALLIANCES_PER_SIDE) {
    return { ok: false, error: "That side is full." };
  }
  const pending = (war.pendingJoins ?? []).filter((row) => row.allianceId !== allianceId);
  pending.push({ allianceId, side, requestedAt: now });
  war.pendingJoins = pending;
  return { ok: true };
}

export function resolveWarJoin(
  universe: UniverseState,
  playerId: string,
  warId: string,
  joinerId: string,
  accept: boolean,
  now = Date.now(),
): ActionResult {
  ensureAllianceWars(universe, now);
  const allianceId = playerAllianceId(universe, playerId);
  if (!allianceId) return { ok: false, error: "Not in an alliance." };
  const leader = alliances(universe)[allianceId];
  if (leader?.members[playerId]?.role !== "founder") {
    return { ok: false, error: "Only the lead Leader can answer a join request." };
  }
  const war = universe.wars?.[warId];
  if (!war || !liveWar(war, now)) return { ok: false, error: "War not found." };
  const request = (war.pendingJoins ?? []).find((row) => row.allianceId === joinerId);
  if (!request) return { ok: false, error: "No join request." };
  const leadId = war.sides[request.side].leadAllianceId;
  if (leadId !== allianceId) {
    return { ok: false, error: "Only the lead Leader can answer a join request." };
  }
  if (!accept) {
    war.pendingJoins = (war.pendingJoins ?? []).filter((row) => row.allianceId !== joinerId);
    if ((war.pendingJoins?.length ?? 0) === 0) delete war.pendingJoins;
    return { ok: true };
  }
  const joiner = alliances(universe)[joinerId];
  if (!joiner) return { ok: false, error: "Alliance not found." };
  const blocked = joinBlock(universe, joiner, now, war.id);
  if (blocked) return { ok: false, error: blocked };
  if (war.sides[request.side].allianceIds.length >= WAR_MAX_ALLIANCES_PER_SIDE) {
    return { ok: false, error: "That side is full." };
  }
  const enemies = war.sides[otherSide(request.side)].allianceIds;
  for (const enemyId of enemies) {
    const enemy = alliances(universe)[enemyId];
    if (!enemy || !relationRoom(joiner, enemyId) || !relationRoom(enemy, joinerId)) {
      return { ok: false, error: `Too many relations (${ALLIANCE_RELATION_CAP}).` };
    }
  }
  war.pendingJoins = (war.pendingJoins ?? []).filter((row) => row.allianceId !== joinerId);
  if ((war.pendingJoins?.length ?? 0) === 0) delete war.pendingJoins;
  if (!war.sides[request.side].allianceIds.includes(joinerId)) {
    war.sides[request.side].allianceIds.push(joinerId);
  }
  war.sides[request.side].joinedAt[joinerId] = now;
  scoreBucket(war.sides[request.side], joinerId);
  const since = war.startedAt;
  const initiatedBy = war.sides.a.leadAllianceId;
  for (const enemyId of enemies) {
    upsertWarRelation(universe, joinerId, enemyId, initiatedBy, since);
  }
  return { ok: true };
}

export function membershipLockError(
  universe: UniverseState,
  allianceId: string,
  now: number,
): string | null {
  const war = activeWarForAlliance(universe, allianceId);
  if (war) return membershipLockedUntil(war.endsAt + WAR_MEMBERSHIP_LOCK_AFTER_MS);
  const until = universe.alliances?.[allianceId]?.warAftermath?.membershipLockUntil ?? 0;
  if (now < until) return membershipLockedUntil(until);
  return null;
}

export function postWarTruceError(
  universe: UniverseState,
  attackerPlayerId: string,
  defenderPlayerId: string | null | undefined,
  now: number,
): string | null {
  if (!defenderPlayerId) return null;
  const attackerAlliance = playerAllianceId(universe, attackerPlayerId);
  const defenderAlliance = playerAllianceId(universe, defenderPlayerId);
  if (!attackerAlliance || !defenderAlliance || attackerAlliance === defenderAlliance) return null;
  const row = (universe.alliances?.[attackerAlliance]?.warAftermath?.truceWith ?? []).find(
    (item) => item.allianceId === defenderAlliance && item.until > now,
  );
  if (!row) return null;
  const tag = allianceTag(universe, defenderAlliance);
  return `Post-war truce with [${tag}] until ${warUntilLabel(row.until)}.`;
}

function splitValue(total: number, count: number, index: number): number {
  const whole = Math.floor(total);
  return Math.floor(whole / count) + (index < whole % count ? 1 : 0);
}

export function scoreActiveWarCombat(
  universe: UniverseState,
  reportAt: number,
  sides: { ids: string[]; lost: number; destroyed: number; won: boolean }[],
): void {
  const open = Object.values(universe.wars ?? {}).filter((war) => reportAt < war.endsAt);
  if (!open.length || sides.length < 2) return;
  const hits = new Map<
    string,
    { war: AllianceWar; side: WarSideId; lost: number; destroyed: number; won: boolean }
  >();
  const opponents = (index: number) => sides[index === 0 ? 1 : 0]?.ids ?? [];
  sides.forEach((side, sideIndex) => {
    const count = side.ids.length;
    if (!count) return;
    side.ids.forEach((playerId, index) => {
      const allianceId = playerAllianceId(universe, playerId);
      if (!allianceId) return;
      const war = open.find((item) => sideOf(item, allianceId));
      if (!war) return;
      const mine = sideOf(war, allianceId);
      if (!mine) return;
      const enemySide = otherSide(mine);
      const opposed = opponents(sideIndex).some((id) => {
        const other = playerAllianceId(universe, id);
        return other != null && sideOf(war, other) === enemySide;
      });
      if (!opposed) return;
      const prev = hits.get(allianceId) ?? {
        war,
        side: mine,
        lost: 0,
        destroyed: 0,
        won: side.won,
      };
      prev.lost += splitValue(side.lost, count, index);
      prev.destroyed += splitValue(side.destroyed, count, index);
      prev.won = side.won;
      hits.set(allianceId, prev);
    });
  });
  const touched = new Set<string>();
  for (const [allianceId, hit] of hits) {
    const bucket = scoreBucket(hit.war.sides[hit.side], allianceId);
    bucket.lost += hit.lost;
    bucket.destroyed += hit.destroyed;
    bucket.battles += 1;
    if (hit.won) bucket.wins += 1;
    if (!touched.has(hit.war.id)) {
      hit.war.scoredReports = (hit.war.scoredReports ?? 0) + 1;
      touched.add(hit.war.id);
    }
  }
}

function capitalRecord(universe: UniverseState, planetId: string): AllianceRecord | null {
  for (const alliance of Object.values(universe.alliances ?? {})) {
    if (alliance.warCapital?.planetId === planetId) return alliance;
  }
  return null;
}

export function isWarCapitalPlanet(universe: UniverseState, planetId: string): boolean {
  return capitalRecord(universe, planetId) != null;
}

function capitalOwned(universe: UniverseState, alliance: AllianceRecord): boolean {
  const planetId = alliance.warCapital?.planetId;
  if (!planetId) return false;
  const planet = universe.planets[planetId];
  if (!planet?.flags?.mini) return false;
  const owner = planet.ownerPlayerId;
  return Boolean(owner && alliance.members[owner]);
}

function clearCapitalIfUnowned(universe: UniverseState, alliance: AllianceRecord): void {
  if (!alliance.warCapital) return;
  if (capitalOwned(universe, alliance)) return;
  delete alliance.warCapital;
  if (activeWarForAlliance(universe, alliance.id)) alliance.warCapitalVacated = true;
}

export function noteWarCapitalLoss(
  universe: UniverseState,
  planetId: string,
  attackerPlayerId: string,
  invested: number,
  now: number,
): void {
  const alliance = capitalRecord(universe, planetId);
  if (!alliance) return;
  const war = activeWarForAlliance(universe, alliance.id);
  const attackerAlliance = playerAllianceId(universe, attackerPlayerId);
  if (
    war &&
    liveWar(war, now) &&
    attackerAlliance &&
    sideOf(war, attackerAlliance) &&
    sideOf(war, attackerAlliance) !== sideOf(war, alliance.id)
  ) {
    const points = WAR_CAPITAL_LOSS_MULT * Math.max(0, Math.floor(invested));
    const attackSide = sideOf(war, attackerAlliance)!;
    const defendSide = sideOf(war, alliance.id)!;
    scoreBucket(war.sides[attackSide], attackerAlliance).destroyed += points;
    scoreBucket(war.sides[defendSide], alliance.id).lost += points;
    if (!war.capitalLosses) war.capitalLosses = {};
    war.capitalLosses[alliance.id] = (war.capitalLosses[alliance.id] ?? 0) + 1;
  }
  delete alliance.warCapital;
  if (war && liveWar(war, now)) alliance.warCapitalVacated = true;
}

export function warCapitalSpeedMult(
  universe: UniverseState,
  playerId: string,
  targetPlanetId: string | null | undefined,
  now: number,
): number {
  if (!targetPlanetId) return 1;
  const allianceId = playerAllianceId(universe, playerId);
  if (!allianceId) return 1;
  const alliance = universe.alliances?.[allianceId];
  if (!alliance || alliance.warCapital?.planetId !== targetPlanetId) return 1;
  if (!capitalOwned(universe, alliance)) return 1;
  const war = activeWarForAlliance(universe, allianceId);
  if (!war || !liveWar(war, now)) return 1;
  return WAR_CAPITAL_FRIENDLY_SPEED_MULT;
}

export function designateWarCapital(
  universe: UniverseState,
  playerId: string,
  planetId: string,
  now = Date.now(),
): ActionResult {
  ensureAllianceWars(universe, now);
  const allianceId = playerAllianceId(universe, playerId);
  if (!allianceId) return { ok: false, error: "Not in an alliance." };
  const alliance = alliances(universe)[allianceId]!;
  if (alliance.members[playerId]?.role !== "founder") {
    return { ok: false, error: "Only the Leader can set the war capital." };
  }
  const war = activeWarForAlliance(universe, allianceId);
  const inWar = Boolean(war && liveWar(war, now));
  if (inWar && alliance.warCapital && capitalOwned(universe, alliance)) {
    return { ok: false, error: "The war capital cannot be changed during a war." };
  }
  if (inWar && alliance.warCapitalVacated && !capitalOwned(universe, alliance)) {
    return { ok: false, error: "This alliance has no war capital for the rest of this war." };
  }
  const planet = universe.planets[planetId];
  if (!planet?.flags?.mini) {
    return { ok: false, error: "War capital must be a mini planet owned by a member." };
  }
  const owner = planet.ownerPlayerId;
  if (!owner || !alliance.members[owner]) {
    return { ok: false, error: "War capital must be a mini planet owned by a member." };
  }
  for (const other of Object.values(universe.alliances ?? {})) {
    if (other.id !== alliance.id && other.warCapital?.planetId === planetId) {
      return { ok: false, error: "That mini planet is already a war capital." };
    }
  }
  alliance.warCapital = {
    planetId,
    lockedName: planet.name,
    designatedAt: now,
  };
  delete alliance.warCapitalVacated;
  return { ok: true };
}

function napWarning(
  universe: UniverseState,
  alliance: AllianceRecord,
  enemyIds: string[],
): string | null {
  const tags: string[] = [];
  for (const enemyId of enemyIds) {
    const row = (alliance.relations ?? []).find(
      (item) => item?.allianceId === enemyId && item.kind === "nap" && item.status === "active",
    );
    if (row) tags.push(allianceTag(universe, enemyId));
  }
  if (!tags.length) return null;
  return `Active NAP with ${tags.map((tag) => `[${tag}]`).join(" ")}. Joining still replaces that pact with war.`;
}

function sideView(
  universe: UniverseState,
  war: AllianceWar,
  side: WarSideId,
  standing: AllianceWarSideView["standing"],
): AllianceWarSideView {
  const row = war.sides[side];
  let battles = 0;
  let wins = 0;
  for (const id of row.allianceIds) {
    battles += row.score[id]?.battles ?? 0;
    wins += row.score[id]?.wins ?? 0;
  }
  let capital: AllianceWarSideView["capital"] = null;
  let capitalLosses = 0;
  for (const id of row.allianceIds) {
    capitalLosses += war.capitalLosses?.[id] ?? 0;
    const alliance = universe.alliances?.[id];
    const planetId = alliance?.warCapital?.planetId;
    const planet = planetId ? universe.planets[planetId] : undefined;
    if (alliance && planet && capitalOwned(universe, alliance)) {
      capital = {
        tag: alliance.tag,
        name: alliance.warCapital?.lockedName ?? planet.name,
        coords: { ...planet.coords },
      };
    }
  }
  return {
    leadAllianceId: row.leadAllianceId,
    leadTag: allianceTag(universe, row.leadAllianceId),
    alliances: row.allianceIds.map((id) => ({
      id,
      tag: allianceTag(universe, id),
      name: universe.alliances?.[id]?.name ?? "Unknown",
    })),
    destroyed: sideDestroyed(row),
    battles,
    wins,
    capital,
    capitalLosses,
    standing,
  };
}

function standings(
  a: number,
  b: number,
): { a: AllianceWarSideView["standing"]; b: AllianceWarSideView["standing"] } {
  const result = compareTotals(a, b);
  if (result === "tie") return { a: "Tied", b: "Tied" };
  if (result === "a") return { a: "Leading", b: "Trailing" };
  return { a: "Trailing", b: "Leading" };
}

function capitalChoices(universe: UniverseState, alliance: AllianceRecord): AllianceWarCapitalView["choices"] {
  const choices: AllianceWarCapitalView["choices"] = [];
  for (const memberId of Object.keys(alliance.members)) {
    const player = universe.players[memberId];
    if (!player) continue;
    for (const planetId of player.planetIds ?? []) {
      const planet = universe.planets[planetId];
      if (!planet?.flags?.mini || planet.ownerPlayerId !== memberId) continue;
      choices.push({
        planetId: planet.id,
        name: planet.name,
        coords: { ...planet.coords },
      });
    }
  }
  choices.sort((a, b) => a.name.localeCompare(b.name) || a.planetId.localeCompare(b.planetId));
  return choices;
}

export function allianceWarCards(
  universe: UniverseState,
  alliance: AllianceRecord,
  role: AllianceRole,
  now: number,
): AllianceWarCardView[] {
  const cards: AllianceWarCardView[] = [];
  for (const war of Object.values(universe.wars ?? {})) {
    if (!liveWar(war, now) && !sideOf(war, alliance.id)) continue;
    const mine = sideOf(war, alliance.id);
    const founder = role === "founder";
    const totals = standings(sideDestroyed(war.sides.a), sideDestroyed(war.sides.b));
    const canSurrender =
      founder &&
      mine != null &&
      war.sides[mine].leadAllianceId === alliance.id;
    let surrenderNote: string | null = null;
    if (canSurrender && mine) {
      const lead = universe.alliances?.[war.sides[mine].leadAllianceId];
      const share = spoilsShare(treasuryOf(lead));
      surrenderNote = `Surrendering loses the war for your whole side. [${allianceTag(universe, war.sides[otherSide(mine)].leadAllianceId)}] takes ${share.metal} metal, ${share.crystal} crystal, and ${share.deuterium} deuterium. Research bonuses are cut 25% for 7 days.`;
    }
    const eligible = founder && !mine && !joinBlock(universe, alliance, now);
    const pending = (war.pendingJoins ?? []).filter(
      (row) => now - row.requestedAt < WAR_JOIN_REQUEST_TTL_MS,
    );
    const leadSide = mine;
    const visiblePending =
      founder && leadSide && war.sides[leadSide].leadAllianceId === alliance.id
        ? pending.filter((row) => row.side === leadSide)
        : [];
    cards.push({
      warId: war.id,
      endsAt: war.endsAt,
      startedAt: war.startedAt,
      sideA: sideView(universe, war, "a", totals.a),
      sideB: sideView(universe, war, "b", totals.b),
      canSurrender,
      surrenderNote,
      canJoinA: Boolean(eligible && war.sides.a.allianceIds.length < WAR_MAX_ALLIANCES_PER_SIDE),
      canJoinB: Boolean(eligible && war.sides.b.allianceIds.length < WAR_MAX_ALLIANCES_PER_SIDE),
      joinNapWarning: eligible
        ? napWarning(universe, alliance, [
            ...war.sides.a.allianceIds,
            ...war.sides.b.allianceIds,
          ])
        : null,
      joinBlockedReason: founder && !mine ? joinBlock(universe, alliance, now) : null,
      pendingJoins: visiblePending.map((row) => ({
        allianceId: row.allianceId,
        tag: allianceTag(universe, row.allianceId),
        name: universe.alliances?.[row.allianceId]?.name ?? "Unknown",
        side: row.side,
        requestedAt: row.requestedAt,
        napWarning: napWarning(
          universe,
          universe.alliances?.[row.allianceId] ?? alliance,
          war.sides[otherSide(row.side)].allianceIds,
        ),
      })),
    });
  }
  cards.sort((a, b) => a.endsAt - b.endsAt || a.warId.localeCompare(b.warId));
  return cards;
}

export function allianceWarAftermathView(
  universe: UniverseState,
  alliance: AllianceRecord,
  now: number,
): AllianceWarAftermathView {
  const aftermath = alliance.warAftermath;
  const war = activeWarForAlliance(universe, alliance.id);
  const lock = war
    ? war.endsAt + WAR_MEMBERSHIP_LOCK_AFTER_MS
    : (aftermath?.membershipLockUntil ?? 0) > now
      ? aftermath?.membershipLockUntil ?? null
      : null;
  return {
    declareCooldownUntil:
      aftermath?.declareCooldownUntil && aftermath.declareCooldownUntil > now
        ? aftermath.declareCooldownUntil
        : null,
    immuneUntil:
      aftermath?.immuneUntil && aftermath.immuneUntil > now ? aftermath.immuneUntil : null,
    researchPenaltyUntil:
      aftermath?.defeatedUntil && aftermath.defeatedUntil > now ? aftermath.defeatedUntil : null,
    membershipLockUntil: lock,
    truce: (aftermath?.truceWith ?? [])
      .filter((row) => row.until > now)
      .map((row) => ({
        allianceId: row.allianceId,
        tag: allianceTag(universe, row.allianceId),
        until: row.until,
      })),
  };
}

export function allianceWarCapitalView(
  universe: UniverseState,
  alliance: AllianceRecord,
  role: AllianceRole,
  now: number,
): AllianceWarCapitalView {
  const war = activeWarForAlliance(universe, alliance.id);
  const inWar = Boolean(war && liveWar(war, now));
  const owned = capitalOwned(universe, alliance);
  const planetId = owned ? alliance.warCapital?.planetId ?? null : null;
  const planet = planetId ? universe.planets[planetId] : undefined;
  let blockedReason: string | null = null;
  let canDesignate = role === "founder";
  if (role !== "founder") {
    canDesignate = false;
    blockedReason = "Only the Leader can set the war capital.";
  } else if (inWar && owned) {
    canDesignate = false;
    blockedReason = "The war capital cannot be changed during a war.";
  } else if (inWar && alliance.warCapitalVacated && !owned) {
    canDesignate = false;
    blockedReason = "This alliance has no war capital for the rest of this war.";
  }
  return {
    planetId,
    lockedName: owned ? alliance.warCapital?.lockedName ?? planet?.name ?? null : null,
    coords: planet ? { ...planet.coords } : null,
    speedMult: inWar && owned ? WAR_CAPITAL_FRIENDLY_SPEED_MULT : 1,
    canDesignate,
    blockedReason,
    choices: canDesignate ? capitalChoices(universe, alliance) : [],
  };
}

export function greatestWarsHall(universe: UniverseState): GreatestWarEntry[] {
  const rows = new Map<
    string,
    { destroyed: number; battles: number; endedAt: number; tags: Set<string> }
  >();
  for (const alliance of Object.values(universe.alliances ?? {})) {
    for (const past of alliance.pastWars ?? []) {
      if ((past.battles ?? 0) < WAR_HALL_MIN_BATTLES) continue;
      const destroyed = past.sideDestroyed + past.enemyDestroyed;
      const prev = rows.get(past.warId);
      if (!prev) {
        rows.set(past.warId, {
          destroyed,
          battles: past.battles,
          endedAt: past.endedAt,
          tags: new Set([alliance.tag, ...past.enemyTags]),
        });
        continue;
      }
      prev.tags.add(alliance.tag);
      for (const tag of past.enemyTags) prev.tags.add(tag);
      if (destroyed > prev.destroyed) prev.destroyed = destroyed;
      if (past.battles > prev.battles) prev.battles = past.battles;
    }
  }
  return [...rows.entries()]
    .sort(
      (a, b) =>
        b[1].destroyed - a[1].destroyed ||
        b[1].endedAt - a[1].endedAt ||
        a[0].localeCompare(b[0]),
    )
    .slice(0, WAR_HALL_LIMIT)
    .map(([warId, row], index) => ({
      rank: index + 1,
      warId,
      tags: [...row.tags].sort(),
      destroyed: row.destroyed,
      battles: row.battles,
      endedAt: row.endedAt,
    }));
}

export function coordsMatch(left: Coordinates, right: Coordinates): boolean {
  return left.galaxy === right.galaxy && left.system === right.system && left.slot === right.slot;
}
