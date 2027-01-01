#!/usr/bin/env node
/**
 * B7-227: show the Stellar Cartography rule and the colony-cap error.
 * Requires a local production server with STARHOLD_E2E=1.
 *   STARHOLD_WEB=http://127.0.0.1:3001 node scripts/colony-cap-e2e.mjs
 */
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { armWhatsNewDismiss, dismissWhatsNew } from "./lib/dismiss-whats-new.mjs";
import { fleetToStep2 } from "./lib/fleet-two-step.mjs";

const WEB = process.env.STARHOLD_WEB ?? "http://127.0.0.1:3001";
const API = process.env.STARHOLD_API ?? WEB;
const OUT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../docs/reviews/b7-227",
);

async function api(path, init) {
  const res = await fetch(`${API}${path}`, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path} ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const name = `Cap${Date.now().toString(36).slice(-4)}`;
  const join = await api("/api/join", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  const playerId = join.player?.id;
  const planetId = join.planet?.id;
  if (!playerId || !planetId) throw new Error(`join failed: ${JSON.stringify(join)}`);
  const state = await api(`/api/state?playerId=${encodeURIComponent(playerId)}`);
  const empty = (state.galaxy?.slots ?? []).find((slot) => !slot.planetId);
  if (!empty) throw new Error("no empty galaxy slot");

  const require = createRequire(import.meta.url);
  const playwright = require("playwright");
  const browser = await playwright.chromium.launch({ headless: true });
  try {
    const page = await armWhatsNewDismiss(
      await browser.newPage({ viewport: { width: 1280, height: 900 } }),
    );
    const researchUrl = `${WEB}/research?playerId=${encodeURIComponent(playerId)}&planet=${encodeURIComponent(planetId)}`;
    await page.goto(researchUrl, { waitUntil: "networkidle", timeout: 45_000 });
    await dismissWhatsNew(page);
    await page.waitForFunction(() => Boolean(window.starhold), undefined, { timeout: 15_000 });
    await page.waitForSelector('[data-testid="research-astrophysics"]', { timeout: 15_000 });
    await page.click('[data-testid="research-astrophysics"] [data-select-item]');
    await page.waitForSelector('[data-testid="research-astrophysics"][data-selected="1"]', {
      timeout: 10_000,
    });
    const flavor = page.locator('[data-testid="item-flavor-research-astrophysics"]');
    const delta = page.locator('[data-testid="item-delta-research-astrophysics"]');
    await flavor.waitFor({ state: "visible", timeout: 10_000 });
    const flavorText = (await flavor.innerText()).replace(/\s+/g, " ").trim();
    const deltaText = (await delta.innerText()).replace(/\s+/g, " ").trim();
    if (!flavorText.includes("Every 3 levels allows +1 colony")) {
      throw new Error(`research flavor missing the new rule: ${flavorText}`);
    }
    if (!flavorText.includes("Mini planets do not count")) {
      throw new Error(`research flavor does not mention minis: ${flavorText}`);
    }
    if (!deltaText.includes("1 per 3 Stellar Cartography levels")) {
      throw new Error(`research delta missing the new rule: ${deltaText}`);
    }
    if (!deltaText.includes("mini planets do not count")) {
      throw new Error(`research delta does not mention minis: ${deltaText}`);
    }
    const tile = page.locator('[data-testid="research-astrophysics"]');
    await tile.scrollIntoViewIfNeeded();
    await tile.screenshot({
      path: `${OUT}/research-stellar-cartography.png`,
    });
    console.log("research", flavorText);
    console.log("delta", deltaText);

    await api("/api/e2e/grant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId,
        ships: { colonyShip: 1 },
        resources: { metal: 20_000, crystal: 20_000, deuterium: 20_000 },
        dismissWhatsNew: true,
      }),
    });
    const fleetUrl = `${WEB}/fleet?playerId=${encodeURIComponent(playerId)}&planet=${encodeURIComponent(planetId)}`;
    await page.goto(fleetUrl, { waitUntil: "networkidle", timeout: 45_000 });
    await dismissWhatsNew(page);
    await fleetToStep2(page, { colonyShip: 1 });
    await page.selectOption('[data-testid="fleet-mission"]', "colonize");
    const coords = `${empty.coords.galaxy}:${empty.coords.system}:${empty.coords.slot}`;
    await page.fill('[data-testid="fleet-target-coords"]', coords);
    await page.click('[data-testid="launch-fleet"]');
    const flash = page.locator('[data-testid="flash-error"]');
    await flash.waitFor({ state: "visible", timeout: 15_000 });
    const error = (await flash.innerText()).replace(/\s+/g, " ").trim();
    if (!error.includes("Colony limit reached")) {
      throw new Error(`cap error missing: ${error}`);
    }
    if (!error.includes("1 world per 3 levels")) {
      throw new Error(`cap error missing the new rule: ${error}`);
    }
    if (!error.includes("mini planets do not count")) {
      throw new Error(`cap error does not mention minis: ${error}`);
    }
    await page.screenshot({ path: `${OUT}/colony-cap-error.png`, fullPage: false });
    console.log("error", error);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
