import type { FavoriteStorage } from "./galaxy-favorites";

/** Device-local List/Tree choice. Not a save field. */
export const RESEARCH_VIEW_KEY = "starhold-research-view";

export type ResearchViewMode = "list" | "tree";

let testOverride: ResearchViewMode | null = null;

export function setResearchViewForTests(mode: ResearchViewMode | null): void {
  testOverride = mode;
}

/**
 * Missing, blocked, or unknown values stay on List so each technology
 * appears once with its cost, requirements, and Research button.
 */
export function loadResearchView(
  storage: FavoriteStorage | null | undefined,
): ResearchViewMode {
  if (testOverride) return testOverride;
  if (!storage) return "list";
  try {
    const raw = storage.getItem(RESEARCH_VIEW_KEY);
    return raw === "tree" ? "tree" : "list";
  } catch {
    return "list";
  }
}

export function saveResearchView(
  storage: FavoriteStorage | null | undefined,
  mode: ResearchViewMode,
): void {
  if (!storage) return;
  try {
    storage.setItem(RESEARCH_VIEW_KEY, mode);
  } catch {
    /* Private mode and a full quota must not take down the research page. */
  }
}
