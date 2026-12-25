import { test } from "node:test";
import assert from "node:assert/strict";
import { aiConclaveTimeFactor, aiConclaveCostFactor } from "./formulas-build.js";

test("AI Conclave factors at level 0 are 1", () => {
  assert.equal(aiConclaveTimeFactor(0), 1);
  assert.equal(aiConclaveCostFactor(0), 1);
});

test("AI Conclave time factor 5% per level, cap 75%", () => {
  assert.equal(aiConclaveTimeFactor(1), 0.95);
  assert.equal(aiConclaveTimeFactor(15), 0.25);
  assert.equal(aiConclaveTimeFactor(16), 0.25);
  assert.equal(aiConclaveTimeFactor(30), 0.25);
});

test("AI Conclave cost factor 1% per level, cap 25%", () => {
  assert.equal(aiConclaveCostFactor(1), 0.99);
  assert.equal(aiConclaveCostFactor(25), 0.75);
  assert.equal(aiConclaveCostFactor(30), 0.75);
});
