import type { CombatReport } from "@starhold/game";
import { DEFENSE_ART, RESOURCE_ART, SHIP_ART } from "./assets";
import {
  battleSideStep,
  battleSteps,
  combatPlaceLabel,
  combatTechLine,
  combatUnitsLost,
  recoveryVesselsNeeded,
  resolveBattleStep,
  resourceTotal,
  type BattleSideStep,
  type BattleUnitRow,
} from "./combat-report-view";
import { battleReplayRound } from "./render-fleets-panels";
import { commanderNameButton } from "./commander-dossier";
import { fmt, fmtCoordsLink } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";

function isNpc(playerId: string | undefined): boolean {
  return !playerId || playerId.startsWith("npc_");
}

function sideName(report: CombatReport, side: "attacker" | "defender", testId: string): string {
  const id = side === "attacker" ? report.attackerPlayerId : report.defenderPlayerId;
  const name = (side === "attacker" ? report.attackerName : report.defenderName) ?? "Unknown";
  if (isNpc(id)) return '<span class="combat-npc-name">' + escapeHtml(name) + "</span>";
  return commanderNameButton(id, name, testId);
}

function splitTip(res: { metal?: number; crystal?: number; deuterium?: number } | null | undefined): string {
  return fmt(res?.metal ?? 0) + " metal · " + fmt(res?.crystal ?? 0) + " crystal · " + fmt(res?.deuterium ?? 0) + " deuterium";
}

function sumBag(bag: Partial<Record<string, number>> | null | undefined): number {
  let total = 0;
  for (const n of Object.values(bag ?? {})) total += typeof n === "number" && n > 0 ? n : 0;
  return total;
}

/** Place line: stored planet or base name plus coords; coords alone on older reports. */
export function combatPlaceHtml(report: CombatReport, testId: string): string {
  const name = typeof report.targetPlanetName === "string" ? report.targetPlanetName.trim() : "";
  return (
    '<p class="meta combat-place" data-testid="' + escapeAttr(testId) + '">' +
    (name ? "<strong>" + escapeHtml(name) + "</strong> " : "") +
    fmtCoordsLink(report.targetCoords) +
    "</p>"
  );
}

export function combatRowHtml(
  report: CombatReport,
  resultLabel: "Win" | "Lose" | "Draw",
  resultAttr: string,
): string {
  const id = escapeAttr(report.id);
  const repaired = report.defensesRebuilt ? sumBag(report.defensesRebuilt) : null;
  return (
    '<div class="combat-row" data-testid="combat-row-' + id + '">' +
    '<p class="combat-row-title combat-row-title-' + escapeAttr(resultAttr) + '" data-testid="combat-row-title-' + id + '"><span class="combat-row-result">' + resultLabel + "</span> · " + escapeHtml(combatPlaceLabel(report)) +
    (report.acsGroupId ? ' <span class="combat-row-joint">Joint Strike</span>' : "") +
    "</p>" +
    '<div class="combat-row-sides" data-testid="combat-row-sides-' + id + '">' +
    '<div class="combat-row-side combat-row-attacker" data-testid="combat-row-attacker-' + id + '"><span class="combat-row-role">Attacker</span> ' + sideName(report, "attacker", "combat-row-attacker-name-" + report.id) + " · " + fmt(combatUnitsLost(report, "attacker")) + " lost</div>" +
    '<div class="combat-row-side combat-row-defender" data-testid="combat-row-defender-' + id + '"><span class="combat-row-role">Defender</span> ' + sideName(report, "defender", "combat-row-defender-name-" + report.id) + " · " + fmt(combatUnitsLost(report, "defender")) + " lost</div>" +
    "</div>" +
    '<p class="combat-row-totals">' +
    '<span data-testid="combat-row-loot-' + id + '" title="' + escapeAttr(splitTip(report.loot)) + '">Loot ' + fmt(resourceTotal(report.loot)) + "</span>" +
    '<span data-testid="combat-row-debris-' + id + '" title="' + escapeAttr(splitTip(report.debrisCreated)) + '">Debris field ' + fmt(resourceTotal(report.debrisCreated)) + "</span>" +
    (repaired == null
      ? ""
      : '<span data-testid="combat-row-repaired-' + id + '">Defenses repaired ' + fmt(repaired) + "</span>") +
    "</p>" +
    "</div>"
  );
}

export function combatRowButtonsHtml(report: CombatReport): string {
  const id = escapeAttr(report.id);
  const debrisTotal = (report.debrisCreated?.metal ?? 0) + (report.debrisCreated?.crystal ?? 0);
  const c = report.targetCoords;
  const share = report.shareCode
    ? '<button type="button" class="ghost" data-copy-battle-share="' + id + '" data-testid="combat-row-share-' + id + '">Copy share</button>'
    : "";
  const harvest =
    debrisTotal > 0 && c
      ? '<button type="button" class="ghost" data-combat-harvest="' + c.galaxy + ":" + c.system + ":" + c.slot + '" data-testid="combat-row-harvest-' + id + '">Harvest</button>'
      : "";
  return share + harvest;
}

function resourceBox(
  title: string,
  testId: string,
  res: { metal?: number; crystal?: number; deuterium?: number } | null | undefined,
  extra: string,
  cls: string,
): string {
  const cell = (key: "metal" | "crystal" | "deuterium", label: string) =>
    '<span class="battle-res"><img src="' + RESOURCE_ART[key] + '" alt="" width="18" height="18" /><span class="battle-res-label">' + label + "</span> " + fmt(res?.[key] ?? 0) + "</span>";
  return (
    '<section class="battle-box ' + cls + '" data-testid="' + testId + '"><h4>' + title + '</h4><p class="battle-res-line">' +
    cell("metal", "Metal") + cell("crystal", "Crystal") + cell("deuterium", "Deuterium") +
    '</p><p class="meta">Total ' + fmt(resourceTotal(res)) + "</p>" + extra + "</section>"
  );
}

