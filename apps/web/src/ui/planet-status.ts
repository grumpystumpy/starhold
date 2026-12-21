import {
  BUILDINGS,
  DEFENSES,
  SHIPS,
  type FleetMission,
  type PlayerView,
} from "@starhold/game";
import { fmt, fmtCoords, fmtEta, remainingSeconds } from "./format";
import { queueProgressHtml, type QueueClock } from "./queue-progress";
import { escapeAttr, escapeHtml } from "./render-escape";
import { isBuildIdle } from "./idle-marker";

type Body = PlayerView["ownedPlanets"][number];

export type PlanetListBody = {
  id: string;
  name: string;
  coords: { galaxy: number; system: number; slot: number };
  isHome?: boolean;
  isMoon?: boolean;
  isMini?: boolean;
  buildQueueHead?: Body["buildQueueHead"];
  shipQueueHead?: Body["shipQueueHead"];
  defenseQueueHead?: Body["defenseQueueHead"];
};

type QueueLine = { label: string; completesAt?: number };

function queueLines(body: PlanetListBody): QueueLine[] {
  const lines: QueueLine[] = [];
  const build = body.buildQueueHead;
  if (build) {
    const name = BUILDINGS[build.buildingId]?.name ?? build.buildingId;
    lines.push({
      label: `Building ${name} to L${fmt(build.targetLevel)}`,
      completesAt: build.completesAt,
    });
  }
  const ship = body.shipQueueHead;
  if (ship) {
    const name = SHIPS[ship.shipId]?.name ?? ship.shipId;
    lines.push({
      label: `Building ${fmt(ship.count)} ${name}`,
      completesAt: ship.completesAt,
    });
  }
  const defense = body.defenseQueueHead;
  if (defense) {
    const name = DEFENSES[defense.defenseId]?.name ?? defense.defenseId;
    lines.push({
      label: `Building ${fmt(defense.count)} ${name}`,
      completesAt: defense.completesAt,
    });
  }
  return lines;
}

function soonest(lines: QueueLine[]): { line: QueueLine; more: number } | null {
  if (lines.length === 0) return null;
  const ranked = [...lines].sort((a, b) => {
    const aa = a.completesAt ?? Number.POSITIVE_INFINITY;
    const bb = b.completesAt ?? Number.POSITIVE_INFINITY;
    return aa - bb;
  });
  return { line: ranked[0]!, more: lines.length - 1 };
}

export function planetChipNameHtml(body: PlanetListBody): string {
  const kind = body.isMini ? " · Mini" : body.isMoon ? " · Moon" : "";
  return `${escapeHtml(body.name)}${kind}${body.isHome ? " ★" : ""}`;
}

/** Short option suffix. Timers do not fit in a phone `<option>`. */
export function planetOptionMarker(
  body: PlanetListBody,
  hostile: readonly Pick<FleetMission, "mission" | "targetPlanetId">[] = [],
): string {
  const bits: string[] = [];
  if (isBuildIdle(body)) {
    bits.push("idle");
  } else if (body.buildQueueHead || body.shipQueueHead || body.defenseQueueHead) {
    bits.push("building");
  }
  if (hostile.some((fleet) => fleet.mission === "raid" && fleet.targetPlanetId === body.id)) {
    bits.push("ATTACK");
  }
  return bits.length ? ` · ${bits.join(" · ")}` : "";
}

export function planetOptionText(
  body: PlanetListBody,
  hostile: readonly Pick<FleetMission, "mission" | "targetPlanetId">[] = [],
): string {
  const kind = body.isMini ? " · Mini" : body.isMoon ? " · Moon" : "";
  const base = `${body.name}${kind}${body.isHome ? " ★" : ""} (${fmtCoords(body.coords)})`;
  return base + planetOptionMarker(body, hostile);
}

function etaHtml(completesAt: number, now: number, clock: QueueClock | null): string {
  const eta = `<span data-eta-until="${completesAt}">${escapeHtml(fmtEta(remainingSeconds(completesAt, now)))}</span>`;
  if (!clock) return eta;
  return `${eta}${queueProgressHtml(now, { ...clock, completesAt })}`;
}

/** One ellipsized status line: soonest queue, then raid and scan tags. */
export function planetStatusInnerHtml(
  body: PlanetListBody,
  hostile: readonly FleetMission[] = [],
  now = Date.now(),
  clocks?: ReadonlyMap<string, QueueClock> | null,
): string {
  const parts: string[] = [];
  if (isBuildIdle(body) && queueLines(body).length === 0) {
    parts.push('<span class="idle-marker" data-testid="idle-marker" aria-label="Idle — nothing building"><span class="idle-dot" aria-hidden="true"></span>Idle</span>');
  }
  const next = soonest(queueLines(body));
  if (next) {
    let text = escapeHtml(next.line.label);
    if (typeof next.line.completesAt === "number") {
      const clock = clocks?.get(`${body.id}:${next.line.completesAt}`) ?? null;
      text += ` · ${etaHtml(next.line.completesAt, now, clock)}`;
    }
    if (next.more > 0) text += ` · +${fmt(next.more)} more`;
    parts.push(`<span class="planet-queue">${text}</span>`);
  }
  const raids = hostile.filter(
    (fleet) => fleet.mission === "raid" && fleet.targetPlanetId === body.id,
  );
  if (raids.length > 0) {
    const raid = raids.reduce((a, b) => (a.arrivesAt <= b.arrivesAt ? a : b));
    parts.push(
      `<span class="planet-attack" data-testid="planet-attack-${escapeAttr(body.id)}" aria-label="Attack inbound">Attack inbound · ${etaHtml(raid.arrivesAt, now, null)}</span>`,
    );
  }
  const scans = hostile.some(
    (fleet) => fleet.mission === "espionage" && fleet.targetPlanetId === body.id,
  );
  if (scans) {
    parts.push(
      `<span class="planet-scan" data-testid="planet-scan-${escapeAttr(body.id)}">Scan inbound</span>`,
    );
  }
  return parts.join(" ");
}
