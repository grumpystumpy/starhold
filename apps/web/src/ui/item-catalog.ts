import {
  ANOMALY_FORGE_SHIP_TIME_PER,
  ECHO_VAULT_STORAGE_PER,
  ENERGY_TECH_ENERGY_PER_LEVEL,
  RIFT_SIPHON_MINE_PER,
  mineOutputPerHour,
  solarEnergy,
  storageCap,
  maxColonies,
  maxExpeditions,
  type BuildingId,
  type ResearchId,
  type Resources,
} from "@starhold/game";
import { RESOURCE_ART } from "./assets";
import { fmt } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";

export type CatalogKind = "building" | "ship" | "defense" | "research";
export type PlateState = "affordable" | "locked" | "dimmed";

export interface ResearchGroup {
  id: "basic" | "drives" | "advanced" | "combat";
  label: "Basic" | "Drives" | "Advanced" | "Combat";
  ids: ResearchId[];
}

/** Tile-grid sections. Every research id appears once. */
export const RESEARCH_GROUPS: readonly ResearchGroup[] = [
  {
    id: "basic",
    label: "Basic",
    ids: [
      "energyTech",
      "computerTech",
      "espionageTech",
      "metallurgistTech",
      "crystalizerTech",
      "deutSynthesisTech",
    ],
  },
  {
    id: "drives",
    label: "Drives",
    ids: ["combustionDrive", "cargoHoldTech", "fleetSpeedTech"],
  },
  {
    id: "advanced",
    label: "Advanced",
    ids: ["astrophysics", "queueLogistics", "swarmHold", "gravityWell", "researchNetwork"],
  },
  {
    id: "combat",
    label: "Combat",
    ids: ["weaponsTech", "armourTech", "shieldingTech"],
  },
];

export function horizonBiome(tempK: number): string {
  if (!Number.isFinite(tempK)) return "unknown";
  if (tempK >= 300) return "scorched";
  if (tempK >= 260) return "warm";
  if (tempK >= 230) return "temperate";
  if (tempK >= 200) return "cool";
  return "frozen";
}

export interface PrereqRow {
  label: string;
  met: boolean;
}

export function prereqList(kind: CatalogKind, id: string, rows: PrereqRow[]): string {
  if (rows.length === 0) return "";
  const items = rows
    .map(
      (row) =>
        `<li class="${row.met ? "is-met" : "is-unmet"}" data-prereq="${row.met ? "met" : "unmet"}">${escapeHtml(row.label)}</li>`,
    )
    .join("");
  return `<ul class="item-prereqs" data-testid="item-prereqs-${kind}-${id}">${items}</ul>`;
}

export function outputDelta(kind: CatalogKind, id: string, text: string | null): string {
  if (!text) return "";
  return `<p class="item-delta" data-testid="item-delta-${kind}-${id}">${escapeHtml(text)}</p>`;
}

export function flavorLine(kind: CatalogKind, id: string, text: string): string {
  return `<div class="item-flavor" data-testid="item-flavor-${kind}-${id}"><em>${escapeHtml(text)}</em></div>`;
}

export function costIconHtml(cost: Resources): string {
  const bits: string[] = [];
  if (cost.metal) {
    bits.push(`<img class="item-cost-icon" src="${RESOURCE_ART.metal}" alt="" width="16" height="16" />`);
  }
  if (cost.crystal) {
    bits.push(`<img class="item-cost-icon" src="${RESOURCE_ART.crystal}" alt="" width="16" height="16" />`);
  }
  if (cost.deuterium) {
    bits.push(
      `<img class="item-cost-icon" src="${RESOURCE_ART.deuterium}" alt="" width="16" height="16" />`,
    );
  }
  if (bits.length === 0) return "";
  return `<span class="item-cost-icons">${bits.join("")}</span>`;
}

export function plateFace(opts: {
  kind: CatalogKind;
  id: string;
  artHtml: string;
  badgeHtml: string;
  selected: boolean;
  label: string;
  state?: PlateState;
}): string {
  const key = `${opts.kind}:${opts.id}`;
  const state = opts.state ?? "affordable";
  const chip =
    state === "locked"
      ? `<span class="item-state-chip" data-testid="item-state-${escapeAttr(opts.kind)}-${escapeAttr(opts.id)}">Locked</span>`
      : state === "dimmed"
        ? `<span class="item-state-chip" data-testid="item-state-${escapeAttr(opts.kind)}-${escapeAttr(opts.id)}">Need resources</span>`
        : "";
  return `<div class="item-plate-face" role="button" tabindex="0" data-select-item="${escapeAttr(key)}" aria-pressed="${opts.selected ? "true" : "false"}" aria-label="${escapeAttr(opts.label)}"><div class="item-plate-art">${opts.artHtml}</div><span class="item-tile-name" data-testid="item-tile-name-${escapeAttr(opts.kind)}-${escapeAttr(opts.id)}">${escapeHtml(opts.label)}</span>${chip}${opts.badgeHtml}</div>`;
}

export function plateDetail(kind: CatalogKind, id: string, art: string, body: string): string {
  return `<div class="item-detail" data-testid="item-detail-${kind}-${id}"><img class="item-hero" src="${escapeAttr(art)}" alt="" width="96" height="96" />${body}</div>`;
}

