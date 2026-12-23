import {
  DEFENSE_ORDER,
  DEFENSES,
  FIELD_BAND,
  FIELD_CENTER_BY_SLOT,
  FIELD_MIN,
  MAP_SYSTEMS,
  moonChanceLabel,
  moonChancePercent,
  SHIP_ORDER,
  SHIPS,
  ALLIANCE_MARKER_NOTE_MAX,
  productionMultForSlot,
  temperatureKForSlot,
  scannerSystemSpans,
  systemCoveredByScanner,
  type CombatReport,
  type CombatRoundLog,
  type DefenseStock,
  type FleetShips,
  type GalaxyAllianceMarkerView,
  type PlayerView,
} from "@starhold/game";
import { fmt, fmtCompact, fmtCoords, fmtCoordsLink, fmtEta, remainingSeconds } from "./format";
import { planetDiscHtml } from "./planet-disc";
import { escapeAttr, escapeHtml } from "./render-escape";
import { commanderNameButton, commanderNoteMarkHtml, uniqueCommanderId } from "./commander-dossier";
import { browserCommanderNotesStorage, commanderNotesById } from "../commander-notes";
import { formatBossCountdown } from "./season-boss";
import { infoTooltip } from "./render-tooltips";
import {
  browserFavoriteStorage,
  favoriteId,
  loadGalaxyFavorites,
  type GalaxyFavorite,
} from "../galaxy-favorites";
import { galaxyFlightLayerHtml } from "../fleet-flight";
import { galaxyShortcutHintHtml } from "../keyboard-shortcut-map";
import {
  nearbySystemNumbers,
  orbitPoint,
  systemInScannerRange,
  type ScannerMoonCoords,
} from "../galaxy-orbit";
import { prefersReducedMotion } from "./reduced-motion";
import { loadGalaxyView, type GalaxyViewMode } from "../galaxy-view";
import {
  browserQuickShipStorage,
  loadQuickExpeditionShipTypes,
  movableQuickShipIds,
  openExpeditionLaunchSlots,
  quickExpeditionPickerOpen,
} from "../quick-expedition-ships";
import {
  galaxySheetOpenForMini,
  galaxySheetOpenForSlot,
} from "./galaxy-action-sheet";
import {
  galaxyPinNoteDraft,
  galaxyPinNoteOpen,
  galaxyPinPopoverOpen,
} from "./galaxy-pins";

function inactivityTitle(mark: "i" | "I"): string {
  switch (mark) {
    case "i":
      return "Inactive for 7 days or more";
    case "I":
      return "Inactive for 28 days or more";
    default: {
      const unexpected: never = mark;
      return unexpected;
    }
  }
}

type GalaxyStatusKind = "own" | "foreign" | "open" | "inactive" | "long-inactive";

function galaxyStatusKind(input: {
  isOwn: boolean;
  named: boolean;
  inactivity?: "i" | "I";
}): GalaxyStatusKind {
  if (input.isOwn) return "own";
  if (input.inactivity === "I") return "long-inactive";
  if (input.inactivity === "i") return "inactive";
  if (input.named) return "foreign";
  return "open";
}

function galaxyStatusLabel(kind: GalaxyStatusKind): string {
  switch (kind) {
    case "own":
      return "Yours";
    case "long-inactive":
      return "Long inactive";
    case "inactive":
      return "Inactive";
    case "foreign":
      return "Foreign";
    case "open":
      return "Open";
    default: {
      const unexpected: never = kind;
      return unexpected;
    }
  }
}

function galaxyStatusHtml(
  testId: string,
  kind: GalaxyStatusKind,
  pinned: boolean,
  inactivity?: "i" | "I",
): string {
  let text = galaxyStatusLabel(kind);
  if (kind === "own" && inactivity === "I") text = "Yours · Long inactive";
  else if (kind === "own" && inactivity === "i") text = "Yours · Inactive";
  if (pinned) text = `${text} · Pinned`;
  return `<span class="galaxy-status galaxy-status-${kind}" data-testid="${escapeAttr(testId)}">${text}</span>`;
}

function galaxySlotFlags(input: {
  typeClass: string;
  pinned: boolean;
  inactivity?: "i" | "I";
  debris: boolean;
  mini?: boolean;
}): string {
  return [
    "galaxy-slot",
    input.mini ? "galaxy-slot-mini" : "",
    input.typeClass,
    input.pinned ? "galaxy-slot-marked" : "",
    input.inactivity === "I"
      ? "galaxy-slot-long-inactive"
      : input.inactivity === "i"
        ? "galaxy-slot-inactive"
        : "",
    input.debris ? "galaxy-slot-debris" : "",
  ]
    .filter((part) => part.length > 0)
    .join(" ");
}

function galaxyInactivityBadge(mark: "i" | "I" | undefined, testId: string): string {
  if (mark !== "i" && mark !== "I") return "";
  const title = inactivityTitle(mark);
  return `<abbr class="galaxy-inactive" data-testid="${escapeAttr(testId)}" title="${escapeAttr(title)}" aria-label="${escapeAttr(title)}">${mark}</abbr>`;
}

const GALAXY_KIND_OWN = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><circle cx="8" cy="8" r="5.4" fill="currentColor"/><circle cx="8" cy="8" r="2" fill="#0f1a24"/></svg>`;
const GALAXY_KIND_OTHER = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><circle cx="8" cy="5.2" r="2.1" fill="currentColor"/><path d="M3.6 12.4c.8-2.2 2.3-3.2 4.4-3.2s3.6 1 4.4 3.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const GALAXY_KIND_MARKED = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 1.6 14.2 8 8 14.4 1.8 8Z" fill="currentColor"/></svg>`;
const GALAXY_GLYPH_MOON = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M9.2 2.2a5.4 5.4 0 1 0 4.6 8.2 4.4 4.4 0 0 1-4.6-8.2Z" fill="currentColor"/></svg>`;
const GALAXY_GLYPH_DEBRIS = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><circle cx="4" cy="8" r="1.5" fill="currentColor"/><circle cx="8.5" cy="5" r="1.2" fill="currentColor"/><circle cx="11.5" cy="10" r="1.6" fill="currentColor"/></svg>`;
const GALAXY_GLYPH_PIRATE = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 1.8 14 13.2H2Z" fill="currentColor"/></svg>`;
const GALAXY_GLYPH_ALIEN = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 1.8 13.4 5v6L8 14.2 2.6 11V5Z" fill="currentColor"/></svg>`;
const GALAXY_GLYPH_IDLE = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><circle cx="8" cy="8" r="5.2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 4.8V8l2.3 1.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
const GALAXY_GLYPH_STAR = `<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 1.6 9.8 6h4.6L11 8.8l1.2 4.6L8 10.8 3.8 13.4 5 8.8 1.6 6h4.6Z" fill="currentColor"/></svg>`;

function galaxyKindIcon(kind: "own" | "foreign" | "marked", slot: number): string {
  const label =
    kind === "own" ? "Your colony" : kind === "foreign" ? "Other commander" : "Marked slot";
  const svg = kind === "own" ? GALAXY_KIND_OWN : kind === "foreign" ? GALAXY_KIND_OTHER : GALAXY_KIND_MARKED;
  return `<span class="galaxy-kind-icon galaxy-kind-${kind}" data-testid="galaxy-kind-${kind}-${slot}" role="img" aria-label="${label}">${svg}</span>`;
}

function galaxyMiniBadge(
  testId: string,
  cls: string,
  label: string,
  icon: string,
  text: string,
): string {
  return `<span class="galaxy-mini-badge ${cls}" data-testid="${escapeAttr(testId)}" aria-label="${escapeAttr(label)}"><span class="galaxy-badge-glyph" aria-hidden="true">${icon}</span>${escapeHtml(text)}</span>`;
}

