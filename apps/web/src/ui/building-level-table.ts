/**
 * Level-by-level building figures. Uses the same formulas as production,
 * storage, energy, upgrade cost, and build time.
 */

import {
  BUILDINGS,
  ENERGY_TECH_ENERGY_PER_LEVEL,
  PRODUCTION_MULT,
  allianceClassBonuses,
  buildingUpgradeCost,
  buildingUpgradeSeconds,
  classBonuses,
  echoVaultStorageMult,
  energyFactor,
  energyProduced,
  isMiniBody,
  levelBonuses,
  mineOutputPerHour,
  playerBoosts,
  productionMultForSlot,
  riftSiphonMineMult,
  scaleResourceCost,
  storageCap,
  veinAnchorMineMult,
  NEWBIE_PRODUCTION_MULT,
  MINI_IRONWATER_DEUT_MULT,
  MINI_RICH_MINE_MULT,
  type BuildingId,
  type PlayerView,
  type Resources,
} from "@starhold/game";
import { fmt, fmtCost, fmtEta } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";

export const LEVEL_TABLE_BACK = 2;
export const LEVEL_TABLE_AHEAD = 10;

const expanded = new Set<string>();

export function isLevelTableExpanded(id: string): boolean {
  return expanded.has(id);
}

export function setLevelTableExpanded(id: string, open: boolean): void {
  if (open) expanded.add(id);
  else expanded.delete(id);
}

export function resetLevelTableForTests(): void {
  expanded.clear();
}

export interface BuildingLevelRow {
  level: number;
  statLabel: string;
  statValue: string;
  cost: Resources | null;
  seconds: number | null;
  current: boolean;
  next: boolean;
}

function mineMults(view: PlayerView): {
  incomeScale: number;
  pos: { metal: number; crystal: number; deuterium: number; energy: number };
  energyMult: number;
  storageMult: number;
} {
  const { planet, player, now } = view;
  const boosts = playerBoosts(player, now);
  const lb = levelBonuses(player.level ?? 1);
  const cls = classBonuses(player.playerClass?.classId);
  const ally = allianceClassBonuses(view.alliance?.allianceClass ?? null);
  const newbie =
    view.newbieBonusEndsAt != null && view.newbieBonusEndsAt > now ? NEWBIE_PRODUCTION_MULT : 1;
  const mineOutput = lb.production * boosts.mineOutput * cls.mineOutput * ally.mineOutput * newbie;
  const energyOutput = boosts.energyOutput * cls.energyOutput;
  const energyTech = player.research.energyTech ?? 0;
  const energyMult = energyOutput * (1 + energyTech * ENERGY_TECH_ENERGY_PER_LEVEL);
  const vein = veinAnchorMineMult(planet);
  const rift = riftSiphonMineMult(planet);
  const rich = isMiniBody(planet) ? MINI_RICH_MINE_MULT : 1;
  const speed = view.universe.speed || 1;
  return {
    incomeScale: speed * PRODUCTION_MULT * mineOutput * vein * rift * rich,
    pos: productionMultForSlot(planet.coords.slot),
    energyMult,
    storageMult: boosts.storageCapacity,
  };
}

function withBuildingLevel(view: PlayerView, id: BuildingId, level: number): PlayerView["planet"] {
  return {
    ...view.planet,
    buildings: { ...view.planet.buildings, [id]: level },
  };
}

/** Output, capacity, or energy at `level`, including slot and commander bonuses. */
export function buildingLevelStat(
  view: PlayerView,
  id: BuildingId,
  level: number,
): { label: string; value: string } {
  const def = BUILDINGS[id];
  const n = Math.max(0, Math.floor(level));
  const planet = withBuildingLevel(view, id, n);
  const mults = mineMults(view);
  if (def.produces === "metal" || def.produces === "crystal" || def.produces === "deuterium") {
    const resource = def.produces;
    const factor = energyFactor(planet, mults.energyMult);
    const techKey =
      resource === "metal"
        ? "metallurgistTech"
        : resource === "crystal"
          ? "crystalizerTech"
          : "deutSynthesisTech";
    const tech = 1 + (view.player.research[techKey] ?? 0) * 0.05;
    const ironwater =
      resource === "deuterium" && isMiniBody(planet) && planet.flags?.miniKind === "ironwater"
        ? MINI_IRONWATER_DEUT_MULT
        : 1;
    const hourly =
      mineOutputPerHour(resource, n) *
      factor *
      mults.incomeScale *
      mults.pos[resource] *
      ironwater *
      tech;
    const name = resource === "metal" ? "Metal" : resource === "crystal" ? "Crystal" : "Deuterium";
    return { label: `${name}/h`, value: fmt(hourly) };
  }
  if (id === "solarPlant") {
    return { label: "Energy/h", value: fmt(energyProduced(planet, mults.energyMult)) };
  }
  if (id === "metalStorage" || id === "crystalStorage" || id === "deutTank") {
    const vault = echoVaultStorageMult(planet);
    const cap = Math.floor(storageCap(n) * vault * Math.max(0, mults.storageMult));
    return { label: "Capacity", value: fmt(cap) };
  }
  if (def.energyUsePerLevel) {
    return { label: "Energy use", value: fmt(def.energyUsePerLevel * n) };
  }
  return { label: "Level", value: fmt(n) };
}

