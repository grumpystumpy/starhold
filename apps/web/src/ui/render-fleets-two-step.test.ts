import "../test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  SHIP_ORDER,
  SHIPS,
  allianceBonusesForPlayer,
  coordDistance,
  createAlliance,
  createUniverse,
  flightSecondsOneWay,
  fuelCostOneWay,
  joinUniverse,
  launchFleet,
  normalizeFleetShips,
  fleetCargoCapacity,
  type PlayerView,
} from "@starhold/game";
import { fmt, fmtEta } from "./format";
import { syncChangedInputTypeValue } from "./morph-dom";
import { flashHtml } from "./render-chrome-join";
import { fleetComposer, flightPreview } from "./render-fleets-composer";
import { buildQuantityReason } from "./render-chrome-rows";
import { fleetDraftForPage } from "./render-app";
import { readFleetFormIn } from "../main-fleet-form";
import {
  doApplyFleetPreset,
  doGalaxyFleetAction,
  doGalaxyFleetPreset,
  doGalaxyHarvest,
  doGalaxySpy,
  doLaunchFleet,
  GALAXY_SPY_PROBES,
} from "../main-actions-fleet";
import { clearFlash, root, session, setPaintImpl } from "../session";
import {
  blankFleetDraft,
  fleetDraftAfterBack,
  fleetDraftAfterNext,
  fleetDraftAfterPreset,
  fleetDraftWithAcsPrefill,
  fleetShipTotal,
  rememberFleetDraft,
  rememberedFleetDraft,
  salvageFleetForm,
  type FleetDraft,
} from "./render-fleets-draft";

type Fake = {
  attrs: Record<string, string>;
  value: string;
  checked: boolean;
  max: string;
  children: Fake[];
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  querySelector(sel: string): Fake | null;
  querySelectorAll(sel: string): Fake[];
};

function matches(el: Fake, sel: string): boolean {
  const checked = sel.endsWith(":checked");
  const base = checked ? sel.slice(0, -":checked".length) : sel;
  if (checked && !el.checked) return false;
  if (base.startsWith("#")) return el.attrs.id === base.slice(1);
  const parts = base.match(/^([a-z]+)?\[([^\]=]+)(?:="([^"]*)")?\]$/);
  if (!parts) return false;
  const [, tag, attr, val] = parts;
  if (tag && el.attrs.tag !== tag) return false;
  if (val == null) return Object.prototype.hasOwnProperty.call(el.attrs, attr!);
  return el.attrs[attr!] === val;
}

function make(attrs: Record<string, string>, children: Fake[] = []): Fake {
  const el: Fake = {
    attrs,
    value: attrs.value ?? "",
    checked: attrs.checked === "1",
    max: attrs.max ?? "",
    children,
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name]! : null;
    },
    setAttribute(name, value) {
      attrs[name] = value;
    },
    querySelector(sel) {
      for (const child of el.children) {
        if (matches(child, sel)) return child;
        const nested = child.querySelector(sel);
        if (nested) return nested;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out: Fake[] = [];
      for (const child of el.children) {
        if (matches(child, sel)) out.push(child);
        out.push(...child.querySelectorAll(sel));
      }
      return out;
    },
  };
  return el;
}

function host(form: Fake): HTMLElement {
  return make({ tag: "div" }, [form]) as unknown as HTMLElement;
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
      ships: { scout: 5, helioBuoy: 3 },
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
    ownedPlanets: [],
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
    openAcsGroups: [],
  } as unknown as PlayerView;
}

function draft(partial: Partial<FleetDraft> = {}): FleetDraft {
  return {
    ...blankFleetDraft(),
    ...partial,
    counts: partial.counts ?? {},
    cargo: partial.cargo ?? {},
  };
}

