/** Which galaxy row's actions are open. Survives a poll remount. */

export type GalaxySheetTarget =
  | { kind: "slot"; slot: number; returnTestId: string }
  | { kind: "mini"; planetId: string; returnTestId: string };

let open: GalaxySheetTarget | null = null;

export function galaxyActionSheet(): GalaxySheetTarget | null {
  return open;
}

export function galaxySheetOpenForSlot(slot: number): boolean {
  return open?.kind === "slot" && open.slot === slot;
}

export function galaxySheetOpenForMini(planetId: string): boolean {
  return open?.kind === "mini" && open.planetId === planetId;
}

export function toggleGalaxySlotSheet(slot: number, returnTestId: string): void {
  if (open?.kind === "slot" && open.slot === slot) {
    open = null;
    return;
  }
  open = { kind: "slot", slot, returnTestId };
}

export function toggleGalaxyMiniSheet(planetId: string, returnTestId: string): void {
  if (open?.kind === "mini" && open.planetId === planetId) {
    open = null;
    return;
  }
  open = { kind: "mini", planetId, returnTestId };
}

/** Closes the sheet and returns the control that should take focus. */
export function closeGalaxyActionSheet(): string | null {
  const back = open?.returnTestId ?? null;
  open = null;
  return back;
}

export function resetGalaxyActionSheet(): void {
  open = null;
}
