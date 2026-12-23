/**
 * Device-local colony search, sort, and custom order. Not a save field.
 * Controls appear only when the commander owns COLONY_CONTROLS_MIN bodies.
 */

import type { PlayerView } from "@starhold/game";
import { fmtCoords } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";

export const COLONY_CONTROLS_MIN = 4;
export const COLONY_LIST_KEY = "starhold-colony-list";

export type ColonySort = "default" | "name" | "coords" | "newest" | "custom";

export type ColonyListBody = {
  id: string;
  name: string;
  coords: { galaxy: number; system: number; slot: number };
  isActive?: boolean;
  colonizedAt?: number;
};

export interface ColonyListStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface ColonyListPrefs {
  sort: ColonySort;
  order: string[];
}

const SORTS: readonly ColonySort[] = ["default", "name", "coords", "newest", "custom"];

let query = "";
let prefs: ColonyListPrefs | null = null;

function browserStorage(): ColonyListStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function isSort(value: string | null | undefined): value is ColonySort {
  return (
    value === "default" ||
    value === "name" ||
    value === "coords" ||
    value === "newest" ||
    value === "custom"
  );
}

function cleanOrder(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const order: string[] = [];
  for (const id of value) {
    if (typeof id !== "string" || !id || seen.has(id)) continue;
    seen.add(id);
    order.push(id);
  }
  return order;
}

export function readColonyPrefs(
  store: ColonyListStorage | null = browserStorage(),
): ColonyListPrefs {
  if (!store) return { sort: "default", order: [] };
  try {
    const raw = store.getItem(COLONY_LIST_KEY);
    if (!raw) return { sort: "default", order: [] };
    const parsed = JSON.parse(raw) as { sort?: string; order?: unknown };
    return {
      sort: isSort(parsed.sort) ? parsed.sort : "default",
      order: cleanOrder(parsed.order),
    };
  } catch {
    return { sort: "default", order: [] };
  }
}

