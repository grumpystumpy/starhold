/**
 * Shortcut letters and Help/Galaxy copy. Kept free of session so page
 * renderers can import it in offline tests.
 */

import { NAV_LABELS, type NavPage } from "./ui/nav";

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

export function isPageLetter(value: string): value is PageLetter {
  return Object.prototype.hasOwnProperty.call(PAGE_LETTER_SHORTCUTS, value);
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