function buttonTag(html: string, testId: string): string {
  const match = html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`));
  assert.ok(match, `missing ${testId}`);
  return match[0];
}

describe("fleet send two-step", () => {
  it("keeps a typed ship count when the input changes to hidden", () => {
    const numberInput = { type: "number", value: "1" };
    const hiddenInput = { type: "hidden", value: "1" };
    syncChangedInputTypeValue(numberInput, hiddenInput);
    assert.equal(numberInput.value, "1");
  });

  it("blocks the fleet composer while vacation mode is on", () => {
    const base = view();
    base.player.vacationMode = { startedAt: 1 };
    const html = fleetComposer(base, false, draft({ step: 1, counts: { scout: 1 } }));
    assert.match(html, /Vacation mode is on\. New fleets cannot launch\./);
    assert.match(buttonTag(html, "fleet-next"), /disabled/);
  });

  it("step 1 renders ship inputs and no coords or mission inputs", () => {
    const empty = fleetComposer(view(), false, draft({ step: 1 }));
    assert.match(empty, /data-testid="fleet-count-scout"/);
    assert.match(empty, /in orbit 5/);
    assert.match(empty, /data-testid="fleet-slot-counters"/);
    assert.match(empty, /Fleets 0\/5 · Expeditions 0\/2/);
    assert.doesNotMatch(empty, /name="fleet-mission"/);
    assert.doesNotMatch(empty, /id="fleet-target"/);
    assert.doesNotMatch(empty, /data-testid="fleet-coords"/);
    assert.doesNotMatch(empty, /data-testid="fleet-speed"/);
    assert.doesNotMatch(empty, /data-fleet-count="helioBuoy"/);
    assert.match(empty, /data-testid="fleet-count-scout"[^>]*value="1"|value="1"[^>]*data-testid="fleet-count-scout"/);
    assert.doesNotMatch(buttonTag(empty, "fleet-next"), /disabled/);
    assert.match(buttonTag(empty, "fleet-next"), /type="submit"/);
    assert.match(buttonTag(empty, "fleet-next"), /data-fleet-action="next"/);
    const cleared = fleetComposer(view(), false, draft({ step: 1, counts: { scout: 0 } }));
    assert.match(cleared, /data-testid="fleet-count-scout"[^>]*value="0"|value="0"[^>]*data-testid="fleet-count-scout"/);
    assert.match(buttonTag(cleared, "fleet-next"), /disabled/);
    const over = fleetComposer(view(), false, draft({ step: 1, counts: { scout: 99 } }));
    assert.match(over, /data-testid="fleet-count-scout"[^>]*value="5"|value="5"[^>]*data-testid="fleet-count-scout"/);

    const armed = fleetComposer(
      view(),
      false,
      draft({ step: 1, counts: { scout: 1 } }),
    );
    assert.doesNotMatch(buttonTag(armed, "fleet-next"), /disabled/);
    assert.match(armed, /data-fleet-count="scout"[^>]*value="1"|value="1"[^>]*data-fleet-count="scout"/);
  });

  it("Next shows the ship summary and Back keeps the amounts", () => {
    const start = draft({
      step: 1,
      counts: { scout: 3 },
      mission: "raid",
      targetPlanetId: "pl2",
      speedPercent: 50,
      cargo: { metal: 10, crystal: 0, deuterium: 0 },
    });
    const next = fleetDraftAfterNext(start);
    assert.ok(next);
    assert.equal(next.step, 2);
    assert.equal(next.counts.scout, 3);
    assert.equal(fleetDraftAfterNext(draft({ step: 1, counts: {} })), null);

    const step2 = fleetComposer(view(), false, next);
    assert.match(step2, /data-fleet-step="2"/);
    assert.match(step2, /data-testid="fleet-ship-summary"/);
    assert.match(step2, /3× Recon Drone/);
    assert.match(step2, /data-testid="fleet-coords"/);
    assert.match(step2, /Coords .*1:1:1.* · planet/);
    assert.match(step2, /name="fleet-mission"/);
    assert.match(step2, /data-testid="mission-raid"[^>]*selected/);
    assert.match(buttonTag(step2, "fleet-back"), /type="button"/);
    assert.match(buttonTag(step2, "launch-fleet"), /type="submit"/);
    assert.match(buttonTag(step2, "launch-fleet"), /data-fleet-action="send"/);
    const ships = normalizeFleetShips({ scout: 3 });
    const eta = Math.max(
      1,
      Math.round(
        flightSecondsOneWay(
          { galaxy: 1, system: 1, slot: 8 },
          { galaxy: 1, system: 1, slot: 1 },
          ships,
          1,
          0,
        ) * (100 / 50),
      ),
    );
    assert.match(step2, new RegExp(fmtEta(eta).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(step2, new RegExp(`cargo ${fleetCargoCapacity(ships).toLocaleString("en-US")}`));
    assert.match(step2, /value="50" selected/);
    assert.match(step2, /data-testid="fleet-speed-note"/);

    const back = fleetDraftAfterBack(next);
    assert.equal(back.step, 1);
    assert.equal(back.counts.scout, 3);
    assert.equal(back.speedPercent, 50);
    assert.equal(back.targetPlanetId, "pl2");
    const step1 = fleetComposer(view(), false, back);
    assert.match(step1, /data-fleet-step="1"/);
    assert.match(step1, /value="3"/);
    assert.doesNotMatch(step1, /id="fleet-target"/);
    assert.doesNotMatch(step1, /name="fleet-mission"/);
  });

  it("send payload matches the one-page form and ignores speed", () => {
    const mission = make(
      { tag: "select", name: "fleet-mission", value: "raid" },
    );
    mission.value = "raid";
    const target = make({ tag: "select", id: "fleet-target" });
    target.value = "coords:1:2:4";
    const scout = make({ tag: "input", "data-fleet-count": "scout", value: "3" });
    scout.value = "3";
    const acs = make({ tag: "input", id: "fleet-open-acs", type: "checkbox" });
    const join = make({ tag: "select", id: "fleet-acs-join" });
    join.value = "";
    const oldForm = make(
      { tag: "form", id: "fleet-form" },
      [mission, target, scout, acs, join],
    );
    const speed = make({ tag: "select", "data-fleet-speed": "10", value: "10" });
    speed.value = "10";
    const step2 = make(
      { tag: "form", id: "fleet-form", "data-fleet-step": "2" },
      [mission, target, scout, acs, join, speed],
    );
    const oldPayload = readFleetFormIn(host(oldForm));
    const nextPayload = readFleetFormIn(host(step2));
    assert.deepEqual(nextPayload, oldPayload);
    assert.ok(oldPayload);
    assert.equal(oldPayload.mission, "raid");
    assert.deepEqual(oldPayload.targetCoords, { galaxy: 1, system: 2, slot: 4 });
    assert.equal(oldPayload.ships.scout, 3);
    assert.equal(oldPayload.ships.helioBuoy, 0);
    for (const id of SHIP_ORDER) {
      if (id !== "scout") assert.equal(oldPayload.ships[id], 0);
    }
    assert.equal("speed" in oldPayload, false);
    assert.equal("speedPercent" in oldPayload, false);
    assert.equal(JSON.stringify(nextPayload).includes("speed"), false);
  });

  it("a re-render on step 2 keeps the step and entered values", () => {
    const filled = draft({
      step: 2,
      mission: "raid",
      targetCoords: { galaxy: 1, system: 2, slot: 4 },
      counts: { scout: 4 },
      speedPercent: 40,
      openAcs: true,
      cargo: { metal: 8, crystal: 0, deuterium: 0 },
    });
    const form = make(
      { tag: "form", id: "fleet-form", "data-fleet-step": "2" },
      [
        (() => {
          const radio = make({
            tag: "select",
            name: "fleet-mission",
            value: "raid",
          });
          radio.value = "raid";
          return radio;
        })(),
        (() => {
          const select = make({ tag: "select", id: "fleet-target" });
          select.value = "coords:1:2:4";
          return select;
        })(),
        (() => {
          const input = make({ tag: "input", "data-fleet-count": "scout" });
          input.value = "4";
          return input;
        })(),
        (() => {
          const box = make({ tag: "input", id: "fleet-open-acs", checked: "1" });
          box.checked = true;
          return box;
        })(),
        (() => {
          const select = make({ tag: "select", "data-fleet-speed": "40" });
          select.value = "40";
          return select;
        })(),
      ],
    );
    rememberFleetDraft(null);
    const first = salvageFleetForm(host(form));
    assert.ok(first);
    const again = salvageFleetForm(host(form));
    assert.deepEqual(again, first);
    assert.equal(again?.step, 2);
    assert.equal(again?.counts.scout, 4);
    assert.equal(again?.speedPercent, 40);
    assert.equal(again?.mission, "raid");
    assert.equal(again?.openAcs, true);
    assert.deepEqual(again?.targetCoords, { galaxy: 1, system: 2, slot: 4 });

    const html = fleetComposer(view(), false, again);
    assert.match(html, /data-fleet-step="2"/);
    assert.match(html, /value="4"/);
    assert.match(html, /value="40" selected/);
    assert.match(html, /data-testid="fleet-open-acs"[^>]*checked/);
    assert.match(html, /4× Recon Drone/);
    const fuel = Math.max(
      1,
      Math.ceil(
        fuelCostOneWay(
          { galaxy: 1, system: 1, slot: 8 },
          { galaxy: 1, system: 2, slot: 4 },
          normalizeFleetShips({ scout: 4 }),
        ) * (40 / 100),
      ),
    );
    assert.match(html, new RegExp(`fuel ~${fuel.toLocaleString("en-US")} deut`));
  });

  it("a galaxy or preset prefill with coords and ships opens step 2", () => {
    const base = draft({
      step: 1,
      counts: { scout: 2 },
      targetCoords: { galaxy: 9, system: 4, slot: 16 },
    });
    const galaxy = fleetDraftWithAcsPrefill(base, {
      coords: { galaxy: 9, system: 4, slot: 16 },
      mission: "raid",
      note: "",
      openAcs: true,
    });
    assert.equal(galaxy.step, 2);
    assert.equal(galaxy.counts.scout, 2);
    const html = fleetComposer(view(), false, galaxy);
    assert.match(html, /data-fleet-step="2"/);
    assert.match(html, /data-testid="mission-raid"[^>]*selected/);
    assert.match(html, /value="coords:9:4:16" selected/);
    assert.match(html, /2× Recon Drone/);
    assert.match(html, /data-testid="fleet-open-acs"[^>]*checked/);

    const bare = fleetDraftWithAcsPrefill(null, {
      coords: { galaxy: 9, system: 4, slot: 16 },
      mission: "raid",
      note: "",
      openAcs: true,
    });
    assert.equal(bare.step, 1);
    assert.equal(fleetShipTotal(bare.counts), 0);
    assert.doesNotMatch(fleetComposer(view(), false, bare), /name="fleet-mission"/);

    const preset = fleetDraftAfterPreset(
      draft({ step: 1, targetCoords: { galaxy: 2, system: 3, slot: 4 } }),
      "raid",
      { scout: 2 },
    );
    assert.equal(preset.step, 2);
    assert.equal(preset.mission, "raid");
    assert.deepEqual(preset.targetCoords, { galaxy: 2, system: 3, slot: 4 });
    assert.match(fleetComposer(view(), false, preset), /data-fleet-step="2"/);
    assert.match(fleetComposer(view(), false, preset), /2× Recon Drone/);
  });

  it("applies alliance flight mods to cargo, fuel, and speed the same way launch does", () => {
    const origin = { galaxy: 1, system: 2, slot: 3 };
    const destination = { galaxy: 1, system: 2, slot: 8 };
    const flight = {
      fleetSpeed: 1.1,
      cargoMult: 1.2,
      fuelMult: 1 / 1.2,
      shipArmor: 1.1,
    };
    const custom = {
      ...view(),
      planet: { ...view().planet, coords: origin, ships: { hauler: 4 } },
      universe: { id: "u", name: "U", speed: 1, fleetSpeed: 1 },
      player: {
        ...view().player,
        research: { cargoHoldTech: 0, combustionDrive: 0, fleetSpeedTech: 0 },
      },
      roster: [
        {
          id: "p2",
          name: "Veteran",
          planetId: "pl2",
          pointsHint: 3000,
          coords: destination,
        },
      ],
      alliance: { ...view().alliance, flight },
    } as PlayerView;
    const ships = normalizeFleetShips({ hauler: 4 });
    const preview = flightPreview(custom, { hauler: 4 }, destination, 100);
    assert.equal(
      preview.cap,
      fleetCargoCapacity(ships, 0, flight.cargoMult),
    );
    assert.equal(
      preview.fuel,
      fuelCostOneWay(origin, destination, ships, flight.fuelMult),
    );
    assert.equal(
      preview.eta,
      flightSecondsOneWay(
        origin,
        destination,
        ships,
        custom.universe.fleetSpeed * flight.fleetSpeed,
        0,
        undefined,
        0,
      ),
    );
    const html = fleetComposer(
      custom,
      false,
      draft({
        step: 2,
        mission: "deploy",
        counts: { hauler: 4 },
        targetCoords: destination,
        speedPercent: 100,
      }),
    );
    assert.match(html, new RegExp(`cargo ${fmt(preview.cap!)}`));
    assert.match(html, new RegExp(`${fmt(preview.fuel!)} deuterium`));
  });

  it("applies war-capital speed to the composer ETA and skips jumps", () => {
    const origin = { galaxy: 1, system: 2, slot: 3 };
    const destination = { galaxy: 1, system: 2, slot: 8 };
    const flight = { fleetSpeed: 1.1, cargoMult: 1, fuelMult: 1, shipArmor: 1 };
    const custom = {
      ...view(),
      planet: { ...view().planet, coords: origin },
      universe: { id: "u", name: "U", speed: 1, fleetSpeed: 1 },
      player: {
        ...view().player,
        research: { cargoHoldTech: 0, combustionDrive: 0, fleetSpeedTech: 0 },
      },
      alliance: {
        ...view().alliance,
        flight,
        warCapital: {
          planetId: "mini_1",
          lockedName: "Keep",
          coords: destination,
          speedMult: 1.5,
          canDesignate: false,
          blockedReason: null,
          choices: [],
        },
      },
    } as PlayerView;
    const ships = normalizeFleetShips({ hauler: 4 });
    const preview = flightPreview(custom, { hauler: 4 }, destination, 100, "deploy");
    assert.equal(
      preview.eta,
      flightSecondsOneWay(
        origin,
        destination,
        ships,
        custom.universe.fleetSpeed * flight.fleetSpeed * 1.5,
        0,
        undefined,
        0,
      ),
    );
    const jumped = flightPreview(custom, { hauler: 4 }, destination, 100, "jump");
    assert.equal(
      jumped.eta,
      flightSecondsOneWay(
        origin,
        destination,
        ships,
        custom.universe.fleetSpeed * flight.fleetSpeed,
        0,
        undefined,
        0,
      ),
    );
    assert.ok((preview.eta ?? 0) < (jumped.eta ?? 0));
  });

  it("disables launch and shows error hint when swarm units are selected without a Mothership", () => {
    const customView: PlayerView = {
      ...view(),
      planet: {
        ...view().planet,
        ships: { swarmDrone: 10, swarmMothership: 1, scout: 5 },
      },
    };

    const step1WithoutMS = fleetComposer(
      customView,
      false,
      draft({ step: 1, counts: { swarmDrone: 5 } }),
    );
    assert.match(buttonTag(step1WithoutMS, "fleet-next"), /disabled/);
    assert.match(step1WithoutMS, /data-testid="fleet-need-mothership"/);
    assert.match(step1WithoutMS, /Swarm drones\/harvesters must ride a Mothership/);

    const step1WithMS = fleetComposer(
      customView,
      false,
      draft({ step: 1, counts: { swarmDrone: 5, swarmMothership: 1 } }),
    );
    assert.doesNotMatch(buttonTag(step1WithMS, "fleet-next"), /disabled/);
    assert.doesNotMatch(step1WithMS, /data-testid="fleet-need-mothership"/);

    const step2WithoutMS = fleetComposer(
      customView,
      false,
      draft({
        step: 2,
        counts: { swarmDrone: 5 },
        targetPlanetId: "pl2",
        mission: "raid",
      }),
    );
    assert.match(buttonTag(step2WithoutMS, "launch-fleet"), /disabled/);
    assert.match(step2WithoutMS, /data-testid="fleet-need-mothership"/);
    assert.match(step2WithoutMS, /Swarm drones\/harvesters must ride a Mothership/);

    const step2WithMS = fleetComposer(
      customView,
      false,
      draft({
        step: 2,
        counts: { swarmDrone: 5, swarmMothership: 1 },
        targetPlanetId: "pl2",
        mission: "raid",
      }),
    );
    assert.doesNotMatch(buttonTag(step2WithMS, "launch-fleet"), /disabled/);
    assert.doesNotMatch(step2WithMS, /data-testid="fleet-need-mothership"/);
  });

  it("puts the block reason beside Next and Send and clears it when the constraint lifts", () => {
    const empty = fleetComposer(view(), false, draft({ step: 1 }));
    assert.doesNotMatch(empty, /data-testid="fleet-next-blocked"/);
    assert.doesNotMatch(buttonTag(empty, "fleet-next"), /disabled/);
    const zero = fleetComposer(view(), false, draft({ step: 1, counts: { scout: 0 } }));
    assert.match(zero, /data-testid="fleet-next-blocked"/);
    assert.match(zero, /Select at least one ship\./);
    const none = fleetComposer(
      { ...view(), planet: { ...view().planet, ships: {} } },
      false,
      draft({ step: 1 }),
    );
    assert.match(none, /No ships in orbit on this colony\./);
    assert.match(none, /<a href="\/shipyard" data-nav="shipyard" data-testid="fleet-empty-shipyard">Go to Shipyard<\/a>/);
    const armed = fleetComposer(view(), false, draft({ step: 1, counts: { scout: 1 } }));
    assert.doesNotMatch(armed, /data-testid="fleet-next-blocked"/);
    assert.doesNotMatch(buttonTag(armed, "fleet-next"), /disabled/);

    const unsent = fleetComposer(
      view(),
      false,
      draft({ step: 2, mission: "raid", targetPlanetId: "pl2" }),
    );
    assert.match(unsent, /data-testid="fleet-send-blocked"/);
    assert.match(unsent, /Select at least one ship\./);
    assert.match(buttonTag(unsent, "launch-fleet"), /disabled/);

    const capped = fleetComposer(
      { ...view(), fleets: [{ mission: "deploy" } as PlayerView["fleets"][number]], fleetSlotCap: 1 },
      false,
      draft({ step: 2, counts: { scout: 1 }, mission: "raid", targetPlanetId: "pl2" }),
    );
    assert.match(capped, /Fleet slot limit reached \(Fleet OS → 1 slots\)\./);
    assert.match(buttonTag(capped, "launch-fleet"), /disabled/);

    const dryPlanet = {
      ...view().planet,
      resources: { metal: 0, crystal: 0, deuterium: 0 },
    };
    const dry = fleetComposer(
      { ...view(), planet: dryPlanet },
      false,
      draft({ step: 2, counts: { scout: 1 }, mission: "raid", targetPlanetId: "pl2" }),
    );
    assert.match(dry, /Not enough deuterium for fuel \(need /);
    assert.match(buttonTag(dry, "launch-fleet"), /disabled/);

    const wet = fleetComposer(
      {
        ...view(),
        planet: { ...dryPlanet, resources: { metal: 0, crystal: 0, deuterium: 5000 } },
      },
      false,
      draft({ step: 2, counts: { scout: 1 }, mission: "raid", targetPlanetId: "pl2" }),
    );
    assert.doesNotMatch(wet, /data-testid="fleet-send-blocked"/);
    assert.doesNotMatch(buttonTag(wet, "launch-fleet"), /disabled/);

    const lock = "Needs Shipyard level 2 (you have 0).";
    assert.equal(
      buildQuantityReason({
        count: 4,
        locked: lock,
        queue: null,
        cost: { metal: 1, crystal: 1, deuterium: 0 },
        have: { metal: 100, crystal: 100, deuterium: 100 },
      }),
      lock,
    );
    assert.equal(
      buildQuantityReason({
        count: 1,
        locked: null,
        queue: "Ship queue is full.",
        cost: { metal: 1, crystal: 0, deuterium: 0 },
        have: { metal: 100, crystal: 0, deuterium: 0 },
      }),
      "Ship queue is full.",
    );
    assert.equal(
      buildQuantityReason({
        count: 3,
        locked: null,
        queue: null,
        cost: { metal: 10, crystal: 0, deuterium: 0 },
        have: { metal: 20, crystal: 0, deuterium: 0 },
      }),
      "Not enough resources.",
    );
    assert.equal(
      buildQuantityReason({
        count: 2,
        locked: null,
        queue: null,
        cost: { metal: 10, crystal: 0, deuterium: 0 },
        have: { metal: 20, crystal: 0, deuterium: 0 },
      }),
      null,
    );
  });

  it("renders one preset panel after ships in the phone disclosure and marks speed as preview-only", () => {
    const step1 = fleetComposer(view(), false, draft({ step: 1 }));
    assert.equal((step1.match(/data-testid="fleet-presets"/g) ?? []).length, 1);
    assert.ok(step1.indexOf('data-testid="fleet-orbit-ships"') < step1.indexOf('data-testid="fleet-presets"'));
    assert.match(step1, /<summary>Fleet presets<\/summary>/);
    for (const testId of [
      "fleet-preset",
      "fleet-preset-apply",
      "fleet-preset-name",
      "fleet-preset-save",
      "fleet-preset-delete",
    ]) {
      assert.match(step1, new RegExp(`data-testid="${testId}"`));
    }

    const step2 = fleetComposer(
      view(),
      false,
      draft({ step: 2, mission: "raid", targetPlanetId: "pl2" }),
    );
    assert.match(step2, /<label class="fleet-speed">\s*Speed \(preview only\)/);
  });
});

describe("fleet send result", () => {
  const originalQuery = root.querySelector;
  const originalFetch = globalThis.fetch;
  let posted = "";

  after(() => {
    root.querySelector = originalQuery;
    rememberFleetDraft(null);
    session.view = null;
    session.error = null;
    session.notice = null;
    session.busy = false;
    globalThis.fetch = originalFetch;
  });

  function install(form: Fake): void {
    const tree = host(form);
    root.querySelector = ((sel: string) =>
      tree.querySelector(sel)) as typeof root.querySelector;
  }

  it("successful send returns to step 1 cleared; a failed send stays and shows the error", async () => {
    const form = make(
      { tag: "form", id: "fleet-form", "data-fleet-step": "2" },
      [
        (() => {
          const input = make({ tag: "input", "data-fleet-count": "scout" });
          input.value = "3";
          return input;
        })(),
        (() => {
          const select = make({ tag: "select", id: "fleet-target" });
          select.value = "planet:pl2";
          return select;
        })(),
        (() => {
          const radio = make({
            tag: "select",
            name: "fleet-mission",
            value: "raid",
          });
          radio.value = "raid";
          return radio;
        })(),
      ],
    );
    install(form);
    const payload = readFleetFormIn(host(form));
    assert.ok(payload);
    assert.equal(payload.ships.helioBuoy, 0);
    session.view = view();
    session.busy = false;
    session.error = null;
    session.notice = null;
    let salvaged: FleetDraft | null = null;
    setPaintImpl(() => {
      salvaged = salvageFleetForm(root);
    });

    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      if (init?.method === "POST") posted = String(init.body ?? "");
      if (String(input).includes("/api/state")) {
        return new Response(JSON.stringify(session.view), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "Not enough deuterium" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    };
    try {
      await doLaunchFleet(payload);
    } finally {
      globalThis.fetch = original;
    }
    assert.match(posted, /"mission":"raid"/);
    assert.match(posted, /"scout":3/);
    assert.equal(posted.includes("speed"), false);
    assert.equal(posted.includes("helioBuoy"), true);
    const body = JSON.parse(posted) as { ships: { helioBuoy: number; scout: number } };
    assert.equal(body.ships.helioBuoy, 0);
    assert.equal(body.ships.scout, 3);
    assert.equal(session.error, "Not enough deuterium");
    assert.match(flashHtml(session.error, session.notice), /Not enough deuterium/);
    assert.match(flashHtml(session.error, session.notice), /data-testid="flash-error"/);
    assert.equal(salvaged?.step, 2);
    assert.equal(salvaged?.counts.scout, 3);
    assert.equal(salvaged?.targetPlanetId, "pl2");

    globalThis.fetch = async () =>
      new Response(JSON.stringify(session.view), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    try {
      await doLaunchFleet(payload);
    } finally {
      globalThis.fetch = original;
    }
    assert.equal(session.error, null);
    assert.match(session.notice ?? "", /launched/);
    assert.equal(salvaged?.step, 1);
    assert.equal(fleetShipTotal(salvaged?.counts), 0);
    assert.equal(salvaged?.targetPlanetId, null);
    assert.doesNotMatch(
      fleetComposer(view(), false, salvaged),
      /id="fleet-target"/,
    );
  });

  it("loads a preset with ships onto step 2", () => {
    const scout = make({ tag: "input", "data-fleet-count": "scout", max: "5" });
    scout.value = "0";
    scout.max = "5";
    const preset = make({ tag: "select", id: "fleet-preset" });
    preset.value = "preset-raid";
    const form = make(
      { tag: "form", id: "fleet-form", "data-fleet-step": "1" },
      [preset, scout],
    );
    install(form);
    rememberFleetDraft(
      draft({ step: 1, targetCoords: { galaxy: 3, system: 3, slot: 3 } }),
    );
    session.view = view();
    session.error = null;
    session.notice = null;
    setPaintImpl(() => {
      salvageFleetForm(root);
    });
    doApplyFleetPreset();
    const kept = salvageFleetForm(root);
    assert.equal(kept?.step, 2);
    assert.equal(kept?.mission, "raid");
    assert.equal(kept?.counts.scout, 2);
    assert.deepEqual(kept?.targetCoords, { galaxy: 3, system: 3, slot: 3 });
    assert.match(session.notice ?? "", /Loaded preset/);
  });

  it("loads a preset and caps swarm drones/harvesters to mothership capacity", () => {
    const mothership = make({
      tag: "input",
      "data-fleet-count": "swarmMothership",
      max: "1",
    });
    mothership.value = "0";
    mothership.max = "1";

    const drone = make({
      tag: "input",
      "data-fleet-count": "swarmDrone",
      max: "50000",
    });
    drone.value = "0";
    drone.max = "50000";

    const harvester = make({
      tag: "input",
      "data-fleet-count": "swarmHarvester",
      max: "5000",
    });
    harvester.value = "0";
    harvester.max = "5000";

    const preset = make({ tag: "select", id: "fleet-preset" });
    preset.value = "preset-swarm";

    const form = make(
      { tag: "form", id: "fleet-form", "data-fleet-step": "1" },
      [preset, mothership, drone, harvester],
    );
    install(form);

    const baseView = view();
    session.view = {
      ...baseView,
      player: {
        ...baseView.player,
        research: { swarmHold: 0 },
        fleetPresets: [
          {
            id: "preset-swarm",
            name: "Swarm Invasion",
            intent: "raid",
            builtIn: false,
            ships: {
              swarmMothership: 1,
              swarmDrone: 10_000,
              swarmHarvester: 2_000,
            },
          },
        ],
      },
      planet: {
        ...baseView.planet,
        ships: {
          swarmMothership: 1,
          swarmDrone: 50_000,
          swarmHarvester: 5_000,
        },
      },
    };

    session.error = null;
    session.notice = null;
    setPaintImpl(() => {
      salvageFleetForm(root);
    });

    doApplyFleetPreset();

    // 1 Mothership @ Swarm Hold 0 has 2,000 carry capacity.
    // Drones take priority: 2,000 drones loaded, 0 harvesters loaded.
    // Excess drones (48,000) and harvesters (5,000) stay on the planet.
    assert.equal(mothership.value, "1");
    assert.equal(drone.value, "2000");
    assert.equal(harvester.value, "0");

    const kept = salvageFleetForm(root);
    assert.equal(kept?.step, 2);
    assert.equal(kept?.counts.swarmMothership, 1);
    assert.equal(kept?.counts.swarmDrone, 2000);
    assert.equal(kept?.counts.swarmHarvester, 0);
  });
});

describe("galaxy fleet actions", () => {
  it("launches one espionage fleet with the configured probes at the clicked coordinates", async () => {
    const originalFetch = globalThis.fetch;
    const originalView = session.view;
    let posted = "";
    session.view = {
      ...view(),
      planet: { ...view().planet, ships: { probe: 2 } },
    };
    session.busy = false;
    setPaintImpl(() => {});
    globalThis.fetch = async (_input, init) => {
      posted = String(init?.body ?? "");
      return new Response(JSON.stringify({ fleets: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    try {
      await doGalaxySpy({ galaxy: 2, system: 9, slot: 4 });
    } finally {
      globalThis.fetch = originalFetch;
      session.view = originalView;
      session.busy = false;
      clearFlash();
      salvageFleetForm(root);
      rememberFleetDraft(null);
    }

    const payload = JSON.parse(posted) as {
      mission: string;
      ships: { probe: number };
      targetCoords: { galaxy: number; system: number; slot: number };
    };
    assert.equal(GALAXY_SPY_PROBES, 1);
    assert.equal(payload.mission, "espionage");
    assert.equal(payload.ships.probe, GALAXY_SPY_PROBES);
    assert.deepEqual(payload.targetCoords, { galaxy: 2, system: 9, slot: 4 });
  });

  it("shows an error and sends nothing when the active planet has no probes", async () => {
    const originalFetch = globalThis.fetch;
    const originalView = session.view;
    let requests = 0;
    session.view = {
      ...view(),
      planet: { ...view().planet, ships: {} },
    };
    session.busy = false;
    setPaintImpl(() => {});
    globalThis.fetch = async () => {
      requests += 1;
      return new Response("{}", { status: 200 });
    };

    try {
      await doGalaxySpy({ galaxy: 2, system: 9, slot: 4 });
      assert.equal(session.error, "No Spy Satellites in orbit.");
      assert.equal(requests, 0);
    } finally {
      globalThis.fetch = originalFetch;
      session.view = originalView;
      session.busy = false;
      clearFlash();
    }
  });

  it("consumes a galaxy attack prefill once instead of restoring the remembered step-2 draft", () => {
    const originalPage = session.activePage;
    const remembered = {
      ...blankFleetDraft(),
      step: 2 as const,
      counts: { scout: 1 },
    };
    Object.assign(window, {
      location: {
        href: "http://starhold.local/galaxy",
        pathname: "/galaxy",
        search: "",
        hash: "",
      },
      history: { pushState() {}, replaceState() {} },
    });
    rememberFleetDraft(remembered);
    session.activePage = "galaxy";

    doGalaxyFleetAction({ galaxy: 3, system: 8, slot: 7 }, "raid");
    assert.equal(session.activePage, "fleet");
    const emptyRoot = make({ tag: "div" }) as unknown as HTMLElement;
    const galaxyDraft = fleetDraftForPage(emptyRoot, "fleet");
    assert.equal(galaxyDraft?.mission, "raid");
    assert.deepEqual(galaxyDraft?.targetCoords, {
      galaxy: 3,
      system: 8,
      slot: 7,
    });
    assert.equal(galaxyDraft?.step, 1);
    assert.equal(session.pendingGalaxyFleetDraft, null);

    const nextDraft = fleetDraftForPage(emptyRoot, "fleet");
    assert.notEqual(nextDraft?.step, 2);
    assert.equal(rememberedFleetDraft()?.step, 2);

    session.activePage = originalPage;
    session.pendingGalaxyFleetDraft = null;
    rememberFleetDraft(null);
  });

  it("doGalaxyFleetPreset loads preset ships clamped to orbit and sets pendingGalaxyFleetDraft", () => {
    const originalView = session.view;
    const originalPage = session.activePage;

    session.view = {
      now: Date.now(),
      player: {
        id: "p1",
        fleetPresets: [
          {
            id: "moonDestruction",
            name: "Moon Destruction",
            intent: "moonDestruction",
            builtIn: true,
            ships: { voidforgeTitan: 5 },
          },
          {
            id: "miniPlanetCapture",
            name: "Mini Planet Capture",
            intent: "miniCapture",
            builtIn: true,
            ships: { swarmMothership: 2, cruiser: 10 },
          },
        ],
      },
      planet: {
        id: "pl1",
        coords: { galaxy: 1, system: 2, slot: 3 },
        ships: { voidforgeTitan: 2, swarmMothership: 1, cruiser: 5 },
      },
      fleets: [],
      openAcsGroups: [],
    } as unknown as any;

    session.activePage = "galaxy";
    doGalaxyFleetPreset({ galaxy: 1, system: 2, slot: 4 }, "moonDestruction");
    assert.equal(session.activePage, "fleet");
    assert.deepEqual(session.pendingGalaxyFleetDraft?.targetCoords, { galaxy: 1, system: 2, slot: 4 });
    assert.equal(session.pendingGalaxyFleetDraft?.mission, "raid");
    assert.deepEqual(session.pendingGalaxyFleetDraft?.counts, { voidforgeTitan: 2 });
    assert.equal(session.pendingGalaxyFleetDraft?.step, 2);

    // Test miniPlanetCapture with mothership -> mission occupy
    session.activePage = "galaxy";
    doGalaxyFleetPreset({ galaxy: 1, system: 2, slot: 17 }, "miniPlanetCapture");
    assert.equal(session.activePage, "fleet");
    assert.deepEqual(session.pendingGalaxyFleetDraft?.targetCoords, { galaxy: 1, system: 2, slot: 17 });
    assert.equal(session.pendingGalaxyFleetDraft?.mission, "occupy");
    assert.deepEqual(session.pendingGalaxyFleetDraft?.counts, { swarmMothership: 1, cruiser: 5 });

    session.view = originalView;
    session.activePage = originalPage;
    session.pendingGalaxyFleetDraft = null;
  });

  it("prefills pirate and alien attack missions, base IDs, and coordinates", () => {
    const originalPage = session.activePage;
    const attackView = view();
    attackView.galaxy.pirateBase = {
      id: "pirate-1",
      name: "Pirate base",
      coords: { galaxy: 2, system: 9, slot: 17 },
      level: 2,
      tier: 2,
      threatHint: "moderate",
      active: true,
    };
    attackView.galaxy.alienBase = {
      id: "alien-1",
      name: "Alien base",
      coords: { galaxy: 2, system: 9, slot: 18 },
      level: 3,
      tier: 3,
      threatHint: "high",
      active: true,
    };
    const targets = [
      {
        coords: { galaxy: 2, system: 9, slot: 17 },
        mission: "pirateRaid" as const,
        baseId: "pirate-1",
        targetId: "pirateBaseId" as const,
      },
      {
        coords: { galaxy: 2, system: 9, slot: 18 },
        mission: "alienRaid" as const,
        baseId: "alien-1",
        targetId: "alienBaseId" as const,
      },
    ];

    for (const target of targets) {
      session.activePage = "galaxy";
      doGalaxyFleetAction(target.coords, target.mission, target.baseId);
      assert.equal(session.activePage, "fleet");
      assert.equal(session.pendingGalaxyFleetDraft?.mission, target.mission);
      assert.deepEqual(
        session.pendingGalaxyFleetDraft?.targetCoords,
        target.coords,
      );
      assert.equal(
        session.pendingGalaxyFleetDraft?.[target.targetId],
        target.baseId,
      );
      const stepTwo = fleetComposer(attackView, false, {
        ...session.pendingGalaxyFleetDraft!,
        counts: { scout: 1 },
        step: 2,
      });
      assert.match(stepTwo, new RegExp(`value="${target.mission === "pirateRaid" ? "pirate" : "alien"}:${target.baseId}" selected`));
      assert.match(
        stepTwo,
        new RegExp(
          `data-testid="fleet-coords">Coords .*${target.coords.galaxy}:${target.coords.system}:${target.coords.slot}`,
        ),
      );
    }

    session.activePage = originalPage;
    session.pendingGalaxyFleetDraft = null;
  });

  function stubFleetNavigation(): void {
    Object.assign(window, {
      location: {
        href: "http://starhold.local/galaxy",
        pathname: "/galaxy",
        search: "",
        hash: "",
      },
      history: { pushState() {}, replaceState() {} },
    });
  }

  function harvestReadyView(ships: Record<string, number>): PlayerView {
    const base = view();
    return {
      ...base,
      player: { ...base.player, homePlanetId: "pl1" },
      planet: {
        ...base.planet,
        id: "pl1",
        ships,
        resources: { metal: 5000, crystal: 2000, deuterium: 1_000_000 },
      },
      galaxy: {
        ...base.galaxy,
        slots: [
          {
            coords: { galaxy: 1, system: 1, slot: 4 },
            planetId: "pl2",
            playerId: "p2",
            playerName: "Veteran",
            isOwn: false,
            debris: { metal: 800, crystal: 120 },
          },
          {
            coords: { galaxy: 1, system: 1, slot: 5 },
            planetId: null,
            playerId: null,
            playerName: null,
            isOwn: false,
            debris: null,
          },
        ],
      },
    } as unknown as PlayerView;
  }

  it("prefills home-planet recyclers into the harvest review and does not launch", () => {
    const originalView = session.view;
    const originalPage = session.activePage;
    const originalFetch = globalThis.fetch;
    let fetches = 0;
    session.view = harvestReadyView({
      recycler: 4,
      scout: 2,
      swarmMothership: 1,
    });
    session.activePage = "galaxy";
    session.pendingGalaxyFleetDraft = null;
    session.busy = false;
    clearFlash();
    setPaintImpl(() => {});
    stubFleetNavigation();
    globalThis.fetch = async () => {
      fetches += 1;
      return new Response("{}", { status: 200 });
    };

    try {
      doGalaxyHarvest({ galaxy: 1, system: 1, slot: 4 });
      assert.equal(fetches, 0);
      assert.equal(session.error, null);
      assert.equal(session.activePage, "fleet");
      assert.equal(session.pendingGalaxyFleetDraft?.mission, "harvest");
      assert.equal(session.pendingGalaxyFleetDraft?.step, 2);
      assert.deepEqual(session.pendingGalaxyFleetDraft?.counts, { recycler: 4 });
      assert.deepEqual(session.pendingGalaxyFleetDraft?.targetCoords, {
        galaxy: 1,
        system: 1,
        slot: 4,
      });
      const draft = fleetDraftForPage(
        make({ tag: "div" }) as unknown as HTMLElement,
        "fleet",
      );
      assert.equal(session.pendingGalaxyFleetDraft, null);
      const html = fleetComposer(session.view, false, draft);
      assert.match(html, /data-testid="fleet-send-review"/);
      assert.match(html, /data-testid="mission-harvest"[^>]*selected/);
      assert.match(html, /value="4" data-fleet-count="recycler"/);
      assert.match(html, /value="coords:1:1:4" selected/);
      assert.match(html, /data-fleet-action="send"/);
      assert.match(html, /data-testid="launch-fleet"/);
      assert.match(html, /value="0" data-fleet-count="scout"/);
      assert.match(html, /value="0" data-fleet-count="swarmMothership"/);
    } finally {
      globalThis.fetch = originalFetch;
      session.view = originalView;
      session.activePage = originalPage;
      session.pendingGalaxyFleetDraft = null;
      session.busy = false;
      clearFlash();
      rememberFleetDraft(null);
    }
  });

  it("prefills a Mothership when it is the only legal harvest hull", () => {
    const originalView = session.view;
    const originalPage = session.activePage;
    session.view = harvestReadyView({ swarmMothership: 2 });
    session.activePage = "galaxy";
    session.pendingGalaxyFleetDraft = null;
    clearFlash();
    setPaintImpl(() => {});
    stubFleetNavigation();

    try {
      doGalaxyHarvest({ galaxy: 1, system: 1, slot: 4 });
      assert.equal(session.error, null);
      assert.equal(session.pendingGalaxyFleetDraft?.mission, "harvest");
      assert.deepEqual(session.pendingGalaxyFleetDraft?.counts, {
        swarmMothership: 2,
      });
      const draft = fleetDraftForPage(
        make({ tag: "div" }) as unknown as HTMLElement,
        "fleet",
      );
      const html = fleetComposer(session.view, false, draft);
      assert.match(html, /data-testid="fleet-send-review"/);
      assert.match(html, /value="2" data-fleet-count="swarmMothership"/);
      assert.doesNotMatch(html, /data-fleet-count="recycler"/);
    } finally {
      session.view = originalView;
      session.activePage = originalPage;
      session.pendingGalaxyFleetDraft = null;
      clearFlash();
      rememberFleetDraft(null);
    }
  });

  it("blocks harvest when the home planet has no legal harvest hull and does not launch", () => {
    const originalView = session.view;
    const originalPage = session.activePage;
    const originalFetch = globalThis.fetch;
    let fetches = 0;
    session.view = harvestReadyView({ scout: 3, worldEater: 2 });
    session.activePage = "galaxy";
    session.pendingGalaxyFleetDraft = null;
    clearFlash();
    setPaintImpl(() => {});
    stubFleetNavigation();
    globalThis.fetch = async () => {
      fetches += 1;
      return new Response("{}", { status: 200 });
    };

    try {
      doGalaxyHarvest({ galaxy: 1, system: 1, slot: 4 });
      assert.equal(fetches, 0);
      assert.equal(
        session.error,
        "Harvest requires a Recovery Vessel or Mothership on the home planet.",
      );
      assert.equal(session.pendingGalaxyFleetDraft, null);
      assert.equal(session.activePage, "galaxy");
    } finally {
      globalThis.fetch = originalFetch;
      session.view = originalView;
      session.activePage = originalPage;
      session.pendingGalaxyFleetDraft = null;
      clearFlash();
    }
  });

  it("does not harvest from a colony that is not the home planet", () => {
    const originalView = session.view;
    const originalPage = session.activePage;
    const colony = harvestReadyView({ recycler: 6 });
    colony.player.homePlanetId = "home-world";
    session.view = colony;
    session.activePage = "galaxy";
    session.pendingGalaxyFleetDraft = null;
    clearFlash();
    setPaintImpl(() => {});
    stubFleetNavigation();

    try {
      doGalaxyHarvest({ galaxy: 1, system: 1, slot: 4 });
      assert.equal(
        session.error,
        "Harvest sends from the home planet. Switch to it first.",
      );
      assert.equal(session.pendingGalaxyFleetDraft, null);
      assert.equal(session.activePage, "galaxy");
    } finally {
      session.view = originalView;
      session.activePage = originalPage;
      session.pendingGalaxyFleetDraft = null;
      clearFlash();
    }
  });

  it("keeps harvest confirm on the existing launch path", () => {
    const handler = readFileSync(
      fileURLToPath(new URL("../main-handlers-click.ts", import.meta.url)),
      "utf8",
    );
    const harvest = handler.slice(
      handler.indexOf('"[data-galaxy-harvest]"'),
      handler.indexOf('"[data-galaxy-moon-destroy]"'),
    );
    assert.ok(harvest.includes("doGalaxyHarvest("));
    assert.equal(harvest.includes("doLaunchFleet"), false);
    assert.match(handler, /void doLaunchFleet\(draft\)/);
    const action = readFileSync(
      fileURLToPath(new URL("../main-actions-fleet.ts", import.meta.url)),
      "utf8",
    );
    const fn = action.slice(
      action.indexOf("export function doGalaxyHarvest"),
      action.indexOf("export function doGalaxyFleetPreset"),
    );
    assert.match(fn, /canCollectDebris/);
    assert.match(fn, /"harvest"/);
    assert.equal(/doLaunchFleet|launchFleetMission/.test(fn), false);
  });
});

describe("B7-140 composer and launch fuel", () => {
  it("B7-140 composer preview and launch deduction agree", () => {
    const now = 8_200_000;
    const universe = createUniverse("b7-140-preview", 1);
    const pilot = joinUniverse(universe, "Preview", now);
    const foe = joinUniverse(universe, "Far", now + 1);
    assert.equal(
      createAlliance(universe, pilot.player.id, "Preview", "PRV", "open", now).ok,
      true,
    );
    const alliance = Object.values(universe.alliances ?? {}).find((row) =>
      Boolean(row.members?.[pilot.player.id]),
    );
    assert.ok(alliance);
    alliance.research = { allianceFuel: 10 };
    const origin = { galaxy: 1, system: 2, slot: 3 };
    const destination = { galaxy: 1, system: 2, slot: 8 };
    const home = universe.planets[pilot.planet.id]!;
    const away = universe.planets[foe.planet.id]!;
    home.coords = origin;
    away.coords = destination;
    home.lastTickAt = now + 10;
    away.lastTickAt = now + 10;
    home.resources = { metal: 2_000_000, crystal: 2_000_000, deuterium: 2_000_000 };
    home.ships.hauler = 4;
    const ally = allianceBonusesForPlayer(universe, pilot.player.id, now + 10);
    assert.equal(coordDistance(origin, destination), 5);
    const raw = 4 * SHIPS.hauler.fuelPerDistance * 5;
    assert.equal(raw, 16);
    const expected = Math.max(1, Math.ceil(raw * 0.25 * ally.fuelMult));
    const deutBefore = home.resources.deuterium;
    const launched = launchFleet(
      universe,
      pilot.player.id,
      away.id,
      "deploy",
      { hauler: 4 },
      now + 10,
    );
    assert.equal(launched.ok, true, launched.ok ? "" : launched.error);
    if (!launched.ok) return;
    const paid = deutBefore - universe.planets[home.id]!.resources.deuterium;
    const preview = flightPreview(
      {
        ...view(),
        now: now + 10,
        planet: { ...view().planet, coords: origin, ships: { hauler: 4 } },
        universe: {
          id: universe.id,
          name: universe.name,
          speed: universe.speed,
          fleetSpeed: universe.fleetSpeed,
        },
        player: {
          ...view().player,
          research: { cargoHoldTech: 0, combustionDrive: 0, fleetSpeedTech: 0 },
        },
        alliance: {
          ...view().alliance,
          flight: {
            fleetSpeed: ally.fleetSpeed,
            cargoMult: ally.cargoMult,
            fuelMult: ally.fuelMult,
            shipArmor: ally.shipArmor,
          },
        },
      } as PlayerView,
      { hauler: 4 },
      destination,
      100,
    );
    assert.equal(paid, expected);
    assert.equal(preview.fuel, expected);
    assert.equal(preview.fuel, paid);
  });
});

function fuelLine(html: string): string {
  const match = html.match(/data-testid="fleet-review-fuel">([^< ]+)/);
  assert.ok(match, "missing fuel preview");
  return match[1]!;
}

function requestFor(value: string, mission: string) {
  const form = make({ tag: "form", id: "fleet-form" }, [
    (() => {
      const select = make({ tag: "select", id: "fleet-target", value });
      select.value = value;
      return select;
    })(),
    (() => {
      const missionEl = make({ tag: "select", name: "fleet-mission", value: mission });
      missionEl.value = mission;
      return missionEl;
    })(),
  ]);
  return readFleetFormIn(host(form));
}

function coordView(): PlayerView {
  const base = view();
  base.planet.resources = { metal: 0, crystal: 0, deuterium: 1_000_000 };
  base.galaxy.slots = [
    {
      coords: { galaxy: 1, system: 1, slot: 2 },
      planetId: null,
      playerId: null,
      debris: null,
    },
    {
      coords: { galaxy: 1, system: 1, slot: 3 },
      planetId: null,
      playerId: null,
      debris: { metal: 10, crystal: 4 },
    },
  ] as unknown as PlayerView["galaxy"]["slots"];
  base.galaxy.pirateBase = {
    id: "pb1",
    coords: { galaxy: 1, system: 1, slot: 7 },
    name: "Nest",
    tier: 1,
    level: 1,
    threatHint: "low",
  };
  base.galaxy.alienBase = {
    id: "ab1",
    coords: { galaxy: 1, system: 1, slot: 9 },
    name: "Hive",
    tier: 1,
    level: 1,
    threatHint: "low",
    active: true,
  };
  return base;
}

describe("B7-141 manual fleet coordinates", () => {
  it("B7-141 renders the coordinate box and an empty error on step 2", () => {
    const html = fleetComposer(
      view(),
      false,
      draft({ step: 2, mission: "raid", counts: { scout: 1 }, targetPlanetId: "pl2" }),
    );
    assert.match(html, /id="fleet-target-coords"/);
    assert.match(html, /data-testid="fleet-target-coords"/);
    assert.match(html, /placeholder="g:s:p"/);
    assert.match(html, /id="fleet-target-coords"[^>]*type="text"/);
    assert.match(html, /id="fleet-target-coords"[^>]*inputmode="text"/);
    assert.doesNotMatch(html, /id="fleet-target-coords"[^>]*inputmode="decimal"/);
    assert.match(html, /data-testid="fleet-target-coords-error"><\/p>/);
  });

  it("B7-141 maps each in-bounds target kind onto the hand-chosen option", async () => {
    const mod = await import("./render-fleets-composer.ts");
    assert.equal(typeof mod.applyManualFleetCoords, "function");
    assert.equal(typeof mod.fleetTargetValueForCoords, "function");
    const apply = mod.applyManualFleetCoords;
    const valueFor = mod.fleetTargetValueForCoords;
    const v = coordView();
    const ships = draft({ step: 2, counts: { scout: 1 } });

    const cases: Array<{ raw: string; mission: FleetDraft["mission"]; value: string }> = [
      { raw: "1:1:8", mission: "deploy", value: "planet:pl1" },
      { raw: "1 : 1 : 1", mission: "raid", value: "planet:pl2" },
      { raw: "1,1,2", mission: "colonize", value: "coords:1:1:2" },
      { raw: "1.1.3", mission: "harvest", value: "coords:1:1:3" },
      { raw: "1 1 7", mission: "pirateRaid", value: "pirate:pb1" },
      { raw: "1:1:9", mission: "alienRaid", value: "alien:ab1" },
    ];
    for (const item of cases) {
      const [g, s, slot] = item.raw.split(/[\s:.,]+/).map(Number);
      assert.equal(valueFor(v, { galaxy: g!, system: s!, slot: slot! }), item.value, item.raw);
      const typed = apply({ ...ships, mission: item.mission }, v, item.raw);
      const hand = requestFor(item.value, item.mission);
      const mapped = requestFor(item.value, item.mission);
      assert.deepEqual(mapped, hand, item.raw);
      if (item.value.startsWith("planet:")) {
        assert.equal(typed.targetPlanetId, item.value.slice("planet:".length));
        assert.equal(typed.targetCoords, null);
        assert.equal(typed.pirateBaseId, null);
        assert.equal(typed.alienBaseId, null);
      } else if (item.value.startsWith("coords:")) {
        assert.deepEqual(typed.targetCoords, { galaxy: g, system: s, slot });
        assert.equal(typed.targetPlanetId, null);
      } else if (item.value.startsWith("pirate:")) {
        assert.equal(typed.pirateBaseId, "pb1");
        assert.equal(typed.targetPlanetId, null);
      } else {
        assert.equal(typed.alienBaseId, "ab1");
        assert.equal(typed.targetPlanetId, null);
      }
      const html = fleetComposer(v, false, typed);
      assert.match(html, new RegExp(`value="${item.value}" selected`));
      const destination =
        item.value === "planet:pl1"
          ? v.planet.coords
          : item.value === "planet:pl2"
            ? v.roster[0]!.coords
            : item.value === "coords:1:1:2"
              ? { galaxy: 1, system: 1, slot: 2 }
              : item.value === "coords:1:1:3"
                ? { galaxy: 1, system: 1, slot: 3 }
                : item.value === "pirate:pb1"
                  ? v.galaxy.pirateBase!.coords
                  : v.galaxy.alienBase!.coords;
      const expected = flightPreview(v, { scout: 1 }, destination, 100, item.mission);
      assert.equal(fuelLine(html), fmt(expected.fuel!), item.raw);
      if (item.value === "planet:pl2" || item.value.startsWith("coords:")) {
        const handDraft = draft({
          step: 2,
          mission: item.mission,
          counts: { scout: 1 },
          targetPlanetId: item.value.startsWith("planet:") ? item.value.slice("planet:".length) : null,
          targetCoords: item.value.startsWith("coords:") ? { galaxy: g!, system: s!, slot: slot! } : null,
        });
        assert.equal(fuelLine(fleetComposer(v, false, handDraft)), fuelLine(html), item.raw);
      }
    }
  });

  it("B7-141 invalid coordinates keep the previous target and show the error", async () => {
    const { applyManualFleetCoords } = await import("./render-fleets-composer.ts");
    const v = coordView();
    const prior = draft({
      step: 2,
      mission: "raid",
      counts: { scout: 1 },
      targetPlanetId: "pl2",
    });
    const invalid = applyManualFleetCoords(prior, v, "1:1");
    assert.equal(invalid.targetPlanetId, "pl2");
    assert.equal(invalid.targetCoords, null);
    assert.equal(invalid.pirateBaseId, null);
    const html = fleetComposer(v, false, invalid);
    assert.match(html, /value="planet:pl2" selected/);
    assert.match(html, /value="1:1"/);
    assert.match(
      html,
      /data-testid="fleet-target-coords-error">Use galaxy:system:position, like 1:12:8 \(galaxy 1–10, system 1–399, position 1–15\)<\/p>/,
    );
    assert.deepEqual(requestFor("planet:pl2", "raid")?.targetPlanetId, "pl2");
  });

  it("B7-141 typed coordinates survive Back, Next, salvage, and a re-render", () => {
    const v = coordView();
    const start = draft({
      step: 2,
      mission: "raid",
      counts: { scout: 1 },
      targetPlanetId: "pl2",
      targetCoordsText: "1:1:1",
    });
    const stepped = fleetDraftAfterNext(start);
    assert.equal(stepped?.targetCoordsText, "1:1:1");
    const backed = fleetDraftAfterBack(stepped!);
    assert.equal(backed.targetCoordsText, "1:1:1");
    assert.equal(backed.step, 1);

    rememberFleetDraft(null);
    const html = fleetComposer(v, false, { ...backed, step: 2 });
    assert.match(html, /id="fleet-target-coords"[^>]*value="1:1:1"/);
    assert.equal(rememberedFleetDraft()?.targetCoordsText, "1:1:1");
    const again = fleetComposer(v, false, rememberedFleetDraft());
    assert.match(again, /id="fleet-target-coords"[^>]*value="1:1:1"/);

    const form = make(
      { tag: "form", id: "fleet-form", "data-fleet-step": "2" },
      [
        (() => {
          const missionEl = make({ tag: "select", name: "fleet-mission", value: "raid" });
          missionEl.value = "raid";
          return missionEl;
        })(),
        (() => {
          const select = make({ tag: "select", id: "fleet-target", value: "planet:pl2" });
          select.value = "planet:pl2";
          return select;
        })(),
        (() => {
          const input = make({ tag: "input", id: "fleet-target-coords", value: "1:1:1" });
          input.value = "1:1:1";
          return input;
        })(),
        (() => {
          const count = make({ tag: "input", "data-fleet-count": "scout", value: "1" });
          count.value = "1";
          return count;
        })(),
      ],
    );
    rememberFleetDraft(backed);
    const salvaged = salvageFleetForm(host(form));
    assert.equal(salvaged?.targetCoordsText, "1:1:1");
    assert.equal(salvaged?.targetPlanetId, "pl2");
    const step1 = make({ tag: "form", id: "fleet-form", "data-fleet-step": "1" }, [
      (() => {
        const count = make({ tag: "input", "data-fleet-count": "scout", value: "1" });
        count.value = "1";
        return count;
      })(),
    ]);
    const kept = salvageFleetForm(host(step1));
    assert.equal(kept?.targetCoordsText, "1:1:1");
  });
});

