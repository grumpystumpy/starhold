/**
 * Tiny HTML document for morph tests. No timers. Uninstall drops the globals
 * so the test process can exit.
 */

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "source", "track", "wbr",
]);

type MutRecord = {
  type: "childList";
  target: DomNode;
  addedNodes: DomNode[];
  removedNodes: DomNode[];
};

type ObserverReg = {
  obs: DomMutationObserver;
  target: DomNode;
  subtree: boolean;
  childList: boolean;
};

const observers: ObserverReg[] = [];
let flushScheduled = false;

function notify(target: DomNode, added: DomNode[], removed: DomNode[]): void {
  if (added.length === 0 && removed.length === 0) return;
  let pending = false;
  for (const reg of observers) {
    if (!reg.childList || !reg.obs.connected) continue;
    let hit = false;
    let node: DomNode | null = target;
    while (node) {
      if (node === reg.target) {
        hit = true;
        break;
      }
      if (!reg.subtree) break;
      node = node.parentNode;
    }
    if (!hit) continue;
    reg.obs.records.push({
      type: "childList",
      target,
      addedNodes: added.slice(),
      removedNodes: removed.slice(),
    });
    pending = true;
  }
  if (!pending || flushScheduled) return;
  flushScheduled = true;
  queueMicrotask(() => {
    flushScheduled = false;
    for (const reg of observers) {
      if (reg.obs.connected) reg.obs.flush();
    }
  });
}

class DomMutationObserver {
  records: MutRecord[] = [];
  connected = true;
  constructor(private readonly cb: (records: MutRecord[]) => void) {}

  observe(target: DomNode, options: { childList?: boolean; subtree?: boolean }): void {
    observers.push({
      obs: this,
      target,
      subtree: options.subtree === true,
      childList: options.childList === true,
    });
  }

  disconnect(): void {
    this.connected = false;
    for (let i = observers.length - 1; i >= 0; i--) {
      if (observers[i]!.obs === this) observers.splice(i, 1);
    }
  }

  takeRecords(): MutRecord[] {
    const records = this.records;
    this.records = [];
    return records;
  }

  flush(): void {
    if (this.records.length === 0) return;
    const records = this.takeRecords();
    this.cb(records);
  }
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|quot|apos|#39|lt|gt|amp);/g, (all, token: string) => {
    if (token === "quot") return '"';
    if (token === "apos" || token === "#39") return "'";
    if (token === "lt") return "<";
    if (token === "gt") return ">";
    if (token === "amp") return "&";
    if (token.startsWith("#x")) return String.fromCodePoint(Number.parseInt(token.slice(2), 16));
    return String.fromCodePoint(Number.parseInt(token.slice(1), 10));
  });
}

