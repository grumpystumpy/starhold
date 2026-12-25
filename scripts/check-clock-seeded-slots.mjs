#!/usr/bin/env node
/**
 * Fails when a test builds a full universe from the wall clock and then
 * asserts a fact that only holds for one pirate layout.
 *
 * A full seed places pirate bases from `seed_${id}`, and `createUniverse`
 * builds that id from `Date.now()`. Pin that clock with
 * `installDeterministicInputs`, assign `Date.now`, or pass `now` on the
 * `createUniverse` call that the assertion uses. A lazy seed does not place
 * pirates, so it does not need a pin.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TEST_ROOTS = ["packages/game/src", "apps/server/src", "apps/web/src"];

export function pinsUniverseClock(content) {
  return (
    /installDeterministicInputs\s*\(/.test(content) ||
    /Date\.now\s*=/.test(content)
  );
}

function createUniverseCallAt(content, index) {
  const slice = content.slice(index, index + 280);
  const end = slice.indexOf(")");
  const call = end >= 0 ? slice.slice(0, end) : slice;
  return {
    call,
    full: !/lazySeed\s*:\s*true/.test(call),
    hasNow: /\bnow\s*:/.test(call),
  };
}

function nearestCreateUniverse(content, index) {
  const upto = content.slice(0, index);
  const re = /createUniverse\s*\(/g;
  let last = null;
  let match;
  while ((match = re.exec(upto))) last = match;
  if (!last) return null;
  return createUniverseCallAt(content, last.index);
}

function assumptionIsPinned(content, index) {
  if (pinsUniverseClock(content)) return true;
  const call = nearestCreateUniverse(content, index);
  return Boolean(call && (!call.full || call.hasNow));
}

export function hasFullUniverseSeed(content) {
  const re = /createUniverse\s*\(/g;
  let match;
  while ((match = re.exec(content))) {
    if (createUniverseCallAt(content, match.index).full) return true;
  }
  return false;
}

function literalPlanetLaunch(content) {
  const hits = [];
  const re =
    /targetCoords:\s*\{\s*galaxy:\s*(\d+)\s*,\s*system:\s*(\d+)\s*,\s*slot:\s*(\d+)\s*\}/g;
  let found;
  while ((found = re.exec(content))) {
    const slot = Number(found[3]);
    if (slot < 1 || slot > 15) continue;
    const window = content.slice(found.index, found.index + 500);
    if (!/assert\.(equal|strictEqual)\(/.test(window)) continue;
    if (!/\.ok\s*,\s*true|\.ok\s*===\s*true/.test(window)) continue;
    if (assumptionIsPinned(content, found.index)) continue;
    const line = content.slice(0, found.index).split("\n").length;
    hits.push(
      `line ${line}: asserts a launch to fixed planet slot ${found[1]}:${found[2]}:${slot}`,
    );
  }
  return hits;
}

function slotFourProduction(content) {
  if (!/productionPerHour\s*\(/.test(content)) return [];
  if (!/1\.15/.test(content) || !/0\.85/.test(content)) return [];
  const marker = content.search(/slot 4/);
  if (marker < 0) return [];
  if (assumptionIsPinned(content, marker)) return [];
  return [
    "assumes home slot 4 mine rates (crystal 1.15, deuterium 0.85) after createUniverse",
  ];
}

export function findClockSeededSlotIssues(files) {
  const issues = [];
  for (const file of files) {
    if (!file.path.endsWith(".test.ts")) continue;
    if (!/createUniverse\s*\(/.test(file.content)) continue;
    const reasons = [
      ...literalPlanetLaunch(file.content),
      ...slotFourProduction(file.content),
    ];
    for (const reason of reasons) {
      issues.push(`${file.path}: ${reason}`);
    }
  }
  return issues;
}

export async function listTestSources(rootDir) {
  const files = [];
  async function walk(directory) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === "dist") continue;
        await walk(fullPath);
      } else if (entry.isFile() && entry.name.endsWith(".test.ts")) {
        const content = await readFile(fullPath, "utf8");
        files.push({
          path: path.relative(rootDir, fullPath),
          content,
        });
      }
    }
  }
  for (const rel of TEST_ROOTS) await walk(path.join(rootDir, rel));
  return files;
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  const rootDir = path.resolve(path.dirname(scriptPath), "..");
  const issues = findClockSeededSlotIssues(await listTestSources(rootDir));
  if (issues.length > 0) {
    console.error(
      `Clock-seeded slot check failed with ${issues.length} issue(s):\n${issues.map((issue) => `- ${issue}`).join("\n")}`,
    );
    process.exitCode = 1;
  } else {
    console.log("Clock-seeded slot check passed.");
  }
}
