#!/usr/bin/env node
import { createActiveWaitClock } from "./active-wait-clock.mjs";
/**
 * UI layout check: screenshots + bounding-box overlap/overflow detection.
 * Viewports: wide 1920×1080, desktop 1280×800, phone 390×844 (touch, layout viewport).
 * B7-240: every NAV_PAGES route plus Security. Phone keeps the three-column frame and scrolls.
 *
 * Env:
 *   STARHOLD_WEB   base URL (default http://127.0.0.1:3001)
 *   STARHOLD_API   API base (default STARHOLD_WEB)
 *   UI_REVIEW_OUT  artifact dir (default ./ui-review-out)
 *   UI_REVIEW_UPDATE_BASELINE  path to previous JSON report for screenshot-diff gate
 *   UI_REVIEW_FAIL_ON  comma list: overlap,overflow,forbidden,contrast (default all)
 *   UI_REVIEW_BASELINE_DIR  dir of baseline PNGs; new diffs fail when set
 */
import { createRequire } from "node:module";
import { mkdir, writeFile, readFile, access } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { armWhatsNewDismiss, dismissWhatsNew } from "./lib/dismiss-whats-new.mjs";
import { fleetToStep2 } from "./lib/fleet-two-step.mjs";
import { collectResourceLabelIssues } from "./resource-label-layout.mjs";

const WEB = process.env.STARHOLD_WEB ?? "http://127.0.0.1:3001";
const API = process.env.STARHOLD_API ?? WEB;
const OUT =
  process.env.UI_REVIEW_OUT ??
  path.resolve(process.cwd(), "ui-review-out");
const FAIL_ON = new Set(
  (process.env.UI_REVIEW_FAIL_ON ?? "overlap,overflow,forbidden,contrast")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);
const BASELINE_DIR = process.env.UI_REVIEW_BASELINE_DIR ?? "";
const MAX_DIFF_RATIO = Number(process.env.UI_REVIEW_MAX_DIFF_RATIO ?? "0.02");

const ROUTES = [
  "overview",
  "goals",
  "buildings",
  "defenses",
  "shipyard",
  "research",
  "empire",
  "fleet",
  "simulator",
  "galaxy",
  "shop",
  "officers",
  "skills",
  "highscore",
  "alliances",
  "seasons",
  "messages",
  "security",
];

const VIEWPORTS = [
  { name: "wide", width: 1920, height: 1080 },
  { name: "desktop", width: 1280, height: 800 },
  // B7-240: 390×844 with touch, but not Playwright isMobile. Chromium's mobile
  // flag grows the layout viewport to the 1280px frame and pans the visual
  // viewport, so document scrollLeft stays 0 and clicks miss. A 390px layout
  // viewport (what this check forces, and what a narrow window uses) scrolls
  // the desktop frame on both axes. Real phones get width=1280 from index.html
  // and pinch-zoom; the meta tag is still asserted below.
  { name: "phone", width: 390, height: 844, touch: true },
];

/** Round-2 contract: must not appear as user-facing labels. */
const FORBIDDEN_LABELS = [
  "Lunar Base",
  "Sensor Phalanx",
  "Jump Gate",
  "Death Star",
  "Colony Ship",
  "Outpost Cradle",
  "Swarm Mothership",
  "Spy Probe",
  "Laser Battery",
  "Shield Dome",
  "Energy Tech",
  "Combustion Drive",
  "Weapons Tech",
  "Armour Tech",
  "Shielding Tech",
  "Espionage Tech",
  "Astrophysics",
  "Computer Tech",
];

const SKIP_OVERLAP = new Set([
  "SCRIPT",
  "STYLE",
  "META",
  "LINK",
  "HEAD",
  "HTML",
  "BODY",
]);

async function waitHealthy(ms = 45_000) {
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
  throw new Error(`API health timeout (${API})`);
}

function rectsOverlap(a, b, slack = 1) {
  return !(
    a.right <= b.left + slack ||
    a.left >= b.right - slack ||
    a.bottom <= b.top + slack ||
    a.top >= b.bottom - slack
  );
}

function area(r) {
  return Math.max(0, r.width) * Math.max(0, r.height);
}

