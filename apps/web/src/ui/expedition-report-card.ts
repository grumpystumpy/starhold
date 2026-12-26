import { RESOURCE_ART, SHIP_ART } from "./assets";
import { expeditionCardModel, type ExpeditionCardModel, type ExpeditionCardOutcome } from "./expedition-report-view";
import { fmt, fmtCoordsLink } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";
import type { ExpeditionReport } from "@starhold/game";

/**
 * CB-91b expedition card markup: header with the coordinates link, time on the
 * right, one outcome line, then only what was found.
 */

const ICON_PATHS: Record<ExpeditionCardOutcome, string> = {
  resources: '<path d="M4 15l5-8 4 5 3-4 4 7z"></path><circle cx="16" cy="6" r="1.6"></circle>',
  ships: '<path d="M12 3l7 5v8l-7 5-7-5V8z"></path><circle cx="12" cy="12" r="2.4"></circle>',
  starshards: '<path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"></path>',
  salvageModule: '<rect x="5" y="5" width="14" height="14" rx="3"></rect><path d="M9 12h6M12 9v6"></path>',
  ambush: '<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"></path><path d="M9 9l6 6M15 9l-6 6"></path>',
  rivalEncounter: '<path d="M4 7h10l-3-3M20 17H10l3 3"></path>',
  blackHole: '<circle cx="12" cy="12" r="3.2"></circle><ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(-25 12 12)"></ellipse>',
  nothing: '<path d="M3 12h3l2-4 3 8 3-6 2 2h5"></path>',
  miniPlanet: '<circle cx="12" cy="12" r="5"></circle><ellipse cx="12" cy="12" rx="10" ry="2.6" transform="rotate(-18 12 12)"></ellipse>',
  newPirateBase: '<path d="M5 20V5l7 3 7-3v9l-7 3-7-3"></path><circle cx="12" cy="10" r="1.4"></circle>',
  newAlienBase: '<path d="M12 3c4 3 6 6 6 9a6 6 0 0 1-12 0c0-3 2-6 6-9z"></path><circle cx="12" cy="12" r="2"></circle>',
  derelict: '<path d="M4 14l3-6h10l3 6-3 4H7z"></path><path d="M9 8V5h6v3"></path>',
};

const ICON_COLORS: Record<ExpeditionCardOutcome, string> = {
  resources: "#7dd3fc",
  ships: "#a5b4fc",
  starshards: "#fde68a",
  salvageModule: "#86efac",
  ambush: "#fca5a5",
  rivalEncounter: "#fdba74",
  blackHole: "#c4b5fd",
  nothing: "#94a3b8",
  miniPlanet: "#67e8f9",
  newPirateBase: "#f9a8d4",
  newAlienBase: "#bef264",
  derelict: "#fcd34d",
};

export function expeditionOutcomeIconSvg(outcome: ExpeditionCardOutcome, testId: string): string {
  return (
    '<svg class="expedition-outcome-icon expedition-outcome-' + outcome + '" data-testid="' + escapeAttr(testId) +
    '" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="' + ICON_COLORS[outcome] +
    '" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + ICON_PATHS[outcome] + "</svg>"
  );
}

const RESULT_TEXT = { win: "Victory", loss: "Defeat", draw: "Draw" } as const;
const FOE_TEXT = { pirates: "Pirate ambush", aliens: "Alien ambush", rival: "Rival expedition battle" } as const;

function resourceLine(key: "metal" | "crystal" | "deuterium", label: string, amount: number): string {
  return (
    '<div class="expedition-found-line"><img src="' + RESOURCE_ART[key] + '" alt="" width="20" height="20" />' +
    '<span class="expedition-found-name">' + label + '</span> <span class="expedition-found-amount">' + fmt(amount) + "</span></div>"
  );
}

