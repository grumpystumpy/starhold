import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ALLIANCE_CHAT_MAX_CHARS,
  ALLIANCE_CHAT_MAX_MESSAGES,
  ALLIANCE_CHAT_RATE_PER_MIN,
  ALLIANCE_CHAT_RETURN_MAX,
  ALLIANCE_MARKER_NOTE_MAX,
  ALLIANCE_MARKERS_MAX,
  createAlliance,
  createUniverse,
  deleteAllianceIntel,
  deleteAllianceMarker,
  ensureUniverseShape,
  galaxyViewFor,
  graduateNewbieProtection,
  joinAlliance,
  joinUniverse,
  jointStrikeHelpersAvailable,
  launchFleet,
  listAllianceChat,
  playerView,
  postAllianceChat,
  proposeAllianceStrike,
  resetAllianceChatRateLimit,
  setAllianceRole,
  shareAllianceIntel,
  upsertAllianceMarker,
  type EspionageReport,
  type UniverseState,
} from "./index.js";
import { migrateOrResetUniverse } from "./world-migrate.js";

function allyOf(universe: ReturnType<typeof createUniverse>, playerId: string) {
  const id = universe.players[playerId]?.allianceId;
  if (!id) throw new Error("expected alliance");
  const alliance = universe.alliances?.[id];
  if (!alliance) throw new Error("missing alliance record");
  return alliance;
}

function spyFixture(
  id: string,
  spyPlayerId: string,
  targetName: string,
): EspionageReport {
  return {
    id,
    at: 1_700_000_000_000,
    missionId: "fleet_1",
    spyPlayerId,
    targetPlayerId: "other",
    targetName,
    targetCoords: { galaxy: 1, system: 1, slot: 8 },
    detail: 2,
    resources: { metal: 1200, crystal: 340, deuterium: 50 },
    ships: { probe: 4, interceptor: 2 },
    defenses: { laserBattery: 3 },
    buildings: { metalMine: 9 },
    research: { espionageTech: 4 },
    summary: `Fleet/defense scan of ${targetName} succeeded.`,
  };
}

