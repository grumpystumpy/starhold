import {
  SHIP_ORDER,
  SHIPS,
  expeditionLogbookOf,
  type ExpeditionKind,
  type ExpeditionLogbook,
  type FleetShips,
  type PlayerView,
  type Resources,
} from "@starhold/game";
import { fmt } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";

/** Display order for outcome kinds. Every `ExpeditionKind` is listed. */
export const EXPEDITION_KIND_ORDER: readonly ExpeditionKind[] = [
  "resources",
  "ships",
  "starshards",
  "salvageModule",
  "pirates",
  "blackHole",
  "nothing",
  "miniPlanet",
  "newPirateBase",
  "newAlienBase",
];

export interface ExpeditionKindCounts {
  resources: number;
  ships: number;
  starshards: number;
  salvageModule: number;
  pirates: number;
  blackHole: number;
  nothing: number;
  miniPlanet: number;
  newPirateBase: number;
  newAlienBase: number;
}

export interface ExpeditionRecentTotals {
  reportCount: number;
  kinds: ExpeditionKindCounts;
  cargo: Resources;
  ships: Partial<FleetShips>;
  starshards: number;
}

export interface ExpeditionSummary {
  empty: boolean;
  expeditionsRun: number;
  lifetime: ExpeditionLogbook;
  recent: ExpeditionRecentTotals;
}

export function expeditionKindLabel(kind: ExpeditionKind): string {
  switch (kind) {
    case "resources":
      return "Resources";
    case "ships":
      return "Ships";
    case "nothing":
      return "Nothing";
    case "pirates":
      return "Ambush";
    case "starshards":
      return "Starshards";
    case "miniPlanet":
      return "Mini planet";
    case "blackHole":
      return "Black hole";
    case "newPirateBase":
      return "Pirate base";
    case "newAlienBase":
      return "Alien base";
    case "salvageModule":
      return "Salvage module";
    default: {
      const unexpected: never = kind;
      return unexpected;
    }
  }
}

function emptyKindCounts(): ExpeditionKindCounts {
  return {
    resources: 0,
    ships: 0,
    starshards: 0,
    salvageModule: 0,
    pirates: 0,
    blackHole: 0,
    nothing: 0,
    miniPlanet: 0,
    newPirateBase: 0,
    newAlienBase: 0,
  };
}

function addCargo(into: Resources, cargo: Resources | null | undefined): void {
  into.metal += Math.max(0, Math.floor(cargo?.metal ?? 0));
  into.crystal += Math.max(0, Math.floor(cargo?.crystal ?? 0));
  into.deuterium += Math.max(0, Math.floor(cargo?.deuterium ?? 0));
}

function addShipsGained(into: Partial<FleetShips>, delta: Partial<FleetShips> | null | undefined): void {
  if (!delta) return;
  for (const id of SHIP_ORDER) {
    const gained = Math.floor(delta[id] ?? 0);
    if (gained > 0) into[id] = (into[id] ?? 0) + gained;
  }
}

function countKind(kinds: ExpeditionKindCounts, kind: ExpeditionKind): void {
  switch (kind) {
    case "resources":
    case "ships":
    case "nothing":
    case "pirates":
    case "starshards":
    case "miniPlanet":
    case "blackHole":
    case "newPirateBase":
    case "newAlienBase":
    case "salvageModule":
      kinds[kind] += 1;
      return;
    default: {
      const unexpected: never = kind;
      return unexpected;
    }
  }
}

/** Lifetime logbook plus a breakdown of the reports already on the view. */
export function summarizeExpeditions(view: PlayerView): ExpeditionSummary {
  const lifetime = expeditionLogbookOf(view.player);
  const reports = view.expeditionReports ?? [];
  const kinds = emptyKindCounts();
  const cargo: Resources = { metal: 0, crystal: 0, deuterium: 0 };
  const ships: Partial<FleetShips> = {};
  let starshards = 0;
  for (const report of reports) {
    countKind(kinds, report.kind);
    addCargo(cargo, report.cargoGained);
    addShipsGained(ships, report.shipsDelta);
    starshards += Math.max(0, Math.floor(report.starshardsGained ?? 0));
  }
  const expeditionsRun = lifetime.total > 0 ? lifetime.total : reports.length;
  return {
    empty: expeditionsRun === 0 && reports.length === 0,
    expeditionsRun,
    lifetime,
    recent: {
      reportCount: reports.length,
      kinds,
      cargo,
      ships,
      starshards,
    },
  };
}

