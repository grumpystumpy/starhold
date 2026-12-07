import type { CargoResource } from "./max-build";
import { cargoMaxAmount, fillCargoPlan, maxAffordableBuildCount } from "./max-build";
import { syncBuildCountReason } from "./render-chrome-rows";

function writeInput(input: HTMLInputElement, value: number): void {
  input.value = String(Math.max(0, Math.floor(value)));
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function orbitCap(input: HTMLInputElement): number {
  const raw = input.getAttribute("max") ?? input.max;
  return Math.max(0, Math.floor(Number(raw) || 0));
}

/** Set the yard count to the server max. Does not build and does not fetch. */
export function pressBuildMax(button: HTMLElement): void {
  if (button.hasAttribute("disabled")) return;
  const shipId = button.getAttribute("data-ship-max");
  const defenseId = button.getAttribute("data-defense-max");
  const kind = shipId ? "ship" : defenseId ? "defense" : null;
  const id = shipId ?? defenseId;
  if (!kind || !id) return;
  const article = button.closest("article");
  if (!article) return;
  const input = article.querySelector<HTMLInputElement>(
    kind === "ship" ? "[data-ship-count]" : "[data-defense-count]",
  );
  const note = article.querySelector<HTMLElement>("[data-build-reason]");
  if (!input || !note) return;
  const mult = Number(button.getAttribute("data-cost-mult") ?? "1");
  const n = maxAffordableBuildCount({
    kind,
    id,
    have: {
      metal: Number(note.getAttribute("data-have-metal") ?? 0),
      crystal: Number(note.getAttribute("data-have-crystal") ?? 0),
      deuterium: Number(note.getAttribute("data-have-deuterium") ?? 0),
    },
    shipCostMult: Number.isFinite(mult) ? mult : 1,
  });
  if (n < 1) return;
  input.value = String(n);
  syncBuildCountReason(input);
}

export function pressFleetMax(button: HTMLElement): void {
  if (button.hasAttribute("disabled")) return;
  const id = button.getAttribute("data-fleet-max");
  if (!id) return;
  const form = button.closest("form") ?? button.parentElement;
  const input = form?.querySelector<HTMLInputElement>(`[data-fleet-count="${id}"]`);
  if (!input || input.hasAttribute("disabled")) return;
  writeInput(input, orbitCap(input));
}

export function pressFleetAll(button: HTMLElement): void {
  if (button.hasAttribute("disabled")) return;
  const form = button.closest("form");
  if (!form) return;
  for (const input of form.querySelectorAll<HTMLInputElement>("[data-fleet-count]")) {
    if (input.hasAttribute("disabled")) continue;
    writeInput(input, orbitCap(input));
  }
}

function cargoRoot(button: HTMLElement): HTMLElement | null {
  return button.closest<HTMLElement>("[data-cargo-cap]");
}

function cargoNumber(root: HTMLElement, name: string): number {
  return Number(root.getAttribute(name) ?? 0);
}

function cargoBox(root: ParentNode, resource: CargoResource): HTMLInputElement | null {
  const attr =
    resource === "metal"
      ? "[data-cargo-metal]"
      : resource === "crystal"
        ? "[data-cargo-crystal]"
        : "[data-cargo-deuterium]";
  return root.querySelector<HTMLInputElement>(attr);
}

function heldExcept(root: ParentNode, resource: CargoResource): number {
  const keys: CargoResource[] = ["metal", "crystal", "deuterium"];
  let sum = 0;
  for (const key of keys) {
    if (key === resource) continue;
    sum += Math.max(0, Math.floor(Number(cargoBox(root, key)?.value) || 0));
  }
  return sum;
}

export function pressCargoMax(button: HTMLElement): void {
  if (button.hasAttribute("disabled")) return;
  const resource = button.getAttribute("data-cargo-max") as CargoResource | null;
  if (resource !== "metal" && resource !== "crystal" && resource !== "deuterium") return;
  const root = cargoRoot(button);
  const input = root ? cargoBox(root, resource) : null;
  if (!root || !input || input.hasAttribute("disabled")) return;
  const n = cargoMaxAmount({
    resource,
    stock: cargoNumber(root, `data-stock-${resource}`),
    otherHeld: heldExcept(root, resource),
    capacity: cargoNumber(root, "data-cargo-cap"),
    reserve: cargoNumber(root, "data-cargo-fuel"),
  });
  writeInput(input, n);
}

export function pressCargoFill(button: HTMLElement): void {
  if (button.hasAttribute("disabled")) return;
  const root = cargoRoot(button);
  if (!root) return;
  const plan = fillCargoPlan({
    stock: {
      metal: cargoNumber(root, "data-stock-metal"),
      crystal: cargoNumber(root, "data-stock-crystal"),
      deuterium: cargoNumber(root, "data-stock-deuterium"),
    },
    capacity: cargoNumber(root, "data-cargo-cap"),
    reserve: cargoNumber(root, "data-cargo-fuel"),
  });
  for (const resource of ["metal", "crystal", "deuterium"] as const) {
    const input = cargoBox(root, resource);
    if (!input || input.hasAttribute("disabled")) continue;
    writeInput(input, plan[resource]);
  }
}
