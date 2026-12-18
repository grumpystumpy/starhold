import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ACS_HOLD_MAX_MS,
  ACS_JOIN_WINDOW_MS,
  OCCUPATION_DURATION_MS,
  fleetCargoCapacity,
  flightSecondsOneWay,
  fuelCostOneWay,
  normalizeFleetShips,
  type PlayerView,
} from "@starhold/game";
import { fmt, fmtEta } from "./format";
import {
  buildFleetSendReview,
  fleetReviewTimeZone,
  formatFleetClock,
  renderFleetSendReview,
  type FleetSendReviewInput,
} from "./fleet-send-review";
import { napAttackDecision, napAttackWarning } from "./nap-attack";
import { fleetComposer } from "./render-fleets-composer";
import {
  blankFleetDraft,
  fleetDraftAfterPreset,
  type FleetDraft,
} from "./render-fleets-draft";

function input(partial: Partial<FleetSendReviewInput> = {}): FleetSendReviewInput {
  return {
    mission: "harvest",
    missionLabel: "Harvest debris",
    coords: { galaxy: 1, system: 1, slot: 4 },
    targetType: "debris",
    targetLabel: "Debris 1:1:4",
    ownTarget: false,
    nowMs: 1_700_000_000_000,
    timeZone: "UTC",
    cruiseSeconds: 120,
    cruiseFuel: 40,
    cargo: 100,
    speedPercent: 100,
    previewSeconds: 120,
    previewFuel: 40,
    openAcs: false,
    joiningAcs: false,
    ...partial,
  };
}

function view(): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: {
      id: "p1",
      name: "Alpha",
      research: {},
      fleetPresets: [
        {
          id: "preset-raid",
          name: "Raid pack",
          intent: "raid",
          builtIn: true,
          ships: { scout: 2 },
        },
      ],
    },
    planet: {
      id: "pl1",
      name: "Home",
      kind: "planet",
      coords: { galaxy: 1, system: 1, slot: 8 },
      ships: { scout: 5 },
      buildings: {},
    },
    roster: [
      {
        id: "p2",
        name: "Veteran",
        planetId: "pl2",
        pointsHint: 3000,
        coords: { galaxy: 1, system: 1, slot: 1 },
      },
    ],
    ownedPlanets: [
      {
        id: "pl1",
        name: "Home",
        coords: { galaxy: 1, system: 1, slot: 8 },
        isHome: true,
        isActive: true,
        isMoon: false,
      },
      {
        id: "pl9",
        name: "Far Holding",
        coords: { galaxy: 1, system: 1, slot: 3 },
        isHome: false,
        isActive: false,
        isMoon: false,
      },
    ],
    galaxy: {
      galaxy: 1,
      system: 1,
      slots: [],
      asteroids: [],
      pirateBase: null,
      alienBase: null,
    },
    fleets: [],
    fleetSlotCap: 5,
    expeditionSlotCap: 2,
    universe: { speed: 1, fleetSpeed: 1 },
    alliance: { id: "ally_1", tag: "SOL" },
    openAcsGroups: [
      {
        id: "acs_join_1",
        mission: "raid",
        fleetIds: ["flt_a", "flt_b"],
        joinClosesAt: 1_700_000_000_000 + 60_000,
      },
    ],
  } as unknown as PlayerView;
}

function draft(partial: Partial<FleetDraft>): FleetDraft {
  return {
    ...blankFleetDraft(),
    step: 2,
    counts: { scout: 1 },
    ...partial,
  };
}

