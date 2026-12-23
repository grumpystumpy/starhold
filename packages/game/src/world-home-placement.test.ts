import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  HOME_SLOT_PREFERENCE,
  MAP_GALAXIES,
  MAP_SLOTS,
  MAP_SYSTEMS,
} from "./catalog.js";
import { HOME_GALAXY_FILL_TARGET } from "./data/tuning.js";
import type { Coordinates, PlanetState, UniverseState } from "./types.js";
import {
  createUniverse,
  joinUniverse,
  nextCoords,
  setHomePlacementRandomForTests,
} from "./world.js";
import { createPirateBase, slotBlocked } from "./world-pirates.js";

const NOW = 1_700_000_000_000;

afterEach(() => {
  setHomePlacementRandomForTests(null);
});

function universe(): UniverseState {
  return createUniverse("Placement", 1, 1, { lazySeed: true });
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

function cloneBody(
  template: PlanetState,
  id: string,
  coords: Coordinates,
  ownerPlayerId: string,
): PlanetState {
  return {
    ...template,
    id,
    name: id,
    coords: { ...coords },
    ownerPlayerId,
    kind: "planet",
    moonId: null,
    parentPlanetId: null,
    flags: undefined,
  };
}

function colonizedPlanetCount(uni: UniverseState, galaxy: number): number {
  let count = 0;
  for (const planet of Object.values(uni.planets)) {
    if (planet.kind === "moon" || planet.flags?.mini) continue;
    if (!planet.ownerPlayerId || !uni.players[planet.ownerPlayerId]) continue;
    if (planet.coords.galaxy === galaxy) count += 1;
  }
  return count;
}

function fillColonized(
  uni: UniverseState,
  galaxy: number,
  count: number,
): void {
  const host = Object.values(uni.players)[0] ?? joinUniverse(uni, "Host", NOW).player;
  const template = uni.planets[host.homePlanetId]!;
  let placed = colonizedPlanetCount(uni, galaxy);
  for (let system = 1; system <= MAP_SYSTEMS && placed < count; system++) {
    for (let slot = 1; slot <= MAP_SLOTS && placed < count; slot++) {
      const coords = { galaxy, system, slot };
      if (slotBlocked(uni, coords)) continue;
      const id = `col_${galaxy}_${system}_${slot}`;
      uni.planets[id] = cloneBody(template, id, coords, host.id);
      if (!host.planetIds.includes(id)) host.planetIds.push(id);
      placed += 1;
    }
  }
  assert.equal(colonizedPlanetCount(uni, galaxy), count);
}

describe("new commander home placement", () => {
  it("keeps galaxy 1 while it has 499 colonized planets", () => {
    const uni = universe();
    fillColonized(uni, 1, HOME_GALAXY_FILL_TARGET - 1);
    const next = joinUniverse(uni, "Gate499", NOW, null, () => 0);
    assert.equal(next.planet.coords.galaxy, 1);
    assert.equal(colonizedPlanetCount(uni, 1), HOME_GALAXY_FILL_TARGET);
  });

  it("sends the next commander to galaxy 2 once galaxy 1 has 500", () => {
    const uni = universe();
    fillColonized(uni, 1, HOME_GALAXY_FILL_TARGET);
    const next = joinUniverse(uni, "Gate500", NOW, null, () => 0);
    assert.equal(next.planet.coords.galaxy, 2);
    assert.equal(next.planet.coords.system, 1);
    assert.equal(next.planet.coords.slot, HOME_SLOT_PREFERENCE[0]);
  });

  it("does not count moons, mini planets, or NPC bases toward the fill gate", () => {
    const uni = universe();
    fillColonized(uni, 1, HOME_GALAXY_FILL_TARGET - 1);
    const host = Object.values(uni.players)[0]!;
    const template = uni.planets[host.homePlanetId]!;

    uni.planets.moon_extra = {
      ...cloneBody(template, "moon_extra", { galaxy: 1, system: 200, slot: 4 }, host.id),
      kind: "moon",
      parentPlanetId: template.id,
    };
    uni.planets.mini_extra = {
      ...cloneBody(template, "mini_extra", { galaxy: 1, system: 201, slot: 20 }, host.id),
      flags: { mini: true },
    };
    uni.planets.npc_extra = cloneBody(
      template,
      "npc_extra",
      { galaxy: 1, system: 202, slot: 8 },
      "",
    );
    const pirate = createPirateBase(uni.seed ?? uni.id, 1, 203, 6, NOW);
    uni.pirateBases = { ...(uni.pirateBases ?? {}), [pirate.id]: pirate };

    assert.equal(colonizedPlanetCount(uni, 1), HOME_GALAXY_FILL_TARGET - 1);
    const next = joinUniverse(uni, "StillG1", NOW, null, () => 0);
    assert.equal(next.planet.coords.galaxy, 1);
  });

  it("uses the galaxy with the fewest colonized planets when every galaxy is full", () => {
    const uni = universe();
    fillColonized(uni, 1, HOME_GALAXY_FILL_TARGET);
    for (let galaxy = 2; galaxy <= MAP_GALAXIES; galaxy++) {
      fillColonized(uni, galaxy, HOME_GALAXY_FILL_TARGET);
    }
    const host = Object.values(uni.players)[0]!;
    const extra = Object.values(uni.planets).find(
      (planet) =>
        planet.coords.galaxy === 4 &&
        planet.kind !== "moon" &&
        !planet.flags?.mini &&
        planet.ownerPlayerId === host.id,
    );
    assert.ok(extra);
    extra!.ownerPlayerId = "";
    const next = joinUniverse(uni, "Fewest", NOW, null, () => 0);
    assert.equal(next.planet.coords.galaxy, 4);
  });

  it("spreads seeded joins across systems without colliding or landing on occupied slots", () => {
    const uni = universe();
    const random = mulberry32(0x51a7);
    const seen = new Set<string>();
    const systems = new Set<number>();
    for (let i = 0; i < 80; i++) {
      const joined = joinUniverse(uni, `Spread${i}`, NOW + i, null, random);
      const { galaxy, system, slot } = joined.planet.coords;
      const key = `${galaxy}:${system}:${slot}`;
      assert.equal(galaxy, 1);
      assert.equal(seen.has(key), false);
      seen.add(key);
      systems.add(system);
      assert.equal(slotBlocked(uni, joined.planet.coords), true);
      for (const slotPref of HOME_SLOT_PREFERENCE) {
        if (slotPref === slot) break;
        assert.equal(
          slotBlocked(uni, { galaxy, system, slot: slotPref }),
          true,
        );
      }
    }
    assert.equal(seen.size, 80);
    assert.ok(systems.size > 10, `expected spread, got ${systems.size} systems`);
  });

  it("never places on a pirate, alien, or occupied home slot", () => {
    const uni = universe();
    const pirate = createPirateBase(uni.seed ?? uni.id, 1, 1, 4, NOW);
    uni.pirateBases = { [pirate.id]: pirate };
    const first = joinUniverse(uni, "SkipPirate", NOW, null, () => 0);
    assert.notDeepEqual(first.planet.coords, { galaxy: 1, system: 1, slot: 4 });
    assert.equal(first.planet.coords.galaxy, 1);
    assert.equal(first.planet.coords.system, 1);
    const second = joinUniverse(uni, "SkipHome", NOW + 1, null, () => 0);
    assert.notDeepEqual(second.planet.coords, first.planet.coords);
    assert.equal(
      Object.values(uni.planets).filter(
        (planet) =>
          planet.kind !== "moon" &&
          planet.coords.galaxy === first.planet.coords.galaxy &&
          planet.coords.system === first.planet.coords.system &&
          planet.coords.slot === first.planet.coords.slot,
      ).length,
      1,
    );
  });

  it("falls back to a deterministic scan when rejection sampling misses the last free system", () => {
    const uni = universe();
    const host = joinUniverse(uni, "Host", NOW, null, () => 0);
    const template = host.planet;
    for (let system = 1; system <= MAP_SYSTEMS; system++) {
      for (let slot = 1; slot <= MAP_SLOTS; slot++) {
        if (system === MAP_SYSTEMS && slot === 15) continue;
        const coords = { galaxy: 1, system, slot };
        if (slotBlocked(uni, coords)) continue;
        const id = `full_${system}_${slot}`;
        uni.planets[id] = cloneBody(template, id, coords, "");
      }
    }
    assert.equal(colonizedPlanetCount(uni, 1), 1);
    const coords = nextCoords(uni, () => 0);
    assert.deepEqual(coords, { galaxy: 1, system: MAP_SYSTEMS, slot: 15 });
  });

  it("leaves an invited commander on the invite slot", () => {
    const uni = universe();
    const host = joinUniverse(uni, "Host", NOW, null, () => 0.9);
    const invite = {
      galaxy: host.planet.coords.galaxy,
      system: host.planet.coords.system,
      slot: host.planet.coords.slot === 5 ? 6 : 5,
    };
    const friend = joinUniverse(uni, "Friend", NOW, invite, () => 0);
    assert.deepEqual(friend.planet.coords, invite);
  });
});
