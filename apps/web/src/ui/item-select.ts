/** Which catalog tile is open. Survives a poll repaint. Not a save field. */
let selectedKey: string | null = null;

export function selectedItemKey(): string | null {
  return selectedKey;
}

export function setSelectedItemKey(key: string | null): void {
  selectedKey = key;
}

export function isItemSelected(key: string): boolean {
  return selectedKey === key;
}
