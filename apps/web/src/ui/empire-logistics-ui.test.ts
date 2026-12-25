import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlayerView } from "@starhold/game";
import { empireTableHtml } from "./empire-table";
import { logisticsPanelHtml, setLogisticsMode, setLogisticsPreview } from "./logistics-panel";
import { collectInbox, messagesPageHtml, setReportCategory } from "./render-messages";
import { pageHtml } from "./render-pages";

function body(
  id: string,
  name: string,
  extra: Partial<PlayerView["ownedPlanets"][number]> = {},
): PlayerView["ownedPlanets"][number] {
  return {
    id,
    name,
    coords: { galaxy: 1, system: 2, slot: 3 },
    isHome: id === "home",
    isActive: id === "home",
    isMoon: false,
    isMini: false,
    jumpGateLevel: 0,
    researchLab: 0,
    artId: "earth",
    artUrl: "",
    artThumbUrl: "",
    resources: { metal: 1000, crystal: 200, deuterium: 50 },
    buildQueueHead: null,
    shipQueueHead: null,
    defenseQueueHead: null,
    shipTotal: 4,
    ...extra,
  };
}

function view(owned: PlayerView["ownedPlanets"], eventLog: PlayerView["player"]["eventLog"] = []): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: {
      id: "p1",
      name: "Commander",
      cosmetics: {},
      research: {},
      researchQueue: [],
      eventLog,
    },
    planet: {
      id: "home",
      name: "Home",
      kind: "planet",
      coords: { galaxy: 1, system: 2, slot: 3 },
      resources: { metal: 1000, crystal: 200, deuterium: 50 },
      buildings: {},
      ships: {},
      buildQueue: [],
      shipQueue: [],
      defenseQueue: [],
    },
    planetArt: { artId: "earth", artUrl: "", artThumbUrl: "" },
    ownedPlanets: owned,
    economy: {
      fields: { used: 1, cap: 100, remaining: 99 },
      positionMult: { metal: 1, crystal: 1, deuterium: 1, energy: 1 },
      energy: { factor: 1, produced: 100, used: 50 },
      temperatureK: 250,
    },
    reports: [],
    spyReports: [],
    expeditionReports: [],
    fleets: [],
    goals: [],
  } as unknown as PlayerView;
}

describe("B7-171 empire table UI", () => {
  it("shows defenses, strength, cargo, and a per-type breakdown", () => {
    const html = empireTableHtml(
      view([
        body("home", "Home", {
          defenseTotal: 7,
          defenseStrength: 120,
          cargoShips: 3,
          defenseStock: { laserBattery: 5, needleTurret: 2 },
        }),
        body("colony", "Colony"),
      ]),
      false,
    );
    assert.match(html, /data-testid="empire-table"/);
    assert.match(html, /data-testid="empire-defense-home">7</);
    assert.match(html, /data-testid="empire-strength-home">120</);
    assert.match(html, /data-testid="empire-cargo-home">3</);
    assert.match(html, /data-testid="empire-detail-home"/);
    assert.match(html, /Laser Battery|laserBattery|× 5/);
    assert.match(html, /data-testid="empire-defense-strength-tip"/);
  });

  it("omits the table for a single colony and still renders old views", () => {
    const single = empireTableHtml(view([body("home", "Home")]), false);
    assert.equal(single, "");
    const old = empireTableHtml(
      view([body("home", "Home"), body("colony", "Colony")]),
      false,
    );
    assert.match(old, /data-testid="empire-table"/);
    assert.match(old, /data-testid="empire-defense-home">—</);
    const page = pageHtml(
      "overview",
      view([body("home", "Home")]),
      false,
      null,
    );
    assert.doesNotMatch(page, /data-testid="empire-table"/);
  });
});

describe("B7-172 logistics panel UI", () => {
  it("renders gather and spread controls and a preview table", () => {
    setLogisticsMode("gather");
    setLogisticsPreview({
      mode: "gather",
      planKey: "k",
      lines: [
        {
          originPlanetId: "colony",
          originName: "Colony",
          destPlanetId: "home",
          destName: "Home",
          ships: { hauler: 2 },
          cargo: { metal: 100, crystal: 20, deuterium: 5 },
          fuel: 8,
          flightSeconds: 40,
          arrivesAt: 1_700_000_040_000,
        },
      ],
      totals: {
        flights: 1,
        skipped: 0,
        ships: 2,
        metal: 100,
        crystal: 20,
        deuterium: 5,
        fuel: 8,
      },
    });
    const html = logisticsPanelHtml(
      view([body("home", "Home", { cargoShips: 2 }), body("colony", "Colony", { cargoShips: 1 })]),
      false,
    );
    assert.match(html, /data-testid="logistics-panel"/);
    assert.match(html, /data-testid="logistics-preview"/);
    assert.match(html, /data-testid="logistics-confirm-btn"/);
    assert.match(html, /Colony/);
    assert.match(html, /data-testid="logistics-mode-gather"/);
    assert.match(html, /data-testid="logistics-mode-spread"/);
    setLogisticsPreview(null);
  });
});

describe("B7-173 delivery in Transport/Other", () => {
  it("lists a delivery event under Transport/Other with an unread mark", () => {
    setReportCategory("transport");
    const deliveryView = view(
      [body("home", "Home")],
      [
        {
          id: "evt-del",
          kind: "delivery",
          createdAt: 1_700_000_000_100,
          readAt: null,
          title: "Delivery arrived at Colony [1:2:4]",
          body: "1,200 metal, 340 crystal, 50 deuterium from Home",
        },
      ],
    );
    const items = collectInbox(deliveryView);
    assert.equal(items.some((item) => item.kind === "delivery" && item.unread), true);
    const html = messagesPageHtml(deliveryView, { busy: false });
    assert.match(html, /data-testid="report-tab-transport"/);
    assert.match(html, /Delivery arrived at Colony/);
    assert.match(html, /1,200 metal, 340 crystal, 50 deuterium from Home/);
    setReportCategory("all");
  });
});