export function expeditionCardBodyHtml(model: ExpeditionCardModel, place: "card" | "window"): string {
  const id = escapeAttr(model.id);
  const suffix = place === "window" ? "-window" : "";
  const parts: string[] = [];
  parts.push(
    '<p class="expedition-outcome" data-outcome="' + model.outcome + '">' +
      expeditionOutcomeIconSvg(model.outcome, "expedition-outcome-icon-" + id + suffix) +
      '<strong class="expedition-outcome-label">' + escapeHtml(model.label) + "</strong></p>",
  );
  if (model.story) {
    parts.push(
      '<div class="first-expedition-story" data-testid="first-expedition-' + (place === "window" ? "report" : "story") +
        '"><p class="coming-next-kicker">Derelict cache</p><p>' + escapeHtml(model.story) + "</p></div>",
    );
  } else {
    parts.push('<p class="meta expedition-flavor" data-testid="expedition-flavor-' + id + suffix + '">' + escapeHtml(model.flavor) + "</p>");
  }
  if (model.legacyNote) {
    parts.push('<p class="meta expedition-legacy-note">' + escapeHtml(model.legacyNote) + "</p>");
  }

  const found: string[] = [];
  if (model.ambush) {
    const result = model.ambush.result;
    const resultHtml = result
      ? ' · <span class="expedition-ambush-result expedition-ambush-' + result + '">' + RESULT_TEXT[result] + "</span>"
      : "";
    const link = model.ambush.reportId
      ? ' <button type="button" class="ghost expedition-ambush-link" data-open-report="combat:' + escapeAttr(model.ambush.reportId) +
        '" data-testid="expedition-ambush-link-' + id + suffix + '">View combat report</button>'
      : "";
    found.push(
      '<p class="expedition-ambush" data-testid="expedition-ambush-' + id + suffix + '">' + FOE_TEXT[model.ambush.foe] + resultHtml + link + "</p>",
    );
  }
  if (model.resources.length) {
    found.push(
      '<p class="expedition-found-title">Resources recovered:</p><div class="expedition-found-list" data-testid="expedition-resources-' + id + suffix + '">' +
        model.resources.map((r) => resourceLine(r.key, r.label, r.amount)).join("") +
        "</div>",
    );
  }
  if (model.starshards > 0) {
    found.push(
      '<p class="expedition-found-line expedition-starshards" data-testid="expedition-starshards-' + id + suffix +
        '"><span class="expedition-shard-mark" aria-hidden="true">✦</span> Starshards <span class="expedition-found-amount">+' + fmt(model.starshards) + "</span></p>",
    );
  }
  if (model.shipsFound.length) {
    const rows = model.shipsFound
      .map(
        (s) =>
          '<tr><th scope="row"><img src="' + SHIP_ART[s.id] + '" alt="" width="20" height="20" /> ' + escapeHtml(s.name) +
          '</th><td class="expedition-ship-count">' + fmt(s.count) + "</td></tr>",
      )
      .join("");
    const value = (["metal", "crystal", "deuterium"] as const)
      .filter((k) => model.shipValue[k] > 0)
      .map((k) => resourceLine(k, k === "metal" ? "Metal" : k === "crystal" ? "Crystal" : "Deuterium", model.shipValue[k]))
      .join("");
    found.push(
      '<div class="expedition-ships" data-testid="expedition-ships-' + id + suffix + '">' +
        '<div class="expedition-ships-found"><p class="expedition-found-title">Hulls that joined:</p>' +
        '<table class="expedition-ship-table"><tbody>' + rows + "</tbody></table></div>" +
        (value
          ? '<div class="expedition-ships-value" data-testid="expedition-ship-value-' + id + suffix + '"><p class="expedition-found-title">Worth of the joined hulls:</p><div class="expedition-found-list">' + value + "</div></div>"
          : "") +
        "</div>",
    );
  }
  if (model.moduleNote) {
    found.push('<p class="expedition-module" data-testid="expedition-module-' + id + suffix + '">' + escapeHtml(model.moduleNote) + "</p>");
  }
  if (model.discovery) {
    found.push(
      '<p class="expedition-discovery" data-testid="expedition-discovery-' + id + suffix + '">' + escapeHtml(model.discovery.label) + " at " +
        fmtCoordsLink(model.discovery.coords) + "</p>",
    );
  }
  if (model.discoveryNote) found.push('<p class="meta expedition-discovery-note">' + escapeHtml(model.discoveryNote) + "</p>");
  if (model.debris && model.debrisCoords) {
    const names = (["metal", "crystal", "deuterium"] as const)
      .filter((k) => model.debris![k] > 0)
      .map((k) => fmt(model.debris![k]) + " " + k)
      .join(", ");
    found.push(
      '<p class="meta expedition-debris" data-testid="expedition-debris-' + id + suffix + '">Debris: ' + names + " at " +
        fmtCoordsLink(model.debrisCoords) + "</p>",
    );
  }
  parts.push('<div class="expedition-results" data-testid="expedition-results-' + id + suffix + '">' + found.join("") + "</div>");
  return '<div class="expedition-card" data-testid="expedition-row-' + id + suffix + '">' + parts.join("") + "</div>";
}

export function expeditionCardHtml(report: ExpeditionReport, place: "card" | "window" = "card"): string {
  return expeditionCardBodyHtml(expeditionCardModel(report), place);
}

export function expeditionCardTitleHtml(report: ExpeditionReport): string {
  const model = expeditionCardModel(report);
  return "Expedition report" + (model.coords ? " · " + fmtCoordsLink(model.coords) : "");
}

export function expeditionCardCoordsHtml(report: ExpeditionReport): string {
  const model = expeditionCardModel(report);
  return model.coords ? " · " + fmtCoordsLink(model.coords) : "";
}

export function expeditionHarvestHtml(report: ExpeditionReport): string {
  const model = expeditionCardModel(report);
  if (!model.debris || !model.debrisCoords || model.debris.metal + model.debris.crystal <= 0) return "";
  const c = model.debrisCoords;
  return (
    '<button type="button" class="ghost" data-combat-harvest="' + c.galaxy + ":" + c.system + ":" + c.slot +
    '" data-testid="expedition-row-harvest-' + escapeAttr(model.id) + '">Harvest</button>'
  );
}
