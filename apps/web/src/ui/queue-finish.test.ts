import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlayerView } from "@starhold/game";
import { queueFinishChimeAllowed } from "./sound-settings";
import {
  diffQueueCompletions,
  observeQueueFinishes,
  queueFinishLiveHtml,
  queueSnapsFromView,
  resetQueueFinishesForTests,
} from "./queue-finish";

function view(partial: {
  build?: PlayerView["planet"]["buildQueue"];
  ship?: PlayerView["planet"]["shipQueue"];
  defense?: PlayerView["planet"]["defenseQueue"];
  research?: PlayerView["player"]["researchQueue"];
}): PlayerView {
  return {
    now: 1_000,
    player: { id: "p1", researchQueue: partial.research ?? [] },
    planet: {
      buildQueue: partial.build ?? [],
      shipQueue: partial.ship ?? [],
      defenseQueue: partial.defense ?? [],
    },
  } as unknown as PlayerView;
}

function build(id: string, completesAt: number) {
  return {
    id,
    buildingId: "metalMine",
    targetLevel: 3,
    completesAt,
  } as PlayerView["planet"]["buildQueue"][number];
}

describe("queue finish moments", () => {
  it("detects a completed building, ship, defense, and research item, and ignores a cancel", () => {
    const before = queueSnapsFromView(
      view({
        build: [build("b1", 900)],
        ship: [
          {
            id: "s1",
            shipId: "scout",
            count: 2,
            completesAt: 800,
          } as PlayerView["planet"]["shipQueue"][number],
        ],
        defense: [
          {
            id: "d1",
            defenseId: "laserBattery",
            count: 4,
            completesAt: 5_000,
          } as PlayerView["planet"]["defenseQueue"][number],
        ],
        research: [
          {
            id: "r1",
            researchId: "energyTech",
            targetLevel: 2,
            completesAt: 700,
          } as PlayerView["player"]["researchQueue"][number],
        ],
      }),
    );
    const after = queueSnapsFromView(
      view({
        defense: [
          {
            id: "d1",
            defenseId: "laserBattery",
            count: 4,
            completesAt: 5_000,
          } as PlayerView["planet"]["defenseQueue"][number],
        ],
      }),
    );
    const done = diffQueueCompletions(before, after, 1_000);
    assert.deepEqual(
      done.map((item) => item.kind).sort(),
      ["building", "research", "ship"],
    );
    assert.equal(diffQueueCompletions(null, after, 1_000).length, 0);
    const cancelled = diffQueueCompletions(before, after, 100);
    assert.deepEqual(
      cancelled.map((item) => item.id),
      [],
    );
    const html = queueFinishLiveHtml(done, false);
    assert.match(html, /aria-live="polite"/);
    assert.equal((html.match(/data-testid="queue-finish-pop"/g) ?? []).length, 3);
    assert.match(html, />\+1</);
    const still = queueFinishLiveHtml(done, true);
    assert.match(still, /queue-finish is-static/);
    assert.match(still, /aria-live="polite"/);
  });

  it("plays the chime only when sound is on and a gesture has armed it", () => {
    assert.equal(queueFinishChimeAllowed(false, true), false);
    assert.equal(queueFinishChimeAllowed(true, false), false);
    assert.equal(queueFinishChimeAllowed(false, false), false);
    assert.equal(queueFinishChimeAllowed(true, true), true);
    resetQueueFinishesForTests();
    const first = observeQueueFinishes(view({ build: [build("b1", 500)] }), 100);
    assert.equal(first.length, 0);
    const finished = observeQueueFinishes(view({ build: [] }), 500);
    assert.equal(finished.length, 1);
    assert.equal(finished[0]?.label.includes("L3"), true);
    assert.equal(observeQueueFinishes(view({ build: [] }), 800).length, 0);
    resetQueueFinishesForTests();
  });
});
