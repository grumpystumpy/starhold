import {
  ALLIANCE_MAIL_MAX_CHARS,
  ALLIANCE_MAIL_MAX_PER_ALLIANCE,
  ALLIANCE_MAIL_RATE_PER_MIN,
  normalizeAllianceTag,
  type AllianceRecord,
  type AllianceRole,
  type UniverseState,
} from "@starhold/game";
import type { D1Like } from "./d1-store.js";

export interface AllianceMailMessage {
  id: string;
  fromAllianceId: string;
  fromTag: string;
  fromName: string;
  fromPlayerId: string;
  fromPlayerName: string;
  toAllianceId: string;
  toTag: string;
  toName: string;
  body: string;
  createdAt: number;
}

type MailStatus = 400 | 403;
type MailResult<T> = ({ ok: true } & T) | { ok: false; error: string; status?: MailStatus };

const memoryMail: AllianceMailMessage[] = [];
const sendTimes = new Map<string, number[]>();

export function resetAllianceMailForTests(): void {
  memoryMail.length = 0;
  sendTimes.clear();
}

function stripControls(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F]/g, "").trim();
}

function allowSend(playerId: string, now: number): boolean {
  const windowStart = now - 60_000;
  const recent = (sendTimes.get(playerId) ?? []).filter((stamp) => stamp > windowStart);
  if (recent.length >= ALLIANCE_MAIL_RATE_PER_MIN) {
    sendTimes.set(playerId, recent);
    return false;
  }
  recent.push(now);
  sendTimes.set(playerId, recent);
  return true;
}

function canModerate(role: AllianceRole | undefined): boolean {
  return role === "founder" || role === "officer";
}

function memberAlliance(
  universe: UniverseState,
  playerId: string,
): { playerName: string; alliance: AllianceRecord; role: AllianceRole } | { error: string; status: MailStatus } {
  const player = universe.players[playerId];
  if (!player) return { error: "Unknown player.", status: 400 };
  if (!player.allianceId) return { error: "Not in an alliance.", status: 403 };
  const alliance = universe.alliances?.[player.allianceId];
  const member = alliance?.members[playerId];
  if (!alliance || !member) return { error: "Not in an alliance.", status: 403 };
  return { playerName: player.name, alliance, role: member.role };
}

function allianceByTag(universe: UniverseState, tag: string): AllianceRecord | null {
  for (const alliance of Object.values(universe.alliances ?? {})) {
    if (alliance.tag === tag) return alliance;
  }
  return null;
}

interface MailDoc {
  fromTag?: string;
  fromName?: string;
  fromPlayerName?: string;
  toTag?: string;
  toName?: string;
  body?: string;
}

function fromDoc(
  id: string,
  fromAllianceId: string,
  toAllianceId: string,
  fromPlayerId: string,
  createdAt: number,
  doc: string,
): AllianceMailMessage {
  let parsed: MailDoc = {};
  try {
    parsed = JSON.parse(doc) as MailDoc;
  } catch {
    parsed = {};
  }
  return {
    id,
    fromAllianceId,
    fromTag: typeof parsed.fromTag === "string" ? parsed.fromTag : "",
    fromName: typeof parsed.fromName === "string" ? parsed.fromName : "",
    fromPlayerId,
    fromPlayerName: typeof parsed.fromPlayerName === "string" ? parsed.fromPlayerName : "",
    toAllianceId,
    toTag: typeof parsed.toTag === "string" ? parsed.toTag : "",
    toName: typeof parsed.toName === "string" ? parsed.toName : "",
    body: typeof parsed.body === "string" ? parsed.body : "",
    createdAt,
  };
}

function involves(row: AllianceMailMessage, allianceId: string): boolean {
  return row.toAllianceId === allianceId || row.fromAllianceId === allianceId;
}

async function listFromDb(
  db: D1Like,
  allianceId: string,
  since: number,
): Promise<AllianceMailMessage[]> {
  const result = await db
    .prepare(
      `SELECT id, from_alliance_id, to_alliance_id, from_player_id, created_at, doc
       FROM save_alliance_mail
       WHERE (to_alliance_id = ? OR from_alliance_id = ?) AND created_at > ?
       ORDER BY created_at ASC, id ASC`,
    )
    .bind(allianceId, allianceId, since)
    .all<{
      id: string;
      from_alliance_id: string;
      to_alliance_id: string;
      from_player_id: string;
      created_at: number;
      doc: string;
    }>();
  return (result.results ?? []).map((row) =>
    fromDoc(
      row.id,
      row.from_alliance_id,
      row.to_alliance_id,
      row.from_player_id,
      row.created_at,
      row.doc,
    ),
  );
}

