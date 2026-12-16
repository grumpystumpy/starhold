/**
 * Update a live subtree from HTML without dropping focus, typed values,
 * or window scroll. Same-shaped trees are patched in place. A focused
 * node is not left beside the copy that replaces it.
 */

import { resyncBuildCounts } from "./render-chrome-rows";

export const QUANTITY_SELECTOR = [
  "[data-ship-count]",
  "[data-defense-count]",
  "[data-fleet-count]",
  "[data-cargo-metal]",
  "[data-cargo-crystal]",
  "[data-cargo-deuterium]",
].join(",");

function isFormControl(
  el: Node,
): el is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  );
}

function keepValue(el: Element): boolean {
  if (document.activeElement === el) return true;
  if (el instanceof HTMLElement && el.dataset.userEdited === "1") return true;
  if (el.matches(QUANTITY_SELECTOR)) return true;
  return false;
}

function nodeKey(el: Element): string | null {
  const testId = el.getAttribute("data-testid");
  if (
    testId &&
    testId !== "cost-tip" &&
    testId !== "info-tip" &&
    testId !== "message-kind" &&
    testId !== "message-category"
  ) {
    return `t:${testId}`;
  }
  if (el.id) return `i:${el.id}`;
  return null;
}

function skipAttr(current: Element, name: string): boolean {
  if (name === "value" || name === "checked" || name === "selected") {
    return keepValue(current);
  }
  return false;
}

export function syncChangedInputTypeValue(
  current: Pick<HTMLInputElement, "type" | "value">,
  next: Pick<HTMLInputElement, "type" | "value">,
): void {
  if (current.type !== next.type && current.value !== next.value) {
    current.value = next.value;
  }
}

function rootNode(node: Node): ParentNode | null {
  let current: Node | null = node;
  while (current.parentNode) current = current.parentNode;
  if ("querySelector" in current && typeof current.querySelector === "function") {
    return current as ParentNode;
  }
  return null;
}

/** Fresh HTML renders the rename box closed. Keep the pencil expanded while that details stays open. */
function keepControlledDetailsOpen(current: Element): boolean {
  if (current.getAttribute("aria-expanded") !== "true") return false;
  const id = current.getAttribute("aria-controls");
  if (!id || !/^[A-Za-z][\w-]*$/.test(id)) return false;
  const root = rootNode(current);
  const controlled = root?.querySelector(`#${CSS.escape(id)}`);
  if (!(controlled instanceof Element)) return false;
  let node: Node | null = controlled;
  while (node) {
    if (node instanceof Element && node.tagName === "DETAILS" && node.hasAttribute("open")) {
      return true;
    }
    node = node.parentNode;
  }
  return false;
}

function syncAttributes(current: Element, next: Element): void {
  const inputTypeChanged =
    current instanceof HTMLInputElement &&
    next instanceof HTMLInputElement &&
    current.type !== next.type;
  const nextNames = next.getAttributeNames();
  const nextSet = new Set(nextNames);
  for (const name of current.getAttributeNames()) {
    if (nextSet.has(name)) continue;
    if (name === "open" && current.tagName === "DETAILS") continue;
    // Client-only. The fresh HTML never includes it, and dropping it lets the
    // next poll wipe a value the commander typed.
    if (name === "data-user-edited") continue;
    if (name === "aria-expanded" && keepControlledDetailsOpen(current)) continue;
    if (
      skipAttr(current, name) &&
      !(inputTypeChanged && name === "value")
    ) continue;
    current.removeAttribute(name);
  }
  for (const name of nextNames) {
    if (
      skipAttr(current, name) &&
      !(inputTypeChanged && name === "value")
    ) continue;
    if (name === "aria-expanded" && keepControlledDetailsOpen(current)) continue;
    const value = next.getAttribute(name);
    if (value != null && current.getAttribute(name) !== value) {
      current.setAttribute(name, value);
    }
  }
  if (
    (keepValue(current) && !inputTypeChanged) ||
    !isFormControl(current) ||
    !isFormControl(next)
  ) return;
  if (
    inputTypeChanged &&
    current instanceof HTMLInputElement &&
    next instanceof HTMLInputElement
  ) {
    syncChangedInputTypeValue(current, next);
  }
  if (current instanceof HTMLSelectElement && next instanceof HTMLSelectElement) {
    if (current.value !== next.value) current.value = next.value;
    return;
  }
  if (
    current instanceof HTMLInputElement &&
    next instanceof HTMLInputElement &&
    (current.type === "checkbox" || current.type === "radio")
  ) {
    if (current.checked !== next.checked) current.checked = next.checked;
    return;
  }
  if ("value" in current && "value" in next && current.value !== next.value) {
    current.value = next.value;
  }
}

