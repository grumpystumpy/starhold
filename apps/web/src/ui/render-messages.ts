import {
  BUILDING_ORDER,
  BUILDINGS,
  DEFENSE_ORDER,
  DEFENSES,
  moonChanceLabel,
  RESEARCH,
  RESEARCH_ORDER,
  SHIP_ORDER,
  SHIPS,
  type CombatReport,
  type EspionageReport,
  type EventLogEntry,
  type PlayerView,
} from "@starhold/game";
import type { FriendActivity } from "@starhold/game";
import { fmt, fmtCompact, fmtCoords, fmtCoordsLink } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";
import { MESSAGE_ICONS } from "./assets";
import {
  MESSAGE_SECTIONS,
  SECTION_SUBS,
  firstSub,
  idsForDeleteAll,
  isMessageSub,
  pageCount,
  pageSlice,
  placementForKind,
  readStars,
  reportTabTestId,
  sectionForSub,
  sectionLabel,
  subLabel,
  toggleStar,
  unreadTestId,
  type MessageSection,
  type MessageSub,
} from "./message-board";
import {
  friendCards,
  incomingFriendRequests,
  isBlockedCommander,
  outgoingFriendRequests,
  socialFriendsReady,
} from "./social-client";
import { battleReplayRound, combatBattleExtrasHtml } from "./render-fleets-panels";
import {
  battleBoxesHtml,
  battleFooterHtml,
  battlePanelsHtml,
  combatPlaceHtml,
  combatRowButtonsHtml,
  combatRowHtml,
} from "./combat-report-battle";
import { rivalsLedgerHtml } from "./render-events";
import { expeditionSummaryHtml } from "./expedition-summary";

export type OpenReportState = {
  kind: "combat" | "spy" | "expedition";
  id: string;
} | null;

let openReport: OpenReportState = null;
let compareSpyId: string | null = null;

export function toggleCompareSpy(id: string): void {
  compareSpyId = compareSpyId === id ? null : id;
}

export function setCompareSpy(id: string | null): void {
  compareSpyId = id;
}

export function currentCompareSpy(): string | null {
  return compareSpyId;
}

export function openReportWindow(
  kind: "combat" | "spy" | "expedition",
  id: string,
): void {
  openReport = { kind, id };
}

export function closeReportWindow(): void {
  openReport = null;
}

export function currentOpenReport(): OpenReportState {
  return openReport;
}

export type InboxKind =
  | "combat"
  | "spy"
  | "expedition"
  | "buildComplete"
  | "fleetReturn"
  | "raidAlert"
  | "miniNearby"
  | "warEnded"
  | "delivery";

export type InboxFilter = "all" | "combat" | "spy" | "alerts";

const INBOX_FILTERS: readonly InboxFilter[] = [
  "all",
  "combat",
  "spy",
  "alerts",
];

export function isInboxFilter(value: string | null): value is InboxFilter {
  return value != null && (INBOX_FILTERS as readonly string[]).includes(value);
}

export interface InboxItem {
  kind: InboxKind;
  id: string;
  at: number;
  title: string;
  body: string;
  unread: boolean;
  href?: string;
}

let inboxFilter: InboxFilter = "all";
let confirmDelete: string | null = null;
export type MessagesTab = "inbox" | "mail" | "rivals" | "friends";

let messagesTab: MessagesTab = "inbox";
let mailReplyTo = "";
let messageSection: MessageSection = "fleet";
let messageSub: MessageSub = "spy";
let messagePage = 1;

export type ReportCategory = "espionage" | "combat" | "expeditions" | "transport" | "all";

export type ReportSortKey = "target" | "age" | "loot" | "coords";

const REPORT_CATEGORIES: readonly ReportCategory[] = [
  "espionage",
  "combat",
  "expeditions",
  "transport",
  "all",
];

const REPORT_SORT_KEYS: readonly ReportSortKey[] = ["target", "age", "loot", "coords"];

let reportCategory: ReportCategory = "all";
let reportSortKey: ReportSortKey = "age";
let reportSortDir: "asc" | "desc" = "desc";

export function isReportCategory(value: string | null): value is ReportCategory {
  return value != null && (REPORT_CATEGORIES as readonly string[]).includes(value);
}

export function isReportSortKey(value: string | null): value is ReportSortKey {
  return value != null && (REPORT_SORT_KEYS as readonly string[]).includes(value);
}

export function setConfirmDelete(next: string | null): void {
  confirmDelete = next;
}

export function currentConfirmDelete(): string | null {
  return confirmDelete;
}

export function currentMessageSection(): MessageSection {
  return messageSection;
}

export function currentMessageSub(): MessageSub {
  return messageSub;
}

export function currentMessagePage(): number {
  return messagePage;
}

export function setMessagePage(next: number): void {
  messagePage = Number.isFinite(next) ? Math.max(1, Math.floor(next)) : 1;
}

export function setMessageSection(next: MessageSection): void {
  messageSection = next;
  messagePage = 1;
  confirmDelete = null;
  const sub = firstSub(next);
  if (sub) messageSub = sub;
  syncLegacyTabs();
}

export function selectMessageSub(next: MessageSub): void {
  messageSub = next;
  messageSection = sectionForSub(next);
  messagePage = 1;
  confirmDelete = null;
  syncLegacyTabs();
}

function syncLegacyTabs(): void {
  if (messageSub === "mail") messagesTab = "mail";
  else if (messageSub === "rivals") messagesTab = "rivals";
  else if (messageSub === "friends") messagesTab = "friends";
  else messagesTab = "inbox";
  if (messageSub === "combat") {
    inboxFilter = "combat";
    reportCategory = "combat";
  } else if (messageSub === "spy") {
    inboxFilter = "spy";
    reportCategory = "espionage";
  } else if (messageSub === "alerts") {
    inboxFilter = "alerts";
  } else if (messageSub === "expeditions") {
    reportCategory = "expeditions";
    inboxFilter = "all";
  } else if (messageSub === "transport") {
    reportCategory = "transport";
    inboxFilter = "all";
  }
}

export function setReportCategory(next: ReportCategory): void {
  reportCategory = next;
  if (next === "espionage") selectMessageSub("spy");
  else if (next === "combat") selectMessageSub("combat");
  else if (next === "expeditions") selectMessageSub("expeditions");
  else if (next === "transport") selectMessageSub("transport");
  else selectMessageSub("spy");
}

export function currentReportCategory(): ReportCategory {
  return reportCategory;
}

export function setReportSort(key: ReportSortKey, dir: "asc" | "desc"): void {
  reportSortKey = key;
  reportSortDir = dir;
}

export function toggleReportSort(key: ReportSortKey): void {
  if (reportSortKey === key) {
    reportSortDir = reportSortDir === "asc" ? "desc" : "asc";
    return;
  }
  reportSortKey = key;
  reportSortDir = key === "age" ? "desc" : "asc";
}

export function currentReportSort(): { key: ReportSortKey; dir: "asc" | "desc" } {
  return { key: reportSortKey, dir: reportSortDir };
}

export interface CommanderMailView {
  id: string;
  fromPlayerId?: string;
  fromName: string;
  body: string;
  createdAt: number;
}

let commanderMailRows: CommanderMailView[] = [];

export function setInboxFilter(next: InboxFilter): void {
  inboxFilter = next;
  if (next === "combat") selectMessageSub("combat");
  else if (next === "spy") selectMessageSub("spy");
  else if (next === "alerts") selectMessageSub("alerts");
  else selectMessageSub("spy");
}

export function currentInboxFilter(): InboxFilter {
  return inboxFilter;
}

export function setMessagesTab(next: MessagesTab): void {
  messagesTab = next;
  if (next === "mail") selectMessageSub("mail");
  else if (next === "rivals") selectMessageSub("rivals");
  else if (next === "friends") selectMessageSub("friends");
  else selectMessageSub("spy");
}

export function currentMessagesTab(): MessagesTab {
  return messagesTab;
}

export function setMailReplyTo(name: string): void {
  mailReplyTo = name;
  messagesTab = "mail";
}
/** Collect unique commander names already known to the client (no new requests). */
export function collectCommanderNames(view: PlayerView, ownName: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (name: string | null | undefined) => {
    const n = (name ?? "").trim();
    if (!n || n.toLowerCase() === ownName.toLowerCase()) return;
    const key = n.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(n);
  };
  for (const p of view.roster ?? []) add(p.name);
  for (const h of view.highscores ?? []) add(h.name);
  for (const slot of view.galaxy?.slots ?? []) add(slot.playerName);
  for (const row of commanderMailRows) add(row.fromName);
  for (const report of view.spyReports ?? []) add(report.targetName);
  return out.slice(0, 64);
}

/** Match suggestions: prefix first, then substring, case-insensitive, max 8. */
export function matchCommanderSuggestions(query: string, names: string[]): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const prefix: string[] = [];
  const substr: string[] = [];
  for (const name of names) {
    const lower = name.toLowerCase();
    if (lower.startsWith(q)) prefix.push(name);
    else if (lower.includes(q)) substr.push(name);
    if (prefix.length + substr.length >= 8) break;
  }
  return [...prefix, ...substr].slice(0, 8);
}


export function setCommanderMail(rows: CommanderMailView[]): void {
  commanderMailRows = rows;
}

export function commanderMailRowsForView(): CommanderMailView[] {
  return commanderMailRows;
}

