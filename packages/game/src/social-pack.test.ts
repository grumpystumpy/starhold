import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ALLIANCE_NOTICE_CAP,
  ALLIANCE_NOTICE_MAX_CHARS,
  ALLIANCE_TITLE_MAX_CHARS,
  BLOCKED_COMMANDERS_CAP,
  FRIENDS_CAP,
  FRIEND_REQUEST_CAP,
  acceptFriend,
  allianceRecruitingDirectory,
  allianceViewFor,
  blockCommanderByName,
  cancelFriendRequest,
  createAlliance,
  createUniverse,
  declineFriend,
  deleteAllianceNotice,
  editAllianceNotice,
  friendsSnapshot,
  joinAlliance,
  joinUniverse,
  mailBlockError,
  migrateOrResetUniverse,
  pinAllianceNotice,
  playerView,
  removeFriend,
  requestFriend,
  sanitizeAllianceNotice,
  sanitizeAllianceTitle,
  setAllianceMemberTitle,
  setAllianceRole,
  setCommanderBlocked,
  type PlayerState,
  type UniverseState,
} from "./index.js";

function pair(label: string) {
  const universe = createUniverse(label, 1);
  const alpha = joinUniverse(universe, "Alpha");
  const bravo = joinUniverse(universe, "Bravo");
  return { universe, alpha, bravo };
}

describe("friends list", () => {
  it("requests, accepts, declines, cancels, and removes without inventing fields on a stranger", () => {
    const { universe, alpha, bravo } = pair("Friends");
    const stranger = joinUniverse(universe, "Casey");
    const asked = requestFriend(universe, alpha.player.id, "Bravo", 1_700);
    assert.equal(asked.ok, true);
    assert.equal(alpha.player.friendRequestsOut?.[0]?.playerId, bravo.player.id);
    assert.equal(bravo.player.friendRequestsIn?.[0]?.playerId, alpha.player.id);
    assert.equal(stranger.player.friends, undefined);

    const again = requestFriend(universe, alpha.player.id, "Bravo", 1_800);
    assert.equal(again.ok, true);
    assert.equal(alpha.player.friendRequestsOut?.length, 1);

    const declined = declineFriend(universe, bravo.player.id, alpha.player.id);
    assert.equal(declined.ok, true);
    assert.equal(bravo.player.friendRequestsIn, undefined);
    assert.equal(alpha.player.friendRequestsOut, undefined);

    assert.equal(requestFriend(universe, alpha.player.id, "Bravo", 1_900).ok, true);
    assert.equal(cancelFriendRequest(universe, alpha.player.id, bravo.player.id).ok, true);
    assert.equal(alpha.player.friendRequestsOut, undefined);
    assert.equal(bravo.player.friendRequestsIn, undefined);

    assert.equal(requestFriend(universe, alpha.player.id, "Bravo", 2_000).ok, true);
    const accepted = acceptFriend(universe, bravo.player.id, alpha.player.id, 2_100);
    assert.equal(accepted.ok, true);
    assert.equal(alpha.player.friends?.[0]?.playerId, bravo.player.id);
    assert.equal(bravo.player.friends?.[0]?.playerId, alpha.player.id);
    assert.equal(alpha.player.friends?.[0]?.since, 2_100);
    assert.equal(alpha.player.friendRequestsOut, undefined);
    assert.equal(bravo.player.friendRequestsIn, undefined);

    const snap = friendsSnapshot(universe, alpha.player.id, 2_100);
    assert.equal(snap.ok, true);
    if (!snap.ok) return;
    assert.equal(snap.friends[0]?.name, "Bravo");
    assert.equal(snap.friends[0]?.activity, "unknown");
    assert.ok(snap.friends[0]?.coords);

    assert.equal(removeFriend(universe, alpha.player.id, bravo.player.id).ok, true);
    assert.equal(alpha.player.friends, undefined);
    assert.equal(bravo.player.friends, undefined);
    assert.equal(removeFriend(universe, alpha.player.id, bravo.player.id).ok, false);
  });

  it("accepts when the other commander already asked, and enforces caps", () => {
    const { universe, alpha, bravo } = pair("Mutual");
    assert.equal(requestFriend(universe, bravo.player.id, "Alpha", 5).ok, true);
    assert.equal(requestFriend(universe, alpha.player.id, "Bravo", 6).ok, true);
    assert.equal(alpha.player.friends?.[0]?.playerId, bravo.player.id);
    assert.equal(bravo.player.friendRequestsOut, undefined);

    assert.equal(requestFriend(universe, alpha.player.id, "Alpha").ok, false);
    assert.equal(requestFriend(universe, alpha.player.id, "Missing").ok, false);
    const twin = joinUniverse(universe, "Bravo");
    assert.equal(twin.player.name, "Bravo");
    assert.equal(requestFriend(universe, alpha.player.id, "Bravo").ok, false);

    const full = pair("Caps");
    const extra = joinUniverse(full.universe, "Casey");
    full.alpha.player.friends = Array.from({ length: FRIENDS_CAP }, (_, i) => ({
      playerId: `pad_${i}`,
      since: 1,
    }));
    assert.equal(requestFriend(full.universe, full.alpha.player.id, "Bravo").ok, false);
    full.alpha.player.friends = undefined;
    full.alpha.player.friendRequestsOut = Array.from({ length: FRIEND_REQUEST_CAP }, (_, i) => ({
      playerId: `out_${i}`,
      at: 1,
    }));
    assert.match(
      (requestFriend(full.universe, full.alpha.player.id, "Casey") as { error?: string }).error ?? "",
      /outgoing/,
    );
    full.alpha.player.friendRequestsOut = undefined;
    extra.player.friendRequestsIn = Array.from({ length: FRIEND_REQUEST_CAP }, (_, i) => ({
      playerId: `in_${i}`,
      at: 1,
    }));
    assert.match(
      (requestFriend(full.universe, full.alpha.player.id, "Casey") as { error?: string }).error ?? "",
      /too many friend requests/,
    );
  });

  it("shows alliance tag, home coordinates, and the existing activity mark", () => {
    const { universe, alpha, bravo } = pair("Activity");
    assert.equal(createAlliance(universe, alpha.player.id, "Solar Guard", "sol").ok, true);
    assert.equal(requestFriend(universe, bravo.player.id, "Alpha", 10).ok, true);
    assert.equal(acceptFriend(universe, alpha.player.id, bravo.player.id, 11).ok, true);
    const week = 7 * 24 * 60 * 60 * 1000;
    alpha.player.lastActiveAt = 100;
    const snap = friendsSnapshot(universe, bravo.player.id, 100 + week);
    assert.equal(snap.ok, true);
    if (!snap.ok) return;
    assert.equal(snap.friends[0]?.allianceTag, "SOL");
    assert.equal(snap.friends[0]?.activity, "inactive");
    assert.deepEqual(snap.friends[0]?.coords, alpha.planet.coords);
    alpha.player.lastActiveAt = 100;
    const long = friendsSnapshot(universe, bravo.player.id, 100 + 28 * 24 * 60 * 60 * 1000);
    if (!long.ok) return;
    assert.equal(long.friends[0]?.activity, "longInactive");
    alpha.player.lastActiveAt = 100 + 28 * 24 * 60 * 60 * 1000;
    const fresh = friendsSnapshot(universe, bravo.player.id, alpha.player.lastActiveAt);
    if (!fresh.ok) return;
    assert.equal(fresh.friends[0]?.activity, "active");
  });
});