function recentLabel(count: number): string {
  return count === 1 ? "From 1 recent report" : `From ${fmt(count)} recent reports`;
}

function shipGainLine(ships: Partial<FleetShips>): string {
  const parts = SHIP_ORDER.filter((id) => (ships[id] ?? 0) > 0).map(
    (id) => `${fmt(ships[id] ?? 0)}× ${SHIPS[id].name}`,
  );
  return parts.join(", ");
}

function lifetimeListHtml(summary: ExpeditionSummary): string {
  const book = summary.lifetime;
  return `<ul class="expedition-summary-list" data-testid="expedition-summary-lifetime">
      <li data-testid="expedition-summary-run">Expeditions run ${fmt(summary.expeditionsRun)}</li>
      <li data-testid="expedition-summary-life-resources">Resources found ${fmt(book.resourcesFound)}</li>
      <li data-testid="expedition-summary-life-ships">Ships found ${fmt(book.shipsFound)}</li>
      <li data-testid="expedition-summary-life-modules">Salvage modules ${fmt(book.modulesFound)}</li>
      <li data-testid="expedition-summary-life-ambushes">Ambushes ${fmt(book.ambushes)}</li>
      <li data-testid="expedition-summary-life-black-holes">Black holes ${fmt(book.blackHoles)}</li>
      <li data-testid="expedition-summary-life-best-haul">Best haul ${fmt(book.bestHaul)}</li>
    </ul>`;
}

function recentKindsHtml(recent: ExpeditionRecentTotals): string {
  const items = EXPEDITION_KIND_ORDER.filter((kind) => recent.kinds[kind] > 0)
    .map((kind) => {
      const count = recent.kinds[kind];
      return `<li data-testid="expedition-summary-kind-${escapeAttr(kind)}">${escapeHtml(expeditionKindLabel(kind))} ${fmt(count)}</li>`;
    })
    .join("");
  const list = items || `<li data-testid="expedition-summary-kind-none">No finds in these reports</li>`;
  return `<p class="meta" data-testid="expedition-summary-recent-label">${escapeHtml(recentLabel(recent.reportCount))} · finds by kind</p>
    <ul class="expedition-summary-kinds">${list}</ul>`;
}

function recentTotalsHtml(recent: ExpeditionRecentTotals): string {
  const ships = shipGainLine(recent.ships) || "None";
  return `<p class="meta" data-testid="expedition-summary-gained-label">${escapeHtml(recentLabel(recent.reportCount))} · totals gained</p>
    <ul class="expedition-summary-list" data-testid="expedition-summary-gained">
      <li data-testid="expedition-summary-metal">Metal ${fmt(recent.cargo.metal)}</li>
      <li data-testid="expedition-summary-crystal">Crystal ${fmt(recent.cargo.crystal)}</li>
      <li data-testid="expedition-summary-deuterium">Deuterium ${fmt(recent.cargo.deuterium)}</li>
      <li data-testid="expedition-summary-starshards">Starshards ${fmt(recent.starshards)}</li>
      <li data-testid="expedition-summary-ships">${escapeHtml(ships)}</li>
    </ul>`;
}

/**
 * Summary card for Messages → Expeditions.
 * Lifetime numbers come from `player.expeditionLogbook`. Kind counts and
 * cargo splits come from `view.expeditionReports` (newest 12 on a read).
 */
export function expeditionSummaryHtml(view: PlayerView): string {
  const summary = summarizeExpeditions(view);
  if (summary.empty) {
    return `<section class="expedition-summary" data-testid="expedition-summary">
      <h3 class="expedition-summary-title">Expedition summary</h3>
      <p class="hint" data-testid="expedition-summary-empty">No expeditions yet. Send a fleet into deep space and the finds will tally here.</p>
    </section>`;
  }
  const recent =
    summary.recent.reportCount > 0
      ? `${recentKindsHtml(summary.recent)}${recentTotalsHtml(summary.recent)}`
      : `<p class="hint" data-testid="expedition-summary-recent-missing">Recent reports are not on this view. Lifetime totals still stand.</p>`;
  return `<section class="expedition-summary" data-testid="expedition-summary">
    <h3 class="expedition-summary-title">Expedition summary</h3>
    <p class="meta">Lifetime</p>
    ${lifetimeListHtml(summary)}
    ${recent}
  </section>`;
}