export function battleBoxesHtml(report: CombatReport): string {
  const needed = recoveryVesselsNeeded(report.debrisCreated);
  const debrisExtra = '<p class="meta" data-testid="battle-recyclers-needed">Recovery Vessels needed: ' + fmt(needed) + "</p>";
  return (
    '<div class="battle-boxes" data-testid="battle-boxes">' +
    resourceBox("Total loot", "battle-loot-box", report.loot, "", "battle-loot-box") +
    resourceBox("Debris", "battle-debris-box", report.debrisCreated, debrisExtra, "battle-debris-box") +
    "</div>"
  );
}

function unitRowHtml(row: BattleUnitRow): string {
  const art =
    row.kind === "ship"
      ? SHIP_ART[row.id as keyof typeof SHIP_ART]
      : DEFENSE_ART[row.id as keyof typeof DEFENSE_ART];
  return (
    '<li class="battle-unit" data-unit="' + escapeAttr(row.id) + '">' +
    (art ? '<img src="' + art + '" alt="" width="22" height="22" />' : "") +
    '<span class="battle-unit-name">' + escapeHtml(row.name) + '</span><span class="battle-unit-count">' + fmt(row.count) + "</span>" +
    (row.lost > 0
      ? '<span class="battle-unit-lost">-' + fmt(row.lost) + "</span>"
      : '<span class="battle-unit-lost is-zero"></span>') +
    "</li>"
  );
}

function techHtml(report: CombatReport, side: "attacker" | "defender"): string {
  const tech = combatTechLine(report, side);
  if (!tech) return "";
  const pct = (level: number) => "+" + fmt(level * 8) + "%";
  return (
    '<p class="meta battle-tech" data-testid="battle-tech-' + side + '">Weapons ' + fmt(tech.weapons) + " (" + pct(tech.weapons) + ") · Armor " + fmt(tech.armour) + " (" + pct(tech.armour) + ") · Shields " + fmt(tech.shielding) + " (" + pct(tech.shielding) + ")</p>"
  );
}

type Step = ReturnType<typeof resolveBattleStep>;

function panelHtml(report: CombatReport, side: "attacker" | "defender", step: Step): string {
  const data: BattleSideStep = battleSideStep(report, side, step);
  const label = side === "attacker" ? "Attacker" : "Defender";
  const ships = data.ships.length
    ? '<p class="battle-group-label">Ships</p><ul class="battle-units">' + data.ships.map(unitRowHtml).join("") + "</ul>"
    : '<p class="battle-group-label">Ships</p><p class="meta">None</p>';
  const defenses =
    side === "defender" && data.defenses.length
      ? '<p class="battle-group-label">Defenses</p><ul class="battle-units">' + data.defenses.map(unitRowHtml).join("") + "</ul>"
      : "";
  return (
    '<section class="battle-panel battle-panel-' + side + '" data-testid="battle-panel-' + side + '"><h4>' + label + ": " + sideName(report, side, "battle-panel-name-" + side + "-" + report.id) + "</h4>" +
    techHtml(report, side) + ships + defenses +
    '<p class="meta">Units: ' + fmt(data.unitsAtStep) + " · Fleet value " + fmt(data.fleetValue) + "</p></section>"
  );
}

function stepLabel(step: Step): string {
  if (step.kind === "start") return "Start";
  if (step.kind === "result") return "Result";
  return "Round " + fmt(step.round);
}

/** Side-by-side attacker/defender panels for the selected Start / round / Result step. */
export function battlePanelsHtml(report: CombatReport): string {
  if (!battleSteps(report).length) return "";
  const step = resolveBattleStep(report, battleReplayRound(report.id));
  const attacker = battleSideStep(report, "attacker", step);
  const defender = battleSideStep(report, "defender", step);
  return (
    '<div class="battle-step-view" data-testid="battle-step-view" data-battle-step="' + step.kind + '">' +
    '<p class="meta battle-step-value" data-testid="battle-step-value">' + escapeHtml(stepLabel(step)) + " · fleet value attacker " + fmt(attacker.fleetValue) + ", defender " + fmt(defender.fleetValue) + "</p>" +
    '<div class="battle-panels">' + panelHtml(report, "attacker", step) + panelHtml(report, "defender", step) + "</div>" +
    "</div>"
  );
}

export function battleFooterHtml(report: CombatReport, viewerLabel: string): string {
  const winner =
    report.outcome === "draw"
      ? "Neither side won"
      : report.outcome === "attacker_win"
        ? (report.attackerName ?? "Attacker") + " won"
        : (report.defenderName ?? "Defender") + " won";
  const rounds = report.roundLog?.length ?? report.rounds ?? 0;
  return (
    '<footer class="battle-footer" data-testid="battle-footer"><p><strong>' + escapeHtml(winner) + "</strong> · You: " + escapeHtml(viewerLabel) + '</p><p class="meta">Units lost: attacker ' + fmt(combatUnitsLost(report, "attacker")) + ", defender " + fmt(combatUnitsLost(report, "defender")) + " · " + fmt(rounds) + " round" + (rounds === 1 ? "" : "s") + "</p></footer>"
  );
}
