import {
  ALLIANCE_NOTICE_CAP,
  ALLIANCE_NOTICE_MAX_CHARS,
  ALLIANCE_TITLE_MAX_CHARS,
  BLOCKED_COMMANDERS_CAP,
  FRIENDS_CAP,
  FRIEND_REQUEST_CAP,
} from "./data/tuning.js";
import { inactivityMark } from "./player-activity.js";
import type {
  AllianceNotice,
  Coordinates,
  FriendLink,
  FriendRequest,
  PlayerState,
  UniverseState,
} from "./types.js";

export type SocialResult<T extends object = { ok: true }> =
  | (T & { ok: true })
  | { ok: false; error: string };

export type FriendActivity = "active" | "unknown" | "inactive" | "longInactive";

export interface FriendCard {
  playerId: string;
  name: string;
  allianceTag: string | null;
  coords: Coordinates | null;
  lastActiveAt: number | null;
  activity: FriendActivity;
}

export interface FriendRequestCard {
  playerId: string;
  name: string;
  at: number;
}

export interface BlockedCommanderCard {
  playerId: string;
  name: string;
}

export interface FriendsSnapshot {
  friends: FriendCard[];
  incoming: FriendRequestCard[];
  outgoing: FriendRequestCard[];
  blocked: BlockedCommanderCard[];
}