/** Compact row badges. Status text stays a separate span so existing labels are unchanged. */
function galaxyMiniBadges(input: {
  slot: number;
  isOwn: boolean;
  foreign: boolean;
  pinned: boolean;
  hasMoon: boolean;
  debris: { metal: number; crystal: number } | null;
  activity: string | null | undefined;
  inactivity?: "i" | "I";
  favorite: boolean;
}): string {
  const slot = input.slot;
  const parts: string[] = [];
  if (input.isOwn) parts.push(galaxyKindIcon("own", slot));
  else if (input.foreign) parts.push(galaxyKindIcon("foreign", slot));
  if (input.pinned) parts.push(galaxyKindIcon("marked", slot));
  if (input.hasMoon) {
    parts.push(
      galaxyMiniBadge(
        `galaxy-badge-moon-${slot}`,
        "galaxy-badge-moon",
        "Moon",
        GALAXY_GLYPH_MOON,
        "Moon",
      ),
    );
  }
  const debris = input.debris;
  const hasDebris = Boolean(debris && (debris.metal > 0 || debris.crystal > 0));
  if (hasDebris && debris) {
    const chance = moonChanceLabel(debris);
    const chancePct = moonChancePercent({
      metal: debris.metal,
      crystal: debris.crystal,
      deuterium: 0,
    });
    parts.push(
      galaxyMiniBadge(
        `galaxy-badge-debris-${slot}`,
        "galaxy-badge-debris",
        `Debris ${fmt(debris.metal)} metal, ${fmt(debris.crystal)} crystal`,
        GALAXY_GLYPH_DEBRIS,
        "Debris",
      ),
    );
    parts.push(
      galaxyMiniBadge(
        `galaxy-badge-moon-chance-${slot}`,
        "galaxy-badge-moon-chance",
        chance,
        GALAXY_GLYPH_MOON,
        `${fmt(chancePct)}%`,
      ),
    );
  }
  if (input.activity === "pirate") {
    parts.push(
      galaxyMiniBadge(
        `galaxy-badge-pirate-${slot}`,
        "galaxy-badge-pirate",
        "Pirate base",
        GALAXY_GLYPH_PIRATE,
        "Pirate",
      ),
    );
  } else if (input.activity === "alien") {
    parts.push(
      galaxyMiniBadge(
        `galaxy-badge-alien-${slot}`,
        "galaxy-badge-alien",
        "Alien base",
        GALAXY_GLYPH_ALIEN,
        "Alien",
      ),
    );
  }
  if (input.inactivity === "i" || input.inactivity === "I") {
    const long = input.inactivity === "I";
    parts.push(
      galaxyMiniBadge(
        `galaxy-badge-inactive-${slot}`,
        long ? "galaxy-badge-long-inactive" : "galaxy-badge-inactive",
        long ? "Inactive for 28 days or more" : "Inactive for 7 days or more",
        GALAXY_GLYPH_IDLE,
        long ? "28d+" : "7d+",
      ),
    );
  }
  if (input.activity === "planet" && input.inactivity !== "i" && input.inactivity !== "I") {
    parts.push(
      galaxyMiniBadge(
        `galaxy-activity-${slot}`,
        "galaxy-badge-active",
        "Recent visit",
        GALAXY_GLYPH_IDLE,
        "Active",
      ),
    );
  }
  if (input.favorite) {
    parts.push(
      galaxyMiniBadge(
        `galaxy-badge-favorite-${slot}`,
        "galaxy-badge-favorite",
        "Favorite",
        GALAXY_GLYPH_STAR,
        "Saved",
      ),
    );
  }
  if (parts.length === 0) return "";
  return `<span class="galaxy-mini-badges" data-testid="galaxy-badges-${slot}">${parts.join("")}</span>`;
}

function unitLossLine(
  ships: Partial<FleetShips> | undefined,
  defenses?: Partial<DefenseStock>,
): string {
  const parts: string[] = [];
  for (const id of SHIP_ORDER) {
    const n = ships?.[id] ?? 0;
    if (n > 0) parts.push(`${fmt(n)}× ${escapeHtml(SHIPS[id].name)}`);
  }
  if (defenses) {
    for (const id of DEFENSE_ORDER) {
      const n = defenses[id] ?? 0;
      if (n > 0) parts.push(`${fmt(n)}× ${escapeHtml(DEFENSES[id].name)}`);
    }
  }
  return parts.length ? parts.join(", ") : "none";
}

/** One playback step. Named so the inbox and the public page stay in sync. */
export const BATTLE_REPLAY_STEP_MS = 800;

type ReplayState = { round: number; playing: boolean };

/** Report id → open round and play/pause. Survives a background poll remount. */
const openReplay = new Map<string, ReplayState>();
const replayRounds = new Map<string, number[]>();
let reducedMotionOverride: boolean | null = null;
let replayPaint: () => void = () => {};
let replayClock: ReturnType<typeof setInterval> | null = null;

export function bindBattleReplayPaint(fn: () => void): void {
  replayPaint = fn;
}

export function notifyBattleReplayPaint(): void {
  replayPaint();
}

export function setBattleReplayReducedMotionForTests(next: boolean | null): void {
  reducedMotionOverride = next;
}

export function battleReplayReducedMotion(): boolean {
  if (reducedMotionOverride != null) return reducedMotionOverride;
  if (typeof matchMedia !== "function") return false;
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function rememberRounds(reportId: string, rounds: number[]): void {
  replayRounds.set(reportId, rounds);
}

function stopClockIfIdle(): void {
  if ([...openReplay.values()].some((state) => state.playing)) return;
  if (replayClock != null) {
    clearInterval(replayClock);
    replayClock = null;
  }
}

function ensureClock(): void {
  if (replayClock != null || typeof window === "undefined") return;
  replayClock = setInterval(() => {
    if (!advancePlayingReplays()) {
      stopClockIfIdle();
      return;
    }
    notifyBattleReplayPaint();
  }, BATTLE_REPLAY_STEP_MS);
}

export function battleReplayRound(reportId: string): number | null {
  const state = openReplay.get(reportId);
  return state ? state.round : null;
}

export function battleReplayPlaying(reportId: string): boolean {
  return openReplay.get(reportId)?.playing ?? false;
}

export function toggleBattleReplay(reportId: string, firstRound: number): void {
  if (openReplay.has(reportId)) openReplay.delete(reportId);
  else openReplay.set(reportId, { round: firstRound, playing: false });
  stopClockIfIdle();
}

/** Manual round pick. Pauses so a tab click does not keep autoplay running. */
export function setBattleReplayRound(reportId: string, round: number): void {
  openReplay.set(reportId, { round, playing: false });
  stopClockIfIdle();
}

export function playBattleReplay(reportId: string): void {
  const rounds = replayRounds.get(reportId) ?? [];
  const current = openReplay.get(reportId);
  const round = current?.round ?? rounds[0] ?? 1;
  if (battleReplayReducedMotion()) {
    openReplay.set(reportId, { round, playing: false });
    stopClockIfIdle();
    return;
  }
  const playing = rounds.length > 1;
  openReplay.set(reportId, { round, playing });
  if (playing) ensureClock();
  else stopClockIfIdle();
}

export function pauseBattleReplay(reportId: string): void {
  const current = openReplay.get(reportId);
  if (!current) return;
  openReplay.set(reportId, { round: current.round, playing: false });
  stopClockIfIdle();
}

export function restartBattleReplay(reportId: string): void {
  const current = openReplay.get(reportId);
  const first = replayRounds.get(reportId)?.[0] ?? current?.round ?? 1;
  openReplay.set(reportId, {
    round: first,
    playing: current?.playing ?? false,
  });
}

/** Advance every playing report by one stored round. Returns whether any moved. */
export function advancePlayingReplays(): boolean {
  let changed = false;
  for (const [id, state] of openReplay) {
    if (!state.playing) continue;
    const rounds = replayRounds.get(id);
    if (!rounds || rounds.length < 2) continue;
    const index = rounds.indexOf(state.round);
    const next = rounds[(index < 0 ? 0 : index + 1) % rounds.length]!;
    if (next === state.round) continue;
    openReplay.set(id, { round: next, playing: true });
    changed = true;
  }
  return changed;
}

export function resetBattleReplayForTests(): void {
  openReplay.clear();
  replayRounds.clear();
  reducedMotionOverride = null;
  if (replayClock != null) {
    clearInterval(replayClock);
    replayClock = null;
  }
}

function shieldValue(
  round: CombatRoundLog,
  side: "attacker" | "defender",
): number {
  const value = round.shieldsAbsorbed?.[side];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function roundPaneHtml(round: CombatRoundLog, active: boolean): string {
  const debris =
    (round.debrisThisRound?.metal ?? 0) + (round.debrisThisRound?.crystal ?? 0);
  const attackerShield = shieldValue(round, "attacker");
  const defenderShield = shieldValue(round, "defender");
  const absorbed = attackerShield + defenderShield > 0;
  return `
    <div class="battle-round${active ? " is-active" : ""}" data-battle-round="${round.round}" ${active ? "" : "hidden"} data-testid="battle-round-${round.round}">
      <p class="meta"><strong>Round ${fmt(round.round)}</strong></p>
      <div class="battle-stage" data-testid="battle-fire-${round.round}" aria-hidden="true">
        <span class="battle-wing">Attack</span>
        <span class="battle-bolt"></span>
        <span class="battle-wing">Defense</span>
      </div>
      <p class="meta battle-shield${absorbed ? " has-absorb" : ""}" data-testid="battle-shields-${round.round}">Shields absorbed: attacker ${fmt(attackerShield)}, defender ${fmt(defenderShield)}</p>
      <p class="meta battle-loss">Attacker losses: ${unitLossLine(round.attackerLosses.ships)}</p>
      <p class="meta battle-loss">Defender losses: ${unitLossLine(round.defenderLosses.ships, round.defenderLosses.defenses)}</p>
      ${
        debris > 0
          ? `<p class="meta">Round debris: ${fmt(round.debrisThisRound.metal)}/${fmt(round.debrisThisRound.crystal)}</p>`
          : `<p class="meta">Round debris: none</p>`
      }
    </div>
  `;
}

export function battleReplayHtml(report: {
  id: string;
  roundLog?: CombatRoundLog[];
}): string {
  const log = report.roundLog ?? [];
  if (!log.length) {
    return `<p class="hint" data-testid="battle-replay-legacy">Summary only — older reports have no round replay.</p>`;
  }
  const rounds = log.map((round) => round.round);
  rememberRounds(report.id, rounds);
  const stored = openReplay.get(report.id)?.round;
  const selected = stored != null && rounds.includes(stored) ? stored : rounds[0]!;
  const playing = openReplay.get(report.id)?.playing ?? false;
  const reduced = battleReplayReducedMotion();
  const tabs = log
    .map(
      (round) =>
        `<button type="button" class="battle-round-tab${round.round === selected ? " is-active" : ""}" data-battle-round-tab="${round.round}" data-testid="battle-round-tab-${round.round}">R${fmt(round.round)}</button>`,
    )
    .join("");
  const panes = log
    .map((round) => roundPaneHtml(round, round.round === selected))
    .join("");
  return `
    <div class="battle-replay" data-testid="battle-replay" data-battle-report="${escapeAttr(report.id)}" data-playing="${playing ? "1" : "0"}"${reduced ? ` data-reduced-motion="1"` : ""}>
      <div class="battle-replay-controls">
        <button type="button" data-battle-replay-play="${escapeAttr(report.id)}" data-testid="battle-replay-play" aria-pressed="${playing ? "true" : "false"}">Play</button>
        <button type="button" data-battle-replay-pause="${escapeAttr(report.id)}" data-testid="battle-replay-pause">Pause</button>
        <button type="button" data-battle-replay-restart="${escapeAttr(report.id)}" data-testid="battle-replay-restart">Restart</button>
      </div>
      ${reduced ? `<p class="hint" data-testid="battle-replay-reduced">Motion reduced. Use the round tabs.</p>` : ""}
      <div class="battle-round-tabs" role="tablist">${tabs}</div>
      ${panes}
    </div>
  `;
}

/** Share + round replay controls (Fleet list and Messages inbox). */
export function combatBattleExtrasHtml(report: CombatReport): string {
  const firstRound = report.roundLog?.[0]?.round ?? 1;
  const open = openReplay.has(report.id);
  return `
    <div class="battle-report-actions">
      ${report.shareCode ? `<button type="button" class="ghost" data-copy-battle-share="${escapeAttr(report.id)}" data-testid="copy-battle-share-${escapeAttr(report.id)}">Copy share</button>` : ""}
    </div>
    <details class="battle-report-details" data-battle-report="${escapeAttr(report.id)}" data-testid="battle-details-${escapeAttr(report.id)}"${open ? " open" : ""}>
      <summary data-battle-replay-summary="${escapeAttr(report.id)}" data-first-round="${firstRound}">Replay rounds</summary>
      ${battleReplayHtml(report)}
    </details>
  `;
}

export function sensorContactsHtml(
  contacts: PlayerView["sensorContacts"],
  roster: PlayerView["roster"],
  now: number,
): string {
  if (!contacts?.length) {
    return "";
  }
  const nameFor = (playerId: string) =>
    roster.find((r) => r.id === playerId)?.name ?? "commander";
  return `
    <h3 class="subhead">Sensor contacts</h3>
    <ul class="roster" data-testid="sensor-contacts">
      ${contacts
        .map((f) => {
          const ships = SHIP_ORDER.filter((id) => (f.ships[id] ?? 0) > 0)
            .map((id) => `${fmt(f.ships[id] ?? 0)}× ${SHIPS[id].name}`)
            .join(", ");
          return `<li data-testid="sensor-${f.id}"><span>${escapeHtml(nameFor(f.ownerPlayerId))} ${escapeHtml(f.mission)} → ${fmtCoordsLink(f.targetCoords)}<br/><span class="meta">${escapeHtml(ships)}</span></span><span>${fmtEta(remainingSeconds(f.arrivesAt, now))}</span></li>`;
        })
        .join("")}
    </ul>
  `;
}

export function hostileInboundHtml(
  contacts: PlayerView["hostileInbound"],
  roster: PlayerView["roster"],
  now: number,
): string {
  if (!contacts?.length) {
    return "";
  }
  const nameFor = (playerId: string) =>
    roster.find((r) => r.id === playerId)?.name ?? "commander";
  return `
    <h3 class="subhead">Hostile inbound</h3>
    <ul class="roster" data-testid="hostile-inbound">
      ${contacts
        .map((f) => {
          const ships = SHIP_ORDER.filter((id) => (f.ships[id] ?? 0) > 0)
            .map((id) => `${fmt(f.ships[id] ?? 0)}× ${SHIPS[id].name}`)
            .join(", ");
          return `<li data-testid="inbound-${f.id}"><span>${escapeHtml(nameFor(f.ownerPlayerId))} ${escapeHtml(f.mission)} → ${fmtCoordsLink(f.targetCoords)}<br/><span class="meta">${escapeHtml(ships)}</span></span><span>${fmtEta(remainingSeconds(f.arrivesAt, now))}</span></li>`;
        })
        .join("")}
    </ul>
  `;
}

/** Harvest control for a slot that actually holds metal or crystal debris. */
function galaxyDebrisControl(
  slot: number,
  debris: { metal: number; crystal: number } | null,
  busy: boolean,
): string {
  if (!debris || (debris.metal <= 0 && debris.crystal <= 0)) return "";
  return `<button type="button" class="galaxy-debris-badge" data-galaxy-harvest="${slot}" data-testid="galaxy-debris-${slot}" title="Harvest debris" aria-label="Harvest debris" ${busy ? "disabled" : ""}>debris ${fmt(debris.metal)}/${fmt(debris.crystal)} · ${escapeHtml(moonChanceLabel(debris))}</button>`;
}

const GALAXY_QUICK_SPY = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="2.2" fill="currentColor"/><path d="M1.8 8c1.6-2.6 3.7-3.8 6.2-3.8S12.6 5.4 14.2 8c-1.6 2.6-3.7 3.8-6.2 3.8S3.4 10.6 1.8 8Z" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>`;
const GALAXY_QUICK_ATTACK = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 13.2 8.2 3.4 13 13.2H3Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.2 6.4v3.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
const GALAXY_QUICK_MESSAGE = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.2 3.4h11.6v7.2H6.2L3 13.2V10.6H2.2Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
const GALAXY_QUICK_RECYCLE = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 2.4 10.2 5H9.2a4.2 4.2 0 1 1-1.3 3.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function galaxyQuickButton(
  attrs: string,
  label: string,
  icon: string,
  busy: boolean,
): string {
  return `<button type="button" class="galaxy-quick" ${attrs} title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}" ${busy ? "disabled" : ""}>${icon}</button>`;
}

