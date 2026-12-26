import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OnboardingView, PlayerView } from "@starhold/game";
import { fleetComposer } from "./render-fleets-composer";
import { blankFleetDraft } from "./render-fleets-draft";
import { recommendedNext } from "./render-helpers";
import { pageHtml } from "./render-pages";

function briefing(partial: Partial<OnboardingView> = {}): OnboardingView {
  const steps = [
    ["metalMine1", "Ore Mine", "buildings", true],
    ["solarPlant1", "Solar Array", "buildings", false],
    ["crystalMine1", "Crystalizer", "buildings", false],
    ["deutSynth1", "Deuterium Extractor", "buildings", false],
    ["researchLab1", "First research", "research", false],
    ["shipyardScout1", "First hull", "shipyard", false],
    ["firstReconOrExpedition", "Look outward", "galaxy", false],
    ["colonyFoundation", "Colony foundation", "buildings", false],
  ] as const;
  return {
    dismissed: false,
    allClaimed: false,
    completedCount: 1,
    steps: steps.map(([id, title, targetNavPage, completed]) => ({
      id,
      title,
      description: `${title} step`,
      targetNavPage,
      completed,
      claimed: false,
      reward: { starshards: 0, metal: 600, crystal: 250, deuterium: 0 },
    })),
    ...partial,
  };
}

function overviewView(onboarding?: OnboardingView): PlayerView {
  return {
    player: { id: "p1", name: "Commander", cosmetics: {}, research: {} },
    planet: {
      id: "pl1",
      name: "Home",
      coords: { galaxy: 1, system: 1, slot: 1 },
      buildings: { shipyard: 0, metalMine: 1 },
      buildQueue: [],
      shipQueue: [],
      defenseQueue: [],
      ships: {},
      defenses: {},
    },
    planetArt: { artId: "earth", artUrl: "", artThumbUrl: "" },
    economy: {
      fields: { used: 1, cap: 100, remaining: 99 },
      positionMult: { metal: 1.2, crystal: 0.9, deuterium: 1.4, energy: 1.1 },
      productionPerHour: { metal: 100, crystal: 50, deuterium: 20 },
      energy: { factor: 1, produced: 100, used: 50 },
      temperatureK: 250,
    },
    goals: [],
    onboarding,
  } as unknown as PlayerView;
}

function fleetView(ships: Record<string, number> = {}): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: {
      id: "p1",
      name: "Alpha",
      research: {},
      fleetPresets: [
        { id: "expedition", name: "Expedition", intent: "expedition", builtIn: true, ships: { scout: 2, hauler: 1 } },
        { id: "raid", name: "Raid", intent: "raid", builtIn: true, ships: { interceptor: 10 } },
        { id: "moonDestruction", name: "Moon Destruction", intent: "moonDestruction", builtIn: true, ships: { voidforgeTitan: 1 } },
        { id: "miniPlanetCapture", name: "Mini Planet Capture", intent: "miniCapture", builtIn: true, ships: { cruiser: 10 } },
        { id: "miniPlanetDestruction", name: "Mini Planet Destruction", intent: "miniDestroy", builtIn: true, ships: { worldEater: 1 } },
        { id: "custom_1", name: "Custom Pack", intent: "custom", builtIn: false, ships: { scout: 1 } },
      ],
    },
    planet: {
      id: "pl1",
      name: "Home",
      kind: "planet",
      coords: { galaxy: 1, system: 1, slot: 8 },
      ships,
      buildings: { shipyard: 0 },
    },
    roster: [],
    ownedPlanets: [],
    galaxy: { galaxy: 1, system: 1, slots: [], asteroids: [], pirateBase: null, alienBase: null },
    fleets: [],
    fleetSlotCap: 1,
    expeditionSlotCap: 1,
    universe: { speed: 1, fleetSpeed: 1 },
    openAcsGroups: [],
  } as unknown as PlayerView;
}