async function collectLayoutIssues(page) {
  return page.evaluate(
    ({ skipTagList, forbidden }) => {
      const skipTags = new Set(skipTagList);
      const issues = [];
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const docScrollWidth = document.documentElement.scrollWidth;

      function isShown(el) {
        for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
          if (node.hasAttribute("hidden")) return false;
          const st = getComputedStyle(node);
          if (st.display === "none" || st.visibility === "hidden") return false;
          if (Number(st.opacity) === 0) return false;
        }
        return true;
      }

      // Clip to overflow ancestors. position:fixed paints against the viewport,
      // so the phone bar is not clipped by #app's scrollport.
      function visibleRect(el) {
        const r = el.getBoundingClientRect();
        let left = r.left;
        let top = r.top;
        let right = r.right;
        let bottom = r.bottom;
        let fixed = false;
        for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
          const st = getComputedStyle(node);
          if (st.position === "fixed") fixed = true;
          if (!fixed && node !== el) {
            const ov = `${st.overflow} ${st.overflowX} ${st.overflowY}`;
            if (/(auto|scroll|hidden|clip)/.test(ov)) {
              const cr = node.getBoundingClientRect();
              left = Math.max(left, cr.left);
              top = Math.max(top, cr.top);
              right = Math.min(right, cr.right);
              bottom = Math.min(bottom, cr.bottom);
            }
          }
        }
        return {
          left,
          top,
          right,
          bottom,
          width: Math.max(0, right - left),
          height: Math.max(0, bottom - top),
        };
      }

      const candidates = [
        ...document.querySelectorAll(
          "a, button, h1, h2, h3, label, .nav-link, .planet-chip, .planet-chip-name, .item-thumb, .res, .queue, .panel, img.thumb, img.icon, .hint, .meta, [data-testid]",
        ),
      ].filter((el) => {
        if (skipTags.has(el.tagName)) return false;
        if (!isShown(el)) return false;
        const r = visibleRect(el);
        if (r.width < 2 || r.height < 2) return false;
        // Ignore off-screen sticky ghosts
        if (r.bottom < -20 || r.top > vh + 20) return false;
        return true;
      });

      const boxes = candidates.map((el) => {
        const r = visibleRect(el);
        return {
          el,
          tag: el.tagName,
          testid: el.getAttribute("data-testid") || "",
          cls: (el.className && String(el.className).slice(0, 80)) || "",
          text: (el.innerText || el.getAttribute("aria-label") || "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 60),
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        };
      });

      // Overflow: element extends past viewport or scroll parent content box badly.
      // B7-240: a narrow viewport scrolls the 1280px desktop frame, so page-level
      // horizontal overflow is expected and is not a clip.
      const pageScrollsX = docScrollWidth > vw + 2 && vw < 1200;
      for (const b of boxes) {
        if (!pageScrollsX && (b.right > vw + 2 || b.left < -2)) {
          // Horizontal overflow of interactive/text chrome
          if (
            b.testid.startsWith("nav-") ||
            b.cls.includes("nav-link") ||
            b.cls.includes("planet-chip") ||
            b.cls.includes("res ") ||
            b.tag === "BUTTON" ||
            b.tag === "A"
          ) {
            issues.push({
              kind: "overflow",
              detail: `${b.testid || b.cls || b.tag} x=${b.left.toFixed(0)}..${b.right.toFixed(0)} vw=${vw}`,
              testid: b.testid,
            });
          }
        }
        // Truncation via ellipsis on labels that should be readable
        if (
          (b.cls.includes("planet-chip-name") ||
            b.cls.includes("label") ||
            b.testid.startsWith("building-level") ||
            b.testid.startsWith("nav-")) &&
          b.el.scrollWidth > b.el.clientWidth + 2
        ) {
          issues.push({
            kind: "truncated",
            detail: `${b.testid || b.cls}: "${b.text}"`,
            testid: b.testid,
          });
        }
      }

      // Pairwise overlap among siblings / chrome (skip nested containment)
      const interesting = boxes.filter(
        (b) =>
          b.testid ||
          b.cls.includes("nav-link") ||
          b.cls.includes("planet-chip") ||
          b.cls.includes("item-thumb") ||
          b.cls.includes("res") ||
          b.tag === "BUTTON" ||
          b.tag === "IMG",
      );

      function contains(a, b) {
        return (
          a.left <= b.left + 1 &&
          a.top <= b.top + 1 &&
          a.right >= b.right - 1 &&
          a.bottom >= b.bottom - 1
        );
      }

      for (let i = 0; i < interesting.length; i++) {
        for (let j = i + 1; j < interesting.length; j++) {
          const a = interesting[i];
          const b = interesting[j];
          if (contains(a, b) || contains(b, a)) continue;
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          // Ignore image inside its labeled row (same parent item)
          if (
            (a.tag === "IMG" && b.el.contains?.(a.el) === false) ||
            (b.tag === "IMG" && a.el.contains?.(b.el) === false)
          ) {
            /* continue pairwise */
          }
          const overlapX =
            Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const overlapY =
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (overlapX > 4 && overlapY > 4) {
            const ovArea = overlapX * overlapY;
            const minArea = Math.min(
              a.width * a.height,
              b.width * b.height,
            );
            if (ovArea / minArea > 0.15) {
              // Text-over-image / image-over-text heuristics
              const imgText =
                (a.tag === "IMG" && b.text) || (b.tag === "IMG" && a.text);
              issues.push({
                kind: imgText ? "overlap-img-text" : "overlap",
                detail: `${a.testid || a.cls || a.tag} ∩ ${b.testid || b.cls || b.tag} (${Math.round(ovArea)}px)`,
                testid: a.testid || b.testid,
              });
            }
          }
        }
      }

      // Forbidden OGame-identical labels in visible text
      const bodyText = document.body?.innerText ?? "";
      for (const label of forbidden) {
        const matches =
          label === "Shield Dome"
            ? /(?<!(Small|Large)\s+)Shield Dome/.test(bodyText)
            : bodyText.includes(label);
        if (matches) {
          issues.push({
            kind: "forbidden",
            detail: `OGame-identical label visible: "${label}"`,
            testid: "",
          });
        }
      }

      // Low-contrast check on key text nodes (WCAG-ish relative luminance)
      function lum(c) {
        const [r, g, b] = c.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      function parseRgb(str) {
        const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (!m) return null;
        return [Number(m[1]), Number(m[2]), Number(m[3])];
      }
      function contrastRatio(fg, bg) {
        const L1 = lum(fg);
        const L2 = lum(bg);
        const hi = Math.max(L1, L2);
        const lo = Math.min(L1, L2);
        return (hi + 0.05) / (lo + 0.05);
      }

      const textEls = [
        ...document.querySelectorAll(
          ".nav-link, .res .label, .res .sub, .hint, .planet-chip-coords, .muted, .rail-title",
        ),
      ];
      for (const el of textEls) {
        if (!isShown(el)) continue;
        const st = getComputedStyle(el);
        const fg = parseRgb(st.color);
        let bgEl = el;
        let bg = null;
        for (let i = 0; i < 8 && bgEl; i++) {
          bg = parseRgb(getComputedStyle(bgEl).backgroundColor);
          if (bg && !(bg[0] === 0 && bg[1] === 0 && bg[2] === 0 && getComputedStyle(bgEl).backgroundColor.includes("0)"))) {
            if (!getComputedStyle(bgEl).backgroundColor.includes("rgba(0, 0, 0, 0)")) {
              // accept non-transparent
              if (!/rgba?\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(getComputedStyle(bgEl).backgroundColor)) {
                break;
              }
            }
          }
          bgEl = bgEl.parentElement;
          bg = null;
        }
        if (!fg || !bg) continue;
        const ratio = contrastRatio(fg, bg);
        if (ratio < 3.0) {
          issues.push({
            kind: "contrast",
            detail: `${el.getAttribute("data-testid") || el.className} contrast ${ratio.toFixed(2)}:1`,
            testid: el.getAttribute("data-testid") || "",
          });
        }
      }

      // Icons without accessible name
      for (const img of document.querySelectorAll("img.icon, img.thumb")) {
        if (!isShown(img)) continue;
        const alt = (img.getAttribute("alt") ?? "").trim();
        const labeled =
          alt ||
          img.closest("[title], [aria-label]") ||
          img.parentElement?.querySelector(".label, .planet-chip-name");
        if (!labeled && !alt) {
          // decorative empty alt is OK if sibling label exists
          const sib = img.parentElement?.textContent?.trim();
          if (!sib) {
            issues.push({
              kind: "icon-unlabeled",
              detail: `img without label near ${img.className}`,
              testid: "",
            });
          }
        }
      }

      return issues;
    },
    { skipTagList: [...SKIP_OVERLAP], forbidden: FORBIDDEN_LABELS },
  );
}

