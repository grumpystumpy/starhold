import type {
  BlockedCommanderCard,
  FriendCard,
  FriendRequestCard,
  FriendsSnapshot,
} from "@starhold/game";

let friends: FriendCard[] = [];
let incoming: FriendRequestCard[] = [];
let outgoing: FriendRequestCard[] = [];
let blocked: BlockedCommanderCard[] = [];
let friendsReady = false;
let blocksReady = false;

export function socialFriendsReady(): boolean {
  return friendsReady;
}

export function socialBlocksReady(): boolean {
  return blocksReady || friendsReady;
}

export function friendCards(): readonly FriendCard[] {
  return friends;
}

export function incomingFriendRequests(): readonly FriendRequestCard[] {
  return incoming;
}

export function outgoingFriendRequests(): readonly FriendRequestCard[] {
  return outgoing;
}

export function blockedCommanders(): readonly BlockedCommanderCard[] {
  return blocked;
}

export function isBlockedCommander(playerId: string): boolean {
  return blocked.some((row) => row.playerId === playerId);
}

export function isFriendCommander(playerId: string): boolean {
  return friends.some((row) => row.playerId === playerId);
}

export function applyFriendsSnapshot(snap: FriendsSnapshot): void {
  friends = snap.friends ?? [];
  incoming = snap.incoming ?? [];
  outgoing = snap.outgoing ?? [];
  blocked = snap.blocked ?? [];
  friendsReady = true;
  blocksReady = true;
}

export function applyBlocked(rows: BlockedCommanderCard[]): void {
  blocked = rows ?? [];
  blocksReady = true;
}

export function resetSocialClientForTests(): void {
  friends = [];
  incoming = [];
  outgoing = [];
  blocked = [];
  friendsReady = false;
  blocksReady = false;
}
