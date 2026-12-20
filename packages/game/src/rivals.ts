import { RIVALS_CAP } from "./data/tuning.js";
import type {
  CombatReport,
  Coordinates,
  PlayerState,
  Resources,
  RivalLedgerEntry,
  UniverseState,
} from "./types.js";
import { isHumanCommander } from "./galaxy-news.js";

const ZERO: Resources = { metal: 0, crystal: 0, deuterium: 0 };

function whole(n: number | undefined): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.floor(n ?? 0));
}

function addResources(base: Resources | undefined, add: Resources): Resources {
  return {
    metal: whole(base?.metal) + whole(add.metal),
    crystal: whole(base?.crystal) + whole(add.crystal),
    deuterium: whole(base?.deuterium) + whole(add.deuterium),
  };
}

function splitAmount(total: number, count: number, index: number): number {
  const safe = whole(total);
  if (count <= 0) return 0;
  return Math.floor(safe / count) + (index < safe % count ? 1 : 0);
}

function splitLoot(loot: Resources, count: number, index: number): Resources {
  return {
    metal: splitAmount(loot.metal, count, index),
    crystal: splitAmount(loot.crystal, count, index),
    deuterium: splitAmount(loot.deuterium, count, index),
  };
}

function coordsOf(report: CombatReport): Coordinates {
  return {
    galaxy: report.targetCoords.galaxy,
    system: report.targetCoords.system,
    slot: report.targetCoords.slot,
  };
}

function upsertRival(
  player: PlayerState,
  other: PlayerState,
  patch: {
    at: number;
    coords: Coordinates;
    win: boolean;
    loss: boolean;
    lootTaken: Resources;
    lootLost: Resources;
    theyAttackedLast: boolean;
  },
): void {
  const prev = player.rivals?.find((row) => row.playerId === other.id);
  const next: RivalLedgerEntry = {
    playerId: other.id,
    name: other.name || prev?.name || "Commander",
    wins: whole(prev?.wins) + (patch.win ? 1 : 0),
    losses: whole(prev?.losses) + (patch.loss ? 1 : 0),
    lootTaken: addResources(prev?.lootTaken, patch.lootTaken),
    lootLost: addResources(prev?.lootLost, patch.lootLost),
    lastAt: patch.at,
    lastCoords: patch.coords,
    theyAttackedLast: patch.theyAttackedLast,
  };
  const kept = (player.rivals ?? []).filter((row) => row.playerId !== other.id);
  kept.push(next);
  kept.sort(
    (a, b) => b.lastAt - a.lastAt || a.playerId.localeCompare(b.playerId),
  );
  player.rivals = kept.slice(0, RIVALS_CAP);
}

/**
 * Update both sides of a player-versus-player fight.
 * NPC raids, expeditions, and pirate strikes do not write a rival row.
 */
export function recordPvpRivals(
  universe: UniverseState,
  report: CombatReport,
  attackerIds: readonly string[],
): void {
  if (!isHumanCommander(universe, report.defenderPlayerId)) return;
  const defender = universe.players[report.defenderPlayerId];
  if (!defender) return;
  const humans = attackerIds.filter(
    (id) => isHumanCommander(universe, id) && id !== defender.id,
  );
  if (humans.length === 0) return;
  const attackerWon = report.outcome === "attacker_win";
  const defenderWon = report.outcome === "defender_win";
  const loot = attackerWon ? report.loot ?? ZERO : ZERO;
  const coords = coordsOf(report);
  humans.forEach((id, index) => {
    const attacker = universe.players[id];
    if (!attacker) return;
    const share = splitLoot(loot, humans.length, index);
    upsertRival(attacker, defender, {
      at: report.at,
      coords,
      win: attackerWon,
      loss: defenderWon,
      lootTaken: share,
      lootLost: ZERO,
      theyAttackedLast: false,
    });
    upsertRival(defender, attacker, {
      at: report.at,
      coords,
      win: defenderWon,
      loss: attackerWon,
      lootTaken: ZERO,
      lootLost: share,
      theyAttackedLast: true,
    });
  });
}

/** Newest-first copy, capped. A missing ledger is an empty list. */
export function rivalLedgerView(player: PlayerState): RivalLedgerEntry[] {
  return [...(player.rivals ?? [])]
    .filter((row) => row && typeof row.playerId === "string" && row.playerId)
    .sort((a, b) => b.lastAt - a.lastAt || a.playerId.localeCompare(b.playerId))
    .slice(0, RIVALS_CAP)
    .map((row) => ({
      playerId: row.playerId,
      name: row.name,
      wins: whole(row.wins),
      losses: whole(row.losses),
      lootTaken: {
        metal: whole(row.lootTaken?.metal),
        crystal: whole(row.lootTaken?.crystal),
        deuterium: whole(row.lootTaken?.deuterium),
      },
      lootLost: {
        metal: whole(row.lootLost?.metal),
        crystal: whole(row.lootLost?.crystal),
        deuterium: whole(row.lootLost?.deuterium),
      },
      lastAt: row.lastAt,
      lastCoords: { ...row.lastCoords },
      theyAttackedLast: row.theyAttackedLast === true,
    }));
}