function sameShape(a: Node, b: Node): boolean {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType !== Node.ELEMENT_NODE) return true;
  if (!(a instanceof Element) || !(b instanceof Element)) return false;
  if (a.tagName !== b.tagName) return false;
  if (a.childNodes.length !== b.childNodes.length) return false;
  for (let i = 0; i < a.childNodes.length; i++) {
    if (!sameShape(a.childNodes[i]!, b.childNodes[i]!)) return false;
  }
  return true;
}

function patchInPlace(current: Node, next: Node): void {
  if (current.nodeType === Node.TEXT_NODE && next.nodeType === Node.TEXT_NODE) {
    if (current.textContent !== next.textContent) {
      current.textContent = next.textContent;
    }
    return;
  }
  if (!(current instanceof Element) || !(next instanceof Element)) return;
  syncAttributes(current, next);
  const count = current.childNodes.length;
  for (let i = 0; i < count; i++) {
    patchInPlace(current.childNodes[i]!, next.childNodes[i]!);
  }
}

function classNameOf(el: Element): string {
  return el.getAttribute("class") ?? "";
}

/** Keyless sibling at the cursor with the same tag and class. */
function positionalKeyless(cursor: ChildNode | null, next: Element): Element | null {
  let node: ChildNode | null = cursor;
  while (node && node.nodeType === Node.TEXT_NODE) node = node.nextSibling;
  if (!(node instanceof Element)) return null;
  if (nodeKey(node)) return null;
  if (node.tagName !== next.tagName) return null;
  if (classNameOf(node) !== classNameOf(next)) return null;
  return node;
}

function adoptMatched(
  parent: Element,
  match: Element,
  next: Element,
  cursor: ChildNode | null,
): ChildNode | null {
  if (sameShape(match, next)) patchInPlace(match, next);
  else morphElement(match, next);
  if (match !== cursor) parent.insertBefore(match, cursor);
  return match.nextSibling;
}

