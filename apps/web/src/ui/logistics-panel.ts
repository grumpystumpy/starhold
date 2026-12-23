import type { LogisticsMode, LogisticsPlan, PlayerView } from "@starhold/game";
import { fmt, fmtCoords, fmtEta } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";

export interface LogisticsDraft {
  mode: LogisticsMode;
  destPlanetId: string;
  sourcePlanetIds: string[];
  sourcePlanetId: string;
  destPlanetIds: string[];
  splitEvenly: boolean;
  amounts: Record<string, { metal: string; crystal: string; deuterium: string }>;
}

const draft: LogisticsDraft = {
  mode: "gather",
  destPlanetId: "",
  sourcePlanetIds: [],
  sourcePlanetId: "",
  destPlanetIds: [],
  splitEvenly: true,
  amounts: {},
};

let preview: LogisticsPlan | null = null;
let previewError: string | null = null;
let resultNote: string | null = null;

export function logisticsDraft(): LogisticsDraft {
  return draft;
}

export function logisticsPreview(): LogisticsPlan | null {
  return preview;
}

export function logisticsPreviewError(): string | null {
  return previewError;
}

export function logisticsResultNote(): string | null {
  return resultNote;
}

export function setLogisticsMode(mode: LogisticsMode): void {
  draft.mode = mode;
  preview = null;
  previewError = null;
  resultNote = null;
}

export function setLogisticsPreview(plan: LogisticsPlan | null, error: string | null = null): void {
  preview = plan;
  previewError = error;
}

export function setLogisticsResultNote(note: string | null): void {
  resultNote = note;
}

export function clearLogisticsPreview(): void {
  preview = null;
  previewError = null;
}

function colonyOptions(view: PlayerView, selected: string): string {
  return (view.ownedPlanets ?? [])
    .map((body) => {
      const sel = body.id === selected ? " selected" : "";
      return `<option value="${escapeAttr(body.id)}"${sel}>${escapeHtml(body.name)} ${fmtCoords(body.coords)}</option>`;
    })
    .join("");
}

function checked(ids: string[], id: string): string {
  return ids.includes(id) ? " checked" : "";
}

function amountValue(planetId: string, key: "metal" | "crystal" | "deuterium"): string {
  return draft.amounts[planetId]?.[key] ?? "";
}

function previewHtml(plan: LogisticsPlan, now: number): string {
  const rows = plan.lines
    .map((line) => {
      const ships = (line.ships.hauler ?? 0) + (line.ships.fastCargo ?? 0) + (line.ships.bulkCargo ?? 0);
      if (line.skipReason) {
        return `<tr data-testid="logistics-line-skip-${escapeAttr(line.originPlanetId)}-${escapeAttr(line.destPlanetId)}">
          <td>${escapeHtml(line.originName)}</td>
          <td>${escapeHtml(line.destName)}</td>
          <td colspan="6">${escapeHtml(line.skipReason)}</td>
        </tr>`;
      }
      const arrive = new Date(line.arrivesAt).toLocaleString();
      return `<tr data-testid="logistics-line-${escapeAttr(line.originPlanetId)}-${escapeAttr(line.destPlanetId)}">
        <td>${escapeHtml(line.originName)}</td>
        <td>${escapeHtml(line.destName)}</td>
        <td>${fmt(ships)}</td>
        <td>${fmt(line.cargo.metal)} / ${fmt(line.cargo.crystal)} / ${fmt(line.cargo.deuterium)}</td>
        <td>${fmtEta(line.flightSeconds)}</td>
        <td>${escapeHtml(arrive)}</td>
        <td>${fmt(line.fuel)}</td>
      </tr>`;
    })
    .join("");
  void now;
  return `<div class="logistics-preview" data-testid="logistics-preview">
    <table class="empire-table">
      <thead><tr>
        <th>Origin</th><th>Destination</th><th>Ships</th><th>Cargo M/C/D</th><th>Flight</th><th>Arrival</th><th>Fuel</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p data-testid="logistics-totals">Flights ${fmt(plan.totals.flights)} · skipped ${fmt(plan.totals.skipped)} · ships ${fmt(plan.totals.ships)} · cargo ${fmt(plan.totals.metal)} metal, ${fmt(plan.totals.crystal)} crystal, ${fmt(plan.totals.deuterium)} deuterium · fuel ${fmt(plan.totals.fuel)}</p>
  </div>`;
}

