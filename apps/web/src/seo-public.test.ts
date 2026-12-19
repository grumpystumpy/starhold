import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const DESCRIPTION =
  "Starhold is a free browser space strategy game. Mine resources, build fleets, research technology and compete with other commanders in a shared universe.";

test("index.html has a description and canonical link", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const description = html.match(
    /<meta\s+name="description"\s+content="([^"]*)"\s*\/?>/,
  );
  assert.ok(description);
  assert.ok(description[1].length > 0);
  assert.equal(description[1], DESCRIPTION);
  assert.match(
    html,
    /<link\s+rel="canonical"\s+href="https:\/\/thestarhold\.com\/"\s*\/?>/,
  );
  assert.match(html, /<meta\s+property="og:title"\s+content="Starhold"\s*\/?>/);
  assert.match(
    html,
    /<meta\s+property="og:description"\s+content="Starhold is a free browser space strategy game\. Mine resources, build fleets, research technology and compete with other commanders in a shared universe\."\s*\/?>/,
  );
});

test("robots.txt allows the site, blocks the API, and names the sitemap", () => {
  const text = readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8");
  assert.match(text, /^User-agent:\s*\*/m);
  assert.match(text, /^Allow:\s*\/$/m);
  assert.match(text, /^Disallow:\s*\/api\/$/m);
  assert.match(text, /^Sitemap:\s*https:\/\/thestarhold\.com\/sitemap\.xml$/m);
  assert.doesNotMatch(text, /Disallow:\s*\/\s*$/m);
});

test("index.html does not request Google Fonts and the self-hosted files are WOFF2", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /fonts\.googleapis\.com/);
  assert.doesNotMatch(html, /fonts\.gstatic\.com/);
  assert.doesNotMatch(html, /<link\s+rel="stylesheet"\s*\/?>/);
  const css = readFileSync(new URL("./ui/styles-fonts.css", import.meta.url), "utf8");
  const fonts = [
    "ibm-plex-sans-latin-400-normal.woff2",
    "ibm-plex-sans-latin-500-normal.woff2",
    "ibm-plex-sans-latin-600-normal.woff2",
    "orbitron-latin-500-normal.woff2",
    "orbitron-latin-700-normal.woff2",
  ];
  assert.equal((css.match(/@font-face/g) ?? []).length, fonts.length);
  for (const name of fonts) {
    const bytes = readFileSync(new URL(`../public/fonts/${name}`, import.meta.url));
    assert.equal(bytes.subarray(0, 4).toString("ascii"), "wOF2", name);
    assert.match(css, new RegExp(name.replace(/\./g, "\\.")));
    assert.ok(bytes.length > 1000, name);
  }
});

test("sitemap.xml lists the public pages", () => {
  const xml = readFileSync(new URL("../public/sitemap.xml", import.meta.url), "utf8");
  assert.match(xml, /<urlset\b[^>]*xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/);
  assert.match(xml, /<loc>https:\/\/thestarhold\.com\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/thestarhold\.com\/credits<\/loc>/);
  assert.doesNotMatch(xml, /<loc>[^<]*\/api\//);
});
