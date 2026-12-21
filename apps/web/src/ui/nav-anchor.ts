import { isNavShortcutAnchor } from "./nav";

let pendingAnchor: string | null = null;

export function setPendingNavAnchor(anchor: string | null): void {
  pendingAnchor = isNavShortcutAnchor(anchor) ? anchor : null;
}

export function pendingNavAnchor(): string | null {
  return pendingAnchor;
}

/** Scroll to a shortcut target after the page that owns it has painted. */
export function applyPendingNavAnchor(root: ParentNode): void {
  if (!pendingAnchor) return;
  const id = pendingAnchor;
  pendingAnchor = null;
  if (!/^[A-Za-z][\w-]*$/.test(id)) return;
  const el = root.querySelector<HTMLElement>(`#${id}`);
  if (!el) return;
  if (typeof el.scrollIntoView !== "function") return;
  const reduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({
    block: "start",
    behavior: reduced ? "auto" : "smooth",
  });
}
