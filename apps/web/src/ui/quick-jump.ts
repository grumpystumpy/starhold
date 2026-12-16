/**
 * Quick jump: pages, coordinates, and commanders already on the client.
 * Polls omit roster and highscores on some pages; api.ts mergeScopedView
 * keeps the last copy. Until that copy exists, commander hits are empty.
 */

import { parseFleetCoords, parseGalaxyCoords } from "../galaxy-coords";
import { NAV_LABELS, NAV_PAGES, type NavPage } from "./nav";
import { escapeAttr, escapeHtml } from "./render-escape";

export const QUICK_JUMP_COMMANDER_LIMIT = 8;

export type QuickJumpCoord = { galaxy: number; system: number; slot: number };

export type QuickJumpPageHit = {
  kind: "page";
  page: NavPage;
  label: string;
  score: number;
};

export type QuickJumpCoordHit = {
  kind: "coords";
  galaxy: number;
  system: number;
  slot: number | null;
  label: string;
  score: number;
};

export type QuickJumpCommanderHit = {
  kind: "commander";
  name: string;
  playerId: string | null;
  galaxy: number;
  system: number;
  slot: number;
  label: string;
  score: number;
};

export type QuickJumpHit = QuickJumpPageHit | QuickJumpCoordHit | QuickJumpCommanderHit;

export type QuickJumpModel = {
  error: string | null;
  pages: QuickJumpPageHit[];
  coords: QuickJumpCoordHit[];
  commanders: QuickJumpCommanderHit[];
  ranked: QuickJumpHit[];
};

export type QuickJumpSources = {
  currentGalaxy: number;
  roster?: readonly { id: string; name: string; coords: QuickJumpCoord }[];
  highscores?: readonly { playerId: string; name: string; coords: QuickJumpCoord }[];
  slots?: readonly {
    playerId: string | null;
    playerName: string | null;
    coords: QuickJumpCoord;
  }[];
};

type QuickJumpView = {
  galaxy?: {
    galaxy?: number;
    slots?: readonly {
      playerId: string | null;
      playerName: string | null;
      coords: QuickJumpCoord;
    }[];
    minis?: readonly { playerName: string | null; coords: QuickJumpCoord }[];
  };
  roster?: readonly { id: string; name: string; coords: QuickJumpCoord }[];
  highscores?: readonly { playerId: string; name: string; coords: QuickJumpCoord }[];
} | null;

type UiState = {
  query: string;
  listOpen: boolean;
  phoneOpen: boolean;
  active: number;
};

type Spot = { galaxy: number; system: number; slot: number };

const emptyModel = (): QuickJumpModel => ({
  error: null,
  pages: [],
  coords: [],
  commanders: [],
  ranked: [],
});

let ui: UiState = { query: "", listOpen: false, phoneOpen: false, active: -1 };
let lastRanked: QuickJumpHit[] = [];
let spotlight: Spot | null = null;
let spotlightScrolled = false;

const SEARCH_ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 16l5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

export function quickJumpQuery(): string {
  return ui.query;
}

export function quickJumpListOpen(): boolean {
  return ui.listOpen;
}

export function quickJumpPhoneOpen(): boolean {
  return ui.phoneOpen;
}

export function quickJumpActive(): number {
  return ui.active;
}

export function setQuickJumpQuery(query: string): void {
  ui = { ...ui, query, listOpen: query.trim().length > 0, active: -1 };
}

export function setQuickJumpKeyState(next: {
  listOpen: boolean;
  phoneOpen: boolean;
  active: number;
}): void {
  ui = { ...ui, ...next };
}

export function openQuickJumpPhone(): void {
  ui = { ...ui, phoneOpen: true, listOpen: ui.query.trim().length > 0 };
}

/** Hide the list and the phone field. Keeps the typed text. */
export function closeQuickJump(): void {
  ui = { ...ui, listOpen: false, phoneOpen: false, active: -1 };
}

export function resetQuickJumpForTests(): void {
  ui = { query: "", listOpen: false, phoneOpen: false, active: -1 };
  lastRanked = [];
  spotlight = null;
  spotlightScrolled = false;
}

export function quickJumpHitAt(index: number): QuickJumpHit | null {
  return lastRanked[index] ?? null;
}

