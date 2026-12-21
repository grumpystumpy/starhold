import {
  FLEET_SAVE_MIN_LEAD_MS,
  type FleetMission,
  type FleetSaveSuggestion,
  type GalaxyNewsCategory,
  type GalaxyNewsEntry,
  type PlayerView,
  type Resources,
  type RivalLedgerEntry,
} from "@starhold/game";
import { flightProgress, flightTrailKind } from "../fleet-flight";
import { serverNow } from "../server-clock";
import { fmt, fmtCompact, fmtCoords, fmtCoordsLink, fmtEta, remainingSeconds } from "./format";
import { isFleetSaveDismissed } from "./fleet-save-dismiss";
import { escapeAttr, escapeHtml } from "./render-escape";
import { bossDamageCallout, formatBossCountdown } from "./season-boss";


/** Phone mothership banner expanded state. Survives morphs and polls. */
let bossBannerExpanded = false;
try {
  if (typeof sessionStorage !== "undefined") {
    bossBannerExpanded = sessionStorage.getItem("starhold-boss-banner-expanded") === "1";
  }
} catch {
  /* private mode */
}

export function setBossBannerExpanded(expanded: boolean): void {
  bossBannerExpanded = expanded;
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem("starhold-boss-banner-expanded", expanded ? "1" : "0");
    }
  } catch {
    /* ignore */
  }
}

export function isBossBannerExpanded(): boolean {
  return bossBannerExpanded;
}
export interface EventPresentation {
  className: "event-outgoing" | "event-returning" | "event-hostile";
  label: "Outbound" | "Returning" | "Hostile incoming";
}

export type FleetEventGroup = "outbound" | "returning" | "hostile";

export function eventPresentation(
  fleet: FleetMission,
  hostile: boolean,
): EventPresentation {
  if (hostile) return { className: "event-hostile", label: "Hostile incoming" };
  if (fleet.phase === "returning") {
    return { className: "event-returning", label: "Returning" };
  }
  return { className: "event-outgoing", label: "Outbound" };
}

/** Banner groups. Expeditions stay in Outbound or Returning and keep the amber trail. */
export function fleetEventGroup(fleet: FleetMission, hostile: boolean): FleetEventGroup {
  if (hostile) return "hostile";
  if (fleet.phase === "returning") return "returning";
  return "outbound";
}

export function formatEventCountdown(arrivesAt: number, now: number): string {
  return fmtEta(remainingSeconds(arrivesAt, now));
}

const resolvingFleetEvents = new Set<string>();

export function fleetEventDomId(fleetId: string, hostile: boolean): string {
  return `${hostile ? "hostile-" : ""}${fleetId}`;
}

export function fleetEventResolveKey(fleetId: string, arrivesAt: number, hostile: boolean): string {
  return `${fleetEventDomId(fleetId, hostile)}:${arrivesAt}`;
}

/** Overdue rows waiting on the arrival refresh. Cleared when the next state paint drops them. */
export function setResolvingFleetEvents(keys: readonly string[]): void {
  resolvingFleetEvents.clear();
  for (const key of keys) resolvingFleetEvents.add(key);
}

export function isFleetEventResolving(key: string): boolean {
  return resolvingFleetEvents.has(key);
}

export function eventCountdownText(arrivesAt: number, now: number, eventKey: string): string {
  if (now >= arrivesAt && resolvingFleetEvents.has(eventKey)) return "Resolving…";
  return formatEventCountdown(arrivesAt, now);
}