describe("alliance chat, intel, markers", () => {
  it("migrates missing arrays and keeps a chat ring", () => {
    resetAllianceChatRateLimit();
    const universe = createUniverse("Intel", 1);
    const founder = joinUniverse(universe, "Founder");
    assert.equal(
      createAlliance(universe, founder.player.id, "Solar Guard", "sol").ok,
      true,
    );
    const alliance = allyOf(universe, founder.player.id);
    delete alliance.chat;
    delete alliance.intel;
    delete alliance.markers;
    ensureUniverseShape(universe);
    assert.deepEqual(alliance.chat, []);
    assert.deepEqual(alliance.intel, []);
    assert.deepEqual(alliance.markers, []);

    const posted = postAllianceChat(
      universe,
      founder.player.id,
      "  Hold \u0001the lane\u0007  ",
      1_000,
    );
    assert.equal(posted.ok, true);
    if (!posted.ok) return;
    assert.equal(posted.message.body, "Hold the lane");
    const view = playerView(universe, founder.player.id, 1_000);
    assert.equal(view.alliance?.chat.length, 1);
    assert.equal(view.alliance?.chat[0]?.body, "Hold the lane");

    assert.equal(
      postAllianceChat(universe, founder.player.id, "   ", 2_000).ok,
      false,
    );
    assert.equal(
      postAllianceChat(universe, founder.player.id, "x".repeat(ALLIANCE_CHAT_MAX_CHARS + 1), 3_000)
        .ok,
      false,
    );

    const outsider = joinUniverse(universe, "Outsider");
    assert.equal(listAllianceChat(universe, outsider.player.id).ok, false);
  });

  it("rate-limits chat writes and drops the oldest message", () => {
    resetAllianceChatRateLimit();
    const universe = createUniverse("Chat cap", 1);
    const founder = joinUniverse(universe, "Cap");
    assert.equal(createAlliance(universe, founder.player.id, "Cap Fleet", "cap").ok, true);
    const t0 = 10_000_000;
    for (let i = 0; i < ALLIANCE_CHAT_RATE_PER_MIN; i++) {
      const result = postAllianceChat(
        universe,
        founder.player.id,
        `m${i}`,
        t0,
      );
      assert.equal(result.ok, true);
    }
    const blocked = postAllianceChat(universe, founder.player.id, "too fast", t0);
    assert.equal(blocked.ok, false);

    resetAllianceChatRateLimit();
    for (let i = 0; i < ALLIANCE_CHAT_MAX_MESSAGES + 1; i++) {
      const result = postAllianceChat(
        universe,
        founder.player.id,
        `ring${i}`,
        t0 + i * 61_000,
      );
      assert.equal(result.ok, true);
    }
    const stored = allyOf(universe, founder.player.id).chat ?? [];
    assert.equal(stored.length, ALLIANCE_CHAT_MAX_MESSAGES);
    assert.equal(stored[0]?.body, "ring1");
    assert.equal(stored[stored.length - 1]?.body, `ring${ALLIANCE_CHAT_MAX_MESSAGES}`);
    const messages = listAllianceChat(
      universe,
      founder.player.id,
      t0 + ALLIANCE_CHAT_MAX_MESSAGES * 61_000,
    );
    assert.equal(messages.ok, true);
    if (!messages.ok) return;
    assert.equal(messages.messages.length, ALLIANCE_CHAT_RETURN_MAX);
    assert.equal(
      messages.messages[0]?.body,
      `ring${ALLIANCE_CHAT_MAX_MESSAGES - ALLIANCE_CHAT_RETURN_MAX + 1}`,
    );
    assert.equal(
      messages.messages[messages.messages.length - 1]?.body,
      `ring${ALLIANCE_CHAT_MAX_MESSAGES}`,
    );
    const newest = messages.messages[messages.messages.length - 1]!.createdAt;
    const since = listAllianceChat(
      universe,
      founder.player.id,
      newest + 1,
      newest - 1,
    );
    assert.equal(since.ok, true);
    if (!since.ok) return;
    assert.equal(since.messages.length, 1);
    assert.equal(since.messages[0]?.body, `ring${ALLIANCE_CHAT_MAX_MESSAGES}`);
  });

  it("shares a frozen spy snapshot and lets officers remove it", () => {
    const universe = createUniverse("Spy share", 1);
    const founder = joinUniverse(universe, "Founder");
    const recruit = joinUniverse(universe, "Recruit");
    const stranger = joinUniverse(universe, "Stranger");
    assert.equal(
      createAlliance(universe, founder.player.id, "Open Intel", "oi").ok,
      true,
    );
    const allyId = playerView(universe, founder.player.id).alliance!.id;
    assert.equal(joinAlliance(universe, recruit.player.id, { allianceId: allyId }).ok, true);
    const report = spyFixture("spy_frozen", founder.player.id, "Recruit");
    universe.spyReports[report.id] = report;

    const shared = shareAllianceIntel(universe, founder.player.id, report.id, 5_000);
    assert.equal(shared.ok, true);
    if (!shared.ok) return;
    report.resources = { metal: 1, crystal: 1, deuterium: 1 };
    report.ships = { probe: 99 };
    const allyView = playerView(universe, recruit.player.id, 5_000);
    const stamp = allyView.alliance?.intel[0];
    assert.equal(stamp?.targetLabel, "Recruit");
    assert.equal(stamp?.snapshot.resources?.metal, 1200);
    assert.equal(stamp?.snapshot.ships?.probe, 4);
    assert.equal(stamp?.snapshot.defenses?.laserBattery, 3);
    assert.equal(
      shareAllianceIntel(universe, founder.player.id, report.id, 6_000).ok,
      false,
    );
    assert.equal(
      shareAllianceIntel(universe, recruit.player.id, report.id, 6_000).ok,
      false,
    );

    assert.equal(
      deleteAllianceIntel(universe, recruit.player.id, stamp!.id, 7_000).ok,
      false,
    );
    assert.equal(
      setAllianceRole(universe, founder.player.id, recruit.player.id, "officer").ok,
      true,
    );
    assert.equal(
      deleteAllianceIntel(universe, recruit.player.id, stamp!.id, 8_000).ok,
      true,
    );
    assert.equal(playerView(universe, founder.player.id, 8_000).alliance?.intel.length, 0);
    assert.equal(listAllianceChat(universe, stranger.player.id).ok, false);
  });

  it("upserts galaxy markers, expires them, and hides them from outsiders", () => {
    const universe = createUniverse("Markers", 1);
    const founder = joinUniverse(universe, "Founder");
    const outsider = joinUniverse(universe, "Outsider");
    assert.equal(
      createAlliance(universe, founder.player.id, "Pin Fleet", "pin").ok,
      true,
    );
    const now = 50_000_000;
    const first = upsertAllianceMarker(
      universe,
      founder.player.id,
      { galaxy: 1, system: 2, slot: 4 },
      "  siege window \u0007",
      now,
    );
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.marker.note, "siege window");
    const updated = upsertAllianceMarker(
      universe,
      founder.player.id,
      { galaxy: 1, system: 2, slot: 4 },
      "updated note",
      now + 10,
    );
    assert.equal(updated.ok, true);
    if (!updated.ok) return;
    assert.equal(updated.marker.id, first.marker.id);
    assert.equal(allyOf(universe, founder.player.id).markers?.length, 1);

    const home = founder.planet.coords;
    const marked = upsertAllianceMarker(
      universe,
      founder.player.id,
      home,
      "home",
      now + 20,
    );
    assert.equal(marked.ok, true);
    const galaxy = galaxyViewFor(
      universe,
      founder.player.id,
      home.galaxy,
      home.system,
      now + 20,
    );
    const slot = galaxy.slots.find((s) => s.coords.slot === home.slot);
    assert.equal(slot?.allianceMarker?.note, "home");
    assert.equal(slot?.allianceMarker?.markedBy, "Founder");
    const hidden = galaxyViewFor(
      universe,
      outsider.player.id,
      home.galaxy,
      home.system,
      now + 20,
    );
    assert.equal(
      hidden.slots.find((s) => s.coords.slot === home.slot)?.allianceMarker,
      null,
    );

    const record = allyOf(universe, founder.player.id);
    const homeMarker = record.markers!.find(
      (m) => m.coords.slot === home.slot && m.coords.system === home.system,
    )!;
    homeMarker.expiresAt = now + 20;
    const after = galaxyViewFor(
      universe,
      founder.player.id,
      home.galaxy,
      home.system,
      now + 21,
    );
    assert.equal(
      after.slots.find((s) => s.coords.slot === home.slot)?.allianceMarker,
      null,
    );

    assert.equal(
      deleteAllianceMarker(universe, outsider.player.id, updated.marker.id).ok,
      false,
    );
  });

  it("keeps at most the marker cap", () => {
    const universe = createUniverse("Marker cap", 1);
    const founder = joinUniverse(universe, "Founder");
    assert.equal(createAlliance(universe, founder.player.id, "Pins", "pns").ok, true);
    const now = 80_000_000;
    for (let i = 0; i < ALLIANCE_MARKERS_MAX + 1; i++) {
      const result = upsertAllianceMarker(
        universe,
        founder.player.id,
        { galaxy: 1, system: i + 1, slot: 3 },
        `n${i}`,
        now + i,
      );
      assert.equal(result.ok, true);
    }
    const markers = allyOf(universe, founder.player.id).markers ?? [];
    assert.equal(markers.length, ALLIANCE_MARKERS_MAX);
    assert.equal(
      markers.some((m) => m.coords.system === 1),
      false,
    );
  });

  it("proposes Joint Strike in chat and returns an ACS prefill", () => {
    const universe = createUniverse("Strike", 1);
    const founder = joinUniverse(universe, "Vesper");
    const wing = joinUniverse(universe, "Wing");
    assert.equal(createAlliance(universe, founder.player.id, "Strike", "stk").ok, true);
    const allyId = playerView(universe, founder.player.id).alliance!.id;
    assert.equal(joinAlliance(universe, wing.player.id, { allianceId: allyId }).ok, true);
    assert.equal(jointStrikeHelpersAvailable(), true);
    const target = joinUniverse(universe, "Mark");
    graduateNewbieProtection(universe, universe.players[target.player.id]!);
    const coords = universe.planets[target.player.homePlanetId]!.coords;
    const proposed = proposeAllianceStrike(
      universe,
      founder.player.id,
      coords,
      "dawn",
      "raid",
      9_000,
    );
    assert.equal(proposed.ok, true);
    if (!proposed.ok) return;
    assert.deepEqual(proposed.acsPrefill, {
      coords,
      mission: "raid",
      note: "dawn",
      openAcs: true,
    });
    assert.ok(proposed.planId.startsWith("chat_"));
    const home = universe.planets[founder.player.homePlanetId]!;
    const wingHome = universe.planets[wing.player.homePlanetId]!;
    home.ships.interceptor = 8;
    wingHome.ships.interceptor = 8;
    home.resources.deuterium = 20_000;
    wingHome.resources.deuterium = 20_000;
    const lead = launchFleet(universe, {
      playerId: founder.player.id,
      mission: proposed.acsPrefill!.mission,
      ships: { interceptor: 2 },
      targetPlanetId: target.planet.id,
      openAcs: proposed.acsPrefill!.openAcs,
      now: 9_100,
    });
    assert.equal(lead.ok, true);
    if (!lead.ok) return;
    const acsId = lead.fleet?.acsGroupId;
    assert.ok(acsId);
    const join = launchFleet(universe, {
      playerId: wing.player.id,
      mission: "raid",
      ships: { interceptor: 2 },
      targetPlanetId: target.planet.id,
      acsGroupId: acsId,
      now: 9_200,
    });
    assert.equal(join.ok, true);
    assert.equal(join.ok && join.fleet?.acsGroupId, acsId);
    const chat = playerView(universe, founder.player.id, 9_000).alliance?.chat ?? [];
    const label = `${coords.galaxy}:${coords.system}:${coords.slot}`;
    assert.match(
      chat[0]?.body ?? "",
      new RegExp(`Vesper proposed Joint Strike on ${label} — dawn`),
    );
    const outsider = joinUniverse(universe, "Lone");
    assert.equal(
      proposeAllianceStrike(
        universe,
        outsider.player.id,
        { galaxy: 1, system: 1, slot: 1 },
        "",
        "pirateRaid",
        10_000,
      ).ok,
      false,
    );
  });

  it("shows a galaxy pin with intel, an intel-only slot, and hides expired rows from non-members", () => {
    const universe = createUniverse("Galaxy pins", 1);
    const founder = joinUniverse(universe, "Founder");
    const recruit = joinUniverse(universe, "Recruit");
    const outsider = joinUniverse(universe, "Outsider");
    assert.equal(createAlliance(universe, founder.player.id, "Pins", "pin").ok, true);
    const allyId = playerView(universe, founder.player.id).alliance!.id;
    assert.equal(joinAlliance(universe, recruit.player.id, { allianceId: allyId }).ok, true);

    const now = 90_000_000;
    const coords = { galaxy: 1, system: 3, slot: 4 };
    const tooLong = upsertAllianceMarker(
      universe,
      founder.player.id,
      coords,
      "n".repeat(ALLIANCE_MARKER_NOTE_MAX + 1),
      now,
    );
    assert.equal(tooLong.ok, false);
    if (tooLong.ok) return;

    const pinned = upsertAllianceMarker(
      universe,
      founder.player.id,
      coords,
      "siege",
      now,
    );
    assert.equal(pinned.ok, true);
    if (!pinned.ok) return;
    const edited = upsertAllianceMarker(
      universe,
      founder.player.id,
      coords,
      "edited",
      now + 5,
    );
    assert.equal(edited.ok, true);
    if (!edited.ok) return;
    assert.equal(edited.marker.id, pinned.marker.id);
    assert.equal(edited.marker.note, "edited");

    const sharedAt = now - 3 * 60 * 60 * 1000;
    const report = spyFixture("spy-pin", founder.player.id, "Target");
    report.targetCoords = coords;
    report.summary = "40k metal, 12 fleet ships";
    universe.spyReports[report.id] = report;
    assert.equal(
      shareAllianceIntel(universe, founder.player.id, report.id, sharedAt).ok,
      true,
    );

    const intelOnly = { galaxy: 1, system: 3, slot: 8 };
    const older = spyFixture("spy-old", founder.player.id, "Old");
    older.targetCoords = intelOnly;
    older.summary = "stale scan";
    universe.spyReports[older.id] = older;
    assert.equal(
      shareAllianceIntel(universe, founder.player.id, older.id, now - 120_000).ok,
      true,
    );
    const newer = spyFixture("spy-dot", founder.player.id, "Empty");
    newer.targetCoords = intelOnly;
    newer.summary = "quiet";
    universe.spyReports[newer.id] = newer;
    assert.equal(
      shareAllianceIntel(universe, founder.player.id, newer.id, now - 60_000).ok,
      true,
    );

    const view = galaxyViewFor(universe, founder.player.id, 1, 3, now);
    const slot = view.slots.find((row) => row.coords.slot === 4);
    assert.equal(slot?.allianceMarker?.id, pinned.marker.id);
    assert.equal(slot?.allianceMarker?.note, "edited");
    assert.equal(slot?.allianceMarker?.markedBy, "Founder");
    assert.equal(
      slot?.allianceMarker?.intelSummary,
      "Spy 3h ago: 40k metal, 12 fleet ships",
    );
    const dot = view.slots.find((row) => row.coords.slot === 8);
    assert.equal(dot?.allianceMarker?.id, undefined);
    assert.equal(dot?.allianceMarker?.note, undefined);
    assert.equal(dot?.allianceMarker?.intelSummary, "Spy 1m ago: quiet");

    const hidden = galaxyViewFor(universe, outsider.player.id, 1, 3, now);
    assert.equal(hidden.slots.find((row) => row.coords.slot === 4)?.allianceMarker, null);
    assert.equal(hidden.slots.find((row) => row.coords.slot === 8)?.allianceMarker, null);
    const elsewhere = galaxyViewFor(universe, founder.player.id, 1, 4, now);
    assert.equal(
      elsewhere.slots.every((row) => row.allianceMarker == null),
      true,
    );

    assert.equal(
      deleteAllianceMarker(universe, recruit.player.id, pinned.marker.id, now + 1).ok,
      false,
    );
    const extra = upsertAllianceMarker(
      universe,
      founder.player.id,
      { galaxy: 1, system: 3, slot: 5 },
      "temp",
      now + 2,
    );
    assert.equal(extra.ok, true);
    if (!extra.ok) return;
    assert.equal(
      deleteAllianceMarker(universe, founder.player.id, extra.marker.id, now + 3).ok,
      true,
    );
    const afterDelete = galaxyViewFor(universe, founder.player.id, 1, 3, now + 3);
    assert.equal(
      afterDelete.slots.find((row) => row.coords.slot === 5)?.allianceMarker?.id,
      undefined,
    );

    const alliance = allyOf(universe, founder.player.id);
    const marker = alliance.markers!.find((row) => row.id === pinned.marker.id)!;
    marker.expiresAt = now + 3;
    const intelLeft = galaxyViewFor(universe, founder.player.id, 1, 3, now + 4);
    const expiredPin = intelLeft.slots.find((row) => row.coords.slot === 4)?.allianceMarker;
    assert.equal(expiredPin?.id, undefined);
    assert.equal(expiredPin?.note, undefined);
    assert.equal(
      expiredPin?.intelSummary,
      "Spy 3h ago: 40k metal, 12 fleet ships",
    );
    for (const stamp of alliance.intel ?? []) {
      if (stamp.targetCoords.system === 3) stamp.expiresAt = now + 4;
    }
    const gone = galaxyViewFor(universe, founder.player.id, 1, 3, now + 4);
    assert.equal(gone.slots.find((row) => row.coords.slot === 4)?.allianceMarker, null);
    assert.equal(gone.slots.find((row) => row.coords.slot === 8)?.allianceMarker, null);
  });

  it("still drops the oldest marker past the cap", () => {
    const universe = createUniverse("Pin cap", 1);
    const founder = joinUniverse(universe, "Founder");
    assert.equal(createAlliance(universe, founder.player.id, "Cap", "cap").ok, true);
    const now = 91_000_000;
    for (let i = 0; i < ALLIANCE_MARKERS_MAX + 1; i++) {
      const result = upsertAllianceMarker(
        universe,
        founder.player.id,
        { galaxy: 1, system: i + 1, slot: 2 },
        `n${i}`,
        now + i,
      );
      assert.equal(result.ok, true);
    }
    const markers = allyOf(universe, founder.player.id).markers ?? [];
    assert.equal(markers.length, ALLIANCE_MARKERS_MAX);
    assert.equal(markers.some((marker) => marker.note === "n0"), false);
    assert.equal(markers.some((marker) => marker.note === `n${ALLIANCE_MARKERS_MAX}`), true);
  });

  it("loads an old save with no markers or intel", () => {
    const path = fileURLToPath(
      new URL("../../../apps/server/src/fixtures/pre-row-save.json", import.meta.url),
    );
    const raw = JSON.parse(readFileSync(path, "utf8")) as UniverseState;
    assert.deepEqual(raw.alliances, {});
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    assert.equal(loaded.didReset, false);
    assert.equal(loaded.universe.id, raw.id);
    assert.deepEqual(loaded.universe.alliances, {});
    const alliances = Object.values(loaded.universe.alliances ?? {});
    assert.equal(alliances.every((alliance) => alliance.markers == null && alliance.intel == null), true);
  });
});
