import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  WORKERS_SEED_SLICE_MS,
  WORKERS_TICK_SEED_MINIS,
  WORKERS_TICK_SEED_PIRATES,
  WORKERS_TICK_SEED_SYSTEMS,
} from "./catalog.js";
import type { UniverseState } from "./types.js";
import { continueUniverseSeed } from "./world-seed.js";
import { createUniverse, joinUniverse, playerView } from "./world.js";

describe("workers seed time box", () => {
  it("advances the cursor in slices under 8 ms and stays resumable", () => {
    const universe = createUniverse("Slice", 1, 1, { lazySeed: true });
    const limits = {
      systems: WORKERS_TICK_SEED_SYSTEMS,
      minis: WORKERS_TICK_SEED_MINIS,
      pirates: WORKERS_TICK_SEED_PIRATES,
      budgetMs: WORKERS_SEED_SLICE_MS,
    };
    const samples: number[] = [];
    let guard = 0;
    let previous = universe.seedCursor?.at ?? 0;
    while (universe.seedCursor && !universe.seedCursor.done) {
      // CPU time, not wall clock. A busy runner deschedules this process and
      // stretches performance.now() without doing more seed work. The 8 ms
      // and 25 ms limits stay on the work itself.
      const cpuStart = process.cpuUsage();
      continueUniverseSeed(universe, Date.now(), limits);
      const cpu = process.cpuUsage(cpuStart);
      const elapsed = (cpu.user + cpu.system) / 1000;
      samples.push(elapsed);
      const at = universe.seedCursor?.at ?? previous;
      if (universe.seedCursor && !universe.seedCursor.done) {
        assert.ok(at >= previous);
        assert.ok(at - previous <= limits.systems);
      }
      previous = at;
      guard += 1;
      if (guard > 8000) throw new Error("seed cursor did not finish");
    }
    assert.ok(samples.length > 1);
    const sorted = [...samples].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    const max = sorted[sorted.length - 1] ?? 0;
    assert.ok(median < 8, `median slice ${median.toFixed(2)} ms`);
    assert.ok(max < 25, `max slice ${max.toFixed(2)} ms`);
    console.log(
      `seed slices=${samples.length} median=${median.toFixed(2)}ms max=${max.toFixed(2)}ms budget=${WORKERS_SEED_SLICE_MS}`,
    );
    const { player } = joinUniverse(universe, "Ada");
    const view = playerView(universe, player.id);
    assert.equal(view.seedPending, undefined);
  });

  it("marks the view while a budgeted seed is still open", () => {
    const universe: UniverseState = createUniverse("Open", 1, 1, { lazySeed: true });
    const { player } = joinUniverse(universe, "Bea");
    continueUniverseSeed(universe, Date.now(), {
      systems: 1,
      minis: 1,
      pirates: 0,
      budgetMs: WORKERS_SEED_SLICE_MS,
    });
    const view = playerView(universe, player.id, Date.now(), undefined, undefined, {
      skipUniverseTick: true,
    });
    assert.equal(view.seedPending, true);
  });
});
