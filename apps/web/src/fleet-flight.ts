import type {
  Coordinates,
  FleetMission,
  FleetPhase,
  MissionType,
  PlayerView,
} from "@starhold/game";
import { orbitPoint } from "./galaxy-orbit";
import { fmtEta, remainingSeconds } from "./ui/format";
import { escapeAttr, escapeHtml } from "./ui/render-escape";

/** Exit and entry points sit just outside the outer ring, in map percent. */
export const FLIGHT_RIM_RADIUS = 42;
/** Perpendicular bow of the trail, in map percent. Clamped so it stays on the map. */
export const FLIGHT_BEND = 6;

export type FlightTrailKind = "outbound" | "returning" | "expedition" | "hostile";

export interface FlightPoint {
  left: number;
  top: number;
}

export interface FlightPlot {
  id: string;
  kind: FlightTrailKind;
  phase: FleetPhase;
  progress: number;
  start: FlightPoint;
  end: FlightPoint;
  control: FlightPoint;
  at: FlightPoint;
  path: string;
  label: string;
  /** No continuous motion: reduced motion, holding, or a leg that is not mid-flight. */
  staticMotion: boolean;
  durationMs: number;
  elapsedMs: number;
}

export function flightProgress(departedAt: number, arrivesAt: number, now: number): number {
  if (!Number.isFinite(departedAt) || !Number.isFinite(arrivesAt) || !Number.isFinite(now)) {
    return 0;
  }
  if (arrivesAt <= departedAt) return now >= arrivesAt ? 1 : 0;
  const raw = (now - departedAt) / (arrivesAt - departedAt);
  if (raw <= 0) return 0;
  if (raw >= 1) return 1;
  return raw;
}

export function flightTrailKind(input: {
  hostile: boolean;
  mission: MissionType;
  phase: FleetPhase;
}): FlightTrailKind {
  if (input.hostile) return "hostile";
  if (input.mission === "expedition") return "expedition";
  if (input.phase === "returning") return "returning";
  return "outbound";
}

/** Stable left/right bow so two fleets on the same route do not stack. */
export function flightBend(id: string, amount = FLIGHT_BEND): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 33 + id.charCodeAt(i)) >>> 0;
  }
  return (hash % 2 === 0 ? 1 : -1) * amount;
}

/** Further from the star along the same ray. Used when a fleet leaves the system. */
export function outwardRim(from: FlightPoint, radius = FLIGHT_RIM_RADIUS): FlightPoint {
  const dx = from.left - 50;
  const dy = from.top - 50;
  const len = Math.hypot(dx, dy) || 1;
  return {
    left: round2(50 + (dx / len) * radius),
    top: round2(50 + (dy / len) * radius),
  };
}

/** Far side of the map, so an inbound fleet with no known origin crosses the system. */
export function oppositeRim(toward: FlightPoint, radius = FLIGHT_RIM_RADIUS): FlightPoint {
  const dx = toward.left - 50;
  const dy = toward.top - 50;
  const len = Math.hypot(dx, dy) || 1;
  return {
    left: round2(50 - (dx / len) * radius),
    top: round2(50 - (dy / len) * radius),
  };
}

export function curveControl(from: FlightPoint, to: FlightPoint, bend: number): FlightPoint {
  const mx = (from.left + to.left) / 2;
  const my = (from.top + to.top) / 2;
  const dx = to.left - from.left;
  const dy = to.top - from.top;
  const len = Math.hypot(dx, dy) || 1;
  return {
    left: clamp(mx + (-dy / len) * bend, 8, 92),
    top: clamp(my + (dx / len) * bend, 8, 92),
  };
}

/** Quadratic Bezier. t=0 is `from`, t=1 is `to`, t=0.5 bows toward `control`. */
export function quadraticPoint(
  from: FlightPoint,
  control: FlightPoint,
  to: FlightPoint,
  progress: number,
): FlightPoint {
  const t = progress <= 0 ? 0 : progress >= 1 ? 1 : progress;
  const u = 1 - t;
  return {
    left: round2(u * u * from.left + 2 * u * t * control.left + t * t * to.left),
    top: round2(u * u * from.top + 2 * u * t * control.top + t * t * to.top),
  };
}

export function flightPath(from: FlightPoint, control: FlightPoint, to: FlightPoint): string {
  return `M ${fmt(from.left)} ${fmt(from.top)} Q ${fmt(control.left)} ${fmt(control.top)} ${fmt(to.left)} ${fmt(to.top)}`;
}

