#!/usr/bin/env node
/**
 * Overview Coming up teaser must survive live updates.
 * Requires the API and the production web build.
 *   STARHOLD_WEB  default http://127.0.0.1:3001
 *   STARHOLD_API  default STARHOLD_WEB
 */
import { createRequire } from "node:module";
import { armWhatsNewDismiss, dismissWhatsNew } from "./lib/dismiss-whats-new.mjs";

const WEB = process.env.STARHOLD_WEB ?? "http://127.0.0.1:3001";
const API = process.env.STARHOLD_API ?? WEB;

async function api(path, init) {
  const res = await fetch(`${API}${path}`, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`${path} ${res.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

async function assertTeaserSurvives(browser, playerId, planetId, width, height) {
  const page = await armWhatsNewDismiss(
    await browser.newPage({ viewport: { width, height } }),
  );
  try {
    await page.goto(
      `${WEB}/overview?playerId=${encodeURIComponent(playerId)}&planet=${encodeURIComponent(planetId)}`,
      { waitUntil: "networkidle", timeout: 45_000 },
    );
    await page.waitForSelector('[data-testid="overview-panel"]', {
      timeout: 15_000,
    });
    await dismissWhatsNew(page);
    await page.waitForSelector('[data-testid="coming-up-teaser"]', {
      timeout: 10_000,
    });
    await page.waitForSelector('[data-testid="coming-next"]', {
      timeout: 10_000,
    });
    await page.waitForTimeout(3_000);
    await page.evaluate(async () => {
      await window.starhold?.poll?.();
    });
    await page.waitForTimeout(500);
    const teaser = await page.locator('[data-testid="coming-up-teaser"]').count();
    const next = await page.locator('[data-testid="coming-next"]').count();
    if (teaser < 1) {
      throw new Error(
        `coming-up-teaser missing after live update at ${width}x${height}`,
      );
    }
    if (next < 1) {
      throw new Error(
        `coming-next missing after live update at ${width}x${height}`,
      );
    }
  } finally {
    await page.close();
  }
}

async function main() {
  const require = createRequire(import.meta.url);
  const playwright = require("playwright");
  const name = `Come${Date.now().toString(36).slice(-4)}`;
  const join = await api("/api/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  const playerId = join.player?.id;
  const planetId = join.planet?.id;
  if (!playerId || !planetId) {
    throw new Error(`join failed: ${JSON.stringify(join)}`);
  }

  const browser = await playwright.chromium.launch({ headless: true });
  try {
    await assertTeaserSurvives(browser, playerId, planetId, 1280, 800);
    await assertTeaserSurvives(browser, playerId, planetId, 390, 844);
    console.log("coming-up teaser survived live updates at 1280 and 390");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
