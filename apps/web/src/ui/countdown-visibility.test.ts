import "../test-dom";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { startCountdownTick, stopCountdownTick } from "./countdown";

describe("countdown visibility", () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalNow = Date.now;

  afterEach(() => {
    stopCountdownTick();
    Date.now = originalNow;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: originalDocument,
    });
  });

  function install(options: {
    hidden?: boolean;
    listen?: boolean;
  }): {
    afford: { dataset: { affordUntil: string }; textContent: string };
    ticks: Array<() => void>;
    cleared: number;
    removed: number;
    fire: (hidden: boolean) => void;
  } {
    const afford = {
      dataset: { affordUntil: "1700008040000" },
      textContent: "stale",
    };
    const ticks: Array<() => void> = [];
    let cleared = 0;
    let removed = 0;
    let hidden = options.hidden === true;
    let listener: (() => void) | null = null;
    const listen = options.listen !== false;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        setInterval: (callback: () => void) => {
          ticks.push(callback);
          return ticks.length;
        },
        clearInterval: () => {
          cleared += 1;
        },
      },
    });
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        get visibilityState() {
          return hidden ? "hidden" : "visible";
        },
        querySelector: () => null,
        querySelectorAll: (sel: string) =>
          sel === "[data-afford-until]" ? [afford] : [],
        addEventListener: listen
          ? (_type: string, fn: () => void) => {
              listener = fn;
            }
          : undefined,
        removeEventListener: listen
          ? () => {
              removed += 1;
              listener = null;
            }
          : undefined,
      },
    });
    Date.now = () => 1_700_000_000_000;
    return {
      afford,
      ticks,
      get cleared() {
        return cleared;
      },
      get removed() {
        return removed;
      },
      fire: (nextHidden: boolean) => {
        hidden = nextHidden;
        listener?.();
      },
    };
  }

  it("does not start the interval while the tab is hidden", () => {
    const dom = install({ hidden: true });
    startCountdownTick();
    assert.equal(dom.ticks.length, 0);
    assert.equal(dom.afford.textContent, "stale");
  });

  it("paints immediately and resumes the interval when the tab is visible again", () => {
    const dom = install({ hidden: true });
    startCountdownTick();
    dom.fire(false);
    assert.equal(dom.afford.textContent, "Affordable in 2h, 14m");
    assert.equal(dom.ticks.length, 1);
    Date.now = () => 1_700_008_040_000;
    dom.ticks[0]!();
    assert.equal(dom.afford.textContent, "Affordable soon");
    dom.fire(true);
    assert.equal(dom.cleared, 1);
    const started = dom.ticks.length;
    dom.fire(false);
    assert.equal(dom.ticks.length, started + 1);
    assert.equal(dom.afford.textContent, "Affordable soon");
  });

  it("starts the interval when addEventListener is missing", () => {
    const dom = install({ listen: false });
    assert.doesNotThrow(() => startCountdownTick());
    assert.equal(dom.ticks.length, 1);
    dom.ticks[0]!();
    assert.equal(dom.afford.textContent, "Affordable in 2h, 14m");
    stopCountdownTick();
    assert.equal(dom.removed, 0);
  });

  it("removes the visibility listener on stop", () => {
    const dom = install({});
    startCountdownTick();
    assert.equal(dom.ticks.length, 1);
    startCountdownTick();
    assert.equal(dom.ticks.length, 1);
    stopCountdownTick();
    assert.equal(dom.removed, 1);
    assert.equal(dom.cleared, 1);
  });
});