function pngHash(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

/** Crude pixel diff ratio for equal-sized PNGs (raw byte delta). */
function roughDiffRatio(a, b) {
  if (a.length !== b.length) return 1;
  let diff = 0;
  const step = 16; // sample every 16th byte for speed
  let samples = 0;
  for (let i = 0; i < a.length; i += step) {
    samples++;
    if (a[i] !== b[i]) diff++;
  }
  return samples === 0 ? 0 : diff / samples;
}

async function goRoute(page, route, playerId) {
  const url = `${WEB}/${route}?playerId=${encodeURIComponent(playerId)}`;
  await page.goto(url, { waitUntil: "networkidle", timeout: 45_000 });
  await page.waitForSelector('[data-testid="resources"]', { timeout: 20_000 });
  if (route === "security") {
    await page.waitForSelector('[data-testid="security-panel"]', { timeout: 15_000 });
  } else {
    await page.waitForSelector(`[data-testid="page-${route}"]`, {
      timeout: 15_000,
    });
  }
  // settle layout / fonts
  await page.waitForTimeout(350);
  await dismissWhatsNew(page);
}

/** B7-240 frame: three columns, main fills the middle, phone can scroll and zoom. */
async function collectFrameIssues(page, vp) {
  return page.evaluate(({ width }) => {
    const issues = [];
    const shell = document.querySelector(".shell-body");
    if (!shell) {
      issues.push({ kind: "frame", detail: "missing .shell-body" });
      return issues;
    }
    const cols = getComputedStyle(shell).gridTemplateColumns.split(" ").filter(Boolean);
    if (cols.length !== 3) {
      issues.push({ kind: "frame", detail: `shell-body columns ${cols.length}: ${cols.join(" | ")}` });
    }
    const side = document.querySelector(".side-nav");
    const main = document.querySelector(".shell-main");
    const rail = document.querySelector(".planet-rail");
    if (!side || !main || !rail) {
      issues.push({ kind: "frame", detail: "missing side-nav, shell-main, or planet-rail" });
      return issues;
    }
    if (getComputedStyle(side).display === "none") {
      issues.push({ kind: "frame", detail: "side-nav display none" });
    }
    const sideBox = side.getBoundingClientRect();
    const mainBox = main.getBoundingClientRect();
    const railBox = rail.getBoundingClientRect();
    if (!(sideBox.right <= mainBox.left + 8 && mainBox.right <= railBox.left + 8)) {
      issues.push({
        kind: "frame",
        detail: `column order side ${sideBox.left.toFixed(0)}-${sideBox.right.toFixed(0)} main ${mainBox.left.toFixed(0)}-${mainBox.right.toFixed(0)} rail ${railBox.left.toFixed(0)}-${railBox.right.toFixed(0)}`,
      });
    }
    const gap = mainBox.left - sideBox.right;
    const gap2 = railBox.left - mainBox.right;
    if (mainBox.width < 400) {
      issues.push({ kind: "frame", detail: `main too narrow ${mainBox.width.toFixed(0)}` });
    }
    if (gap > 40 || gap2 > 40 || gap < -2 || gap2 < -2) {
      issues.push({ kind: "frame", detail: `main does not fill middle column gaps ${gap.toFixed(0)}/${gap2.toFixed(0)}` });
    }
    const doc = document.documentElement;
    const overflowX = doc.scrollWidth - doc.clientWidth;
    const meta = document.querySelector('meta[name="viewport"]')?.getAttribute("content") || "";
    const zoomBlocked = /user-scalable\s*=\s*no/i.test(meta) || /maximum-scale\s*=\s*1(?:\.0+)?(?:\s|,|$)/.test(meta);
    if (!/user-scalable\s*=\s*yes/i.test(meta) || zoomBlocked) {
      issues.push({ kind: "frame", detail: `viewport does not allow pinch-zoom: ${meta}` });
    }
    const shellBox = shell.getBoundingClientRect();
    if (width >= 1200) {
      if (overflowX > 2) {
        issues.push({ kind: "frame", detail: `desktop horizontal clip/overflow ${overflowX}px` });
      }
      if (shellBox.width > 0 && mainBox.width / shellBox.width < 0.5) {
        issues.push({
          kind: "frame",
          detail: `main is only ${Math.round((100 * mainBox.width) / shellBox.width)}% of the shell`,
        });
      }
    } else {
      if (overflowX <= 2) {
        issues.push({ kind: "frame", detail: `phone frame does not scroll horizontally (${overflowX}px)` });
      }
      const scroller = document.scrollingElement || doc;
      const maxX = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
      const maxY = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollLeft = 0;
      const leftOk = scroller.scrollLeft <= 1;
      scroller.scrollLeft = maxX;
      const rightOk = Math.abs(scroller.scrollLeft - maxX) <= 2;
      scroller.scrollTop = 0;
      const topOk = scroller.scrollTop <= 1;
      scroller.scrollTop = maxY;
      const bottomOk = Math.abs(scroller.scrollTop - maxY) <= 2;
      scroller.scrollLeft = 0;
      scroller.scrollTop = 0;
      if (!leftOk || !rightOk || !topOk || !bottomOk) {
        issues.push({
          kind: "frame",
          detail: `scroll edges left=${leftOk} right=${rightOk} top=${topOk} bottom=${bottomOk} maxX=${maxX} maxY=${maxY}`,
        });
      }
    }
    return issues;
  }, { width: vp.width });
}

/** Hide volatile session text so screenshot baselines stay stable across runs. */
async function maskVolatile(page) {
  await page.evaluate(() => {
    const hide = [
      "[data-flash-slot]",
      ".flash",
      "[data-testid='planet-coords']",
      ".planet-chip-name",
      ".planet-chip-coords",
      ".res .value",
      ".res .sub",
      ".xp-text",
      ".level-label",
      "[data-testid='starshards-balance']",
      "[data-testid='highscores']",
    ];
    for (const sel of hide) {
      for (const el of document.querySelectorAll(sel)) {
        el.style.visibility = "hidden";
      }
    }
  });
}

async function main() {
  await waitHealthy();
  await mkdir(OUT, { recursive: true });
  for (const vp of VIEWPORTS) {
    await mkdir(path.join(OUT, vp.name), { recursive: true });
  }

  const require = createRequire(import.meta.url);
  const playwright = require("playwright");
  const browser = await playwright.chromium.launch({ headless: true });

  const name = `UiRev${Date.now().toString(36).slice(-5)}`;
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
  if (process.env.STARHOLD_E2E === "1") {
    const grant = await fetch(`${API}/api/e2e/grant`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId,
        ships: { scout: 1 },
        resources: { deuterium: 100000 },
      }),
    });
    if (!grant.ok) {
      throw new Error(`e2e grant failed: ${grant.status} ${await grant.text()}`);
    }
  }

  const report = {
    ok: true,
    web: WEB,
    playerId,
    name,
    at: new Date().toISOString(),
    viewports: {},
    failures: [],
    screenshotDiffs: [],
  };

  for (const vp of VIEWPORTS) {
    const page = await armWhatsNewDismiss(await browser.newPage({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 1,
      isMobile: false,
      hasTouch: Boolean(vp.touch),
    }));
    report.viewports[vp.name] = {};

    for (const route of ROUTES) {
      const key = `${vp.name}/${route}`;
      try {
        await goRoute(page, route, playerId);
        if (route === "galaxy") {
          await page.waitForSelector('[data-testid="galaxy-jump-go"]', { timeout: 10_000 });
        }
        let issues = await collectLayoutIssues(page);
        issues = issues.concat(await collectFrameIssues(page, vp));
        if (vp.width <= 430) {
          const labelIssues = await collectResourceLabelIssues(page);
          issues = issues.concat(
            labelIssues.map((detail) => ({ kind: "resource-label", detail })),
          );
        }
        if (route === "fleet") {
          await fleetToStep2(page, { scout: 1 });
          await page.waitForSelector('[data-testid="fleet-target-coords"]', { timeout: 10_000 });
          await page.waitForSelector('[data-testid="fleet-target-coords-error"]', {
            timeout: 10_000,
            state: "attached",
          });
          issues = issues.concat(await collectLayoutIssues(page));
          await page.screenshot({
            path: path.join(OUT, vp.name, "fleet-step2.png"),
            fullPage: true,
          });
        }
        await maskVolatile(page);
        const shotPath = path.join(OUT, vp.name, `${route}.png`);
        const buf = await page.screenshot({
          path: shotPath,
          fullPage: true,
        });
        // galaxy moon view: try clicking first moon cell if present
        if (route === "galaxy") {
          const moonBtn = page.locator(
            '[data-testid*="moon"], button:has-text("Moon"), .has-moon',
          );
          if ((await moonBtn.count()) > 0) {
            try {
              await moonBtn.first().click({ timeout: 2000 });
              await page.waitForTimeout(300);
              const moonShot = path.join(OUT, vp.name, "galaxy-moon.png");
              await page.screenshot({ path: moonShot, fullPage: true });
            } catch {
              /* optional */
            }
          }
        }

        const deduped = [];
        const seen = new Set();
        for (const iss of issues) {
          const sig = `${iss.kind}|${iss.detail}`;
          if (seen.has(sig)) continue;
          seen.add(sig);
          deduped.push(iss);
        }

        report.viewports[vp.name][route] = {
          screenshot: shotPath,
          hash: pngHash(buf),
          issues: deduped,
        };

        if (BASELINE_DIR) {
          const basePath = path.join(BASELINE_DIR, vp.name, `${route}.png`);
          try {
            await access(basePath);
            const baseBuf = await readFile(basePath);
            const ratio = roughDiffRatio(buf, baseBuf);
            if (ratio > MAX_DIFF_RATIO) {
              report.screenshotDiffs.push({
                key,
                ratio,
                baseline: basePath,
                current: shotPath,
              });
            }
          } catch {
            // no baseline yet — record as new
            report.screenshotDiffs.push({
              key,
              ratio: 1,
              missingBaseline: true,
              current: shotPath,
            });
          }
        }

        for (const iss of deduped) {
          if (
            iss.kind === "frame" ||
            iss.kind === "resource-label" ||
            FAIL_ON.has(iss.kind) ||
            (iss.kind === "overlap-img-text" && FAIL_ON.has("overlap"))
          ) {
            report.failures.push({ viewport: vp.name, route, ...iss });
          }
        }
      } catch (err) {
        report.failures.push({
          viewport: vp.name,
          route,
          kind: "nav-error",
          detail: String(err?.message ?? err),
        });
        report.viewports[vp.name][route] = {
          error: String(err?.message ?? err),
        };
      }
    }
    await page.close();
  }

  for (const width of [320, 360, 430]) {
    const page = await armWhatsNewDismiss(await browser.newPage({
      viewport: { width, height: 844 },
      deviceScaleFactor: 1,
    }));
    try {
      await goRoute(page, "overview", playerId);
      const labelIssues = await collectResourceLabelIssues(page);
      report.viewports[`phone-${width}`] = { resourceLabels: labelIssues };
      for (const detail of labelIssues) {
        report.failures.push({
          viewport: `phone-${width}`,
          route: "overview",
          kind: "resource-label",
          detail,
        });
      }
    } catch (err) {
      report.failures.push({
        viewport: `phone-${width}`,
        route: "overview",
        kind: "nav-error",
        detail: String(err?.message ?? err),
      });
    }
    await page.close();
  }

  // Screenshot-diff failures when baseline dir is set
  if (BASELINE_DIR) {
    for (const d of report.screenshotDiffs) {
      if (d.missingBaseline) continue; // first run seeds; don't fail CI until baselines committed
      report.failures.push({
        viewport: d.key.split("/")[0],
        route: d.key.split("/")[1],
        kind: "screenshot-diff",
        detail: `diff ratio ${(d.ratio * 100).toFixed(1)}% > ${MAX_DIFF_RATIO * 100}%`,
      });
    }
  }

  report.ok = report.failures.length === 0;
  const reportPath = path.join(OUT, "layout-report.json");
  await writeFile(reportPath, JSON.stringify(report, null, 2));

  // Human-readable summary
  const lines = [
    `# UI layout check`,
    ``,
    `- web: ${WEB}`,
    `- player: ${name} (${playerId})`,
    `- ok: ${report.ok}`,
    `- failures: ${report.failures.length}`,
    ``,
  ];
  for (const f of report.failures.slice(0, 80)) {
    lines.push(`- **${f.kind}** ${f.viewport}/${f.route}: ${f.detail}`);
  }
  await writeFile(path.join(OUT, "layout-report.md"), lines.join("\n"));

  await browser.close();
  console.log(JSON.stringify({ ok: report.ok, failures: report.failures.length, out: OUT, reportPath }, null, 2));
  if (!report.ok) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
