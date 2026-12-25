#!/usr/bin/env node
/**
 * CB-78B layout gate: fail if any resource tile text or alliance tab label overflows,
 * or if the active alliance tab underline is transparent.
 * Widths: 360, 390, 1280.
 */
import { chromium } from "playwright";

const WEB = process.env.STARHOLD_WEB ?? "http://127.0.0.1:3001";
const WIDTHS = [360, 390, 1280];

async function joinAndGo(page, route) {
  await page.goto(WEB);
  await page.click('[data-testid="pwa-install-dismiss"], button:has-text("Don\'t show again")').catch(() => {});
  await page.waitForTimeout(300);
  await page.waitForSelector('[data-testid="commander-input"]', { timeout: 10000 });
  await page.fill('[data-testid="commander-input"]', "Cb78b" + Date.now().toString(36).slice(-4));
  await page.click('[data-testid="join-btn"]');
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.querySelectorAll('[data-testid="whats-new"], .whats-new-backdrop').forEach(el => el.remove()));
  if (route === "alliances") {
    const url = page.url().replace("/overview", "/alliances");
    await page.goto(url);
    await page.waitForTimeout(800);
    await page.evaluate(() => document.querySelectorAll('[data-testid="whats-new"], .whats-new-backdrop').forEach(el => el.remove()));
    await page.fill('[data-testid="alliance-name"]', "Cb78bAlly");
    await page.fill('[data-testid="alliance-tag"]', "C" + Date.now().toString(36).slice(-2).toUpperCase());
    await page.click('[data-testid="alliance-create-btn"]', { force: true });
    await page.waitForTimeout(1500);
  }
}

async function checkResources(page) {
  return page.evaluate(() => {
    const issues = [];
    for (const tile of document.querySelectorAll(".resource-bar .res")) {
      if (tile.scrollWidth > tile.clientWidth + 1 || tile.scrollHeight > tile.clientHeight + 1) {
        issues.push(`resource tile overflow: ${tile.className} sw=${tile.scrollWidth} cw=${tile.clientWidth}`);
      }
      for (const node of tile.querySelectorAll(".label, .value, .sub, .res-sub-rate, .res-sub-fill")) {
        if (node.scrollWidth > node.clientWidth + 1) {
          issues.push(`resource text overflow: ${node.className} "${node.textContent.trim().slice(0,40)}" sw=${node.scrollWidth} cw=${node.clientWidth}`);
        }
      }
    }
    return issues;
  });
}

async function checkAlliances(page) {
  return page.evaluate(() => {
    const issues = [];
    for (const tab of document.querySelectorAll(".alliance-tab")) {
      if (tab.scrollWidth > tab.clientWidth + 2) {
        issues.push(`alliance tab label overflow: "${tab.innerText.trim()}" sw=${tab.scrollWidth} cw=${tab.clientWidth}`);
      }
      if (tab.getAttribute("aria-selected") === "true") {
        const st = getComputedStyle(tab);
        const color = st.borderBottomColor;
        const width = st.borderBottomWidth;
        if (width !== "3px" || color === "rgba(0, 0, 0, 0)" || color === "transparent") {
          issues.push(`active alliance underline bad: width=${width} color=${color}`);
        }
      }
    }
    return issues;
  });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const allIssues = [];
  for (const w of WIDTHS) {
    const overview = await browser.newPage({ viewport: { width: w, height: 900 } });
    await joinAndGo(overview, "overview");
    const resIssues = await checkResources(overview);
    allIssues.push(...resIssues.map(i => `[${w}] ${i}`));
    await overview.close();
    const alliances = await browser.newPage({ viewport: { width: w, height: 900 } });
    await joinAndGo(alliances, "alliances");
    const allyIssues = await checkAlliances(alliances);
    allIssues.push(...allyIssues.map(i => `[${w}] ${i}`));
    await alliances.close();
  }
  await browser.close();
  if (allIssues.length) {
    console.error("CB-78B layout check FAILED:");
    for (const i of allIssues) console.error("  " + i);
    process.exit(1);
  }
  console.log("CB-78B layout check PASSED (no overflow, underline visible) at 360/390/1280");
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
