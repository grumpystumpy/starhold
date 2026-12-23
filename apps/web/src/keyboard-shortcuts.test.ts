import "./test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  galaxyShortcutHintHtml,
  keyboardShortcutsHelpHtml,
  PAGE_LETTER_SHORTCUTS,
} from "./keyboard-shortcut-map";
import {
  isShortcutEditableTarget,
  resolveKeyboardShortcut,
  shortcutOverlayOpen,
  type ShortcutResolveInput,
} from "./keyboard-shortcuts";
import { helpPageHtml } from "./ui/render-help";
import { onShellKeydown } from "./main-handlers-click";
import { session } from "./session";

const clickSource = readFileSync(
  fileURLToPath(new URL("./main-handlers-click.ts", import.meta.url)),
  "utf8",
);

function base(extra: Partial<ShortcutResolveInput> = {}): ShortcutResolveInput {
  return {
    key: "g",
    editable: false,
    signedIn: true,
    overlayOpen: false,
    page: "overview",
    ...extra,
  };
}

describe("desktop keyboard shortcuts", () => {
  it("maps letters to the main pages and keeps the chosen keys unique", () => {
    const letters = Object.keys(PAGE_LETTER_SHORTCUTS);
    assert.deepEqual(letters, ["o", "b", "d", "y", "r", "f", "g", "m"]);
    assert.equal(new Set(letters).size, letters.length);
    assert.equal(resolveKeyboardShortcut(base({ key: "o" })).type, "page");
    assert.deepEqual(resolveKeyboardShortcut(base({ key: "O" })), {
      type: "page",
      page: "overview",
    });
    assert.deepEqual(resolveKeyboardShortcut(base({ key: "b" })), {
      type: "page",
      page: "buildings",
    });
    assert.deepEqual(resolveKeyboardShortcut(base({ key: "d" })), {
      type: "page",
      page: "defenses",
    });
    assert.deepEqual(resolveKeyboardShortcut(base({ key: "y" })), {
      type: "page",
      page: "shipyard",
    });
    assert.deepEqual(resolveKeyboardShortcut(base({ key: "r" })), {
      type: "page",
      page: "research",
    });
    assert.deepEqual(resolveKeyboardShortcut(base({ key: "f" })), {
      type: "page",
      page: "fleet",
    });
    assert.deepEqual(resolveKeyboardShortcut(base({ key: "g" })), {
      type: "page",
      page: "galaxy",
    });
    assert.deepEqual(resolveKeyboardShortcut(base({ key: "m" })), {
      type: "page",
      page: "messages",
    });
    assert.deepEqual(resolveKeyboardShortcut(base({ key: "?" })), { type: "help" });
    assert.deepEqual(resolveKeyboardShortcut(base({ key: "h" })), { type: "help" });
  });

  it("hops systems with arrows only on Galaxy", () => {
    assert.deepEqual(
      resolveKeyboardShortcut(base({ key: "ArrowLeft", page: "galaxy" })),
      { type: "galaxy", dir: "prev" },
    );
    assert.deepEqual(
      resolveKeyboardShortcut(base({ key: "ArrowRight", page: "galaxy" })),
      { type: "galaxy", dir: "next" },
    );
    assert.deepEqual(
      resolveKeyboardShortcut(base({ key: "ArrowLeft", page: "overview" })),
      { type: "none" },
    );
    assert.deepEqual(
      resolveKeyboardShortcut(base({ key: "ArrowRight", page: "fleet" })),
      { type: "none" },
    );
    assert.deepEqual(
      resolveKeyboardShortcut(base({ key: "ArrowUp", page: "galaxy" })),
      { type: "none" },
    );
  });

  it("ignores typing targets, modifiers, overlays, repeats, and signed-out screens", () => {
    assert.equal(resolveKeyboardShortcut(base({ editable: true })).type, "none");
    assert.equal(resolveKeyboardShortcut(base({ ctrlKey: true })).type, "none");
    assert.equal(resolveKeyboardShortcut(base({ metaKey: true })).type, "none");
    assert.equal(resolveKeyboardShortcut(base({ altKey: true })).type, "none");
    assert.equal(resolveKeyboardShortcut(base({ overlayOpen: true })).type, "none");
    assert.equal(
      resolveKeyboardShortcut(base({ key: "ArrowRight", page: "galaxy", overlayOpen: true })).type,
      "none",
    );
    assert.equal(resolveKeyboardShortcut(base({ signedIn: false })).type, "none");
    assert.equal(resolveKeyboardShortcut(base({ repeat: true })).type, "none");
    assert.equal(
      resolveKeyboardShortcut(base({ key: "ArrowRight", page: "galaxy", repeat: true })).type,
      "galaxy",
    );
  });

  it("treats inputs, textareas, selects, and editable nodes as typing targets", () => {
    assert.equal(isShortcutEditableTarget({ tagName: "INPUT" }), true);
    assert.equal(isShortcutEditableTarget({ tagName: "TEXTAREA" }), true);
    assert.equal(isShortcutEditableTarget({ tagName: "SELECT" }), true);
    assert.equal(isShortcutEditableTarget({ tagName: "DIV", isContentEditable: true }), true);
    assert.equal(
      isShortcutEditableTarget({
        tagName: "SPAN",
        closest: (sel: string) => (sel.includes("input") ? {} : null),
      }),
      true,
    );
    assert.equal(isShortcutEditableTarget({ tagName: "BUTTON" }), false);
    assert.equal(isShortcutEditableTarget(null), false);
  });

  it("does not treat a closed phone More sheet as an open dialog", () => {
    session.phoneMoreOpen = false;
    const closedSheet = {
      hasAttribute: (name: string) => name === "hidden" ? false : false,
      closest: (sel: string) => (sel === "[hidden]" ? {} : null),
      getClientRects: () => ({ length: 0 }),
    };
    assert.equal(
      shortcutOverlayOpen({
        querySelector: () => null,
        querySelectorAll: () => [closedSheet],
      }),
      false,
    );
    const openSheet = {
      hasAttribute: () => false,
      closest: () => null,
      getClientRects: () => ({ length: 1 }),
    };
    assert.equal(
      shortcutOverlayOpen({
        querySelector: () => null,
        querySelectorAll: () => [openSheet],
      }),
      true,
    );
  });

  it("leaves Escape, Tab, Enter, and Space alone", () => {
    assert.equal(resolveKeyboardShortcut(base({ key: "Escape" })).type, "none");
    assert.equal(resolveKeyboardShortcut(base({ key: "Tab" })).type, "none");
    assert.equal(resolveKeyboardShortcut(base({ key: "Enter" })).type, "none");
    assert.equal(resolveKeyboardShortcut(base({ key: " " })).type, "none");
  });

  it("lists the shortcuts in Help and hints them on Galaxy", () => {
    const help = helpPageHtml();
    const list = keyboardShortcutsHelpHtml();
    assert.match(help, /data-testid="help-shortcuts"/);
    assert.match(help, /Keyboard shortcuts/);
    assert.match(list, /<kbd>O<\/kbd> Overview/);
    assert.match(list, /<kbd>B<\/kbd> Buildings/);
    assert.match(list, /<kbd>D<\/kbd> Defenses/);
    assert.match(list, /<kbd>Y<\/kbd> Shipyard/);
    assert.match(list, /<kbd>R<\/kbd> Research/);
    assert.match(list, /<kbd>F<\/kbd> Fleet/);
    assert.match(list, /<kbd>G<\/kbd> Galaxy/);
    assert.match(list, /<kbd>M<\/kbd> Messages/);
    assert.match(list, /<kbd>H<\/kbd> or <kbd>\?<\/kbd> Help/);
    assert.match(list, /Previous or next system on Galaxy/);
    assert.match(galaxyShortcutHintHtml(), /data-testid="galaxy-shortcut-hint"/);
    assert.match(galaxyShortcutHintHtml(), /Arrow keys hop systems/);
  });

  it("hooks the existing shell keydown listener and keeps Escape on onShellKeydown", () => {
    assert.match(clickSource, /handleAppKeyboardShortcut\(ev\)/);
    assert.match(clickSource, /onShellKeydown\(ev\)/);
    session.phoneMoreOpen = true;
    let prevented = false;
    onShellKeydown({
      key: "Escape",
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(prevented, true);
    assert.equal(session.phoneMoreOpen, false);
    onShellKeydown({
      key: "g",
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(session.phoneMoreOpen, false);
  });
});