/** Icon actions that stay on the row. The action sheet keeps the labeled buttons. */
function galaxyRowQuickActions(input: {
  slot: number;
  foreignPlanet: boolean;
  debris: boolean;
  busy: boolean;
}): string {
  const buttons: string[] = [];
  if (input.foreignPlanet) {
    buttons.push(
      galaxyQuickButton(
        `data-galaxy-spy="${input.slot}" data-testid="galaxy-quick-spy-${input.slot}"`,
        "Spy",
        GALAXY_QUICK_SPY,
        input.busy,
      ),
    );
    buttons.push(
      galaxyQuickButton(
        `data-galaxy-message="${input.slot}" data-testid="galaxy-quick-message-${input.slot}"`,
        "Message",
        GALAXY_QUICK_MESSAGE,
        input.busy,
      ),
    );
    buttons.push(
      galaxyQuickButton(
        `data-galaxy-attack="${input.slot}" data-testid="galaxy-quick-attack-${input.slot}"`,
        "Attack",
        GALAXY_QUICK_ATTACK,
        input.busy,
      ),
    );
  }
  if (input.debris) {
    buttons.push(
      galaxyQuickButton(
        `data-galaxy-harvest="${input.slot}" data-testid="galaxy-quick-recycle-${input.slot}"`,
        "Recycle debris",
        GALAXY_QUICK_RECYCLE,
        input.busy,
      ),
    );
  }
  if (buttons.length === 0) return "";
  return `<span class="galaxy-quick-actions">${buttons.join("")}</span>`;
}

function galaxyDebrisNote(
  debris: { metal: number; crystal: number } | null,
): string {
  if (!debris || (debris.metal <= 0 && debris.crystal <= 0)) return "";
  return `<span class="galaxy-debris-note"> · debris ${fmt(debris.metal)}/${fmt(debris.crystal)}</span>`;
}

function galaxyActionSheetHtml(input: {
  id: string;
  titleId: string;
  title: string;
  open: boolean;
  testId: string;
  body: string;
}): string {
  const hidden = input.open ? "" : " hidden";
  const modal = input.open ? ` aria-modal="true"` : "";
  const id = escapeAttr(input.id);
  const titleId = escapeAttr(input.titleId);
  const testId = escapeAttr(input.testId);
  return `<div class="galaxy-action-sheet" id="${id}" role="dialog"${modal} aria-labelledby="${titleId}" data-testid="${testId}"${hidden}><button type="button" class="galaxy-action-sheet-backdrop" data-galaxy-sheet-close aria-label="Close actions"></button><div class="galaxy-action-sheet-panel"><div class="galaxy-action-sheet-bar"><h3 class="galaxy-action-sheet-title" id="${titleId}">${input.title}</h3><button type="button" class="galaxy-action-sheet-close" data-galaxy-sheet-close data-testid="${testId}-close">Close</button></div><div class="galaxy-action-sheet-actions">${input.body}</div></div></div>`;
}

function galaxyViewToggleHtml(mode: GalaxyViewMode): string {
  return `<div class="galaxy-view-toggle" data-testid="galaxy-view-toggle" role="group" aria-label="Galaxy view"><button type="button" data-galaxy-view="map" data-testid="galaxy-view-map" aria-pressed="${mode === "map" ? "true" : "false"}">Map</button><button type="button" data-galaxy-view="list" data-testid="galaxy-view-list" aria-pressed="${mode === "list" ? "true" : "false"}">List</button></div>`;
}

function nearbySystemsStripHtml(
  galaxy: number,
  system: number,
  moons: readonly ScannerMoonCoords[] | null | undefined,
  busy: boolean,
): string {
  const items = nearbySystemNumbers(system)
    .map((nearby) => {
      const current = nearby === system;
      const scanned = systemInScannerRange(moons, galaxy, nearby);
      const cls = [
        "galaxy-nearby-item",
        current ? "is-current" : "",
        scanned ? "is-scanned" : "",
      ]
        .filter((part) => part.length > 0)
        .join(" ");
      const currentAttr = current ? ` aria-current="true"` : "";
      const scanAttr = scanned ? ` data-scanner="1" title="In scanner range"` : "";
      return `<button type="button" class="${cls}" data-galaxy-nearby="${nearby}" data-testid="galaxy-nearby-${nearby}"${currentAttr}${scanAttr}${busy ? " disabled" : ""}>${fmt(nearby)}</button>`;
    })
    .join("");
  return `<div class="galaxy-nearby-strip" data-testid="galaxy-nearby-strip" role="navigation" aria-label="Nearby systems">${items}</div>`;
}

