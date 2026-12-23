import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const base = readFileSync(new URL("./styles-base.css", import.meta.url), "utf8");
const polish = readFileSync(new URL("./styles-polish.css", import.meta.url), "utf8");
const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
const sheets = [
  "styles-base.css",
  "styles-panels.css",
  "styles-polish.css",
  "styles-shell.css",
  "styles-smooth.css",
  "styles.css",
].map((name) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8"));

describe("visual redesign tokens", () => {
  it("keeps the recommended near-black palette and gold accent", () => {
    assert.match(base, /--bg0:\s*#070b10/);
    assert.match(base, /--bg1:\s*#0c1218/);
    assert.match(base, /--accent:\s*#e0a45a/);
    assert.match(base, /--fs-min:\s*0\.75rem/);
    assert.match(base, /--fs-ui:\s*1rem/);
    assert.match(base, /font-size:\s*var\(--fs-ui\)/);
  });

  it("uses one active and hover rule for side, phone, and More nav", () => {
    assert.match(polish, /#app a\.phone-nav-link\.active/);
    assert.match(polish, /#app \.phone-more-sheet a\.nav-link\.active/);
    assert.match(polish, /border-bottom:\s*3px solid var\(--accent\)/);
    assert.match(polish, /border-left:\s*3px solid var\(--accent\)/);
  });

  it("marks locked and short tiles with text chips, not color alone", () => {
    assert.match(css, /\.item-state-chip/);
    assert.match(css, /data-item-state="locked"\] \.item-state-chip/);
    assert.match(css, /border-style:\s*dashed/);
    assert.match(css, /data-item-state="dimmed"\] \.item-state-chip/);
    assert.match(css, /border-style:\s*dotted/);
  });

  it("keeps stylesheet text at 12px or larger", () => {
    for (const sheet of sheets) {
      assert.doesNotMatch(sheet, /font-size:\s*0\.(?:[0-6]\d?|7[0-4]?)rem/);
    }
  });
});