function writePrefs(
  next: ColonyListPrefs,
  store: ColonyListStorage | null = browserStorage(),
): void {
  prefs = next;
  if (!store) return;
  try {
    store.setItem(COLONY_LIST_KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
}

function ensureLoaded(): ColonyListPrefs {
  if (!prefs) prefs = readColonyPrefs();
  return prefs;
}

export function colonySearchQuery(): string {
  return query;
}

export function setColonySearchQuery(next: string): void {
  query = next;
}

export function colonySortChoice(): ColonySort {
  return ensureLoaded().sort;
}

export function colonyCustomOrder(): string[] {
  return ensureLoaded().order.slice();
}

export function setColonySortChoice(next: ColonySort): void {
  const current = ensureLoaded();
  writePrefs({ sort: isSort(next) ? next : "default", order: current.order });
}

export function setColonyCustomOrder(order: string[]): void {
  const current = ensureLoaded();
  writePrefs({ sort: current.sort, order: cleanOrder(order) });
}

export function resetColonyListForTests(): void {
  query = "";
  prefs = { sort: "default", order: [] };
}

export function colonyControlsVisible(count: number): boolean {
  return count >= COLONY_CONTROLS_MIN;
}

function coordsKey(body: ColonyListBody): string {
  return `${body.coords.galaxy}:${String(body.coords.system).padStart(3, "0")}:${String(body.coords.slot).padStart(2, "0")}`;
}

function compareCoords(a: ColonyListBody, b: ColonyListBody): number {
  return (
    a.coords.galaxy - b.coords.galaxy ||
    a.coords.system - b.coords.system ||
    a.coords.slot - b.coords.slot ||
    a.id.localeCompare(b.id)
  );
}

function matchesQuery(body: ColonyListBody, needle: string): boolean {
  if (!needle) return true;
  const name = body.name.toLowerCase();
  const coords = fmtCoords(body.coords).toLowerCase();
  const compact = `${body.coords.galaxy}:${body.coords.system}:${body.coords.slot}`;
  return (
    name.includes(needle) ||
    coords.includes(needle) ||
    compact.includes(needle) ||
    coordsKey(body).includes(needle)
  );
}

/** Saved ids still owned, then any new colony in the default order. Unknown ids drop out. */
export function applyCustomColonyOrder<T extends ColonyListBody>(
  bodies: readonly T[],
  order: readonly string[],
): T[] {
  const byId = new Map(bodies.map((body) => [body.id, body]));
  const seen = new Set<string>();
  const rows: T[] = [];
  for (const id of order) {
    const body = byId.get(id);
    if (!body || seen.has(id)) continue;
    seen.add(id);
    rows.push(body);
  }
  for (const body of bodies) {
    if (seen.has(body.id)) continue;
    rows.push(body);
  }
  return rows;
}

export function moveColonyInOrder(
  bodies: readonly ColonyListBody[],
  order: readonly string[],
  id: string,
  direction: "up" | "down",
): string[] {
  const current = applyCustomColonyOrder(bodies, order).map((body) => body.id);
  const index = current.indexOf(id);
  if (index < 0) return current;
  const swap = direction === "up" ? index - 1 : index + 1;
  if (swap < 0 || swap >= current.length) return current;
  const next = current.slice();
  const a = next[index]!;
  next[index] = next[swap]!;
  next[swap] = a;
  return next;
}

/** Filter by name or coordinates, then sort. Active colony stays in the list. */
export function filterAndSortColonies<T extends ColonyListBody>(
  bodies: readonly T[],
  opts: { query?: string; sort?: ColonySort; activeId?: string; order?: readonly string[] } = {},
): T[] {
  const needle = (opts.query ?? "").trim().toLowerCase();
  const mode = opts.sort ?? "default";
  const activeId = opts.activeId;
  const matched = bodies.filter(
    (body) => matchesQuery(body, needle) || (activeId != null && body.id === activeId),
  );
  const rows = matched.slice();
  switch (mode) {
    case "default":
      return rows;
    case "name":
      rows.sort((a, b) => a.name.localeCompare(b.name) || compareCoords(a, b));
      return rows;
    case "coords":
      rows.sort(compareCoords);
      return rows;
    case "newest":
      rows.sort((a, b) => {
        const aAt = a.colonizedAt;
        const bAt = b.colonizedAt;
        const aHas = typeof aAt === "number" && Number.isFinite(aAt);
        const bHas = typeof bAt === "number" && Number.isFinite(bAt);
        if (aHas && bHas && aAt !== bAt) return bAt - aAt;
        if (aHas !== bHas) return aHas ? -1 : 1;
        return compareCoords(a, b);
      });
      return rows;
    case "custom":
      return applyCustomColonyOrder(rows, opts.order ?? colonyCustomOrder());
    default: {
      const unexpected: never = mode;
      return unexpected;
    }
  }
}

export function visibleColonies<T extends ColonyListBody>(
  bodies: readonly T[],
  activeId?: string,
): T[] {
  if (!colonyControlsVisible(bodies.length)) return bodies.slice();
  return filterAndSortColonies(bodies, {
    query: colonySearchQuery(),
    sort: colonySortChoice(),
    activeId,
    order: colonyCustomOrder(),
  });
}

export function moveOwnedColony(
  bodies: readonly ColonyListBody[],
  id: string,
  direction: "up" | "down",
): void {
  const next = moveColonyInOrder(bodies, colonyCustomOrder(), id, direction);
  writePrefs({ sort: "custom", order: next });
}

function sortLabel(id: ColonySort): string {
  switch (id) {
    case "default":
      return "Current order";
    case "name":
      return "Name A–Z";
    case "coords":
      return "Coordinates";
    case "newest":
      return "Newest first";
    case "custom":
      return "Custom order";
    default: {
      const unexpected: never = id;
      return unexpected;
    }
  }
}

export function colonyMoveButtonsHtml(id: string, where: "rail" | "phone"): string {
  return `<span class="colony-move" data-testid="colony-move-${where}-${escapeAttr(id)}">
    <button type="button" class="ghost colony-move-btn" data-colony-move="up" data-colony-id="${escapeAttr(id)}" data-testid="colony-move-up-${where}-${escapeAttr(id)}" aria-label="Move colony up">Up</button>
    <button type="button" class="ghost colony-move-btn" data-colony-move="down" data-colony-id="${escapeAttr(id)}" data-testid="colony-move-down-${where}-${escapeAttr(id)}" aria-label="Move colony down">Down</button>
  </span>`;
}

export function colonyControlsHtml(count: number, where: "rail" | "phone"): string {
  if (!colonyControlsVisible(count)) return "";
  const current = colonySortChoice();
  const options = SORTS.map((id) => {
    return `<option value="${id}"${id === current ? " selected" : ""}>${sortLabel(id)}</option>`;
  }).join("");
  const q = escapeAttr(colonySearchQuery());
  return `<div class="colony-list-controls colony-list-controls-${where}" data-testid="colony-list-controls-${where}">
    <label class="colony-search-label">Search
      <input type="search" class="colony-search" data-colony-search data-testid="colony-search-${where}" value="${q}" placeholder="Name or coords" autocomplete="off" />
    </label>
    <label class="colony-sort-label">Sort
      <select class="colony-sort" data-colony-sort data-testid="colony-sort-${where}" aria-label="Sort colonies">${options}</select>
    </label>
  </div>`;
}

export function colonyPhoneListHtml(view: PlayerView, busy: boolean): string {
  if (!colonyControlsVisible(view.ownedPlanets.length)) return "";
  const rows = view.ownedPlanets
    .map((body) => {
      const active = body.isActive || body.id === view.planet.id ? " active" : "";
      return `<li data-colony-phone-id="${escapeAttr(body.id)}">
        <button type="button" class="colony-phone-pick${active}" data-select-planet="${escapeAttr(body.id)}" data-testid="colony-phone-pick-${escapeAttr(body.id)}" ${busy ? "disabled" : ""}>${escapeHtml(body.name)} · ${escapeHtml(fmtCoords(body.coords))}</button>
        ${colonyMoveButtonsHtml(body.id, "phone")}
      </li>`;
    })
    .join("");
  return `<details class="colony-phone-arrange" data-testid="colony-phone-arrange"><summary>Arrange colonies</summary><ul class="colony-phone-list" data-testid="colony-phone-list">${rows}</ul></details>`;
}

function setHidden(
  el: { hidden?: boolean; closest?: (sel: string) => { hidden?: boolean } | null },
  hide: boolean,
): void {
  el.hidden = hide;
  const item = el.closest?.("li");
  if (item) item.hidden = hide;
}

function reorderById(
  parent: { append?: (node: Element) => void },
  nodes: Element[],
  idOf: (node: Element) => string,
  order: Map<string, number>,
): void {
  if (typeof parent.append !== "function") return;
  nodes
    .slice()
    .sort((a, b) => (order.get(idOf(a)) ?? 999) - (order.get(idOf(b)) ?? 999))
    .forEach((node) => parent.append!(node));
}

/** Reorder and hide rail chips / dropdown options without remounting the search box. */
export function applyColonyListToDom(root: ParentNode, view: PlayerView): void {
  const bodies = view.ownedPlanets;
  const activeId = view.planet.id;
  const visible = visibleColonies(bodies, activeId);
  const visibleIds = new Set(visible.map((body) => body.id));
  const order = new Map(visible.map((body, i) => [body.id, i]));
  const showMoves = colonyControlsVisible(bodies.length);

  const list = root.querySelector<HTMLElement>('[data-testid="planet-switch"] .planet-list');
  if (list && typeof list.querySelectorAll === "function") {
    const items = [...list.querySelectorAll<HTMLElement>(":scope > li")];
    for (const item of items) {
      const btn = item.querySelector?.("[data-select-planet]");
      const id = btn?.getAttribute("data-select-planet") ?? "";
      const hide = showMoves && !visibleIds.has(id);
      item.hidden = hide;
      if (btn) setHidden(btn, hide);
    }
    reorderById(
      list,
      items,
      (item) => item.querySelector("[data-select-planet]")?.getAttribute("data-select-planet") ?? "",
      order,
    );
  }

  const phoneList = root.querySelector<HTMLElement>('[data-testid="colony-phone-list"]');
  if (phoneList && typeof phoneList.querySelectorAll === "function") {
    const items = [...phoneList.querySelectorAll<HTMLElement>(":scope > li")];
    for (const item of items) {
      const id = item.getAttribute("data-colony-phone-id") ?? "";
      item.hidden = showMoves && !visibleIds.has(id);
    }
    reorderById(phoneList, items, (item) => item.getAttribute("data-colony-phone-id") ?? "", order);
  }

  const select = root.querySelector<HTMLSelectElement>('[data-testid="planet-dropdown"]');
  if (select && typeof select.querySelectorAll === "function") {
    const options = [...select.querySelectorAll("option")];
    const byId = new Map(options.map((opt) => [opt.value || opt.getAttribute("value") || "", opt]));
    for (const opt of options) {
      const hide = showMoves && !visibleIds.has(opt.value);
      opt.hidden = hide;
      opt.disabled = hide && opt.value !== activeId;
    }
    if (typeof select.append === "function") {
      for (const body of visible) {
        const opt = byId.get(body.id);
        if (opt) select.append(opt);
      }
    }
    if (activeId) select.value = activeId;
  }

  const active = typeof document !== "undefined" ? document.activeElement : null;
  root.querySelectorAll?.<HTMLInputElement>("[data-colony-search]").forEach((input) => {
    if (active === input) return;
    if (input.value !== colonySearchQuery()) input.value = colonySearchQuery();
  });
  root.querySelectorAll?.<HTMLSelectElement>("[data-colony-sort]").forEach((sel) => {
    if (sel.value !== colonySortChoice()) sel.value = colonySortChoice();
  });
}

export function restoreColonyListChrome(root: ParentNode, view: PlayerView | null): void {
  if (!view) return;
  applyColonyListToDom(root, view);
}
