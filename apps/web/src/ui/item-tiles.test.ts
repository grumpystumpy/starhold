import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RESEARCH_ORDER, type PlayerView } from "@starhold/game";
import { buildingRow } from "./render-chrome-join";
import { defenseRow, researchRow, shipRow } from "./render-chrome-rows";
import { pageHtml } from "./render-pages";
import { RESEARCH_GROUPS } from "./item-catalog";
import { setSelectedItemKey } from "./item-select";

function player(): PlayerView["player"] {
  return {
    id: "p1",
    name: "Alpha",
    research: {},
    researchQueue: [],
    officers: [],
    skillsUnlocked: [],
  } as PlayerView["player"];
}

function planet(extra: Record<string, unknown> = {}): PlayerView["planet"] {
  return {
    id: "pl1",
    name: "Home",
    kind: "planet",
    fieldsCap: 200,
    buildings: { shipyard: 1, solarPlant: 1, researchLab: 1 },
    resources: { metal: 5_000_000, crystal: 5_000_000, deuterium: 5_000_000 },
    buildQueue: [],
    shipQueue: [],
    defenseQueue: [],
    coords: { galaxy: 1, system: 1, slot: 4 },
    ships: { scout: 3 },
    defenses: { laserBattery: 4 },
    ...extra,
  } as unknown as PlayerView["planet"];
}

function view(extra: Partial<PlayerView> = {}): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: player(),
    planet: planet(),
    ownedPlanets: [
      {
        id: "pl1",
        name: "Home",
        coords: { galaxy: 1, system: 1, slot: 4 },
        researchLab: 1,
        isMoon: false,
      },
    ],
    universe: { speed: 1 },
    economy: {
      energy: { used: 40, produced: 100, helioBuoy: 0, solarTempFactor: 1 },
      productionPerHour: { metal: 0, crystal: 0, deuterium: 0 },
      storage: { metal: 100_000, crystal: 100_000, deuterium: 100_000 },
      fields: { used: 1, cap: 163, remaining: 162 },
      positionMult: { metal: 1, crystal: 1, deuterium: 1, energy: 1 },
      temperatureK: 250,
    },
    planetArt: {
      artId: "cold-01",
      artUrl: "/planet-art/cold/planet-cold-01.webp",
      artThumbUrl: "/planet-art/cold/thumbs/planet-cold-01.webp",
    },
    goals: [],
    ...extra,
  } as unknown as PlayerView;
}

