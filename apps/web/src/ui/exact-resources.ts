import { exactResourceLine } from "./format";
import { collapseTips } from "./render-tooltips";

/** Live stock text for one resource. The bar and the countdown tick both call this. */
export function writeExactResource(
  scope: ParentNode,
  cls: string,
  amount: number,
  cap: number,
  perHour: number,
): void {
  if (typeof scope.querySelector !== "function") return;
  const exact = scope.querySelector(`[data-testid="res-${cls}"] .res-exact-figures`);
  if (exact) exact.textContent = exactResourceLine(amount, cap, perHour);
}

function listElements(scope: ParentNode, selector: string): HTMLElement[] {
  if (typeof scope.querySelectorAll !== "function") return [];
  return [...scope.querySelectorAll<HTMLElement>(selector)];
}

function exactPanel(scope: ParentNode, res: Element): HTMLElement | null {
  const id = res.getAttribute("aria-controls");
  if (!id || typeof scope.querySelector !== "function") return null;
  const panel = scope.querySelector(`#${CSS.escape(id)}`);
  return panel instanceof HTMLElement ? panel : null;
}

/** Pin the exact-amount line under the resource bar so the bar itself does not grow. */
export function placeExactPopover(panel: HTMLElement): void {
  const bar = panel.closest(".resource-bar");
  if (!(bar instanceof HTMLElement)) return;
  const rect = bar.getBoundingClientRect();
  const margin = 8;
  const left = Math.max(margin, rect.left);
  const width = Math.max(0, Math.min(rect.width, window.innerWidth - left - margin));
  panel.style.left = `${Math.round(left)}px`;
  panel.style.top = `${Math.round(rect.bottom + 6)}px`;
  panel.style.width = `${Math.round(width)}px`;
}

export function closeExactAmounts(scope: ParentNode): boolean {
  const open = listElements(scope, '[data-res-exact][aria-expanded="true"]');
  for (const el of open) {
    el.setAttribute("aria-expanded", "false");
    const panel = exactPanel(scope, el);
    if (!panel) continue;
    panel.hidden = true;
    panel.style.left = "";
    panel.style.top = "";
    panel.style.width = "";
  }
  return open.length > 0;
}

export function toggleExactResource(scope: ParentNode, res: HTMLElement): void {
  const wasOpen = res.getAttribute("aria-expanded") === "true";
  closeExactAmounts(scope);
  collapseTips(scope);
  if (wasOpen) return;
  res.setAttribute("aria-expanded", "true");
  const panel = exactPanel(scope, res);
  if (!panel) return;
  panel.hidden = false;
  placeExactPopover(panel);
}

export function repositionOpenExact(scope: ParentNode): void {
  const open = scope.querySelector?.('[data-res-exact][aria-expanded="true"]');
  if (!(open instanceof HTMLElement)) return;
  const panel = exactPanel(scope, open);
  if (!panel || panel.hidden) return;
  placeExactPopover(panel);
}