export function logisticsPanelHtml(view: PlayerView, busy: boolean): string {
  const bodies = view.ownedPlanets ?? [];
  if (bodies.length < 2) {
    return `<section class="panel logistics-panel" data-testid="logistics-panel">
      <h2>Colony logistics</h2>
      <p class="hint">Gather and spread need at least two colonies.</p>
    </section>`;
  }
  if (!draft.destPlanetId) draft.destPlanetId = view.planet.id;
  if (!draft.sourcePlanetId) draft.sourcePlanetId = view.planet.id;

  const gatherSources = bodies
    .map((body) => {
      const disabled = body.id === draft.destPlanetId ? " disabled" : "";
      return `<label class="logistics-check"><input type="checkbox" data-logistics-source="${escapeAttr(body.id)}" data-testid="logistics-source-${escapeAttr(body.id)}"${checked(draft.sourcePlanetIds, body.id)}${disabled}${busy ? " disabled" : ""}> ${escapeHtml(body.name)} ${fmtCoords(body.coords)} · cargo ${fmt(body.cargoShips ?? 0)}</label>`;
    })
    .join("");

  const spreadDests = bodies
    .map((body) => {
      const disabled = body.id === draft.sourcePlanetId ? " disabled" : "";
      const amounts = draft.splitEvenly
        ? ""
        : `<span class="logistics-amounts">
            <input type="number" min="0" inputmode="numeric" data-logistics-amount="${escapeAttr(body.id)}" data-resource="metal" data-testid="logistics-metal-${escapeAttr(body.id)}" value="${escapeAttr(amountValue(body.id, "metal"))}" ${busy ? "disabled" : ""}>
            <input type="number" min="0" inputmode="numeric" data-logistics-amount="${escapeAttr(body.id)}" data-resource="crystal" data-testid="logistics-crystal-${escapeAttr(body.id)}" value="${escapeAttr(amountValue(body.id, "crystal"))}" ${busy ? "disabled" : ""}>
            <input type="number" min="0" inputmode="numeric" data-logistics-amount="${escapeAttr(body.id)}" data-resource="deuterium" data-testid="logistics-deuterium-${escapeAttr(body.id)}" value="${escapeAttr(amountValue(body.id, "deuterium"))}" ${busy ? "disabled" : ""}>
          </span>`;
      return `<label class="logistics-check"><input type="checkbox" data-logistics-dest="${escapeAttr(body.id)}" data-testid="logistics-dest-${escapeAttr(body.id)}"${checked(draft.destPlanetIds, body.id)}${disabled}${busy ? " disabled" : ""}> ${escapeHtml(body.name)} ${fmtCoords(body.coords)}</label>${amounts}`;
    })
    .join("");

  const gatherBlock = `<div data-testid="logistics-gather" ${draft.mode === "gather" ? "" : "hidden"}>
      <label>Destination
        <select data-testid="logistics-gather-dest" data-logistics-gather-dest ${busy ? "disabled" : ""}>${colonyOptions(view, draft.destPlanetId)}</select>
      </label>
      <fieldset><legend>Source colonies</legend>${gatherSources}</fieldset>
    </div>`;

  const spreadBlock = `<div data-testid="logistics-spread" ${draft.mode === "spread" ? "" : "hidden"}>
      <label>Source
        <select data-testid="logistics-spread-source" data-logistics-spread-source ${busy ? "disabled" : ""}>${colonyOptions(view, draft.sourcePlanetId)}</select>
      </label>
      <label class="logistics-check"><input type="checkbox" data-testid="logistics-split-evenly" data-logistics-split ${draft.splitEvenly ? "checked" : ""}${busy ? " disabled" : ""}> Split resources evenly</label>
      <fieldset><legend>Destination colonies</legend>${spreadDests}</fieldset>
    </div>`;

  const previewBlock = preview
    ? previewHtml(preview, view.now)
    : previewError
      ? `<p class="hint" data-testid="logistics-preview-error">${escapeHtml(previewError)}</p>`
      : `<p class="hint">Preview the flights before anything launches.</p>`;

  const canConfirm = Boolean(preview && preview.totals.flights > 0);
  return `<section class="panel logistics-panel" data-testid="logistics-panel">
    <h2>Colony logistics</h2>
    <p class="hint">Move resources between your colonies. Nothing launches until you confirm the preview.</p>
    <div class="logistics-modes">
      <button type="button" data-logistics-mode="gather" data-testid="logistics-mode-gather" aria-pressed="${draft.mode === "gather" ? "true" : "false"}"${busy ? " disabled" : ""}>Gather</button>
      <button type="button" data-logistics-mode="spread" data-testid="logistics-mode-spread" aria-pressed="${draft.mode === "spread" ? "true" : "false"}"${busy ? " disabled" : ""}>Spread</button>
    </div>
    ${gatherBlock}
    ${spreadBlock}
    <p>
      <button type="button" data-testid="logistics-preview-btn" data-logistics-preview ${busy ? "disabled" : ""}>Preview</button>
      <button type="button" data-testid="logistics-confirm-btn" data-logistics-confirm ${!canConfirm || busy ? "disabled" : ""}>Confirm launch</button>
    </p>
    ${previewBlock}
    ${resultNote ? `<p class="hint" data-testid="logistics-result">${escapeHtml(resultNote)}</p>` : ""}
  </section>`;
}

export function readLogisticsForm(root: ParentNode): void {
  if (typeof root.querySelector !== "function") return;
  const gatherDest = root.querySelector<HTMLSelectElement>("[data-logistics-gather-dest]");
  if (gatherDest) draft.destPlanetId = gatherDest.value;
  const spreadSource = root.querySelector<HTMLSelectElement>("[data-logistics-spread-source]");
  if (spreadSource) draft.sourcePlanetId = spreadSource.value;
  const split = root.querySelector<HTMLInputElement>("[data-logistics-split]");
  if (split) draft.splitEvenly = split.checked;
  if (typeof root.querySelectorAll !== "function") return;
  draft.sourcePlanetIds = [...root.querySelectorAll<HTMLInputElement>("[data-logistics-source]:checked")].map(
    (el) => el.getAttribute("data-logistics-source") ?? "",
  ).filter(Boolean);
  draft.destPlanetIds = [...root.querySelectorAll<HTMLInputElement>("[data-logistics-dest]:checked")].map(
    (el) => el.getAttribute("data-logistics-dest") ?? "",
  ).filter(Boolean);
  for (const input of root.querySelectorAll<HTMLInputElement>("[data-logistics-amount]")) {
    const planetId = input.getAttribute("data-logistics-amount") ?? "";
    const resource = input.getAttribute("data-resource");
    if (!planetId || (resource !== "metal" && resource !== "crystal" && resource !== "deuterium")) continue;
    draft.amounts[planetId] ??= { metal: "", crystal: "", deuterium: "" };
    draft.amounts[planetId]![resource] = input.value;
  }
}
