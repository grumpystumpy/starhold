import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WRECK_FIELD_TTL_MS, type PlayerView } from "@starhold/game";
import { pageHtml } from "./render-pages";

function view(kind: "planet" | "moon", wreck: PlayerView["planet"]["wreckField"]): PlayerView {
  const now = 1_700_000_000_000;
  return {
    now,
    universe: { id: "u", name: "Uni", speed: 1, fleetSpeed: 1 },
    player: {
      id: "p1",
      name: "Commander",
      homePlanetId: "pl1",
      activePlanetId: "pl1",
      planetIds: ["pl1"],
      level: 1,
      research: {},
      researchQueue: [],
    },
    planet: {
      id: "pl1",
      name: kind === "moon" ? "Moon" : "Home",
      ownerPlayerId: "p1",
      kind,
      coords: { galaxy: 1, system: 1, slot: 8 },
      resources: { metal: 1e9, crystal: 1e9, deuterium: 1e9 },
      buildings: { salvageYard: 1, lunarBase: kind === "moon" ? 1 : 0 },
      ships: {},
      buildQueue: [],
      shipQueue: [],
      defenseQueue: [],
      fieldsCap: 80,
      wreckField: wreck,
    },
    economy: {
      fields: { used: 1, cap: 80, remaining: 79 },
      energy: { used: 10, produced: 100 },
      productionPerHour: { metal: 100, crystal: 100, deuterium: 20 },
      storage: { metal: 1e9, crystal: 1e9, deuterium: 1e9 },
    },
  } as unknown as PlayerView;
}

describe("salvage yard building card", () => {
  it("shows the wreck, the clock, and both actions on planets and moons", () => {
    const now = 1_700_000_000_000;
    const wreck = {
      ships: { interceptor: 3, scout: 1 },
      createdAt: now,
      expiresAt: now + WRECK_FIELD_TTL_MS,
    };
    for (const kind of ["planet", "moon"] as const) {
      const html = pageHtml("buildings", view(kind, wreck), false, null);
      assert.match(html, /data-testid="building-salvageYard"/);
      assert.match(html, /data-testid="wreck-field"/);
      assert.match(html, /data-testid="salvage-start-repair"/);
      assert.match(html, /Start Repair/);
      assert.match(html, /data-testid="salvage-burn-wreck"/);
      assert.match(html, /Clear Wreck/);
      assert.match(html, /3× Strike Fighter/);
      assert.match(html, /1× Recon Drone/);
      assert.match(html, /data-eta-until="/);
      assert.match(html, /data-wreck-expires="/);
    }
  });

  it("omits an expired wreck and swaps Start Repair for a running job", () => {
    const now = 1_700_000_000_000;
    const expired = pageHtml(
      "buildings",
      view("planet", {
        ships: { interceptor: 3 },
        createdAt: now - WRECK_FIELD_TTL_MS - 1,
        expiresAt: now - 1,
      }),
      false,
      null,
    );
    assert.match(expired, /data-testid="building-salvageYard"/);
    assert.doesNotMatch(expired, /data-testid="wreck-field"/);

    const repairing = pageHtml(
      "buildings",
      view("planet", {
        ships: { interceptor: 3 },
        createdAt: now,
        expiresAt: now + WRECK_FIELD_TTL_MS,
        repair: { startedAt: now, completesAt: now + 60_000 },
      }),
      false,
      null,
    );
    assert.match(repairing, /data-testid="wreck-field"/);
    assert.match(repairing, /data-wreck-repair="1"/);
    assert.doesNotMatch(repairing, /data-testid="salvage-start-repair"/);
    assert.match(repairing, /data-testid="salvage-burn-wreck"/);
    assert.match(repairing, /Repair finishes/);
  });
});