function orbitalMapHtml(bodies: string, system: number, flights: string): string {
  return `<div class="galaxy-orbital-map" data-testid="galaxy-orbital-map" role="group" aria-label="System ${fmt(system)} orbital map"><div class="galaxy-orbit-star" data-testid="galaxy-orbit-star" aria-hidden="true"></div><div class="galaxy-orbit-ring galaxy-orbit-ring-inner" style="--ring:22%" data-testid="galaxy-orbit-ring-inner"></div><div class="galaxy-orbit-ring galaxy-orbit-ring-outer" style="--ring:38%" data-testid="galaxy-orbit-ring-outer"></div>${flights}${bodies}</div>`;
}

/**
 * Typical field band `rollPlanetFields` draws from this slot.
 * Low end is floored at FIELD_MIN. The universe seed is not applied,
 * so this is the band, not one planet's rolled cap.
 */
function typicalFieldBand(slot: number): { low: number; high: number } {
  const center = FIELD_CENTER_BY_SLOT[slot] ?? FIELD_CENTER_BY_SLOT[8]!;
  return {
    low: Math.max(FIELD_MIN, center - FIELD_BAND),
    high: Math.max(FIELD_MIN, center + FIELD_BAND),
  };
}

/** Client-only colony scouting line. Numbers come from the slot, not the poll. */
function emptySlotClimateHtml(slot: number): string {
  const temp = temperatureKForSlot(slot);
  const mult = productionMultForSlot(slot);
  const band = typicalFieldBand(slot);
  const text = `Temp ${fmt(temp)} K · metal ×${mult.metal.toFixed(2)} · crystal ×${mult.crystal.toFixed(2)} · deuterium ×${mult.deuterium.toFixed(2)} · energy ×${mult.energy.toFixed(2)} · fields ${fmt(band.low)}–${fmt(band.high)}`;
  return `<span class="galaxy-slot-climate" data-testid="galaxy-slot-climate-${slot}">${text}</span>`;
}

function scannerOverlayHtml(view: PlayerView): {
  hint: string;
  mark: string;
  inRange: boolean;
} {
  const moons = view.scannerMoons ?? [];
  const spans = scannerSystemSpans(moons, view.galaxy.galaxy);
  const inRange = systemCoveredByScanner(
    moons,
    view.galaxy.galaxy,
    view.galaxy.system,
  );
  if (spans.length === 0) return { hint: "", mark: "", inRange: false };
  const parts = spans.map((span) =>
    span.from === span.to ? String(span.from) : `${span.from}–${span.to}`,
  );
  const label =
    spans.length === 1 && spans[0]!.from === spans[0]!.to
      ? `Scanner: system ${parts[0]}`
      : `Scanner: systems ${parts.join(", ")}`;
  const hint = `<p class="hint galaxy-scanner-range" data-testid="galaxy-scanner-range">${escapeHtml(label)}</p>`;
  const mark = inRange
    ? `<span class="chip chip-scanner" data-testid="galaxy-scanner-mark">In scanner range</span>`
    : "";
  return { hint, mark, inRange };
}

function galaxyEventBanner(view: PlayerView): string {
  const event = view.galaxyEvent;
  if (!event) return "";
  const viewing = view.galaxy?.galaxy;
  if (viewing === event.galaxy) {
    const effect =
      event.type === "meteor_shower"
        ? "Debris from fights in this galaxy is 50% higher."
        : "Ship shields in this galaxy are 20% weaker.";
    const left =
      typeof view.now === "number" && Number.isFinite(view.now)
        ? ` ${formatBossCountdown(event.endsAt, view.now)} left.`
        : "";
    return `<div class="galaxy-event-banner" data-testid="galaxy-event-banner"><p>${escapeHtml(event.label)} in galaxy ${fmt(event.galaxy)}. ${escapeHtml(effect)}${left}</p></div>`;
  }
  return `<p class="hint galaxy-event-elsewhere" data-testid="galaxy-event-elsewhere">${escapeHtml(event.label)} is in galaxy ${fmt(event.galaxy)}.</p>`;
}

function galaxyFavoriteStarHtml(
  id: string,
  pressed: boolean,
  busy: boolean,
  testId: string,
): string {
  const label = pressed ? "Remove from favorites" : "Save to favorites";
  return `<button type="button" class="galaxy-favorite-star${pressed ? " is-on" : ""}" data-galaxy-favorite="${escapeAttr(id)}" data-testid="${escapeAttr(testId)}" aria-pressed="${pressed ? "true" : "false"}" aria-label="${label}" ${busy ? "disabled" : ""}>${pressed ? "★" : "☆"}</button>`;
}

function favoriteCoordsLabel(fav: GalaxyFavorite): string {
  return fav.slot == null
    ? `${fav.galaxy}:${fav.system}`
    : `${fav.galaxy}:${fav.system}:${fav.slot}`;
}

function galaxyFavoritesListHtml(favorites: readonly GalaxyFavorite[], busy: boolean): string {
  const body =
    favorites.length === 0
      ? `<p class="hint" data-testid="galaxy-favorites-empty">No saved spots yet. Star a system or an occupied planet.</p>`
      : `<ul class="galaxy-favorites-list">${favorites
          .map((fav) => {
            const id = favoriteId(fav);
            const coords = escapeHtml(favoriteCoordsLabel(fav));
            return `<li class="galaxy-favorite-row" data-testid="galaxy-favorite-${escapeAttr(id)}"><button type="button" class="galaxy-favorite-jump" data-galaxy-favorite-jump="${escapeAttr(id)}" data-testid="galaxy-favorite-jump-${escapeAttr(id)}" aria-label="Jump to ${coords}" ${busy ? "disabled" : ""}>${coords}</button><input type="text" class="galaxy-favorite-label" maxlength="32" data-galaxy-favorite-label="${escapeAttr(id)}" data-testid="galaxy-favorite-label-${escapeAttr(id)}" value="${escapeAttr(fav.label)}" aria-label="Favorite label" placeholder="Label" autocomplete="off" ${busy ? "disabled" : ""} /><button type="button" class="galaxy-favorite-remove" data-galaxy-favorite-remove="${escapeAttr(id)}" data-testid="galaxy-favorite-remove-${escapeAttr(id)}" aria-label="Remove favorite" ${busy ? "disabled" : ""}>Remove</button></li>`;
          })
          .join("")}</ul>`;
  return `<section class="galaxy-favorites" data-testid="galaxy-favorites"><h3 class="subhead">Favorites</h3>${body}</section>`;
}

function hasMarkerPin(marker: GalaxyAllianceMarkerView | null | undefined): boolean {
  return Boolean(marker && (marker.id || marker.note || marker.markedBy));
}

function markerCanRemove(view: PlayerView, markerId: string | undefined): boolean {
  if (!markerId || !view.alliance || !view.player) return false;
  const row = view.alliance.markers?.find((marker) => marker.id === markerId);
  if (!row) return false;
  const role = view.alliance.myRole;
  return (
    row.createdByPlayerId === view.player.id ||
    role === "founder" ||
    role === "officer"
  );
}

function galaxyPinControl(
  view: PlayerView,
  slot: number,
  marker: GalaxyAllianceMarkerView | null | undefined,
  busy: boolean,
): string {
  if (!view.alliance) return "";
  const pinned = hasMarkerPin(marker);
  const open = galaxyPinNoteOpen() === slot;
  const disabled = busy ? "disabled" : "";
  if (open) {
    const draft = galaxyPinNoteDraft(slot) ?? (pinned ? marker?.note ?? "" : "");
    const remove =
      pinned && markerCanRemove(view, marker?.id)
        ? `<button type="button" data-alliance-marker-remove="${escapeAttr(marker?.id ?? "")}" data-testid="galaxy-pin-remove-${slot}" ${disabled}>Remove pin</button>`
        : "";
    return `<span class="galaxy-pin-tools" data-testid="galaxy-pin-tools-${slot}"><input type="text" class="galaxy-pin-note" maxlength="${ALLIANCE_MARKER_NOTE_MAX}" data-galaxy-pin-note="${slot}" data-testid="galaxy-pin-note-${slot}" value="${escapeAttr(draft)}" aria-label="Pin note" placeholder="Siege window" autocomplete="off" ${disabled} /><button type="button" class="galaxy-pin-btn" data-galaxy-pin-save="${slot}" data-testid="galaxy-pin-save-${slot}" ${disabled}>Save pin</button><button type="button" class="galaxy-pin-btn" data-galaxy-pin-toggle="${slot}" data-testid="galaxy-pin-toggle-${slot}" aria-expanded="true" ${disabled}>Cancel</button>${remove}</span>`;
  }
  if (pinned) {
    const remove = markerCanRemove(view, marker?.id)
      ? `<button type="button" class="galaxy-pin-btn" data-alliance-marker-remove="${escapeAttr(marker?.id ?? "")}" data-testid="galaxy-pin-remove-${slot}" ${disabled}>Remove pin</button>`
      : "";
    return `<span class="galaxy-pin-tools" data-testid="galaxy-pin-tools-${slot}"><button type="button" class="galaxy-pin-btn" data-galaxy-pin-toggle="${slot}" data-testid="galaxy-pin-toggle-${slot}" aria-expanded="false" ${disabled}>Edit pin</button>${remove}</span>`;
  }
  return `<span class="galaxy-pin-tools" data-testid="galaxy-pin-tools-${slot}"><button type="button" class="galaxy-pin-btn" data-galaxy-pin-toggle="${slot}" data-testid="galaxy-pin-toggle-${slot}" aria-expanded="false" ${disabled}>Pin</button></span>`;
}

