import {
  DEFENSE_ORDER,
  SHIP_ORDER,
  SHIPS,
  DEFENSES,
  type CombatReport,
  type CombatRoundLog,
  type DefenseId,
  type ShipId,
} from "@starhold/game";

/** Step ids stored beside round numbers: 0 is Start, -1 is Result. */
export const BATTLE_STEP_START = 0;
export const BATTLE_STEP_RESULT = -1;

export type BattleStep =
  | { kind: "start" }
  | { kind: "round"; index: number; round: number }
  | { kind: "result" };

type Counts = Partial<Record<string, number>> | null | undefined;

function num(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function sumCounts(counts: Counts): number {
  let total = 0;
  for (const value of Object.values(counts ?? {})) total += num(value);
  return total;
}

/** Recovery Vessels needed to lift a debris field, from the ship catalog cargo. */
export function recoveryVesselsNeeded(debris: Counts | { metal?: number; crystal?: number } | null | undefined): number {
  const bag = (debris ?? {}) as { metal?: number; crystal?: number };
  const total = num(bag.metal) + num(bag.crystal);
  const cargo = SHIPS.recycler.cargo;
  if (total <= 0 || !(cargo > 0)) return 0;
  return Math.ceil(total / cargo);
}

export function resourceTotal(
  res: { metal?: number; crystal?: number; deuterium?: number } | null | undefined,
): number {
  return num(res?.metal) + num(res?.crystal) + num(res?.deuterium);
}

/** Planet or base name when the report stored one, otherwise the coordinates. */
export function combatPlaceLabel(report: Pick<CombatReport, "targetPlanetName" | "targetCoords">): string {
  const name = typeof report.targetPlanetName === "string" ? report.targetPlanetName.trim() : "";
  const c = report.targetCoords;
  const coords = c ? `[${c.galaxy}:${c.system}:${c.slot}]` : "";
  return name ? `${name} ${coords}`.trim() : coords;
}

export function battleSteps(report: Pick<CombatReport, "roundLog">): BattleStep[] {
  const log = report.roundLog ?? [];
  if (!log.length) return [];
  return [
    { kind: "start" },
    ...log.map((round, index) => ({ kind: "round" as const, index, round: round.round })),
    { kind: "result" },
  ];
}

/** Map the stored replay selection to a step. Unknown values fall back to the first round. */
export function resolveBattleStep(report: Pick<CombatReport, "roundLog">, stored: number | null): BattleStep {
  const log = report.roundLog ?? [];
  if (stored === BATTLE_STEP_START) return { kind: "start" };
  if (stored === BATTLE_STEP_RESULT) return { kind: "result" };
  const index = stored == null ? 0 : log.findIndex((round) => round.round === stored);
  const safe = index < 0 ? 0 : index;
  return { kind: "round", index: safe, round: log[safe]?.round ?? 1 };
}

export interface BattleUnitRow {
  id: string;
  name: string;
  kind: "ship" | "defense";
  /** Count at this step. */
  count: number;
  /** Lost during this step (0 on Start). */
  lost: number;
  before: number;
  after: number;
}

export interface BattleSideStep {
  ships: BattleUnitRow[];
  defenses: BattleUnitRow[];
  unitsAtStep: number;
  lostThisStep: number;
  fleetValue: number;
}

function shipCost(id: ShipId): number {
  const cost = SHIPS[id].cost;
  return (cost.metal ?? 0) + (cost.crystal ?? 0) + (cost.deuterium ?? 0);
}

function defenseCost(id: DefenseId): number {
  const cost = DEFENSES[id].cost;
  return (cost.metal ?? 0) + (cost.crystal ?? 0) + (cost.deuterium ?? 0);
}

function lossesUpTo(log: CombatRoundLog[], index: number, side: "attacker" | "defender", group: "ships" | "defenses", id: string): number {
  let total = 0;
  for (let i = 0; i <= index && i < log.length; i++) {
    const losses = side === "attacker" ? log[i]!.attackerLosses : log[i]!.defenderLosses;
    const bag = (group === "ships" ? losses?.ships : losses?.defenses) as Record<string, number | undefined> | undefined;
    total += num(bag?.[id]);
  }
  return total;
}

function stepLoss(log: CombatRoundLog[], step: BattleStep, side: "attacker" | "defender", group: "ships" | "defenses", id: string): number {
  if (step.kind !== "round") return 0;
  const round = log[step.index];
  if (!round) return 0;
  const losses = side === "attacker" ? round.attackerLosses : round.defenderLosses;
  const bag = (group === "ships" ? losses?.ships : losses?.defenses) as Record<string, number | undefined> | undefined;
  return num(bag?.[id]);
}

/**
 * Per-unit rows for one side at one step.
 * Start shows the opening counts. A round shows counts after that round, from the
 * round log. Result shows the stored end counts, so reports whose end counts were
 * adjusted after combat (expedition ambushes) still show what was saved.
 */
export function battleSideStep(report: CombatReport, side: "attacker" | "defender", step: BattleStep): BattleSideStep {
  const log = report.roundLog ?? [];
  const before = (side === "attacker" ? report.attackerBefore : report.defenderBefore) as Counts;
  const after = (side === "attacker" ? report.attackerAfter : report.defenderAfter) as Counts;
  const ships: BattleUnitRow[] = [];
  let fleetValue = 0;
  for (const id of SHIP_ORDER) {
    const start = num(before?.[id]);
    const end = num(after?.[id]);
    if (start <= 0 && end <= 0) continue;
    let count = start;
    let lost = 0;
    if (step.kind === "round") {
      count = Math.max(0, start - lossesUpTo(log, step.index, side, "ships", id));
      lost = stepLoss(log, step, side, "ships", id);
    } else if (step.kind === "result") {
      count = end;
      lost = Math.max(0, start - end);
    }
    ships.push({ id, name: SHIPS[id].name, kind: "ship", count, lost, before: start, after: end });
    fleetValue += count * shipCost(id);
  }

  const defenses: BattleUnitRow[] = [];
  if (side === "defender") {
    const defBefore = report.defensesBefore as Counts;
    const destroyed = report.defensesDestroyed as Counts;
    for (const id of DEFENSE_ORDER) {
      const start = num(defBefore?.[id]);
      if (start <= 0) continue;
      const endLost = destroyed
        ? num(destroyed?.[id])
        : Math.max(0, start - num((report.defensesAfter as Counts)?.[id]));
      let count = start;
      let lost = 0;
      if (step.kind === "round") {
        count = Math.max(0, start - lossesUpTo(log, step.index, side, "defenses", id));
        lost = stepLoss(log, step, side, "defenses", id);
      } else if (step.kind === "result") {
        count = Math.max(0, start - endLost);
        lost = Math.min(start, endLost);
      }
      defenses.push({
        id,
        name: DEFENSES[id].name,
        kind: "defense",
        count,
        lost,
        before: start,
        after: Math.max(0, start - endLost),
      });
      fleetValue += count * defenseCost(id);
    }
  }

  const unitsAtStep =
    ships.reduce((sum, row) => sum + row.count, 0) + defenses.reduce((sum, row) => sum + row.count, 0);
  const lostThisStep =
    ships.reduce((sum, row) => sum + row.lost, 0) + defenses.reduce((sum, row) => sum + row.lost, 0);
  return { ships, defenses, unitsAtStep, lostThisStep, fleetValue };
}

export interface CombatTechLine {
  weapons: number;
  armour: number;
  shielding: number;
}

/** Tech line for one side, or null on older reports that stored no snapshot. */
export function combatTechLine(report: Pick<CombatReport, "techSnapshot">, side: "attacker" | "defender"): CombatTechLine | null {
  const snap = report.techSnapshot?.[side];
  if (!snap) return null;
  return { weapons: num(snap.weapons), armour: num(snap.armour), shielding: num(snap.shielding) };
}

export function combatUnitsLost(report: CombatReport, side: "attacker" | "defender"): number {
  const before = (side === "attacker" ? report.attackerBefore : report.defenderBefore) as Counts;
  const after = (side === "attacker" ? report.attackerAfter : report.defenderAfter) as Counts;
  let lost = 0;
  for (const id of SHIP_ORDER) lost += Math.max(0, num(before?.[id]) - num(after?.[id]));
  if (side === "defender") {
    const defBefore = report.defensesBefore as Counts;
    const destroyed = report.defensesDestroyed as Counts;
    for (const id of DEFENSE_ORDER) {
      lost += destroyed
        ? num(destroyed?.[id])
        : Math.max(0, num(defBefore?.[id]) - num((report.defensesAfter as Counts)?.[id]));
    }
  }
  return lost;
}

export function sideUnitCount(counts: Counts): number {
  return sumCounts(counts);
}
