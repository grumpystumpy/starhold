#!/usr/bin/env node
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { createActiveWaitClock } from "./active-wait-clock.mjs";
import { armWhatsNewDismiss } from "./lib/dismiss-whats-new.mjs";

/**
 * First-hour new-player audit — local production build only.
 * Signup → Overview briefing → claim the starter mines → Goals and the
 * optional next step → Deuterium Extractor, Research Lab, Power Discipline,
 * Shipyard, Recon Drone, Spy Satellite, and the fleet composer.
 * No admin grants and no clock skips. Build timers run at the server speed.
 *
 * Requires a production build, server on STARHOLD_WEB (default :3001)
 * with SESSION_SECRET or the local fallback, and playwright chromium.
 * Screenshots go to FIRST_HOUR_SHOTS (default /opt/cursor/artifacts).
 */

const WEB = process.env.STARHOLD_WEB ?? "http://127.0.0.1:3001";
const API = process.env.STARHOLD_API ?? WEB;
const SHOTS = process.env.FIRST_HOUR_SHOTS ?? "/opt/cursor/artifacts";

const STARTER_CLAIMS = ["metalMine1", "solarPlant1", "crystalMine1"];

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

function parseAmount(text) {
  const raw = String(text).replace(/,/g, "").trim();
  const match = raw.match(/^(-?\d+(?:\.\d+)?)([kMBT])?$/i);
  if (!match) throw new Error(`unparsed amount "${text}"`);
  const value = Number(match[1]);
  const suffix = (match[2] || "").toLowerCase();
  const mult = suffix === "k" ? 1_000
    : suffix === "m" ? 1_000_000
      : suffix === "b" ? 1_000_000_000
        : suffix === "t" ? 1_000_000_000_000
          : 1;
  return value * mult;
}

async function resourceAmount(page, testId) {
  const text = await page.getByTestId(testId).locator(".value").innerText();
  return parseAmount(text);
}

async function assertNoHorizontalScroll(page, label, notes) {
  const { overflow, width } = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    width: window.innerWidth,
  }));
  // B7-240: under 1200px the desktop frame is supposed to scroll sideways.
  if (width < 1200) {
    if (overflow <= 1) {
      notes.push({ kind: "friction", where: label, detail: `desktop frame did not scroll (${overflow}px)` });
      throw new Error(`${label} desktop frame did not scroll (${overflow}px)`);
    }
    return;
  }
  if (overflow > 1) {
    notes.push({ kind: "friction", where: label, detail: `horizontal overflow ${overflow}px` });
    throw new Error(`${label} horizontal overflow ${overflow}px`);
  }
}

async function shot(page, name, fullPage = true) {
  await mkdir(SHOTS, { recursive: true });
  const path = `${SHOTS}/${name}.png`;
  await page.screenshot({ path, fullPage });
  return path;
}

async function resetScroll(page) {
  await page.evaluate(() => {
    document.getElementById("app")?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  });
}

async function openNav(page, id) {
  // B7-240: the desktop side nav is the only menu. Scroll it into view on a narrow viewport.
  const side = page.getByTestId(`nav-${id}`);
  await side.scrollIntoViewIfNeeded();
  await side.click();
}

function assertStarterClaimsInView(steps, label) {
  for (const stepId of STARTER_CLAIMS) {
    const step = steps.find((row) => row.id === stepId);
    if (!step) throw new Error(`missing starter step ${stepId} at ${label}`);
    if (!step.claimInView) {
      throw new Error(
        `${stepId} claimInView=false at ${label} (bottom ${step.claimBottom} viewH ${step.viewH})`,
      );
    }
  }
}