describe("catalog tiles", () => {
  it("marks an affordable tile with a green plus and a locked tile as dimmed", () => {
    setSelectedItemKey(null);
    const mine = buildingRow(
      "metalMine",
      planet(),
      player(),
      1,
      1_700_000_000_000,
      false,
      undefined,
      { used: 40, produced: 100 },
    );
    assert.match(mine, /data-item-state="affordable"/);
    assert.match(mine, /class="item item-thumb catalog-row"/);
    assert.match(mine, /data-testid="item-plus-building-metalMine"/);
    assert.match(mine, /data-testid="building-level-metalMine"/);
    assert.match(mine, /src="\/assets\/buildings\/metal-mine\.webp"/);

    const poor = buildingRow(
      "solarPlant",
      planet({ resources: { metal: 0, crystal: 0, deuterium: 0 } }),
      player(),
      1,
      1_700_000_000_000,
      false,
    );
    assert.match(poor, /data-item-state="dimmed"/);
    assert.doesNotMatch(poor, /data-testid="item-plus-building-solarPlant"/);

    const locked = shipRow("cruiser", planet({ buildings: { shipyard: 1 } }), false);
    assert.match(locked, /data-item-state="locked"/);
    assert.doesNotMatch(locked, /data-testid="item-plus-ship-cruiser"/);
  });

  it("opens the selected tile with inline output, energy, and prerequisites", () => {
    setSelectedItemKey("building:metalMine");
    const mine = buildingRow(
      "metalMine",
      planet({ buildings: { metalMine: 2, shipyard: 1, solarPlant: 1 } }),
      player(),
      1,
      1_700_000_000_000,
      false,
      undefined,
      { used: 40, produced: 100 },
    );
    assert.match(mine, /data-selected="1"/);
    assert.match(mine, /aria-pressed="true"/);
    assert.match(mine, /data-testid="item-detail-building-metalMine"/);
    assert.match(mine, /class="item-hero" src="\/assets\/buildings\/metal-mine\.webp"/);
    assert.match(mine, /class="tip-icon" src="\/assets\/buildings\/metal-mine\.webp"/);
    assert.match(mine, /data-testid="item-delta-building-metalMine"/);
    assert.match(mine, /Metal .+\/h → .+\/h/);
    assert.match(mine, /Energy use /);
    assert.match(mine, /data-testid="item-flavor-building-metalMine"/);
    assert.match(mine, /<em>Pulls metal from the crust\. Needs energy\.<\/em>/);

    const gate = buildingRow(
      "rigFoundry",
      planet({ buildings: { shipyard: 0, solarPlant: 1, researchLab: 1 } }),
      player(),
      1,
      1_700_000_000_000,
      false,
    );
    assert.match(gate, /data-testid="item-prereqs-building-rigFoundry"/);
    assert.match(gate, /data-prereq="unmet"/);
    assert.match(gate, /Shipyard L/);

    const tech = researchRow("energyTech", view(), false);
    assert.match(tech, /data-testid="item-delta-research-energyTech"/);
    assert.match(tech, /Energy output \+0% → \+5%/);
    assert.match(tech, /data-testid="item-prereqs-research-energyTech"/);
    assert.match(tech, /data-prereq="met"/);
    assert.match(tech, /class="tip-icon" src="\/assets\/research\/power-discipline\.svg"/);

    const hull = shipRow("scout", planet(), false);
    assert.match(hull, /\[max /);
    assert.match(hull, /data-testid="item-prereqs-ship-scout"/);
    const gun = defenseRow("laserBattery", planet(), false);
    assert.match(gun, /data-testid="item-detail-defense-laserBattery"/);
    assert.match(gun, /\[max /);
    setSelectedItemKey(null);
  });

  it("groups research under Basic, Drives, Advanced, and Combat", () => {
    const ids = RESEARCH_GROUPS.flatMap((group) => group.ids);
    assert.equal(ids.length, RESEARCH_ORDER.length);
    assert.deepEqual([...ids].sort(), [...RESEARCH_ORDER].sort());
    const page = pageHtml("research", view(), false, null);
    assert.match(page, /data-testid="research-group-basic"/);
    assert.match(page, /data-testid="research-group-drives"/);
    assert.match(page, /data-testid="research-group-advanced"/);
    assert.match(page, /data-testid="research-group-combat"/);
    const basic = page.slice(
      page.indexOf('data-testid="research-group-basic"'),
      page.indexOf('data-testid="research-group-drives"'),
    );
    const combat = page.slice(page.indexOf('data-testid="research-group-combat"'));
    assert.match(basic, />Basic</);
    assert.match(basic, /data-testid="research-energyTech"/);
    assert.doesNotMatch(basic, /data-testid="research-weaponsTech"/);
    assert.match(combat, />Combat</);
    assert.match(combat, /data-testid="research-weaponsTech"/);
    assert.match(page, /data-testid="research-btn-energyTech"/);
    assert.match(page, /data-testid="research-tree-map"/);
  });

  it("renders the Overview planet horizon banner", () => {
    const page = pageHtml("overview", view(), false, null);
    assert.match(page, /data-testid="planet-horizon"/);
    assert.match(page, /data-testid="planet-horizon-glass"/);
    assert.match(page, /background-image:url\('\/planet-art\/cold\/planet-cold-01\.webp'\)/);
    assert.match(page, /data-testid="planet-diameter">Diameter 163 fields</);
    assert.match(page, /data-testid="planet-biome">temperate</);
    assert.match(page, /data-testid="overview-planet-name"/);
    assert.match(page, /data-testid="planet-fields"/);
    assert.match(page, /data-testid="planet-rename-pencil"/);
  });
});
