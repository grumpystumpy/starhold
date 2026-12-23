/**
 * Base catalog stats vs current combat/travel stats for a ship or defense.
 */

import {
  ALLIANCE_RESEARCH,
  CARGO_HOLD_BONUS_PER_LEVEL,
  DEFENSES,
  FLEET_SPEED_BONUS_PER_LEVEL,
  NEWBIE_DEFENSE_MULT,
  SHIPS,
  WAR_DEFEAT_RESEARCH_FACTOR,
  allianceClassBonuses,
  classBonuses,
  effectiveCombatResearch,
  playerBoosts,
  type DefenseId,
  type PlayerView,
  type ShipId,
} from "@starhold/game";
import { fmt } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";

export interface UnitStatLine {
  key: string;
  label: string;
  base: number;
  current: number;
}

export interface UnitStatsView {
  rows: UnitStatLine[];
  sources: string[];
}

function researchFactor(level: number | undefined): number {
  return 1 + Math.max(0, level ?? 0) * 0.08;
}

function allianceResearchMult(
  view: PlayerView,
  id: "allianceWeapons" | "allianceShields" | "allianceArmor" | "allianceDrives" | "allianceCargo",
): number {
  const spec = ALLIANCE_RESEARCH[id];
  const row = view.alliance?.researchRows?.find((item) => item.id === id);
  const level = Math.max(0, Math.floor(row?.level ?? 0));
  const until = view.alliance?.warAftermath?.researchPenaltyUntil ?? 0;
  const factor = until > view.now ? WAR_DEFEAT_RESEARCH_FACTOR : 1;
  return 1 + spec.perLevel * level * factor;
}

function newbieDefenseMult(view: PlayerView): number {
  return view.newbieBonusEndsAt != null && view.newbieBonusEndsAt > view.now ? NEWBIE_DEFENSE_MULT : 1;
}

function pushSource(sources: string[], label: string, active: boolean): void {
  if (active) sources.push(label);
}

export function shipStatsView(view: PlayerView, id: ShipId): UnitStatsView {
  const def = SHIPS[id];
  const research = effectiveCombatResearch(view.player);
  const cls = classBonuses(view.player.playerClass?.classId);
  const allyClass = allianceClassBonuses(view.alliance?.allianceClass ?? null);
  const boosts = playerBoosts(view.player, view.now);
  const weapon = allyClass.shipWeapon * allianceResearchMult(view, "allianceWeapons");
  const shieldAlly = allyClass.shipShield * allianceResearchMult(view, "allianceShields");
  const armorAlly = view.alliance?.flight?.shipArmor ?? allianceResearchMult(view, "allianceArmor");
  const cargoAlly = view.alliance?.flight?.cargoMult ?? allianceResearchMult(view, "allianceCargo");
  const speedAlly = view.alliance?.flight?.fleetSpeed ?? allyClass.fleetSpeed * allianceResearchMult(view, "allianceDrives");
  const newbie = newbieDefenseMult(view);
  const w = researchFactor(research?.weaponsTech);
  const s = researchFactor(research?.shieldingTech);
  const a = researchFactor(research?.armourTech);
  const cargoHold =
    (view.player.research.cargoHoldTech ?? 0) <= 0
      ? 1
      : 1 + Math.max(0, view.player.research.cargoHoldTech ?? 0) * CARGO_HOLD_BONUS_PER_LEVEL;
  const cruise =
    (1 + (view.player.research.combustionDrive ?? 0) * 0.1) *
    (1 + Math.max(0, view.player.research.fleetSpeedTech ?? 0) * FLEET_SPEED_BONUS_PER_LEVEL);

  const sources: string[] = [];
  pushSource(sources, `Weapons ${fmt(research?.weaponsTech ?? 0)}`, (research?.weaponsTech ?? 0) > 0);
  pushSource(sources, `Shielding ${fmt(research?.shieldingTech ?? 0)}`, (research?.shieldingTech ?? 0) > 0);
  pushSource(sources, `Armour ${fmt(research?.armourTech ?? 0)}`, (research?.armourTech ?? 0) > 0);
  pushSource(sources, `Class ${cls.name}`, cls.attack !== 1 || cls.fleetSpeed !== 1);
  pushSource(sources, "Alliance", weapon !== 1 || shieldAlly !== 1 || armorAlly !== 1 || cargoAlly !== 1 || speedAlly !== 1);
  pushSource(sources, "Officers and boosts", boosts.shieldBuff !== 1 || boosts.armorBuff !== 1 || boosts.hullBuff !== 1 || boosts.fleetSpeed !== 1);
  pushSource(sources, "Newbie defense", newbie !== 1);
  if (sources.length === 0) sources.push("No combat bonuses");

  const rows: UnitStatLine[] = [
    { key: "attack", label: "Attack", base: def.attack, current: def.attack * w * cls.attack * weapon },
    { key: "shield", label: "Shield", base: def.shield, current: def.shield * s * shieldAlly * boosts.shieldBuff * newbie },
    { key: "armor", label: "Armor", base: def.armor, current: def.armor * a * armorAlly * boosts.armorBuff * newbie },
    { key: "hull", label: "Hull", base: def.hull, current: def.hull * a * armorAlly * boosts.hullBuff * newbie },
  ];
  if (!def.stationary) {
    rows.push({
      key: "cargo",
      label: "Cargo",
      base: def.cargo,
      current: def.cargo * cargoHold * cargoAlly,
    });
    rows.push({
      key: "speed",
      label: "Speed",
      base: def.speed,
      current: def.speed * cruise * cls.fleetSpeed * boosts.fleetSpeed * speedAlly,
    });
  }
  return { rows, sources };
}