export function sourcesFromView(view: QuickJumpView): QuickJumpSources {
  if (!view) return { currentGalaxy: 1 };
  const slots = [
    ...(view.galaxy?.slots ?? []),
    ...(view.galaxy?.minis ?? []).map((mini) => ({
      playerId: null as string | null,
      playerName: mini.playerName,
      coords: mini.coords,
    })),
  ];
  return {
    currentGalaxy: view.galaxy?.galaxy && view.galaxy.galaxy > 0 ? view.galaxy.galaxy : 1,
    roster: view.roster ?? [],
    highscores: view.highscores ?? [],
    slots,
  };
}

function matchScore(query: string, value: string): number {
  const q = query.toLowerCase();
  const v = value.toLowerCase();
  if (!q || !v.includes(q)) return 0;
  if (v === q) return 3;
  if (v.startsWith(q)) return 2;
  return 1;
}

/** Three numeric parts are a slot. Two, or one bare system, are a system. */
function coordShape(text: string): "fleet" | "galaxy" | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/[\s:.,]+/).filter((part) => part.length > 0);
  const numeric = parts.length > 0 && parts.every((part) => /^-?\d+$/.test(part));
  if (!numeric) {
    if (/^-?\d/.test(trimmed) && /[:.]/.test(trimmed)) {
      return (trimmed.match(/[:.]/g)?.length ?? 0) >= 2 ? "fleet" : "galaxy";
    }
    return null;
  }
  if (parts.length >= 3) return "fleet";
  return "galaxy";
}

function coordHit(galaxy: number, system: number, slot: number | null): QuickJumpCoordHit {
  const label = slot == null ? `${galaxy}:${system}` : `${galaxy}:${system}:${slot}`;
  return { kind: "coords", galaxy, system, slot, label, score: 3 };
}

function matchPages(query: string): QuickJumpPageHit[] {
  const hits: QuickJumpPageHit[] = [];
  for (const page of NAV_PAGES) {
    const score = Math.max(matchScore(query, NAV_LABELS[page]), matchScore(query, page));
    if (score <= 0) continue;
    hits.push({ kind: "page", page, label: NAV_LABELS[page], score });
  }
  hits.sort(
    (a, b) => b.score - a.score || NAV_PAGES.indexOf(a.page) - NAV_PAGES.indexOf(b.page),
  );
  return hits;
}

type Person = {
  name: string;
  playerId: string | null;
  coords: QuickJumpCoord;
  home: boolean;
};

function collectPeople(sources: QuickJumpSources): Person[] {
  const byId = new Map<string, Person>();
  const nameless: Person[] = [];
  const put = (person: Person) => {
    const name = person.name.trim();
    if (!name) return;
    const next = { ...person, name };
    if (!next.playerId) {
      nameless.push(next);
      return;
    }
    const prev = byId.get(next.playerId);
    if (!prev || (next.home && !prev.home)) byId.set(next.playerId, next);
  };
  for (const row of sources.roster ?? []) {
    put({ name: row.name, playerId: row.id, coords: row.coords, home: true });
  }
  for (const row of sources.highscores ?? []) {
    put({ name: row.name, playerId: row.playerId, coords: row.coords, home: true });
  }
  for (const row of sources.slots ?? []) {
    put({
      name: row.playerName ?? "",
      playerId: row.playerId,
      coords: row.coords,
      home: false,
    });
  }
  const people = [...byId.values()];
  for (const row of nameless) {
    const matches = people.filter(
      (person) => person.playerId && person.name.toLowerCase() === row.name.toLowerCase(),
    );
    if (matches.length === 1) continue;
    people.push(row);
  }
  return people;
}

function matchCommanders(query: string, sources: QuickJumpSources): QuickJumpCommanderHit[] {
  const hits: QuickJumpCommanderHit[] = [];
  for (const person of collectPeople(sources)) {
    const score = matchScore(query, person.name);
    if (score <= 0) continue;
    const { galaxy, system, slot } = person.coords;
    hits.push({
      kind: "commander",
      name: person.name,
      playerId: person.playerId,
      galaxy,
      system,
      slot,
      label: `${person.name} · ${galaxy}:${system}:${slot}`,
      score,
    });
  }
  hits.sort(
    (a, b) =>
      b.score - a.score ||
      a.name.localeCompare(b.name) ||
      (a.playerId ?? "").localeCompare(b.playerId ?? ""),
  );
  return hits.slice(0, QUICK_JUMP_COMMANDER_LIMIT);
}

