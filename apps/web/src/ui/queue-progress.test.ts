import "../test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { PlayerView } from "@starhold/game";
import { paintCountdown } from "./countdown";
import { planetStatusInnerHtml } from "./planet-status";
import {
  formatQueuePercent,
  queueProgressHtml,
  queueProgressPercent,
} from "./queue-progress";
import {
  buildQueueHtml,
  defenseQueueHtml,
  researchQueueHtml,
  shipQueueHtml,
} from "./render-queues";

function row(
  id: string,
  extra: Partial<PlayerView["planet"]["buildQueue"][number]> = {},
): PlayerView["planet"]["buildQueue"][number] {
  return {
    id,
    buildingId: "metalMine",
    shipId: "scout",
    defenseId: "laserBattery",
    researchId: "energyTech",
    targetLevel: 2,
    count: 1,
    startedAt: null,
    completesAt: 5_000,
    workSeconds: 10,
    remainingSeconds: 4,
    paidCost: { metal: 1, crystal: 0, deuterium: 0 },
    ...extra,
  } as PlayerView["planet"]["buildQueue"][number];
}

describe("queueProgressPercent", () => {
  it("clamps a live window and a duration fallback", () => {
    assert.equal(
      queueProgressPercent(6_000, { startedAt: 1_000, completesAt: 11_000 }),
      50,
    );
    assert.equal(
      queueProgressPercent(0, { startedAt: 1_000, completesAt: 11_000 }),
      0,
    );
    assert.equal(
      queueProgressPercent(20_000, { startedAt: 1_000, completesAt: 11_000 }),
      100,
    );
    assert.equal(
      queueProgressPercent(1_000, {
        startedAt: null,
        completesAt: 9_000,
        durationMs: 4_000,
      }),
      0,
    );
    assert.equal(
      queueProgressPercent(7_000, {
        startedAt: null,
        completesAt: 9_000,
        durationMs: 4_000,
      }),
      50,
    );
    assert.equal(queueProgressPercent(Number.NaN, { startedAt: 0, completesAt: 10 }), 0);
    assert.equal(queueProgressPercent(5, { completesAt: 10 }), 0);
    assert.equal(queueProgressPercent(5, {}), 0);
    assert.equal(formatQueuePercent(16.666), "16.7");
    assert.equal(formatQueuePercent(50), "50");
  });
});

describe("queue progress rendering", () => {
  it("draws a live bar beside the countdown on every queue and keeps Cancel", () => {
    const live = row("live", { startedAt: 1_000, completesAt: 11_000, workSeconds: 10 });
    const html = buildQueueHtml({ buildQueue: [live] } as PlayerView["planet"], 6_000);
    assert.match(html, /data-testid="eta"/);
    assert.match(html, /data-eta-until="11000"/);
    assert.match(html, /data-testid="queue-progress"/);
    assert.match(html, /data-queue-started="1000"/);
    assert.match(html, /data-queue-completes="11000"/);
    assert.match(html, /aria-valuenow="50"/);
    assert.match(html, /style="width:50%"/);
    assert.match(html, /data-testid="cancel-build-live"/);
    assert.match(html, /left<\/span>/);

    const waiting = buildQueueHtml(
      { buildQueue: [row("front", { startedAt: 0, completesAt: 5_000 }), row("tail")] } as PlayerView["planet"],
      1_000,
    );
    assert.match(waiting, /data-testid="cancel-build-front"/);
    assert.match(waiting, /data-testid="cancel-build-tail"/);
    assert.match(waiting, /data-queue-completes="9000"/);
    assert.match(waiting, /data-queue-duration="4000"/);

    const ships = shipQueueHtml(
      { shipQueue: [row("s0", { startedAt: 0, completesAt: 4_000 })] } as PlayerView["planet"],
      2_000,
    );
    const defenses = defenseQueueHtml(
      { defenseQueue: [row("d0", { startedAt: 0, completesAt: 4_000 })] } as PlayerView["planet"],
      2_000,
    );
    const research = researchQueueHtml(
      { researchQueue: [row("r0", { startedAt: 0, completesAt: 4_000 })] } as PlayerView["player"],
      2_000,
    );
    for (const block of [ships, defenses, research]) {
      assert.match(block, /data-testid="queue-progress"/);
      assert.match(block, /data-testid="eta"/);
      assert.match(block, /Cancel/);
    }
    assert.equal(queueProgressHtml(1, {}), "");
  });

  it("adds the bar on a colony queue header only when the loaded clock can move it", () => {
    const body = {
      id: "pl1",
      name: "Home",
      coords: { galaxy: 1, system: 1, slot: 1 },
      buildQueueHead: { buildingId: "metalMine", targetLevel: 3, completesAt: 11_000 },
    };
    const plain = planetStatusInnerHtml(body, [], 6_000);
    assert.match(plain, /data-eta-until="11000"/);
    assert.doesNotMatch(plain, /queue-progress/);
    const clocks = new Map([
      ["pl1:11000", { startedAt: 1_000, completesAt: 11_000, durationMs: 10_000 }],
    ]);
    const withBar = planetStatusInnerHtml(body, [], 6_000, clocks);
    assert.match(withBar, /data-eta-until="11000"/);
    assert.match(withBar, /data-testid="queue-progress"/);
    assert.match(withBar, /aria-valuenow="50"/);
    assert.match(withBar, /Building/);
  });

  it("lets the countdown ticker move the bar without a network call", () => {
    const fill = { style: { width: "0%" } };
    const attrs: Record<string, string> = {};
    const bar = {
      dataset: {
        queueStarted: "1000",
        queueCompletes: "11000",
        queueDuration: "10000",
      },
      setAttribute(name: string, value: string) {
        attrs[name] = value;
      },
      querySelector(sel: string) {
        return sel === ".queue-progress-fill" ? fill : null;
      },
    };
    const previous = document.querySelectorAll;
    document.querySelectorAll = ((sel: string) =>
      sel === "[data-queue-progress]" ? [bar] : []) as typeof document.querySelectorAll;
    try {
      paintCountdown(6_000);
    } finally {
      document.querySelectorAll = previous;
    }
    assert.equal(fill.style.width, "50%");
    assert.equal(attrs["aria-valuenow"], "50");
    assert.equal(attrs["aria-label"], "Queue progress 50%");
  });

  it("drops the width transition when motion is reduced", () => {
    const css = readFileSync(new URL("./styles-panels.css", import.meta.url), "utf8");
    assert.match(
      css,
      /@media \(prefers-reduced-motion: reduce\) \{\s*\.queue-progress-fill \{\s*transition: none;/,
    );
  });
});