function cssEscape(value: string): string {
  return value.replace(/(["\\])/g, "\\$1");
}

function cssUnescape(value: string): string {
  return value.replace(/\\(.)/g, "$1");
}

export class DomNode {
  static ELEMENT_NODE = 1;
  static TEXT_NODE = 3;
  static DOCUMENT_NODE = 9;
  static DOCUMENT_FRAGMENT_NODE = 11;
  nodeType = 0;
  parentNode: DomNode | null = null;
  childNodes: DomNode[] = [];
  textContent = "";

  get nextSibling(): DomNode | null {
    if (!this.parentNode) return null;
    const index = this.parentNode.childNodes.indexOf(this);
    return this.parentNode.childNodes[index + 1] ?? null;
  }

  get firstChild(): DomNode | null {
    return this.childNodes[0] ?? null;
  }

  get isConnected(): boolean {
    let node: DomNode | null = this;
    while (node) {
      if (node === activeDocument) return true;
      node = node.parentNode;
    }
    return false;
  }

  detach(): void {
    const parent = this.parentNode;
    if (!parent) return;
    const index = parent.childNodes.indexOf(this);
    if (index >= 0) parent.childNodes.splice(index, 1);
    this.parentNode = null;
  }

  remove(): void {
    const parent = this.parentNode;
    if (!parent) return;
    this.detach();
    notify(parent, [], [this]);
  }

  insertBefore(node: DomNode, ref: DomNode | null): DomNode {
    if (node === ref) return node;
    const moving = node.parentNode != null;
    if (moving) node.detach();
    const at = ref && ref.parentNode === this ? this.childNodes.indexOf(ref) : this.childNodes.length;
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, node);
    node.parentNode = this;
    if (!moving) notify(this, [node], []);
    return node;
  }

  append(...nodes: DomNode[]): void {
    for (const node of nodes) this.insertBefore(node, null);
  }

  contains(node: DomNode | null): boolean {
    let current: DomNode | null = node;
    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }
    return false;
  }

  cloneNode(deep = false): DomNode {
    const copy = new DomNode();
    copy.nodeType = this.nodeType;
    copy.textContent = this.textContent;
    if (deep) {
      for (const child of this.childNodes) copy.append(child.cloneNode(true));
    }
    return copy;
  }
}

export class DomText extends DomNode {
  override nodeType = 3;
  constructor(text: string) {
    super();
    this.textContent = text;
  }

  override cloneNode(): DomText {
    return new DomText(this.textContent);
  }
}

export class DomFragment extends DomNode {
  override nodeType = 11;
}

export class DomElement extends DomNode {
  override nodeType = 1;
  readonly tagName: string;
  readonly attrs = new Map<string, string>();
  content: DomFragment | null = null;

  constructor(tag: string) {
    super();
    this.tagName = tag.toUpperCase();
  }

  get id(): string {
    return this.getAttribute("id") ?? "";
  }

  set id(value: string) {
    this.setAttribute("id", value);
  }

  get className(): string {
    return this.getAttribute("class") ?? "";
  }

  get children(): DomElement[] {
    return this.childNodes.filter((node): node is DomElement => node instanceof DomElement);
  }

  get dataset(): Record<string, string | undefined> {
    const el = this;
    return new Proxy({} as Record<string, string | undefined>, {
      get(_target, prop) {
        if (typeof prop !== "string") return undefined;
        const attr = `data-${prop.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
        return el.getAttribute(attr) ?? undefined;
      },
      set(_target, prop, value) {
        if (typeof prop !== "string") return false;
        const attr = `data-${prop.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
        el.setAttribute(attr, String(value));
        return true;
      },
    });
  }

  getAttribute(name: string): string | null {
    const key = name.toLowerCase();
    return this.attrs.has(key) ? this.attrs.get(key)! : null;
  }

  getAttributeNames(): string[] {
    return [...this.attrs.keys()];
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name.toLowerCase());
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name.toLowerCase(), String(value));
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name.toLowerCase());
  }

  matches(selector: string): boolean {
    return selector.split(",").some((part) => matchesOne(this, part.trim()));
  }

  querySelector(selector: string): DomElement | null {
    return queryAll(this, selector)[0] ?? null;
  }

  querySelectorAll(selector: string): DomElement[] {
    return queryAll(this, selector);
  }

  set innerHTML(html: string) {
    if (this.tagName === "TEMPLATE") {
      const fragment = new DomFragment();
      parseHtml(html, fragment);
      this.content = fragment;
      return;
    }
    this.childNodes.splice(0, this.childNodes.length);
    parseHtml(html, this);
  }

  focus(_options?: { preventScroll?: boolean }): void {
    if (activeDocument) activeDocument.activeElement = this;
  }

  override cloneNode(deep = false): DomElement {
    const copy = createElement(this.tagName);
    for (const [name, value] of this.attrs) copy.setAttribute(name, value);
    if (this.content && copy.content) {
      for (const child of this.content.childNodes) copy.content.append(child.cloneNode(true));
    }
    if (deep) {
      for (const child of this.childNodes) copy.append(child.cloneNode(true));
    }
    return copy;
  }
}

export class DomHTMLElement extends DomElement {
  scrollTop = 0;
}

class DomFormControl extends DomHTMLElement {
  valueDirty = false;
  valueState = "";
  checked = false;
  selectionStart: number | null = null;
  selectionEnd: number | null = null;

  get type(): string {
    return (this.getAttribute("type") ?? "text").toLowerCase();
  }

  set type(value: string) {
    this.setAttribute("type", value);
  }

