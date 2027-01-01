import "./test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { Coordinates, FleetMission, PlayerView } from "@starhold/game";
import {
  flightProgress,
  galaxyFlightLayerHtml,
  plotFleetOnMap,
  quadraticPoint,
  type FlightPlot,
} from "./fleet-flight";
import { orbitPoint } from "./galaxy-orbit";

const origin: Coordinates = { galaxy: 1, system: 4, slot: 1 };
const target: Coordinates = { galaxy: 1, system: 4, slot: 6 };

function plot(
  now: number,
  extra: {
    phase?: FleetMission["phase"];
    mission?: FleetMission["mission"];
    hostile?: boolean;
    origin?: Coordinates | null;
    target?: Coordinates;
    reducedMotion?: boolean;
    id?: string;
  } = {},
): FlightPlot {
  const plotted = plotFleetOnMap({
    fleet: {
      id: extra.id ?? "fleet-1",
      mission: extra.mission ?? "raid",
      phase: extra.phase ?? "outbound",
      departedAt: 0,
      arrivesAt: 100,
      targetCoords: extra.target ?? target,
    },
    hostile: extra.hostile ?? false,
    origin: extra.origin === undefined ? origin : extra.origin,
    galaxy: 1,
    system: 4,
    now,
    reducedMotion: extra.reducedMotion ?? false,
    bend: 0,
  });
  assert.ok(plotted);
  return plotted;
}

describe("fleet flight interpolation", () => {
  it("maps departure and arrival onto 0%, 50%, and 100%", () => {
    assert.equal(flightProgress(0, 100, 0), 0);
    assert.equal(flightProgress(0, 100, 50), 0.5);
    assert.equal(flightProgress(0, 100, 100), 1);
    assert.equal(flightProgress(0, 100, 140), 1);
    assert.equal(flightProgress(0, 100, -5), 0);
    const start = plot(0);
    const mid = plot(50);
    const end = plot(100);
    assert.equal(start.progress, 0);
    assert.equal(mid.progress, 0.5);
    assert.equal(end.progress, 1);
    assert.deepEqual(start.at, start.start);
    assert.deepEqual(end.at, end.end);
    assert.deepEqual(mid.at, quadraticPoint(mid.start, mid.control, mid.end, 0.5));
    const slot1 = orbitPoint(1);
    const slot6 = orbitPoint(6);
    assert.ok(slot1 && slot6);
    assert.ok(Math.abs(start.at.left - slot1.left) < 0.02);
    assert.ok(Math.abs(start.at.top - slot1.top) < 0.02);
    assert.ok(Math.abs(end.at.left - slot6.left) < 0.02);
    assert.ok(Math.abs(end.at.top - slot6.top) < 0.02);
    assert.ok(Math.abs(mid.at.left - (slot1.left + slot6.left) / 2) < 0.05);
    assert.equal(start.kind, "outbound");
  });

  it("runs a returning leg from the target back to the origin", () => {
    const leaving = plot(0, { phase: "returning" });
    const home = plot(100, { phase: "returning" });
    const slot1 = orbitPoint(1);
    const slot6 = orbitPoint(6);
    assert.ok(slot1 && slot6);
    assert.equal(leaving.kind, "returning");
    assert.ok(Math.abs(leaving.at.left - slot6.left) < 0.02);
    assert.ok(Math.abs(leaving.at.top - slot6.top) < 0.02);
    assert.ok(Math.abs(home.at.left - slot1.left) < 0.02);
    assert.ok(Math.abs(home.at.top - slot1.top) < 0.02);
    assert.equal(plot(50, { mission: "expedition" }).kind, "expedition");
  });

  it("brings a hostile fleet in from the rim to the target slot", () => {
    const inbound = plot(0, { hostile: true, origin: null });
    const arrived = plot(100, { hostile: true, origin: null });
    const slot6 = orbitPoint(6);
    assert.ok(slot6);
    assert.equal(inbound.kind, "hostile");
    assert.equal(arrived.kind, "hostile");
    assert.ok(Math.hypot(inbound.at.left - slot6.left, inbound.at.top - slot6.top) > 4);
    assert.ok(Math.abs(arrived.at.left - slot6.left) < 0.02);
    assert.ok(Math.abs(arrived.at.top - slot6.top) < 0.02);
    assert.equal(
      plotFleetOnMap({
        fleet: {
          id: "away",
          mission: "raid",
          phase: "outbound",
          departedAt: 0,
          arrivesAt: 100,
          targetCoords: { galaxy: 2, system: 9, slot: 3 },
        },
        hostile: false,
        origin: { galaxy: 2, system: 9, slot: 1 },
        galaxy: 1,
        system: 4,
        now: 50,
        reducedMotion: false,
      }),
      null,
    );
  });

  it("draws the path and a static marker when motion is reduced", () => {
    const view = {
      now: 50,
      player: { id: "p1" },
      ownedPlanets: [{ id: "home", coords: origin }],
      fleets: [
        {
          id: "fleet-1",
          ownerPlayerId: "p1",
          originPlanetId: "home",
          targetCoords: target,
          mission: "raid",
          phase: "outbound",
          departedAt: 0,
          arrivesAt: 100,
        },
      ],
      hostileInbound: [],
    } as unknown as PlayerView;
    const html = galaxyFlightLayerHtml({
      view,
      galaxy: 1,
      system: 4,
      now: 50,
      reducedMotion: true,
    });
    assert.match(html, /data-testid="galaxy-flight-fleet-1"/);
    assert.match(html, /data-flight-kind="outbound"/);
    assert.match(html, /data-flight-motion="static"/);
    assert.match(html, /data-flight-progress="0.5000"/);
    assert.match(html, /data-testid="galaxy-flight-trail-fleet-1"/);
    assert.match(html, /aria-label="Raid · outbound · /);
    assert.match(html, /class="galaxy-flight-tip"/);
    assert.doesNotMatch(html, /animation-duration/);
    assert.doesNotMatch(html, /offset-path/);
    const moving = galaxyFlightLayerHtml({
      view,
      galaxy: 1,
      system: 4,
      now: 50,
      reducedMotion: false,
    });
    assert.match(moving, /data-flight-motion="animate"/);
    assert.match(moving, /animation-duration:100ms/);
    assert.match(moving, /offset-path:path\('/);
    const css = readFileSync(
      fileURLToPath(new URL("./ui/styles-panels.css", import.meta.url)),
      "utf8",
    );
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(css, /\.galaxy-flight-marker[\s\S]*animation:\s*none/);
    assert.match(css, /offset-path:\s*none/);
    // B7-240: the wide-screen trail weight applies at every width.
    assert.match(css, /@media \(min-width: 0px\) \{\s*\.galaxy-flight-trail \{ stroke-width: 0\.85/);
  });
});