function eachControl(
  node: Node,
  fn: (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => void,
): void {
  if (isFormControl(node)) fn(node);
  if (!(node instanceof Element)) return;
  for (const el of node.querySelectorAll("input, textarea, select")) {
    if (isFormControl(el)) fn(el);
  }
}

/** Copy typed values onto the replacement before a stale focused subtree is removed. */
function transplantKeptControls(from: Node, into: ParentNode): void {
  if (!(from instanceof Element) || !(into instanceof Element)) return;
  eachControl(from, (el) => {
    if (!keepValue(el)) return;
    const selector = focusSelector(el);
    if (!selector) return;
    for (const dest of into.querySelectorAll(selector)) {
      if (dest === el || from.contains(dest) || !isFormControl(dest)) continue;
      if (el instanceof HTMLElement && dest instanceof HTMLElement && el.dataset.userEdited === "1") {
        dest.dataset.userEdited = "1";
      }
      if (
        el instanceof HTMLInputElement &&
        dest instanceof HTMLInputElement &&
        (el.type === "checkbox" || el.type === "radio")
      ) {
        dest.checked = el.checked;
      } else {
        dest.value = el.value;
      }
      return;
    }
  });
}

function morphChildren(parent: Element, nextParent: Element): void {
  const nextChildren = [...nextParent.childNodes];
  const keyed = new Map<string, Element>();
  for (const child of parent.children) {
    const key = nodeKey(child);
    if (key && !keyed.has(key)) keyed.set(key, child);
  }

  let cursor: ChildNode | null = parent.firstChild;
  for (const next of nextChildren) {
    if (next instanceof Element) {
      const key = nodeKey(next);
      const keyedMatch = key ? keyed.get(key) : undefined;
      if (key && keyedMatch && keyedMatch.tagName === next.tagName) {
        keyed.delete(key);
        cursor = adoptMatched(parent, keyedMatch, next, cursor);
        continue;
      }
      const positional = key ? null : positionalKeyless(cursor, next);
      if (positional) {
        cursor = adoptMatched(parent, positional, next, cursor);
        continue;
      }
      parent.insertBefore(next.cloneNode(true), cursor);
      continue;
    }
    if (
      cursor &&
      cursor.nodeType === Node.TEXT_NODE &&
      next.nodeType === Node.TEXT_NODE
    ) {
      if (cursor.textContent !== next.textContent) {
        cursor.textContent = next.textContent;
      }
      cursor = cursor.nextSibling;
      continue;
    }
    parent.insertBefore(document.createTextNode(next.textContent ?? ""), cursor);
  }
  while (cursor) {
    const next = cursor.nextSibling;
    transplantKeptControls(cursor, parent);
    cursor.remove();
    cursor = next;
  }
}

function morphElement(current: Element, next: Element): void {
  if (current.tagName !== next.tagName) {
    const replacement = next.cloneNode(true);
    if (replacement instanceof Element) transplantKeptControls(current, replacement);
    current.replaceWith(replacement);
    return;
  }
  syncAttributes(current, next);
  morphChildren(current, next);
}

function focusSelector(el: Element): string | null {
  const testId = el.getAttribute("data-testid");
  if (testId) return `[data-testid="${CSS.escape(testId)}"]`;
  if (el.id) return `#${CSS.escape(el.id)}`;
  return null;
}

/** Replace `host`'s children from an HTML string without dropping focus or scroll. */
export function morphHtml(host: Element, html: string): void {
  const scrollX = window.scrollX;
  const scrollY = window.scrollY;
  const app = document.querySelector("#app");
  const appTop = app instanceof HTMLElement ? app.scrollTop : 0;
  const hostTop = host instanceof HTMLElement ? host.scrollTop : 0;
  const active = document.activeElement;
  const selector =
    active instanceof Element && host.contains(active) ? focusSelector(active) : null;
  let value: string | null = null;
  let selStart: number | null = null;
  let selEnd: number | null = null;
  if (
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement
  ) {
    value = active.value;
    try {
      selStart = active.selectionStart;
      selEnd = active.selectionEnd;
    } catch {
      selStart = null;
      selEnd = null;
    }
  }

  const template = document.createElement("template");
  template.innerHTML = html;
  const staging = document.createElement("div");
  staging.append(...template.content.childNodes);

  if (
    host.childNodes.length === staging.childNodes.length &&
    [...host.childNodes].every((node, i) => sameShape(node, staging.childNodes[i]!))
  ) {
    const count = host.childNodes.length;
    for (let i = 0; i < count; i++) {
      patchInPlace(host.childNodes[i]!, staging.childNodes[i]!);
    }
  } else {
    morphChildren(host, staging);
  }

  if (selector) {
    const again = host.querySelector(selector);
    if (again instanceof HTMLElement && document.activeElement !== again) {
      again.focus({ preventScroll: true });
    }
    if (
      value != null &&
      (again instanceof HTMLInputElement || again instanceof HTMLTextAreaElement)
    ) {
      if (again.value !== value) again.value = value;
      if (selStart != null && selEnd != null) {
        try {
          again.setSelectionRange(selStart, selEnd);
        } catch {
          /* number inputs */
        }
      }
    }
  }
  if (window.scrollX !== scrollX || window.scrollY !== scrollY) {
    window.scrollTo(scrollX, scrollY);
  }
  if (app instanceof HTMLElement && app.scrollTop !== appTop) app.scrollTop = appTop;
  if (host instanceof HTMLElement && host.scrollTop !== hostTop) host.scrollTop = hostTop;
  resyncBuildCounts(host);
}