describe("onboarding ui", () => {
  it("shows the overview briefing, claim button, and hides it when dismissed or finished", () => {
    const shown = pageHtml("overview", overviewView(briefing()), false, null);
    assert.match(shown, /data-testid="onboarding-panel"/);
    assert.match(shown, /data-testid="onboarding-claim-metalMine1"/);
    assert.match(shown, /data-testid="onboarding-claim-hint-metalMine1"/);
    assert.match(shown, /Already done\. Claim the reward\./);
    assert.match(shown, /Ready to claim/);
    assert.doesNotMatch(shown, /onboarding-claim-hint-solarPlant1/);
    assert.match(shown, /data-testid="onboarding-step-colonyFoundation"/);
    assert.match(shown, /1 \/ 8 complete · 1 ready to claim/);
    assert.doesNotMatch(shown, /data-testid="recommended-next"/);
    assert.doesNotMatch(shown, /data-testid="next-goal"/);
    assert.doesNotMatch(shown, /Shadow Optics/);
    assert.doesNotMatch(shown, /data-testid="overview-daily-missions-ready"/);
    assert.doesNotMatch(shown, /Metal ×1\.20/);
    assert.match(shown, /data-testid="position-mult"/);
    assert.match(shown, /data-testid="position-mult-tip"/);
    assert.match(shown, /Hotter slots raise solar energy and metal/);

    const hidden = pageHtml(
      "overview",
      overviewView(briefing({ dismissed: true })),
      false,
      null,
    );
    assert.doesNotMatch(hidden, /data-testid="onboarding-panel"/);
    assert.doesNotMatch(hidden, /data-testid="recommended-next"/);
    assert.doesNotMatch(hidden, /raise the Research Lab, then start Power Discipline/);

    const done = pageHtml(
      "overview",
      overviewView(briefing({ allClaimed: true })),
      false,
      null,
    );
    assert.doesNotMatch(done, /data-testid="onboarding-panel"/);

    const legacy = pageHtml("overview", overviewView(undefined), false, null);
    assert.doesNotMatch(legacy, /data-testid="onboarding-panel"/);
    assert.match(legacy, /data-testid="overview-panel"/);
    assert.doesNotMatch(legacy, /data-testid="recommended-next"/);
  });

  it("restores a dismissed briefing from the goals page", () => {
    const restored = pageHtml(
      "goals",
      overviewView(briefing({ dismissed: true })),
      false,
      null,
    );
    assert.match(restored, /data-testid="onboarding-restore"/);
    assert.match(restored, /data-onboarding-dismiss="false"/);
    assert.doesNotMatch(restored, /data-testid="onboarding-panel"/);

    const open = pageHtml("goals", overviewView(briefing()), false, null);
    assert.match(open, /data-testid="onboarding-goals"/);
    assert.match(open, /data-testid="onboarding-claim-metalMine1"/);
    assert.match(open, /data-testid="onboarding-claim-hint-metalMine1"/);
    assert.match(open, /1 \/ 8 complete · 1 ready to claim/);
    assert.doesNotMatch(open, /data-testid="onboarding-restore"/);

    const legacy = pageHtml("goals", overviewView(undefined), false, null);
    assert.doesNotMatch(legacy, /data-testid="onboarding-restore"/);
    assert.match(legacy, /data-testid="goals-daily"/);
  });

  it("shows an optional next step with a route link and hides it when dismissed", () => {
    const suggestion = {
      id: "research:energyTech",
      title: "Power Discipline",
      rationale: 'Raise it. <script>alert("x")</script>',
      targetNavPage: "research" as const,
    };
    const open = pageHtml(
      "overview",
      overviewView(briefing({ suggestion })),
      false,
      null,
    );
    assert.doesNotMatch(open, /data-testid="next-goal"/);
    assert.match(open, /class="onboarding-step is-next"/);
    assert.doesNotMatch(open, /data-testid="recommended-next"/);

    const goals = pageHtml(
      "goals",
      overviewView(briefing({ suggestion })),
      false,
      null,
    );
    assert.match(goals, /data-testid="onboarding-goals"/);
    assert.match(goals, /data-testid="next-goal"/);
    assert.match(goals, /data-next-goal-id="research:energyTech"/);
    assert.match(goals, /Optional next step/);
    assert.match(goals, /data-testid="next-goal-open"/);
    assert.match(goals, /href="\/research\?playerId=p1&amp;planet=pl1"/);
    assert.match(goals, /data-nav="research"/);
    assert.match(goals, /&lt;script&gt;/);
    assert.doesNotMatch(goals, /<script>alert/);
    const goalBlock = goals.slice(goals.indexOf('data-testid="next-goal"'));
    assert.doesNotMatch(goalBlock, /data-onboarding-claim/);

    const hidden = pageHtml(
      "goals",
      overviewView(briefing({ suggestion, dismissed: true })),
      false,
      null,
    );
    assert.match(hidden, /data-testid="onboarding-restore"/);
    assert.match(hidden, /Show tutorial/);
    assert.doesNotMatch(hidden, /data-testid="next-goal"/);

    const overviewHidden = pageHtml(
      "overview",
      overviewView(briefing({ suggestion, dismissed: true })),
      false,
      null,
    );
    assert.doesNotMatch(overviewHidden, /data-testid="next-goal"/);
    assert.doesNotMatch(overviewHidden, /data-next-goal-id="research:energyTech"/);
    assert.doesNotMatch(overviewHidden, /data-testid="recommended-next"/);

    const different = overviewView(briefing({ suggestion, dismissed: true }));
    different.planet.buildings.researchLab = 1;
    different.planet.buildings.shipyard = 1;
    different.planet.ships.scout = 1;
    const both = pageHtml("overview", different, false, null);
    assert.doesNotMatch(both, /data-testid="next-goal"/);
    assert.doesNotMatch(both, /data-testid="recommended-next"/);
    assert.doesNotMatch(both, /browse Galaxy/);

    const finished = pageHtml(
      "goals",
      overviewView(briefing({ suggestion, allClaimed: true, completedCount: 8 })),
      false,
      null,
    );
    assert.match(finished, /data-testid="next-goal-panel"/);
    assert.match(finished, /data-testid="next-goal"/);
    assert.match(finished, /Hide suggestion/);
    assert.doesNotMatch(finished, /data-testid="onboarding-goals"/);
    assert.doesNotMatch(finished, /data-testid="onboarding-claim-metalMine1"/);

    const finishedOverview = pageHtml(
      "overview",
      overviewView(briefing({ suggestion, allClaimed: true })),
      false,
      null,
    );
    assert.doesNotMatch(finishedOverview, /data-testid="next-goal"/);
    assert.doesNotMatch(finishedOverview, /data-testid="recommended-next"/);

    const bringBack = pageHtml(
      "goals",
      overviewView(briefing({ suggestion, allClaimed: true, dismissed: true })),
      false,
      null,
    );
    assert.match(bringBack, /data-testid="onboarding-restore"/);
    assert.match(bringBack, /Show next step/);
    assert.doesNotMatch(bringBack, /data-testid="next-goal"/);

    const clear = pageHtml(
      "goals",
      overviewView(briefing({ suggestion: null, allClaimed: true })),
      false,
      null,
    );
    assert.doesNotMatch(clear, /data-testid="next-goal"/);
    assert.doesNotMatch(clear, /Hide suggestion/);
  });

  it("warns on the extractor step only when that build would run short of energy", () => {
    const withEnergy = (produced: number, used: number, deutDone = false) => {
      const view = overviewView(briefing());
      view.economy.energy.produced = produced;
      view.economy.energy.used = used;
      const deut = view.onboarding?.steps.find((step) => step.id === "deutSynth1");
      if (deut) deut.completed = deutDone;
      return view;
    };
    const short = pageHtml("overview", withEnergy(100, 70), false, null);
    const deutStep = short.slice(
      short.indexOf('data-testid="onboarding-step-deutSynth1"'),
      short.indexOf('data-testid="onboarding-step-researchLab1"'),
    );
    assert.match(deutStep, /data-testid="onboarding-energy-hint"/);
    assert.match(deutStep, /Energy will run short\. Raise the Solar Array first\./);
    assert.equal(short.match(/data-testid="onboarding-energy-hint"/g)?.length, 1);

    const room = pageHtml("overview", withEnergy(100, 50), false, null);
    assert.doesNotMatch(room, /onboarding-energy-hint/);
    const exact = pageHtml("overview", withEnergy(100, 60), false, null);
    assert.doesNotMatch(exact, /onboarding-energy-hint/);
    const done = pageHtml("overview", withEnergy(40, 40, true), false, null);
    assert.doesNotMatch(done, /onboarding-energy-hint/);

    const startersDone = withEnergy(100, 70);
    for (const step of startersDone.onboarding?.steps ?? []) {
      if (step.id === "metalMine1" || step.id === "solarPlant1" || step.id === "crystalMine1") {
        step.completed = true;
      }
    }
    const leadSolar = pageHtml("overview", startersDone, false, null);
    const stepTag = (html: string, id: string) => {
      const at = html.indexOf(`data-testid="onboarding-step-${id}"`);
      const start = html.lastIndexOf("<li", at);
      return html.slice(start, html.indexOf(">", at) + 1);
    };
    assert.match(stepTag(leadSolar, "solarPlant1"), /is-next/);
    assert.doesNotMatch(stepTag(leadSolar, "deutSynth1"), /is-next/);
    assert.match(leadSolar, /data-testid="onboarding-energy-hint"/);
    const balanced = withEnergy(100, 50);
    for (const step of balanced.onboarding?.steps ?? []) {
      if (step.id === "metalMine1" || step.id === "solarPlant1" || step.id === "crystalMine1") {
        step.completed = true;
      }
    }
    const leadExtractor = pageHtml("overview", balanced, false, null);
    const extractorTag = (html: string, id: string) => {
      const at = html.indexOf(`data-testid="onboarding-step-${id}"`);
      const start = html.lastIndexOf("<li", at);
      return html.slice(start, html.indexOf(">", at) + 1);
    };
    assert.match(extractorTag(leadExtractor, "deutSynth1"), /is-next/);
    assert.doesNotMatch(extractorTag(leadExtractor, "solarPlant1"), /is-next/);
  });

  it("keeps the raise-to-level-1 sentence only while a starter building is still missing", () => {
    const tuned = briefing();
    for (const step of tuned.steps) {
      if (step.id === "metalMine1") {
        step.completed = true;
        step.description = "Raise an Ore Mine to level 1 on any world you own.";
      } else if (step.id === "solarPlant1") {
        step.completed = false;
        step.description = "Raise a Solar Array to level 1 on any world you own.";
      } else if (step.id === "crystalMine1") {
        step.completed = false;
        step.description = "Raise a Crystalizer to level 1 on any world you own.";
      }
    }
    const html = pageHtml("overview", overviewView(tuned), false, null);
    assert.doesNotMatch(html, /Raise an Ore Mine to level 1/);
    assert.match(html, /data-testid="onboarding-claim-hint-metalMine1"/);
    assert.match(html, /Raise a Solar Array to level 1 on any world you own\./);
    assert.match(html, /Raise a Crystalizer to level 1 on any world you own\./);

    const level0 = briefing({ completedCount: 0 });
    for (const step of level0.steps) {
      step.completed = false;
      if (step.id === "metalMine1") {
        step.description = "Raise an Ore Mine to level 1 on any world you own.";
      }
    }
    const fresh = pageHtml("overview", overviewView(level0), false, null);
    assert.match(fresh, /Raise an Ore Mine to level 1 on any world you own\./);
    assert.doesNotMatch(fresh, /data-testid="onboarding-claim-metalMine1"/);
  });

  it("hides locked superweapon presets until the hull is owned", () => {
    const fresh = fleetComposer(fleetView(), false, blankFleetDraft());
    assert.doesNotMatch(fresh, /Moon Destruction/);
    assert.doesNotMatch(fresh, /Mini Planet Destruction/);
    assert.match(fresh, /Expedition/);
    assert.match(fresh, /Custom Pack/);
    assert.match(fresh, /Mini Planet Capture/);

    const step2 = fleetComposer(
      fleetView({ scout: 1 }),
      false,
      { ...blankFleetDraft(), step: 2, counts: { scout: 1 } },
    );
    assert.match(step2, /Station \/ Deploy \(one-way\)/);
    assert.doesNotMatch(step2, /Deploy \(park own \/ attack rival\)/);
    assert.match(step2, /Station ships on your own colony\/moon/);

    const owned = fleetComposer(
      fleetView({ voidforgeTitan: 1, worldEater: 1 }),
      false,
      blankFleetDraft(),
    );
    assert.match(owned, /Moon Destruction/);
    assert.match(owned, /Mini Planet Destruction/);
  });

  it("puts the daily claim under the briefing and back in the bar after dismiss", () => {
    const open = overviewView(briefing());
    open.dailyLoginAvailable = true;
    const html = pageHtml("overview", open, false, null);
    const panelAt = html.indexOf('data-testid="onboarding-panel"');
    const claimAt = html.indexOf('data-testid="claim-daily"');
    assert.ok(panelAt >= 0 && claimAt > panelAt);
    assert.match(html, /Claim daily \+/);
    const dismissed = pageHtml("overview", overviewView(briefing({ dismissed: true })), false, null);
    assert.doesNotMatch(dismissed, /data-testid="claim-daily"/);
  });

  it("names the hulls a new commander can build", () => {
    const fresh = recommendedNext(overviewView(briefing()));
    assert.match(fresh, /start Power Discipline/);
    assert.doesNotMatch(fresh, /Shadow Optics/);

    const withLab = overviewView(briefing());
    withLab.planet.buildings.researchLab = 1;
    const afterLab = recommendedNext(withLab);
    assert.match(afterLab, /Recon Drone or Spy Satellite/);
    assert.doesNotMatch(afterLab, /Scout \/ Probe/);

    const hint = fleetComposer(fleetView({ scout: 1 }), false, blankFleetDraft());
    assert.match(hint, /data-testid="fleet-orbit-hint"/);
    assert.match(hint, /1 Recon Drone/);
    assert.doesNotMatch(hint, /1 scout/);
  });
});
