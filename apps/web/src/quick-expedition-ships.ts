import {
  isStationaryShip,
  SHIP_ORDER,
  type ShipId,
} from "@starhold/game";

/** Device-local hull picks for Galaxy quick send. Not a save field. */
export const QUICK_EXPEDITION_SHIP_TYPES_KEY =
  "starhold:quick-expedition-ship-types";

export interface QuickShipStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

let pickerOpen = false;

export function quickExpeditionPickerOpen(): boolean {
  return pickerOpen;
}

export function setQuickExpeditionPickerOpen(open: boolean): void {
  pickerOpen = open;
}

export function movableQuickShipIds(): ShipId[] {
  return SHIP_ORDER.filter((id) => !isStationaryShip(id));
}

export function browserQuickShipStorage(): QuickShipStorage | null {
  try {
    const storage = (globalThis as { localStorage?: QuickShipStorage })
      .localStorage;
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

function keepMovable(ids: readonly string[]): ShipId[] {
  const wanted = new Set(ids);
  const out: ShipId[] = [];
  for (const id of movableQuickShipIds()) {
    if (wanted.has(id)) out.push(id);
  }
  return out;
}

export function loadQuickExpeditionShipTypes(
  storage: QuickShipStorage | null | undefined,
): ShipId[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(QUICK_EXPEDITION_SHIP_TYPES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const ids = parsed.filter((id): id is string => typeof id === "string");
    return keepMovable(ids);
  } catch {
    return [];
  }
}

export function saveQuickExpeditionShipTypes(
  storage: QuickShipStorage | null | undefined,
  ids: readonly string[],
): ShipId[] {
  const next = keepMovable(ids);
  if (!storage) return next;
  try {
    storage.setItem(QUICK_EXPEDITION_SHIP_TYPES_KEY, JSON.stringify(next));
  } catch {
    /* Private mode can reject localStorage. The in-memory list still returns. */
  }
  return next;
}

export function toggleQuickExpeditionShipType(
  storage: QuickShipStorage | null | undefined,
  id: string,
): ShipId[] {
  const current = loadQuickExpeditionShipTypes(storage);
  if (!movableQuickShipIds().includes(id as ShipId)) return current;
  const next = current.includes(id as ShipId)
    ? current.filter((shipId) => shipId !== id)
    : [...current, id as ShipId];
  return saveQuickExpeditionShipTypes(storage, next);
}

export function selectAllQuickExpeditionShipTypes(
  storage: QuickShipStorage | null | undefined,
): ShipId[] {
  return saveQuickExpeditionShipTypes(storage, movableQuickShipIds());
}

export function clearQuickExpeditionShipTypes(
  storage: QuickShipStorage | null | undefined,
): ShipId[] {
  return saveQuickExpeditionShipTypes(storage, []);
}

/** Launches that fit in both the expedition cap and the fleet-slot cap. */
export function openExpeditionLaunchSlots(view: {
  fleets?: ReadonlyArray<{ mission: string }>;
  fleetSlotCap?: number;
  expeditionSlotCap?: number;
}): number {
  const fleets = view.fleets ?? [];
  const expeditionActive = fleets.filter((fleet) => fleet.mission === "expedition")
    .length;
  const fleetCap = Math.max(0, Math.floor(view.fleetSlotCap ?? 0));
  const expeditionCap = Math.max(0, Math.floor(view.expeditionSlotCap ?? 0));
  const freeExpeditions = Math.max(0, expeditionCap - expeditionActive);
  const freeFleets = Math.max(0, fleetCap - fleets.length);
  return Math.min(freeExpeditions, freeFleets);
}
