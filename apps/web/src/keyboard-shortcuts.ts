/**
 * Desktop keyboard shortcuts. Letters follow existing data-nav clicks.
 * Galaxy arrows click the same prev/next system buttons as the panel.
 */

import { session } from "./session";
import { commanderDossierOpenId } from "./ui/commander-dossier";
import { galaxyActionSheet } from "./ui/galaxy-action-sheet";
import { NAV_LABELS, type NavPage } from "./ui/nav";
import { quickJumpListOpen, quickJumpPhoneOpen } from "./ui/quick-jump";
import { navigateTo, openAccountMenu } from "./ui/router";

export const PAGE_LETTER_SHORTCUTS = {
  o: "overview",
  b: "buildings",
  d: "defenses",
  y: "shipyard",
  r: "research",
  f: "fleet",
  g: "galaxy",
  m: "messages",
} as const satisfies Record<string, NavPage>;

export type PageLetter = keyof typeof PAGE_LETTER_SHORTCUTS;

export type ShortcutAction =
  | { type: "none" }
  | { type: "page"; page: NavPage }
  | { type: "galaxy"; dir: "prev" | "next" }
  | { type: "help" };

export type ShortcutResolveInput = {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  editable: boolean;
  signedIn: boolean;
  overlayOpen: boolean;
  page: string;
};

const NONE: ShortcutAction = { type: "none" };

export function isPageLetter(value: string): value is PageLetter {
  return Object.prototype.hasOwnProperty.call(PAGE_LETTER_SHORTCUTS, value);
}

export function isShortcutEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  };
  const tag = (el.tagName ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  if (typeof el.closest !== "function") return false;
  return Boolean(
    el.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']"),
  );
}

export function shortcutOverlayOpen(doc: {
  querySelector?: (selector: string) => unknown;
} | null): boolean {
  if (session.phoneMoreOpen) return true;
  if (quickJumpListOpen() || quickJumpPhoneOpen()) return true;
  if (galaxyActionSheet()) return true;
  if (commanderDossierOpenId()) return true;
  if (!doc || typeof doc.querySelector !== "function") return false;
  if (doc.querySelector('[data-testid="whats-new"]')) return true;
  if (doc.querySelector('[data-testid="report-subwindow"]')) return true;
  if (doc.querySelector('[data-testid="commander-dossier"]')) return true;
  if (doc.querySelector(".galaxy-action-sheet:not([hidden])")) return true;
  if (doc.querySelector('[role="dialog"][aria-modal="true"]:not([hidden])')) return true;
  return false;
}

export function resolveKeyboardShortcut(input: ShortcutResolveInput): ShortcutAction {
  if (!input.signedIn || input.editable || input.overlayOpen) return NONE;
  if (input.ctrlKey || input.metaKey || input.altKey) return NONE;
  if (input.key === "Escape" || input.key === "Tab" || input.key === "Enter" || input.key === " ") {
    return NONE;
  }
  if (input.key === "?" || input.key === "h" || input.key === "H") {
    return { type: "help" };
  }
  if (input.key === "ArrowLeft" || input.key === "ArrowRight") {
    if (input.page !== "galaxy") return NONE;
    return { type: "galaxy", dir: input.key === "ArrowLeft" ? "prev" : "next" };
  }
  if (input.repeat) return NONE;
  const letter = input.key.length === 1 ? input.key.toLowerCase() : "";
  if (!isPageLetter(letter)) return NONE;
  return { type: "page", page: PAGE_LETTER_SHORTCUTS[letter] };
}

function clickExisting(selector: string): boolean {
  const doc = globalThis.document;
  if (!doc || typeof doc.querySelector !== "function") return false;
  const el = doc.querySelector(selector);
  if (!el || typeof el !== "object") return false;
  const node = el as { disabled?: boolean; click?: () => void };
  if (node.disabled) return false;
  if (typeof node.click !== "function") return false;
  node.click();
  return true;
}

export function applyShortcutAction(action: ShortcutAction): boolean {
  switch (action.type) {
    case "none":
      return false;
    case "page":
      if (!clickExisting(`[data-nav="${action.page}"]`)) navigateTo(action.page);
      return true;
    case "galaxy":
      if (!clickExisting(`[data-galaxy-nav="${action.dir}"]`)) return false;
      return true;
    case "help":
      if (!clickExisting('[data-account-nav="help"]')) openAccountMenu("help");
      return true;
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

export function handleAppKeyboardShortcut(ev: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  defaultPrevented?: boolean;
  target: EventTarget | null;
  preventDefault(): void;
}): boolean {
  if (ev.defaultPrevented) return false;
  const action = resolveKeyboardShortcut({
    key: ev.key,
    ctrlKey: ev.ctrlKey,
    metaKey: ev.metaKey,
    altKey: ev.altKey,
    repeat: ev.repeat,
    editable: isShortcutEditableTarget(ev.target),
    signedIn: session.view != null && !session.saveProgressOpen,
    overlayOpen: shortcutOverlayOpen(
      typeof document === "undefined" ? null : document,
    ),
    page: session.accountMenu ? "" : session.activePage,
  });
  if (action.type === "none") return false;
  ev.preventDefault();
  return applyShortcutAction(action);
}

export function galaxyShortcutHintHtml(): string {
  return `<p class="galaxy-shortcut-hint hint" data-testid="galaxy-shortcut-hint">Arrow keys hop systems. Letter keys open pages. Press ? for the list.</p>`;
}

export function keyboardShortcutsHelpHtml(): string {
  const rows = (Object.entries(PAGE_LETTER_SHORTCUTS) as [PageLetter, NavPage][])
    .map(([letter, page]) => {
      const key = letter.toUpperCase();
      return `<li><kbd>${key}</kbd> ${NAV_LABELS[page]}</li>`;
    })
    .join("");
  return `
      <h3>Keyboard shortcuts</h3>
      <p data-testid="help-shortcuts-note">On a desktop keyboard, these keys work while you are in the game. They stay quiet while you type, while a dialog is open, and on the join screen.</p>
      <ul class="help-shortcut-list" data-testid="help-shortcuts">
        ${rows}
        <li><kbd>H</kbd> or <kbd>?</kbd> Help</li>
        <li><kbd>←</kbd> <kbd>→</kbd> Previous or next system on Galaxy</li>
      </ul>`;
}