async function readSteps(page) {
  return page.locator("[data-testid^='onboarding-step-']").evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      const claim = node.querySelector("[data-testid^='onboarding-claim-']");
      const claimRect = claim ? claim.getBoundingClientRect() : null;
      const jump = node.querySelector("[data-testid^='onboarding-jump-']");
      return {
        id: (node.getAttribute("data-testid") || "").replace("onboarding-step-", ""),
        completed: node.getAttribute("data-completed"),
        claimed: node.getAttribute("data-claimed"),
        title: node.querySelector("strong")?.textContent?.trim() ?? "",
        hints: [...node.querySelectorAll(".onboarding-step-copy .hint")].map((el) => el.textContent?.trim() ?? ""),
        status: node.querySelector(".onboarding-step-actions .hint")?.textContent?.trim() ?? "",
        jump: jump?.getAttribute("href") ?? "",
        claimInView: claimRect
          ? claimRect.top >= 0 && claimRect.bottom <= window.innerHeight && claimRect.width > 0
          : false,
        claimBottom: claimRect ? Math.round(claimRect.bottom) : null,
        rowTop: Math.round(rect.top),
        viewH: window.innerHeight,
      };
    }),
  );
}

async function visibleText(page, testId) {
  const loc = page.getByTestId(testId);
  if ((await loc.count()) === 0) return "";
  if (!(await loc.isVisible())) return "";
  return (await loc.innerText()).trim();
}

async function waitLevel(page, bucket, id, level) {
  await page.waitForFunction(
    ({ bucket: key, id: rowId, level: min }) => {
      const state = window.starhold?.getState()?.[key];
      return (state?.[rowId] ?? 0) >= min;
    },
    { bucket, id, level },
    { timeout: 90_000 },
  );
}

async function clickUpgrade(page, id, notes) {
  const button = page.getByTestId(`upgrade-${id}`);
  await button.scrollIntoViewIfNeeded();
  const reason = await visibleText(page, `blocked-upgrade-${id}`);
  if (await button.isDisabled()) {
    notes.push({ kind: "stall", where: `upgrade-${id}`, detail: reason || "disabled with no reason" });
    throw new Error(`upgrade-${id} blocked: ${reason || "disabled"}`);
  }
  await button.click();
}

