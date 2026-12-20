import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { storageFillState, storageSubHtml } from "./storage-fill.js";
import { resBlock } from "./render-chrome-join.js";

describe("storageFillState", () => {
  it("reports full when amount >= cap, including above cap", () => {
    const at = storageFillState(30_000, 30_000, 1000);
    assert.equal(at.kind, "full");
    assert.equal(at.text, "Full");
    assert.equal(at.isFull, true);
    const over = storageFillState(31_000, 30_000, 0);
    assert.equal(over.kind, "full");
    assert.equal(over.isFull, true);
  });

  it("reports filling with hours and minutes", () => {
    // 2h 30m remaining: (cap-amount)/perHour * 3600 = 9000s
    const s = storageFillState(10_000, 20_000, 4_000); // 10000/4000 *3600 = 9000s = 150min
    assert.equal(s.kind, "filling");
    assert.equal(s.text, "full in 2h 30m");
    assert.equal(s.isFull, false);
  });

  it("reports filling under one hour as minutes", () => {
    const s = storageFillState(29_000, 30_000, 2_000); // 1000/2000*3600=1800s=30min
    assert.equal(s.kind, "filling");
    assert.equal(s.text, "full in 30m");
  });

  it("reports none for zero or negative perHour when not full", () => {
    const zero = storageFillState(10_000, 30_000, 0);
    assert.equal(zero.kind, "none");
    assert.equal(zero.text, "");
    const neg = storageFillState(10_000, 30_000, -100);
    assert.equal(neg.kind, "none");
  });

  it("reports none for cap 0", () => {
    const s = storageFillState(0, 0, 100);
    assert.equal(s.kind, "none");
    assert.equal(s.isFull, false);
  });

  it("marks near-full at 90% without text when not filling", () => {
    const s = storageFillState(27_000, 30_000, 0); // 90%
    assert.equal(s.isNearFull, true);
    assert.equal(s.kind, "none");
  });
});

describe("resBlock storage state", () => {
  it("renders Full label and class when full", () => {
    const html = resBlock("metal", "Metal", 30_000, 1000, 30_000, "/icon.png");
    assert.match(html, /class="res metal is-full"/);
    assert.match(html, /data-testid="res-full-metal"/);
    assert.match(html, />Full</);
    assert.match(html, /aria-label="Storage full"/);
  });

  it("renders full-in label when filling", () => {
    const html = resBlock("crystal", "Crystal", 10_000, 4_000, 20_000, "/icon.png");
    assert.match(html, /data-testid="res-full-in-crystal"/);
    assert.match(html, /full in 2h 30m/);
    assert.doesNotMatch(html, /is-full/);
  });

  it("renders no extra state when not filling", () => {
    const html = resBlock("deuterium", "Deuterium", 5_000, 0, 30_000, "/icon.png");
    assert.doesNotMatch(html, /storage-state/);
    assert.doesNotMatch(html, /res-full/);
  });
});

describe("storageSubHtml", () => {
  it("includes state span only when present", () => {
    const full = storageFillState(100, 100, 1);
    assert.match(storageSubHtml("metal", 1, 100, full), /data-testid="res-full-metal"/);
    const none = storageFillState(10, 100, 0);
    assert.doesNotMatch(storageSubHtml("metal", 0, 100, none), /storage-state/);
  });
});


describe("tick and patch share the pure state", () => {
  it("near-full stock becomes Full after enough local time (what the 250ms tick computes)", () => {
    const base = 29_900;
    const cap = 30_000;
    const perHour = 1_000;
    const before = storageFillState(base, cap, perHour);
    assert.equal(before.kind, "filling");
    // 100 units at 1000/h = 0.1 h = 360 s; after that the shown amount is capped
    const afterAmount = Math.min(cap, base + perHour * 0.11);
    const after = storageFillState(afterAmount, cap, perHour);
    assert.equal(after.kind, "full");
    assert.equal(after.text, "Full");
  });

  it("patch-style switch from filling to full produces the Full markup", () => {
    const filling = storageFillState(10_000, 20_000, 4_000);
    const full = storageFillState(20_000, 20_000, 4_000);
    assert.match(storageSubHtml("metal", 4_000, 20_000, filling), /res-full-in-metal/);
    assert.match(storageSubHtml("metal", 4_000, 20_000, full), /res-full-metal/);
    assert.doesNotMatch(storageSubHtml("metal", 4_000, 20_000, full), /res-full-in/);
  });
});
