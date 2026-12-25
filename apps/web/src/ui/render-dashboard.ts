import { isVacationMode, type NextUnlockPage, type PlayerView } from "@starhold/game";
import { session } from "../session";
import type { NavPage } from "./nav";
import type { FleetDraft } from "./render-fleets";
import { lazyHtml } from "./lazy-slots";
import { pageHtml } from "./render-pages";
import { helpPageHtml } from "./render-help";
import { securityPageHtml } from "./render-security";
import { escapeAttr, escapeHtml } from "./render-escape";
import { enrichResourceTitles, shellHtml } from "./render-shell";
import { hrefForPage } from "./router";
import { comingUpTeaserHtml } from "./render-coming-up";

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
        undefined,
        session.agentKeys,
        session.newAgentKey,
        session.agentKeysAvailable,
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

function jumpLabel(page: NextUnlockPage): string {
  switch (page) {
    case "buildings":
      return "Open Buildings";
    case "research":
      return "Open Research";
    case "shipyard":
      return "Open Shipyard";
    default: {
      const exhaustive: never = page;
      return exhaustive;
    }
  }
}

/** Compact milestone carrot. Empty when every curated unlock is already open. */
export function comingNextCardHtml(view: PlayerView): string {
  const unlock = view.nextUnlock;
  if (!unlock) return "";
  const met = unlock.prerequisites.filter((row) => row.met);
  const missing = unlock.prerequisites.filter((row) => !row.met);
  const href = hrefForPage(unlock.targetNavPage, {
    playerId: view.player.id,
    planetId: view.planet.id,
  });
  const metLine = met.length
    ? met
        .map((row) => `${row.label} is met (you have ${row.have})`)
        .join(" · ")
    : "None yet";
  const missingList = missing
    .map(
      (row) =>
        `<li>${escapeHtml(row.label)} — you have ${row.have}</li>`,
    )
    .join("");
  return `<div class="coming-next-card" data-testid="coming-next" data-coming-next-id="${escapeAttr(unlock.id)}">
    <p class="coming-next-kicker">Coming next</p>
    <h3>${escapeHtml(unlock.name)}</h3>
    <p class="hint" data-testid="coming-next-flavor">${escapeHtml(unlock.flavor)}</p>
    <div class="coming-next-track" role="progressbar" aria-valuenow="${unlock.progressPercent}" aria-valuemin="0" aria-valuemax="100" aria-label="${escapeAttr(unlock.name)} progress" data-testid="coming-next-progress">
      <span style="width:${unlock.progressPercent}%"></span>
    </div>
    <p class="hint" data-testid="coming-next-percent">${unlock.progressPercent}%</p>
    <p class="hint" data-testid="coming-next-met">${escapeHtml(metLine)}</p>
    <ul class="coming-next-missing" data-testid="coming-next-missing">${missingList}</ul>
    <a class="coming-next-jump" href="${escapeAttr(href)}" data-nav="${escapeAttr(unlock.targetNavPage)}" data-testid="coming-next-jump">${jumpLabel(unlock.targetNavPage)}</a>
  </div>`;
}

/** Story card while the scripted first expedition is still the latest run. */
export function firstExpeditionOverviewHtml(view: PlayerView): string {
  const card = view.firstExpeditionCard;
  if (!card) return "";
  const href = hrefForPage("messages", {
    playerId: view.player.id,
    planetId: view.planet.id,
  });
  const ships = card.ships
    .map((ship) => `${ship.count}× ${ship.name}`)
    .join(", ");
  const haul = `${card.cargo.metal} metal · ${card.cargo.crystal} crystal · ${card.cargo.deuterium} deuterium`;
  return `<div class="first-expedition-card" data-testid="first-expedition-card">
    <p class="coming-next-kicker">First expedition</p>
    <h3>Derelict cache</h3>
    <p data-testid="first-expedition-summary">${escapeHtml(card.summary)}</p>
    <p class="hint" data-testid="first-expedition-haul">${escapeHtml(haul)}${ships ? ` · ${escapeHtml(ships)}` : ""}</p>
    <a class="coming-next-jump" href="${escapeAttr(href)}" data-nav="messages" data-testid="first-expedition-open">Open the report</a>
  </div>`;
}

/** Non-blocking lift-off banner. CSS removes the motion when reduced motion is set. */
export function firstLaunchBannerHtml(now = Date.now()): string {
  if (now >= session.firstLaunchUntil) return "";
  return `<div class="first-launch-banner" data-testid="first-launch-banner" role="status">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 24" width="64" height="24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M2 16 L26 7 L62 12 L26 17 Z"/><path fill="currentColor" opacity="0.75" d="M26 7 L34 1 L40 7 Z"/></svg>
    <p>First launch. The fleet lifts off.</p>
  </div>`;
}

export function withOverviewCards(html: string, view: PlayerView): string {
  const cards = `${firstExpeditionOverviewHtml(view)}${comingNextCardHtml(view)}${comingUpTeaserHtml(view)}`;
  if (!cards) return html;
  const marker = `<h3 class="subhead">Build queues</h3>`;
  const at = html.indexOf(marker);
  if (at < 0) return html;
  return `${html.slice(0, at)}${cards}${html.slice(at)}`;
}

/** Page column used by the first paint and by later live updates. */
export function livePageColumnHtml(
  view: PlayerView,
  busy: boolean,
  fleetDraft: FleetDraft | null,
  activePage: NavPage,
): string {
  const column = mainColumnHtml(view, busy, fleetDraft, activePage);
  return activePage === "overview" ? withOverviewCards(column, view) : column;
}

export function dashboardHtml(
  view: PlayerView,
  state: { error: string | null; notice: string | null; busy: boolean },
  fleetDraft: FleetDraft | null,
  activePage: NavPage,
): string {
  const main = livePageColumnHtml(view, state.busy, fleetDraft, activePage);
  return `${firstLaunchBannerHtml()}${enrichResourceTitles(view, shellHtml(view, state, activePage, main))}`;
}
