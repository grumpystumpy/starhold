import type { FavoriteStorage } from "./galaxy-favorites";

/** Device-local Map/List choice. Not a save field. */
export const GALAXY_VIEW_KEY = "starhold-galaxy-view";

export type GalaxyViewMode = "map" | "list";

/**
 * Missing, blocked, or unknown values stay on List so the classic rows
 * remain the first paint until this device picks Map.
 */
export function loadGalaxyView(
  storage: FavoriteStorage | null | undefined,
): GalaxyViewMode {
  if (!storage) return "list";
  try {
    const raw = storage.getItem(GALAXY_VIEW_KEY);
    return raw === "map" ? "map" : "list";
  } catch {
    return "list";
  }
}

export function saveGalaxyView(
  storage: FavoriteStorage | null | undefined,
  mode: GalaxyViewMode,
): void {
  if (!storage) return;
  try {
    storage.setItem(GALAXY_VIEW_KEY, mode);
  } catch {
    /* Private mode and a full quota must not take down the galaxy page. */
  }
}