function missionName(mission: MissionType): string {
  switch (mission) {
    case "deploy":
      return "Deploy";
    case "raid":
      return "Raid";
    case "transport":
      return "Transport";
    case "espionage":
      return "Espionage";
    case "colonize":
      return "Colonize";
    case "harvest":
      return "Harvest";
    case "harvestAsteroid":
      return "Harvest asteroid";
    case "expedition":
      return "Expedition";
    case "pirateRaid":
      return "Pirate raid";
    case "alienRaid":
      return "Alien raid";
    case "jump":
      return "Jump";
    case "occupy":
      return "Occupy";
    default: {
      const unexpected: never = mission;
      return unexpected;
    }
  }
}

function phaseWord(phase: FleetPhase, hostile: boolean): string {
  if (hostile) return "incoming";
  switch (phase) {
    case "returning":
      return "returning";
    case "holding":
      return "holding";
    case "outbound":
      return "outbound";
    default: {
      const unexpected: never = phase;
      return unexpected;
    }
  }
}

interface PlacedEnd {
  kind: "orbit" | "deep" | "outside";
  point: FlightPoint | null;
}

function placeEnd(
  coords: Coordinates | null,
  galaxy: number,
  system: number,
): PlacedEnd {
  if (!coords || coords.galaxy !== galaxy || coords.system !== system) {
    return { kind: "outside", point: null };
  }
  const orbit = orbitPoint(coords.slot);
  if (!orbit) return { kind: "deep", point: null };
  return { kind: "orbit", point: { left: round2(orbit.left), top: round2(orbit.top) } };
}

/**
 * Current leg on this system's map.
 * Returning runs target → origin. Everyone else runs origin → target.
 * A deep-space or off-map end becomes a rim point just outside the rings.
 */
export function flightLegEnds(
  origin: Coordinates | null,
  target: Coordinates,
  galaxy: number,
  system: number,
  reversed: boolean,
): { start: FlightPoint; end: FlightPoint } | null {
  const from = placeEnd(reversed ? target : origin, galaxy, system);
  const to = placeEnd(reversed ? origin : target, galaxy, system);
  if (from.kind === "outside" && to.kind === "outside") return null;
  if (from.kind === "deep" && to.kind === "deep") return null;
  if (from.kind === "orbit" && to.kind === "orbit" && from.point && to.point) {
    return { start: from.point, end: to.point };
  }
  if (from.kind === "orbit" && from.point) {
    return { start: from.point, end: outwardRim(from.point) };
  }
  if (to.kind === "orbit" && to.point) {
    return { start: oppositeRim(to.point), end: to.point };
  }
  return null;
}

export function plotFleetOnMap(input: {
  fleet: Pick<
    FleetMission,
    "id" | "mission" | "phase" | "departedAt" | "arrivesAt" | "targetCoords"
  >;
  hostile: boolean;
  origin: Coordinates | null;
  galaxy: number;
  system: number;
  now: number;
  reducedMotion: boolean;
  bend?: number;
}): FlightPlot | null {
  const reversed = !input.hostile && input.fleet.phase === "returning";
  const ends = flightLegEnds(
    input.origin,
    input.fleet.targetCoords,
    input.galaxy,
    input.system,
    reversed,
  );
  if (!ends) return null;
  const progress = flightProgress(input.fleet.departedAt, input.fleet.arrivesAt, input.now);
  const bend = input.bend ?? flightBend(input.fleet.id);
  const control = curveControl(ends.start, ends.end, bend);
  const at =
    input.fleet.phase === "holding" && !reversed
      ? ends.end
      : quadraticPoint(ends.start, control, ends.end, progress);
  const span = input.fleet.arrivesAt - input.fleet.departedAt;
  const durationMs = Number.isFinite(span) ? Math.max(0, span) : 0;
  const elapsedMs = Number.isFinite(input.now - input.fleet.departedAt)
    ? Math.max(0, input.now - input.fleet.departedAt)
    : 0;
  const midFlight = progress > 0 && progress < 1 && durationMs > 0;
  const kind = flightTrailKind({
    hostile: input.hostile,
    mission: input.fleet.mission,
    phase: input.fleet.phase,
  });
  const label = `${missionName(input.fleet.mission)} · ${phaseWord(input.fleet.phase, input.hostile)} · ${fmtEta(remainingSeconds(input.fleet.arrivesAt, input.now))}`;
  return {
    id: input.fleet.id,
    kind,
    phase: input.fleet.phase,
    progress,
    start: ends.start,
    end: ends.end,
    control,
    at,
    path: flightPath(ends.start, control, ends.end),
    label,
    staticMotion: input.reducedMotion || input.fleet.phase === "holding" || !midFlight,
    durationMs,
    elapsedMs,
  };
}