function upgradeSeconds(view: PlayerView, id: BuildingId, fromLevel: number, timeMult: number): number {
  const naniteLevel =
    id === "chronoLathe" ? 0 : Math.max(0, Math.floor(view.planet.buildings.chronoLathe ?? 0));
  const rigLevel =
    id === "chronoLathe" || id === "rigFoundry"
      ? 0
      : Math.max(0, Math.floor(view.planet.buildings.rigFoundry ?? 0));
  const lb = levelBonuses(view.player.level ?? 1);
  const speed = Math.max(0.01, view.universe.speed || 1);
  return Math.max(
    1,
    Math.ceil((buildingUpgradeSeconds(id, fromLevel, naniteLevel, rigLevel) * lb.buildTime * timeMult) / speed),
  );
}

export function buildingLevelRows(
  view: PlayerView,
  id: BuildingId,
  opts: { costMult?: number; timeMult?: number; expanded?: boolean } = {},
): BuildingLevelRow[] {
  const current = Math.max(0, Math.floor(view.planet.buildings[id] ?? 0));
  const def = BUILDINGS[id];
  const maxLevel = typeof def.maxLevel === "number" ? def.maxLevel : current + 40;
  const open = opts.expanded ?? isLevelTableExpanded(id);
  const from = open ? 0 : Math.max(0, current - LEVEL_TABLE_BACK);
  const to = open ? Math.max(current + LEVEL_TABLE_AHEAD, Math.min(maxLevel, current + 20)) : current + LEVEL_TABLE_AHEAD;
  const last = Math.min(maxLevel, Math.max(from, to));
  const costMult = opts.costMult ?? 1;
  const timeMult = opts.timeMult ?? 1;
  const rows: BuildingLevelRow[] = [];
  for (let level = from; level <= last; level++) {
    const stat = buildingLevelStat(view, id, level);
    const cost = level <= 0 ? null : scaleResourceCost(buildingUpgradeCost(id, level - 1), costMult);
    const seconds = level <= 0 ? null : upgradeSeconds(view, id, level - 1, timeMult);
    rows.push({
      level,
      statLabel: stat.label,
      statValue: stat.value,
      cost,
      seconds,
      current: level === current,
      next: level === current + 1,
    });
  }
  return rows;
}

export function buildingLevelTableHtml(
  view: PlayerView,
  id: BuildingId,
  opts: { costMult?: number; timeMult?: number } = {},
): string {
  const open = isLevelTableExpanded(id);
  const rows = buildingLevelRows(view, id, { ...opts, expanded: open });
  const body = rows
    .map((row) => {
      const mark = row.current ? "current" : row.next ? "next" : "";
      const tag = row.current ? "Current" : row.next ? "Next" : "";
      const cost = row.cost ? fmtCost(row.cost) : "—";
      const time = row.seconds != null ? fmtEta(row.seconds) : "—";
      return `<tr data-level="${row.level}"${mark ? ` data-level-mark="${mark}"` : ""}>
        <td>${fmt(row.level)}${tag ? ` <span class="level-mark">${tag}</span>` : ""}</td>
        <td>${escapeHtml(row.statValue)}</td>
        <td>${escapeHtml(cost)}</td>
        <td>${escapeHtml(time)}</td>
      </tr>`;
    })
    .join("");
  const headStat = rows[0]?.statLabel ?? "Output";
  const more = open
    ? ""
    : `<span class="ghost level-table-more" role="button" tabindex="0" data-level-table-more="${escapeAttr(id)}" data-testid="level-table-more-${escapeAttr(id)}">Show more</span>`;
  return `<details class="building-level-table" data-testid="level-table-${escapeAttr(id)}">
    <summary>Level table</summary>
    <div class="building-level-table-wrap" data-testid="level-table-wrap-${escapeAttr(id)}">
      <table>
        <thead><tr><th>Level</th><th>${escapeHtml(headStat)}</th><th>Upgrade cost</th><th>Build time</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    ${more}
  </details>`;
}
