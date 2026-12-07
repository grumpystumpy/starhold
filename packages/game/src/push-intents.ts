import type { FleetMission, UniverseState } from "./types.js";

/** One commander, one phone, one tablet, one desktop, one spare. */
export const PUSH_DEVICE_CAP = 4;
/**
 * Tickle sends per invocation. A reused VAPID JWT is about 0.01 ms and one
 * fresh sign is about 0.5 ms, so 20 tickles stay under the 10 ms free-plan
 * CPU cap. Encrypting each body was about 0.9 ms and would not.
 */
export const PUSH_SENDS_PER_INVOCATION = 20;

const NPC_IDS = new Set(["npc_pirates", "npc_aliens"]);

export type PushAlertKind = "hostile-inbound" | "fleet-return" | "combat-report";

export interface PushIntent {
  dedupeKey: string;
  playerId: string;
  kind: PushAlertKind;
  title: string;
  body: string;
  ttlSec: number;
  urgency: "high" | "normal";
  topic: string;
}

export interface PushFleetSnap {
  id: string;
  ownerPlayerId: string;
  targetPlayerId: string | null;
  targetPlanetId: string | null;
  mission: FleetMission["mission"];
  phase: FleetMission["phase"];
  arrivesAt: number;
}

export interface PushSnap {
  fleets: PushFleetSnap[];
  reportIds: string[];
  returnKeys: string[];
}

function realPlayer(universe: UniverseState, id: string | null | undefined): id is string {
  return typeof id === "string" && !NPC_IDS.has(id) && Boolean(universe.players[id]);
}

function hiddenFortress(universe: UniverseState, planetId: string | null): boolean {
  if (!planetId) return false;
  const planet = universe.planets[planetId];
  return Boolean(planet?.flags?.mini && planet.flags.miniKind === "fortress");
}

function topicOf(id: string): string {
  if (id.length <= 32) return id;
  let hash = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  }
  return `t${(hash >>> 0).toString(36)}`;
}

function arrivalStamp(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function pushSnap(universe: UniverseState): PushSnap {
  const fleets: PushFleetSnap[] = [];
  for (const fleet of Object.values(universe.fleets ?? {})) {
    fleets.push({
      id: fleet.id,
      ownerPlayerId: fleet.ownerPlayerId,
      targetPlayerId: fleet.targetPlayerId,
      targetPlanetId: fleet.targetPlanetId,
      mission: fleet.mission,
      phase: fleet.phase,
      arrivesAt: fleet.arrivesAt,
    });
  }
  const returnKeys: string[] = [];
  for (const player of Object.values(universe.players ?? {})) {
    for (const entry of player.eventLog ?? []) {
      if (entry.kind !== "fleetReturn") continue;
      const fleetId = typeof entry.meta?.fleetId === "string" ? entry.meta.fleetId : entry.id;
      returnKeys.push(`${player.id}:${fleetId}`);
    }
  }
  return {
    fleets,
    reportIds: Object.keys(universe.reports ?? {}),
    returnKeys,
  };
}

export function pushIntentsBetween(
  universe: UniverseState,
  before: PushSnap,
  now: number,
): PushIntent[] {
  const intents: PushIntent[] = [];
  const seenFleet = new Set(before.fleets.map((fleet) => fleet.id));
  for (const fleet of Object.values(universe.fleets ?? {})) {
    if (seenFleet.has(fleet.id)) continue;
    if (fleet.mission !== "raid" || fleet.phase !== "outbound") continue;
    if (!realPlayer(universe, fleet.targetPlayerId)) continue;
    if (fleet.ownerPlayerId === fleet.targetPlayerId) continue;
    if (hiddenFortress(universe, fleet.targetPlanetId)) continue;
    const planet = fleet.targetPlanetId ? universe.planets[fleet.targetPlanetId] : undefined;
    const name = planet?.name ?? "your planet";
    const ttlSec = Math.max(60, Math.min(7 * 24 * 3600, Math.ceil((fleet.arrivesAt - now) / 1000)));
    intents.push({
      dedupeKey: `${fleet.targetPlayerId}:hostile-inbound:${fleet.id}`,
      playerId: fleet.targetPlayerId,
      kind: "hostile-inbound",
      title: "Hostile fleet inbound",
      body: `${name}. Arrives ${arrivalStamp(fleet.arrivesAt)}.`,
      ttlSec,
      urgency: "high",
      topic: topicOf(fleet.id),
    });
  }

  const seenReturn = new Set(before.returnKeys);
  for (const player of Object.values(universe.players ?? {})) {
    if (!realPlayer(universe, player.id)) continue;
    for (const entry of player.eventLog ?? []) {
      if (entry.kind !== "fleetReturn") continue;
      const fleetId = typeof entry.meta?.fleetId === "string" ? entry.meta.fleetId : entry.id;
      const key = `${player.id}:${fleetId}`;
      if (seenReturn.has(key)) continue;
      const planetId = typeof entry.meta?.planetId === "string" ? entry.meta.planetId : "";
      const name = universe.planets[planetId]?.name ?? "your planet";
      intents.push({
        dedupeKey: `${player.id}:fleet-return:${fleetId}`,
        playerId: player.id,
        kind: "fleet-return",
        title: "Fleet returned",
        body: `Your fleet is back at ${name}.`,
        ttlSec: 3600,
        urgency: "normal",
        topic: topicOf(fleetId),
      });
    }
  }

  const seenReport = new Set(before.reportIds);
  for (const [id, report] of Object.entries(universe.reports ?? {})) {
    if (seenReport.has(id)) continue;
    const recipients = new Set<string>();
    if (realPlayer(universe, report.attackerPlayerId)) recipients.add(report.attackerPlayerId);
    if (realPlayer(universe, report.defenderPlayerId)) recipients.add(report.defenderPlayerId);
    for (const participant of report.acsParticipantIds ?? []) {
      if (realPlayer(universe, participant)) recipients.add(participant);
    }
    for (const playerId of recipients) {
      intents.push({
        dedupeKey: `${playerId}:combat-report:${id}`,
        playerId,
        kind: "combat-report",
        title: "Combat report",
        body: "A new combat report is ready.",
        ttlSec: 3600,
        urgency: "normal",
        topic: topicOf(id),
      });
    }
  }
  return intents;
}