describe("mail blocks", () => {
  it("blocks and unblocks by id or name and rejects mail both ways", () => {
    const { universe, alpha, bravo } = pair("Blocks");
    assert.equal(setCommanderBlocked(universe, alpha.player.id, bravo.player.id, true).ok, true);
    assert.deepEqual(alpha.player.blockedCommanders, [bravo.player.id]);
    assert.equal(
      mailBlockError(bravo.player, alpha.player),
      "This commander is not accepting mail.",
    );
    assert.equal(
      mailBlockError(alpha.player, bravo.player),
      "You blocked this commander. Unblock them to send mail.",
    );
    assert.equal(setCommanderBlocked(universe, alpha.player.id, bravo.player.id, false).ok, true);
    assert.equal(alpha.player.blockedCommanders, undefined);
    assert.equal(mailBlockError(bravo.player, alpha.player), null);

    assert.equal(blockCommanderByName(universe, alpha.player.id, "Nope", true).ok, false);
    assert.equal(blockCommanderByName(universe, alpha.player.id, "Bravo", true).ok, true);
    assert.equal(setCommanderBlocked(universe, alpha.player.id, alpha.player.id, true).ok, false);

    alpha.player.blockedCommanders = Array.from({ length: BLOCKED_COMMANDERS_CAP }, (_, i) => `b_${i}`);
    const casey = joinUniverse(universe, "Casey");
    assert.equal(setCommanderBlocked(universe, alpha.player.id, casey.player.id, true).ok, false);
    assert.equal(alpha.player.blockedCommanders.length, BLOCKED_COMMANDERS_CAP);
  });
});