function fmtWhen(at: number): string {
  if (!Number.isFinite(at) || at <= 0) return "—";
  try {
    return new Date(at).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function kindLabel(kind: InboxKind): string {
  switch (kind) {
    case "combat":
      return "Combat";
    case "spy":
      return "Spy";
    case "expedition":
      return "Expedition";
    case "buildComplete":
      return "Build";
    case "fleetReturn":
      return "Fleet";
    case "raidAlert":
      return "Raid";
    case "miniNearby":
      return "Mini";
    case "warEnded":
      return "War";
    case "delivery":
      return "Delivery";
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

export function categoryLabel(bucket: "combat" | "spy" | "alerts"): string {
  switch (bucket) {
    case "combat":
      return "Combat";
    case "spy":
      return "Spy";
    case "alerts":
      return "Alerts";
    default: {
      const _exhaustive: never = bucket;
      return _exhaustive;
    }
  }
}

function messageBadgesHtml(kind: InboxKind): string {
  const bucket = inboxBucket(kind);
  const category = categoryLabel(bucket);
  const specific = kindLabel(kind);
  const categoryBadge = `<span class="message-category message-category-${escapeAttr(bucket)}" data-testid="message-category">${escapeHtml(category)}</span>`;
  if (category.toLowerCase() === specific.toLowerCase()) return categoryBadge;
  return `${categoryBadge}<span class="message-kind" data-testid="message-kind">${escapeHtml(specific)}</span>`;
}

export function inboxBucket(kind: InboxKind): "combat" | "spy" | "alerts" {
  switch (kind) {
    case "combat":
    case "expedition":
      return "combat";
    case "spy":
      return "spy";
    case "buildComplete":
    case "fleetReturn":
    case "raidAlert":
    case "miniNearby":
    case "warEnded":
    case "delivery":
      return "alerts";
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

function namedLevels(
  order: readonly string[],
  names: { [id: string]: { name: string } | undefined },
  levels: object | null | undefined,
): string {
  if (!levels) return "";
  const bag = levels as Record<string, number | undefined>;
  const parts = order
    .filter((id) => (bag[id] ?? 0) > 0 && names[id])
    .map((id) => `${names[id]!.name} L${fmt(bag[id] ?? 0)}`);
  return parts.join(", ");
}

function resourceNames(
  resources: { metal?: number; crystal?: number; deuterium?: number } | null | undefined,
): string {
  if (!resources) return "";
  const parts: string[] = [];
  if ((resources.metal ?? 0) > 0) parts.push(`${fmt(resources.metal ?? 0)} metal`);
  if ((resources.crystal ?? 0) > 0) parts.push(`${fmt(resources.crystal ?? 0)} crystal`);
  if ((resources.deuterium ?? 0) > 0) parts.push(`${fmt(resources.deuterium ?? 0)} deuterium`);
  return parts.join(", ");
}

function combatMailBody(report: CombatReport): string {
  const bits = [report.summary];
  const debris = resourceNames(report.debrisCreated);
  if (debris) bits.push(`Debris: ${debris} · ${moonChanceLabel(report.debrisCreated)}`);
  const destroyed = namedCounts(DEFENSE_ORDER, DEFENSES, report.defensesDestroyed);
  if (destroyed) {
    const rebuilt = namedCounts(DEFENSE_ORDER, DEFENSES, report.defensesRebuilt) || "none";
    const lost =
      namedCounts(DEFENSE_ORDER, DEFENSES, report.defensesPermanentlyLost) || "none";
    bits.push(
      `Defenses destroyed: ${destroyed}. Rebuilt: ${rebuilt}. Permanently lost: ${lost}.`,
    );
  }
  return bits.join(" ");
}

function namedCounts(
  order: readonly string[],
  names: { [id: string]: { name: string } | undefined },
  counts: object | null | undefined,
): string {
  if (!counts) return "";
  const bag = counts as Record<string, number | undefined>;
  const parts = order
    .filter((id) => (bag[id] ?? 0) > 0 && names[id])
    .map((id) => `${fmt(bag[id] ?? 0)}× ${names[id]!.name}`);
  return parts.join(", ");
}

function shipTotalsTable(
  side: "Attacker" | "Defender",
  before: CombatReport["attackerBefore"] | undefined,
  after: CombatReport["attackerAfter"] | undefined,
): string {
  const rows = SHIP_ORDER.filter((id) => (before?.[id] ?? 0) > 0)
    .map(
      (id) =>
        `<tr><th scope="row">${escapeHtml(SHIPS[id].name)}</th><td>${fmt(before?.[id] ?? 0)}</td><td>${fmt(after?.[id] ?? 0)}</td><td>${fmt(Math.max(0, (before?.[id] ?? 0) - (after?.[id] ?? 0)))}</td></tr>`,
    )
    .join("");
  return `<div class="battle-ship-totals" data-testid="battle-ship-totals-${side.toLowerCase()}"><h4>${side} ships</h4>${
    rows
      ? `<table class="report-composition-table"><thead><tr><th>Ship</th><th>Before</th><th>After</th><th>Lost</th></tr></thead><tbody>${rows}</tbody></table>`
      : `<p class="meta">None</p>`
  }</div>`;
}

function shipCount(ships: CombatReport["attackerBefore"] | undefined): number {
  let total = 0;
  for (const id of SHIP_ORDER) total += ships?.[id] ?? 0;
  return total;
}

function fullResourceLine(
  resources: { metal?: number; crystal?: number; deuterium?: number } | null | undefined,
): string {
  return `${fmt(resources?.metal ?? 0)} metal, ${fmt(resources?.crystal ?? 0)} crystal, ${fmt(resources?.deuterium ?? 0)} deuterium`;
}

function combatSideHtml(
  side: "Attacker" | "Defender",
  report: CombatReport,
  selfId: string,
  loss: ReturnType<typeof combatLossSummary>,
): string {
  const attacking = side === "Attacker";
  const before = attacking ? report.attackerBefore : report.defenderBefore;
  const after = attacking ? report.attackerAfter : report.defenderAfter;
  const shipsLost = attacking ? loss.attackerShipsLost : loss.defenderShipsLost;
  const pointsLost = attacking ? loss.attackerPointsLost : loss.defenderPointsLost;
  const playerId = attacking ? report.attackerPlayerId : report.defenderPlayerId;
  const you = playerId === selfId;
  return `<section class="combat-side" data-testid="combat-side-${side.toLowerCase()}"${you ? ' data-viewer="self"' : ""}><h4>${side}${you ? ' <span class="combat-you">You</span>' : ""}</h4><p class="meta">Ships before: ${fmt(shipCount(before))}</p><p class="meta">Survivors: ${fmt(shipCount(after))}</p><p class="meta">Total ships lost: ${fmt(shipsLost)}</p><p class="meta">Points lost: ${fmtCompact(pointsLost)}</p></section>`;
}

/** Losses, survivors, loot, and debris from the report's own counts. */
export function combatReadoutHtml(report: CombatReport, selfId: string): string {
  const loss = combatLossSummary(report);
  return `<div class="combat-side-compare" data-testid="combat-side-compare">${combatSideHtml("Attacker", report, selfId, loss)}${combatSideHtml("Defender", report, selfId, loss)}</div><div class="combat-spoils" data-testid="combat-spoils"><section class="combat-loot" data-testid="combat-loot"><h4>Loot</h4><p>${fullResourceLine(report.loot)}</p></section><section class="combat-debris" data-testid="combat-debris"><h4>Debris</h4><p>${fullResourceLine(report.debrisCreated)}</p><p class="meta" data-testid="combat-moon-chance">${escapeHtml(moonChanceLabel(report.debrisCreated))}</p></section></div>`;
}

export function combatLossSummary(report: CombatReport): {
  attackerShipsLost: number;
  defenderShipsLost: number;
  attackerPointsLost: number;
  defenderPointsLost: number;
} {
  let attackerShipsLost = 0;
  let attackerCost = 0;
  for (const id of SHIP_ORDER) {
    const lost = Math.max(0, (report.attackerBefore?.[id] ?? 0) - (report.attackerAfter?.[id] ?? 0));
    attackerShipsLost += lost;
    const shipCost = SHIPS[id].cost.metal + SHIPS[id].cost.crystal + SHIPS[id].cost.deuterium;
    attackerCost += lost * shipCost;
  }

  let defenderShipsLost = 0;
  let defenderCost = 0;
  for (const id of SHIP_ORDER) {
    const lost = Math.max(0, (report.defenderBefore?.[id] ?? 0) - (report.defenderAfter?.[id] ?? 0));
    defenderShipsLost += lost;
    const shipCost = SHIPS[id].cost.metal + SHIPS[id].cost.crystal + SHIPS[id].cost.deuterium;
    defenderCost += lost * shipCost;
  }

  for (const id of DEFENSE_ORDER) {
    const defLost = report.defensesPermanentlyLost?.[id] ?? Math.max(0, (report.defensesBefore?.[id] ?? 0) - (report.defensesAfter?.[id] ?? 0));
    const defCost = DEFENSES[id].cost.metal + DEFENSES[id].cost.crystal + DEFENSES[id].cost.deuterium;
    defenderCost += defLost * defCost;
  }

  return {
    attackerShipsLost,
    defenderShipsLost,
    attackerPointsLost: Math.floor(attackerCost / 1000),
    defenderPointsLost: Math.floor(defenderCost / 1000),
  };
}

export function viewerResult(
  report: CombatReport,
  selfId: string,
): "victory" | "defeat" | "draw" {
  if (report.outcome === "draw") return "draw";
  const won =
    (report.outcome === "attacker_win" && report.attackerPlayerId === selfId) ||
    (report.outcome === "defender_win" && report.defenderPlayerId === selfId);
  return won ? "victory" : "defeat";
}

function resultPresentation(
  res: "victory" | "defeat" | "draw",
): { label: "Win" | "Lose" | "Draw"; className: string; resultAttr: string } {
  if (res === "victory") {
    return { label: "Win", className: "combat-report-win", resultAttr: "win" };
  }
  if (res === "defeat") {
    return { label: "Lose", className: "combat-report-loss", resultAttr: "loss" };
  }
  return { label: "Draw", className: "combat-report-draw", resultAttr: "draw" };
}

function ownsReportCoords(view: PlayerView, coords: EspionageReport["targetCoords"]): boolean {
  return (view.ownedPlanets ?? []).some(
    (body) =>
      body.coords.galaxy === coords.galaxy &&
      body.coords.system === coords.system &&
      body.coords.slot === coords.slot,
  );
}

/** Attack prefills a raid. Spy again prefills probes. Galaxy reuses the coord link. */
export function spyReportActionsHtml(
  report: EspionageReport,
  view: PlayerView,
  busy = false,
): string {
  const own = ownsReportCoords(view, report.targetCoords);
  const attack = own
    ? ""
    : `<button type="button" data-spy-attack="${escapeAttr(report.id)}" data-testid="spy-attack-${escapeAttr(report.id)}" ${busy ? "disabled" : ""}>Attack</button>`;
  const message = `<button type="button" data-spy-message="${escapeAttr(report.id)}" data-testid="spy-message-${escapeAttr(report.id)}" ${busy ? "disabled" : ""}>Message</button>`;
  const simulate = `<button type="button" data-spy-simulate="${escapeAttr(report.id)}" data-testid="spy-simulate-${escapeAttr(report.id)}" ${busy ? "disabled" : ""}>Simulate</button>`;
  return `<div class="spy-actions" data-testid="spy-actions-${escapeAttr(report.id)}">${attack}${simulate}<button type="button" data-spy-again="${escapeAttr(report.id)}" data-testid="spy-again-${escapeAttr(report.id)}" ${busy ? "disabled" : ""}>Spy again</button>${message}<span class="spy-galaxy">View in Galaxy ${fmtCoordsLink(report.targetCoords)}</span></div>`;
}

function renderReportSubwindow(view: PlayerView, busy = false): string {
  if (!openReport) return "";

  const { kind, id } = openReport;

  if (kind === "combat") {
    const report = (view.reports ?? []).find((r) => r.id === id);
    if (!report) return "";

    const res = viewerResult(report, view.player.id);
    const pres = resultPresentation(res);

    const atkCoords = report.originCoords
      ? `<a href="/galaxy?galaxy=${report.originCoords.galaxy}&amp;system=${report.originCoords.system}" class="coord-link" data-galaxy-coords="${fmtCoords(report.originCoords)}">${fmtCoords(report.originCoords)}</a>`
      : "";
    const defCoords = `<a href="/galaxy?galaxy=${report.targetCoords.galaxy}&amp;system=${report.targetCoords.system}" class="coord-link" data-galaxy-coords="${fmtCoords(report.targetCoords)}">${fmtCoords(report.targetCoords)}</a>`;

    let defenseSummaryHtml = "";
    if (report.defensesDestroyed) {
      const destroyed = namedCounts(DEFENSE_ORDER, DEFENSES, report.defensesDestroyed) || "None";
      const rebuilt = namedCounts(DEFENSE_ORDER, DEFENSES, report.defensesRebuilt) || "None";
      const lost = namedCounts(DEFENSE_ORDER, DEFENSES, report.defensesPermanentlyLost) || "None";
      defenseSummaryHtml = `<p class="meta">Defenses destroyed: ${destroyed}</p>
      <p class="meta">Defenses rebuilt: ${rebuilt}</p>
      <p class="meta">Defenses permanently lost: ${lost}</p>`;
    }

    return `
      <div class="report-subwindow-backdrop">
        <div class="report-subwindow ${pres.className}" data-combat-result="${pres.resultAttr}" data-testid="report-subwindow">
          <div class="report-subwindow-header">
            <h3 class="report-subwindow-title">Combat Report — ${escapeHtml(report.attackerName)} ${atkCoords ? `(${atkCoords})` : ""} vs ${escapeHtml(report.defenderName)} (${defCoords})</h3>
            <button type="button" class="report-subwindow-close ghost" data-close-report data-testid="close-report-window" aria-label="Close">✕</button>
          </div>
          <div class="report-section">
            ${combatPlaceHtml(report, "battle-place")}
            <p class="meta"><strong>Result:</strong> ${pres.label} (${escapeHtml(report.outcome.replace("_", " "))})</p>
            ${battleBoxesHtml(report)}
            ${combatReadoutHtml(report, view.player.id)}
            ${battlePanelsHtml(report)}
            <div class="battle-report-actions">
              <button type="button" data-watch-replay="${escapeAttr(report.id)}" data-testid="watch-replay-${escapeAttr(report.id)}">Watch Replay</button>
            </div>
          </div>
          <div class="report-section">
            <h4>Ships</h4>
            ${shipTotalsTable("Attacker", report.attackerBefore, report.attackerAfter)}
            ${shipTotalsTable("Defender", report.defenderBefore, report.defenderAfter)}
            ${defenseSummaryHtml}
            ${report.summary ? `<p class="meta"><strong>Summary:</strong> ${escapeHtml(report.summary)}</p>` : ""}
            ${combatBattleExtrasHtml(report)}
            ${battleFooterHtml(report, pres.label)}
          </div>
        </div>
      </div>`;
  }

  if (kind === "spy") {
    const report = (view.spyReports ?? []).find((r) => r.id === id);
    if (!report) return "";

    const resources = resourceNames(report.resources) || "None detected";
    const ships = namedCounts(SHIP_ORDER, SHIPS, report.ships) || "None detected";
    const defenses = namedCounts(DEFENSE_ORDER, DEFENSES, report.defenses) || "None detected";
    const buildings = namedLevels(BUILDING_ORDER, BUILDINGS, report.buildings) || "None detected";
    const research = namedLevels(RESEARCH_ORDER, RESEARCH, report.research) || "None detected";

    return `
      <div class="report-subwindow-backdrop">
        <div class="report-subwindow" data-testid="report-subwindow">
          <div class="report-subwindow-header">
            <h3 class="report-subwindow-title">Espionage Report — ${escapeHtml(report.targetName)} (${fmtCoords(report.targetCoords)})</h3>
            <button type="button" class="report-subwindow-close ghost" data-close-report data-testid="close-report-window" aria-label="Close">✕</button>
          </div>
          <div class="report-section">
            <p class="meta"><strong>Target:</strong> ${escapeHtml(report.targetName)} (${fmtCoords(report.targetCoords)})</p>
            ${spyReportActionsHtml(report, view, busy)}
            <p class="meta"><strong>Detail Level:</strong> Spy L${fmt(report.detail)}</p>
            <p class="meta"><strong>Summary:</strong> ${escapeHtml(report.summary)}</p>
          </div>
          <div class="report-section">
            <h4>Scanned Details</h4>
            <p class="meta"><strong>Resources:</strong> ${resources}</p>
            <p class="meta"><strong>Ships:</strong> ${ships}</p>
            <p class="meta"><strong>Defenses:</strong> ${defenses}</p>
            <p class="meta"><strong>Buildings:</strong> ${buildings}</p>
            <p class="meta"><strong>Research:</strong> ${research}</p>
            ${
              previousSpyReport(view.spyReports ?? [], report.id)
                ? spyCompareButton(report.id, "window")
                : ""
            }
            ${spyComparePanel(view.spyReports ?? [], report.id, "window")}
          </div>
        </div>
      </div>`;
  }

  if (kind === "expedition") {
    const report = (view.expeditionReports ?? []).find((r) => r.id === id);
    if (!report) return "";

    const cargo = resourceNames(report.cargoGained) || "None";
    const ships = namedCounts(SHIP_ORDER, SHIPS, report.shipsDelta) || "None";
    const starshards = (report.starshardsGained ?? 0) > 0 ? `+${fmt(report.starshardsGained!)} ✦` : "None";
    const debris = resourceNames(report.debrisCreated) || "None";

    return `
      <div class="report-subwindow-backdrop">
        <div class="report-subwindow" data-testid="report-subwindow">
          <div class="report-subwindow-header">
            <h3 class="report-subwindow-title">Expedition Report — ${fmtCoords(report.targetCoords)}</h3>
            <button type="button" class="report-subwindow-close ghost" data-close-report data-testid="close-report-window" aria-label="Close">✕</button>
          </div>
          <div class="report-section">
            ${
              report.firstLaunch
                ? `<div class="first-expedition-story" data-testid="first-expedition-report"><p class="coming-next-kicker">Derelict cache</p><p>${escapeHtml(report.summary)}</p></div>`
                : ""
            }
            <p class="meta"><strong>Coordinates:</strong> ${fmtCoords(report.targetCoords)}</p>
            <p class="meta"><strong>Outcome Kind:</strong> ${escapeHtml(report.kind)}</p>
            <p class="meta"><strong>Summary:</strong> ${escapeHtml(report.summary)}</p>
          </div>
          <div class="report-section">
            <h4>Findings</h4>
            <p class="meta"><strong>Cargo Gained:</strong> ${cargo}</p>
            <p class="meta"><strong>Ships Gained/Lost:</strong> ${ships}</p>
            <p class="meta"><strong>Starshards Gained:</strong> ${starshards}</p>
            <p class="meta"><strong>Ambush Debris Created:</strong> ${debris}</p>
          </div>
        </div>
      </div>`;
  }

  return "";
}

/** Full espionage layers, using display names. Closed until the player opens it. */
export function spyReportDetailsHtml(report: EspionageReport): string {
  const lines: string[] = [];
  if (report.summary) lines.push(report.summary);
  if (report.resources) {
    lines.push(
      `Metal ${fmt(report.resources.metal)} · Crystal ${fmt(report.resources.crystal)} · Deut ${fmt(report.resources.deuterium)}`,
    );
  }
  const ships = namedCounts(SHIP_ORDER, SHIPS, report.ships);
  if (ships) lines.push(`Ships: ${ships}`);
  const defenses = namedCounts(DEFENSE_ORDER, DEFENSES, report.defenses);
  if (defenses) lines.push(`Defenses: ${defenses}`);
  const buildings = namedLevels(BUILDING_ORDER, BUILDINGS, report.buildings);
  if (buildings) lines.push(`Buildings: ${buildings}`);
  const research = namedLevels(RESEARCH_ORDER, RESEARCH, report.research);
  if (research) lines.push(`Research: ${research}`);
  const body =
    lines.length > 0
      ? lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("")
      : `<p>No further detail in this scan.</p>`;
  return `<details class="message-detail" data-testid="spy-detail-${escapeAttr(report.id)}"><summary>Full report</summary>${body}</details>`;
}

export type SpyCompareSectionId =
  | "resources"
  | "fleet"
  | "defense"
  | "buildings"
  | "research";

export type SpyCompareTone = "up" | "down" | "same" | "unknown";

export interface SpyCompareRow {
  key: string;
  label: string;
  previous: string;
  current: string;
  change: string;
  tone: SpyCompareTone;
  /** Current minus previous when both scans include the row. */
  delta: number | null;
}

export interface SpyCompareSection {
  id: SpyCompareSectionId;
  title: string;
  rows: SpyCompareRow[];
}

function sameTargetCoords(
  a: EspionageReport["targetCoords"],
  b: EspionageReport["targetCoords"],
): boolean {
  return a.galaxy === b.galaxy && a.system === b.system && a.slot === b.slot;
}

/** Newest first, then id, matching the inbox order. */
function newestSpyFirst(a: EspionageReport, b: EspionageReport): number {
  return b.at - a.at || a.id.localeCompare(b.id);
}

/**
 * The scan immediately before `currentId` on the same coordinates.
 * Reports on any other target are ignored.
 */
export function previousSpyReport(
  reports: readonly EspionageReport[] | null | undefined,
  currentId: string,
): EspionageReport | null {
  const list = reports ?? [];
  const current = list.find((report) => report.id === currentId);
  if (!current) return null;
  const same = list
    .filter((report) => sameTargetCoords(report.targetCoords, current.targetCoords))
    .sort(newestSpyFirst);
  const index = same.findIndex((report) => report.id === current.id);
  if (index < 0 || index + 1 >= same.length) return null;
  return same[index + 1] ?? null;
}

function toneForDelta(delta: number): SpyCompareTone {
  if (delta > 0) return "up";
  if (delta < 0) return "down";
  return "same";
}

function changeText(delta: number): string {
  if (delta > 0) return `+${fmt(delta)}`;
  return fmt(delta);
}

function compareRows(
  order: readonly { key: string; label: string }[],
  previous: object | null,
  current: object | null,
  includeZeros: boolean,
): SpyCompareRow[] | null {
  if (previous == null && current == null) return null;
  const prevBag = previous as Record<string, number | undefined> | null;
  const curBag = current as Record<string, number | undefined> | null;
  const keys = includeZeros
    ? order
    : order.filter(
        (row) => (prevBag?.[row.key] ?? 0) > 0 || (curBag?.[row.key] ?? 0) > 0,
      );
  if (keys.length === 0) {
    const both = prevBag != null && curBag != null;
    return [
      {
        key: "none",
        label: "None",
        previous: prevBag == null ? "—" : "0",
        current: curBag == null ? "—" : "0",
        change: both ? "0" : "not scanned",
        tone: both ? "same" : "unknown",
        delta: both ? 0 : null,
      },
    ];
  }
  return keys.map((row) => {
    const prevN = prevBag == null ? null : Math.floor(prevBag[row.key] ?? 0);
    const curN = curBag == null ? null : Math.floor(curBag[row.key] ?? 0);
    if (prevN != null && curN != null) {
      const delta = curN - prevN;
      return {
        key: row.key,
        label: row.label,
        previous: fmt(prevN),
        current: fmt(curN),
        change: changeText(delta),
        tone: toneForDelta(delta),
        delta,
      };
    }
    return {
      key: row.key,
      label: row.label,
      previous: prevN == null ? "—" : fmt(prevN),
      current: curN == null ? "—" : fmt(curN),
      change: "not scanned",
      tone: "unknown" as const,
      delta: null,
    };
  });
}

function namedOrder(
  order: readonly string[],
  names: { [id: string]: { name: string } | undefined },
): { key: string; label: string }[] {
  return order
    .filter((id) => names[id])
    .map((id) => ({ key: id, label: names[id]!.name }));
}

/** Side-by-side layers for the current scan and the previous scan of that target. */
export function spyCompareSections(
  previous: EspionageReport,
  current: EspionageReport,
): SpyCompareSection[] {
  const specs: Array<{
    id: SpyCompareSectionId;
    title: string;
    order: readonly { key: string; label: string }[];
    previous: object | null;
    current: object | null;
    includeZeros: boolean;
  }> = [
    {
      id: "resources",
      title: "Resources",
      order: [
        { key: "metal", label: "Metal" },
        { key: "crystal", label: "Crystal" },
        { key: "deuterium", label: "Deuterium" },
      ],
      previous: previous.resources,
      current: current.resources,
      includeZeros: true,
    },
    {
      id: "fleet",
      title: "Fleet",
      order: namedOrder(SHIP_ORDER, SHIPS),
      previous: previous.ships,
      current: current.ships,
      includeZeros: false,
    },
    {
      id: "defense",
      title: "Defense",
      order: namedOrder(DEFENSE_ORDER, DEFENSES),
      previous: previous.defenses,
      current: current.defenses,
      includeZeros: false,
    },
    {
      id: "buildings",
      title: "Buildings",
      order: namedOrder(BUILDING_ORDER, BUILDINGS),
      previous: previous.buildings,
      current: current.buildings,
      includeZeros: false,
    },
    {
      id: "research",
      title: "Research",
      order: namedOrder(RESEARCH_ORDER, RESEARCH),
      previous: previous.research,
      current: current.research,
      includeZeros: false,
    },
  ];
  const sections: SpyCompareSection[] = [];
  for (const spec of specs) {
    const rows = compareRows(spec.order, spec.previous, spec.current, spec.includeZeros);
    if (!rows) continue;
    sections.push({ id: spec.id, title: spec.title, rows });
  }
  return sections;
}

function spyCompareButton(reportId: string, place: "inbox" | "window"): string {
  const open = compareSpyId === reportId;
  const testId =
    place === "inbox" ? `compare-spy-${reportId}` : `compare-spy-window-${reportId}`;
  return `<button type="button" class="ghost" data-compare-spy="${escapeAttr(reportId)}" data-testid="${escapeAttr(testId)}" aria-expanded="${open ? "true" : "false"}">Compare with previous</button>`;
}

function spyCompareColumn(
  side: "previous" | "current",
  report: EspionageReport,
  sections: SpyCompareSection[],
  place: "inbox" | "window",
): string {
  const heading = side === "previous" ? "Previous" : "This scan";
  const body =
    sections.length === 0
      ? `<p>No scanned layers to compare.</p>`
      : sections
          .map((section) => {
            const items = section.rows
              .map((row) => {
                const value = side === "previous" ? row.previous : row.current;
                const delta =
                  side === "current"
                    ? `<span class="spy-delta spy-delta-${row.tone}" data-testid="${escapeAttr(`spy-delta-${place}-${report.id}-${section.id}-${row.key}`)}"${row.delta == null ? "" : ` data-delta="${row.delta}"`}>${escapeHtml(row.change)}</span>`
                    : "";
                const tone = side === "current" ? ` class="spy-line-${row.tone}"` : "";
                return `<li${tone}>${escapeHtml(row.label)} ${escapeHtml(value)} ${delta}</li>`;
              })
              .join("");
            return `<h5>${escapeHtml(section.title)}</h5><ul data-testid="${escapeAttr(`spy-compare-${place}-${side}-${section.id}`)}">${items}</ul>`;
          })
          .join("");
  return `<article class="spy-compare-col" data-testid="${escapeAttr(`spy-compare-${place}-${side}`)}"><h4>${heading}</h4><p class="meta">${escapeHtml(report.targetName)} · ${escapeHtml(fmtWhen(report.at))}</p>${body}</article>`;
}

function spyComparePanel(
  reports: readonly EspionageReport[] | null | undefined,
  reportId: string,
  place: "inbox" | "window",
): string {
  if (compareSpyId !== reportId) return "";
  const list = reports ?? [];
  const current = list.find((report) => report.id === reportId);
  const previous = previousSpyReport(list, reportId);
  if (!current || !previous) return "";
  const sections = spyCompareSections(previous, current);
  const testId = place === "inbox" ? `spy-compare-${reportId}` : `spy-compare-window-${reportId}`;
  return `<div class="spy-compare" data-testid="${escapeAttr(testId)}"><p class="meta">Same target ${escapeHtml(fmtCoords(current.targetCoords))}</p><div class="spy-compare-columns">${spyCompareColumn("previous", previous, sections, place)}${spyCompareColumn("current", current, sections, place)}</div></div>`;
}

function safeHref(href: string | undefined): string | null {
  if (!href) return null;
  if (href.startsWith("#") || href.startsWith("/")) return href;
  return null;
}


function combatItems(
  reports: PlayerView["reports"],
  selfId: string,
): InboxItem[] {
  return (reports ?? []).map((r) => ({
    kind: "combat" as const,
    id: r.id,
    at: r.at,
    title: `Raid at ${fmtCoords(r.targetCoords)} — ${viewerResult(r, selfId)}`,
    body: combatMailBody(r),
    unread: false,
    href: `#msg-combat-${r.id}`,
  }));
}

function spyItems(reports: PlayerView["spyReports"]): InboxItem[] {
  return (reports ?? []).map((r) => {
    const bits: string[] = [r.summary];
    if (r.resources) {
      bits.push(
        `res ${fmt(r.resources.metal)}/${fmt(r.resources.crystal)}/${fmt(r.resources.deuterium)}`,
      );
    }
    if (r.ships) {
      const ships = SHIP_ORDER.filter((id) => (r.ships?.[id] ?? 0) > 0)
        .map((id) => `${fmt(r.ships![id] ?? 0)}× ${SHIPS[id].name}`)
        .join(", ");
      if (ships) bits.push(ships);
    }
    return {
      kind: "spy" as const,
      id: r.id,
      at: r.at,
      title: `Espionage of ${fmtCoords(r.targetCoords)}`,
      body: bits.filter(Boolean).join(" · "),
      unread: false,
    };
  });
}

function expeditionItems(
  reports: PlayerView["expeditionReports"],
): InboxItem[] {
  return (reports ?? []).map((r) => {
    const cargo =
      r.cargoGained.metal + r.cargoGained.crystal + r.cargoGained.deuterium > 0
        ? ` · ${fmt(r.cargoGained.metal)}/${fmt(r.cargoGained.crystal)}/${fmt(r.cargoGained.deuterium)}`
        : "";
    const shards =
      (r.starshardsGained ?? 0) > 0 ? ` · +${fmt(r.starshardsGained!)} ✦` : "";
    const debris = resourceNames(r.debrisCreated);
    const debrisAt = debris
      ? ` Debris: ${debris} at ${fmtCoords({
          galaxy: r.targetCoords.galaxy,
          system: r.targetCoords.system,
          slot: 16,
        })}`
      : "";
    return {
      kind: "expedition" as const,
      id: r.id,
      at: r.at,
      title: r.firstLaunch ? "Derelict cache" : "Expedition returned",
      body: `${r.summary} @ ${fmtCoords(r.targetCoords)}${cargo}${shards}${debrisAt}`,
      unread: false,
    };
  });
}

function eventItems(
  log: EventLogEntry[] | undefined,
  reports: PlayerView["reports"],
  playerId: string,
): InboxItem[] {
  return (log ?? [])
    .filter((entry) => {
      if (entry.kind !== "raidAlert") return true;
      const reportId = entry.meta?.reportId;
      if (typeof reportId === "string") {
        return !reports.some((report) => report.id === reportId);
      }
      const pirateBaseId = entry.meta?.pirateBaseId;
      return !(
        typeof pirateBaseId === "string" &&
        reports.some(
          (report) =>
            report.defenderPlayerId === playerId &&
            report.missionId === pirateBaseId &&
            report.at === entry.createdAt,
        )
      );
    })
    .map((entry) => ({
      kind: entry.kind,
      id: entry.id,
      at: entry.createdAt,
      title: entry.title,
      body: entry.body,
      unread: entry.readAt == null,
      href: entry.href,
    }));
}

/** Merge combat / spy / expedition reports with the player event log, newest first. */
export function collectInbox(view: PlayerView): InboxItem[] {
  const reports = view.reports ?? [];
  const items: InboxItem[] = [
    ...combatItems(reports, view.player.id),
    ...spyItems(view.spyReports ?? []),
    ...expeditionItems(view.expeditionReports ?? []),
    ...eventItems(view.player.eventLog, reports, view.player.id),
  ];
  items.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
  return items;
}

/** Unread rows the inbox actually shows, after duplicate combat alerts are hidden. */
export function inboxUnreadCount(view: PlayerView): number {
  if (view.messagesOmitted && typeof view.inboxUnread === "number") {
    return view.inboxUnread;
  }
  let unread = 0;
  for (const item of collectInbox(view)) {
    if (item.unread) unread += 1;
  }
  return unread;
}

function deleteControl(
  id: InboxFilter,
  count: number,
  busy: boolean,
): string {
  if (confirmDelete === id) {
    const noun =
      id === "all"
        ? "every message"
        : id === "combat"
          ? "every combat message"
          : id === "spy"
            ? "every spy message"
            : "every alert";
    return `<span class="inbox-delete-confirm" data-testid="delete-confirm-${id}">Delete ${noun}? <button type="button" data-delete-messages-confirm="${id}" data-testid="delete-all-${id}-confirm" ${busy ? "disabled" : ""}>Confirm</button> <button type="button" class="ghost" data-delete-messages-cancel data-testid="delete-all-cancel" ${busy ? "disabled" : ""}>Cancel</button></span>`;
  }
  const disabled = busy || count < 1;
  return `<button type="button" class="ghost" data-delete-messages="${id}" data-testid="delete-all-${id}" ${disabled ? "disabled" : ""}>Delete all</button>`;
}

function activityLabel(activity: FriendActivity): string {
  switch (activity) {
    case "active":
      return "Active";
    case "unknown":
      return "No recent visit";
    case "inactive":
      return "Inactive (i)";
    case "longInactive":
      return "Long inactive (I)";
    default: {
      const unexpected: never = activity;
      return unexpected;
    }
  }
}

function friendsPanel(busy: boolean): string {
  if (!socialFriendsReady()) {
    return `<p class="hint" data-testid="friends-loading">Loading friends…</p>`;
  }
  const requestForm = `<form class="commander-mail-compose" data-testid="friends-request-form">
      <label>Commander <input type="text" maxlength="24" data-friend-name data-testid="friends-request-name" ${busy ? "disabled" : ""} autocomplete="off" /></label>
      <button type="button" data-friend-request data-testid="friends-request-send" ${busy ? "disabled" : ""}>Send request</button>
    </form>`;
  const incoming = incomingFriendRequests();
  const outgoing = outgoingFriendRequests();
  const incomingHtml = incoming.length
    ? `<ul class="reports" data-testid="friends-incoming">${incoming
        .map(
          (row) => `<li class="message-row" data-testid="friend-incoming-${escapeAttr(row.playerId)}">
            <strong>${escapeHtml(row.name)}</strong>
            <span class="friend-actions">
              <button type="button" data-friend-accept="${escapeAttr(row.playerId)}" data-testid="friend-accept-${escapeAttr(row.playerId)}" ${busy ? "disabled" : ""}>Accept</button>
              <button type="button" class="ghost" data-friend-decline="${escapeAttr(row.playerId)}" data-testid="friend-decline-${escapeAttr(row.playerId)}" ${busy ? "disabled" : ""}>Decline</button>
            </span>
          </li>`,
        )
        .join("")}</ul>`
    : `<p class="hint" data-testid="friends-incoming-empty">No incoming requests.</p>`;
  const outgoingHtml = outgoing.length
    ? `<ul class="reports" data-testid="friends-outgoing">${outgoing
        .map(
          (row) => `<li class="message-row" data-testid="friend-outgoing-${escapeAttr(row.playerId)}">
            <strong>${escapeHtml(row.name)}</strong>
            <span class="friend-actions">
              <button type="button" class="ghost" data-friend-cancel="${escapeAttr(row.playerId)}" data-testid="friend-cancel-${escapeAttr(row.playerId)}" ${busy ? "disabled" : ""}>Cancel</button>
            </span>
          </li>`,
        )
        .join("")}</ul>`
    : `<p class="hint" data-testid="friends-outgoing-empty">No outgoing requests.</p>`;
  const rows = friendCards();
  const list = rows.length
    ? `<ul class="reports" data-testid="friends-list">${rows
        .map((row) => {
          const coords = row.coords ? fmtCoords(row.coords) : "";
          const tag = row.allianceTag ? `[${row.allianceTag}] ` : "";
          const home = coords || "Unknown";
          const actions = coords
            ? `<button type="button" data-friend-spy="${escapeAttr(coords)}" data-testid="friend-spy-${escapeAttr(row.playerId)}" ${busy ? "disabled" : ""}>Spy</button>
               <button type="button" data-friend-transport="${escapeAttr(coords)}" data-testid="friend-transport-${escapeAttr(row.playerId)}" ${busy ? "disabled" : ""}>Transport</button>`
            : `<button type="button" disabled data-testid="friend-spy-${escapeAttr(row.playerId)}">Spy</button>
               <button type="button" disabled data-testid="friend-transport-${escapeAttr(row.playerId)}">Transport</button>`;
          return `<li class="message-row" data-testid="friend-row-${escapeAttr(row.playerId)}">
            <div class="message-head"><strong>${escapeHtml(row.name)}</strong> <span class="meta">${escapeHtml(tag.trim())}</span></div>
            <span class="meta" data-testid="friend-home-${escapeAttr(row.playerId)}">${escapeHtml(home)}</span>
            <span class="meta" data-testid="friend-activity-${escapeAttr(row.playerId)}">${escapeHtml(activityLabel(row.activity))}</span>
            <span class="friend-actions">
              <button type="button" data-friend-mail="${escapeAttr(row.name)}" data-testid="friend-mail-${escapeAttr(row.playerId)}" ${busy ? "disabled" : ""}>Mail</button>
              ${actions}
              <button type="button" class="ghost" data-friend-remove="${escapeAttr(row.playerId)}" data-testid="friend-remove-${escapeAttr(row.playerId)}" ${busy ? "disabled" : ""}>Remove</button>
            </span>
          </li>`;
        })
        .join("")}</ul>`
    : `<p class="hint" data-testid="friends-empty">No friends yet.</p>`;
  return `${requestForm}
    <h3>Requests</h3>
    ${incomingHtml}
    ${outgoingHtml}
    <h3>Friends</h3>
    ${list}`;
}

function commanderMailPanel(view: PlayerView, busy: boolean): string {
  const rows = [...commanderMailRows].sort((a, b) => a.createdAt - b.createdAt);
  const list = rows.length
    ? `<ul class="reports commander-mail-list" data-testid="commander-mail-list">${rows
        .map((row) => {
          const starred = browserStars(view.player.id).has(`mail:${row.id}`);
          return `<li class="message-card message-row is-read" data-testid="commander-mail-${escapeAttr(row.id)}">
            <div class="message-card-head">
              <img class="message-kind-icon" src="${MESSAGE_ICONS.mail}" alt="" width="28" height="28" />
              <div class="message-card-title"><strong class="message-title">${escapeHtml(row.fromName)}</strong></div>
              <time class="message-when meta">${escapeHtml(fmtWhen(row.createdAt))}</time>
              <button type="button" class="message-delete" data-mail-delete="${escapeAttr(row.id)}" data-testid="commander-mail-delete" aria-label="Delete">✕</button>
            </div>
            <p class="meta message-body">${escapeHtml(row.body)}</p>
            <div class="message-card-actions">
              <button type="button" class="message-star${starred ? " is-on" : ""}" data-message-star="mail:${escapeAttr(row.id)}" data-testid="message-star-mail-${escapeAttr(row.id)}" aria-pressed="${starred ? "true" : "false"}" aria-label="${starred ? "Unstar" : "Star"}"><img src="${MESSAGE_ICONS.star}" alt="" width="16" height="16" /></button>
              <button type="button" class="ghost" data-mail-reply="${escapeAttr(row.fromName)}" data-testid="commander-mail-reply">Reply</button>
              ${row.fromPlayerId ? `<button type="button" class="ghost" data-block-commander="${escapeAttr(row.fromPlayerId)}" data-blocked="${isBlockedCommander(row.fromPlayerId) ? "1" : "0"}" data-testid="commander-mail-block-${escapeAttr(row.id)}" ${busy ? "disabled" : ""}>${isBlockedCommander(row.fromPlayerId) ? "Unblock" : "Block"}</button>` : ""}
            </div>
          </li>`;
        })
        .join("")}</ul>`
    : `<p class="hint" data-testid="commander-mail-empty">No commander mail yet.</p>`;
  const names = collectCommanderNames(view, view.player.name ?? "");
  const options = names
    .map((n) => `<option value="${escapeAttr(n)}"></option>`)
    .join("");
  return `<form class="commander-mail-compose" data-testid="commander-mail-compose">
      <label>To <input type="text" maxlength="24" list="commander-mail-suggestions" data-mail-to data-testid="commander-mail-to" value="${escapeAttr(mailReplyTo)}" ${busy ? "disabled" : ""} autocomplete="off" /></label>
      <datalist id="commander-mail-suggestions" data-testid="commander-mail-suggestions">${options}</datalist>
      <label>Message <textarea maxlength="500" data-mail-body data-testid="commander-mail-body" ${busy ? "disabled" : ""}></textarea></label>
      <button type="button" data-mail-send data-testid="commander-mail-send" ${busy ? "disabled" : ""}>Send</button>
    </form>${list}`;
}

function resourceTotal(
  resources: { metal?: number; crystal?: number; deuterium?: number } | null | undefined,
): number {
  if (!resources) return 0;
  return (resources.metal ?? 0) + (resources.crystal ?? 0) + (resources.deuterium ?? 0);
}

function coordsSortKey(coords: { galaxy: number; system: number; slot: number }): string {
  const part = (n: number) => String(Math.floor(n)).padStart(4, "0");
  return `${part(coords.galaxy)}:${part(coords.system)}:${part(coords.slot)}`;
}

type ReportIndexKind = "combat" | "spy" | "expedition" | "transport";

type ReportIndexRow = {
  category: Exclude<ReportCategory, "all">;
  kind: ReportIndexKind;
  id: string;
  target: string;
  at: number;
  lootText: string;
  lootValue: number;
  coordsHtml: string;
  coordsSort: string;
  unread: boolean;
  actions: string;
};

function reportOpenButton(kind: ReportIndexKind, id: string, busy: boolean): string {
  if (kind === "transport") return "";
  return `<button type="button" class="ghost" data-open-report="${escapeAttr(kind)}:${escapeAttr(id)}" data-testid="report-table-open-${escapeAttr(kind)}-${escapeAttr(id)}" ${busy ? "disabled" : ""}>Open</button>`;
}

function reportDetailsLink(kind: string, id: string): string {
  return `<a class="report-jump" href="#msg-${escapeAttr(kind)}-${escapeAttr(id)}">Details</a>`;
}

function collectReportIndex(view: PlayerView, busy: boolean): ReportIndexRow[] {
  const rows: ReportIndexRow[] = [];
  for (const report of view.reports ?? []) {
    const id = report.id;
    rows.push({
      category: "combat",
      kind: "combat",
      id,
      target: `${report.attackerName} vs ${report.defenderName}`,
      at: report.at,
      lootText: resourceNames(report.loot) || "—",
      lootValue: resourceTotal(report.loot),
      coordsHtml: fmtCoordsLink(report.targetCoords),
      coordsSort: coordsSortKey(report.targetCoords),
      unread: false,
      actions: `<span class="report-quick">${reportOpenButton("combat", id, busy)}${reportDetailsLink("combat", id)}</span>`,
    });
  }
  for (const report of view.spyReports ?? []) {
    const id = report.id;
    const own = ownsReportCoords(view, report.targetCoords);
    const attack = own
      ? ""
      : `<button type="button" data-spy-attack="${escapeAttr(id)}" data-testid="report-table-attack-${escapeAttr(id)}" ${busy ? "disabled" : ""}>Attack</button>`;
    const message = `<button type="button" data-spy-message="${escapeAttr(id)}" data-testid="report-table-message-${escapeAttr(id)}" ${busy ? "disabled" : ""}>Message</button>`;
    rows.push({
      category: "espionage",
      kind: "spy",
      id,
      target: report.targetName,
      at: report.at,
      lootText: resourceNames(report.resources) || "—",
      lootValue: resourceTotal(report.resources),
      coordsHtml: fmtCoordsLink(report.targetCoords),
      coordsSort: coordsSortKey(report.targetCoords),
      unread: false,
      actions: `<span class="report-quick">${attack}${message}${reportOpenButton("spy", id, busy)}${reportDetailsLink("spy", id)}</span>`,
    });
  }
  for (const report of view.expeditionReports ?? []) {
    const id = report.id;
    rows.push({
      category: "expeditions",
      kind: "expedition",
      id,
      target: report.summary || "Expedition",
      at: report.at,
      lootText: resourceNames(report.cargoGained) || "—",
      lootValue: resourceTotal(report.cargoGained),
      coordsHtml: fmtCoordsLink(report.targetCoords),
      coordsSort: coordsSortKey(report.targetCoords),
      unread: false,
      actions: `<span class="report-quick">${reportOpenButton("expedition", id, busy)}${reportDetailsLink("expedition", id)}</span>`,
    });
  }
  const transportIds = new Set(
    collectInbox(view)
      .filter(
        (item) =>
          item.kind !== "combat" && item.kind !== "spy" && item.kind !== "expedition",
      )
      .map((item) => item.id),
  );
  for (const entry of view.player.eventLog ?? []) {
    if (!transportIds.has(entry.id)) continue;
    const read = entry.readAt != null;
    const mark = read
      ? ""
      : `<button type="button" class="ghost" data-event-read="${escapeAttr(entry.id)}" data-testid="report-table-read-${escapeAttr(entry.id)}" ${busy ? "disabled" : ""}>Mark read</button>`;
    rows.push({
      category: "transport",
      kind: "transport",
      id: entry.id,
      target: entry.title,
      at: entry.createdAt,
      lootText: entry.body || "—",
      lootValue: 0,
      coordsHtml: "—",
      coordsSort: "",
      unread: !read,
      actions: `<span class="report-quick">${mark}${reportDetailsLink(entry.kind, entry.id)}</span>`,
    });
  }
  return rows;
}

function compareReportRows(a: ReportIndexRow, b: ReportIndexRow): number {
  let diff = 0;
  switch (reportSortKey) {
    case "target":
      diff = a.target.localeCompare(b.target);
      break;
    case "age":
      diff = a.at - b.at;
      break;
    case "loot":
      diff = a.lootValue - b.lootValue;
      break;
    case "coords":
      diff = a.coordsSort.localeCompare(b.coordsSort);
      break;
    default: {
      const unexpected: never = reportSortKey;
      return unexpected;
    }
  }
  if (diff === 0) diff = a.id.localeCompare(b.id);
  return reportSortDir === "asc" ? diff : -diff;
}

function reportUnread(rows: readonly ReportIndexRow[], category: ReportCategory): number {
  let unread = 0;
  for (const row of rows) {
    if (!row.unread) continue;
    if (category !== "all" && row.category !== category) continue;
    unread += 1;
  }
  return unread;
}

function reportTabButton(
  id: ReportCategory,
  label: string,
  rows: readonly ReportIndexRow[],
): string {
  const pressed = id === reportCategory;
  const unread = reportUnread(rows, id);
  const badge =
    unread > 0
      ? `<span class="nav-badge" data-testid="report-tab-unread-${id}">${fmt(unread)}</span>`
      : "";
  return `<button type="button" class="ghost inbox-filter${pressed ? " active" : ""}" data-report-category="${id}" data-testid="report-tab-${id}" aria-pressed="${pressed ? "true" : "false"}">${escapeHtml(label)}${badge}</button>`;
}

function inboxCategoryTabsHtml(
  filter: InboxFilter,
  rows: readonly ReportIndexRow[],
): string {
  const spyUnread = reportUnread(rows, "espionage");
  const combatUnread = reportUnread(rows, "combat");
  const spyBadge =
    spyUnread > 0
      ? `<span class="nav-badge" data-testid="report-tab-unread-espionage">${fmt(spyUnread)}</span>`
      : "";
  const combatBadge =
    combatUnread > 0
      ? `<span class="nav-badge" data-testid="report-tab-unread-combat">${fmt(combatUnread)}</span>`
      : "";
  const allUnread = reportUnread(rows, "all");
  const allBadge =
    allUnread > 0
      ? `<span class="nav-badge" data-testid="report-tab-unread-all">${fmt(allUnread)}</span>`
      : "";
  const tab = (
    pressed: boolean,
    attrs: string,
    label: string,
    badge = "",
  ) =>
    `<button type="button" class="ghost inbox-filter${pressed ? " active" : ""}" ${attrs} aria-pressed="${pressed ? "true" : "false"}">${label}${badge}</button>`;
  return `<div class="inbox-filters report-categories" role="tablist" aria-label="Message categories" data-testid="report-categories">
    ${tab(filter === "all" && reportCategory === "all", `data-inbox-filter="all" data-report-category="all" data-testid="inbox-filter-all"`, "All", allBadge)}
    <span hidden data-testid="report-tab-all"></span>
    ${tab(filter === "combat" || reportCategory === "combat", `data-inbox-filter="combat" data-report-category="combat" data-testid="inbox-filter-combat"`, "Combat", combatBadge)}
    <span hidden data-testid="report-tab-combat"></span>
    ${tab(filter === "spy" || reportCategory === "espionage", `data-inbox-filter="spy" data-report-category="espionage" data-testid="inbox-filter-spy"`, "Spy", spyBadge)}
    <span hidden data-testid="report-tab-espionage"></span>
    ${tab(filter === "alerts", `data-inbox-filter="alerts" data-testid="inbox-filter-alerts"`, "Alerts")}
    ${reportTabButton("expeditions", "Expeditions", rows)}
    ${reportTabButton("transport", "Transport/Other", rows)}
  </div>`;
}

function reportSortHeader(key: ReportSortKey, label: string): string {
  const active = reportSortKey === key;
  const aria = active ? (reportSortDir === "asc" ? "ascending" : "descending") : "none";
  const mark = active ? (reportSortDir === "asc" ? " ↑" : " ↓") : "";
  return `<th scope="col"><button type="button" data-report-sort="${key}" data-testid="report-sort-${key}" aria-sort="${aria}">${escapeHtml(label)}${mark}</button></th>`;
}

function reportIndexHtml(view: PlayerView, busy: boolean): string {
  const rows = collectReportIndex(view, busy);
  const visible = (reportCategory === "all"
    ? rows
    : rows.filter((row) => row.category === reportCategory)
  ).slice().sort(compareReportRows);
  const body =
    visible.length === 0
      ? `<div class="empty-hangar" data-testid="report-table-empty"><img src="/assets/ui/empty-messages.webp" alt="" width="128" height="96" /><p class="hint">No reports in this category.</p></div>`
      : `<div class="report-table-wrap"><table class="report-table" data-testid="messages-report-table">
        <thead><tr>
          ${reportSortHeader("target", "Commander / Target")}
          ${reportSortHeader("age", "Age / Time")}
          ${reportSortHeader("loot", "Resources / Loot")}
          ${reportSortHeader("coords", "Coordinates")}
          <th scope="col">Quick actions</th>
        </tr></thead>
        <tbody>
          ${visible
            .map(
              (row) => `<tr data-testid="report-row-${escapeAttr(row.kind)}-${escapeAttr(row.id)}" data-report-category="${row.category}">
            <td data-label="Commander / Target">${escapeHtml(row.target)}</td>
            <td data-label="Age / Time"><time datetime="${escapeAttr(new Date(row.at).toISOString())}">${escapeHtml(fmtWhen(row.at))}</time></td>
            <td data-label="Resources / Loot">${escapeHtml(row.lootText)}</td>
            <td data-label="Coordinates">${row.coordsHtml}</td>
            <td data-label="Quick actions">${row.actions}</td>
          </tr>`,
            )
            .join("")}
        </tbody>
      </table></div>`;
  const summary = reportCategory === "expeditions" ? expeditionSummaryHtml(view) : "";
  return `${summary}${body}`;
}

function browserStars(playerId: string): Set<string> {
  const storage =
    typeof localStorage !== "undefined"
      ? localStorage
      : null;
  return readStars(playerId, storage);
}

function iconForKind(kind: InboxKind): string {
  switch (kind) {
    case "spy":
      return MESSAGE_ICONS.spy;
    case "combat":
      return MESSAGE_ICONS.combat;
    case "expedition":
      return MESSAGE_ICONS.expedition;
    case "delivery":
      return MESSAGE_ICONS.transport;
    case "fleetReturn":
      return MESSAGE_ICONS.transport;
    case "buildComplete":
      return MESSAGE_ICONS.system;
    case "raidAlert":
      return MESSAGE_ICONS.system;
    case "miniNearby":
      return MESSAGE_ICONS.system;
    case "warEnded":
      return MESSAGE_ICONS.system;
    default: {
      const unexpected: never = kind;
      return unexpected;
    }
  }
}

function richText(text: string): string {
  const parts = text.split(/(\d+:\d+:\d+)/);
  return parts
    .map((part, index) => {
      if (index % 2 === 1) {
        const [galaxy, system, slot] = part.split(":").map((piece) => Number(piece));
        if (
          Number.isFinite(galaxy) &&
          Number.isFinite(system) &&
          Number.isFinite(slot) &&
          galaxy > 0 &&
          system > 0 &&
          slot > 0
        ) {
          return fmtCoordsLink({ galaxy, system, slot });
        }
      }
      return escapeHtml(part);
    })
    .join("");
}

function resourceBits(
  resources: { metal?: number; crystal?: number; deuterium?: number } | null | undefined,
): string {
  const parts: string[] = [];
  if ((resources?.metal ?? 0) > 0) parts.push(`${fmt(resources?.metal ?? 0)} metal`);
  if ((resources?.crystal ?? 0) > 0) parts.push(`${fmt(resources?.crystal ?? 0)} crystal`);
  if ((resources?.deuterium ?? 0) > 0) parts.push(`${fmt(resources?.deuterium ?? 0)} deuterium`);
  return parts.join(", ");
}

function combatSummaryLine(report: CombatReport, selfId: string): string {
  const loss = combatLossSummary(report);
  const who =
    report.outcome === "draw"
      ? "Neither side won"
      : report.outcome === "attacker_win"
        ? `${report.attackerName} won`
        : `${report.defenderName} won`;
  const you = viewerResult(report, selfId);
  const youBit = you === "draw" ? "" : you === "victory" ? " You won." : " You lost.";
  return `${who} at ${fmtCoords(report.targetCoords)}.${youBit}`;
}

function combatFigures(report: CombatReport): string {
  const loss = combatLossSummary(report);
  const loot = resourceBits(report.loot);
  const debris = resourceBits(report.debrisCreated);
  const repaired = namedCounts(DEFENSE_ORDER, DEFENSES, report.defensesRebuilt);
  const bits = [
    `<span class="loss-attacker" data-testid="combat-loss-attacker">${escapeHtml(report.attackerName)} lost ${fmt(loss.attackerShipsLost)}</span>`,
    `<span class="loss-defender" data-testid="combat-loss-defender">${escapeHtml(report.defenderName)} lost ${fmt(loss.defenderShipsLost)}</span>`,
  ];
  if (loot) bits.push(`<span data-testid="combat-card-loot">Loot ${escapeHtml(loot)}</span>`);
  if (debris) {
    bits.push(
      `<span data-testid="combat-card-debris">Debris field ${escapeHtml(debris)}. ${escapeHtml(moonChanceLabel(report.debrisCreated))}</span>`,
    );
  }
  if (repaired) bits.push(`<span data-testid="combat-card-repaired">Repaired ${escapeHtml(repaired)}</span>`);
  return `<p class="message-figures">${bits.join(" ")}</p>`;
}

function plainSentence(item: InboxItem, view: PlayerView): string {
  if (item.kind === "combat") {
    const report = (view.reports ?? []).find((row) => row.id === item.id);
    if (!report) return item.body;
    return combatSummaryLine(report, view.player.id);
  }
  if (item.kind === "spy") {
    const report = (view.spyReports ?? []).find((row) => row.id === item.id);
    if (!report) return item.body;
    const found = resourceBits(report.resources);
    const haul = found ? ` and found ${found}` : "";
    return `Your probes scanned ${report.targetName} at ${fmtCoords(report.targetCoords)}${haul}.`;
  }
  if (item.kind === "expedition") {
    const report = (view.expeditionReports ?? []).find((row) => row.id === item.id);
    if (!report) return item.body;
    const cargo = resourceBits(report.cargoGained);
    const haul = cargo ? ` and brought back ${cargo}` : "";
    const debris = resourceBits(report.debrisCreated);
    const debrisAt = debris
      ? ` Debris field ${debris} at ${fmtCoords({
          galaxy: report.targetCoords.galaxy,
          system: report.targetCoords.system,
          slot: 16,
        })}.`
      : "";
    return `Your expedition to ${fmtCoords(report.targetCoords)} ${report.summary}${haul}.${debrisAt}`;
  }
  if (item.kind === "delivery") {
    return `Your fleet reached its colony and unloaded. ${item.body}`;
  }
  if (item.kind === "fleetReturn" && item.title.trim().toLowerCase() === "market refund") {
    return `A market refund could not all fit in storage. ${item.body}`;
  }
  if (item.kind === "fleetReturn") {
    const place = item.title.replace(/^Fleet returned to\s+/i, "").trim() || "home";
    const hulls = item.body && item.body !== item.title ? ` ${item.body}.` : "";
    return `Your fleet returned to ${place}.${hulls}`;
  }
  if (item.body && item.body !== item.title) return `${item.title}. ${item.body}`;
  return item.body || item.title;
}

function deleteAllControl(id: string, count: number, busy: boolean): string {
  if (count < 1 && confirmDelete !== id) {
    return `<button type="button" class="ghost" data-delete-messages="${escapeAttr(id)}" data-testid="delete-all-${escapeAttr(id)}" disabled>Delete all in this tab</button>`;
  }
  if (confirmDelete === id) {
    const question = id === "alerts" ? "Delete every alert?" : "Delete all in this tab? Starred messages stay.";
    return `<span class="inbox-delete-confirm" data-testid="delete-confirm-${escapeAttr(id)}">${escapeHtml(question)} <button type="button" data-delete-messages-confirm="${escapeAttr(id)}" data-testid="delete-all-${escapeAttr(id)}-confirm" ${busy ? "disabled" : ""}>Confirm</button> <button type="button" class="ghost" data-delete-messages-cancel data-testid="delete-all-cancel" ${busy ? "disabled" : ""}>Cancel</button></span>`;
  }
  return `<button type="button" class="ghost" data-delete-messages="${escapeAttr(id)}" data-testid="delete-all-${escapeAttr(id)}" ${busy ? "disabled" : ""}>Delete all in this tab</button>`;
}

function pagerHtml(page: number, pages: number, place: "top" | "bottom"): string {
  if (pages <= 1) return "";
  const dis = (off: boolean) => (off ? " disabled" : "");
  return `<nav class="message-pager" data-testid="message-pager-${place}" aria-label="Message pages">
    <button type="button" data-message-page="1" data-testid="message-page-first-${place}"${dis(page <= 1)}>«</button>
    <button type="button" data-message-page="${page - 1}" data-testid="message-page-prev-${place}"${dis(page <= 1)}>‹</button>
    <span data-testid="message-page-label-${place}">${fmt(page)}/${fmt(pages)}</span>
    <button type="button" data-message-page="${page + 1}" data-testid="message-page-next-${place}"${dis(page >= pages)}>›</button>
    <button type="button" data-message-page="${pages}" data-testid="message-page-last-${place}"${dis(page >= pages)}>»</button>
  </nav>`;
}

function tabButton(
  pressed: boolean,
  attrs: string,
  label: string,
  testId: string,
  unread = 0,
  unreadId = "",
): string {
  const badge =
    unread > 0 && unreadId
      ? `<span class="nav-badge" data-testid="${escapeAttr(unreadId)}">${fmt(unread)}</span>`
      : "";
  return `<button type="button" class="ghost inbox-filter${pressed ? " active" : ""}" ${attrs} data-testid="${escapeAttr(testId)}" aria-pressed="${pressed ? "true" : "false"}">${escapeHtml(label)}${badge}</button>`;
}

function activeSelection(opts?: { filter?: InboxFilter; sub?: MessageSub }): {
  section: MessageSection;
  sub: MessageSub;
} {
  if (opts?.sub && isMessageSub(opts.sub)) {
    return { section: sectionForSub(opts.sub), sub: opts.sub };
  }
  if (opts?.filter === "combat") return { section: "fleet", sub: "combat" };
  if (opts?.filter === "spy") return { section: "fleet", sub: "spy" };
  if (opts?.filter === "alerts") return { section: "system", sub: "alerts" };
  return { section: messageSection, sub: messageSub };
}

export function messagesPageHtml(
  view: PlayerView,
  opts?: { busy?: boolean; filter?: InboxFilter; sub?: MessageSub },
): string {
  const busy = Boolean(opts?.busy);
  const picked = activeSelection(opts);
  const section = picked.section;
  const sub = picked.sub;
  const items = collectInbox(view);
  const stars = browserStars(view.player.id);
  const placed = items.map((item) => ({
    item,
    ...placementForKind(item.kind, item.title),
  }));
  const inSub = (row: { item: InboxItem; sub: MessageSub }) =>
    section === "starred" ? stars.has(row.item.id) : row.sub === sub;
  const visibleAll = placed.filter(inSub);
  const pages = pageCount(visibleAll.length);
  const page = Math.min(messagePage, pages);
  const visible = pageSlice(visibleAll, page);
  const unreadOf = (target: MessageSub) =>
    placed.filter((row) => row.sub === target && row.item.unread).length;

  const sectionTabs = MESSAGE_SECTIONS.map((id) => {
    const unread =
      id === "starred"
        ? placed.filter((row) => stars.has(row.item.id) && row.item.unread).length
        : SECTION_SUBS[id].reduce((sum, child) => sum + unreadOf(child), 0);
    return tabButton(
      section === id,
      `data-message-section="${id}"`,
      sectionLabel(id),
      id === "fleet" ? "messages-tab-fleet" : `messages-tab-${id}`,
      unread,
      `message-section-unread-${id}`,
    );
  }).join("");

  const subs = section === "starred" ? [] : SECTION_SUBS[section];
  const subTabs = subs
    .map((id) =>
      tabButton(
        sub === id,
        `data-message-sub="${id}"`,
        subLabel(id),
        reportTabTestId(id),
        unreadOf(id),
        unreadTestId(id),
      ),
    )
    .join("");

  const panelTab =
    sub === "mail" || sub === "rivals" || sub === "friends" ? sub : messagesTab;
  const legacyFilter =
    sub === "combat" ? "combat" : sub === "spy" ? "spy" : sub === "alerts" ? "alerts" : inboxFilter;

  const mailStarred = commanderMailRows.filter((row) => stars.has(`mail:${row.id}`));
  const listBody = (() => {
    if (section === "comms" && sub === "mail") return commanderMailPanel(view, busy);
    if (section === "comms" && sub === "rivals") return rivalsLedgerHtml(view, busy);
    if (section === "comms" && sub === "friends") return friendsPanel(busy);
    const mailCards =
      section === "starred"
        ? mailStarred
            .map((row) => {
              return `<li class="message-card message-row is-read" data-testid="commander-mail-${escapeAttr(row.id)}">
            <div class="message-card-head">
              <img class="message-kind-icon" src="${MESSAGE_ICONS.mail}" alt="" width="28" height="28" />
              <div class="message-card-title"><strong class="message-title">${escapeHtml(row.fromName)}</strong></div>
              <time class="message-when meta">${escapeHtml(fmtWhen(row.createdAt))}</time>
              <button type="button" class="message-delete" data-mail-delete="${escapeAttr(row.id)}" data-testid="commander-mail-delete" aria-label="Delete">✕</button>
            </div>
            <p class="meta message-body">${escapeHtml(row.body)}</p>
            <div class="message-card-actions">
              <button type="button" class="message-star is-on" data-message-star="mail:${escapeAttr(row.id)}" data-testid="message-star-mail-${escapeAttr(row.id)}" aria-pressed="true" aria-label="Unstar"><img src="${MESSAGE_ICONS.star}" alt="" width="16" height="16" /></button>
            </div>
          </li>`;
            })
            .join("")
        : "";
    if (visibleAll.length === 0 && mailCards === "") {
      return `<p class="hint" data-testid="messages-empty">No messages here.</p>`;
    }
    const cards = visible
      .map(({ item }) => messageCardHtml(item, view, busy, stars.has(item.id)))
      .join("");
    return `${pagerHtml(page, pages, "top")}<ul class="reports messages-inbox message-cards" data-testid="messages-inbox">${cards}${mailCards}</ul>${pagerHtml(page, pages, "bottom")}`;
  })();

  const showDelete = !(section === "comms" && (sub === "rivals" || sub === "friends"));
  const deleteId = section === "starred" ? "starred" : sub;
  const deleteCount =
    section === "starred"
      ? placed.filter((row) => stars.has(row.item.id)).length + mailStarred.length
      : visibleAll.length;
  const summary =
    section === "comms" && (sub === "mail" || sub === "rivals" || sub === "friends")
      ? ""
      : `<p class="hint" data-testid="messages-summary">${escapeHtml(sectionLabel(section))}${section === "starred" ? "" : ` · ${escapeHtml(subLabel(sub))}`} — ${fmt(visibleAll.length)} message${visibleAll.length === 1 ? "" : "s"}.</p>`;
  const markAll = placed.some((row) => row.item.unread)
    ? `<button type="button" class="ghost" data-event-read-all data-testid="mark-all-read" ${busy ? "disabled" : ""}>Mark all read</button>`
    : "";
  const expedition =
    section === "fleet" && sub === "expeditions" ? expeditionSummaryHtml(view) : "";

  return `
    <section class="panel" data-testid="messages-panel" data-inbox-filter="${legacyFilter}" data-report-category="${reportCategory}" data-messages-tab="${panelTab}" data-message-section="${section}" data-message-sub="${sub}">
      <h2>Messages</h2>
      <div class="inbox-filters message-sections" role="tablist" aria-label="Message sections">${sectionTabs}</div>
      ${
        subTabs
          ? `<div class="inbox-filters report-categories" role="tablist" aria-label="Message categories" data-testid="report-categories">${subTabs}</div>`
          : ""
      }
      ${summary}
      ${expedition}
      <div class="inbox-filters inbox-actions">
        ${markAll}
        ${showDelete ? deleteAllControl(deleteId, deleteCount, busy) : ""}
      </div>
      ${listBody}
      ${renderReportSubwindow(view, busy)}
    </section>`;
}

function messageCardHtml(
  item: InboxItem,
  view: PlayerView,
  busy: boolean,
  starred: boolean,
): string {
  const report =
    item.kind === "combat" ? (view.reports ?? []).find((row) => row.id === item.id) : undefined;
  let combatClasses = "";
  let combatAttr = "";
  if (report) {
    const res = viewerResult(report, view.player.id);
    const pres = resultPresentation(res);
    combatClasses = ` ${pres.className}`;
    combatAttr = ` data-combat-result="${pres.resultAttr}"`;
  }
  const spy =
    item.kind === "spy" ? (view.spyReports ?? []).find((row) => row.id === item.id) : undefined;
  const expedition =
    item.kind === "expedition"
      ? (view.expeditionReports ?? []).find((row) => row.id === item.id)
      : undefined;
  const story = expedition?.firstLaunch
    ? `<div class="first-expedition-story" data-testid="first-expedition-story"><p class="coming-next-kicker">Derelict cache</p><p>${escapeHtml(expedition.summary)}</p></div>`
    : "";
  const openReportBtn =
    item.kind === "combat" || item.kind === "spy" || item.kind === "expedition"
      ? `<button type="button" class="ghost open-report-btn" data-open-report="${escapeAttr(item.kind)}:${escapeAttr(item.id)}" data-testid="open-report-${escapeAttr(item.kind)}-${escapeAttr(item.id)}">Details</button>`
      : "";
  const readBtn = item.unread
    ? `<button type="button" class="ghost message-read" data-event-read="${escapeAttr(item.id)}" data-testid="mark-read-${escapeAttr(item.id)}" ${busy ? "disabled" : ""}>Mark read</button>`
    : "";
  const combatDetails = report
    ? `<details class="inbox-combat-details" data-testid="inbox-combat-details-${escapeAttr(report.id)}"><summary>Battle details</summary>${combatMailBody(report)}${combatReadoutHtml(report, view.player.id)}${shipTotalsTable("Attacker", report.attackerBefore, report.attackerAfter)}${shipTotalsTable("Defender", report.defenderBefore, report.defenderAfter)}${combatBattleExtrasHtml(report)}</details>`
    : "";
  const figures = report ? combatFigures(report) : "";
  const combatPres = report ? resultPresentation(viewerResult(report, view.player.id)) : null;
  const combatRow = report && combatPres ? combatRowHtml(report, combatPres.label, combatPres.resultAttr) : "";
  const combatRowButtons = report ? combatRowButtonsHtml(report) : "";
  const previousSpy = spy ? previousSpyReport(view.spyReports ?? [], spy.id) : null;
  const compareBtn = spy && previousSpy ? spyCompareButton(spy.id, "inbox") : "";
  const comparePanel = spy ? spyComparePanel(view.spyReports ?? [], spy.id, "inbox") : "";
  const spyShareBtn =
    spy && view.alliance
      ? `<span class="spy-share">&nbsp;<button type="button" data-share-intel="${escapeAttr(spy.id)}" data-testid="share-intel-${escapeAttr(spy.id)}">Share with alliance</button></span>`
      : "";
  const spyActions = spy ? spyReportActionsHtml(spy, view, busy) : "";
  const spyDetail = spy ? spyReportDetailsHtml(spy) : "";
  const bucket = inboxBucket(item.kind);
  const sentence = plainSentence(item, view);
  return `<li class="message-card message-row${item.unread ? " message-unread" : " is-read"}${combatClasses}${expedition?.firstLaunch ? " first-expedition-row" : ""}" id="msg-${escapeAttr(item.kind)}-${escapeAttr(item.id)}" data-testid="message-${escapeAttr(item.kind)}-${escapeAttr(item.id)}" data-kind="${escapeAttr(item.kind)}" data-bucket="${bucket}" data-message-sub="${placementForKind(item.kind, item.title).sub}"${combatAttr}${item.unread ? ` data-unread="1" data-message-open="${escapeAttr(item.id)}"` : ""}>
    <div class="message-card-head">
      <img class="message-kind-icon" src="${iconForKind(item.kind)}" alt="" width="28" height="28" />
      <div class="message-card-title"><strong class="message-title">${richText(item.title)}</strong></div>
      <time class="message-when meta" datetime="${escapeAttr(new Date(item.at).toISOString())}">${escapeHtml(fmtWhen(item.at))}</time>
      <button type="button" class="message-delete" data-message-delete="${escapeAttr(item.kind)}:${escapeAttr(item.id)}" data-testid="message-delete-${escapeAttr(item.id)}" aria-label="Delete">✕</button>
    </div>
    ${story || `<p class="meta message-body">${richText(sentence)}</p>`}
    ${combatRow}
    ${figures}
    <div class="message-card-actions">
      <button type="button" class="message-star${starred ? " is-on" : ""}" data-message-star="${escapeAttr(item.id)}" data-testid="message-star-${escapeAttr(item.id)}" aria-pressed="${starred ? "true" : "false"}" aria-label="${starred ? "Unstar" : "Star"}"><img src="${MESSAGE_ICONS.star}" alt="" width="16" height="16" /></button>
      ${openReportBtn}
      ${combatRowButtons}
      ${readBtn}
    </div>
    ${spyActions}
    ${spyShareBtn}
    ${compareBtn}
    ${combatDetails}
    ${spyDetail}
    ${comparePanel}
  </li>`;
}

/** Ids the open tab's Delete all confirm will remove. Starred rows are spared except on Starred. */
export function openTabDeleteIds(view: PlayerView): string[] {
  const stars = browserStars(view.player.id);
  const rows = collectInbox(view).map((item) => ({
    id: item.id,
    sub: placementForKind(item.kind, item.title).sub,
  }));
  return idsForDeleteAll(rows, messageSection, messageSub, stars);
}

/** Mail ids Delete all will remove. Starred mail is spared except on Starred. */
export function openTabMailDeleteIds(playerId: string): string[] {
  const stars = browserStars(playerId);
  if (messageSection === "starred") {
    return commanderMailRows.filter((row) => stars.has(`mail:${row.id}`)).map((row) => row.id);
  }
  if (messageSub !== "mail") return [];
  return commanderMailRows.filter((row) => !stars.has(`mail:${row.id}`)).map((row) => row.id);
}

/** Star or unstar one card. Missing storage counts as not starred. */
export function toggleMessageStar(playerId: string, messageId: string): boolean {
  const storage = typeof localStorage !== "undefined" ? localStorage : null;
  return toggleStar(playerId, messageId, storage);
}