function missionLabel(mission: string): string {
  if (mission === "occupy") return "Occupation";
  return mission
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll("_", " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

function eventRows(view: PlayerView): Array<{ fleet: FleetMission; hostile: boolean }> {
  return [
    ...view.fleets
      .filter((fleet) => fleet.ownerPlayerId === view.player.id)
      .map((fleet) => ({ fleet, hostile: false })),
    ...view.hostileInbound.map((fleet) => ({ fleet, hostile: true })),
  ].sort((a, b) => a.fleet.arrivesAt - b.fleet.arrivesAt);
}

function originCoords(
  view: PlayerView,
  fleet: FleetMission,
  hostile: boolean,
): string {
  const owned = view.ownedPlanets.find((planet) => planet.id === fleet.originPlanetId);
  if (owned) return fmtCoords(owned.coords);
  if (hostile) {
    const player = view.roster.find(
      (entry) => entry.planetId === fleet.originPlanetId,
    );
    if (player) return fmtCoords(player.coords);
  }
  return "—";
}

function fleetSaveFor(
  view: PlayerView,
  fleet: FleetMission,
  hostile: boolean,
  now: number,
): FleetSaveSuggestion | null {
  if (!hostile) return null;
  const suggestion = (view.fleetSave ?? []).find((row) => row.attackId === fleet.id);
  if (!suggestion) return null;
  if (suggestion.arrivesAt - now <= FLEET_SAVE_MIN_LEAD_MS) return null;
  if (isFleetSaveDismissed(suggestion.attackId)) return null;
  return suggestion;
}

function fleetSaveNote(suggestion: FleetSaveSuggestion): string {
  const id = escapeAttr(suggestion.attackId);
  switch (suggestion.mission) {
    case "expedition":
      return `<span class="hint" data-testid="fleet-save-note-${id}">Expedition. Expeditions can meet ambushes.</span>`;
    case "deploy":
      return "";
    default: {
      const unexpected: never = suggestion.mission;
      return unexpected;
    }
  }
}

function fleetSaveControls(suggestion: FleetSaveSuggestion | null): string {
  if (!suggestion) return "";
  const id = escapeAttr(suggestion.attackId);
  return `<span class="event-fleet-save"><button type="button" data-fleet-save="${id}" data-testid="fleet-save-${id}">Send fleet away</button>${fleetSaveNote(suggestion)}<button type="button" class="ghost" data-fleet-save-dismiss="${id}" data-testid="fleet-save-dismiss-${id}" aria-label="Dismiss send fleet away">Dismiss</button></span>`;
}

function renderCoordLink(c: { galaxy: number; system: number; slot: number } | string): string {
  if (typeof c === "string") return escapeHtml(c);
  const formatted = fmtCoords(c);
  return `<a href="/galaxy?galaxy=${c.galaxy}&amp;system=${c.system}" class="coord-link" data-galaxy-coords="${formatted}">${formatted}</a>`;
}

export function formatGalaxyNewsStamp(at: number): string {
  return new Date(at).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function newsCategoryLabel(category: GalaxyNewsCategory): string {
  switch (category) {
    case "battle":
      return "Battle";
    case "boss":
      return "Boss";
    case "moon":
      return "Moon";
    case "war":
      return "War";
    default: {
      const unexpected: never = category;
      return unexpected;
    }
  }
}

function newsRowHtml(entry: GalaxyNewsEntry): string {
  const stamp = formatGalaxyNewsStamp(entry.at);
  return `<li class="galaxy-news-row" data-testid="galaxy-news-row"><span class="chip galaxy-news-badge galaxy-news-badge-${entry.category}" data-testid="galaxy-news-badge">${newsCategoryLabel(entry.category)}</span><span class="galaxy-news-headline">${escapeHtml(entry.headline)}</span><time class="galaxy-news-when" datetime="${escapeAttr(new Date(entry.at).toISOString())}">${escapeHtml(stamp)}</time></li>`;
}

/**
 * Public headlines. Empty when there is nothing to say.
 * Shown from the events strip on Galaxy and Messages only.
 */
export function galaxyNewsFeedHtml(view: PlayerView): string {
  const rows = view.galaxyNews ?? [];
  if (rows.length === 0) return "";
  const latest = rows[0]!;
  const rest = rows.slice(1).map((entry) => newsRowHtml(entry)).join("");
  const list =
    rest.length > 0
      ? `<ul class="galaxy-news-list" data-testid="galaxy-news-list">${rest}</ul>`
      : `<ul class="galaxy-news-list" data-testid="galaxy-news-list"></ul>`;
  return `<section class="galaxy-news" data-testid="galaxy-news" aria-label="Galaxy news"><details class="galaxy-news-details"><summary class="galaxy-news-summary"><span class="galaxy-news-heading">Galaxy news (${fmt(rows.length)})</span>${newsRowHtml(latest)}</summary>${list}</details></section>`;
}

function lootLine(label: string, resources: Resources): string {
  return `${label} ${fmtCompact(resources.metal)} metal, ${fmtCompact(resources.crystal)} crystal, ${fmtCompact(resources.deuterium)} deuterium`;
}

function rivalRowHtml(row: RivalLedgerEntry, busy: boolean): string {
  const id = escapeAttr(row.playerId);
  const coords = `${row.lastCoords.galaxy}:${row.lastCoords.system}:${row.lastCoords.slot}`;
  const revenge = row.theyAttackedLast
    ? `<span class="chip rival-revenge" data-testid="rival-revenge-${id}">Revenge</span>`
    : "";
  const disabled = busy ? " disabled" : "";
  const winLabel = row.wins === 1 ? "win" : "wins";
  const lossLabel = row.losses === 1 ? "loss" : "losses";
  return `<li class="rival-row" data-testid="rival-row-${id}"><div class="rival-main"><strong>${escapeHtml(row.name)}</strong>${revenge}</div><p class="hint" data-testid="rival-tally-${id}">${fmt(row.wins)} ${winLabel} · ${fmt(row.losses)} ${lossLabel} · ${lootLine("Loot taken", row.lootTaken)} · ${lootLine("Loot lost", row.lootLost)} · Last ${escapeHtml(fmtCoords(row.lastCoords))} · ${escapeHtml(formatGalaxyNewsStamp(row.lastAt))}</p><span class="rival-actions"><button type="button" data-testid="rival-spy-${id}" data-rival-mission="espionage" data-rival-coords="${escapeAttr(coords)}"${disabled}>Spy</button><button type="button" data-testid="rival-attack-${id}" data-rival-mission="raid" data-rival-coords="${escapeAttr(coords)}"${disabled}>Attack</button></span></li>`;
}

/** Private head-to-head ledger. Mounted as the Messages Rivals tab. */
export function rivalsLedgerHtml(view: PlayerView, busy = false): string {
  const rows = view.rivals ?? [];
  const body =
    rows.length === 0
      ? `<p class="hint" data-testid="rivals-empty">No rivals yet. A raid against another commander starts the ledger.</p>`
      : `<ul class="rivals-list" data-testid="rivals-list">${rows.map((row) => rivalRowHtml(row, busy)).join("")}</ul>`;
  return `<section class="rivals-ledger" data-testid="rivals-ledger" aria-label="Rivals"><h2>Rivals</h2>${body}</section>`;
}

/** Compact boss status for the fleet-events strip. Empty when no boss is tracked. */
export function pirateBossEventCard(
  view: PlayerView,
  now = view.now,
  options?: { includeRaid?: boolean; busy?: boolean },
): string {
  const boss = view.pirateBoss;
  if (!boss) return "";
  const active = boss.activeUntil != null;
  const until = active ? boss.activeUntil : boss.nextSpawnAt;
  const when =
    until == null
      ? ""
      : active
        ? ` · ends in ${formatBossCountdown(until, now)}`
        : ` · next spawn ${formatBossCountdown(until, now)}`;
  const rank = boss.myRank == null ? "unranked" : `#${fmt(boss.myRank)}`;
  const flavor = boss.flavorTitle ? ` · ${escapeHtml(boss.flavorTitle)}` : "";
  const next =
    active && boss.projectedSpawnAt != null
      ? `<p class="hint" data-testid="pirate-boss-event-next">Next spawn ${formatBossCountdown(boss.projectedSpawnAt, now)}</p>`
      : "";
  const coords = `${boss.coords.galaxy}:${boss.coords.system}:${boss.coords.slot}`;
  const raid =
    options?.includeRaid && active
      ? `<button type="button" data-galaxy-attack-pirates="${coords}" data-galaxy-pirate-base="${escapeAttr(boss.id)}" data-testid="galaxy-raid-boss"${options.busy ? " disabled" : ""}>Raid boss</button>`
      : "";
  const full = `<p><strong>Pirate mothership</strong>${flavor} · ${active ? "Active" : "Cooldown"}${when} · ${fmtCoordsLink(boss.coords)} · ${fmt(boss.hpPct)}% hull</p><p class="hint" data-testid="pirate-boss-event-me">You ${fmtCompact(boss.myDamage)} · ${rank}</p>${next}${bossDamageCallout(view)}${raid}`;
  const summary = `Pirate mothership · ${fmt(boss.hpPct)}% hull${when ? when.replace(" · ", " · ") : ""}`;
  const expanded = isBossBannerExpanded();
  const aria = expanded ? "true" : "false";
  const cls = expanded ? " is-expanded" : "";
  return `<section class="pirate-boss-card${cls}" data-testid="pirate-boss-event-card" aria-label="Seasonal pirate boss">
    <button type="button" class="pirate-boss-toggle" data-testid="pirate-boss-toggle" data-boss-banner-toggle aria-expanded="${aria}" aria-controls="pirate-boss-details">${escapeHtml(summary)} ${expanded ? "▴" : "▾"}</button>
    <div class="pirate-boss-details" id="pirate-boss-details" ${expanded ? "" : "hidden"}>${full}</div>
  </section>`;
}

export function eventsBannerHtml(
  view: PlayerView,
  now = Date.now(),
  page?: string,
  busy = false,
): string {
  // Galaxy keeps this card and puts Raid boss on it. The in-panel banner is
  // not rendered, so an active mothership is one notice. Cooldown has no button.
  // News stays off Overview so the first screen is not a second feed.
  const news =
    page === "galaxy" || page === "messages" ? galaxyNewsFeedHtml(view) : "";
  const includeRaid = page === "galaxy" && view.pirateBoss?.activeUntil != null;
  const card = pirateBossEventCard(view, now, { includeRaid, busy });
  const rows = eventRows(view);
  if (rows.length === 0) return news + card;

  const renderRow = ({ fleet, hostile }: { fleet: FleetMission; hostile: boolean }, isSoonest = false) => {
    const presentation = eventPresentation(fleet, hostile);
    const trail = flightTrailKind({
      hostile,
      mission: fleet.mission,
      phase: fleet.phase,
    });
    const fromStr = originCoords(view, fleet, hostile);
    const toStr = fleet.mission === "jump" ? "—" : fmtCoords(fleet.targetCoords);
    const returning = !hostile && fleet.phase === "returning";

    const originC = view.ownedPlanets.find((planet) => planet.id === fleet.originPlanetId)?.coords ?? (hostile ? view.roster.find((entry) => entry.planetId === fleet.originPlanetId)?.coords : null);
    const targetC = fleet.mission === "jump" ? "—" : fleet.targetCoords;

    const routeFrom = returning ? (targetC === "—" ? "—" : renderCoordLink(targetC)) : (originC ? renderCoordLink(originC) : escapeHtml(fromStr));
    const routeTo = returning ? (originC ? renderCoordLink(originC) : escapeHtml(fromStr)) : (targetC === "—" ? "—" : renderCoordLink(targetC));

    const arrivalDate = new Date(fleet.arrivesAt);
    const arrival = arrivalDate.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
    const progress = Math.round(flightProgress(fleet.departedAt, fleet.arrivesAt, now) * 100);
    const domId = fleetEventDomId(fleet.id, hostile);
    const id = escapeHtml(domId);
    const countdown = eventCountdownText(
      fleet.arrivesAt,
      now,
      fleetEventResolveKey(fleet.id, fleet.arrivesAt, hostile),
    );
    const resolvingAttr = countdown === "Resolving…" ? ' data-event-resolving="1"' : "";
    const testid = isSoonest ? ' data-testid="event-soonest"' : "";
    const tag = isSoonest ? "div" : "li";
    const missionCls = fleet.mission === "occupy" ? " mission-occupy" : "";
    const recall =
      !hostile && fleet.phase === "outbound"
        ? `<button type="button" class="event-recall" data-recall-fleet="${escapeAttr(fleet.id)}" data-testid="recall-fleet">Recall</button>`
        : "";
    const save = fleetSaveControls(fleetSaveFor(view, fleet, hostile, now));
    const clock = `<time class="event-arrival-clock" data-testid="event-arrival-clock" datetime="${escapeAttr(arrivalDate.toISOString())}">${escapeHtml(arrival)}</time>`;
    const bar = `<span class="event-progress" data-event-progress role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}" aria-label="Flight progress" style="--event-progress:${progress}%"><span class="event-progress-fill"></span></span>`;

    return `<${tag} class="event-row ${presentation.className} event-trail-${trail}${missionCls}" data-event-id="${id}" data-event-arrives-at="${fleet.arrivesAt}" data-event-departed-at="${fleet.departedAt}"${testid}><span class="event-kind">${presentation.label}</span><span class="event-route"><span class="${fleet.mission === "occupy" ? "mission-occupy" : ""}">${escapeHtml(missionLabel(fleet.mission))}</span> · ${routeFrom} → ${routeTo}</span><span class="event-arrival">${clock} · <span data-event-countdown${resolvingAttr}>${escapeHtml(countdown)}</span></span>${bar}${recall}${save}</${tag}>`;
  };

  const counts: Record<FleetEventGroup, number> = {
    outbound: 0,
    returning: 0,
    hostile: 0,
  };
  for (const row of rows) counts[fleetEventGroup(row.fleet, row.hostile)] += 1;
  const groupLabels: Array<[FleetEventGroup, string]> = [
    ["outbound", "Outbound"],
    ["returning", "Returning"],
    ["hostile", "Hostile"],
  ];
  const chips = `<span class="events-group-counts" data-testid="events-group-counts">${groupLabels
    .map(
      ([id, label]) =>
        `<span class="events-group-count event-trail-${id}" data-testid="events-group-${id}">${label} ${fmt(counts[id])}</span>`,
    )
    .join("")}</span>`;

  const soonestHtml = renderRow(rows[0]!, true);
  const remainingRows = rows.slice(1);
  const grouped: string[] = [];
  for (const [id, label] of groupLabels) {
    const items = remainingRows.filter((row) => fleetEventGroup(row.fleet, row.hostile) === id);
    if (items.length === 0) continue;
    grouped.push(
      `<li class="events-group-head event-trail-${id}" data-testid="events-group-${id}-list">${label}</li>${items
        .map((row) => renderRow(row, false))
        .join("")}`,
    );
  }
  const remainingHtml = `<ul class="events-dropdown-list" data-testid="events-dropdown-list">${grouped.join("")}</ul>`;

  return news + card + `<section class="events-banner" aria-label="Fleet events" data-testid="events-banner"><details class="events-dropdown" data-testid="events-dropdown"><summary class="events-dropdown-summary" data-testid="events-dropdown-summary"><h2>Fleet events (${rows.length})</h2>${chips}${soonestHtml}</summary>${remainingHtml}</details></section>`;
}

let timer: number | undefined;
let refreshEvents: (() => void) | undefined;
const refreshedArrivals = new Set<string>();

export function startEventsCountdown(
  view: PlayerView,
  onRefresh: () => void,
): void {
  refreshEvents = onRefresh;
  if (eventRows(view).length === 0) {
    stopEventsCountdown();
    return;
  }
  if (timer !== undefined) return;
  timer = window.setInterval(() => {
    const now = serverNow();
    document
      .querySelectorAll<HTMLElement>("[data-event-arrives-at]")
      .forEach((row) => {
        const arrivesAt = Number(row.dataset.eventArrivesAt);
        if (!Number.isFinite(arrivesAt)) return;
        const countdown = row.querySelector<HTMLElement>("[data-event-countdown]");
        const eventKey = `${row.dataset.eventId ?? ""}:${arrivesAt}`;
        if (countdown) {
          const text = eventCountdownText(arrivesAt, now, eventKey);
          countdown.textContent = text;
          if (countdown.dataset) {
            if (text === "Resolving…") countdown.dataset.eventResolving = "1";
            else delete countdown.dataset.eventResolving;
          }
        }
        const progress = row.querySelector<HTMLElement>("[data-event-progress]");
        const departedAt = Number(row.dataset.eventDepartedAt);
        if (progress?.style?.setProperty && Number.isFinite(departedAt)) {
          const pct = Math.round(flightProgress(departedAt, arrivesAt, now) * 100);
          progress.style.setProperty("--event-progress", `${pct}%`);
          progress.setAttribute("aria-valuenow", String(pct));
        }
        if (now < arrivesAt) return;
        const key = `${row.dataset.eventId ?? ""}:${arrivesAt}`;
        if (refreshedArrivals.has(key)) return;
        refreshedArrivals.add(key);
        refreshEvents?.();
      });
  }, 1000);
}

export function stopEventsCountdown(): void {
  if (timer !== undefined) {
    if (typeof window !== "undefined") window.clearInterval(timer);
    timer = undefined;
  }
  refreshEvents = undefined;
  refreshedArrivals.clear();
}

let watchedPlayerId: string | null = null;
const seenFleetIds = new Set<string>();

export function watchFleetLaunches(
  view: PlayerView,
  onRefresh: () => void,
): void {
  if (watchedPlayerId !== view.player.id) {
    watchedPlayerId = view.player.id;
    seenFleetIds.clear();
    for (const fleet of view.fleets) seenFleetIds.add(fleet.id);
    return;
  }
  let launched = false;
  for (const fleet of view.fleets) {
    if (fleet.ownerPlayerId !== view.player.id || seenFleetIds.has(fleet.id)) {
      continue;
    }
    seenFleetIds.add(fleet.id);
    launched = true;
  }
  if (launched) onRefresh();
}