function rows<T>(value: T[] | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

function cleanLine(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Player ids a friends read must load. Includes the viewer. */
export function socialPlayerIds(player: PlayerState): string[] {
  const ids = new Set<string>([player.id]);
  for (const row of rows(player.friends)) ids.add(row.playerId);
  for (const row of rows(player.friendRequestsIn)) ids.add(row.playerId);
  for (const row of rows(player.friendRequestsOut)) ids.add(row.playerId);
  for (const id of rows(player.blockedCommanders)) ids.add(id);
  return [...ids];
}

function findCommanders(universe: UniverseState, name: string): PlayerState[] {
  return Object.values(universe.players).filter((player) => player.name === name);
}

function resolveNamed(
  universe: UniverseState,
  nameRaw: string,
): SocialResult<{ player: PlayerState }> {
  const name = cleanLine(nameRaw).slice(0, 24);
  if (!name) return { ok: false, error: "Commander name required." };
  const matches = findCommanders(universe, name);
  if (matches.length !== 1) {
    return {
      ok: false,
      error: matches.length === 0 ? "Commander not found." : "That commander name is not unique.",
    };
  }
  return { ok: true, player: matches[0]! };
}

function isFriend(player: PlayerState, otherId: string): boolean {
  return rows(player.friends).some((row) => row.playerId === otherId);
}

function dropRequest(list: FriendRequest[] | undefined, otherId: string): FriendRequest[] {
  return rows(list).filter((row) => row.playerId !== otherId);
}

function dropFriend(list: FriendLink[] | undefined, otherId: string): FriendLink[] {
  return rows(list).filter((row) => row.playerId !== otherId);
}

function writeFriends(player: PlayerState, list: FriendLink[]): void {
  if (list.length === 0) delete player.friends;
  else player.friends = list;
}

function writeRequests(
  player: PlayerState,
  field: "friendRequestsIn" | "friendRequestsOut",
  list: FriendRequest[],
): void {
  if (list.length === 0) delete player[field];
  else player[field] = list;
}

function clearRequestsBetween(a: PlayerState, b: PlayerState): void {
  writeRequests(a, "friendRequestsIn", dropRequest(a.friendRequestsIn, b.id));
  writeRequests(a, "friendRequestsOut", dropRequest(a.friendRequestsOut, b.id));
  writeRequests(b, "friendRequestsIn", dropRequest(b.friendRequestsIn, a.id));
  writeRequests(b, "friendRequestsOut", dropRequest(b.friendRequestsOut, a.id));
}

function activityOf(lastActiveAt: number | undefined, now: number): FriendActivity {
  const mark = inactivityMark(lastActiveAt, now);
  if (mark === "I") return "longInactive";
  if (mark === "i") return "inactive";
  if (typeof lastActiveAt === "number" && Number.isFinite(lastActiveAt) && lastActiveAt > 0) {
    return "active";
  }
  return "unknown";
}

function cardFor(universe: UniverseState, playerId: string, now: number): FriendCard {
  const player = universe.players[playerId];
  const allianceId = player?.allianceId;
  const tag =
    allianceId && universe.alliances?.[allianceId]?.tag
      ? universe.alliances[allianceId]!.tag
      : null;
  const home = player ? universe.planets[player.homePlanetId] : undefined;
  const last =
    typeof player?.lastActiveAt === "number" && Number.isFinite(player.lastActiveAt)
      ? player.lastActiveAt
      : null;
  return {
    playerId,
    name: player?.name ?? playerId,
    allianceTag: tag,
    coords: home?.coords ?? null,
    lastActiveAt: last,
    activity: activityOf(player?.lastActiveAt, now),
  };
}

function requestCard(universe: UniverseState, row: FriendRequest): FriendRequestCard {
  return {
    playerId: row.playerId,
    name: universe.players[row.playerId]?.name ?? row.playerId,
    at: row.at,
  };
}

/** Read model for the Friends tab. Does not invent save fields. */
export function friendsSnapshot(
  universe: UniverseState,
  playerId: string,
  now = Date.now(),
): SocialResult<FriendsSnapshot> {
  const player = universe.players[playerId];
  if (!player) return { ok: false, error: "Unknown player." };
  return {
    ok: true,
    friends: rows(player.friends).map((row) => cardFor(universe, row.playerId, now)),
    incoming: rows(player.friendRequestsIn).map((row) => requestCard(universe, row)),
    outgoing: rows(player.friendRequestsOut).map((row) => requestCard(universe, row)),
    blocked: rows(player.blockedCommanders).map((id) => ({
      playerId: id,
      name: universe.players[id]?.name ?? id,
    })),
  };
}

function acceptPair(
  universe: UniverseState,
  a: PlayerState,
  b: PlayerState,
  now: number,
): SocialResult {
  if (rows(a.friends).length >= FRIENDS_CAP || rows(b.friends).length >= FRIENDS_CAP) {
    return { ok: false, error: `Friends lists hold ${FRIENDS_CAP} commanders.` };
  }
  clearRequestsBetween(a, b);
  const linkA: FriendLink = { playerId: b.id, since: now };
  const linkB: FriendLink = { playerId: a.id, since: now };
  writeFriends(a, [linkA, ...dropFriend(a.friends, b.id)]);
  writeFriends(b, [linkB, ...dropFriend(b.friends, a.id)]);
  universe.players[a.id] = a;
  universe.players[b.id] = b;
  return { ok: true };
}

export function requestFriend(
  universe: UniverseState,
  playerId: string,
  nameRaw: string,
  now = Date.now(),
): SocialResult {
  const sender = universe.players[playerId];
  if (!sender) return { ok: false, error: "Unknown player." };
  const named = resolveNamed(universe, nameRaw);
  if (!named.ok) return named;
  const target = named.player;
  if (target.id === sender.id) return { ok: false, error: "You cannot add yourself." };
  if (isFriend(sender, target.id) || isFriend(target, sender.id)) {
    return { ok: false, error: "Already friends." };
  }
  if (rows(sender.friendRequestsIn).some((row) => row.playerId === target.id)) {
    return acceptPair(universe, sender, target, now);
  }
  if (rows(sender.friendRequestsOut).some((row) => row.playerId === target.id)) {
    return { ok: true };
  }
  if (rows(sender.friends).length >= FRIENDS_CAP || rows(target.friends).length >= FRIENDS_CAP) {
    return { ok: false, error: `Friends lists hold ${FRIENDS_CAP} commanders.` };
  }
  if (rows(sender.friendRequestsOut).length >= FRIEND_REQUEST_CAP) {
    return { ok: false, error: `You can have ${FRIEND_REQUEST_CAP} outgoing friend requests.` };
  }
  if (rows(target.friendRequestsIn).length >= FRIEND_REQUEST_CAP) {
    return { ok: false, error: "That commander has too many friend requests." };
  }
  const request: FriendRequest = { playerId: target.id, at: now };
  const incoming: FriendRequest = { playerId: sender.id, at: now };
  writeRequests(sender, "friendRequestsOut", [...rows(sender.friendRequestsOut), request]);
  writeRequests(target, "friendRequestsIn", [...rows(target.friendRequestsIn), incoming]);
  universe.players[sender.id] = sender;
  universe.players[target.id] = target;
  return { ok: true };
}

export function acceptFriend(
  universe: UniverseState,
  playerId: string,
  otherId: string,
  now = Date.now(),
): SocialResult {
  const player = universe.players[playerId];
  const other = universe.players[otherId];
  if (!player || !other) return { ok: false, error: "Unknown player." };
  if (player.id === other.id) return { ok: false, error: "You cannot add yourself." };
  if (isFriend(player, other.id)) return { ok: true };
  if (!rows(player.friendRequestsIn).some((row) => row.playerId === other.id)) {
    return { ok: false, error: "No friend request from that commander." };
  }
  return acceptPair(universe, player, other, now);
}

export function declineFriend(
  universe: UniverseState,
  playerId: string,
  otherId: string,
): SocialResult {
  const player = universe.players[playerId];
  const other = universe.players[otherId];
  if (!player || !other) return { ok: false, error: "Unknown player." };
  if (!rows(player.friendRequestsIn).some((row) => row.playerId === other.id)) {
    return { ok: false, error: "No friend request from that commander." };
  }
  writeRequests(player, "friendRequestsIn", dropRequest(player.friendRequestsIn, other.id));
  writeRequests(other, "friendRequestsOut", dropRequest(other.friendRequestsOut, player.id));
  universe.players[player.id] = player;
  universe.players[other.id] = other;
  return { ok: true };
}

export function cancelFriendRequest(
  universe: UniverseState,
  playerId: string,
  otherId: string,
): SocialResult {
  const player = universe.players[playerId];
  const other = universe.players[otherId];
  if (!player || !other) return { ok: false, error: "Unknown player." };
  if (!rows(player.friendRequestsOut).some((row) => row.playerId === other.id)) {
    return { ok: false, error: "No outgoing friend request to that commander." };
  }
  writeRequests(player, "friendRequestsOut", dropRequest(player.friendRequestsOut, other.id));
  writeRequests(other, "friendRequestsIn", dropRequest(other.friendRequestsIn, player.id));
  universe.players[player.id] = player;
  universe.players[other.id] = other;
  return { ok: true };
}

export function removeFriend(
  universe: UniverseState,
  playerId: string,
  otherId: string,
): SocialResult {
  const player = universe.players[playerId];
  const other = universe.players[otherId];
  if (!player || !other) return { ok: false, error: "Unknown player." };
  if (!isFriend(player, other.id) && !isFriend(other, player.id)) {
    return { ok: false, error: "That commander is not on your friends list." };
  }
  writeFriends(player, dropFriend(player.friends, other.id));
  writeFriends(other, dropFriend(other.friends, player.id));
  universe.players[player.id] = player;
  universe.players[other.id] = other;
  return { ok: true };
}

function writeBlocked(player: PlayerState, ids: string[]): void {
  if (ids.length === 0) delete player.blockedCommanders;
  else player.blockedCommanders = ids;
}

export function setCommanderBlocked(
  universe: UniverseState,
  playerId: string,
  otherId: string,
  blocked: boolean,
): SocialResult {
  const player = universe.players[playerId];
  const other = universe.players[otherId];
  if (!player || !other) return { ok: false, error: "Unknown player." };
  if (player.id === other.id) return { ok: false, error: "You cannot block yourself." };
  const current = rows(player.blockedCommanders);
  if (!blocked) {
    writeBlocked(player, current.filter((id) => id !== other.id));
    universe.players[player.id] = player;
    return { ok: true };
  }
  if (current.includes(other.id)) return { ok: true };
  if (current.length >= BLOCKED_COMMANDERS_CAP) {
    return { ok: false, error: `You can block ${BLOCKED_COMMANDERS_CAP} commanders.` };
  }
  writeBlocked(player, [...current, other.id]);
  universe.players[player.id] = player;
  return { ok: true };
}

export function blockCommanderByName(
  universe: UniverseState,
  playerId: string,
  nameRaw: string,
  blocked: boolean,
): SocialResult {
  const named = resolveNamed(universe, nameRaw);
  if (!named.ok) return named;
  return setCommanderBlocked(universe, playerId, named.player.id, blocked);
}

/** Polite rejection for POST /api/mail, or null when the message may be sent. */
export function mailBlockError(sender: PlayerState, recipient: PlayerState): string | null {
  if (rows(sender.blockedCommanders).includes(recipient.id)) {
    return "You blocked this commander. Unblock them to send mail.";
  }
  if (rows(recipient.blockedCommanders).includes(sender.id)) {
    return "This commander is not accepting mail.";
  }
  return null;
}

/** Empty string clears a title. Cosmetic only. */
export function sanitizeAllianceTitle(raw: string): SocialResult<{ title: string }> {
  if (typeof raw !== "string") return { ok: false, error: "Title must be text." };
  const title = cleanLine(raw);
  if (!title) return { ok: true, title: "" };
  if (title.length > ALLIANCE_TITLE_MAX_CHARS) {
    return {
      ok: false,
      error: `Title must be ${ALLIANCE_TITLE_MAX_CHARS} characters or fewer.`,
    };
  }
  if (!/^[\p{L}\p{N} .,'’\-]+$/u.test(title)) {
    return {
      ok: false,
      error: "Title may use letters, numbers, spaces, and .,'- only.",
    };
  }
  return { ok: true, title };
}

export function sanitizeAllianceNotice(raw: string): SocialResult<{ body: string }> {
  if (typeof raw !== "string") return { ok: false, error: "Notice must be text." };
  const body = raw
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  if (!body) return { ok: false, error: "Notice is empty." };
  if (body.length > ALLIANCE_NOTICE_MAX_CHARS) {
    return {
      ok: false,
      error: `Notice must be ${ALLIANCE_NOTICE_MAX_CHARS} characters or fewer.`,
    };
  }
  return { ok: true, body };
}

export function allianceNoticeCap(): number {
  return ALLIANCE_NOTICE_CAP;
}

export function freshNotice(
  authorPlayerId: string,
  body: string,
  now: number,
): AllianceNotice {
  return {
    id: `notice_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    body,
    authorPlayerId,
    createdAt: now,
    updatedAt: now,
  };
}
