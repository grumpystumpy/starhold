import type { HallOfFameEntry, HighscoreEntry, PlayerView } from "@starhold/game";
import {
  browserCommanderNotesStorage,
  loadCommanderNote,
} from "../commander-notes";
import { fmt, fmtCompact, fmtCoordsLink } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";
import { isBlockedCommander, isFriendCommander } from "./social-client";

/**
 * Public card for one commander. Hall of Fame rows have names only, so a
 * fight is included only when this highscore row is the sole board entry
 * with that name. A shared name cannot be matched to a player id.
 */
export function publicFightsForCommander(
  row: HighscoreEntry,
  rows: readonly HighscoreEntry[],
  hall: readonly HallOfFameEntry[] | undefined,
): HallOfFameEntry[] {
  let sameName = 0;
  for (const other of rows) {
    if (other.name === row.name) sameName += 1;
  }
  if (sameName !== 1) return [];
  return (hall ?? []).filter(
    (fight) =>
      fight.attackerName === row.name || fight.defenderName === row.name,
  );
}

/** One highscore row owns this name. Used when a galaxy body has no player id. */
export function uniqueCommanderId(
  rows: readonly HighscoreEntry[] | undefined,
  name: string | null | undefined,
): string | null {
  if (!name) return null;
  let found: string | null = null;
  for (const row of rows ?? []) {
    if (row.name !== name) continue;
    if (found) return null;
    found = row.playerId;
  }
  return found;
}

export function commanderNameButton(
  playerId: string,
  name: string,
  testId: string,
): string {
  return `<button type="button" class="commander-name" data-open-commander="${escapeAttr(playerId)}" data-testid="${escapeAttr(testId)}" aria-label="Commander dossier for ${escapeAttr(name)}">${escapeHtml(name)}</button>`;
}

const NOTE_PREVIEW_MAX = 28;

/** Pencil plus a short preview. Empty when the note is blank. */
export function commanderNoteMarkHtml(note: string, testId: string): string {
  const trimmed = note.trim();
  if (!trimmed) return "";
  const preview =
    trimmed.length > NOTE_PREVIEW_MAX
      ? `${trimmed.slice(0, NOTE_PREVIEW_MAX)}…`
      : trimmed;
  return `<span class="commander-note-mark" data-testid="${escapeAttr(testId)}" title="${escapeAttr(trimmed)}"><span class="commander-note-icon" aria-hidden="true">✎</span><span class="commander-note-preview">${escapeHtml(preview)}</span></span>`;
}

export function commanderNoteFieldHtml(playerId: string, note: string): string {
  return `<label class="commander-note-field">Private note<textarea maxlength="140" rows="2" data-commander-note="${escapeAttr(playerId)}" data-testid="commander-note" aria-label="Private note" title="Saved on this device. Other commanders cannot see it.">${escapeHtml(note)}</textarea></label>`;
}

let openPlayerId: string | null = null;

export function openCommanderDossier(playerId: string): void {
  const id = playerId.trim();
  if (!id) return;
  openPlayerId = id;
}

export function closeCommanderDossier(): void {
  openPlayerId = null;
}

export function commanderDossierOpenId(): string | null {
  return openPlayerId;
}

function fightSide(fight: HallOfFameEntry, name: string): string {
  const attack = fight.attackerName === name;
  const defense = fight.defenderName === name;
  if (attack && defense) return "Both sides";
  return attack ? "Attack" : "Defense";
}

function dossierShell(title: string, body: string): string {
  return `<div class="report-subwindow-backdrop" data-testid="commander-dossier" data-commander-dossier-backdrop>
    <section class="report-subwindow commander-dossier" role="dialog" aria-modal="true" aria-labelledby="commander-dossier-title" data-testid="commander-dossier-card">
      <div class="report-subwindow-header">
        <h3 class="report-subwindow-title" id="commander-dossier-title">${title}</h3>
        <button type="button" class="report-subwindow-close ghost" data-close-commander-dossier data-testid="commander-dossier-close" aria-label="Close">✕</button>
      </div>
      ${body}
    </section>
  </div>`;
}

