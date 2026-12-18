/**
 * Pages registered here stay out of the initial chunk until something imports
 * them. A static importer (unit tests) and a dynamic import() share one slot.
 * The painter is installed by the app shell. Page modules do not import
 * session themselves: session touches `document` at load, and the Node page
 * tests do not install a DOM.
 */
const registry = new Map<string, object>();
const pending = new Set<string>();
let paintAfterLoad: () => void = () => {};

export function setLazyPainter(paint: () => void): void {
  paintAfterLoad = paint;
}

export function registerLazy(id: string, mod: object): void {
  registry.set(id, mod);
}

function readLazy<T extends object>(id: string): T | null {
  const mod = registry.get(id);
  return mod ? (mod as T) : null;
}

function kickLazy(id: string, load: () => Promise<object>): void {
  if (registry.has(id) || pending.has(id)) return;
  pending.add(id);
  void load()
    .then((mod) => {
      registry.set(id, mod);
      pending.delete(id);
      paintAfterLoad();
    })
    .catch(() => {
      pending.delete(id);
    });
}

/** Render a registered page, or a placeholder that retries after the chunk loads. */
export function lazyHtml<T extends object>(
  id: string,
  load: () => Promise<T>,
  render: (mod: T) => string,
  placeholder: string,
): string {
  const ready = readLazy<T>(id);
  if (ready) return render(ready);
  kickLazy(id, load);
  return placeholder;
}
