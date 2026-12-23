import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { SEASON_ACHIEVEMENTS } from "./data/tuning.js";
import { emptyDefenses, emptyFleetShips } from "./formulas.js";
import type { FleetMission, UniverseState } from "./types.js";
import {
  addSeasonAchievementCount,
  awardSeasonPirateKill,
  createAlienBase,
  createUniverse,
  evaluateSeasonAchievements,
  joinUniverse,
  migrateOrResetUniverse,
  playerView,
  resolveAlienRaidArrival,
  rollSeasons,
} from "./world.js";

const DEC = Date.UTC(2026, 11, 20, 12, 0, 0);
const JAN = Date.UTC(2027, 0, 2, 12, 0, 0);

function setup(name: string) {
  const universe = createUniverse(name, 1, 1, { lazySeed: true });
  const joined = joinUniverse(universe, name, DEC);
  return { universe, player: universe.players[joined.player.id]!, planet: universe.planets[joined.planet.id]! };
}

describe("tiered season achievements", () => {
  it("unlocks a tier at its threshold and grants the cosmetic once", () => {
    const { universe, player } = setup("TierUnlock");
    const first = SEASON_ACHIEVEMENTS[0]!.tiers[0]!;
    addSeasonAchievementCount(
      universe,
      player,
      "expeditions",
      first.target - 1,
      DEC,
    );
    evaluateSeasonAchievements(universe, player, DEC);
    assert.equal(player.cosmetics?.titles.includes(first.title!), false);

    addSeasonAchievementCount(universe, player, "expeditions", 1, DEC);
    assert.equal(player.season?.expeditions, first.target);
    assert.equal(player.cosmetics?.titles.includes(first.title!), true);
    const titles = [...(player.cosmetics?.titles ?? [])];
    evaluateSeasonAchievements(universe, player, DEC + 1);
    assert.deepEqual(player.cosmetics?.titles, titles);
  });

  it("does not change resources or Starshards when a tier unlocks", () => {
    const { universe, player, planet } = setup("NoPay");
    const shards = player.starshards ?? 0;
    const metal = planet.resources.metal;
    const crystal = planet.resources.crystal;
    const deuterium = planet.resources.deuterium;
    const hulls = SEASON_ACHIEVEMENTS[1]!.tiers[0]!;
    addSeasonAchievementCount(
      universe,
      player,
      "shipsDestroyed",
      hulls.target,
      DEC,
    );
    assert.equal(player.starshards ?? 0, shards);
    assert.equal(planet.resources.metal, metal);
    assert.equal(planet.resources.crystal, crystal);
    assert.equal(planet.resources.deuterium, deuterium);
    assert.ok(
      player.cosmetics?.titles.includes(hulls.title!) ||
        player.cosmetics?.planetSkinIds.includes(hulls.skinId!),
    );
  });

  it("keeps earned cosmetics after the season rolls", () => {
    const { universe, player } = setup("KeepSkin");
    const nest = SEASON_ACHIEVEMENTS[2]!.tiers[1]!;
    awardSeasonPirateKill(universe, player, DEC);
    awardSeasonPirateKill(universe, player, DEC);
    addSeasonAchievementCount(universe, player, "expeditions", 0, DEC);
    player.season!.pirateKills = nest.target;
    evaluateSeasonAchievements(universe, player, DEC);
    assert.equal(player.cosmetics?.planetSkinIds.includes(nest.skinId!), true);
    rollSeasons(universe, JAN);
    assert.equal(player.season?.seasonId, "2027-01");
    assert.equal(player.season?.pirateKills, 0);
    assert.equal(player.cosmetics?.planetSkinIds.includes(nest.skinId!), true);
    const view = playerView(universe, player.id, JAN);
    const track = view.seasonLeaderboard.seasonAchievements?.find(
      (row) => row.id === "seasonNests",
    );
    assert.equal(track?.progress, 0);
    assert.equal(track?.tiers[1]?.unlocked, true);
  });

  it("advances Nest clears when an alien base is destroyed", () => {
    const { universe, player, planet } = setup("AlienNest");
    const alien = createAlienBase(
      universe,
      planet.coords.galaxy,
      planet.coords.system,
      4,
      DEC,
      player.id,
      1,
    );
    alien.ships = emptyFleetShips();
    alien.defenses = emptyDefenses();
    alien.buildupEndsAt = DEC;
    universe.alienBases = { [alien.id]: alien };
    const fleet: FleetMission = {
      id: `hit-${alien.id}`,
      ownerPlayerId: player.id,
      originPlanetId: planet.id,
      targetPlanetId: null,
      targetPlayerId: null,
      targetCoords: { ...alien.coords },
      targetPirateBaseId: null,
      targetAlienBaseId: alien.id,
      mission: "alienRaid",
      ships: { ...emptyFleetShips(), cruiser: 40 },
      cargo: { metal: 0, crystal: 0, deuterium: 0 },
      departedAt: DEC,
      arrivesAt: DEC,
      phase: "outbound",
      reportId: null,
    };
    resolveAlienRaidArrival(universe, fleet, DEC);
    assert.equal(alien.destroyedAt, DEC);
    assert.equal(universe.players[player.id]!.season?.pirateKills, 1);
    const view = playerView(universe, player.id, DEC);
    const track = view.seasonLeaderboard.seasonAchievements?.find(
      (row) => row.id === "seasonNests",
    );
    assert.equal(track?.detail, "Destroy pirate or alien bases this month.");
    assert.equal(track?.progress, 1);
  });

  it("loads an old save that has no season achievement fields", () => {
    const path = fileURLToPath(
      new URL("./fixtures/pre-whats-new-inflight.json", import.meta.url),
    );
    const raw = JSON.parse(readFileSync(path, "utf8")) as UniverseState;
    const playerId = Object.keys(raw.players)[0]!;
    const before = raw.players[playerId]!;
    const metal = raw.planets[before.homePlanetId]!.resources.metal;
    delete before.season;
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    const player = loaded.universe.players[playerId]!;
    assert.equal(player.name, before.name);
    assert.equal(loaded.universe.planets[player.homePlanetId]!.resources.metal, metal);
    const view = playerView(loaded.universe, playerId, DEC);
    assert.equal(view.player.homePlanetId, player.homePlanetId);
    assert.ok(view.seasonLeaderboard.seasonAchievements);
    assert.equal(
      view.seasonLeaderboard.seasonAchievements?.[0]?.progress,
      0,
    );
    assert.equal(
      loaded.universe.fleets[Object.keys(raw.fleets)[0]!] != null,
      true,
    );
  });
});