export function quickJumpResults(query: string, sources: QuickJumpSources): QuickJumpModel {
  const trimmed = query.trim();
  if (!trimmed) return emptyModel();
  const shape = coordShape(trimmed);
  if (shape === "fleet") {
    const parsed = parseFleetCoords(trimmed);
    if ("error" in parsed) return { ...emptyModel(), error: parsed.error };
    const hit = coordHit(parsed.galaxy, parsed.system, parsed.slot);
    return { error: null, pages: [], coords: [hit], commanders: [], ranked: [hit] };
  }
  if (shape === "galaxy") {
    const parsed = parseGalaxyCoords(trimmed, sources.currentGalaxy);
    if ("error" in parsed) return { ...emptyModel(), error: parsed.error };
    const hit = coordHit(parsed.galaxy, parsed.system, null);
    return { error: null, pages: [], coords: [hit], commanders: [], ranked: [hit] };
  }
  const pages = matchPages(trimmed);
  const commanders = matchCommanders(trimmed, sources);
  return { error: null, pages, coords: [], commanders, ranked: [...pages, ...commanders] };
}

export type QuickJumpKeyState = {
  listOpen: boolean;
  phoneOpen: boolean;
  active: number;
  count: number;
  inInput: boolean;
};

export type QuickJumpKeyResult = {
  handled: boolean;
  listOpen: boolean;
  phoneOpen: boolean;
  active: number;
  activateIndex: number;
};

export function reduceQuickJumpKey(
  key: string,
  state: QuickJumpKeyState,
): QuickJumpKeyResult {
  const base: QuickJumpKeyResult = {
    handled: false,
    listOpen: state.listOpen,
    phoneOpen: state.phoneOpen,
    active: state.active,
    activateIndex: -1,
  };
  if (key === "Escape") {
    if (!state.listOpen && !state.phoneOpen) return base;
    return { handled: true, listOpen: false, phoneOpen: false, active: -1, activateIndex: -1 };
  }
  if (!state.inInput || !state.listOpen) return base;
  if (key === "ArrowDown" || key === "ArrowUp") {
    if (state.count <= 0) return { ...base, handled: true };
    const dir = key === "ArrowDown" ? 1 : -1;
    const active =
      state.active < 0
        ? dir === 1
          ? 0
          : state.count - 1
        : (state.active + dir + state.count) % state.count;
    return { handled: true, listOpen: true, phoneOpen: state.phoneOpen, active, activateIndex: -1 };
  }
  if (key === "Enter") {
    if (state.count <= 0) return { ...base, handled: true };
    const activateIndex =
      state.active >= 0 && state.active < state.count ? state.active : 0;
    return { handled: true, listOpen: false, phoneOpen: false, active: -1, activateIndex };
  }
  return base;
}

function listInner(model: QuickJumpModel, active: number): string {
  if (model.error) {
    return `<li class="quick-jump-error" role="alert" data-testid="quick-jump-error">${escapeHtml(model.error)}</li>`;
  }
  if (model.ranked.length === 0) {
    return `<li class="quick-jump-empty" data-testid="quick-jump-empty">No matches</li>`;
  }
  const chunks: string[] = [];
  let index = 0;
  const group = (title: string, hits: readonly QuickJumpHit[]) => {
    if (hits.length === 0) return;
    chunks.push(`<li class="quick-jump-group" role="presentation">${title}</li>`);
    for (const hit of hits) {
      const selected = index === active ? "true" : "false";
      chunks.push(
        `<li role="option" id="quick-jump-opt-${index}" class="quick-jump-option" data-quick-jump-index="${index}" aria-selected="${selected}">${escapeHtml(hit.label)}</li>`,
      );
      index += 1;
    }
  };
  group("Pages", model.pages);
  group("Coordinates", model.coords);
  group("Commanders", model.commanders);
  return chunks.join("");
}

