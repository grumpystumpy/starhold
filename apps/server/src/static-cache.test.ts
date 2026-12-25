import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { staticCacheControl } from "./static-cache.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

test("static cache policy for hashed assets, art, html, and the shell", () => {
  assert.equal(
    staticCacheControl("/assets/index-abc123.js"),
    "public, max-age=31536000, immutable",
  );
  assert.equal(
    staticCacheControl("/assets/buildings/metal-mine.webp"),
    "public, max-age=2592000",
  );
  assert.equal(
    staticCacheControl("/planet-art/lush/planet-lush-01.webp"),
    "public, max-age=2592000",
  );
  assert.equal(staticCacheControl("/"), "public, max-age=0, must-revalidate");
  assert.equal(staticCacheControl("/fleet"), "public, max-age=0, must-revalidate");
  assert.equal(
    staticCacheControl("/manifest.webmanifest"),
    "public, max-age=0, must-revalidate",
  );
  assert.equal(staticCacheControl("/sw.js"), "public, max-age=0, must-revalidate");
  assert.match(staticCacheControl("/icons/icon-192.png") ?? "", /max-age=2592000/);
});

test("server sources do not schedule timers and CI does not deploy from a pull request", () => {
  const ci = fs.readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
  assert.equal(/vercel\s+deploy/i.test(ci), false);
  assert.equal(ci.includes("VERCEL_TOKEN"), false);
  assert.equal(ci.includes("hooks.vercel.com"), false);

  const serverSrc = path.join(root, "apps/server/src");
  const sources = fs
    .readdirSync(serverSrc)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"));
  for (const name of sources) {
    const text = fs.readFileSync(path.join(serverSrc, name), "utf8");
    assert.equal(text.includes("setInterval"), false, name);
    assert.equal(/node-cron|waitUntil\(/.test(text), false, name);
  }
});
