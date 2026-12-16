/** Toggle the Overview rename box. Open state lives on `<details open>`, which morph keeps. */

export function normalizedPlanetName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

function asDetails(el: Element | null): HTMLDetailsElement | null {
  if (!el || el.tagName !== "DETAILS") return null;
  return el as HTMLDetailsElement;
}

function asButton(el: Element | null): HTMLButtonElement | null {
  if (!el || el.tagName !== "BUTTON") return null;
  return el as HTMLButtonElement;
}

function renameDetails(scope: ParentNode): HTMLDetailsElement | null {
  if (typeof scope.querySelector !== "function") return null;
  return asDetails(scope.querySelector(".planet-rename-details"));
}

function renamePencil(scope: ParentNode): HTMLButtonElement | null {
  if (typeof scope.querySelector !== "function") return null;
  return asButton(scope.querySelector('[data-testid="planet-rename-pencil"]'));
}

function setDetailsOpen(details: HTMLDetailsElement, open: boolean): void {
  details.open = open;
}

export function togglePlanetRename(scope: ParentNode): void {
  const details = renameDetails(scope);
  const button = renamePencil(scope);
  if (!details || !button || button.disabled) return;
  const next = !details.open;
  setDetailsOpen(details, next);
  button.setAttribute("aria-expanded", next ? "true" : "false");
  if (!next) return;
  const input = scope.querySelector<HTMLInputElement>("#planet-rename-input");
  input?.focus();
}

/** Close the box when it is open. Returns whether it was open. */
export function closePlanetRename(scope: ParentNode, focusPencil: boolean): boolean {
  const details = renameDetails(scope);
  if (!details?.open) return false;
  setDetailsOpen(details, false);
  const button = renamePencil(scope);
  button?.setAttribute("aria-expanded", "false");
  if (focusPencil) button?.focus();
  return true;
}