export function quickJumpChromeHtml(view: QuickJumpView): string {
  const model = quickJumpResults(ui.query, sourcesFromView(view));
  lastRanked = model.ranked;
  const expanded = ui.listOpen ? "true" : "false";
  const phoneExpanded = ui.phoneOpen ? "true" : "false";
  const activeId =
    ui.listOpen && ui.active >= 0 && ui.active < model.ranked.length
      ? `quick-jump-opt-${ui.active}`
      : "";
  const descendant = activeId ? ` aria-activedescendant="${activeId}"` : "";
  const hidden = ui.listOpen ? "" : " hidden";
  const phone = ui.phoneOpen ? " is-phone" : "";
  return `<div class="quick-jump${phone}" data-quick-jump-root data-testid="quick-jump-root">
    <button type="button" class="quick-jump-toggle" data-quick-jump-toggle data-testid="quick-jump-toggle" aria-label="Search" aria-expanded="${phoneExpanded}" aria-controls="quick-jump">${SEARCH_ICON}</button>
    <div class="quick-jump-field">
      <label class="quick-jump-label" for="quick-jump">Jump to page, commander or coordinates</label>
      <input id="quick-jump" class="quick-jump-input" type="text" data-testid="quick-jump" role="combobox" aria-autocomplete="list" aria-expanded="${expanded}" aria-controls="quick-jump-list"${descendant} placeholder="Jump to page, commander or coords" autocomplete="off" spellcheck="false" value="${escapeAttr(ui.query)}" />
      <ul id="quick-jump-list" class="quick-jump-list" role="listbox" aria-label="Jump results" data-testid="quick-jump-list"${hidden}>${listInner(model, ui.active)}</ul>
    </div>
  </div>`;
}

export function syncQuickJump(
  root: ParentNode,
  view: QuickJumpView,
  opts?: { focus?: boolean },
): void {
  const wrap = root.querySelector<HTMLElement>("[data-quick-jump-root]");
  const input = wrap?.querySelector<HTMLInputElement>("#quick-jump");
  if (!wrap?.classList || !input) return;
  const focused = typeof document !== "undefined" && document.activeElement === input;
  if (focused && input.value !== ui.query) setQuickJumpQuery(input.value);
  else if (!focused && input.value !== ui.query) input.value = ui.query;
  const model = quickJumpResults(ui.query, sourcesFromView(view));
  lastRanked = model.ranked;
  if (ui.active >= model.ranked.length) ui = { ...ui, active: model.ranked.length - 1 };
  wrap.classList.toggle("is-phone", ui.phoneOpen);
  input.setAttribute("aria-expanded", ui.listOpen ? "true" : "false");
  if (ui.listOpen && ui.active >= 0 && ui.active < model.ranked.length) {
    input.setAttribute("aria-activedescendant", `quick-jump-opt-${ui.active}`);
  } else {
    input.removeAttribute("aria-activedescendant");
  }
  const toggle = wrap.querySelector<HTMLElement>("[data-quick-jump-toggle]");
  toggle?.setAttribute("aria-expanded", ui.phoneOpen ? "true" : "false");
  const list = wrap.querySelector<HTMLElement>("#quick-jump-list");
  if (list) {
    list.innerHTML = listInner(model, ui.active);
    list.hidden = !ui.listOpen;
  }
  if (opts?.focus && typeof input.focus === "function") input.focus();
}

export function setGalaxySpotlight(spot: Spot): void {
  spotlight = spot;
  spotlightScrolled = false;
}

export function clearGalaxySpotlight(): void {
  spotlight = null;
  spotlightScrolled = false;
}

export function applyGalaxySpotlight(
  root: ParentNode,
  view: { galaxy?: { galaxy: number; system: number } } | null,
  page: string,
): void {
  if (!spotlight || page !== "galaxy" || !view?.galaxy) return;
  if (view.galaxy.galaxy !== spotlight.galaxy || view.galaxy.system !== spotlight.system) return;
  const row = root.querySelector<HTMLElement>(`[data-testid="galaxy-slot-${spotlight.slot}"]`);
  if (!row?.classList) return;
  const marked = root.querySelectorAll<HTMLElement>(".galaxy-slot-quick-jump");
  marked.forEach((el) => {
    if (el !== row) el.classList.remove("galaxy-slot-quick-jump");
  });
  row.classList.add("galaxy-slot-quick-jump");
  if (!spotlightScrolled && typeof row.scrollIntoView === "function") {
    row.scrollIntoView({ block: "nearest" });
    spotlightScrolled = true;
  }
}