describe("fleet send review", () => {
  it("estimates a return for harvest and labels duration apart from the clock", () => {
    const review = buildFleetSendReview(input());
    assert.match(review.limitText, /full speed and drive research/);
    assert.match(review.limitText, /Officers, class, and route bonuses are applied by the server/);
    assert.match(review.limitText, /not included here/);
    assert.match(review.limitText, /estimates, not promises/);
    assert.match(review.speedNote, /preview only/);
    assert.match(review.speedNote, /not sent to the server/);
    assert.match(review.speedNote, /full speed/);
    assert.equal(review.returnMode, "estimated");
    assert.equal(review.outboundSeconds, 120);
    assert.equal(review.returnSeconds, 240);
    assert.equal(review.fuel, 40);
    assert.match(review.returnText, /Estimated return/);
    assert.match(review.returnText, /Not guaranteed/);
    assert.doesNotMatch(review.returnText, /Guaranteed return/);
    assert.match(review.holdText, /No hold/);
    assert.equal(
      review.arrivalClock,
      formatFleetClock(1_700_000_000_000 + 120_000, "UTC"),
    );
    assert.match(review.arrivalClock ?? "", /UTC/);
    const html = renderFleetSendReview(review);
    assert.match(html, /data-testid="fleet-review-outbound"/);
    assert.match(html, /Duration /);
    assert.match(html, /data-testid="fleet-review-arrival"/);
    assert.match(html, /Clock /);
    assert.match(html, /<dl>/);
    assert.doesNotMatch(html, /title=/);
  });

  it("does not promise a return for station, transport, or Moon Bridge", () => {
    const station = buildFleetSendReview(
      input({ mission: "deploy", missionLabel: "Station / Deploy (one-way)", ownTarget: true }),
    );
    assert.equal(station.returnMode, "stay");
    assert.equal(station.returnClock, null);
    assert.match(station.returnText, /No return flight/);

    const haul = buildFleetSendReview(
      input({ mission: "transport", missionLabel: "Transport cargo (own worlds)" }),
    );
    assert.equal(haul.returnMode, "stay");
    assert.equal(haul.returnClock, null);

    const jump = buildFleetSendReview(
      input({
        mission: "jump",
        missionLabel: "Moon Bridge (moon → moon)",
        cruiseSeconds: 900,
        ownTarget: true,
      }),
    );
    assert.equal(jump.outboundSeconds, 1);
    assert.equal(jump.returnMode, "stay");
    assert.equal(jump.returnClock, null);
    assert.match(jump.speedNote, /Moon Bridge does not use the speed control/);
    assert.match(jump.holdText, /1 second/);
  });

  it("refuses a return clock for colonize, expedition, occupy, and combat", () => {
    const colonize = buildFleetSendReview(
      input({ mission: "colonize", missionLabel: "Colonize empty slot" }),
    );
    assert.equal(colonize.returnMode, "conditional");
    assert.equal(colonize.returnClock, null);
    assert.match(colonize.returnText, /No guaranteed return/);

    const expedition = buildFleetSendReview(
      input({ mission: "expedition", missionLabel: "Expedition (deep space)" }),
    );
    assert.equal(expedition.returnClock, null);
    assert.match(expedition.holdText, /No separate hold/);
    assert.match(expedition.returnText, /black hole/);

    const occupy = buildFleetSendReview(
      input({ mission: "occupy", missionLabel: "Occupation (Mothership)" }),
    );
    assert.equal(occupy.returnClock, null);
    assert.match(occupy.returnText, /2 days/);
    assert.equal(OCCUPATION_DURATION_MS, 2 * 24 * 60 * 60 * 1000);

    const raid = buildFleetSendReview(
      input({ mission: "raid", missionLabel: "Raid / attack" }),
    );
    assert.equal(raid.returnClock, null);
    assert.match(raid.holdText, /No Joint Strike/);
    assert.match(raid.returnText, /full-strength flight back would take as long as the flight out, but the game cannot promise that/);

    const strike = buildFleetSendReview(
      input({ mission: "raid", missionLabel: "Raid / attack", openAcs: true }),
    );
    assert.equal(strike.returnClock, null);
    assert.match(strike.holdText, /15 minutes/);
    assert.match(strike.holdText, /30 minutes/);
    assert.equal(ACS_JOIN_WINDOW_MS, 15 * 60 * 1000);
    assert.equal(ACS_HOLD_MAX_MS, 30 * 60 * 1000);
  });

  it("does not invent a flight when the destination is missing", () => {
    const review = buildFleetSendReview(
      input({ coords: null, cruiseSeconds: null, cruiseFuel: null, previewSeconds: null, previewFuel: null }),
    );
    assert.equal(review.outboundSeconds, null);
    assert.equal(review.arrivalClock, null);
    assert.equal(review.fuel, null);
    assert.equal(review.returnClock, null);
    assert.equal(review.returnText, "Pick a target to see times.");
    assert.equal(review.holdText, "Pick a target to see hold time.");
    const html = renderFleetSendReview(review);
    assert.match(html, /Not available/);
  });

  it("recalculates when speed, ships, or target change and keeps launch fuel at full cruise", () => {
    const full = buildFleetSendReview(input({ mission: "raid", missionLabel: "Raid / attack" }));
    const slow = buildFleetSendReview(
      input({
        mission: "raid",
        missionLabel: "Raid / attack",
        speedPercent: 40,
        previewSeconds: 300,
        previewFuel: 16,
      }),
    );
    assert.equal(full.fuel, slow.fuel);
    assert.equal(full.outboundSeconds, slow.outboundSeconds);
    assert.match(slow.speedNote, /not sent/);
    assert.match(slow.speedNote, /fuel ~16 deut/);
    assert.doesNotMatch(full.speedNote, /not sent: flight/);

    const nearer = buildFleetSendReview(
      input({ mission: "raid", missionLabel: "Raid / attack", cruiseSeconds: 30, cruiseFuel: 8 }),
    );
    assert.notEqual(nearer.outboundSeconds, full.outboundSeconds);
    assert.notEqual(nearer.fuel, full.fuel);

    const other = buildFleetSendReview(
      input({
        mission: "raid",
        missionLabel: "Raid / attack",
        coords: { galaxy: 2, system: 3, slot: 4 },
        targetLabel: "Attack Veteran",
      }),
    );
    assert.match(renderFleetSendReview(other), /2:3:4/);
    assert.doesNotMatch(renderFleetSendReview(full), /2:3:4/);
  });

  it("shows the review on the composer and clamps preset and max counts to orbit", () => {
    const preset = fleetDraftAfterPreset(blankFleetDraft(), "raid", { scout: 2 });
    const html = fleetComposer(view(), false, preset);
    assert.match(html, /data-testid="fleet-send-review"/);
    assert.match(html, /data-testid="fleet-review-mission"[^>]*>Raid \/ attack/);
    assert.match(html, /value="2"/);
    assert.match(html, /2× Recon Drone/);
    assert.doesNotMatch(html, /99×/);
    assert.match(html, new RegExp(fleetReviewTimeZone().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

    const maxed = fleetComposer(
      view(),
      false,
      draft({ mission: "raid", targetPlanetId: "pl2", counts: { scout: 99 } }),
    );
    assert.match(maxed, /value="5"/);
    assert.match(maxed, /5× Recon Drone/);
    assert.doesNotMatch(maxed, /99×/);
    const fuel = fuelCostOneWay(
      { galaxy: 1, system: 1, slot: 8 },
      { galaxy: 1, system: 1, slot: 1 },
      normalizeFleetShips({ scout: 5 }),
    );
    assert.match(maxed, new RegExp(`${fuel} deuterium, one way`));

    const own = fleetComposer(
      view(),
      false,
      draft({ mission: "deploy", targetPlanetId: "pl9", counts: { scout: 1 } }),
    );
    assert.match(own, /No return flight/);
    assert.match(own, /Far Holding/);

    const foreign = fleetComposer(
      view(),
      false,
      draft({ mission: "deploy", targetPlanetId: "pl2", counts: { scout: 1 } }),
    );
    assert.match(foreign, /Estimated return, not a combat result/);

    const joined = fleetComposer(
      view(),
      false,
      draft({
        mission: "raid",
        targetPlanetId: "pl2",
        counts: { scout: 1 },
        acsGroupId: "acs_join_1",
        openAcs: true,
      }),
    );
    assert.match(joined, /value="acs_join_1" selected/);
    assert.match(joined, /15 minutes/);
    assert.match(joined, /No guaranteed return/);
  });

  it("warns on a NAP attack and still leaves Send enabled", () => {
    const base = view();
    const pact = {
      ...base,
      roster: [{ ...base.roster[0], allianceTag: "FOE" }],
      alliance: {
        id: "ally_1",
        tag: "SOL",
        relations: [
          {
            allianceId: "ally_foe",
            name: "Foes",
            tag: "FOE",
            kind: "nap",
            status: "active",
            initiatedBy: "ally_1",
            since: 1,
            canAccept: false,
            canCancel: true,
          },
        ],
      },
    } as unknown as PlayerView;
    const warning = napAttackWarning(pact, { mission: "raid", planetId: "pl2" });
    assert.match(warning ?? "", /Non-aggression pact with \[FOE\]/);
    assert.match(warning ?? "", /This attack is allowed/);
    assert.equal(napAttackDecision(warning, () => false), "stop");
    assert.equal(napAttackDecision(warning, () => true), "send");
    assert.equal(napAttackDecision(null, () => false), "send");
    assert.equal(napAttackDecision(warning, undefined), "send");
    assert.equal(napAttackWarning(pact, { mission: "espionage", planetId: "pl2" }), null);
    assert.equal(
      napAttackWarning(
        {
          ...pact,
          alliance: {
            ...pact.alliance!,
            relations: [{ ...pact.alliance!.relations![0]!, kind: "war", status: "active" }],
          },
        } as PlayerView,
        { mission: "raid", planetId: "pl2" },
      ),
      null,
    );
    const html = fleetComposer(
      pact,
      false,
      draft({ mission: "raid", targetPlanetId: "pl2", counts: { scout: 1 } }),
    );
    assert.match(html, /data-testid="fleet-nap-warning"/);
    assert.match(html, /This attack is allowed/);
    const button = html.match(/<button[^>]*data-testid="launch-fleet"[^>]*>/)?.[0] ?? "";
    assert.doesNotMatch(button, /disabled/);
  });

  it("stacks the review on a phone width without a hover-only fact", () => {
    const css = readFileSync(
      fileURLToPath(new URL("./styles-base.css", import.meta.url)),
      "utf8",
    );
    const block = css.slice(css.indexOf(".fleet-review {"));
    assert.match(block, /@media \(max-width: 640px\)/);
    assert.match(block, /grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    assert.doesNotMatch(block.slice(0, block.indexOf(".fleet-speed")), /:hover/);
  });
});

function buttonTag(html: string, testId: string): string {
  const match = html.match(new RegExp(`<button\\b[^>]*data-testid="${testId}"[^>]*>`));
  assert.ok(match, `missing button ${testId}`);
  return match[0];
}

function transportView(): PlayerView {
  const base = view();
  base.player.research = { cargoHoldTech: 2 };
  base.planet.ships = { scout: 2 };
  base.planet.resources = { metal: 8000, crystal: 8000, deuterium: 50000 };
  const colony = base.ownedPlanets.find((planet) => planet.id === "pl9");
  assert.ok(colony);
  colony.coords = { galaxy: 1, system: 3, slot: 8 };
  return base;
}

describe("transport mission clarity", () => {
  const origin = { galaxy: 1, system: 1, slot: 8 };
  const target = { galaxy: 1, system: 3, slot: 8 };

  function cruise(counts: { scout: number }) {
    const ships = normalizeFleetShips(counts);
    return {
      ships,
      seconds: flightSecondsOneWay(origin, target, ships, 1, 0, undefined, 0),
      fuel: fuelCostOneWay(origin, target, ships),
      cap: fleetCargoCapacity(ships, 2),
    };
  }

  it("matches formulas-travel for cargo, arrival, return, and deuterium", () => {
    const expected = cruise({ scout: 1 });
    assert.equal(expected.cap, 55);
    const html = fleetComposer(
      transportView(),
      false,
      draft({
        mission: "transport",
        targetPlanetId: "pl9",
        counts: { scout: 1 },
        cargo: { metal: 20, crystal: 10, deuterium: 5 },
        speedPercent: 100,
      }),
    );
    const clock = formatFleetClock(
      1_700_000_000_000 + expected.seconds * 1000,
      fleetReviewTimeZone(),
    );
    assert.match(html, /data-testid="mission-transport"[^>]*selected/);
    assert.match(html, /data-testid="fleet-transfer-cargo"/);
    assert.match(
      html,
      new RegExp(`${fmt(35)} used / ${fmt(expected.cap)} available`),
    );
    assert.match(html, new RegExp(`Duration ${fmtEta(expected.seconds).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    assert.match(html, /data-testid="fleet-transfer-eta"/);
    assert.match(html, new RegExp(`ETA ${clock.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    assert.match(html, /data-testid="fleet-transfer-return"/);
    assert.match(html, /Return time: No return flight/);
    assert.doesNotMatch(html, /data-testid="fleet-review-return"[^>]*>[^<]*Clock /);
    assert.match(
      html,
      new RegExp(
        `data-testid="fleet-transfer-fuel"[^>]*>${fmt(expected.fuel)} deuterium, one way, at full cruise`,
      ),
    );
    assert.doesNotMatch(html, /data-testid="fleet-cargo-over-capacity"/);
    assert.doesNotMatch(buttonTag(html, "launch-fleet"), /disabled/);
    assert.doesNotMatch(html, /active-fleets|combat report/i);
  });

  it("warns when cargo is over capacity and still leaves send unchanged", () => {
    const expected = cruise({ scout: 1 });
    const html = fleetComposer(
      transportView(),
      false,
      draft({
        mission: "transport",
        targetPlanetId: "pl9",
        counts: { scout: 1 },
        speedPercent: 40,
        cargo: { metal: -5, crystal: 1.9, deuterium: 60 },
      }),
    );
    assert.match(html, /61 used \/ 55 available/);
    assert.match(html, /data-testid="fleet-cargo-over-capacity"/);
    assert.match(html, /Cargo exceeds fleet capacity \(55\)/);
    assert.match(
      html,
      new RegExp(`${fmt(expected.fuel)} deuterium, one way, at full cruise`),
    );
    const previewFuel = Math.max(1, Math.ceil(expected.fuel * 0.4));
    assert.doesNotMatch(
      html,
      new RegExp(
        `data-testid="fleet-transfer-fuel"[^>]*>${fmt(previewFuel)} deuterium, one way(?!, at full cruise)`,
      ),
    );
    assert.match(html, new RegExp(`fuel ~${fmt(previewFuel)} deut`));
    assert.match(html, /Return time: No return flight/);
    assert.equal(
      buildFleetSendReview(
        input({
          mission: "transport",
          missionLabel: "Transport cargo (own worlds)",
          cargo: expected.cap,
          cargoLoaded: 61,
          cruiseSeconds: expected.seconds,
          cruiseFuel: expected.fuel,
        }),
      ).returnClock,
      null,
    );
    assert.doesNotMatch(buttonTag(html, "launch-fleet"), /disabled/);
    assert.match(html, /data-cargo-metal/);
    assert.match(html, /data-cargo-crystal/);
    assert.match(html, /data-cargo-deuterium/);
  });

  it("stacks cargo inputs on a phone width", () => {
    const css = readFileSync(
      fileURLToPath(new URL("./styles-panels.css", import.meta.url)),
      "utf8",
    );
    const block = css.slice(css.indexOf(".cargo-load {"));
    assert.match(block, /\.cargo-load input \{[^}]*min-width:\s*0/);
    assert.match(block, /@media \(max-width: 640px\)/);
    assert.match(block, /grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  });

  it("does not add the transfer lines to a raid review", () => {
    const html = fleetComposer(
      transportView(),
      false,
      draft({ mission: "raid", targetPlanetId: "pl2", counts: { scout: 1 } }),
    );
    assert.doesNotMatch(html, /data-testid="fleet-transfer-cargo"/);
    assert.doesNotMatch(html, /data-testid="fleet-transfer-eta"/);
    assert.doesNotMatch(html, /data-testid="fleet-cargo-over-capacity"/);
    assert.match(html, /Clock /);
  });
});
