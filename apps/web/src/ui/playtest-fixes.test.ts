import "../test-dom";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { researchUpgradeSeconds, type PlayerView, type Resources } from "@starhold/game";
import { fmtEta } from "./format";
import {
  buildingUpgradeCost,
  buildingUpgradeSeconds,
  defenseCost,
  defenseUnitBuildSeconds,
  levelBonuses,
  researchUpgradeCost,
  shipUnitBuildSeconds,
  SHIPS,
} from "@starhold/game";
import { computeAffordability } from "./affordable";
import { buildingRow, joinScreenHtml } from "./render-chrome-join";
import { defenseRow, researchRow, shipRow } from "./render-chrome-rows";
import { fleetComposer } from "./render-fleets-composer";
import { messagesPageHtml } from "./render-messages";
import { pageHtml } from "./render-pages";
import { seasonsPage } from "./render-seasons";

function player(): PlayerView["player"] {
  return {
    id: "p1",
    name: "Alpha",
    research: {},
    researchQueue: [],
    officers: [],
    skillsUnlocked: [],
    cosmetics: {
      titles: [],
      activeTitle: null,
      planetSkinIds: [],
      activePlanetSkinId: null,
    },
  } as PlayerView["player"];
}

function planet(): PlayerView["planet"] {
  return {
    id: "pl1",
    kind: "planet",
    fieldsCap: 200,
    buildings: { solarPlant: 2, researchLab: 1 },
    resources: { metal: 0, crystal: 0, deuterium: 0 },
    buildQueue: [],
    coords: { galaxy: 1, system: 1, slot: 4 },
    ships: {},
  } as PlayerView["planet"];
}

