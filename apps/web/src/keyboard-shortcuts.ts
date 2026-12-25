/**
 * Desktop keyboard shortcuts. Letters follow existing data-nav clicks.
 * Galaxy arrows click the same prev/next system buttons as the panel.
 */

import {
  isPageLetter,
  PAGE_LETTER_SHORTCUTS,
} from "./keyboard-shortcut-map";
import { session } from "./session";
import { commanderDossierOpenId } from "./ui/commander-dossier";
import { galaxyActionSheet } from "./ui/galaxy-action-sheet";
import type { NavPage } from "./ui/nav";
import { quickJumpListOpen, quickJumpPhoneOpen } from "./ui/quick-jump";
import { navigateTo, openAccountMenu } from "./ui/router";

export {
  galaxyShortcutHintHtml,
  keyboardShortcutsHelpHtml,
  PAGE_LETTER_SHORTCUTS,
} from "./keyboard-shortcut-map";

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

function overlayNodeOpen(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const el = node as {
    hasAttribute?: (name: string) => boolean;
    closest?: (selector: string) => unknown;
    getClientRects?: () => { length: number };
  };
  if (typeof el.hasAttribute === "function" && el.hasAttribute("hidden")) return false;
  if (typeof el.closest === "function" && el.closest("[hidden]")) return false;
  if (typeof el.getClientRects === "function" && el.getClientRects().length === 0) return false;
  return true;
}

export function shortcutOverlayOpen(doc: {
  querySelector?: (selector: string) => unknown;
  querySelectorAll?: (selector: string) => ArrayLike<unknown>;
} | null): boolean {
  if (session.phoneMoreOpen) return true;
  if (quickJumpListOpen() || quickJumpPhoneOpen()) return true;
  if (galaxyActionSheet()) return true;
  if (commanderDossierOpenId()) return true;
  if (!doc || typeof doc.querySelector !== "function") return false;
  if (overlayNodeOpen(doc.querySelector('[data-testid="whats-new"]'))) return true;
  if (overlayNodeOpen(doc.querySelector('[data-testid="report-subwindow"]'))) return true;
  if (overlayNodeOpen(doc.querySelector('[data-testid="commander-dossier"]'))) return true;
  if (overlayNodeOpen(doc.querySelector(".galaxy-action-sheet:not([hidden])"))) return true;
  if (typeof doc.querySelectorAll === "function") {
    const dialogs = doc.querySelectorAll('[role="dialog"][aria-modal="true"]');
    for (let i = 0; i < dialogs.length; i += 1) {
      if (overlayNodeOpen(dialogs[i])) return true;
    }
    return false;
  }
  return overlayNodeOpen(doc.querySelector('[role="dialog"][aria-modal="true"]'));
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
      // Call navigation directly; the step buttons are removed.
      void import("./main-actions-session").then(({ doGalaxyNav }) =>
        doGalaxyNav(action.dir),
      );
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
