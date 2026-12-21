import type { BlockedCommanderCard, FriendsSnapshot } from "@starhold/game";
import {
  fetchBlocks,
  fetchFriends,
  postCommanderBlock,
  postFriendAction,
  postFriendRequest,
} from "./api";
import { settleMutation } from "./recover-action";
import { clearFlash, schedulePaint, session, setFlash } from "./session";
import {
  applyBlocked,
  applyFriendsSnapshot,
  socialBlocksReady,
} from "./ui/social-client";

let blocksFlight: Promise<void> | null = null;

/** Friends tab only. Not called from the 30s poll. */
export async function loadFriendsList(): Promise<void> {
  try {
    applyFriendsSnapshot(await fetchFriends());
  } catch (err) {
    setFlash("error", err instanceof Error ? err.message : "Could not load friends.");
  }
  schedulePaint();
}

/** Dossier and mail. One fetch, then the in-memory list. Not a poll. */
export function ensureBlockedCommanders(): void {
  if (socialBlocksReady() || blocksFlight) return;
  blocksFlight = fetchBlocks()
    .then((body) => {
      applyBlocked(body.blocked ?? []);
      schedulePaint();
    })
    .catch(() => {
      /* the block button still posts; a failed read must not break the page */
    })
    .finally(() => {
      blocksFlight = null;
    });
}

function rememberFriends(result: FriendsSnapshot | { blocked: BlockedCommanderCard[] }): void {
  if ("friends" in result) applyFriendsSnapshot(result);
  else applyBlocked(result.blocked ?? []);
}

export async function doRequestFriend(name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) {
    setFlash("error", "Commander name required.");
    schedulePaint();
    return;
  }
  if (!session.view || session.busy) return;
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    const snap = await postFriendRequest(trimmed);
    rememberFriends(snap);
    setFlash(
      "notice",
      snap.friends.some((row) => row.name === trimmed) ? "Friend added." : "Friend request sent.",
    );
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Friend request failed.",
      applied: () => false,
      successNotice: () => null,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doAcceptFriend(playerId: string): Promise<void> {
  if (!session.view || session.busy) return;
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    rememberFriends(await postFriendAction("accept", playerId));
    setFlash("notice", "Friend added.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not accept that request.",
      applied: () => false,
      successNotice: () => null,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doDeclineFriend(playerId: string): Promise<void> {
  if (!session.view || session.busy) return;
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    rememberFriends(await postFriendAction("decline", playerId));
    setFlash("notice", "Friend request declined.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not decline that request.",
      applied: () => false,
      successNotice: () => null,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doCancelFriendRequest(playerId: string): Promise<void> {
  if (!session.view || session.busy) return;
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    rememberFriends(await postFriendAction("cancel", playerId));
    setFlash("notice", "Friend request cancelled.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not cancel that request.",
      applied: () => false,
      successNotice: () => null,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doRemoveFriend(playerId: string): Promise<void> {
  if (!session.view || session.busy) return;
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    rememberFriends(await postFriendAction("remove", playerId));
    setFlash("notice", "Friend removed.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not remove that friend.",
      applied: () => false,
      successNotice: () => null,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doSetCommanderBlock(playerId: string, blocked: boolean): Promise<void> {
  if (!session.view || session.busy) return;
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    const body = await postCommanderBlock({ playerId, blocked });
    applyBlocked(body.blocked ?? []);
    setFlash("notice", blocked ? "Mail blocked." : "Mail unblocked.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not update that block.",
      applied: () => false,
      successNotice: () => null,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}