async function trimDb(db: D1Like, toAllianceId: string): Promise<void> {
  const result = await db
    .prepare(
      `SELECT id FROM save_alliance_mail
       WHERE to_alliance_id = ?
       ORDER BY created_at ASC, id ASC`,
    )
    .bind(toAllianceId)
    .all<{ id: string }>();
  const ids = (result.results ?? []).map((row) => row.id);
  const extra = ids.length - ALLIANCE_MAIL_MAX_PER_ALLIANCE;
  for (let i = 0; i < extra; i += 1) {
    const id = ids[i];
    if (!id) continue;
    await db
      .prepare("DELETE FROM save_alliance_mail WHERE id = ? AND to_alliance_id = ?")
      .bind(id, toAllianceId)
      .run();
  }
}

function trimRecipient(rows: AllianceMailMessage[]): AllianceMailMessage[] {
  const sorted = [...rows].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  return sorted.slice(-ALLIANCE_MAIL_MAX_PER_ALLIANCE);
}

export async function listAllianceMail(
  db: D1Like | null | undefined,
  universe: UniverseState,
  playerId: string,
  since?: number,
): Promise<MailResult<{ messages: AllianceMailMessage[] }>> {
  const membership = memberAlliance(universe, playerId);
  if ("error" in membership) {
    return { ok: false, error: membership.error, status: membership.status };
  }
  const after = since != null && Number.isFinite(since) ? since : 0;
  if (db) {
    const messages = await listFromDb(db, membership.alliance.id, after);
    return { ok: true, messages };
  }
  const involved = memoryMail.filter((row) => involves(row, membership.alliance.id));
  const keptIncoming = new Set(
    trimRecipient(involved.filter((row) => row.toAllianceId === membership.alliance.id)).map(
      (row) => row.id,
    ),
  );
  const messages = involved
    .filter(
      (row) =>
        row.createdAt > after &&
        (row.fromAllianceId === membership.alliance.id || keptIncoming.has(row.id)),
    )
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  return { ok: true, messages };
}

export async function sendAllianceMail(
  db: D1Like | null | undefined,
  universe: UniverseState,
  fromPlayerId: string,
  toTagRaw: string,
  bodyRaw: string,
  now = Date.now(),
): Promise<MailResult<{ message: AllianceMailMessage }>> {
  const membership = memberAlliance(universe, fromPlayerId);
  if ("error" in membership) {
    return { ok: false, error: membership.error, status: membership.status };
  }
  if (!canModerate(membership.role)) {
    return { ok: false, error: "Only the Leader or an Officer can send alliance mail.", status: 403 };
  }
  const toTag = normalizeAllianceTag(toTagRaw);
  if (!toTag) return { ok: false, error: "Alliance tag required.", status: 400 };
  const body = stripControls(bodyRaw);
  if (!body) return { ok: false, error: "Message is empty.", status: 400 };
  if (body.length > ALLIANCE_MAIL_MAX_CHARS) {
    return {
      ok: false,
      error: `Message must be ${ALLIANCE_MAIL_MAX_CHARS} characters or fewer.`,
      status: 400,
    };
  }
  const target = allianceByTag(universe, toTag);
  if (!target) return { ok: false, error: "Alliance not found.", status: 400 };
  if (target.id === membership.alliance.id) {
    return { ok: false, error: "You cannot mail your own alliance.", status: 400 };
  }
  if (!allowSend(fromPlayerId, now)) {
    return {
      ok: false,
      error: `Mail limit is ${ALLIANCE_MAIL_RATE_PER_MIN} messages per minute.`,
      status: 400,
    };
  }
  const message: AllianceMailMessage = {
    id: `amail_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    fromAllianceId: membership.alliance.id,
    fromTag: membership.alliance.tag,
    fromName: membership.alliance.name,
    fromPlayerId,
    fromPlayerName: membership.playerName,
    toAllianceId: target.id,
    toTag: target.tag,
    toName: target.name,
    body,
    createdAt: now,
  };
  if (db) {
    await db
      .prepare(
        `INSERT INTO save_alliance_mail (id, to_alliance_id, from_alliance_id, from_player_id, created_at, doc)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        message.id,
        message.toAllianceId,
        message.fromAllianceId,
        message.fromPlayerId,
        message.createdAt,
        JSON.stringify({
          fromTag: message.fromTag,
          fromName: message.fromName,
          fromPlayerName: message.fromPlayerName,
          toTag: message.toTag,
          toName: message.toName,
          body: message.body,
        }),
      )
      .run();
    await trimDb(db, message.toAllianceId);
    return { ok: true, message };
  }
  memoryMail.push(message);
  const kept = new Set(
    trimRecipient(memoryMail.filter((row) => row.toAllianceId === target.id)).map((row) => row.id),
  );
  for (let i = memoryMail.length - 1; i >= 0; i -= 1) {
    const row = memoryMail[i]!;
    if (row.toAllianceId === target.id && !kept.has(row.id)) memoryMail.splice(i, 1);
  }
  return { ok: true, message };
}