function galaxyPinPopover(
  slot: number,
  marker: GalaxyAllianceMarkerView | null | undefined,
): string {
  if (!marker || !galaxyPinPopoverOpen(slot)) return "";
  const bits: string[] = [];
  if (hasMarkerPin(marker)) {
    const line = marker.note
      ? `${marker.note} — marked by ${marker.markedBy ?? "alliance"}`
      : `Marked by ${marker.markedBy ?? "alliance"}`;
    bits.push(`<p>${escapeHtml(line)}</p>`);
  }
  if (marker.intelSummary) {
    bits.push(
      `<p data-testid="galaxy-pin-intel-${slot}">${escapeHtml(marker.intelSummary)}</p>`,
    );
  }
  if (!bits.length) return "";
  return `<div class="galaxy-pin-popover" id="galaxy-pin-popover-${slot}" data-testid="galaxy-pin-popover-${slot}" role="note">${bits.join("")}</div>`;
}

function quickExpeditionClusterHtml(
  busy: boolean,
  openSlots: number,
  quickTip: { title: string; html: string },
  scanTip: { title: string; html: string },
): string {
  const open = quickExpeditionPickerOpen();
  const disabled = busy ? "disabled" : "";
  return `
    <div class="galaxy-expedition-scan" data-testid="galaxy-expedition-scan">
      <span class="galaxy-action">
        <button type="button" class="galaxy-quick-ships-toggle" data-galaxy-quick-ships-toggle data-testid="galaxy-quick-ships-toggle" aria-expanded="${open ? "true" : "false"}" aria-controls="galaxy-quick-ships-panel" ${disabled}>Ship types</button>
      </span>
      <span class="galaxy-scan-pair" data-testid="galaxy-scan-pair">
        <span class="galaxy-action">
          <button type="button" data-galaxy-quick-expeditions data-testid="galaxy-quick-expeditions" ${disabled} title="${quickTip.title}">Quick send expeditions</button>
          <span class="galaxy-quick-slots" data-testid="galaxy-quick-expeditions-slots">${fmt(openSlots)} open</span>
          ${quickTip.html}
        </span>
        <span class="galaxy-action">
          <button type="button" data-galaxy-scan-system data-testid="galaxy-scan-system" ${disabled} title="${scanTip.title}">Scan system (probes)</button>
          ${scanTip.html}
        </span>
      </span>
    </div>`;
}

function quickExpeditionPickerHtml(view: PlayerView, busy: boolean): string {
  const selected = new Set(
    loadQuickExpeditionShipTypes(browserQuickShipStorage()),
  );
  const open = quickExpeditionPickerOpen();
  const hangar = view.planet?.ships ?? {};
  const disabled = busy ? "disabled" : "";
  const pills = movableQuickShipIds()
    .map((id) => {
      const count = Math.max(0, Math.floor(hangar[id] ?? 0));
      const inOrbit = count > 0;
      const on = selected.has(id);
      const classes = [
        "galaxy-quick-ship",
        on ? "is-selected" : "",
        inOrbit ? "is-in-orbit" : "",
      ]
        .filter(Boolean)
        .join(" ");
      const countHtml = inOrbit
        ? ` <span class="galaxy-quick-ship-count">${fmt(count)}</span>`
        : "";
      return `<button type="button" class="${classes}" data-galaxy-quick-ship="${escapeAttr(id)}" data-testid="galaxy-quick-ship-${escapeAttr(id)}" aria-pressed="${on ? "true" : "false"}" ${disabled}>${escapeHtml(SHIPS[id].name)}${countHtml}</button>`;
    })
    .join("");
  return `
    <div id="galaxy-quick-ships-panel" class="galaxy-quick-ships-panel" data-testid="galaxy-quick-ships-panel" ${open ? "" : "hidden"}>
      <div class="galaxy-quick-ships-tools">
        <button type="button" data-galaxy-quick-ships-all data-testid="galaxy-quick-ships-all" ${disabled}>Select all</button>
        <button type="button" data-galaxy-quick-ships-clear data-testid="galaxy-quick-ships-clear" ${disabled}>Clear</button>
      </div>
      <div class="galaxy-quick-ships-pills" data-testid="galaxy-quick-ships-pills">${pills}</div>
    </div>`;
}

function bountyRewardText(reward: {
  starshards: number;
  metal: number;
  crystal: number;
  deuterium: number;
}): string {
  const parts: string[] = [];
  if (reward.starshards > 0) parts.push(`${fmt(reward.starshards)} Starshards`);
  if (reward.metal > 0) parts.push(`${fmt(reward.metal)} metal`);
  if (reward.crystal > 0) parts.push(`${fmt(reward.crystal)} crystal`);
  if (reward.deuterium > 0) parts.push(`${fmt(reward.deuterium)} deuterium`);
  return parts.join(" · ") || "none";
}

/**
 * Daily board sits under the system map so the phone's first screen stays
 * the galaxy nav and slots. A chip above the map jumps here.
 */
function bountyBoardHtml(view: PlayerView, busy: boolean): string {
  const board = view.bountyBoard;
  if (!board) return "";
  const rows =
    board.slots.length === 0
      ? `<p class="hint" data-testid="bounty-empty">No pirate or alien bases near your active planet today.</p>`
      : `<ul class="bounty-list" data-testid="bounty-list">${board.slots
          .map((slot) => {
            const coords = `${slot.coords.galaxy}:${slot.coords.system}:${slot.coords.slot}`;
            const attack =
              slot.status === "open"
                ? slot.kind === "pirate"
                  ? `<button type="button" class="tap-44" data-galaxy-attack-pirates="${coords}" data-galaxy-pirate-base="${escapeAttr(slot.baseId)}" data-testid="bounty-attack-${slot.slot}" ${busy ? "disabled" : ""}>Attack</button>`
                  : `<button type="button" class="tap-44" data-galaxy-attack-aliens="${coords}" data-galaxy-alien-base="${escapeAttr(slot.baseId)}" data-testid="bounty-attack-${slot.slot}" ${busy ? "disabled" : ""}>Attack</button>`
                : "";
            const claimLabel = slot.claimed
              ? "Claimed"
              : slot.status === "lost"
                ? "Lost"
                : "Claim";
            return `<li class="bounty-row" data-testid="bounty-slot-${slot.slot}">
              <span class="bounty-threat" data-threat="${slot.threat}" data-testid="bounty-threat-${slot.slot}">${escapeHtml(slot.threat)}</span>
              <span class="bounty-copy">
                <strong>${escapeHtml(slot.name)}</strong>
                <span class="hint">${slot.kind === "alien" ? "Alien" : "Pirate"} · ${escapeHtml(coords)} · Lv ${fmt(slot.tier)}</span>
                <span class="hint" data-testid="bounty-reward-${slot.slot}">${escapeHtml(bountyRewardText(slot.bonus))}</span>
              </span>
              <span class="bounty-actions">
                <button type="button" class="tap-44" data-bounty-jump="${slot.coords.galaxy}:${slot.coords.system}" data-testid="bounty-jump-${slot.slot}" ${busy ? "disabled" : ""}>Jump</button>
                ${attack}
                <button type="button" class="tap-44" data-claim-bounty="${slot.slot}" data-testid="bounty-claim-${slot.slot}" ${!busy && slot.canClaim ? "" : "disabled"}>${claimLabel}</button>
              </span>
            </li>`;
          })
          .join("")}</ul>`;
  return `<section class="bounty-board" id="bounty-board" data-testid="bounty-board">
    <h3 class="subhead">Pirate Bounty Board</h3>
    <p class="hint" data-testid="bounty-reset" data-local-until="${board.resetsAt}">Resets at the next 00:00 UTC</p>
    ${rows}
  </section>`;
}