export function collectFlightAnchors(view: PlayerView): Map<string, Coordinates> {
  const anchors = new Map<string, Coordinates>();
  const put = (id: string | null | undefined, coords: Coordinates | null | undefined) => {
    if (!id || !coords || anchors.has(id)) return;
    anchors.set(id, coords);
  };
  for (const body of view.ownedPlanets ?? []) put(body.id, body.coords);
  for (const slot of view.galaxy?.slots ?? []) {
    put(slot.planetId, slot.coords);
    put(slot.moonId, slot.coords);
  }
  for (const mini of view.galaxy?.minis ?? []) put(mini.planetId, mini.coords);
  for (const row of view.roster ?? []) put(row.planetId, row.coords);
  return anchors;
}

export function plotsForGalaxy(input: {
  view: PlayerView;
  galaxy: number;
  system: number;
  now: number;
  reducedMotion: boolean;
}): FlightPlot[] {
  const anchors = collectFlightAnchors(input.view);
  const ownId = input.view.player?.id;
  const rows: Array<{ fleet: FleetMission; hostile: boolean }> = [
    ...(input.view.fleets ?? [])
      .filter((fleet) => !ownId || fleet.ownerPlayerId === ownId)
      .map((fleet) => ({ fleet, hostile: false })),
    ...(input.view.hostileInbound ?? []).map((fleet) => ({ fleet, hostile: true })),
  ];
  const plots: FlightPlot[] = [];
  for (const row of rows) {
    const plot = plotFleetOnMap({
      fleet: row.fleet,
      hostile: row.hostile,
      origin: anchors.get(row.fleet.originPlanetId) ?? null,
      galaxy: input.galaxy,
      system: input.system,
      now: input.now,
      reducedMotion: input.reducedMotion,
    });
    if (plot) plots.push(plot);
  }
  return plots;
}

function markerStyle(plot: FlightPlot): string {
  const pos = `left:${fmt(plot.at.left)}%;top:${fmt(plot.at.top)}%`;
  if (plot.staticMotion) return pos;
  const path = plot.path.replace(/'/g, "");
  return `${pos};offset-path:path('${path}');animation-duration:${Math.round(plot.durationMs)}ms;animation-delay:-${Math.round(plot.elapsedMs)}ms`;
}

export function galaxyFlightLayerHtml(input: {
  view: PlayerView;
  galaxy: number;
  system: number;
  now: number;
  reducedMotion: boolean;
}): string {
  const plots = plotsForGalaxy(input);
  if (plots.length === 0) return "";
  const trails = plots
    .map((plot) => {
      const id = escapeAttr(plot.id);
      const d = escapeAttr(plot.path);
      return `<path class="galaxy-flight-trail-glow galaxy-flight-trail-${plot.kind}" d="${d}" /><path class="galaxy-flight-trail galaxy-flight-trail-${plot.kind}" data-testid="galaxy-flight-trail-${id}" d="${d}" />`;
    })
    .join("");
  const markers = plots
    .map((plot) => {
      const id = escapeAttr(plot.id);
      const label = escapeAttr(plot.label);
      const motion = plot.staticMotion ? "static" : "animate";
      const cls = plot.staticMotion ? " is-static" : "";
      return `<button type="button" class="galaxy-flight-marker galaxy-flight-${plot.kind}${cls}" data-testid="galaxy-flight-${id}" data-flight-kind="${plot.kind}" data-flight-progress="${plot.progress.toFixed(4)}" data-flight-motion="${motion}" style="${markerStyle(plot)}" aria-label="${label}"><span class="galaxy-flight-chevron" aria-hidden="true"></span><span class="galaxy-flight-tip" role="tooltip">${escapeHtml(plot.label)}</span></button>`;
    })
    .join("");
  return `<svg class="galaxy-flight-layer" viewBox="0 0 100 100" aria-hidden="true">${trails}</svg>${markers}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, min: number, max: number): number {
  return round2(Math.min(max, Math.max(min, n)));
}

function fmt(n: number): string {
  return round2(n).toFixed(2);
}
