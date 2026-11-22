/** Which slot's note field is open. Survives a poll remount. */
let openNoteSlot: number | null = null;
/** Which slot's pin or intel popover is open. */
let openPopoverSlot: number | null = null;
const noteDrafts = new Map<number, string>();

export function galaxyPinNoteOpen(): number | null {
  return openNoteSlot;
}

export function galaxyPinPopoverOpen(slot: number): boolean {
  return openPopoverSlot === slot;
}

export function galaxyPinNoteDraft(slot: number): string | undefined {
  return noteDrafts.get(slot);
}

/** Opens the note field, or closes it when that slot is already open. */
export function toggleGalaxyPinNote(slot: number, existingNote: string): void {
  if (openNoteSlot === slot) {
    openNoteSlot = null;
    return;
  }
  openNoteSlot = slot;
  if (!noteDrafts.has(slot)) noteDrafts.set(slot, existingNote);
}

export function rememberGalaxyPinNote(slot: number, value: string): void {
  noteDrafts.set(slot, value);
}

export function closeGalaxyPinNote(slot?: number): void {
  if (slot == null || openNoteSlot === slot) openNoteSlot = null;
  if (slot == null) noteDrafts.clear();
  else noteDrafts.delete(slot);
}

export function toggleGalaxyPinPopover(slot: number): void {
  openPopoverSlot = openPopoverSlot === slot ? null : slot;
}

export function resetGalaxyPinUi(): void {
  openNoteSlot = null;
  openPopoverSlot = null;
  noteDrafts.clear();
}
