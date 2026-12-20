/** Device-local commander notes. Not a save field and not shared. */

export const COMMANDER_NOTES_KEY = "starhold-commander-notes";
export const COMMANDER_NOTES_CAP = 200;
export const COMMANDER_NOTE_MAX = 140;
const COMMANDER_ID_MAX = 80;

export interface CommanderNote {
  playerId: string;
  note: string;
}

export interface NoteStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function cleanId(id: string): string | null {
  const trimmed = id.trim();
  if (!trimmed || trimmed.length > COMMANDER_ID_MAX) return null;
  return trimmed;
}

function rowFromUnknown(value: unknown): CommanderNote | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.playerId !== "string" || typeof row.note !== "string") return null;
  const playerId = cleanId(row.playerId);
  if (!playerId) return null;
  const note = row.note.trim().slice(0, COMMANDER_NOTE_MAX);
  if (!note) return null;
  return { playerId, note };
}

/** Never throws. Drops bad rows. Keeps the newest 200. Does not write back. */
export function loadCommanderNotes(
  storage: NoteStorage | null | undefined,
): CommanderNote[] {
  if (!storage) return [];
  let raw: string | null;
  try {
    raw = storage.getItem(COMMANDER_NOTES_KEY);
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
  const byId = new Map<string, CommanderNote>();
  for (const value of parsed) {
    const row = rowFromUnknown(value);
    if (!row) continue;
    byId.delete(row.playerId);
    byId.set(row.playerId, row);
  }
  const notes = [...byId.values()];
  if (notes.length > COMMANDER_NOTES_CAP) {
    return notes.slice(notes.length - COMMANDER_NOTES_CAP);
  }
  return notes;
}

export function commanderNotesById(
  storage: NoteStorage | null | undefined,
): Map<string, string> {
  const notes = new Map<string, string>();
  for (const row of loadCommanderNotes(storage)) notes.set(row.playerId, row.note);
  return notes;
}

export function loadCommanderNote(
  storage: NoteStorage | null | undefined,
  playerId: string,
): string {
  const id = cleanId(playerId);
  if (!id) return "";
  return commanderNotesById(storage).get(id) ?? "";
}

function writeCommanderNotes(
  storage: NoteStorage | null | undefined,
  notes: readonly CommanderNote[],
): void {
  if (!storage) return;
  try {
    storage.setItem(COMMANDER_NOTES_KEY, JSON.stringify(notes));
  } catch {
    /* Private mode and a full quota must not take down the dossier. */
  }
}

/**
 * Trims, then keeps 140 characters. An empty note deletes that commander.
 * A 201st note drops the oldest. Never throws.
 */
export function saveCommanderNote(
  storage: NoteStorage | null | undefined,
  playerId: string,
  note: string,
): CommanderNote[] {
  const id = cleanId(playerId);
  const notes = loadCommanderNotes(storage);
  if (!id) return notes;
  const text = note.trim().slice(0, COMMANDER_NOTE_MAX);
  const rest = notes.filter((row) => row.playerId !== id);
  if (!text) {
    if (rest.length !== notes.length) writeCommanderNotes(storage, rest);
    return rest;
  }
  const next = rest.concat({ playerId: id, note: text });
  const capped =
    next.length > COMMANDER_NOTES_CAP
      ? next.slice(next.length - COMMANDER_NOTES_CAP)
      : next;
  writeCommanderNotes(storage, capped);
  return capped;
}

export function browserCommanderNotesStorage(): NoteStorage | null {
  try {
    const storage = (globalThis as { localStorage?: NoteStorage }).localStorage;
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