describe("alliance notices and titles", () => {
  it("lets the Leader and Officers pin, edit, and delete a capped board", () => {
    const { universe, alpha, bravo } = pair("Notices");
    const casey = joinUniverse(universe, "Casey");
    assert.equal(createAlliance(universe, alpha.player.id, "Solar Guard", "sol").ok, true);
    const id = alpha.player.allianceId!;
    assert.equal(universe.alliances?.[id]?.joinMode, "open");
    assert.equal(joinAlliance(universe, bravo.player.id, { allianceId: id }).ok, true);
    assert.equal(joinAlliance(universe, casey.player.id, { allianceId: id }).ok, true);
    assert.equal(setAllianceRole(universe, alpha.player.id, bravo.player.id, "officer").ok, true);

    const pinned = pinAllianceNotice(universe, bravo.player.id, "  Hold the lane.  ", 50);
    assert.equal(pinned.ok, true);
    assert.equal(universe.alliances?.[id]?.notices?.[0]?.body, "Hold the lane.");
    assert.equal(universe.alliances?.[id]?.notices?.[0]?.authorPlayerId, bravo.player.id);
    const noticeId = universe.alliances?.[id]?.notices?.[0]?.id ?? "";

    assert.equal(pinAllianceNotice(universe, casey.player.id, "Members cannot pin.").ok, false);
    assert.equal(
      editAllianceNotice(universe, alpha.player.id, noticeId, "Hold the <b>lane</b>.", 60).ok,
      true,
    );
    assert.equal(universe.alliances?.[id]?.notices?.[0]?.body, "Hold the lane.");
    assert.equal(universe.alliances?.[id]?.notices?.[0]?.updatedAt, 60);
    assert.equal(deleteAllianceNotice(universe, casey.player.id, noticeId).ok, false);
    assert.equal(deleteAllianceNotice(universe, alpha.player.id, noticeId).ok, true);
    assert.equal(universe.alliances?.[id]?.notices, undefined);

    for (let n = 0; n < ALLIANCE_NOTICE_CAP; n += 1) {
      assert.equal(pinAllianceNotice(universe, alpha.player.id, `Rule ${n}`, 100 + n).ok, true);
    }
    const overflow = pinAllianceNotice(universe, alpha.player.id, "One more");
    assert.equal(overflow.ok, false);
    if (!overflow.ok) assert.match(overflow.error, /5 notices/);
    assert.equal(universe.alliances?.[id]?.notices?.length, ALLIANCE_NOTICE_CAP);

    const directory = allianceRecruitingDirectory(universe, alpha.player.id);
    const mine = directory.find((row) => row.id === id);
    assert.equal(mine?.notices?.length, ALLIANCE_NOTICE_CAP);
    assert.equal(mine?.notices?.[0]?.authorName, "Alpha");
    const outsider = joinUniverse(universe, "Dawn");
    const publicRows = allianceRecruitingDirectory(universe, outsider.player.id);
    assert.equal(publicRows.find((row) => row.id === id)?.notices, undefined);
    const stateDirectory = allianceRecruitingDirectory(universe);
    assert.equal(stateDirectory.find((row) => row.id === id)?.notices, undefined);
  });

  it("sanitizes titles and leaves Leader, Officer, and Member permissions alone", () => {
    const { universe, alpha, bravo } = pair("Titles");
    assert.equal(createAlliance(universe, alpha.player.id, "Solar Guard", "tag").ok, true);
    const id = alpha.player.allianceId!;
    assert.equal(joinAlliance(universe, bravo.player.id, { allianceId: id }).ok, true);
    const dirty = sanitizeAllianceTitle("  <b>War   Captain</b>  ");
    assert.equal(dirty.ok, true);
    if (dirty.ok) assert.equal(dirty.title, "War Captain");
    const bangs = sanitizeAllianceTitle("War Captain!");
    assert.equal(bangs.ok, false);
    const long = sanitizeAllianceTitle("W".repeat(ALLIANCE_TITLE_MAX_CHARS + 1));
    assert.equal(long.ok, false);
    const note = sanitizeAllianceNotice(`${"a".repeat(ALLIANCE_NOTICE_MAX_CHARS)}`);
    assert.equal(note.ok, true);
    const tooLong = sanitizeAllianceNotice("b".repeat(ALLIANCE_NOTICE_MAX_CHARS + 1));
    assert.equal(tooLong.ok, false);
    assert.equal(sanitizeAllianceNotice("   ").ok, false);
    assert.equal(sanitizeAllianceNotice("Line\n<i>two</i>").ok, true);

    assert.equal(setAllianceMemberTitle(universe, bravo.player.id, alpha.player.id, "Nope").ok, false);
    assert.equal(
      setAllianceMemberTitle(universe, alpha.player.id, bravo.player.id, "  War   Captain ").ok,
      true,
    );
    assert.equal(universe.alliances?.[id]?.members[bravo.player.id]?.title, "War Captain");
    assert.equal(universe.alliances?.[id]?.members[bravo.player.id]?.role, "member");
    const view = allianceViewFor(universe, alpha.player.id);
    const row = view?.members.find((member) => member.playerId === bravo.player.id);
    assert.equal(row?.title, "War Captain");
    assert.equal(row?.role, "member");
    assert.equal(view?.myRole, "founder");

    assert.equal(setAllianceRole(universe, alpha.player.id, bravo.player.id, "officer").ok, true);
    assert.equal(universe.alliances?.[id]?.members[bravo.player.id]?.role, "officer");
    assert.equal(universe.alliances?.[id]?.members[bravo.player.id]?.title, "War Captain");
    assert.equal(
      setAllianceMemberTitle(universe, bravo.player.id, alpha.player.id, "Diplomat").ok,
      false,
    );
    assert.equal(universe.alliances?.[id]?.members[alpha.player.id]?.role, "founder");
    assert.equal(universe.alliances?.[id]?.members[alpha.player.id]?.title, undefined);

    assert.equal(setAllianceMemberTitle(universe, alpha.player.id, bravo.player.id, "   ").ok, true);
    assert.equal(universe.alliances?.[id]?.members[bravo.player.id]?.title, undefined);
    assert.equal(universe.alliances?.[id]?.members[bravo.player.id]?.role, "officer");
  });
});

