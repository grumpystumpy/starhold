#!/usr/bin/env node
import { createActiveWaitClock } from "./active-wait-clock.mjs";
/**
 * Quality gate for alliance chat, shared intel, galaxy markers, and
 * Joint Strike proposals. Local production build only.
 *
 * Flow: signup → create/join (2 users) → chat → share spy intel →
 * marker on galaxy → propose strike → persist across reload.
 */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fleetToStep2 } from "./lib/fleet-two-step.mjs";
import { armWhatsNewDismiss } from "./lib/dismiss-whats-new.mjs";

const WEB = process.env.STARHOLD_WEB ?? "http://127.0.0.1:3001";
const API = process.env.STARHOLD_API ?? WEB;

async function waitHealthy(ms = 60_000) {
  const activeClock = createActiveWaitClock();
  while (activeClock.elapsed() < ms) {
    try {
      const res = await fetch(`${API}/api/health`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("API health timeout");
}

async function logChatWaitFailure(page, apiRequestCount, error) {
  let diagnostics;
  try {
    diagnostics = await page.evaluate(() => {
      const isVisible = (element) => {
        if (!element || element.hidden) return false;
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" &&
          rect.width > 0 && rect.height > 0;
      };
      const chatLog = document.querySelector('[data-testid="alliance-chat-log"]');
      return {
        allianceChatMessages: chatLog ? chatLog.innerText : "missing",
        visibleFlashNoticeText: [
          ...document.querySelectorAll(
            '[data-testid^="flash-"], [role="status"], [role="alert"]',
          ),
        ]
          .filter(isVisible)
          .map((element) => element.innerText),
        activeNavPage: {
          link: document.querySelector("a[data-nav].active")?.getAttribute("data-nav") ??
            "missing",
          dropdown: document.querySelector("[data-nav-select]")?.value ?? "missing",
        },
      };
    });
  } catch (diagnosticError) {
    console.error("QUALITY_GATE_ALLIANCE_CHAT_DIAGNOSTICS_READ_FAIL", diagnosticError);
  }
  console.error(
    "QUALITY_GATE_ALLIANCE_CHAT_WAIT_DIAGNOSTICS",
    JSON.stringify({
      url: page.url(),
      ...diagnostics,
      pageBApiRequestsAfterPost: apiRequestCount,
      error: String(error),
    }, null, 2),
  );
  try {
    const dir = path.resolve("ui-review-out-alliance-intel");
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({
      path: path.join(dir, "chat-wait-failure.png"),
      fullPage: true,
    });
  } catch (screenshotError) {
    console.error("QUALITY_GATE_ALLIANCE_CHAT_SCREENSHOT_FAIL", screenshotError);
  }
}

async function submitChat(page, body) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const pending = page
      .waitForResponse(
        (r) =>
          r.url().includes("/api/alliance/chat") &&
          r.request().method() === "POST" &&
          r.ok(),
        { timeout: 5_000 },
      )
      .catch(() => null);
    await page.evaluate((text) => {
      const input = document.querySelector(
        '[data-testid="alliance-chat-body"]',
      );
      const form = document.querySelector("#alliance-chat-form");
      if (!(input instanceof HTMLInputElement) || !(form instanceof HTMLFormElement)) {
        return;
      }
      input.value = text;
      form.requestSubmit();
    }, body);
    if (await pending) return;
  }
  throw new Error("chat post failed");
}

async function signupAndJoin(page, email, password, commander, invite = "") {
  const start = invite
    ? `${WEB}/?invite=${encodeURIComponent(invite)}`
    : WEB;
  await page.goto(start, { waitUntil: "networkidle" });
  await page.getByTestId("auth-email").fill(email);
  await page.getByTestId("auth-password").fill(password);
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().includes("/api/auth/signup") && r.ok(),
      { timeout: 15_000 },
    ),
    page.getByTestId("auth-signup-btn").click(),
  ]);
  await page.getByTestId("commander-input").fill(commander);
  await page.getByTestId("join-btn").click();
  await page.getByTestId("overview-panel").waitFor({ timeout: 20_000 });
}

