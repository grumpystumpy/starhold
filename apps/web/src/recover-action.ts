import type { PlayerView } from "@starhold/game";
import {
  ApiError,
  COULD_NOT_CONFIRM_MESSAGE,
  fetchState,
  NOT_APPLIED_MESSAGE,
  OVERLOAD_MESSAGE,
} from "./api";
import { schedulePaint, session, setFlash } from "./session";

/** Short pause before one safe resend, after a fresh read proved the order missed. */
export const SAFE_RETRY_BACKOFF_MS = 400;

export type SettleMutationArgs = {
  err: unknown;
  failureFallback: string;
  applied: (view: PlayerView) => boolean;
  successNotice: (view: PlayerView) => string | null;
  /**
   * Repeatable queue orders only (upgrade, research). Called at most once,
   * and only after a fresh state read proved the first POST did not land.
   */
  retrySafe?: () => Promise<PlayerView>;
};

/**
 * A killed Worker may have saved the order. Never resend the POST until a
 * fresh state read proves it did not land. Safe repeatable orders may then
 * retry once. Fleet launches, donations, trades, and claims never retry.
 */
export async function settleMutation(args: SettleMutationArgs): Promise<void> {
  const err = args.err;
  if (err instanceof ApiError && err.status === 400 && session.view) {
    const playerId = session.view.player.id;
    const galaxy = session.galaxyGalaxy ?? session.view.galaxy?.galaxy;
    const system = session.galaxySystem ?? session.view.galaxy?.system;
    try {
      session.view = await fetchState(playerId, galaxy, system, { fresh: true });
    } catch (refreshErr) {
      const detail =
        refreshErr instanceof Error ? refreshErr.message : "unknown error";
      setFlash("error", `${err.message} State refresh failed: ${detail}`);
      schedulePaint();
      return;
    }
    setFlash("error", err.message);
    schedulePaint();
    return;
  }
  if (!(err instanceof ApiError) || !err.retryable || !session.view) {
    setFlash(
      "error",
      err instanceof Error ? err.message : args.failureFallback,
    );
    return;
  }
  setFlash(
    "notice",
    err.kind === "overload" ? err.message : OVERLOAD_MESSAGE,
  );
  schedulePaint();
  const playerId = session.view.player.id;
  const galaxy = session.galaxyGalaxy ?? session.view.galaxy?.galaxy;
  const system = session.galaxySystem ?? session.view.galaxy?.system;

  const tryFetch = () => fetchState(playerId, galaxy, system, { fresh: true });

  let view: PlayerView;
  try {
    view = await tryFetch();
  } catch (checkErr) {
    if (
      checkErr instanceof ApiError &&
      (checkErr.kind === "network" ||
        checkErr.kind === "timeout" ||
        checkErr.kind === "overload")
    ) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      try {
        view = await tryFetch();
      } catch {
        setFlash("error", COULD_NOT_CONFIRM_MESSAGE);
        return;
      }
    } else {
      setFlash("error", COULD_NOT_CONFIRM_MESSAGE);
      return;
    }
  }

  session.view = view;
  if (args.applied(view)) {
    const notice = args.successNotice(view);
    if (notice) setFlash("notice", notice);
    return;
  }

  if (!args.retrySafe) {
    setFlash("error", NOT_APPLIED_MESSAGE);
    return;
  }

  await new Promise((resolve) => setTimeout(resolve, SAFE_RETRY_BACKOFF_MS));
  try {
    const retried = await args.retrySafe();
    session.view = retried;
    const notice = args.successNotice(retried);
    if (notice) setFlash("notice", notice);
    else setFlash("notice", "Order applied.");
    return;
  } catch (retryErr) {
    await settleMutation({
      err: retryErr,
      failureFallback: args.failureFallback,
      applied: args.applied,
      successNotice: args.successNotice,
    });
  }
}