describe("playtest fixes", () => {
  it("does not render a manual refresh button in the header", async () => {
    const shell = await readFile(new URL("./render-shell.ts", import.meta.url), "utf8");
    assert.doesNotMatch(shell, /refresh-btn|>Refresh</);
  });

  it("disables an unaffordable Solar Array upgrade", () => {
    const html = buildingRow(
      "solarPlant",
      planet(),
      player(),
      1,
      1_700_000_000_000,
      false,
    );
    assert.match(html, /data-testid="upgrade-solarPlant"[^>]*disabled/);
    assert.match(html, />Can't afford</);
    assert.match(html, /data-testid="blocked-upgrade-solarPlant"/);
    assert.match(html, /Not enough/);
    assert.doesNotMatch(html, />Upgrade</);
    assert.doesNotMatch(html, />Locked</);
  });

  it("labels unmet building requirements as Locked", () => {
    const rich = planet();
    rich.resources = { metal: 9_000_000, crystal: 9_000_000, deuterium: 9_000_000 };
    const foundry = buildingRow(
      "rigFoundry",
      rich,
      player(),
      1,
      1_700_000_000_000,
      false,
    );
    assert.match(foundry, /data-testid="upgrade-rigFoundry"[^>]*disabled/);
    assert.match(foundry, />Locked</);
    assert.doesNotMatch(foundry, />Can't afford</);
    assert.doesNotMatch(foundry, />Upgrade</);

    const moonOnly = buildingRow(
      "sensorArray",
      rich,
      player(),
      1,
      1_700_000_000_000,
      false,
    );
    assert.match(moonOnly, />Locked</);
    assert.match(moonOnly, /disabled/);

    const vault = buildingRow(
      "metalStorage",
      rich,
      player(),
      1,
      1_700_000_000_000,
      false,
    );
    // B7-189: base storage doubled, so level 0 holds 60k and level 1 holds 120k.
    assert.match(vault, /60k/);
    assert.match(vault, /120k/);
    assert.match(vault, /Capacity starts at 60,000/);
  });

  it("shows queue-full and research prerequisite details", () => {
    const base = {
      now: 1_700_000_000_000,
      player: player(),
      planet: {
        ...planet(),
        resources: { metal: 50_000, crystal: 50_000, deuterium: 20_000 },
        buildings: { researchLab: 0 },
      },
      ownedPlanets: [
        {
          id: "home",
          researchLab: 1,
        },
      ],
      universe: { speed: 1 },
    } as unknown as PlayerView;

    const ready = researchRow("energyTech", base, false);
    assert.match(ready, />Research</);
    assert.doesNotMatch(ready, /Needs lab</);
    assert.doesNotMatch(ready, /disabled/);
    assert.doesNotMatch(ready, /data-testid="blocked-research-energyTech"/);

    const needsTwo = researchRow("shieldingTech", base, false);
    assert.match(needsTwo, />Needs lab 6</);
    assert.match(needsTwo, /Power Discipline L3\+ \(current L0\)/);
    assert.match(needsTwo, /disabled/);
    assert.doesNotMatch(needsTwo, />Needs lab</);

    const needsPower = researchRow("combustionDrive", base, false);
    assert.match(needsPower, /Needs Power Discipline level 1 \(have 0\)/);
    assert.match(needsPower, /Power Discipline L1\+ \(current L0\)/);

    base.player.researchQueue = [
      {
        id: "q1",
        kind: "research",
        researchId: "energyTech",
        targetLevel: 1,
        enqueuedAt: 1,
        completesAt: 2,
        workSeconds: 10,
        startedAt: 1,
        paidCost: { metal: 0, crystal: 1, deuterium: 0 },
      },
    ] as PlayerView["player"]["researchQueue"];
    const full = researchRow("energyTech", base, false);
    assert.match(full, />Queue full</);
    assert.match(full, /disabled/);
    assert.match(full, /data-testid="blocked-research-energyTech"/);
    assert.match(full, /queue is full/);
    assert.doesNotMatch(full, /Needs lab/);

    base.player.researchQueue = [];
    base.player.research = { energyTech: 2 };
    base.ownedPlanets = [{ id: "home", researchLab: 2 }] as unknown as PlayerView["ownedPlanets"];
    const metRow = researchRow("metallurgistTech", base, false);
    assert.match(metRow, /Metallurgist/);
    assert.match(metRow, /\+5% metal mine output per level/);
    assert.match(metRow, />Research</);

    const cryRow = researchRow("crystalizerTech", base, false);
    assert.match(cryRow, /Crystal Refining/);
    assert.match(cryRow, /\+5% crystal mine output per level/);
    assert.match(cryRow, />Research</);

    const deutRow = researchRow("deutSynthesisTech", base, false);
    assert.match(deutRow, /Deut Synthesis/);
    assert.match(deutRow, /\+5% deuterium synthesizer output per level/);
    assert.match(deutRow, />Research</);
  });

  it("previews research time using linked labs only when Research Network is active", () => {
    const view = {
      now: 1_700_000_000_000,
      player: {
        ...player(),
        research: { energyTech: 0, researchNetwork: 1 },
      },
      planet: {
        ...planet(),
        id: "active",
        buildings: { researchLab: 3 },
        resources: { metal: 50_000, crystal: 50_000, deuterium: 50_000 },
      },
      ownedPlanets: [
        { id: "high", isMoon: false, researchLab: 10 },
        { id: "middle", isMoon: false, researchLab: 8 },
        { id: "active", isMoon: false, researchLab: 3 },
      ],
      universe: { speed: 1 },
    } as unknown as PlayerView;

    const linkedTime = researchUpgradeSeconds("energyTech", 0, 18);
    const linkedRow = researchRow("energyTech", view, false);
    assert.match(linkedRow, new RegExp(`· ${fmtEta(linkedTime)}`));

    view.player.research.researchNetwork = 0;
    const localTime = researchUpgradeSeconds("energyTech", 0, 3);
    const localRow = researchRow("energyTech", view, false);
    assert.match(localRow, new RegExp(`· ${fmtEta(localTime)}`));
  });

  it("labels spy targets and hides protected attack targets", () => {
    const view = {
      now: 1_700_000_000_000,
      player: { ...player(), research: {}, fleetPresets: [] },
      planet: planet(),
      roster: [
        {
          id: "p1",
          name: "Alpha",
          planetId: "pl1",
          pointsHint: 100,
          coords: { galaxy: 1, system: 1, slot: 4 },
        },
        {
          id: "p2",
          name: "Newbie",
          planetId: "pl2",
          pointsHint: 2499,
          coords: { galaxy: 1, system: 1, slot: 5 },
        },
        {
          id: "p3",
          name: "Veteran",
          planetId: "pl3",
          pointsHint: 2500,
          coords: { galaxy: 1, system: 1, slot: 6 },
        },
      ],
      ownedPlanets: [],
      galaxy: {
        galaxy: 1,
        system: 1,
        slots: [
          {
            moonId: "moon2",
            playerId: "p2",
            coords: { galaxy: 1, system: 1, slot: 5 },
          },
          {
            moonId: "moon3",
            playerId: "p3",
            coords: { galaxy: 1, system: 1, slot: 6 },
          },
        ],
        asteroids: [],
      },
      fleets: [],
      universe: { speed: 1, fleetSpeed: 1 },
      alliance: null,
    } as unknown as PlayerView;

    const spy = fleetComposer(view, false, {
      targetPlanetId: null,
      targetCoords: null,
      asteroidId: null,
      pirateBaseId: null,
      alienBaseId: null,
      mission: "espionage",
      counts: {},
      cargo: {},
      openAcs: false,
      step: 2,
      speedPercent: 100,
    });
    assert.match(spy, /Spy Newbie/);
    assert.match(spy, /Spy Veteran/);
    assert.match(spy, /Spy moon @ 1:1:5/);
    assert.doesNotMatch(spy, /Attack Newbie/);
    assert.doesNotMatch(spy, /Attack Veteran/);

    const raid = fleetComposer(view, false, {
      targetPlanetId: null,
      targetCoords: null,
      asteroidId: null,
      pirateBaseId: null,
      alienBaseId: null,
      mission: "raid",
      counts: {},
      cargo: {},
      openAcs: false,
      step: 2,
      speedPercent: 100,
    });
    assert.match(raid, /Attack Veteran/);
    assert.match(raid, /Attack moon @ 1:1:6/);
    assert.doesNotMatch(raid, /Newbie/);
    assert.doesNotMatch(raid, /Attack moon @ 1:1:5/);

    const protectedOnly = fleetComposer(
      {
        ...view,
        roster: view.roster.filter((r) => r.id !== "p3"),
        galaxy: { ...view.galaxy, slots: [] },
      },
      false,
      {
        targetPlanetId: null,
        targetCoords: null,
        asteroidId: null,
        pirateBaseId: null,
        alienBaseId: null,
        mission: "raid",
        counts: {},
        cargo: {},
        openAcs: false,
        step: 2,
        speedPercent: 100,
      },
    );
    assert.match(protectedOnly, /under 2\.5k points are protected/);
    assert.doesNotMatch(protectedOnly, /Attack Newbie/);
  });

  it("opens spy reports and does not count them as combat", () => {
    const view = {
      now: 1_700_000_000_000,
      player: player(),
      planet: planet(),
      reports: [],
      spyReports: [
        {
          id: "s1",
          at: 300,
          missionId: "m2",
          spyPlayerId: "p1",
          targetPlayerId: "p2",
          targetName: "Newbie",
          targetCoords: { galaxy: 1, system: 2, slot: 3 },
          detail: 3,
          resources: { metal: 1000, crystal: 20, deuterium: 100 },
          buildings: { solarPlant: 3, metalMine: 0 },
          ships: { scout: 2 },
          defenses: null,
          research: { energyTech: 1 },
          summary: "Full structural scan of Newbie succeeded.",
        },
      ],
      expeditionReports: [],
    } as unknown as PlayerView;

    const html = messagesPageHtml(view, { filter: "all" });
    assert.match(html, /Fleet · Spy — 1 message/);
    assert.match(html, /data-kind="spy"/);
    assert.match(html, /data-bucket="spy"/);
    assert.match(html, /data-message-sub="spy"/);
    assert.doesNotMatch(html, /data-kind="combat"/);
    assert.doesNotMatch(html, /message-combat-/);
    assert.match(html, /data-testid="spy-detail-s1"/);
    assert.match(html, /Full report/);
    assert.match(html, /Solar Array L3/);
    assert.match(html, /1k/);
    assert.match(html, /Power Discipline/);
    assert.doesNotMatch(html, /solarPlant|energyTech|fieldsCap/);

    const combat = messagesPageHtml(view, { filter: "combat" });
    assert.match(combat, /No messages here\./);
    assert.match(combat, /data-message-sub="combat"/);
    assert.doesNotMatch(combat, /data-kind="spy"/);
    assert.doesNotMatch(combat, /spy-detail-s1/);

    const spyFilter = messagesPageHtml(view, { filter: "spy" });
    assert.match(spyFilter, /spy-detail-s1/);
  });

  it("renders spy reports in the Messages inbox", () => {
    const html = messagesPageHtml({
      now: 1_700_000_000_000,
      player: player(),
      planet: planet(),
      alliance: { id: "ally_1", tag: "SOL" },
      reports: [],
      spyReports: [
        {
          id: "s9",
          at: 1,
          missionId: "m",
          spyPlayerId: "p1",
          targetPlayerId: "p2",
          targetName: "Newbie",
          targetCoords: { galaxy: 1, system: 1, slot: 8 },
          detail: 1,
          resources: { metal: 0, crystal: 0, deuterium: 100 },
          buildings: null,
          ships: null,
          defenses: null,
          research: null,
          summary: "Resource scan",
        },
      ],
      expeditionReports: [],
    } as unknown as PlayerView);
    assert.match(html, /data-testid="message-spy-s9"/);
    assert.match(html, /data-kind="spy"/);
    assert.doesNotMatch(html, /data-kind="combat"/);
    assert.match(html, /data-testid="spy-detail-s9"/);
    assert.match(html, /Resource scan/);
    assert.match(html, /Your probes scanned Newbie at/);
    assert.match(html, /found 100 deuterium/);
    assert.match(html, /spy-share">&nbsp;<button/);
    assert.match(html, /Share with alliance/);
    assert.doesNotMatch(html, /100Share/);
    assert.doesNotMatch(html, /100<\/span><button/);
  });

  it("explains economy scoring with a tooltip", () => {
    const view = {
      player: player(),
      seasonLeaderboard: {
        seasonId: "2026-10",
        scores: { combat: 0, economy: 0, pirateKills: 0 },
        economyRemainder: 480,
        ranks: { combat: null, economy: null, pirateKills: null },
        boards: { combat: [], economy: [], pirateKills: [] },
        claims: [],
      },
    } as unknown as PlayerView;
    const html = seasonsPage(view, false);
    assert.match(html, /data-testid="season-economy-tip"/);
    assert.match(html, /1 point for every 1k/);
    assert.match(html, /480 resources are banked/);
    assert.doesNotMatch(html, /fieldsCap/);
  });

  it("displays effective post-reduction build, upgrade, and research times on cards", () => {
    // 1. Building row reductions: Rig Foundry L1 = 0.85x, Player Level 21 = 0.7x build time
    const rigPlanet = {
      ...planet(),
      buildings: { rigFoundry: 1 },
    } as PlayerView["planet"];
    const lvlPlayer = {
      ...player(),
      level: 21,
    } as PlayerView["player"];

    // Base metalMine L1 upgrade seconds = 100h = 360,000s
    // With Rig Foundry L1 (0.85x) and Level 21 (0.7x):
    // 360,000 * 0.85 * 0.7 = 214,200s (2d 11h 30m)
    const expectedBuildingSecs = Math.ceil(
      buildingUpgradeSeconds("metalMine", 0, 0, 1) *
        levelBonuses(21).buildTime,
    );
    const bHtml = buildingRow(
      "metalMine",
      rigPlanet,
      lvlPlayer,
      1,
      1_700_000_000_000,
      false,
    );
    assert.match(bHtml, new RegExp(`Next: .*· ${fmtEta(expectedBuildingSecs)}`));

    // 2. Research row reductions: Player researchTimeMult from level/class/astrolabe/relic/boosts
    const rView = {
      now: 1_700_000_000_000,
      player: lvlPlayer,
      planet: planet(),
      ownedPlanets: [{ id: "pl1", researchLab: 1 }],
      universe: { speed: 1 },
      researchTimeMult: 0.5,
    } as unknown as PlayerView;
    const expectedResearchSecs = Math.ceil(
      researchUpgradeSeconds("energyTech", 0, 1) * 0.5,
    );
    const rHtml = researchRow("energyTech", rView, false);
    assert.match(rHtml, new RegExp(`Next: .*· ${fmtEta(expectedResearchSecs)}`));

    // 3. Ship row reductions and per-unit time display in meta and costTooltip
    const facPlanet = {
      ...planet(),
      buildings: { shipyard: 1, chronoLathe: 1, rigFoundry: 1, anomalyForge: 1 },
    } as PlayerView["planet"];
    // shipUnitBuildSeconds("scout", 1, 1, 1, 1) = 60 * 0.1 * 0.85 * 0.9 = 4.59s
    // With timeMult 0.8 -> 3.672s -> ceil 4s
    const expectedShipSecs = Math.max(
      1,
      Math.ceil(shipUnitBuildSeconds("scout", 1, 1, 1, 1) * 0.8),
    );
    const sHtml = shipRow("scout", facPlanet, false, 1, 0.8, 1);
    assert.match(sHtml, new RegExp(`each · ${fmtEta(expectedShipSecs)} · yard`));

    // 4. Defense row reductions and per-unit time display in meta and costTooltip
    const expectedDefSecs = Math.max(
      1,
      Math.ceil(defenseUnitBuildSeconds("laserBattery", 1, 1, 1) * 0.8),
    );
    const dHtml = defenseRow("laserBattery", facPlanet, false, 0.8, 1);
    assert.match(dHtml, new RegExp(`each · ${fmtEta(expectedDefSecs)} · yard`));
  });

  it("previews energy impact on building upgrade rows", () => {
    // 1. Deficit preview when next used > produced (e.g. 152 + 20 = 172 > 160)
    const p = planet();
    const pl = player();
    const deficitRow = buildingRow(
      "metalMine",
      p,
      pl,
      1,
      1_700_000_000_000,
      false,
      undefined,
      { used: 152, produced: 160 },
    );
    assert.match(
      deficitRow,
      /class="building-energy-preview deficit"[^>]*data-testid="building-energy-preview-metalMine"/,
    );
    assert.match(deficitRow, /Energy 152 → 172 \/ 160, deficit/);

    // 2. Surplus preview when next used <= produced (e.g. 40 + 24 = 64 <= 100)
    const surplusRow = buildingRow(
      "crystalMine",
      p,
      pl,
      1,
      1_700_000_000_000,
      false,
      undefined,
      { used: 40, produced: 100 },
    );
    assert.match(
      surplusRow,
      /class="building-energy-preview"[^>]*data-testid="building-energy-preview-crystalMine"/,
    );
    assert.doesNotMatch(
      surplusRow,
      /class="building-energy-preview deficit"/,
    );
    assert.match(surplusRow, /Energy 40 → 64 \/ 100/);
    assert.doesNotMatch(surplusRow, /deficit/);

    // 3. Buildings without energyUsePerLevel (e.g. solarPlant, metalStorage) omit energy preview
    const solarRow = buildingRow(
      "solarPlant",
      p,
      pl,
      1,
      1_700_000_000_000,
      false,
      undefined,
      { used: 40, produced: 100 },
    );
    assert.doesNotMatch(solarRow, /building-energy-preview-solarPlant/);
    assert.doesNotMatch(solarRow, /Energy 40 →/);

    // 4. Omission when energy parameter is not provided (backwards compat)
    const noEnergyRow = buildingRow(
      "deutSynth",
      p,
      pl,
      1,
      1_700_000_000_000,
      false,
    );
    assert.doesNotMatch(noEnergyRow, /building-energy-preview-deutSynth/);
    assert.match(noEnergyRow, /Energy use \+40\/level/);
  });

  it("renders a deficit energy preview through the buildings page renderer", () => {
    const p = planet();
    p.buildings.metalMine = 1;
    const view = {
      now: 1_700_000_000_000,
      universe: { speed: 1 },
      player: player(),
      planet: p,
      economy: {
        fields: { used: 3, cap: 200, remaining: 197 },
        energy: { used: 152, produced: 160, factor: 1 },
      },
    } as PlayerView;

    const html = pageHtml("buildings", view, false, null);
    assert.match(
      html,
      /class="building-energy-preview deficit"[^>]*data-testid="building-energy-preview-metalMine"/,
    );
    assert.match(html, /Energy 152 → 172 \/ 160, deficit/);
  });

  it("drops developer copy and the auth form after signup", () => {
    const guest = joinScreenHtml({
      error: null,
      notice: null,
      busy: false,
      joinDraft: "",
    });
    assert.match(guest, /data-testid="auth-form"/);
    assert.doesNotMatch(guest, /password-claim-form|claim code|claim-email|claim-password/);
    assert.doesNotMatch(guest, /Automation/);
    assert.doesNotMatch(guest, /commander=/);

    const signedIn = joinScreenHtml({
      error: null,
      notice: null,
      busy: false,
      joinDraft: "",
      accountEmail: "playtest@example.com",
    });
    assert.match(signedIn, /data-testid="join-form"/);
    assert.match(signedIn, /Signed in as/);
    assert.doesNotMatch(signedIn, /data-testid="auth-form"/);
    assert.doesNotMatch(signedIn, /password-claim-form|claim code|claim-email|claim-password/);
    assert.doesNotMatch(signedIn, /Automation/);
    assert.doesNotMatch(signedIn, /commander=/);
    assert.doesNotMatch(signedIn, /window\.starhold/);
  });
});

const AFFORD_NOW = 1_700_000_000_000;
const broke = { metal: 0, crystal: 0, deuterium: 0 };
const producing = {
  productionPerHour: { metal: 220, crystal: 80_000, deuterium: 40_000 },
  storage: { metal: 5_000_000, crystal: 5_000_000, deuterium: 5_000_000 },
  now: AFFORD_NOW,
};
const stalled = {
  productionPerHour: { metal: 0, crystal: 0, deuterium: -4 },
  storage: producing.storage,
  now: AFFORD_NOW,
};
const tinyStore = {
  productionPerHour: producing.productionPerHour,
  storage: { metal: 1, crystal: 1, deuterium: 1 },
  now: AFFORD_NOW,
};

function expectCountdown(html: string, cost: Resources, rates: Resources, storage: Resources): void {
  const afford = computeAffordability(cost, broke, rates, storage);
  assert.equal(afford.affordable, false);
  if (afford.affordable || afford.secondsRemaining == null) {
    assert.fail("expected a countdown");
  }
  assert.match(html, new RegExp(`data-afford-until="${AFFORD_NOW + afford.secondsRemaining * 1000}"`));
  assert.match(html, new RegExp(`>${afford.label}</span>`));
  assert.match(html, /disabled/);
  assert.match(html, /Not enough/);
  assert.doesNotMatch(html, />Can't afford</);
}

function yardPlanet(): PlayerView["planet"] {
  const p = planet();
  p.buildings = { solarPlant: 2, researchLab: 1, shipyard: 2 };
  p.resources = { ...broke };
  p.shipQueue = [];
  p.defenseQueue = [];
  return p;
}

function researchView(resources: Resources, lab = 1): PlayerView {
  return {
    now: AFFORD_NOW,
    player: player(),
    planet: {
      ...planet(),
      resources,
      buildings: { solarPlant: 2, researchLab: lab, shipyard: 2 },
    },
    ownedPlanets: [{ id: "pl1", researchLab: lab }],
    universe: { speed: 1 },
  } as unknown as PlayerView;
}

describe("affordable in on build rows", () => {
  it("shows a building countdown, short reasons, and the old label when econ is omitted", () => {
    const cost = buildingUpgradeCost("solarPlant", 2);
    const row = buildingRow("solarPlant", planet(), player(), 1, AFFORD_NOW, false, undefined, undefined, producing);
    expectCountdown(row, cost, producing.productionPerHour, producing.storage);
    assert.match(row, /data-upgrade="solarPlant"/);
    assert.match(row, /data-locked="1"/);
    assert.match(row, /data-testid="upgrade-solarPlant"[^>]*disabled/);

    const none = buildingRow("solarPlant", planet(), player(), 1, AFFORD_NOW, false, undefined, undefined, stalled);
    assert.match(none, />Can't afford</);
    assert.match(none, /no production/);
    assert.match(none, /disabled/);
    assert.doesNotMatch(none, /data-afford-until/);

    const stored = buildingRow("solarPlant", planet(), player(), 1, AFFORD_NOW, false, undefined, undefined, tinyStore);
    assert.match(stored, />Can't afford</);
    assert.match(stored, /needs more storage/);
    assert.match(stored, /disabled/);
    assert.doesNotMatch(stored, /Affordable in/);

    const plain = buildingRow("solarPlant", planet(), player(), 1, AFFORD_NOW, false);
    assert.match(plain, />Can't afford</);
    assert.match(plain, /Not enough/);
    assert.doesNotMatch(plain, /data-afford-until|no production|needs more storage/);

    const locked = planet();
    locked.resources = { metal: 9_000_000, crystal: 9_000_000, deuterium: 9_000_000 };
    const foundry = buildingRow("rigFoundry", locked, player(), 1, AFFORD_NOW, false, undefined, undefined, producing);
    assert.match(foundry, />Locked</);
    assert.doesNotMatch(foundry, /Affordable in|Can't afford/);

    const tight = planet();
    tight.fieldsCap = 3;
    const noFields = buildingRow("solarPlant", tight, player(), 1, AFFORD_NOW, false, undefined, undefined, producing);
    assert.match(noFields, />No fields</);
    assert.doesNotMatch(noFields, /Affordable in/);
  });

  it("shows a ship countdown, short reasons, and the old label when econ is omitted", () => {
    const cost = SHIPS.scout.cost;
    const row = shipRow("scout", yardPlanet(), false, 1, 1, 1, {}, producing);
    expectCountdown(row, cost, producing.productionPerHour, producing.storage);
    assert.match(row, /data-ship="scout"/);
    assert.match(row, /data-locked="0"/);
    assert.match(row, /data-cost-metal="220"/);
    assert.match(row, /data-testid="build-scout"[^>]*disabled/);

    const none = shipRow("scout", yardPlanet(), false, 1, 1, 1, {}, stalled);
    assert.match(none, />Can't afford</);
    assert.match(none, /no production/);
    assert.match(none, /data-cost-metal="220"/);
    assert.doesNotMatch(none, /data-afford-until/);

    const stored = shipRow("scout", yardPlanet(), false, 1, 1, 1, {}, tinyStore);
    assert.match(stored, />Can't afford</);
    assert.match(stored, /needs more storage/);
    assert.doesNotMatch(stored, /Affordable in/);

    const plain = shipRow("scout", yardPlanet(), false, 1, 1, 1, {});
    assert.match(plain, />Can't afford</);
    assert.match(plain, /Not enough/);
    assert.match(plain, /data-ship="scout"/);
    assert.match(plain, /data-locked="0"/);
    assert.match(plain, /data-cost-metal="220"/);
    assert.doesNotMatch(plain, /data-afford-until|no production|needs more storage/);

    const lockedPlanet = planet();
    lockedPlanet.resources = { metal: 9_000_000, crystal: 9_000_000, deuterium: 9_000_000 };
    const locked = shipRow("scout", lockedPlanet, false, 1, 1, 1, {}, producing);
    assert.match(locked, />Locked</);
    assert.doesNotMatch(locked, /Affordable in|Can't afford/);

    const queued = yardPlanet();
    queued.shipQueue = Array.from({ length: 8 }, () => ({ id: "q" })) as PlayerView["planet"]["shipQueue"];
    const full = shipRow("scout", queued, false, 1, 1, 1, {}, producing);
    assert.match(full, />Queue full</);
    assert.match(full, /disabled/);
    assert.doesNotMatch(full, /Affordable in/);
  });

  it("shows a defense countdown, short reasons, and the old label when econ is omitted", () => {
    const cost = defenseCost("laserBattery", 1);
    const row = defenseRow("laserBattery", yardPlanet(), false, 1, 1, producing);
    expectCountdown(row, cost, producing.productionPerHour, producing.storage);
    assert.match(row, /data-defense="laserBattery"/);
    assert.match(row, /data-locked="0"/);
    assert.match(row, /data-testid="build-defense-laserBattery"[^>]*disabled/);

    const none = defenseRow("laserBattery", yardPlanet(), false, 1, 1, stalled);
    assert.match(none, />Can't afford</);
    assert.match(none, /no production/);
    assert.doesNotMatch(none, /data-afford-until/);

    const stored = defenseRow("laserBattery", yardPlanet(), false, 1, 1, tinyStore);
    assert.match(stored, />Can't afford</);
    assert.match(stored, /needs more storage/);
    assert.doesNotMatch(stored, /Affordable in/);

    const plain = defenseRow("laserBattery", yardPlanet(), false);
    assert.match(plain, />Can't afford</);
    assert.match(plain, /Not enough/);
    assert.match(plain, /data-defense="laserBattery"/);
    assert.doesNotMatch(plain, /data-afford-until|no production|needs more storage/);

    const lockedPlanet = planet();
    lockedPlanet.resources = { metal: 9_000_000, crystal: 9_000_000, deuterium: 9_000_000 };
    const locked = defenseRow("laserBattery", lockedPlanet, false, 1, 1, producing);
    assert.match(locked, />Locked</);
    assert.doesNotMatch(locked, /Affordable in|Can't afford/);

    const queued = yardPlanet();
    queued.defenseQueue = Array.from({ length: 8 }, () => ({ id: "q" })) as PlayerView["planet"]["defenseQueue"];
    const full = defenseRow("laserBattery", queued, false, 1, 1, producing);
    assert.match(full, />Queue full</);
    assert.match(full, /disabled/);
    assert.doesNotMatch(full, /Affordable in/);
  });

  it("shows a research countdown, short reasons, and the old label without economy", () => {
    const cost = researchUpgradeCost("energyTech", 0, 1);
    const rich = researchView(broke);
    rich.economy = producing as PlayerView["economy"];
    const row = researchRow("energyTech", rich, false);
    expectCountdown(row, cost, producing.productionPerHour, producing.storage);
    assert.match(row, /data-research="energyTech"/);
    assert.match(row, /data-locked="1"/);
    assert.match(row, /data-testid="research-btn-energyTech"[^>]*disabled/);

    const stalledView = researchView(broke);
    stalledView.economy = stalled as PlayerView["economy"];
    const none = researchRow("energyTech", stalledView, false);
    assert.match(none, />Can't afford</);
    assert.match(none, /no production/);
    assert.doesNotMatch(none, /data-afford-until/);

    const storedView = researchView(broke);
    storedView.economy = tinyStore as PlayerView["economy"];
    const stored = researchRow("energyTech", storedView, false);
    assert.match(stored, />Can't afford</);
    assert.match(stored, /needs more storage/);
    assert.doesNotMatch(stored, /Affordable in/);

    const plain = researchRow("energyTech", researchView(broke), false);
    assert.match(plain, />Can't afford</);
    assert.match(plain, /Not enough/);
    assert.doesNotMatch(plain, /data-afford-until|no production|needs more storage/);

    const needsLab = researchView({ metal: 9_000_000, crystal: 9_000_000, deuterium: 9_000_000 }, 1);
    needsLab.economy = producing as PlayerView["economy"];
    const labRow = researchRow("shieldingTech", needsLab, false);
    assert.match(labRow, />Needs lab 6</);
    assert.doesNotMatch(labRow, /Affordable in|Can't afford/);

    const fullView = researchView(broke);
    fullView.economy = producing as PlayerView["economy"];
    fullView.player.researchQueue = Array.from({ length: 1 }, () => ({
      id: "q1",
      kind: "research",
      researchId: "energyTech",
      targetLevel: 1,
      enqueuedAt: 1,
      completesAt: 2,
      workSeconds: 10,
      startedAt: 1,
      paidCost: { metal: 0, crystal: 1, deuterium: 0 },
    })) as PlayerView["player"]["researchQueue"];
    const full = researchRow("energyTech", fullView, false);
    assert.match(full, />Queue full</);
    assert.match(full, /disabled/);
    assert.doesNotMatch(full, /Affordable in/);
  });
});

function cssMediaBlock(css: string, header: RegExp): string {
  const match = header.exec(css);
  assert.ok(match, `missing ${header}`);
  const open = match.index + match[0].length - 1;
  assert.equal(css[open], "{");
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(match.index, i + 1);
    }
  }
  assert.fail(`unclosed ${header}`);
}

describe("visual polish stylesheet", () => {
  it("imports styles-polish.css as the first line of styles-base.css", async () => {
    const css = await readFile(new URL("./styles-base.css", import.meta.url), "utf8");
    assert.equal(css.startsWith('@import "./styles-polish.css";\n'), true);
  });

  it("defines the page-enter animation and turns it off for reduced motion", async () => {
    const css = await readFile(new URL("./styles-polish.css", import.meta.url), "utf8");
    assert.match(css, /@keyframes\s+polish-page-enter\b/);
    assert.match(css, /#page-main\s*\{[^}]*animation:\s*polish-page-enter\s+150ms\s+var\(--ease-standard\)/);
    const reduced = cssMediaBlock(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{/);
    assert.match(reduced, /#page-main/);
    assert.match(reduced, /animation:\s*none/);
    assert.match(reduced, /transition:\s*none/);
  });

  it("keeps the phone Galaxy compaction inside a max-width 639px block", async () => {
    const css = await readFile(new URL("./styles-polish.css", import.meta.url), "utf8");
    // B7-240: the 639px Galaxy compaction stays in source and never matches.
    const phone = cssMediaBlock(css, /@media\s*\(\s*max-width:\s*639px\s*\)\s*and\s*\(\s*min-width:\s*99999px\s*\)\s*\{/);
    assert.match(phone, /\[data-testid="galaxy-panel"\]/);
    assert.match(phone, /\[data-testid="galaxy-slots"\]/);
    assert.match(phone, /\.resource-bar/);
    assert.match(phone, /\.pirate-boss-card/);
    assert.match(phone, /#galaxy-jump/);
  });

  it("does not hide resource values, the daily claim, Galaxy slots, or Galaxy controls", async () => {
    const css = await readFile(new URL("./styles-polish.css", import.meta.url), "utf8");
    assert.doesNotMatch(css, /display\s*:\s*none/);
    assert.doesNotMatch(css, /visibility\s*:\s*hidden/);
    assert.match(css, /\.claim-daily/);
    assert.match(css, /\[data-testid="galaxy-slots"\]/);
    assert.match(css, /\[data-testid="galaxy-jump-go"\]/);
  });
});