  get value(): string {
    if (this.valueDirty) return this.valueState;
    return this.getAttribute("value") ?? "";
  }

  set value(value: string) {
    this.valueDirty = true;
    this.valueState = String(value);
  }

  setSelectionRange(start: number, end: number): void {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  override cloneNode(deep = false): DomFormControl {
    const copy = super.cloneNode(deep) as DomFormControl;
    copy.valueDirty = this.valueDirty;
    copy.valueState = this.valueState;
    copy.checked = this.checked;
    copy.selectionStart = this.selectionStart;
    copy.selectionEnd = this.selectionEnd;
    return copy;
  }
}

class DomInput extends DomFormControl {}
class DomTextArea extends DomFormControl {}
class DomSelect extends DomFormControl {}

function createElement(tag: string): DomElement {
  const name = tag.toLowerCase();
  if (name === "input") return new DomInput(name);
  if (name === "textarea") return new DomTextArea(name);
  if (name === "select") return new DomSelect(name);
  const el = new DomHTMLElement(name);
  if (name === "template") el.content = new DomFragment();
  return el;
}

function matchesOne(el: DomElement, selector: string): boolean {
  if (!selector) return false;
  if (selector.startsWith("[") && selector.endsWith("]")) {
    const body = selector.slice(1, -1);
    const eq = body.indexOf("=");
    if (eq < 0) return el.hasAttribute(body);
    const name = body.slice(0, eq).trim();
    let value = body.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return el.getAttribute(name) === cssUnescape(value);
  }
  if (selector.startsWith("#")) return el.id === cssUnescape(selector.slice(1));
  if (selector.startsWith(".")) {
    const cls = selector.slice(1);
    return el.className.split(/\s+/).includes(cls);
  }
  const tagEnd = selector.search(/[#.[]/);
  const tag = (tagEnd < 0 ? selector : selector.slice(0, tagEnd)).toUpperCase();
  if (tag && el.tagName !== tag) return false;
  return tagEnd < 0 ? true : matchesOne(el, selector.slice(tagEnd));
}

function queryAll(root: DomNode, selector: string): DomElement[] {
  const out: DomElement[] = [];
  const walk = (node: DomNode) => {
    for (const child of node.childNodes) {
      if (child instanceof DomElement) {
        if (child.matches(selector)) out.push(child);
        walk(child);
      }
    }
  };
  walk(root);
  return out;
}

function parseHtml(html: string, parent: DomNode): void {
  const stack: DomNode[] = [parent];
  let i = 0;
  while (i < html.length) {
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html[i] !== "<") {
      const end = html.indexOf("<", i);
      const raw = html.slice(i, end < 0 ? html.length : end);
      i = end < 0 ? html.length : end;
      if (raw.length > 0) stack[stack.length - 1]!.append(new DomText(decodeEntities(raw)));
      continue;
    }
    if (html[i + 1] === "/") {
      const end = html.indexOf(">", i);
      const name = html.slice(i + 2, end < 0 ? html.length : end).trim().toLowerCase();
      i = end < 0 ? html.length : end + 1;
      for (let depth = stack.length - 1; depth > 0; depth--) {
        const node = stack[depth];
        if (node instanceof DomElement && node.tagName === name.toUpperCase()) {
          stack.length = depth;
          break;
        }
      }
      continue;
    }
    const parsed = parseStartTag(html, i);
    if (parsed.next <= i) {
      i += 1;
      continue;
    }
    i = parsed.next;
    const el = createElement(parsed.name);
    for (const [name, value] of parsed.attrs) el.setAttribute(name, value);
    stack[stack.length - 1]!.append(el);
    const selfClosing = parsed.selfClose && VOID_TAGS.has(parsed.name);
    if (!VOID_TAGS.has(parsed.name) && !selfClosing) stack.push(el);
  }
}

function parseStartTag(
  html: string,
  start: number,
): { name: string; attrs: Map<string, string>; selfClose: boolean; next: number } {
  let i = start + 1;
  let name = "";
  while (i < html.length && /[A-Za-z0-9:-]/.test(html[i]!)) name += html[i++];
  const attrs = new Map<string, string>();
  let selfClose = false;
  while (i < html.length) {
    while (i < html.length && /\s/.test(html[i]!)) i++;
    if (i >= html.length) break;
    if (html[i] === ">") {
      i++;
      break;
    }
    if (html[i] === "/" && html[i + 1] === ">") {
      selfClose = true;
      i += 2;
      break;
    }
    let attr = "";
    while (i < html.length && /[^\s=/>]/.test(html[i]!)) attr += html[i++];
    while (i < html.length && /\s/.test(html[i]!)) i++;
    let value = "";
    if (html[i] === "=") {
      i++;
      while (i < html.length && /\s/.test(html[i]!)) i++;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        i++;
        const end = html.indexOf(quote, i);
        value = html.slice(i, end < 0 ? html.length : end);
        i = end < 0 ? html.length : end + 1;
      } else {
        const valueStart = i;
        while (i < html.length && /[^\s>]/.test(html[i]!)) i++;
        value = html.slice(valueStart, i);
      }
    }
    if (attr) attrs.set(attr.toLowerCase(), decodeEntities(value));
  }
  return { name: name.toLowerCase(), attrs, selfClose, next: i };
}

class DomDocument extends DomNode {
  override nodeType = 9;
  documentElement: DomHTMLElement;
  body: DomHTMLElement;
  activeElement: DomElement;

