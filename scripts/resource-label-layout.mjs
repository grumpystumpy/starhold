#!/usr/bin/env node
/**
 * Fail if a phone resource label wraps onto more than one line or overflows.
 * Widths: 320, 360, 390, 430.
 *
 * Env:
 *   STARHOLD_WEB  base URL (default http://127.0.0.1:3001)
 *   STARHOLD_API  API base (default STARHOLD_WEB)
 */
import { createRequire } from "node:module";
import { createActiveWaitClock } from "./active-wait-clock.mjs";
import { armWhatsNewDismiss, dismissWhatsNew } from "./lib/dismiss-whats-new.mjs";

const WEB = process.env.STARHOLD_WEB ?? "http://127.0.0.1:3001";
const API = process.env.STARHOLD_API ?? WEB;
const WIDTHS = [320, 360, 390, 430];
const ROUTES = ["overview", "galaxy"];

async function waitHealthy(ms = 45_000) {
  const clock = createActiveWaitClock();
  while (clock.elapsed() < ms) {
    try {
      const res = await fetch(`${API}/api/health`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`API health timeout (${API})`);
}

export async function collectResourceLabelIssues(page) {
  return page.evaluate(() => {
    const issues = [];
    const labels = [...document.querySelectorAll('[data-testid="resources"] .res .label')];
    if (labels.length < 5) {
      issues.push(`expected 5 resource labels, found ${labels.length}`);
    }
    for (const el of labels) {
      const id = el.getAttribute("data-testid") || el.className;
      const visibleName =
        [...el.querySelectorAll(".res-name")].find((node) => getComputedStyle(node).display !== "none") ??
        el;
      const range = document.createRange();
      range.selectNodeContents(visibleName);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 0.5 && rect.height > 0.5);
      const lines = [];
      for (const rect of rects) {
        if (!lines.some((top) => Math.abs(top - rect.top) < 2)) lines.push(rect.top);
      }
      const text = (visibleName.textContent || "").replace(/\s+/g, " ").trim();
      if (lines.length > 1) {
        issues.push(`${id} "${text}" renders on ${lines.length} lines`);
      }
      const nameBox = visibleName.getBoundingClientRect();
      const labelBox = el.getBoundingClientRect();
      if (visibleName.scrollWidth > visibleName.clientWidth + 1) {
        issues.push(`${id} "${text}" overflows ${visibleName.scrollWidth}>${visibleName.clientWidth}`);
      }
      if (nameBox.width > labelBox.width + 1 || nameBox.right > labelBox.right + 1 || nameBox.left < labelBox.left - 1) {
        issues.push(`${id} "${text}" overflows its label`);
      }
      const chip = el.closest(".res");
      if (chip) {
        const chipBox = chip.getBoundingClientRect();
        if (nameBox.right > chipBox.right + 1 || nameBox.left < chipBox.left - 1) {
          issues.push(`${id} "${text}" overflows its resource chip`);
        }
      }
    }
    return issues;
  });
}

async function main() {
  await waitHealthy();
  const require = createRequire(import.meta.url);
  const { chromium } = require("playwright");
  const browser = await chromium.launch({ headless: true });
  const name = `ResLbl${Date.now().toString(36).slice(-5)}`;
  const joinRes = await fetch(`${API}/api/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  const join = await joinRes.json();
  if (!join.player?.id) {
    throw new Error(`join failed: ${JSON.stringify(join)}`);
  }
  const playerId = join.player.id;
  const failures = [];

  for (const width of WIDTHS) {
    const page = await armWhatsNewDismiss(
      await browser.newPage({
        viewport: { width, height: 844 },
        deviceScaleFactor: 1,
      }),
    );
    for (const route of ROUTES) {
      await page.goto(`${WEB}/${route}?playerId=${encodeURIComponent(playerId)}`, {
        waitUntil: "networkidle",
        timeout: 45_000,
      });
      await page.waitForSelector('[data-testid="resources"]', { timeout: 20_000 });
      await dismissWhatsNew(page);
      await page.waitForTimeout(250);
      const issues = await collectResourceLabelIssues(page);
      for (const detail of issues) {
        failures.push({ width, route, detail });
      }
    }
    await page.close();
  }

  await browser.close();
  const ok = failures.length === 0;
  console.log(JSON.stringify({ ok, failures: failures.length, widths: WIDTHS, details: failures }, null, 2));
  if (!ok) process.exitCode = 1;
}

const isDirect = process.argv[1] && pathEndsWithScript(process.argv[1]);
function pathEndsWithScript(entry) {
  return entry.endsWith("resource-label-layout.mjs");
}
if (isDirect) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
