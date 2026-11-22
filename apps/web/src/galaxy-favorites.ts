import { MAP_GALAXIES, MAP_SYSTEMS } from "@starhold/game";

/** Device-local galaxy spots. Not a save field and not an alliance marker. */
export const GALAXY_FAVORITES_KEY = "starhold-galaxy-favorites";
export const GALAXY_FAVORITES_CAP = 20;
export const GALAXY_FAVORITE_LABEL_MAX = 32;
/** Colonizable slots, deep space, and mini slots through MINI_SLOT_MAX. */
export const GALAXY_FAVORITE_SLOT_MAX = 29;
export const FAVORITES_FULL_NOTICE = "Favorites hold 20 spots. Remove one first.";

export interface GalaxyFavorite {
  galaxy: number;
  system: number;
  slot: number | null;
  label: string;
}

export interface FavoriteStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ToggleFavoriteResult {
  favorites: GalaxyFavorite[];
  notice: string | null;
}

export function favoriteId(fav: {
  galaxy: number;
  system: number;
  slot?: number | null;
}): string {
  if (fav.slot == null) return `${fav.galaxy}:${fav.system}`;
  return `${fav.galaxy}:${fav.system}:${fav.slot}`;
}

function inRange(n: number, min: number, max: number): boolean {
  return Number.isInteger(n) && n >= min && n <= max;
}

/** `g:s` is the system. `g:s:slot` is an occupied slot. Anything else is ignored. */
export function parseFavoriteId(
  raw: string | null | undefined,
): { galaxy: number; system: number; slot: number | null } | null {
  if (!raw) return null;
  const parts = raw.split(":");
  if (parts.length !== 2 && parts.length !== 3) return null;
  if (!parts.every((part) => /^[1-9]\d*$/.test(part))) return null;
  const galaxy = Number(parts[0]);
  const system = Number(parts[1]);
  const slot = parts.length === 3 ? Number(parts[2]) : null;
  if (!inRange(galaxy, 1, MAP_GALAXIES) || !inRange(system, 1, MAP_SYSTEMS)) return null;
  if (slot != null && !inRange(slot, 1, GALAXY_FAVORITE_SLOT_MAX)) return null;
  return { galaxy, system, slot };
}

export function jumpTargetFromFavoriteId(
  raw: string | null | undefined,
): { galaxy: number; system: number } | null {
  const parsed = parseFavoriteId(raw);
  if (!parsed) return null;
  return { galaxy: parsed.galaxy, system: parsed.system };
}

function rowFromUnknown(value: unknown): GalaxyFavorite | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.galaxy !== "number" || typeof row.system !== "number") return null;
  if (!inRange(row.galaxy, 1, MAP_GALAXIES) || !inRange(row.system, 1, MAP_SYSTEMS)) {
    return null;
  }
  let slot: number | null = null;
  if (row.slot != null) {
    if (typeof row.slot !== "number" || !inRange(row.slot, 1, GALAXY_FAVORITE_SLOT_MAX)) {
      return null;
    }
    slot = row.slot;
  }
  let label = "";
  if (row.label != null) {
    if (typeof row.label !== "string") return null;
    label = row.label.trim().slice(0, GALAXY_FAVORITE_LABEL_MAX);
  }
  return { galaxy: row.galaxy, system: row.system, slot, label };
}

/** Never throws. Drops bad rows. Shows at most 20. Does not write back. */
export function loadGalaxyFavorites(
  storage: FavoriteStorage | null | undefined,
): GalaxyFavorite[] {
  if (!storage) return [];
  let raw: string | null;
  try {
    raw = storage.getItem(GALAXY_FAVORITES_KEY);
  } catch {
    return [];
  }
  if (raw == null || raw.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const favorites: GalaxyFavorite[] = [];
  const seen = new Set<string>();
  for (const value of parsed) {
    const row = rowFromUnknown(value);
    if (!row) continue;
    const id = favoriteId(row);
    if (seen.has(id)) continue;
    seen.add(id);
    favorites.push(row);
    if (favorites.length >= GALAXY_FAVORITES_CAP) break;
  }
  return favorites;
}

export function saveGalaxyFavorites(
  storage: FavoriteStorage | null | undefined,
  list: readonly GalaxyFavorite[],
): void {
  if (!storage) return;
  try {
    storage.setItem(GALAXY_FAVORITES_KEY, JSON.stringify(list));
  } catch {
    /* Private mode and a full quota must not take down the galaxy page. */
  }
}

export function toggleGalaxyFavorite(
  storage: FavoriteStorage | null | undefined,
  target: { galaxy: number; system: number; slot: number | null },
): ToggleFavoriteResult {
  const favorites = loadGalaxyFavorites(storage);
  if (!parseFavoriteId(favoriteId(target))) return { favorites, notice: null };
  const id = favoriteId(target);
  const existing = favorites.findIndex((row) => favoriteId(row) === id);
  if (existing >= 0) {
    const next = favorites.filter((row) => favoriteId(row) !== id);
    saveGalaxyFavorites(storage, next);
    return { favorites: next, notice: null };
  }
  if (favorites.length >= GALAXY_FAVORITES_CAP) {
    return { favorites, notice: FAVORITES_FULL_NOTICE };
  }
  const next = favorites.concat({
    galaxy: target.galaxy,
    system: target.system,
    slot: target.slot,
    label: "",
  });
  saveGalaxyFavorites(storage, next);
  return { favorites: next, notice: null };
}

export function removeGalaxyFavorite(
  storage: FavoriteStorage | null | undefined,
  id: string,
): GalaxyFavorite[] {
  const favorites = loadGalaxyFavorites(storage);
  const parsed = parseFavoriteId(id);
  if (!parsed) return favorites;
  const targetId = favoriteId(parsed);
  const next = favorites.filter((row) => favoriteId(row) !== targetId);
  if (next.length !== favorites.length) saveGalaxyFavorites(storage, next);
  return next;
}

/** Trims, then keeps 32 characters. Does not repaint. */
export function labelGalaxyFavorite(
  storage: FavoriteStorage | null | undefined,
  id: string,
  label: string,
): void {
  const parsed = parseFavoriteId(id);
  if (!parsed) return;
  const favorites = loadGalaxyFavorites(storage);
  const targetId = favoriteId(parsed);
  const index = favorites.findIndex((row) => favoriteId(row) === targetId);
  if (index < 0) return;
  const nextLabel = label.trim().slice(0, GALAXY_FAVORITE_LABEL_MAX);
  const next = favorites.slice();
  next[index] = { ...favorites[index]!, label: nextLabel };
  saveGalaxyFavorites(storage, next);
}

export function browserFavoriteStorage(): FavoriteStorage | null {
  try {
    const storage = (globalThis as { localStorage?: FavoriteStorage }).localStorage;
    if (
      !storage ||
      typeof storage.getItem !== "function" ||
      typeof storage.setItem !== "function"
    ) {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}