async function buildProbe(page) {
  await page.getByTestId("nav-buildings").click();
  await page.getByTestId("building-shipyard").waitFor({ timeout: 10_000 });
  const level = page.getByTestId("building-level-shipyard");
  if ((await level.textContent())?.trim() !== "L1") {
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes("/api/upgrade") && r.ok(),
        { timeout: 15_000 },
      ),
      page.getByTestId("upgrade-shipyard").click(),
    ]);
    await page.waitForFunction(() => {
      const el = document.querySelector(
        '[data-testid="building-level-shipyard"]',
      );
      return el?.textContent?.trim() === "L1";
    }, null, { timeout: 25_000 });
  }
  await page.getByTestId("nav-shipyard").click();
  await page.waitForFunction(() => {
    const btn = document.querySelector('[data-testid="build-probe"]');
    return btn instanceof HTMLButtonElement && !btn.disabled;
  }, null, { timeout: 15_000 });
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().includes("/api/build-ship") && r.ok(),
      { timeout: 15_000 },
    ),
    page.getByTestId("build-probe").click(),
  ]);
  // Build buttons arm a short click-suppress window; wait it out before nav.
  await page.waitForTimeout(400);
  await page.getByTestId("nav-fleet").click();
  if ((await page.locator("#fleet-form").count()) === 0) {
    await page.getByTestId("nav-fleet").click();
  }
  await page.getByTestId("fleet-count-probe").waitFor({ timeout: 25_000 });
}