async function main() {
  await waitHealthy();
  const require = createRequire(import.meta.url);
  const playwright = require("playwright");
  const browser = await playwright.chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await armWhatsNewDismiss(await context.newPage());
  const errors = [];
  page.on("pageerror", (err) => errors.push(`pageerror:${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console:${msg.text()}`);
  });

  const notes = [];
  const shots = [];
  const stamp = Date.now().toString(36);
  const email = `hour_${stamp}@example.com`;
  const password = `HourTest1!${stamp}`;
  const commander = `Hour${stamp.slice(-5)}`;

  await page.goto(WEB, { waitUntil: "networkidle" });
  await page.getByTestId("auth-email").fill(email);
  await page.getByTestId("auth-password").fill(password);
  await Promise.all([
    page.waitForResponse(
      (response) => response.url().includes("/api/auth/signup") && response.ok(),
      { timeout: 20_000 },
    ),
    page.getByTestId("auth-signup-btn").click(),
  ]);
  await page.getByTestId("commander-input").fill(commander);
  await page.getByTestId("join-btn").click();
  await page.getByTestId("overview-panel").waitFor({ timeout: 30_000 });
  await page.getByTestId("onboarding-panel").waitFor({ timeout: 15_000 });

  const daily = await visibleText(page, "claim-daily");
  const dailyBox = await page.getByTestId("claim-daily").boundingBox();
  const panelBox = await page.getByTestId("onboarding-panel").boundingBox();
  const claimBelow = Boolean(
    dailyBox && panelBox && dailyBox.y >= panelBox.y + panelBox.height - 1,
  );
  notes.push({
    kind: "observe",
    where: "daily-claim",
    detail: `label=${daily || "(missing)"} claimTop=${Math.round(dailyBox?.y ?? -1)} panelBottom=${Math.round(panelBox ? panelBox.y + panelBox.height : -1)} belowBriefing=${claimBelow}`,
  });
  if (!daily || !claimBelow) {
    throw new Error(`daily claim is not under the briefing: ${daily || "(missing)"}`);
  }

  const energyClass = await page.getByTestId("res-energy").getAttribute("class");
  const energyText = await page.getByTestId("res-energy").innerText();
  notes.push({
    kind: energyClass?.includes("deficit") ? "friction" : "observe",
    where: "energy",
    detail: `${energyText.replace(/\s+/g, " ")} class=${energyClass}`,
  });

  const progress = await page.getByTestId("onboarding-progress").innerText();
  const steps = await readSteps(page);
  if (steps.length !== 8) throw new Error(`expected 8 onboarding steps, saw ${steps.length}`);
  if (!/ready to claim/i.test(progress)) {
    throw new Error(`progress line does not say rewards are ready: ${progress}`);
  }
  notes.push({ kind: "observe", where: "overview-progress", detail: progress });
  for (const stepId of STARTER_CLAIMS) {
    const step = steps.find((row) => row.id === stepId);
    if (!step) throw new Error(`missing starter step ${stepId}`);
    if (step.status !== "Ready to claim") {
      throw new Error(`${stepId} status is "${step.status}"`);
    }
    if (!step.hints.some((line) => line === "Already done. Claim the reward.")) {
      throw new Error(`${stepId} is missing the claim hint: ${step.hints.join(" | ")}`);
    }
  }
  for (const step of steps) {
    notes.push({
      kind: "observe",
      where: `step:${step.id}`,
      detail: `status=${step.status} completed=${step.completed} claimed=${step.claimed} claimInView=${step.claimInView} bottom=${step.claimBottom} viewH=${step.viewH} title=${step.title} copy=${step.hints.join(" | ")}`,
    });
  }
  assertStarterClaimsInView(steps, "390x844");
  const deutJoin = steps.find((step) => step.id === "deutSynth1");
  const energyWarning = deutJoin?.hints.find((line) => line.includes("Solar Array")) ?? "";
  notes.push({
    kind: "observe",
    where: "energy-warning",
    detail: energyWarning || "(none)",
  });

  await page.setViewportSize({ width: 360, height: 740 });
  await resetScroll(page);
  const narrowSteps = await readSteps(page);
  for (const stepId of STARTER_CLAIMS) {
    const step = narrowSteps.find((row) => row.id === stepId);
    notes.push({
      kind: "observe",
      where: `step360:${stepId}`,
      detail: `claimInView=${step?.claimInView ?? false} bottom=${step?.claimBottom ?? "?"} viewH=${step?.viewH ?? "?"}`,
    });
  }
  assertStarterClaimsInView(narrowSteps, "360x740");
  shots.push(await shot(page, "b7-152-phone-360-fold", false));
  shots.push(await shot(page, "b7-152-phone-360-overview"));
  await page.setViewportSize({ width: 390, height: 844 });
  await resetScroll(page);

  const nextGoalCount = await page.getByTestId("next-goal").count();
  const recommendedCount = await page.getByTestId("recommended-next").count();
  const highlightedAttr = await page.locator(".onboarding-step.is-next").getAttribute("data-testid");
  const highlighted = (highlightedAttr ?? "").replace("onboarding-step-", "");
  const nextIncomplete = steps.find((step) => step.completed !== "true");
  notes.push({
    kind: "observe",
    where: "competing-next",
    detail: `one next step: briefing ${highlighted || "(none)"}; next-goal=${nextGoalCount}; recommended-next=${recommendedCount}`,
  });
  if (nextGoalCount !== 0 || recommendedCount !== 0) {
    throw new Error(
      `competing next hints while the briefing is open (next-goal=${nextGoalCount}, recommended-next=${recommendedCount})`,
    );
  }
  if (energyWarning && highlighted !== "solarPlant1") {
    throw new Error(`energy warning should highlight Solar Array, saw ${highlighted}`);
  }
  if (!energyWarning && highlighted !== (nextIncomplete?.id ?? "")) {
    throw new Error(`highlighted ${highlighted} is not the next step ${nextIncomplete?.id ?? ""}`);
  }
  shots.push(await shot(page, "b7-152-phone-overview-fold", false));
  shots.push(await shot(page, "b7-70-phone-overview-join"));
  await assertNoHorizontalScroll(page, "phone overview", notes);

  const metalBefore = await resourceAmount(page, "res-metal");
  const crystalBefore = await resourceAmount(page, "res-crystal");
  for (const stepId of STARTER_CLAIMS) {
    const button = page.getByTestId(`onboarding-claim-${stepId}`);
    await button.scrollIntoViewIfNeeded();
    await button.click();
    await page.waitForFunction(
      (id) => document.querySelector(`[data-testid="onboarding-step-${id}"]`)?.getAttribute("data-claimed") === "true",
      stepId,
      { timeout: 20_000 },
    );
  }
  const metalAfter = await resourceAmount(page, "res-metal");
  const crystalAfter = await resourceAmount(page, "res-crystal");
  if (metalAfter < metalBefore + 400) {
    throw new Error(`metal did not rise (${metalBefore} -> ${metalAfter})`);
  }
  if (crystalAfter < crystalBefore + 150) {
    throw new Error(`crystal did not rise (${crystalBefore} -> ${crystalAfter})`);
  }
  notes.push({
    kind: "observe",
    where: "starter-claims",
    detail: `metal ${metalBefore} -> ${metalAfter}; crystal ${crystalBefore} -> ${crystalAfter}`,
  });

  await openNav(page, "goals");
  await page.getByTestId("onboarding-goals").waitFor({ timeout: 15_000 });
  const goalSteps = await readSteps(page);
  const goalIds = goalSteps.map((step) => step.id).join(",");
  notes.push({ kind: "observe", where: "goals-steps", detail: goalIds || "(none)" });
  if (!goalIds.includes("deutSynth1")) {
    notes.push({ kind: "friction", where: "goals", detail: `next extractor step missing from Goals (${goalIds})` });
  }
  const goalsGoal = await page.getByTestId("next-goal").getAttribute("data-next-goal-id");
  notes.push({ kind: "observe", where: "goals-next-goal", detail: goalsGoal || "(missing)" });
  await assertNoHorizontalScroll(page, "phone goals", notes);
  shots.push(await shot(page, "b7-70-phone-goals"));

  await page.getByTestId("onboarding-jump-deutSynth1").click();
  await page.getByTestId("upgrade-deutSynth").waitFor({ timeout: 15_000 });
  const deutReason = await visibleText(page, "blocked-upgrade-deutSynth");
  const buildingsHint = await page.locator("[data-testid='buildings-panel'] .hint").last().innerText();
  notes.push({
    kind: deutReason ? "friction" : "observe",
    where: "deut-upgrade",
    detail: deutReason || "upgrade enabled",
  });
  notes.push({ kind: "observe", where: "buildings-hint", detail: buildingsHint });
  shots.push(await shot(page, "b7-70-phone-buildings-deut"));
  await clickUpgrade(page, "deutSynth", notes);
  await waitLevel(page, "buildings", "deutSynth", 1);
  const energyAfterDeut = (await page.getByTestId("res-energy").innerText()).replace(/\s+/g, " ");
  const energyClassAfter = await page.getByTestId("res-energy").getAttribute("class");
  const deutDeficit = Boolean(energyClassAfter?.includes("deficit"));
  notes.push({
    kind: deutDeficit && !energyWarning ? "friction" : "observe",
    where: "energy-after-deut",
    detail: `${energyAfterDeut} class=${energyClassAfter} warning=${energyWarning || "(none)"}`,
  });
  if (deutDeficit && !energyWarning) {
    throw new Error(`extractor dropped energy into deficit with no briefing warning: ${energyAfterDeut}`);
  }
  notes.push({ kind: "observe", where: "deut-built", detail: "Deuterium Extractor reached level 1" });

  await openNav(page, "overview");
  await page.getByTestId("onboarding-claim-deutSynth1").waitFor({ timeout: 15_000 });
  await page.getByTestId("onboarding-claim-deutSynth1").click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="onboarding-step-deutSynth1"]')?.getAttribute("data-claimed") === "true",
    undefined,
    { timeout: 20_000 },
  );

  await openNav(page, "research");
  await page.getByTestId("research-btn-energyTech").waitFor({ timeout: 15_000 });
  const powerLabel = await page.getByTestId("research-btn-energyTech").innerText();
  const powerReason = await visibleText(page, "blocked-research-energyTech");
  const opticsLabel = await page.getByTestId("research-btn-espionageTech").innerText();
  const opticsReason = await visibleText(page, "blocked-research-espionageTech");
  notes.push({
    kind: "observe",
    where: "research-before-lab",
    detail: `Power Discipline button "${powerLabel}" ${powerReason}; Shadow Optics button "${opticsLabel}" ${opticsReason}`,
  });
  shots.push(await shot(page, "b7-70-phone-research-before-lab"));

  await openNav(page, "buildings");
  await page.getByTestId("upgrade-researchLab").waitFor({ timeout: 15_000 });
  await clickUpgrade(page, "researchLab", notes);
  await waitLevel(page, "buildings", "researchLab", 1);
  notes.push({ kind: "observe", where: "lab-built", detail: "Research Lab reached level 1" });

  await openNav(page, "overview");
  const recommendedAfterLabCount = await page.getByTestId("recommended-next").count();
  notes.push({
    kind: "observe",
    where: "recommended-after-lab",
    detail: recommendedAfterLabCount === 0
      ? "hidden while the briefing is open"
      : await page.getByTestId("recommended-next").innerText(),
  });
  if (recommendedAfterLabCount !== 0) {
    throw new Error("recommended-next is visible while the briefing is still open");
  }

  await openNav(page, "research");
  const powerButton = page.getByTestId("research-btn-energyTech");
  await powerButton.scrollIntoViewIfNeeded();
  const powerBlocked = await visibleText(page, "blocked-research-energyTech");
  if (await powerButton.isDisabled()) {
    notes.push({ kind: "stall", where: "research-energyTech", detail: powerBlocked || "disabled" });
    throw new Error(`Power Discipline blocked after the lab: ${powerBlocked}`);
  }
  await powerButton.click();
  await waitLevel(page, "research", "energyTech", 1);
  notes.push({ kind: "observe", where: "research-done", detail: "Power Discipline reached level 1" });

  await openNav(page, "overview");
  await page.getByTestId("onboarding-claim-researchLab1").waitFor({ timeout: 20_000 });
  await page.getByTestId("onboarding-claim-researchLab1").click();

  await openNav(page, "buildings");
  await clickUpgrade(page, "shipyard", notes);
  await waitLevel(page, "buildings", "shipyard", 1);
  notes.push({ kind: "observe", where: "yard-built", detail: "Shipyard reached level 1" });

  await openNav(page, "shipyard");
  const scoutButton = page.getByTestId("build-scout");
  await scoutButton.scrollIntoViewIfNeeded();
  const scoutName = await page.getByTestId("ship-scout").locator("h3").innerText();
  const scoutBlocked = await visibleText(page, "blocked-build-scout");
  notes.push({
    kind: scoutBlocked ? "friction" : "observe",
    where: "shipyard-scout",
    detail: `${scoutName}; ${scoutBlocked || "build enabled"}`,
  });
  if (await scoutButton.isDisabled()) {
    throw new Error(`Recon Drone blocked: ${scoutBlocked}`);
  }
  shots.push(await shot(page, "b7-70-phone-shipyard"));
  await scoutButton.click();
  await waitLevel(page, "ships", "scout", 1);

  const probeButton = page.getByTestId("build-probe");
  await probeButton.scrollIntoViewIfNeeded();
  const probeBlocked = await visibleText(page, "blocked-build-probe");
  if (await probeButton.isDisabled()) {
    notes.push({ kind: "stall", where: "shipyard-probe", detail: probeBlocked || "disabled" });
    throw new Error(`Spy Satellite blocked: ${probeBlocked}`);
  }
  await probeButton.click();
  await waitLevel(page, "ships", "probe", 1);
  notes.push({ kind: "observe", where: "hulls", detail: "Recon Drone and Spy Satellite built" });

  await openNav(page, "overview");
  await page.getByTestId("onboarding-claim-shipyardScout1").waitFor({ timeout: 20_000 });
  await page.getByTestId("onboarding-claim-shipyardScout1").click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="onboarding-step-shipyardScout1"]')?.getAttribute("data-claimed") === "true",
    undefined,
    { timeout: 20_000 },
  );
  await page.getByTestId("onboarding-claim-firstReconOrExpedition").click();
  await page.waitForFunction(
    () => document.querySelector('[data-testid="onboarding-step-firstReconOrExpedition"]')?.getAttribute("data-claimed") === "true",
    undefined,
    { timeout: 20_000 },
  );
  const progressLate = await page.getByTestId("onboarding-progress").innerText();
  notes.push({ kind: "observe", where: "overview-after-claims", detail: progressLate });

  await page.getByTestId("onboarding-jump-firstReconOrExpedition").click();
  await page.getByTestId("galaxy-panel").waitFor({ timeout: 15_000 });
  const scanLabel = await visibleText(page, "galaxy-scan-system");
  const maxExpedition = await visibleText(page, "galaxy-max-expeditions");
  const deepSpace = await visibleText(page, "galaxy-deep-space");
  if (!scanLabel) throw new Error("scan button missing on the first Galaxy visit");
  if (maxExpedition) {
    throw new Error(`Send max expeditions visible before a resolved expedition: ${maxExpedition}`);
  }
  const galaxyText = await page.getByTestId("galaxy-panel").innerText();
  if (/Send max uses the Expedition preset/.test(galaxyText)) {
    throw new Error("Send max help text visible before a resolved expedition");
  }
  notes.push({
    kind: "observe",
    where: "galaxy",
    detail: `scan="${scanLabel}" maxExpeditions="(hidden)" deepSpace="${deepSpace.replace(/\s+/g, " ")}"`,
  });
  shots.push(await shot(page, "b7-70-phone-galaxy"));

  await openNav(page, "fleet");
  await page.getByTestId("fleet-form").waitFor({ timeout: 15_000 });
  const presetText = await page.getByTestId("fleet-preset").innerText();
  const orbit = await visibleText(page, "fleet-orbit-ships");
  const emptyOrbit = await visibleText(page, "fleet-orbit-empty");
  if (/Moon Destruction|Mini Planet Destruction/.test(presetText)) {
    throw new Error(`locked presets visible: ${presetText}`);
  }
  notes.push({
    kind: "observe",
    where: "fleet",
    detail: `presets=${presetText.replace(/\s+/g, " ")}; orbit=${(orbit || emptyOrbit).replace(/\s+/g, " ")}`,
  });
  const fleetHint = await page.getByTestId("fleet-orbit-hint").innerText();
  notes.push({ kind: "observe", where: "fleet-hint", detail: fleetHint.replace(/\s+/g, " ") });
  if (!/1 Recon Drone/.test(fleetHint)) {
    throw new Error(`fleet example does not name the Recon Drone: ${fleetHint}`);
  }
  const fleetNext = page.getByTestId("fleet-next");
  const nextReason = await visibleText(page, "fleet-next-blocked");
  const nextDisabled = await fleetNext.isDisabled();
  notes.push({
    kind: nextDisabled ? "friction" : "observe",
    where: "fleet-next-before-count",
    detail: `${nextDisabled ? "disabled" : "enabled"} ${nextReason}`,
  });
  await page.getByTestId("fleet-count-scout").fill("1");
  await page.getByTestId("fleet-count-scout").dispatchEvent("input");
  await page.waitForFunction(
    () => {
      const button = document.querySelector("[data-testid='fleet-next']");
      return button instanceof HTMLButtonElement && !button.disabled;
    },
    undefined,
    { timeout: 10_000 },
  );
  await fleetNext.click();
  await page.getByTestId("fleet-send-review").waitFor({ timeout: 10_000 });
  const review = await page.getByTestId("fleet-send-review").innerText();
  notes.push({
    kind: "observe",
    where: "fleet-review",
    detail: `step 2 opened, fleet not sent: ${review.replace(/\s+/g, " ").slice(0, 280)}`,
  });
  await page.getByTestId("fleet-back").click();
  await assertNoHorizontalScroll(page, "phone fleet", notes);
  shots.push(await shot(page, "b7-70-phone-fleet"));
  await page.setViewportSize({ width: 360, height: 740 });
  shots.push(await shot(page, "b7-152-phone-360-fleet", false));

  await page.setViewportSize({ width: 1280, height: 800 });
  await openNav(page, "overview");
  await page.getByTestId("onboarding-panel").waitFor({ timeout: 15_000 });
  await assertNoHorizontalScroll(page, "desktop overview", notes);
  shots.push(await shot(page, "b7-152-desktop-overview-fold", false));
  shots.push(await shot(page, "b7-70-desktop-overview"));
  await openNav(page, "goals");
  await assertNoHorizontalScroll(page, "desktop goals", notes);
  await openNav(page, "fleet");
  await page.getByTestId("fleet-form").waitFor({ timeout: 15_000 });
  await assertNoHorizontalScroll(page, "desktop fleet", notes);
  shots.push(await shot(page, "b7-70-desktop-fleet"));

  notes.push({
    kind: "observe",
    where: "colony-foundation",
    detail: `${progressLate}; colony foundation stays open after the first builds`,
  });

  for (let sample = 1; sample <= 2; sample += 1) {
    const sampleContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const samplePage = await armWhatsNewDismiss(await sampleContext.newPage());
    const sampleStamp = `${Date.now().toString(36)}${sample}`;
    await samplePage.goto(WEB, { waitUntil: "networkidle" });
    await samplePage.getByTestId("auth-email").fill(`slot_${sampleStamp}@example.com`);
    await samplePage.getByTestId("auth-password").fill(`HourTest1!${sampleStamp}`);
    await Promise.all([
      samplePage.waitForResponse(
        (response) => response.url().includes("/api/auth/signup") && response.ok(),
        { timeout: 20_000 },
      ),
      samplePage.getByTestId("auth-signup-btn").click(),
    ]);
    await samplePage.getByTestId("commander-input").fill(`Slot${sampleStamp.slice(-4)}`);
    await samplePage.getByTestId("join-btn").click();
    await samplePage.getByTestId("onboarding-panel").waitFor({ timeout: 30_000 });
    await resetScroll(samplePage);
    const sampleEnergy = (await samplePage.getByTestId("res-energy").innerText()).replace(/\s+/g, " ");
    const sampleCoords = (await samplePage.getByTestId("planet-coords").innerText()).replace(/\s+/g, " ");
    const sampleSteps = await readSteps(samplePage);
    const sampleWarning = sampleSteps.find((step) => step.id === "deutSynth1")?.hints.find((line) => line.includes("Solar Array")) ?? "";
    const sampleHighlight = await samplePage.locator(".onboarding-step.is-next").getAttribute("data-testid");
    assertStarterClaimsInView(sampleSteps, `sample ${sample} 390x844`);
    notes.push({
      kind: "observe",
      where: `energy-sample-${sample}-before`,
      detail: `${sampleCoords} | ${sampleEnergy} | warning=${sampleWarning || "(none)"} | highlight=${sampleHighlight ?? "(none)"}`,
    });
    await samplePage.getByTestId("onboarding-jump-deutSynth1").click();
    await samplePage.getByTestId("upgrade-deutSynth").waitFor({ timeout: 15_000 });
    await clickUpgrade(samplePage, "deutSynth", notes);
    await waitLevel(samplePage, "buildings", "deutSynth", 1);
    const sampleAfter = (await samplePage.getByTestId("res-energy").innerText()).replace(/\s+/g, " ");
    const sampleClass = await samplePage.getByTestId("res-energy").getAttribute("class");
    notes.push({
      kind: "observe",
      where: `energy-sample-${sample}-after`,
      detail: `${sampleAfter} class=${sampleClass} warning=${sampleWarning || "(none)"}`,
    });
    if (sampleClass?.includes("deficit") && !sampleWarning) {
      throw new Error(`sample ${sample} extractor deficit without a warning: ${sampleAfter}`);
    }
    await sampleContext.close();
  }

  const noise = errors.filter((line) => !/favicon|Failed to load resource/i.test(line));
  if (noise.length) throw new Error(`console/page errors: ${noise.join(" | ")}`);

  const report = { commander, notes, shots };
  console.log(`FIRST_HOUR_AUDIT_REPORT ${JSON.stringify(report)}`);
  console.log("FIRST_HOUR_AUDIT_OK", notes.filter((row) => row.kind === "friction").length, "friction notes");
  await browser.close();
}

main().catch((err) => {
  console.error("FIRST_HOUR_AUDIT_FAIL", err);
  process.exit(1);
});
