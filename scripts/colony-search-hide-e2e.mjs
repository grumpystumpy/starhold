#!/usr/bin/env node
/**
 * Colony search must hide non-matching rows, not only set the hidden attribute.
 * Requires the production server on :3001 with STARHOLD_E2E=1.
 */
import { createRequire } from "node:module";
import { armWhatsNewDismiss, dismissWhatsNew } from "./lib/dismiss-whats-new.mjs";

const WEB = process.env.STARHOLD_WEB ?? "http://127.0.0.1:3001";
const API = process.env.STARHOLD_API ?? "http://127.0.0.1:3001";

async function api(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`${path} ${res.status} ${JSON.stringify(body)}`);
  return body;
}

async function probe(page, listSel) {
  return page.evaluate((sel) => {
    const items = [...document.querySelectorAll(`${sel} > li`)];
    return {
      count: items.length,
      hiddenAttr: items.filter((li) => li.hidden).length,
      hiddenDisplayed: items.filter(
        (li) => li.hidden && getComputedStyle(li).display !== "none",
      ).length,
      visible: items.filter((li) => getComputedStyle(li).display !== "none").length,
    };
  }, listSel);
}

async function assertHiddenRows(page, listSel, label) {
  const result = await probe(page, listSel);
  if (result.count < 4) {
    throw new Error(`${label}: expected at least 4 colony rows, got ${result.count}`);
  }
  if (result.hiddenAttr < 1) {
    throw new Error(`${label}: search "zzz" hid no rows: ${JSON.stringify(result)}`);
  }
  if (result.hiddenDisplayed !== 0) {
    throw new Error(
      `${label}: hidden rows still display: ${JSON.stringify(result)}`,
    );
  }
  const displays = await page.$$eval(`${listSel} > li`, (items) =>
    items
      .filter((li) => li.hidden)
      .map((li) => getComputedStyle(li).display),
  );
  if (displays.some((value) => value !== "none")) {
    throw new Error(`${label}: getComputedStyle display ${JSON.stringify(displays)}`);
  }
  return result;
}

async function runViewport(browser, playerId, homeId, width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  await armWhatsNewDismiss(page);
  await page.goto(`${WEB}/overview?playerId=${playerId}&planet=${homeId}`, {
    waitUntil: "networkidle",
  });
  await dismissWhatsNew(page);
  await page.waitForSelector('[data-testid="game-shell"]');

  if (width >= 640) {
    await page.waitForSelector('[data-testid="colony-search-rail"]');
    await page.fill('[data-testid="colony-search-rail"]', "zzz");
    await page.waitForTimeout(100);
    const rail = await assertHiddenRows(page, '[data-testid="planet-switch"] .planet-list', `${width} rail`);
    console.log(JSON.stringify({ width, rail }));
  } else {
    await page.waitForSelector('[data-testid="colony-search-phone"]');
    await page.locator('[data-testid="colony-phone-arrange"] summary').click();
    await page.fill('[data-testid="colony-search-phone"]', "zzz");
    await page.waitForTimeout(100);
    const phone = await assertHiddenRows(page, '[data-testid="colony-phone-list"]', `${width} phone`);
    const rail = await assertHiddenRows(page, '[data-testid="planet-switch"] .planet-list', `${width} rail`);
    console.log(JSON.stringify({ width, phone, rail }));
  }
  await page.close();
}

const join = await api("/api/join", {
  method: "POST",
  body: JSON.stringify({ name: `Hide${Date.now().toString(36).slice(-4)}` }),
});
const playerId = join.player.id;
const homeId = join.planet.id;
const homeSlot = join.planet.coords.slot;
await api("/api/e2e/grant", {
  method: "POST",
  body: JSON.stringify({ playerId, dismissWhatsNew: true }),
});
for (const slot of [1, 2, 3, 5, 6]) {
  if (slot === homeSlot) continue;
  await api("/api/e2e/grant", {
    method: "POST",
    body: JSON.stringify({ playerId, colonySlot: slot }),
  });
}

const require = createRequire(import.meta.url);
const playwright = require("playwright");
const browser = await playwright.chromium.launch({ headless: true });
try {
  await runViewport(browser, playerId, homeId, 1280, 800);
  await runViewport(browser, playerId, homeId, 390, 844);
  console.log("colony search hide e2e OK");
} finally {
  await browser.close();
}