export function actionLabel(label: string, kind: CatalogKind, id: string, affordable: boolean): string {
  const plus = affordable
    ? `<span class="item-plus" data-testid="item-plus-${kind}-${id}">+</span>`
    : "";
  return `<span class="item-action-label">${label}</span>${plus}`;
}

function percentPoints(level: number, perLevel: number): string {
  const points = Math.round(level * perLevel * 1000) / 10;
  return Number.isInteger(points) ? `${points}%` : `${points.toFixed(1)}%`;
}

/** Next-level output for techs that change production, speed, or capacity. */
export function researchOutputDelta(id: ResearchId, level: number): string | null {
  const now = Math.max(0, Math.floor(level));
  const next = now + 1;
  switch (id) {
    case "energyTech":
      return `Energy output +${percentPoints(now, ENERGY_TECH_ENERGY_PER_LEVEL)} → +${percentPoints(next, ENERGY_TECH_ENERGY_PER_LEVEL)}`;
    case "combustionDrive":
      return `Cruise speed +${percentPoints(now, 0.1)} → +${percentPoints(next, 0.1)}`;
    case "weaponsTech":
      return `Attack +${percentPoints(now, 0.08)} → +${percentPoints(next, 0.08)}`;
    case "armourTech":
      return `Hull integrity +${percentPoints(now, 0.08)} → +${percentPoints(next, 0.08)}`;
    case "shieldingTech":
      return `Shields +${percentPoints(now, 0.08)} → +${percentPoints(next, 0.08)}`;
    case "espionageTech":
      return null;
    case "astrophysics":
      return `Worlds ${fmt(maxColonies(now))} → ${fmt(maxColonies(next))} (1 per 3 Stellar Cartography levels; mini planets do not count). Expeditions ${fmt(maxExpeditions(now))} → ${fmt(maxExpeditions(next))}`;
    case "computerTech":
      return `Extra fleet missions ${fmt(now)} → ${fmt(next)}`;
    case "queueLogistics":
      return null;
    case "swarmHold":
      return `Mothership capacity +${percentPoints(now, 0.15)} → +${percentPoints(next, 0.15)}`;
    case "gravityWell":
      return null;
    case "metallurgistTech":
      return `Metal output +${percentPoints(now, 0.05)} → +${percentPoints(next, 0.05)}`;
    case "crystalizerTech":
      return `Crystal output +${percentPoints(now, 0.05)} → +${percentPoints(next, 0.05)}`;
    case "deutSynthesisTech":
      return `Deuterium output +${percentPoints(now, 0.05)} → +${percentPoints(next, 0.05)}`;
    case "cargoHoldTech":
      return `Cargo capacity +${percentPoints(now, 0.05)} → +${percentPoints(next, 0.05)}`;
    case "fleetSpeedTech":
      return `Fleet speed +${percentPoints(now, 0.02)} → +${percentPoints(next, 0.02)}`;
    case "researchNetwork":
      return `Linked labs ${fmt(now + 1)} → ${fmt(next + 1)}`;
    default: {
      const unexpected: never = id;
      return unexpected;
    }
  }
}

/** Next-level mine, energy, storage, or special output for a building. */
export function buildingOutputDelta(
  id: BuildingId,
  level: number,
  produces: string | undefined,
  energyUsePerLevel: number | undefined,
): string | null {
  const now = Math.max(0, Math.floor(level));
  const next = now + 1;
  const parts: string[] = [];
  if (produces === "metal" || produces === "crystal" || produces === "deuterium") {
    const name = produces === "metal" ? "Metal" : produces === "crystal" ? "Crystal" : "Deuterium";
    parts.push(
      `${name} ${fmt(mineOutputPerHour(produces, now))}/h → ${fmt(mineOutputPerHour(produces, next))}/h`,
    );
  }
  if (id === "solarPlant") {
    parts.push(`Energy ${fmt(solarEnergy(now))}/h → ${fmt(solarEnergy(next))}/h`);
  }
  if (id === "metalStorage" || id === "crystalStorage" || id === "deutTank") {
    parts.push(`Capacity ${fmt(storageCap(now))} → ${fmt(storageCap(next))}`);
  }
  if (id === "riftSiphon") {
    const cap = Math.min(5, next);
    parts.push(
      `Mine output +${percentPoints(now, RIFT_SIPHON_MINE_PER)} → +${percentPoints(cap, RIFT_SIPHON_MINE_PER)}`,
    );
  }
  if (id === "echoVault") {
    const cap = Math.min(5, next);
    parts.push(
      `Storage +${percentPoints(now, ECHO_VAULT_STORAGE_PER)} → +${percentPoints(cap, ECHO_VAULT_STORAGE_PER)}`,
    );
  }
  if (id === "anomalyForge") {
    const cap = Math.min(5, next);
    parts.push(
      `Ship build time −${percentPoints(now, ANOMALY_FORGE_SHIP_TIME_PER)} → −${percentPoints(cap, ANOMALY_FORGE_SHIP_TIME_PER)}`,
    );
  }
  if (energyUsePerLevel) {
    parts.push(
      `Energy use ${fmt(energyUsePerLevel * now)} → ${fmt(energyUsePerLevel * next)}`,
    );
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}