  constructor() {
    super();
    this.documentElement = new DomHTMLElement("html");
    this.body = new DomHTMLElement("body");
    this.documentElement.append(this.body);
    this.append(this.documentElement);
    this.activeElement = this.body;
  }

  createElement(tag: string): DomElement {
    return createElement(tag);
  }

  createTextNode(text: string): DomText {
    return new DomText(text);
  }

  querySelector(selector: string): DomElement | null {
    return queryAll(this, selector)[0] ?? null;
  }

  querySelectorAll(selector: string): DomElement[] {
    return queryAll(this, selector);
  }
}

let activeDocument: DomDocument | null = null;

type SavedGlobals = {
  Node: unknown;
  Element: unknown;
  HTMLElement: unknown;
  HTMLInputElement: unknown;
  HTMLTextAreaElement: unknown;
  HTMLSelectElement: unknown;
  document: unknown;
  window: unknown;
  CSS: unknown;
  MutationObserver: unknown;
};

let saved: SavedGlobals | null = null;

export function installMorphTestDom(): DomDocument {
  if (activeDocument) return activeDocument;
  const g = globalThis as unknown as Record<string, unknown>;
  saved = {
    Node: g.Node,
    Element: g.Element,
    HTMLElement: g.HTMLElement,
    HTMLInputElement: g.HTMLInputElement,
    HTMLTextAreaElement: g.HTMLTextAreaElement,
    HTMLSelectElement: g.HTMLSelectElement,
    document: g.document,
    window: g.window,
    CSS: g.CSS,
    MutationObserver: g.MutationObserver,
  };
  activeDocument = new DomDocument();
  const window = {
    scrollX: 0,
    scrollY: 0,
    scrollTo(x: number, y: number) {
      this.scrollX = x;
      this.scrollY = y;
    },
  };
  g.Node = DomNode;
  g.Element = DomElement;
  g.HTMLElement = DomHTMLElement;
  g.HTMLInputElement = DomInput;
  g.HTMLTextAreaElement = DomTextArea;
  g.HTMLSelectElement = DomSelect;
  g.document = activeDocument;
  g.window = window;
  g.CSS = { escape: cssEscape };
  g.MutationObserver = DomMutationObserver;
  return activeDocument;
}

export function uninstallMorphTestDom(): void {
  if (!saved) return;
  const g = globalThis as unknown as Record<string, unknown>;
  g.Node = saved.Node;
  g.Element = saved.Element;
  g.HTMLElement = saved.HTMLElement;
  g.HTMLInputElement = saved.HTMLInputElement;
  g.HTMLTextAreaElement = saved.HTMLTextAreaElement;
  g.HTMLSelectElement = saved.HTMLSelectElement;
  g.document = saved.document;
  g.window = saved.window;
  g.CSS = saved.CSS;
  g.MutationObserver = saved.MutationObserver;
  observers.splice(0, observers.length);
  activeDocument = null;
  saved = null;
}
