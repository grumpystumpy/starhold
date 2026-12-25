import type { PlayerView } from "@starhold/game";
import { applyDeletedMessageIds, applyDeletedMessages, deleteCommanderMailRequest, deleteMessageIds, deleteMessages, markEventsRead, postCommanderMail } from "./api";
import { reloadCommanderMail } from "./main-actions-session";
import { openTabDeleteIds, openTabMailDeleteIds, setConfirmDelete } from "./ui/render-messages";
import { clearFlash, schedulePaint, session, setFlash } from "./session";
import { settleMutation } from "./recover-action";

function countCategoryMessages(
  view: PlayerView,
  category: "all" | "combat" | "spy" | "alerts",
): number {
  if (category === "combat") return view.reports.length;
  if (category === "spy") return view.spyReports.length;
  if (category === "alerts") {
    return view.player.eventLog?.filter((e) => !e.readAt).length ?? 0;
  }
  return (
    view.reports.length +
    view.spyReports.length +
    view.expeditionReports.length +
    (view.player.eventLog?.length ?? 0)
  );
}

function deleteNoticeLabel(category: "all" | "combat" | "spy" | "alerts"): string {
  return category === "all"
    ? "All messages deleted."
    : category === "combat"
      ? "Combat messages deleted."
      : category === "spy"
        ? "Spy messages deleted."
        : "Alerts deleted.";
}

/** Delete one inbox category after the player confirms. */
export async function doDeleteMessages(
  category: "all" | "combat" | "spy" | "alerts",
): Promise<void> {
  if (!session.view) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  session.busy = true;
  clearFlash();
  setConfirmDelete(null);
  schedulePaint();
  try {
    await deleteMessages(session.view.player.id, category);
    session.view = applyDeletedMessages(session.view, category);
    setFlash("notice", deleteNoticeLabel(category));
  } catch (err) {
    const beforeCount = countCategoryMessages(session.view, category);
    await settleMutation({
      err,
      failureFallback: "Could not delete messages.",
      applied: (view) =>
        countCategoryMessages(view, category) < beforeCount || beforeCount === 0,
      successNotice: () => deleteNoticeLabel(category),
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

/** Delete the ids on the open tab. Starred rows are already left out of the list. */
export async function doDeleteMessageIds(ids: readonly string[]): Promise<void> {
  if (!session.view) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  const unique = [...new Set(ids)].slice(0, 2000);
  if (unique.length === 0) {
    setConfirmDelete(null);
    schedulePaint();
    return;
  }
  session.busy = true;
  clearFlash();
  setConfirmDelete(null);
  schedulePaint();
  const before = unique.length;
  try {
    await deleteMessageIds(session.view.player.id, unique);
    session.view = applyDeletedMessageIds(session.view, unique);
    setFlash("notice", unique.length === 1 ? "Message deleted." : "Messages deleted.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not delete messages.",
      applied: (view) => {
        const left = new Set([
          ...(view.player.eventLog ?? []).map((entry) => entry.id),
          ...view.reports.map((report) => report.id),
          ...view.spyReports.map((report) => report.id),
          ...view.expeditionReports.map((report) => report.id),
        ]);
        const still = unique.filter((id) => left.has(id)).length;
        return still < before;
      },
      successNotice: () => (unique.length === 1 ? "Message deleted." : "Messages deleted."),
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

/** Delete commander mail rows. Used by Delete all on Mail and Starred. */
export async function doDeleteCommanderMailIds(ids: readonly string[]): Promise<void> {
  if (!session.view || ids.length === 0) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  session.busy = true;
  clearFlash();
  setConfirmDelete(null);
  schedulePaint();
  try {
    for (const id of ids.slice(0, 2000)) {
      await deleteCommanderMailRequest(id);
    }
    await reloadCommanderMail();
    setFlash("notice", ids.length === 1 ? "Mail deleted." : "Mail deleted.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not delete that mail.",
      applied: () => false,
      successNotice: () => "Mail deleted.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

/** Delete every non-spared row on the tab the player confirmed. */
export async function doDeleteOpenTab(viewPlayerId: string): Promise<void> {
  if (!session.view) return;
  const mailIds = openTabMailDeleteIds(viewPlayerId);
  const messageIds = openTabDeleteIds(session.view);
  if (mailIds.length > 0) await doDeleteCommanderMailIds(mailIds);
  if (messageIds.length > 0) await doDeleteMessageIds(messageIds);
  if (mailIds.length === 0 && messageIds.length === 0) {
    setConfirmDelete(null);
    schedulePaint();
  }
}
export async function doMarkEventsRead(ids?: string[]): Promise<void> {
  if (!session.view) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    session.view = await markEventsRead(session.view.player.id, ids);
    setFlash(
      "notice",
      ids && ids.length > 0 ? "Alert marked read." : "Alerts marked read.",
    );
  } catch (err) {
    const noticeLabel =
      ids && ids.length > 0 ? "Alert marked read." : "Alerts marked read.";
    await settleMutation({
      err,
      failureFallback: "Could not mark alerts read.",
      applied: (view) => {
        const events = view.player.eventLog ?? [];
        if (ids && ids.length > 0) {
          return ids.every(
            (id) => events.find((e) => e.id === id)?.readAt != null,
          );
        }
        return !events.some((e) => !e.readAt);
      },
      successNotice: () => noticeLabel,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doSendCommanderMail(to: string, body: string): Promise<void> {
  if (!session.view || session.busy) return;
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    await postCommanderMail(to, body);
    await reloadCommanderMail();
    setFlash("notice", "Mail sent.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Mail failed.",
      applied: () => false,
      successNotice: () => "Mail sent.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doDeleteCommanderMail(mailId: string): Promise<void> {
  if (!session.view || session.busy) return;
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    await deleteCommanderMailRequest(mailId);
    await reloadCommanderMail();
    setFlash("notice", "Mail deleted.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not delete that mail.",
      applied: () => false,
      successNotice: () => "Mail deleted.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}
