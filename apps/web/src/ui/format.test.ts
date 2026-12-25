import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { writeExactResource } from "./exact-resources";
import { compactExactHtml, exactResourceLine, fmt, fmtCompact, fmtCoordsLink, fmtExact, fmtLabel, fmtBonusPct, fmtEta, remainingSeconds } from "./format";

describe("fmt", () => {
  it("uses compact notation for numbers >= 1000 with floored rounding", () => {
    assert.equal(fmt(2000), "2k");
    assert.equal(fmt(1_500_050), "1.5M");
    assert.equal(fmt(1000), "1k");
    assert.equal(fmt(1234), "1.2k");
    assert.equal(fmt(1299), "1.2k");
    assert.equal(fmt(1_000_000), "1M");
    assert.equal(fmt(1_234_567), "1.2M");
  });

  it("floors fractional display values", () => {
    assert.equal(fmt(12.9), "12");
  });
});

describe("fmtExact", () => {
  it("keeps the full number with thousands separators", () => {
    assert.equal(fmtExact(0), "0");
    assert.equal(fmtExact(999), "999");
    assert.equal(fmtExact(30412), "30,412");
    assert.equal(fmtExact(250000), "250,000");
    assert.equal(fmtExact(-1200), "-1,200");
    assert.equal(fmtExact(12.9), "12");
    assert.notEqual(fmtExact(30412), fmt(30412));
  });
});

describe("exactResourceLine", () => {
  it("shows stock, cap, and hourly income without compact rounding", () => {
    const line = exactResourceLine(30412, 30000, 1734);
    assert.equal(line, "30,412 stock · cap 30,000 · +1,734/h");
    assert.doesNotMatch(line, /\d+(?:\.\d+)?[kMBT]/);
    assert.equal(exactResourceLine(10, 30000, -50), "10 stock · cap 30,000 · -50/h");
  });

  it("writes the same exact line into the resource popover", () => {
    const figures = { textContent: "" };
    const scope = {
      querySelector(selector: string) {
        return selector === '[data-testid="res-metal"] .res-exact-figures' ? figures : null;
      },
    };
    writeExactResource(scope, "metal", 30412, 30000, 1734);
    assert.equal(figures.textContent, "30,412 stock · cap 30,000 · +1,734/h");
    assert.notEqual(figures.textContent, fmt(30412));
  });
});

describe("compactExactHtml", () => {
  it("shows the compact figure and keeps the exact value on the title", () => {
    assert.equal(compactExactHtml(30412), '<span class="compact-exact" title="30,412" tabindex="0">30.4k</span>');
    assert.equal(compactExactHtml(200), '<span class="compact-exact" title="200" tabindex="0">200</span>');
  });
});

describe("fmtCompact", () => {
  it("leaves small values plain", () => {
    assert.equal(fmtCompact(0), "0");
    assert.equal(fmtCompact(999), "999");
    assert.equal(fmtCompact(999.9), "999");
  });

  it("abbreviates thousands, millions and billions", () => {
    assert.equal(fmtCompact(1_250), "1.3K");
    assert.equal(fmtCompact(1_234_567), "1.2M");
    assert.equal(fmtCompact(3_400_000_000), "3.4B");
  });

  it("drops a trailing .0 and promotes values rounded to the next tier", () => {
    assert.equal(fmtCompact(2_000), "2K");
    assert.equal(fmtCompact(999_499), "999.5K");
    assert.equal(fmtCompact(999_950), "1M");
    assert.equal(fmtCompact(1_000_000_000_000), "1T");
  });

  it("keeps the sign for negatives", () => {
    assert.equal(fmtCompact(-999), "-999");
    assert.equal(fmtCompact(-1_250), "-1.3K");
  });

  it("renders non-finite values as a dash", () => {
    assert.equal(fmtCompact(Number.NaN), "—");
    assert.equal(fmtCompact(Number.POSITIVE_INFINITY), "—");
    assert.equal(fmtCompact(Number.NEGATIVE_INFINITY), "—");
  });
});

describe("fmtCoordsLink", () => {
  it("formats bonus percentage with one decimal place", () => {
    assert.equal(fmtBonusPct(2.5), "2.5%");
    assert.equal(fmtBonusPct(2), "2.0%");
    assert.equal(fmtBonusPct(0), "0.0%");
    assert.equal(fmtBonusPct(12.5), "12.5%");
  });

  it("formats coordinate link HTML string", () => {
    const coords = { galaxy: 1, system: 2, slot: 3 };
    assert.equal(
      fmtCoordsLink(coords),
      '<a href="/galaxy?galaxy=1&amp;system=2" class="coord-link" data-galaxy-coords="1:2:3" data-testid="coord-link-1-2-3">1:2:3</a>',
    );
  });
});

describe("fmtLabel", () => {
  it("replaces underscores with spaces for skill/id labels", () => {
    assert.equal(fmtLabel("eco_mines_1"), "eco mines 1");
    assert.equal(fmtLabel("Strip Mining I"), "Strip Mining I");
  });
});

describe("fmtEta duration format (B7-184)", () => {
  it("shows only the units a duration needs, separated by comma and space", () => {
    assert.equal(fmtEta(2 * 86400 + 4 * 3600 + 32 * 60 + 20), "2d, 4h, 32m, 20s");
    assert.equal(fmtEta(10), "10s");
    assert.equal(fmtEta(2 * 86400 + 5 * 60), "2d, 5m");
    assert.equal(fmtEta(3600 + 5), "1h, 5s");
    assert.equal(fmtEta(12 * 86400 + 23 * 3600 + 59 * 60 + 59), "12d, 23h, 59m, 59s");
  });

  it("covers unit boundaries", () => {
    assert.equal(fmtEta(0), "0s");
    assert.equal(fmtEta(-5), "0s");
    assert.equal(fmtEta(1), "1s");
    assert.equal(fmtEta(59), "59s");
    assert.equal(fmtEta(60), "1m");
    assert.equal(fmtEta(61), "1m, 1s");
    assert.equal(fmtEta(3599), "59m, 59s");
    assert.equal(fmtEta(3600), "1h");
    assert.equal(fmtEta(86399), "23h, 59m, 59s");
    assert.equal(fmtEta(86400), "1d");
  });

  it("shows 0s for non-finite input", () => {
    assert.equal(fmtEta(Number.NaN), "0s");
    assert.equal(fmtEta(Number.POSITIVE_INFINITY), "0s");
    assert.equal(fmtEta(Number.NEGATIVE_INFINITY), "0s");
  });

  it("rounds fractional seconds up so a countdown never shows 0s while time remains", () => {
    assert.equal(fmtEta(0.2), "1s");
    assert.equal(fmtEta(0.0001), "1s");
    assert.equal(fmtEta(60.0000000001), "1m");
    assert.equal(fmtEta(9.1), "10s");
    assert.equal(fmtEta(59.5), "1m");
    assert.equal(fmtEta(10), "10s");
    const now = 1_700_000_000_000;
    assert.equal(fmtEta(remainingSeconds(now + 200, now)), "1s");
    assert.equal(remainingSeconds(now + 200, now), 1);
  });
});