export function galaxyPanel(
  view: PlayerView,
  busy: boolean,
): string {
  const { galaxy } = view;
  const scanner = scannerOverlayHtml(view);
  const inAlliance = Boolean(view.alliance);
  const showSlotClimate =
    view.player?.playerClass?.classId === "expansionist";
  const favoriteStorage = browserFavoriteStorage();
  const galaxyViewMode = loadGalaxyView(favoriteStorage);
  const favorites = loadGalaxyFavorites(favoriteStorage);
  const commanderNotes = commanderNotesById(browserCommanderNotesStorage());
  const savedFavorites = new Set(favorites.map((row) => favoriteId(row)));
  const starOn = (slot: number | null) =>
    savedFavorites.has(
      favoriteId({ galaxy: galaxy.galaxy, system: galaxy.system, slot }),
    );

  const occupiedCount = galaxy.slots.filter((s) => s.planetId).length;
  const moonsCount = galaxy.slots.filter((s) => s.hasMoon).length;
  const debrisCount = galaxy.slots.filter(
    (s) => s.debris && (s.debris.metal > 0 || s.debris.crystal > 0),
  ).length;

  const orbitBodies: string[] = [];
  const slotSheets: string[] = [];
  const rows = galaxy.slots
    .map((s) => {
      const debrisText = galaxyDebrisControl(s.coords.slot, s.debris, busy);
      const moon = s.hasMoon ? " · Moon" : "";
      const tag = s.allianceTag ? ` [${escapeHtml(s.allianceTag)}]` : "";
      const stance =
        s.diplomacy === "nap" || s.diplomacy === "war"
          ? ` <span class="diplomacy-tag" data-diplomacy="${s.diplomacy}" data-testid="galaxy-diplomacy-${s.coords.slot}">${s.diplomacy === "nap" ? "NAP" : "WAR"}</span>`
          : "";
      const points =
        s.playerId && typeof s.empirePoints === "number"
          ? ` · ${fmtCompact(s.empirePoints)} pts`
          : "";
      const inactive = galaxyInactivityBadge(s.inactivity, `galaxy-inactive-${s.coords.slot}`);
      const nameHtml =
        s.playerId && s.playerName
          ? commanderNameButton(
              s.playerId,
              s.playerName,
              `galaxy-commander-${s.coords.slot}`,
            )
          : s.playerName
            ? escapeHtml(s.playerName)
            : "";
      const privateNote = s.playerId ? commanderNotes.get(s.playerId) ?? "" : "";
      const noteMark = commanderNoteMarkHtml(
        privateNote,
        `galaxy-commander-note-${s.coords.slot}`,
      );
      const who = s.playerName
        ? `${nameHtml}${noteMark}${inactive}${tag}${stance}${s.isOwn ? " (you)" : ""}${s.isMini ? " · Mini" : ""}${points}${moon}`
        : "Empty";
      const marker = view.alliance ? s.allianceMarker : null;
      const pinned = hasMarkerPin(marker);
      const tip = pinned
        ? [
            marker?.note
              ? `${marker.note} — marked by ${marker.markedBy ?? "alliance"}`
              : marker?.markedBy
                ? `Marked by ${marker.markedBy}`
                : "",
            marker?.intelSummary ?? "",
          ]
            .filter((part) => part.length > 0)
            .join(" · ")
        : marker?.intelSummary ?? "";
      const popoverOpen = galaxyPinPopoverOpen(s.coords.slot);
      const pin = pinned
        ? `<button type="button" class="galaxy-marker-pin" data-galaxy-pin-popover="${s.coords.slot}" data-testid="galaxy-marker-${s.coords.slot}" aria-expanded="${popoverOpen ? "true" : "false"}" aria-controls="galaxy-pin-popover-${s.coords.slot}" aria-label="Alliance pin" title="${escapeAttr(tip)}">◆</button>`
        : marker?.intelSummary
          ? `<button type="button" class="galaxy-intel-dot" data-galaxy-pin-popover="${s.coords.slot}" data-testid="galaxy-intel-${s.coords.slot}" aria-expanded="${popoverOpen ? "true" : "false"}" aria-controls="galaxy-pin-popover-${s.coords.slot}" aria-label="Shared intel" title="${escapeAttr(tip)}">●</button>`
          : "";
      const pinTools = galaxyPinControl(view, s.coords.slot, marker, busy);
      const popover = galaxyPinPopover(s.coords.slot, marker);
      const actions = inAlliance
        ? `<span class="galaxy-slot-actions"><button type="button" data-galaxy-propose="${s.coords.slot}" data-testid="galaxy-propose-${s.coords.slot}" ${busy ? "disabled" : ""}>Joint Strike</button></span>`
        : "";
      const foreignPlanet = Boolean(s.planetId && s.playerId && !s.isOwn);
      const colonizableSlot =
        !s.planetId && s.coords.slot >= 1 && s.coords.slot <= 15;
      const hasForeignMoon = Boolean(s.hasMoon && !s.isOwn);
      const moonDestroyBtn = hasForeignMoon
        ? `<button type="button" data-galaxy-moon-destroy="${s.coords.slot}" data-testid="galaxy-preset-moonDestruction-${s.coords.slot}" title="Destroy moon" aria-label="Destroy moon" ${busy ? "disabled" : ""}>💥</button>`
        : "";
      const fleetActions = foreignPlanet
        ? `<span class="galaxy-slot-actions galaxy-fleet-actions"><button type="button" data-galaxy-spy="${s.coords.slot}" data-testid="galaxy-spy-${s.coords.slot}" title="Spy" aria-label="Spy" ${busy ? "disabled" : ""}><span class="galaxy-action-icon" aria-hidden="true">👁️</span><span class="galaxy-action-label">Spy</span></button><button type="button" data-galaxy-attack="${s.coords.slot}" data-testid="galaxy-attack-${s.coords.slot}" data-galaxy-preset="raid" ${busy ? "disabled" : ""} title="Attack" aria-label="Attack"><span data-testid="galaxy-preset-raid-${s.coords.slot}"><span class="galaxy-action-icon" aria-hidden="true">⚔️</span><span class="galaxy-action-label">Attack</span></span></button><button type="button" data-galaxy-message="${s.coords.slot}" data-testid="galaxy-message-${s.coords.slot}" title="Message" aria-label="Message" ${busy ? "disabled" : ""}>Message</button>${moonDestroyBtn}</span>`
        : colonizableSlot
          ? `<span class="galaxy-slot-actions"><button type="button" data-galaxy-colonize="${s.coords.slot}" data-testid="galaxy-colonize-${s.coords.slot}" title="Colonize" aria-label="Colonize" ${busy ? "disabled" : ""}>🚀</button>${moonDestroyBtn}</span>`
          : moonDestroyBtn
            ? `<span class="galaxy-slot-actions">${moonDestroyBtn}</span>`
            : "";
      const disc = planetDiscHtml({
        src: s.artThumbUrl,
        artId: s.artId,
        size: 56,
        className: s.planetId ? undefined : "planet-disc-empty",
        testId: `galaxy-art-${s.coords.slot}`,
      });
      const moonDisc = s.hasMoon
        ? planetDiscHtml({
            src: s.artThumbUrl,
            artId: s.artId,
            size: 36,
            className: "planet-disc-moon",
            testId: `galaxy-moon-art-${s.coords.slot}`,
          })
        : "";

      const slotTypeClass = s.isOwn
        ? "galaxy-slot-own"
        : foreignPlanet
          ? "galaxy-slot-occupied"
          : "galaxy-slot-empty";
      const hasDebris = Boolean(
        s.debris && (s.debris.metal > 0 || s.debris.crystal > 0),
      );
      const statusKind = galaxyStatusKind({
        isOwn: s.isOwn,
        named: Boolean(s.playerName),
        inactivity: s.inactivity,
      });
      const status = galaxyStatusHtml(
        `galaxy-status-${s.coords.slot}`,
        statusKind,
        pinned,
        s.inactivity,
      );
      const slotClass = galaxySlotFlags({
        typeClass: slotTypeClass,
        pinned,
        inactivity: s.inactivity,
        debris: hasDebris,
      });

      const slotNum = `<span class="galaxy-slot-num" data-testid="galaxy-slot-num-${s.coords.slot}">${fmt(s.coords.slot)}</span>`;
      const thumb = `<span class="galaxy-thumb${s.planetId ? "" : " galaxy-thumb-empty"}">${disc}</span>`;
      const badges = galaxyMiniBadges({
        slot: s.coords.slot,
        isOwn: s.isOwn,
        foreign: foreignPlanet,
        pinned,
        hasMoon: s.hasMoon,
        debris: s.debris,
        activity: s.activity,
        inactivity: s.inactivity,
        favorite: Boolean(s.planetId) && starOn(s.coords.slot),
      });
      const climate =
        showSlotClimate && !s.planetId ? emptySlotClimateHtml(s.coords.slot) : "";
      const debrisNote = galaxyDebrisNote(s.debris);
      const favoriteStar = s.planetId
        ? galaxyFavoriteStarHtml(
            favoriteId({
              galaxy: galaxy.galaxy,
              system: galaxy.system,
              slot: s.coords.slot,
            }),
            starOn(s.coords.slot),
            busy,
            `galaxy-favorite-slot-${s.coords.slot}`,
          )
        : "";
      const sheetOpen = galaxySheetOpenForSlot(s.coords.slot);
      const sheetTitle = s.playerName
        ? `Slot ${fmt(s.coords.slot)}, ${escapeHtml(s.playerName)}`
        : `Slot ${fmt(s.coords.slot)}`;
      const sheet = galaxyActionSheetHtml({
        id: `galaxy-action-sheet-${s.coords.slot}`,
        titleId: `galaxy-action-sheet-title-${s.coords.slot}`,
        title: sheetTitle,
        open: sheetOpen,
        testId: `galaxy-action-sheet-${s.coords.slot}`,
        body: `${favoriteStar}${pinTools}${actions}${fleetActions}${debrisText}`,
      });
      const quick = galaxyRowQuickActions({
        slot: s.coords.slot,
        foreignPlanet,
        debris: hasDebris,
        busy,
      });
      const openBtn = `<button type="button" class="galaxy-slot-open" data-galaxy-open-slot="${s.coords.slot}" data-testid="galaxy-slot-open-${s.coords.slot}" aria-haspopup="dialog" aria-expanded="${sheetOpen ? "true" : "false"}" aria-controls="galaxy-action-sheet-${s.coords.slot}" aria-label="Open actions for slot ${fmt(s.coords.slot)}">Actions</button>`;
      const point = orbitPoint(s.coords.slot);
      if (point) {
        const orbitBody = s.planetId
          ? `${disc}${moonDisc}`
          : `<span class="galaxy-orbit-empty" data-testid="galaxy-orbit-empty-${s.coords.slot}"></span>`;
        const orbitLabel = s.playerName
          ? `Slot ${fmt(s.coords.slot)}, ${s.playerName}${privateNote ? ", private note" : ""}`
          : `Slot ${fmt(s.coords.slot)}, empty`;
        const orbitTitle = privateNote ? ` title="${escapeAttr(privateNote)}"` : "";
        orbitBodies.push(
          `<button type="button" class="galaxy-orbit-body ${slotClass}" style="left:${point.left.toFixed(2)}%;top:${point.top.toFixed(2)}%" data-testid="galaxy-slot-${s.coords.slot}" data-galaxy-open-slot="${s.coords.slot}" data-art-id="${escapeAttr(s.artId)}" aria-haspopup="dialog" aria-expanded="${sheetOpen ? "true" : "false"}" aria-controls="galaxy-action-sheet-${s.coords.slot}" aria-label="${escapeAttr(orbitLabel)}"${orbitTitle}>${orbitBody}<span class="galaxy-orbit-num">${fmt(s.coords.slot)}</span></button>`,
        );
      }
      slotSheets.push(sheet);
      return `<li class="${slotClass}" data-testid="galaxy-slot-${s.coords.slot}" data-activity="${escapeAttr(s.activity ?? "")}" data-galaxy-open-slot="${s.coords.slot}" tabindex="-1" data-art-id="${escapeAttr(s.artId)}"><span class="galaxy-slot-main">${slotNum}${pin}${thumb}${moonDisc}<span class="galaxy-slot-copy"><span class="galaxy-slot-label">${who}${debrisNote}${climate}</span>${badges}${status}</span></span><span class="galaxy-slot-side">${quick}${openBtn}</span>${sheet}${popover}</li>`;
    })
    .join("");

  const markerTools = inAlliance
    ? `<div class="galaxy-alliance-tools alliance-form" data-testid="galaxy-alliance-tools"><label>Marker note<input type="text" id="galaxy-marker-note" data-testid="galaxy-marker-note" maxlength="80" placeholder="Siege window" ${busy ? "disabled" : ""} /></label></div>`
    : "";

  const asteroids =
    galaxy.asteroids?.length > 0
      ? `<ul class="roster" data-testid="galaxy-asteroids">${galaxy.asteroids
          .map(
            (a) =>
              `<li data-testid="asteroid-${escapeAttr(a.id)}"><span>Asteroid ${escapeHtml(a.id)} · richness ${fmt(a.richness)}</span><span>${fmt(a.metal)}/${fmt(a.crystal)}/${fmt(a.deuterium)}</span></li>`,
          )
          .join("")}</ul>`
      : `<p class="hint" data-testid="galaxy-asteroids-empty">No asteroid fields in this system.</p>`;

  const pirate = galaxy.pirateBase
    ? `<p class="hint pirate-row" data-testid="galaxy-pirate">${escapeHtml(galaxy.pirateBase.name)} · Lv ${fmt(galaxy.pirateBase.level ?? galaxy.pirateBase.tier)} · threat ${escapeHtml(galaxy.pirateBase.threatHint)} · ${fmtCoordsLink(galaxy.pirateBase.coords)}</p>`
    : `<p class="hint" data-testid="galaxy-pirate-empty">No pirate base reported.</p>`;

  const alien = galaxy.alienBase
    ? `<p class="hint alien-row" data-testid="galaxy-alien">${escapeHtml(galaxy.alienBase.name)} · Aliens · Lv ${fmt(galaxy.alienBase.level ?? galaxy.alienBase.tier)} · threat ${escapeHtml(galaxy.alienBase.threatHint)}${galaxy.alienBase.active ? "" : " · buildup"} · ${fmtCoordsLink(galaxy.alienBase.coords)}</p>`
    : `<p class="hint" data-testid="galaxy-alien-empty">No alien base reported.</p>`;

  const fleetList = view.fleets ?? [];
  const fleetCap = view.fleetSlotCap ?? 0;
  const expeditionCap = view.expeditionSlotCap ?? 0;
  const fleetActive = fleetList.length;
  const expeditionActive = fleetList.filter((fleet) => fleet.mission === "expedition").length;
  const probes = Math.max(0, Math.floor(view.planet?.ships?.probe ?? 0));
  const recyclers = Math.max(0, Math.floor(view.planet?.ships?.recycler ?? 0));
  const flightSummary = `<p class="galaxy-flight-summary" data-testid="galaxy-flight-summary">Fleets ${fmt(fleetActive)}/${fmt(fleetCap)} · Expeditions ${fmt(expeditionActive)}/${fmt(expeditionCap)} · Spy Satellites ${fmt(probes)} · Recovery Vessels ${fmt(recyclers)} · Colonized ${fmt(occupiedCount)}</p>`;
  const deep = galaxy.deepSpace
    ? `<div class="galaxy-expedition-bar" data-testid="galaxy-slot-16"><span class="galaxy-slot-num" data-testid="galaxy-slot-num-16">16</span><span class="galaxy-expedition-copy"><strong>Deep-space expedition</strong><span class="hint" data-testid="galaxy-deep-space">Deep space ${fmtCoordsLink(galaxy.deepSpace.coords)} — expedition target.</span></span><button type="button" class="galaxy-quick" data-galaxy-expedition data-testid="galaxy-launch-expedition" title="Launch expedition" aria-label="Launch expedition" ${busy ? "disabled" : ""}>Launch expedition</button></div>`
    : "";

  const maxTip = infoTooltip({
    title: "Send max expeditions",
    lines: [
      "Splits every movable ship in orbit evenly across open expedition slots.",
      "Stationary hulls stay on this planet.",
    ],
    requires: ["Free expedition slots", "Ships in orbit"],
    testId: "galaxy-max-expeditions-tip",
  });

  const openSlots = openExpeditionLaunchSlots(view);
  const quickTip = infoTooltip({
    title: "Quick send expeditions",
    lines: [
      "Divides each selected ship type in orbit evenly across open expedition slots.",
      "Unselected ship types stay on this planet.",
    ],
    requires: [
      "At least one selected ship type in orbit",
      "A free expedition slot",
    ],
    testId: "galaxy-quick-expeditions-tip",
  });

  const scanTip = infoTooltip({
    title: "Scan system",
    lines: [
      "Send Spy Satellites to every foreign-owned planet and mini planet in this system.",
      "Consumes probes from ships in orbit on the selected colony.",
    ],
    requires: ["Spy Satellite in orbit"],
    testId: "galaxy-scan-tip",
  });

  return `
    <section class="panel" data-testid="galaxy-panel">
      <h2>Galaxy Navigation</h2>
      ${galaxyShortcutHintHtml()}
      ${galaxyEventBanner(view)}
      <div class="galaxy-system-bar${scanner.inRange ? " is-scanner-range" : ""}" data-testid="galaxy-system-bar"${scanner.inRange ? ' data-scanner-in-range="1"' : ""}>
        <div class="galaxy-nav">
          <div class="galaxy-nav-row galaxy-nav-row-system" data-testid="galaxy-nav-row-system">
            <button type="button" data-galaxy-nav="prev" data-testid="galaxy-prev" ${busy ? "disabled" : ""}>◀ System</button>
            <button type="button" data-galaxy-nav="next" data-testid="galaxy-next" ${busy ? "disabled" : ""}>System ▶</button>
          </div>
          ${galaxyViewToggleHtml(galaxyViewMode)}
          <div class="galaxy-nav-row galaxy-nav-row-coords" data-testid="galaxy-nav-row-coords">
            <form data-galaxy-jump-form><input id="galaxy-jump" data-testid="galaxy-jump" type="text" inputmode="text" enterkeyhint="go" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" aria-label="Galaxy and system" placeholder="x:xxx" /><button type="submit" data-testid="galaxy-jump-go">Go</button></form>
            <span data-testid="galaxy-label">${galaxy.galaxy}:${galaxy.system} / ${MAP_SYSTEMS}</span>
            ${galaxyFavoriteStarHtml(
              favoriteId({ galaxy: galaxy.galaxy, system: galaxy.system, slot: null }),
              starOn(null),
              busy,
              "galaxy-favorite-system",
            )}
          </div>
          <div class="galaxy-nav-row galaxy-nav-row-galaxy" data-testid="galaxy-nav-row-galaxy">
            <button type="button" data-galaxy-galaxy-nav="prev" data-testid="galaxy-galaxy-prev" ${busy ? "disabled" : ""}>◀ Galaxy</button>
            <button type="button" data-galaxy-galaxy-nav="next" data-testid="galaxy-galaxy-next" ${busy ? "disabled" : ""}>Galaxy ▶</button>
          </div>
        </div>
        <div class="system-summary-chips">
          <span class="chip chip-planets">${fmt(occupiedCount)} / 15 Planets</span>
          <span class="chip chip-moons">${fmt(moonsCount)} Moons</span>
          <span class="chip chip-debris">${fmt(debrisCount)} Debris</span>
          <span class="chip chip-pirate${galaxy.pirateBase ? " is-active" : ""}">${galaxy.pirateBase ? "Pirate Base" : "Clear Sector"}</span>
          <span class="chip chip-alien${galaxy.alienBase ? " is-active" : ""}">${galaxy.alienBase ? "Alien Threat" : "No Aliens"}</span>
          ${view.bountyBoard ? `<a class="chip chip-bounty" href="#bounty-board" data-testid="bounty-board-link">Bounties</a>` : ""}
          ${scanner.mark}
        </div>
        ${flightSummary}
        ${scanner.hint}
        ${nearbySystemsStripHtml(galaxy.galaxy, galaxy.system, view.scannerMoons, busy)}
        <div class="galaxy-actions" data-testid="galaxy-actions">
          ${
            view.hasResolvedExpedition === false
              ? ""
              : `<span class="galaxy-action">
            <button type="button" data-galaxy-max-expeditions data-testid="galaxy-max-expeditions" ${busy ? "disabled" : ""} title="${maxTip.title}">Send max expeditions</button>
            ${maxTip.html}
          </span>`
          }
          ${
            galaxy.pirateBase
              ? `<span class="galaxy-action"><button type="button" data-galaxy-attack-pirates="${galaxy.pirateBase.coords.galaxy}:${galaxy.pirateBase.coords.system}:${galaxy.pirateBase.coords.slot}" data-galaxy-pirate-base="${escapeAttr(galaxy.pirateBase.id)}" data-testid="galaxy-attack-pirates" ${busy ? "disabled" : ""}>Attack pirates</button></span>`
              : ""
          }
          ${
            galaxy.alienBase
              ? `<span class="galaxy-action"><button type="button" data-galaxy-attack-aliens="${galaxy.alienBase.coords.galaxy}:${galaxy.alienBase.coords.system}:${galaxy.alienBase.coords.slot}" data-galaxy-alien-base="${escapeAttr(galaxy.alienBase.id)}" data-testid="galaxy-attack-aliens" ${busy ? "disabled" : ""}>Attack aliens</button></span>`
              : ""
          }
          ${quickExpeditionClusterHtml(busy, openSlots, quickTip, scanTip)}
        </div>
        ${quickExpeditionPickerHtml(view, busy)}
      </div>
      <p class="hint" data-testid="galaxy-actions-hint">${
        view.hasResolvedExpedition === false
          ? ""
          : "Send max divides every movable ship in orbit evenly across open expedition slots. "
      }Quick send divides each selected ship type in orbit evenly across open expedition slots. Scan probes every foreign-owned planet and mini planet in this system.</p>
      ${markerTools}
      ${galaxyFavoritesListHtml(favorites, busy)}
      <p class="hint galaxy-inactive-legend" data-testid="galaxy-inactive-legend">${galaxyInactivityBadge("i", "galaxy-inactive-legend-i")} inactive 7+ days · ${galaxyInactivityBadge("I", "galaxy-inactive-legend-I")} inactive 28+ days</p>
      ${
        galaxyViewMode === "map"
          ? `${orbitalMapHtml(orbitBodies.join(""), galaxy.system, galaxyFlightLayerHtml({ view, galaxy: galaxy.galaxy, system: galaxy.system, now: view.now ?? Date.now(), reducedMotion: prefersReducedMotion() }))}<div class="galaxy-map-sheets" data-testid="galaxy-map-sheets">${slotSheets.join("")}</div>`
          : `<div class="galaxy-table-head" data-testid="galaxy-table-head"><span>Slot</span><span>Body</span><span>Actions</span></div><ul class="roster galaxy-slots galaxy-system-table" data-testid="galaxy-slots">${rows}</ul>`
      }
      ${deep}
      ${
        galaxy.minis.length > 0
          ? `<h3 class="subhead">Mini planets</h3>
      <ul class="roster galaxy-slots" data-testid="galaxy-minis">${galaxy.minis
        .map((mini) => {
          const hasDebris = Boolean(
            mini.debris && (mini.debris.metal > 0 || mini.debris.crystal > 0),
          );
          const debris = hasDebris
            ? ` · debris ${fmt(mini.debris!.metal)}/${fmt(mini.debris!.crystal)}`
            : "";
          const inactive = galaxyInactivityBadge(
            mini.inactivity,
            `galaxy-mini-inactive-${mini.planetId}`,
          );
          const miniStance =
            mini.diplomacy === "nap" || mini.diplomacy === "war"
              ? ` <span class="diplomacy-tag" data-diplomacy="${mini.diplomacy}" data-testid="galaxy-diplomacy-mini-${escapeAttr(mini.planetId)}">${mini.diplomacy === "nap" ? "NAP" : "WAR"}</span>`
              : "";
          const miniCommanderId = uniqueCommanderId(
            view.highscores,
            mini.playerName,
          );
          const miniNote = miniCommanderId ? commanderNotes.get(miniCommanderId) ?? "" : "";
          const miniMark = commanderNoteMarkHtml(
            miniNote,
            `galaxy-mini-note-${mini.planetId}`,
          );
          const who = mini.playerName
            ? `${miniCommanderId ? commanderNameButton(miniCommanderId, mini.playerName, `galaxy-mini-commander-${mini.planetId}`) : escapeHtml(mini.playerName)}${miniMark}${inactive}${miniStance}${mini.isOwn ? " (you)" : ""}`
            : escapeHtml(mini.name);
          const slotNum = `<span class="galaxy-slot-num" data-testid="galaxy-mini-slot-num-${mini.coords.slot}">${fmt(mini.coords.slot)}</span>`;
          let miniActions = "";
          if (!mini.isOwn) {
            const btns: string[] = [];
            if (mini.playerName) {
              btns.push(
                `<button type="button" data-galaxy-mini-spy="${mini.coords.slot}" data-testid="galaxy-mini-spy-${escapeAttr(mini.planetId)}" title="Spy" aria-label="Spy" ${busy ? "disabled" : ""}>👁️</button>`,
              );
              btns.push(
                `<button type="button" data-galaxy-mini-attack="${mini.coords.slot}" data-testid="galaxy-mini-preset-raid-${escapeAttr(mini.planetId)}" title="Attack" aria-label="Attack" ${busy ? "disabled" : ""}>⚔️</button>`,
              );
            }
            btns.push(
              `<button type="button" data-galaxy-mini-claim="${mini.coords.slot}" data-testid="galaxy-mini-preset-miniPlanetCapture-${escapeAttr(mini.planetId)}" title="Claim mini" aria-label="Claim mini" ${busy ? "disabled" : ""}>🚩</button>`,
            );
            btns.push(
              `<button type="button" data-galaxy-mini-destroy="${mini.coords.slot}" data-testid="galaxy-mini-preset-miniPlanetDestruction-${escapeAttr(mini.planetId)}" title="Destroy mini" aria-label="Destroy mini" ${busy ? "disabled" : ""}>💥</button>`,
            );
            miniActions = `<span class="galaxy-slot-actions">${btns.join("")}</span>`;
          }
          const miniStar = galaxyFavoriteStarHtml(
            favoriteId({
              galaxy: galaxy.galaxy,
              system: galaxy.system,
              slot: mini.coords.slot,
            }),
            starOn(mini.coords.slot),
            busy,
            `galaxy-favorite-slot-${mini.coords.slot}`,
          );
          const miniKind = galaxyStatusKind({
            isOwn: mini.isOwn,
            named: Boolean(mini.playerName),
            inactivity: mini.inactivity,
          });
          const miniStatus = galaxyStatusHtml(
            `galaxy-status-mini-${mini.planetId}`,
            miniKind,
            false,
            mini.inactivity,
          );
          const miniClass = galaxySlotFlags({
            typeClass: mini.isOwn
              ? "galaxy-slot-own"
              : mini.playerName
                ? "galaxy-slot-occupied"
                : "galaxy-slot-empty",
            pinned: false,
            inactivity: mini.inactivity,
            debris: hasDebris,
            mini: true,
          });
          const miniSheetOpen = galaxySheetOpenForMini(mini.planetId);
          const miniSheetId = `galaxy-action-sheet-mini-${mini.planetId}`;
          const miniSheet = galaxyActionSheetHtml({
            id: miniSheetId,
            titleId: `galaxy-action-sheet-mini-title-${mini.planetId}`,
            title: `Mini ${escapeHtml(mini.playerName || mini.name)}`,
            open: miniSheetOpen,
            testId: `galaxy-action-sheet-mini-${mini.planetId}`,
            body: `${miniStar}${miniActions}`,
          });
          const miniOpen = `<button type="button" class="galaxy-slot-open" data-galaxy-open-mini="${escapeAttr(mini.planetId)}" data-testid="galaxy-mini-open-${escapeAttr(mini.planetId)}" aria-haspopup="dialog" aria-expanded="${miniSheetOpen ? "true" : "false"}" aria-controls="${escapeAttr(miniSheetId)}" aria-label="Open actions for ${escapeAttr(mini.name)}">Actions</button>`;
          const miniThumb = `<span class="galaxy-thumb">${planetDiscHtml({ src: mini.artThumbUrl, artId: mini.artId, size: 56, testId: `galaxy-mini-art-${mini.planetId}` })}</span>`;
          return `<li class="${miniClass}" data-testid="galaxy-mini-${escapeAttr(mini.planetId)}" data-galaxy-open-mini="${escapeAttr(mini.planetId)}" tabindex="-1" data-art-id="${escapeAttr(mini.artId)}"><span class="galaxy-slot-main">${slotNum}${miniThumb}<span class="galaxy-slot-copy"><span class="galaxy-slot-label">Mini ${who}${debris}</span>${miniStatus}</span></span><span class="galaxy-slot-side">${miniOpen}</span>${miniSheet}</li>`;
        })
        .join("")}</ul>`
          : ""
      }
      <div class="galaxy-tactical-deck">
        <div class="tactical-section">
          <h3 class="subhead">Asteroids</h3>
          ${asteroids}
        </div>
        <div class="tactical-section">
          <h3 class="subhead">Pirates</h3>
          ${pirate}
        </div>
        <div class="tactical-section">
          <h3 class="subhead">Aliens</h3>
          ${alien}
        </div>
      </div>
      ${bountyBoardHtml(view, busy)}
      <p class="hint">Use Fleet → Colonize / Harvest / Expedition with coords from this view.</p>
    </section>
  `;
}
