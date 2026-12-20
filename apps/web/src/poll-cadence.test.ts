import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  POLL_INTERVAL_MS,
  POLL_INTERVAL_QUIET_MS,
  SEED_RETRY_MS,
  type PlayerView,
} from "@starhold/game";
import { pollDelayFor } from "./poll-cadence.js";

function view(patch: Partial<PlayerView> = {}): PlayerView {
  return {
    fleets: [],
    hostileInbound: [],
    planet: { buildQueue: [], shipQueue: [], defenseQueue: [] },
    player: { researchQueue: [] },
    ...patch,
  } as PlayerView;
}

describe("poll cadence", () => {
  const now = 1_000_000;

  it("waits 90s when nothing is due soon", () => {
    assert.equal(pollDelayFor(view(), now), POLL_INTERVAL_QUIET_MS);
    assert.equal(POLL_INTERVAL_QUIET_MS, 90_000);
  });

  it("keeps 30s when a fleet, build, or hostile arrives inside the window", () => {
    const soon = now + 60_000;
    assert.equal(
      pollDelayFor(view({ fleets: [{ arrivesAt: soon }] as PlayerView["fleets"] }), now),
      POLL_INTERVAL_MS,
    );
    assert.equal(
      pollDelayFor(
        view({
          hostileInbound: [{ arrivesAt: soon }] as PlayerView["hostileInbound"],
        }),
        now,
      ),
      POLL_INTERVAL_MS,
    );
    assert.equal(
      pollDelayFor(
        view({
          planet: {
            buildQueue: [{ completesAt: soon }],
            shipQueue: [],
            defenseQueue: [],
          },
        } as Partial<PlayerView>),
        now,
      ),
      POLL_INTERVAL_MS,
    );
    assert.equal(POLL_INTERVAL_MS, 30_000);
  });

  it("retries quickly while the universe is still seeding", () => {
    assert.equal(pollDelayFor(view({ seedPending: true }), now), SEED_RETRY_MS);
    assert.equal(SEED_RETRY_MS, 50);
  });
});