/** Empty when no dossier is open. Uses only the highscore row and hallOfFame. */
export function commanderDossierHtml(
  view: PlayerView,
  playerId: string | null,
): string {
  if (!playerId) return "";
  const rows = view.highscores ?? [];
  const row = rows.find((entry) => entry.playerId === playerId);
  if (!row) {
    return dossierShell(
      "Commander",
      `<p data-testid="commander-dossier-missing">This commander is not on the public board.</p>`,
    );
  }
  const you = view.player?.id === row.playerId ? " (you)" : "";
  const alliance = row.allianceTag
    ? `[${escapeHtml(row.allianceTag)}]`
    : "None";
  const fights = publicFightsForCommander(row, rows, view.hallOfFame);
  const sharedName =
    rows.filter((entry) => entry.name === row.name).length !== 1;
  const fightHtml = sharedName
    ? `<p data-testid="commander-dossier-fights-hidden">Another commander uses this name, so Hall of Fame fights stay hidden.</p>`
    : fights.length
      ? `<ol class="commander-dossier-fights" data-testid="commander-dossier-fights">${fights
          .map((fight, index) => {
            const share = fight.shareCode
              ? ` · <a href="/?report=${escapeAttr(encodeURIComponent(fight.shareCode))}" data-testid="commander-dossier-share-${index + 1}">Battle report</a>`
              : "";
            return `<li data-testid="commander-dossier-fight-${index + 1}"><span>${escapeHtml(fightSide(fight, row.name))} · ${escapeHtml(fight.attackerName)} vs ${escapeHtml(fight.defenderName)} · ${escapeHtml(fight.outcome.replaceAll("_", " "))}</span><span>${fmtCompact(fight.destroyedValue)} value · ${escapeHtml(new Date(fight.at).toLocaleDateString())} · ${fmtCoordsLink(fight.targetCoords)}${share}</span></li>`;
          })
          .join("")}</ol>`
      : `<p data-testid="commander-dossier-fights-empty">No public Hall of Fame fights.</p>`;
  const self = view.player?.id === row.playerId;
  const blocked = isBlockedCommander(row.playerId);
  const friend = isFriendCommander(row.playerId);
  const friendAction = self
    ? ""
    : friend
      ? `<button type="button" data-friend-remove="${escapeAttr(row.playerId)}" data-testid="commander-dossier-unfriend">Remove friend</button>`
      : `<button type="button" data-friend-request-name="${escapeAttr(row.name)}" data-testid="commander-dossier-add-friend">Add friend</button>`;
  const blockAction = self
    ? ""
    : `<button type="button" data-block-commander="${escapeAttr(row.playerId)}" data-blocked="${blocked ? "1" : "0"}" data-testid="commander-dossier-block">${blocked ? "Unblock mail" : "Block mail"}</button>`;
  return dossierShell(
    `${escapeHtml(row.name)}${you}`,
    `<div class="friend-actions" data-testid="commander-dossier-actions">
      <button type="button" data-open-friends data-testid="commander-dossier-friends">Friends</button>
      ${friendAction}
      ${blockAction}
    </div>
    <dl class="commander-dossier-stats">
      <dt>Rank</dt><dd data-testid="commander-dossier-rank">#${fmt(row.rank)}</dd>
      <dt>Points</dt><dd data-testid="commander-dossier-points">${fmtCompact(row.points)}</dd>
      <dt>Level</dt><dd data-testid="commander-dossier-level">${fmt(row.level ?? 1)}</dd>
      <dt>Alliance</dt><dd data-testid="commander-dossier-alliance">${alliance}</dd>
      <dt>Home</dt><dd data-testid="commander-dossier-home">${escapeHtml(row.planetName || "world")} · ${fmtCoordsLink(row.coords)}</dd>
      <dt>Planets</dt><dd data-testid="commander-dossier-planets">${fmt(row.planetCount)}</dd>
    </dl>
    ${commanderNoteFieldHtml(row.playerId, loadCommanderNote(browserCommanderNotesStorage(), row.playerId))}
    <h4>Hall of Fame</h4>
    ${fightHtml}`,
  );
}

function noteDraft(existing: HTMLElement | null): {
  id: string;
  value: string;
  start: number;
  end: number;
} | null {
  const active = existing?.querySelector<HTMLTextAreaElement>("[data-commander-note]");
  if (!active) return null;
  const doc = active.ownerDocument;
  if (!doc || doc.activeElement !== active) return null;
  const id = active.getAttribute("data-commander-note") ?? "";
  if (!id) return null;
  return {
    id,
    value: active.value,
    start: active.selectionStart ?? active.value.length,
    end: active.selectionEnd ?? active.value.length,
  };
}

function restoreNoteDraft(
  shell: ParentNode,
  draft: { id: string; value: string; start: number; end: number },
): void {
  const selector = `[data-testid="commander-note"][data-commander-note="${draft.id.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`;
  const again = shell.querySelector<HTMLTextAreaElement>(selector);
  if (!again) return;
  again.value = draft.value;
  again.focus();
  if (typeof again.setSelectionRange === "function") {
    again.setSelectionRange(draft.start, draft.end);
  }
}

export function syncCommanderDossier(root: ParentNode, view: PlayerView): void {
  const shell = root.querySelector<HTMLElement>('[data-testid="game-shell"]');
  if (!shell) return;
  const existing = shell.querySelector<HTMLElement>(
    '[data-testid="commander-dossier"]',
  );
  const draft = noteDraft(existing);
  const next = commanderDossierHtml(view, openPlayerId);
  if (!next) {
    existing?.remove();
    return;
  }
  if (!existing) {
    shell.insertAdjacentHTML("beforeend", next);
    return;
  }
  existing.outerHTML = next;
  if (draft) restoreNoteDraft(shell, draft);
}
