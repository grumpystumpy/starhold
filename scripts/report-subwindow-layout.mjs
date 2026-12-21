#!/usr/bin/env node
/**
 * Top-anchor check for battle reports and the commander dossier.
 * Runs in the Playwright phase, after Chromium is installed.
 * A launch failure must still close the local CSS server.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(new URL("../apps/web/package.json", import.meta.url));
const { chromium } = require("playwright");

const uiDir = path.resolve(fileURLToPath(new URL("../apps/web/src/ui/", import.meta.url)));

const viewports = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "phone", width: 390, height: 844 },
];

function markup(kind) {
  const body =
    kind === "tall"
      ? `<div>${Array.from({ length: 80 }, (_, i) => `<p>Round ${i} — ships fired, shields absorbed, losses recorded.</p>`).join("")}</div>`
      : "<p>Metal 12000, crystal 4000, deuterium 800.</p>";
  if (kind === "dossier") {
    return `<div class="report-subwindow-backdrop" data-testid="commander-dossier">
      <section class="report-subwindow commander-dossier" data-testid="commander-dossier-card">
        <div class="report-subwindow-header">
          <h3 class="report-subwindow-title">Commander — a long public name that wraps on a phone</h3>
          <button type="button" class="report-subwindow-close" data-testid="commander-dossier-close" aria-label="Close">✕</button>
        </div>
        ${body}
      </section>
    </div>`;
  }
  return `<div class="report-subwindow-backdrop">
    <div class="report-subwindow combat-report-win" data-testid="report-subwindow">
      <div class="report-subwindow-header">
        <h3 class="report-subwindow-title">Combat Report — Attacker (1:42:8) vs Defender (1:42:9)</h3>
        <button type="button" class="report-subwindow-close" data-testid="close-report-window" aria-label="Close">✕</button>
      </div>
      ${body}
    </div>
  </div>`;
}

function listen() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/") {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(
        "<!doctype html><html><head><link rel=\"stylesheet\" href=\"/styles.css\"></head><body><div id=\"root\"></div></body></html>",
      );
      return;
    }
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const file = path.normalize(path.join(uiDir, rel));
    if (rel.includes("..") || !file.startsWith(`${uiDir}${path.sep}`)) {
      res.statusCode = 403;
      res.end();
      return;
    }
    try {
      const text = await readFile(file);
      res.setHeader("content-type", "text/css; charset=utf-8");
      res.end(text);
    } catch {
      res.statusCode = 404;
      res.end();
    }
  });
  return new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.unref();
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("no port"));
        return;
      }
      resolve({ server, origin: `http://127.0.0.1:${address.port}` });
    });
  });
}

async function closeServer(server) {
  if (!server.listening) return;
  await new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

async function show(page, kind) {
  await page.evaluate((html) => {
    const root = document.getElementById("root");
    if (!root) throw new Error("missing root");
    root.innerHTML = html;
  }, markup(kind));
}

async function expectAnchored(page, testId, short) {
  const backdrop = page.locator(".report-subwindow-backdrop");
  const panel = page.getByTestId(testId);
  const close = panel.locator(".report-subwindow-close");
  await panel.waitFor({ state: "visible" });
  const style = await backdrop.evaluate((el) => {
    const computed = getComputedStyle(el);
    return { alignItems: computed.alignItems, overflowY: computed.overflowY };
  });
  assert.equal(style.alignItems, "flex-start");
  assert.equal(style.overflowY, "auto");

  const box = await panel.boundingBox();
  const closeBox = await close.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(box && closeBox && viewport);
  assert.ok(box.y >= 0 && box.y <= 28, `${testId} top ${box.y}`);
  assert.ok(closeBox.y >= 0 && closeBox.y + closeBox.height <= viewport.height + 1);
  assert.ok(closeBox.x >= 0 && closeBox.x + closeBox.width <= viewport.width + 1);
  assert.ok(box.x >= -1 && box.x + box.width <= viewport.width + 1);
  assert.ok(box.y + box.height <= viewport.height + 1);
  if (short) {
    assert.ok(box.y + box.height / 2 < viewport.height / 2);
  } else {
    const overflow = await panel.evaluate((el) => el.scrollHeight - el.clientHeight);
    assert.ok(overflow > 20, `expected the report to scroll, overflow ${overflow}`);
  }
}

async function main() {
  const { server, origin } = await listen();
  let browser;
  try {
    server.unref();
    browser = await chromium.launch({ headless: true });
    for (const viewport of viewports) {
      const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });
      try {
        await page.route("**/*", (route) => {
          const url = route.request().url();
          if (url.startsWith(origin)) return route.continue();
          return route.abort();
        });
        await page.goto(origin, { waitUntil: "load" });
        await show(page, "short");
        await expectAnchored(page, "report-subwindow", true);
        await show(page, "tall");
        await expectAnchored(page, "report-subwindow", false);
        await show(page, "dossier");
        await expectAnchored(page, "commander-dossier-card", true);
      } finally {
        await page.close();
      }
      console.log(
        `report-subwindow top-anchor passed ${viewport.name} ${viewport.width}x${viewport.height}`,
      );
    }
  } finally {
    try {
      if (browser) await browser.close();
    } finally {
      await closeServer(server);
    }
  }
}

main()
  .then(() => {
    console.log("report-subwindow top-anchor passed desktop 1280x800 and phone 390x844");
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