export function defenseStatsView(view: PlayerView, id: DefenseId): UnitStatsView {
  const def = DEFENSES[id];
  const research = effectiveCombatResearch(view.player);
  const cls = classBonuses(view.player.playerClass?.classId);
  const allyClass = allianceClassBonuses(view.alliance?.allianceClass ?? null);
  const boosts = playerBoosts(view.player, view.now);
  const defenseStat = allyClass.defenseStat;
  const newbie = newbieDefenseMult(view);
  const w = researchFactor(research?.weaponsTech);
  const s = researchFactor(research?.shieldingTech);
  const a = researchFactor(research?.armourTech);
  const slot = view.planet.coords.slot;
  const slotBonus =
    def.slotAttackBonus && def.slotAttackBonus.slots.includes(slot) ? def.slotAttackBonus.factor : 1;
  const defensePower = boosts.defensePower * cls.defensePower;

  const sources: string[] = [];
  pushSource(sources, `Weapons ${fmt(research?.weaponsTech ?? 0)}`, (research?.weaponsTech ?? 0) > 0);
  pushSource(sources, `Shielding ${fmt(research?.shieldingTech ?? 0)}`, (research?.shieldingTech ?? 0) > 0);
  pushSource(sources, `Armour ${fmt(research?.armourTech ?? 0)}`, (research?.armourTech ?? 0) > 0);
  pushSource(sources, `Class ${cls.name}`, cls.defensePower !== 1);
  pushSource(sources, "Alliance defense", defenseStat !== 1);
  pushSource(sources, "Defense officers", boosts.defensePower !== 1);
  pushSource(sources, "Slot bonus", slotBonus !== 1);
  pushSource(sources, "Newbie defense", newbie !== 1);
  if (sources.length === 0) sources.push("No combat bonuses");

  return {
    rows: [
      { key: "attack", label: "Attack", base: def.attack, current: def.attack * w * slotBonus * defensePower },
      {
        key: "shield",
        label: "Shield",
        base: def.shield,
        current: def.shield * s * defenseStat * newbie,
      },
      {
        key: "armor",
        label: "Armor",
        base: def.armor,
        current: def.armor * a * defenseStat * newbie,
      },
      {
        key: "hull",
        label: "Hull",
        base: def.hull,
        current: def.hull * a * defenseStat * newbie,
      },
    ],
    sources,
  };
}

function statCell(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? fmt(rounded) : String(rounded);
}

export function unitStatsTableHtml(
  kind: "ship" | "defense",
  id: string,
  stats: UnitStatsView,
): string {
  const rows = stats.rows
    .map(
      (row) =>
        `<tr data-stat="${escapeAttr(row.key)}"><th>${escapeHtml(row.label)}</th><td data-stat-base="${escapeAttr(row.key)}">${escapeHtml(statCell(row.base))}</td><td data-stat-current="${escapeAttr(row.key)}">${escapeHtml(statCell(row.current))}</td></tr>`,
    )
    .join("");
  return `<div class="unit-stats" data-testid="unit-stats-${kind}-${escapeAttr(id)}">
    <table>
      <thead><tr><th>Stat</th><th>Base</th><th>Current</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="unit-stats-sources" data-testid="unit-stats-sources-${kind}-${escapeAttr(id)}" title="${escapeAttr(stats.sources.join(" · "))}">${escapeHtml(stats.sources.join(" · "))}</p>
  </div>`;
}
