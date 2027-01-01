import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

function blockFrom(css: string, openBrace: number): string {
  assert.equal(css[openBrace], "{");
  let depth = 0;
  for (let i = openBrace; i < css.length; i++) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(openBrace, i + 1);
    }
  }
  assert.fail("unclosed block");
}

function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|\\n)[ \\t]*${escaped}\\s*\\{`).exec(css);
  assert.ok(match, `missing ${selector}`);
  const open = match.index + match[0].length - 1;
  return blockFrom(css, open);
}

function mediaBlock(css: string, header: RegExp, needle: string): string {
  const flags = header.flags.includes("g") ? header.flags : `${header.flags}g`;
  const re = new RegExp(header.source, flags);
  for (const match of css.matchAll(re)) {
    const open = match.index + match[0].lastIndexOf("{");
    const full = css.slice(match.index, open) + blockFrom(css, open);
    if (full.includes(needle)) return full;
  }
  assert.fail(`no media block contains ${needle}`);
}

describe("report subwindow layout", () => {
  it("anchors the backdrop at the top and keeps the panel inside the viewport", async () => {
    const css = await readFile(new URL("./styles.css", import.meta.url), "utf8");
    const backdrop = ruleBody(css, ".report-subwindow-backdrop");
    assert.match(backdrop, /display:\s*flex/);
    assert.match(backdrop, /align-items:\s*flex-start/);
    assert.match(backdrop, /justify-content:\s*center/);
    assert.match(backdrop, /overflow-y:\s*auto/);
    assert.match(backdrop, /padding:\s*1\.25rem\s+1rem\s+1rem/);
    assert.doesNotMatch(backdrop, /align-items:\s*center/);

    const panel = ruleBody(css, ".report-subwindow");
    assert.match(panel, /flex-shrink:\s*0/);
    assert.match(panel, /width:\s*100%/);
    assert.match(panel, /overflow-y:\s*auto/);
    assert.match(panel, /max-height:\s*calc\(100vh - 2\.25rem\)/);
    assert.match(panel, /max-height:\s*calc\(100dvh - 2\.25rem\)/);

    const header = ruleBody(css, ".report-subwindow-header");
    assert.match(header, /display:\s*flex/);
    assert.match(header, /align-items:\s*center/);
    assert.match(header, /justify-content:\s*space-between/);

    const title = ruleBody(css, ".report-subwindow-title");
    assert.match(title, /overflow-wrap:\s*anywhere/);

    const close = ruleBody(css, ".report-subwindow-close");
    assert.match(close, /cursor:\s*pointer/);

    // B7-240: the narrow report block stays in source and never matches.
    const phone = mediaBlock(css, /@media\s*\(\s*max-width:\s*640px\s*\)\s*and\s*\(\s*min-width:\s*99999px\s*\)\s*\{/, ".report-subwindow-backdrop");
    const phoneBackdrop = ruleBody(phone, ".report-subwindow-backdrop");
    assert.match(phoneBackdrop, /align-items:\s*flex-start/);
    assert.match(phoneBackdrop, /padding:\s*0\.75rem\s+0\.5rem/);
    assert.doesNotMatch(phoneBackdrop, /align-items:\s*center/);
    const phonePanel = ruleBody(phone, ".report-subwindow");
    assert.match(phonePanel, /max-height:\s*calc\(100vh - 1\.5rem\)/);
    assert.match(phonePanel, /max-height:\s*calc\(100dvh - 1\.5rem\)/);
    assert.match(phonePanel, /padding:\s*0\.75rem/);
    const phoneHeader = ruleBody(phone, ".report-subwindow-header");
    assert.match(phoneHeader, /align-items:\s*flex-start/);
  });

  it("keeps battle, spy, expedition, and dossier close buttons in the top header", async () => {
    const messages = await readFile(new URL("./render-messages.ts", import.meta.url), "utf8");
    const backdrops = messages.match(/class="report-subwindow-backdrop"/g) ?? [];
    assert.equal(backdrops.length, 3);
    const headers = [
      ...messages.matchAll(
        /class="report-subwindow-header">[\s\S]*?class="report-subwindow-title">(?:Combat Report|Espionage Report|Expedition [Rr]eport)[\s\S]*?class="report-subwindow-close ghost"[\s\S]*?data-testid="close-report-window"[\s\S]*?<\/button>\s*<\/div>/g,
      ),
    ];
    assert.equal(headers.length, 3);
    assert.match(messages, /class="report-subwindow \$\{pres\.className\}"/);
    assert.match(messages, /data-testid="report-subwindow"/);

    const dossier = await readFile(new URL("./commander-dossier.ts", import.meta.url), "utf8");
    assert.match(dossier, /class="report-subwindow-backdrop"/);
    assert.match(dossier, /class="report-subwindow commander-dossier"/);
    assert.match(dossier, /data-testid="commander-dossier-card"/);
    assert.match(
      dossier,
      /class="report-subwindow-header">[\s\S]*?class="report-subwindow-title"[\s\S]*?class="report-subwindow-close ghost"[\s\S]*?data-testid="commander-dossier-close"[\s\S]*?<\/button>\s*<\/div>/,
    );
  });
});