async function main() {
  await waitHealthy();
  const require = createRequire(import.meta.url);
  const playwright = require("playwright");
  const browser = await playwright.chromium.launch({ headless: true });
  const stamp = Date.now().toString(36);
  const tag = `C${stamp.slice(-3)}`.toUpperCase().slice(0, 4);
  const chatBody = `Hold the lane ${stamp}`;
  const markerNote = `Siege ${stamp.slice(-4)}`;
  const logs = [];

  const contextA = await browser.newContext();
  const pageA = await armWhatsNewDismiss(await contextA.newPage());
  const emailA = `gate_chat_a_${stamp}@example.com`;
  const commanderA = `Ca${stamp.slice(-4)}`;
  await signupAndJoin(pageA, emailA, `GateTest1!${stamp}`, commanderA);
  logs.push("signup_a");

  await pageA.getByTestId("nav-alliances").click();
  await pageA.getByTestId("alliance-create-form").waitFor({ timeout: 10_000 });
  await pageA.getByTestId("alliance-name").fill(`Chat ${stamp.slice(-4)}`);
  await pageA.getByTestId("alliance-tag").fill(tag);
  await Promise.all([
    pageA.waitForResponse(
      (r) => r.url().includes("/api/alliance/create") && r.ok(),
      { timeout: 15_000 },
    ),
    pageA.getByTestId("alliance-create-btn").click(),
  ]);
  await pageA.getByTestId("alliance-tab-messaging").click();
  await pageA.getByTestId("alliance-chat-form").waitFor({ timeout: 10_000 });
  logs.push("alliance_created");

  const contextB = await browser.newContext();
  const pageB = await armWhatsNewDismiss(await contextB.newPage());
  const commanderB = `Cb${stamp.slice(-4)}`;
  const invite = await pageA.evaluate(async () => {
    const minted = await fetch("/api/invite", { method: "POST", credentials: "include" });
    const body = await minted.json();
    if (!minted.ok || !body.code) {
      throw new Error(`intel invite: ${JSON.stringify(body)}`);
    }
    return body.code;
  });
  await signupAndJoin(
    pageB,
    `gate_chat_b_${stamp}@example.com`,
    `GateTest1!${stamp}b`,
    commanderB,
    invite,
  );
  await pageB.getByTestId("nav-alliances").click();
  const joinBtn = pageB
    .locator(".alliance-dir-row", { hasText: `[${tag}]` })
    .locator("[data-alliance-join]");
  await joinBtn.waitFor({ timeout: 15_000 });
  await Promise.all([
    pageB.waitForResponse(
      (r) => r.url().includes("/api/alliance/join") && r.ok(),
      { timeout: 15_000 },
    ),
    joinBtn.click(),
  ]);
  await pageB.getByTestId("alliance-tab-messaging").click();
  await pageB.getByTestId("alliance-chat-form").waitFor({ timeout: 10_000 });
  logs.push("joined_b");

  let pageBApiRequestsAfterPost = 0;
  let allianceChatPostStarted = false;
  pageA.on("request", (request) => {
    if (
      request.url().includes("/api/alliance/chat") &&
      request.method() === "POST"
    ) {
      allianceChatPostStarted = true;
    }
  });
  pageB.on("request", (request) => {
    if (allianceChatPostStarted && request.url().includes("/api/")) {
      pageBApiRequestsAfterPost += 1;
    }
  });
  await submitChat(pageA, chatBody);
  try {
    // Quiet commanders poll every 90s, and alliance chat rides that poll.
    await pageB.getByText(chatBody).waitFor({ timeout: 120_000 });
  } catch (error) {
    await logChatWaitFailure(pageB, pageBApiRequestsAfterPost, error);
    throw error;
  }
  logs.push("chat_shared");

  await buildProbe(pageA);
  await fleetToStep2(pageA, { probe: 1 });
  await pageA.selectOption('[data-testid="fleet-mission"]', "espionage");
  await pageA.waitForTimeout(300);
  const target = pageA.getByTestId("fleet-target");
  await target.waitFor({ timeout: 10_000 });
  const value = await target
    .locator("option", { hasText: commanderB })
    .getAttribute("value");
  if (!value) throw new Error(`no spy target for ${commanderB}`);
  await Promise.all([
    pageA.waitForResponse(
      (r) => r.url().includes("/api/launch-fleet") && r.ok(),
      { timeout: 15_000 },
    ),
    pageA.evaluate((planetValue) => {
      const select = document.querySelector('[data-testid="fleet-target"]');
      const form = document.querySelector("#fleet-form");
      if (select instanceof HTMLSelectElement && form instanceof HTMLFormElement) {
        select.value = planetValue;
        form.requestSubmit();
      }
    }, value),
  ]);
  // Spy share moved off Fleet onto Messages (B7-52 declutter).
  await pageA.getByTestId("nav-messages").click();
  await pageA.waitForSelector('[data-testid="messages-panel"]', { timeout: 15_000 });
  const share = pageA.locator('[data-testid^="share-intel-"]').first();
  await share.waitFor({ timeout: 30_000 });
  await Promise.all([
    pageA.waitForResponse(
      (r) => r.url().includes("/api/alliance/intel/share") && r.ok(),
      { timeout: 15_000 },
    ),
    share.click(),
  ]);
  logs.push("intel_shared");

  await pageB.getByTestId("nav-alliances").click();
  await pageB.getByTestId("alliance-tab-overview").click();
  const openIntel = pageB.locator('[data-testid^="alliance-intel-open-"]').first();
  // Quiet commanders poll every 90s, and shared intel rides that poll.
  await openIntel.waitFor({ timeout: 120_000 });
  const intelText = await pageB.getByTestId("alliance-intel").innerText();
  if (!intelText.includes(commanderB)) {
    throw new Error(`ally intel missing target ${commanderB}: ${intelText}`);
  }
  await openIntel.click();
  await pageB.getByText(/resources /).waitFor({ timeout: 10_000 });
  logs.push("intel_opened");

  await pageA.getByTestId("nav-galaxy").click();
  await pageA.getByTestId("galaxy-slot-1").waitFor({ timeout: 10_000 });
  const home = await pageA.evaluate(() => {
    const galaxy = window.starhold.getState().galaxy;
    const own = document.querySelector(".galaxy-slot-own");
    const slot = Number((own?.getAttribute("data-testid") ?? "").replace("galaxy-slot-", ""));
    return { galaxy: galaxy?.galaxy, system: galaxy?.system, slot };
  });
  if (!home?.galaxy || !home?.system || !home?.slot) {
    throw new Error(`missing home coords for marker: ${JSON.stringify(home)}`);
  }
  await pageA.evaluate(async ({ coords, note }) => {
    if (window.starhold?.upsertMarker) {
      await window.starhold.upsertMarker(coords, note);
    }
  }, { coords: home, note: markerNote });
  const markerSel = `[data-testid="galaxy-marker-${home.slot}"]`;
  const pin = pageA.locator(markerSel);
  await pin.waitFor({ timeout: 10_000 });
  const tip = await pin.getAttribute("title");
  if (!tip || !tip.includes(markerNote) || !tip.includes(commanderA)) {
    throw new Error(`marker tooltip missing note or author: ${tip}`);
  }
  logs.push("marker_placed");

  await pageB.getByTestId("nav-galaxy").click();
  // Quiet commanders poll every 90s, and shared markers ride that poll.
  await pageB.locator(markerSel).waitFor({ timeout: 120_000 });
  logs.push("marker_visible_ally");

  await pageA.reload({ waitUntil: "networkidle" });
  await pageA.getByTestId("nav-alliances").click();
  await pageA.getByTestId("alliance-tab-messaging").click();
  await pageA.getByText(chatBody).waitFor({ timeout: 20_000 });
  await pageA.getByTestId("nav-galaxy").click();
  await pageA.locator(markerSel).waitFor({ timeout: 15_000 });
  logs.push("persist_reload");

  const playerAId = await pageA.evaluate(() => window.starhold.getState().playerId);
  if (!playerAId) throw new Error("missing player A before Joint Strike");
  const grantScout = await fetch(`${API}/api/e2e/grant`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ playerId: playerAId, ships: { scout: 1 } }),
  });
  if (!grantScout.ok) throw new Error(`player A scout grant failed ${grantScout.status}`);
  await pageA.reload({ waitUntil: "networkidle" });
  await pageA.waitForFunction(
    () => (window.starhold.getState().ships?.scout ?? 0) >= 1,
    null,
    { timeout: 15_000 },
  );
  await pageA.getByTestId("nav-galaxy").click();
  await pageA.getByTestId("galaxy-slot-open-1").click();
  const propose = pageA.getByTestId("galaxy-propose-1");
  await propose.waitFor({ state: "visible", timeout: 10_000 });

  await Promise.all([
    pageA.waitForResponse(
      (r) => r.url().includes("/api/alliance/plan-strike") && r.ok(),
      { timeout: 15_000 },
    ),
    propose.click(),
  ]);
  await pageA.getByText("Joint Strike armed").waitFor({ timeout: 10_000 });
  const flash = await pageA.getByTestId("flash-ok").innerText();
  const strikeCoords = flash.match(/(\d+:\d+:\d+)/)?.[1];
  if (!strikeCoords) {
    throw new Error(`Joint Strike flash missing target coords: ${flash}`);
  }
  await fleetToStep2(pageA, { scout: 1 });
  const openAcs = pageA.getByTestId("fleet-open-acs");
  await openAcs.waitFor({ timeout: 10_000 });
  if (!(await openAcs.isChecked())) {
    throw new Error("Joint Strike deep-link did not arm Open ACS");
  }
  const mission = pageA.locator('[name="fleet-mission"]');
  if ((await mission.inputValue()) !== "raid") {
    throw new Error("Joint Strike prefill did not retain raid mission");
  }
  const strikeTarget = await pageA.locator("#fleet-target").inputValue();
  if (strikeTarget !== `coords:${strikeCoords}`) {
    throw new Error(`Joint Strike prefill target changed: ${strikeTarget}`);
  }
  await pageA.getByTestId("nav-alliances").click();
  await pageA.getByTestId("alliance-tab-messaging").click();
  await pageA
    .getByText(new RegExp(`proposed Joint Strike on ${strikeCoords}`))
    .waitFor({ timeout: 10_000 });
  logs.push("strike_proposed");

  await pageA.getByTestId("nav-fleet").click();
  await fleetToStep2(pageA, { scout: 1 });
  await pageA.getByTestId("propose-joint-strike").waitFor({ timeout: 10_000 });
  logs.push("fleet_propose_visible");

  await contextB.close();
  await contextA.close();
  await browser.close();
  console.log("QUALITY_GATE_ALLIANCE_INTEL_OK", logs.join(","));
}

main().catch((err) => {
  console.error("QUALITY_GATE_ALLIANCE_INTEL_FAIL", err);
  process.exit(1);
});
