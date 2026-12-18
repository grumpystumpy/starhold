import { isVacationMode, type PlayerView } from "@starhold/game";
import { session } from "../session";
import type { NavPage } from "./nav";
import type { FleetDraft } from "./render-fleets";
import { lazyHtml } from "./lazy-slots";
import { pageHtml } from "./render-pages";
import { helpPageHtml } from "./render-help";
import { securityPageHtml } from "./render-security";
import { enrichResourceTitles, shellHtml } from "./render-shell";

const LOADING_CREDITS = `<section class="panel" data-testid="credits-loading" aria-busy="true"><p>Loading credits…</p></section>`;

export function creditsColumnHtml(): string {
  return lazyHtml(
    "credits",
    () => import("./render-credits-page"),
    (mod) => mod.creditsPageHtml(),
    LOADING_CREDITS,
  );
}

export function mainColumnHtml(
  view: PlayerView,
  busy: boolean,
  fleetDraft: FleetDraft | null,
  activePage: NavPage,
): string {
  const menu = session.accountMenu;
  switch (menu) {
    case "security":
      return securityPageHtml(
        session.security,
        session.recoveryCodes,
        busy,
        isVacationMode(view.player),
      );
    case "credits":
      return creditsColumnHtml();
    case "help":
      return helpPageHtml();
    case null:
      return pageHtml(activePage, view, busy, fleetDraft, {
        directory: session.alliancePageDirectory,
        requestAllianceId: session.allianceRequestId,
      });
    default: {
      const exhaustive: never = menu;
      return exhaustive;
    }
  }
}

export function dashboardHtml(
  view: PlayerView,
  state: { error: string | null; notice: string | null; busy: boolean },
  fleetDraft: FleetDraft | null,
  activePage: NavPage,
): string {
  const main = mainColumnHtml(view, state.busy, fleetDraft, activePage);
  return enrichResourceTitles(view, shellHtml(view, state, activePage, main));
}
