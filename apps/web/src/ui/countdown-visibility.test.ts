import "../test-dom";
import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { startCountdownTick } from "./countdown";

describe("countdown visibility", () => {
  it("does not start interval while hidden", () => {
    const orig = document.visibilityState;
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    let intervalSet = false;
    const origSet = window.setInterval;
    window.setInterval = ((fn: any, ms: any) => {
      intervalSet = true;
      return 1 as any;
    }) as any;
    startCountdownTick();
    assert.equal(intervalSet, false);
    window.setInterval = origSet;
    Object.defineProperty(document, "visibilityState", { value: orig, configurable: true });
  });

  it("starts interval when visible", () => {
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    let intervalSet = false;
    const origSet = window.setInterval;
    window.setInterval = ((fn: any, ms: any) => {
      intervalSet = true;
      return 1 as any;
    }) as any;
    startCountdownTick();
    assert.equal(intervalSet, true);
    window.setInterval = origSet;
  });
});