describe("legacy saves", () => {
  it("loads a pre-social fixture and a stripped player without inventing social fields", () => {
    const raw = JSON.parse(
      readFileSync(
        fileURLToPath(new URL("../../../apps/server/src/fixtures/pre-row-save.json", import.meta.url)),
        "utf8",
      ),
    ) as UniverseState;
    const loaded = migrateOrResetUniverse(structuredClone(raw));
    const player = loaded.universe.players.plyr_fixture_row!;
    const planet = loaded.universe.planets.plnt_fixture_row!;
    const before = {
      name: player.name,
      research: structuredClone(player.research),
      resources: structuredClone(planet.resources),
      buildings: structuredClone(planet.buildings),
      ships: structuredClone(planet.ships),
      fleets: structuredClone(loaded.universe.fleets),
      allianceId: player.allianceId ?? null,
    };
    assert.equal(Object.hasOwn(player, "friends"), false);
    assert.equal(Object.hasOwn(player, "blockedCommanders"), false);
    const now = planet.lastTickAt;
    const view = playerView(loaded.universe, player.id, now);
    assert.equal(Object.hasOwn(view.player, "friends"), false);
    assert.equal(Object.hasOwn(view.player, "friendRequestsIn"), false);
    assert.equal(Object.hasOwn(view.player, "friendRequestsOut"), false);
    assert.equal(Object.hasOwn(view.player, "blockedCommanders"), false);
    assert.equal(view.player.name, before.name);
    assert.deepEqual(planet.resources, before.resources);
    assert.deepEqual(planet.buildings, before.buildings);
    assert.deepEqual(planet.ships, before.ships);
    assert.deepEqual(player.research, before.research);
    assert.deepEqual(loaded.universe.fleets, before.fleets);
    const directory = allianceRecruitingDirectory(loaded.universe, player.id);
    for (const row of directory) assert.equal(row.notices, undefined);

    const { universe, alpha, bravo } = pair("Strip");
    assert.equal(requestFriend(universe, alpha.player.id, "Bravo", 9).ok, true);
    assert.equal(setCommanderBlocked(universe, alpha.player.id, bravo.player.id, true).ok, true);
    const stamped = alpha.planet.lastTickAt;
    const resources = structuredClone(alpha.planet.resources);
    const wire = playerView(universe, alpha.player.id, stamped);
    assert.equal(Object.hasOwn(wire.player, "friends"), false);
    assert.equal(Object.hasOwn(wire.player, "blockedCommanders"), false);
    assert.ok(alpha.player.friendRequestsOut?.length);
    assert.deepEqual(alpha.player.blockedCommanders, [bravo.player.id]);
    assert.deepEqual(alpha.planet.resources, resources);
    const roundTrip = JSON.parse(JSON.stringify(universe)) as UniverseState;
    const restored = roundTrip.players[alpha.player.id] as PlayerState;
    assert.equal(restored.friendRequestsOut?.[0]?.playerId, bravo.player.id);
    assert.deepEqual(restored.blockedCommanders, [bravo.player.id]);
    delete restored.friends;
    delete restored.friendRequestsIn;
    delete restored.friendRequestsOut;
    delete restored.blockedCommanders;
    const bare = friendsSnapshot(roundTrip, alpha.player.id, stamped);
    assert.equal(bare.ok, true);
    if (bare.ok) {
      assert.equal(bare.friends.length, 0);
      assert.equal(bare.blocked.length, 0);
    }
  });
});
