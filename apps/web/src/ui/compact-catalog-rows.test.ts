import "../test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  BUILDINGS,
  DEFENSES,
  RESEARCH,
  SHIPS,
  type PlayerView,
} from "@starhold/game";
import { buildingRow } from "./render-chrome-join";
import { defenseRow, researchRow, shipRow } from "./render-chrome-rows";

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

function view(): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: player(),
    planet: planet(),
    ownedPlanets: [],
    universe: { speed: 1 },
    economy: {
      energy: { used: 0, produced: 100 },
      productionPerHour: { metal: 0, crystal: 0, deuterium: 0 },
      storage: { metal: 100_000, crystal: 100_000, deuterium: 100_000 },
      fields: { used: 1, cap: 200, remaining: 199 },
    },
  } as unknown as PlayerView;
}

function descriptionParagraph(row: string, description: string): string {
  const escaped = description.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = row.match(new RegExp(`<em>${escaped}</em>`));
  assert.ok(match, `description paragraph missing: ${description}`);
  return match[0];
}

describe("compact catalog rows", () => {
  it("keeps each description in the row and in the ? tip", () => {
    const building = buildingRow("metalMine", planet(), player(), 1, 1_700_000_000_000, false);
    const ship = shipRow("scout", planet(), false);
    const defense = defenseRow("laserBattery", planet(), false);
    for (const [row, description] of [
      [building, BUILDINGS.metalMine.description],
      [ship, SHIPS.scout.description],
      [defense, DEFENSES.laserBattery.description],
    ] as const) {
      descriptionParagraph(row, description);
      assert.match(row, /data-testid="cost-tip"/);
      assert.match(row, /class="tip-trigger"/);
      assert.match(row, />\?<\/span>/);
      assert.match(row, new RegExp(`<div class="tip-line">${description.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</div>`));
      assert.match(row, /class="item item-thumb catalog-row"/);
    }
    assert.match(building, /data-testid="building-level-metalMine"/);
    assert.match(building, /data-testid="icon-frame-building"/);
    assert.match(building, /class="icon-frame icon-frame-building"/);
    assert.match(ship, /data-testid="icon-frame-ship"/);
    assert.match(defense, /data-testid="icon-frame-defense"/);
    assert.match(ship, /Owned 3/);
    assert.match(defense, /Owned 4/);
  });

  it("keeps blocked reasons, energy deficit text, and phone-only extras in the markup", () => {
    const poor = planet({ resources: { metal: 0, crystal: 0, deuterium: 0 } });
    const cant = buildingRow("solarPlant", poor, player(), 1, 1_700_000_000_000, false);
    assert.match(cant, /data-testid="blocked-upgrade-solarPlant"/);
    assert.match(cant, /class="blocked-reason"/);
    assert.match(cant, /Not enough resources\./);
    assert.match(cant, /disabled/);

    const deficit = buildingRow(
      "metalMine",
      planet(),
      player(),
      1,
      1_700_000_000_000,
      false,
      undefined,
      { used: 40, produced: 10 },
    );
    assert.match(deficit, /data-testid="building-energy-preview-metalMine"/);
    assert.match(deficit, /building-energy-preview deficit/);
    assert.match(deficit, /deficit/);
    const energyAt = deficit.indexOf("building-energy-preview-metalMine");
    const extraAt = deficit.indexOf("catalog-phone-extra");
    assert.ok(energyAt >= 0);
    assert.equal(extraAt, -1);

    const vault = buildingRow("metalStorage", planet(), player(), 1, 1_700_000_000_000, false);
    assert.match(vault, /class="catalog-phone-extra"[^>]*> · Capacity /);
    assert.match(vault, /<em>[^<]*storage cap/);

    const locked = shipRow("cruiser", planet({ buildings: { shipyard: 1 } }), false);
    assert.match(locked, /data-testid="blocked-build-cruiser"/);
    assert.match(locked, /Needs Shipyard level/);
    assert.match(locked, /class="catalog-phone-extra"/);
    assert.match(locked, /Shield /);
    assert.match(locked, /disabled/);

    const queued = defenseRow(
      "laserBattery",
      planet({ defenseQueue: Array.from({ length: 8 }, () => ({ id: "q" })) }),
      false,
    );
    assert.match(queued, /data-testid="blocked-defense-laserBattery"/);
    assert.match(queued, /Defense queue is full\./);
    assert.match(queued, /class="blocked-reason"/);
    assert.doesNotMatch(queued, /<p class="blocked-reason"[^>]*hidden/);
  });

  it("does not mark research rows as compact catalog rows", () => {
    const row = researchRow("energyTech", view(), false);
    assert.match(row, /class="item item-thumb"/);
    assert.match(row, /data-testid="icon-frame-research"/);
    assert.doesNotMatch(row, /catalog-row/);
    assert.doesNotMatch(row, /catalog-phone-extra/);
    descriptionParagraph(row, RESEARCH.energyTech.description);
  });

  it("hides descriptions and extra detail on phones only, and not blocked reasons", () => {
    const css = readFileSync(fileURLToPath(new URL("./styles-panels.css", import.meta.url)), "utf8");
    const start = css.indexOf("/* Phone catalog rows:");
    assert.ok(start >= 0, "phone catalog comment missing");
    const block = css.slice(start);
    assert.match(block, /@media \(max-width: 639px\)/);
    assert.match(block, /\.catalog-row\.item-thumb > div:not\(\.actions\) > p,\s*\.catalog-row\.item-thumb:not\(\[data-selected="1"\]\) \.item-flavor \{\s*display: none;/);
    assert.match(block, /\.catalog-row \.catalog-phone-extra \{\s*display: none;/);
    assert.match(block, /min-height: 44px/);
    assert.doesNotMatch(block, /\.blocked-reason[^{]*\{[^}]*display:\s*none/);
    assert.doesNotMatch(block, /text-overflow:\s*ellipsis/);
    assert.doesNotMatch(block, /-webkit-line-clamp/);
    const before = css.slice(0, start);
    assert.doesNotMatch(before, /\.catalog-phone-extra \{\s*display: none;/);
  });
});
