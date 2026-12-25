import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  findClockSeededSlotIssues,
  hasFullUniverseSeed,
  listTestSources,
  pinsUniverseClock,
} from "./check-clock-seeded-slots.mjs";

const rootDir = fileURLToPath(new URL("..", import.meta.url));

/** Unfixed body of the B7-143 colonize in alliance-donate-rules.test.ts. */
const UNFIXED_DONATE = `
import { createUniverse, launchFleet } from "./world.js";
import assert from "node:assert/strict";
const universe = createUniverse("No stamp", 1);
const colonize = launchFleet(universe, {
  targetCoords: { galaxy: 1, system: 5, slot: 3 },
});
assert.equal(colonize.ok, true, colonize.ok ? "" : colonize.error);
`;

/** Unfixed body of the B4-04 mine-rate test in researches-b404.test.ts. */
const UNFIXED_B404 = `
import { createUniverse, joinUniverse, productionPerHour } from "./world.js";
const universe = createUniverse("Mine Boost Test", 1);
const { planet } = joinUniverse(universe, "Bob", 100_000);
const baseCrystalMine = 1.15; // slot 4 crystal pos = 1.15
const baseDeutMine = 0.85; // slot 4 deut pos = 0.85
productionPerHour(planet, 1, 0, undefined, { metallurgistTech: 3 });
`;

test("flags the unfixed alliance-donate colonize of 1:5:3", () => {
  const issues = findClockSeededSlotIssues([
    {
      path: "packages/game/src/alliance-donate-rules.test.ts",
      content: UNFIXED_DONATE,
    },
  ]);
  assert.equal(issues.length, 1);
  assert.match(issues[0], /1:5:3/);
  assert.match(issues[0], /alliance-donate-rules\.test\.ts/);
});

test("flags the unfixed B4-04 slot-4 production assumption", () => {
  const issues = findClockSeededSlotIssues([
    {
      path: "packages/game/src/researches-b404.test.ts",
      content: UNFIXED_B404,
    },
  ]);
  assert.equal(issues.length, 1);
  assert.match(issues[0], /slot 4/);
});

test("accepts the same tests once the clock is pinned", () => {
  const pinned = `${UNFIXED_DONATE}\ninstallDeterministicInputs(1, 1_700_000_000_000);\n`;
  assert.equal(
    findClockSeededSlotIssues([
      {
        path: "packages/game/src/alliance-donate-rules.test.ts",
        content: pinned,
      },
    ]).length,
    0,
  );
  assert.equal(pinsUniverseClock(pinned), true);
});

test("ignores a lazy seed and an expedition slot", () => {
  const content = `
    const universe = createUniverse("Slice", 1, 1, { lazySeed: true });
    launchFleet(universe, { targetCoords: { galaxy: 1, system: 4, slot: 16 } });
    assert.equal(launch.ok, true);
  `;
  assert.equal(hasFullUniverseSeed(content), false);
  assert.equal(
    findClockSeededSlotIssues([
      { path: "packages/game/src/free-tier-seed.test.ts", content },
    ]).length,
    0,
  );
});

test("fails on the unfixed alliance-donate-rules.test.ts source", () => {
  const live = readFileSync(
    fileURLToPath(
      new URL("../packages/game/src/alliance-donate-rules.test.ts", import.meta.url),
    ),
    "utf8",
  );
  const unfixed = live
    .replace(/import \{ installDeterministicInputs \}[^\n]*\n/, "")
    .replace(
      /\/\*\* Clock whose seeded pirates[\s\S]*?restoreInputs = undefined;\n\}\);\n\n?/,
      "",
    )
    .replace(
      /createUniverse\("No stamp", 1, 1, \{ now: 1_700_000_000_000 \}\)/,
      'createUniverse("No stamp", 1)',
    );
  const issues = findClockSeededSlotIssues([
    {
      path: "packages/game/src/alliance-donate-rules.test.ts",
      content: unfixed,
    },
  ]);
  assert.ok(
    issues.some((issue) => issue.includes("1:5:3")),
    `expected the unfixed donate test to fail, got ${issues.join(" | ") || "(none)"}`,
  );
});

test("the working tree has no clock-seeded slot assumptions", async () => {
  const issues = findClockSeededSlotIssues(await listTestSources(rootDir));
  assert.deepEqual(issues, []);
});
