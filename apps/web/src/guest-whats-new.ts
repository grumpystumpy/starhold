import {
  RELEASE_NOTES,
  releaseNotesNewerThan,
  type ReleaseNoteEntry,
} from "@starhold/game";

/** One key per commander so another guest on this device is not affected. */
export const GUEST_WHATS_NEW_PREFIX = "starhold.whatsNewDismissed:";

const visitDismissed = new Set<string>();

export function guestWhatsNewKey(playerId: string): string {
  return `${GUEST_WHATS_NEW_PREFIX}${playerId}`;
}

function visitKey(playerId: string, releaseId: string): string {
  return `${playerId}\0${releaseId}`;
}

export function resetGuestWhatsNewForTests(): void {
  visitDismissed.clear();
}

function browserStorage(): Storage | null {
  try {
    const store = globalThis.localStorage;
    if (!store || typeof store.getItem !== "function" || typeof store.setItem !== "function") {
      return null;
    }
    return store;
  } catch {
    return null;
  }
}

export function readGuestWhatsNewDismissed(playerId: string): string | null {
  if (!playerId) return null;
  const store = browserStorage();
  if (!store) return null;
  try {
    const raw = store.getItem(guestWhatsNewKey(playerId));
    if (!raw || !raw.trim()) return null;
    return raw;
  } catch {
    return null;
  }
}

/** Hide this release for the visit even when storage throws. */
export function rememberGuestWhatsNewDismiss(playerId: string, releaseId: string): void {
  if (!playerId || !releaseId) return;
  visitDismissed.add(visitKey(playerId, releaseId));
  const store = browserStorage();
  if (!store) return;
  try {
    store.setItem(guestWhatsNewKey(playerId), releaseId);
  } catch {
    /* Private mode: this visit still hides the popup. */
  }
}

/**
 * True when `storedId` is this release or a later catalog entry.
 * A newer id in `notes` returns false. An unknown stored id does not cover.
 */
export function guestReleaseCovers(
  storedId: string | null,
  releaseId: string,
  notes: readonly ReleaseNoteEntry[] = RELEASE_NOTES,
): boolean {
  if (!storedId || !releaseId) return false;
  const newer = releaseNotesNewerThan(notes, storedId);
  return !newer.some((note) => note.id === releaseId);
}

/** Device dismissal, including a write that failed earlier this visit. */
export function guestWhatsNewHidden(playerId: string, releaseId: string): boolean {
  if (!playerId || !releaseId) return false;
  if (visitDismissed.has(visitKey(playerId, releaseId))) return true;
  return guestReleaseCovers(readGuestWhatsNewDismissed(playerId), releaseId);
}
