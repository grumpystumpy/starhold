import "../test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  cityLightCount,
  cityLightTier,
  livingPlanetHtml,
  livingPlanetState,
  orbitalDebrisFor,
  planetDiscHtml,
} from "./planet-disc";

describe("living planet state", () => {
  it("scales city lights across building-level tiers", () => {
    assert.equal(cityLightTier(0), 0);
    assert.equal(cityLightTier(1), 1);
    assert.equal(cityLightTier(15), 1);
    assert.equal(cityLightTier(16), 2);
    assert.equal(cityLightTier(45), 2);
    assert.equal(cityLightTier(46), 3);
    assert.equal(cityLightTier(90), 3);
    assert.equal(cityLightTier(91), 4);
    assert.equal(cityLightCount(0), 0);
    assert.equal(cityLightCount(1), 2);
    assert.equal(cityLightCount(4), 8);
    const quiet = livingPlanetState({ buildings: { metalMine: 0, solarPlant: 0 } });
    const town = livingPlanetState({
      buildings: { metalMine: 12, crystalMine: 10, solarPlant: 8 },
    });
    assert.equal(quiet.tier, 0);
    assert.equal(town.tier, 2);
    assert.equal(town.totalLevels, 30);
    const html = livingPlanetHtml(planetDiscHtml({ src: "/p.webp", artId: "earth", size: 168 }), town, 168);
    assert.equal((html.match(/data-testid="living-planet-light"/g) ?? []).length, 4);
    assert.match(html, /data-city-tier="2"/);
    assert.match(html, /class="living-planet tier-2"/);
  });

  it("marks low energy, construction, a moon, and orbital debris", () => {
    const state = livingPlanetState({
      buildings: { metalMine: 4 },
      energyProduced: 20,
      energyUsed: 55,
      buildQueue: 1,
      shipQueue: 0,
      researchQueue: 0,
      moonId: "moon-1",
      debris: { metal: 400, crystal: 0 },
    });
    assert.equal(state.lowEnergy, true);
    assert.equal(state.constructing, true);
    assert.equal(state.hasMoon, true);
    assert.equal(state.hasDebris, true);
    assert.match(state.classes, /is-low-energy/);
    assert.match(state.classes, /is-constructing/);
    assert.match(state.classes, /has-moon/);
    assert.match(state.classes, /has-debris/);
    const html = livingPlanetHtml("<img />", state, 168);
    assert.match(html, /data-testid="living-planet-energy"/);
    assert.match(html, /data-testid="living-planet-construct"/);
    assert.match(html, /data-testid="living-planet-moon"/);
    assert.match(html, /data-testid="living-planet-debris"/);
    assert.match(html, /living-planet-atmosphere/);
    assert.match(html, /data-testid="living-planet-starfield"/);
    assert.match(html, /data-star-layer="far"/);
    assert.match(html, /data-star-layer="near"/);
    assert.match(html, /living-planet-stars-near/);
    assert.match(html, /data-testid="living-planet-rim"/);
    assert.match(html, /living-planet-orbit-moon/);
    assert.match(html, /living-planet-orbit-debris/);
    const calm = livingPlanetState({
      buildings: { metalMine: 2 },
      energyProduced: 80,
      energyUsed: 20,
      moonId: null,
      debris: { metal: 0, crystal: 0 },
    });
    assert.equal(calm.lowEnergy, false);
    assert.equal(calm.constructing, false);
    assert.equal(calm.hasMoon, false);
    assert.equal(calm.hasDebris, false);
    const calmHtml = livingPlanetHtml("<img />", calm, 168);
    assert.doesNotMatch(calmHtml, /data-testid="living-planet-energy"/);
    assert.doesNotMatch(calmHtml, /data-testid="living-planet-moon"/);
    assert.doesNotMatch(calmHtml, /data-testid="living-planet-debris"/);
    assert.equal(
      orbitalDebrisFor({
        planet: { coords: { galaxy: 1, system: 2, slot: 4 } },
        galaxy: {
          slots: [
            {
              coords: { galaxy: 1, system: 2, slot: 4 },
              debris: { metal: 0, crystal: 12 },
            },
          ],
        },
      })?.crystal,
      12,
    );
    const css = readFileSync(fileURLToPath(new URL("./styles-shell.css", import.meta.url)), "utf8");
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(css, /\.living-planet-atmosphere[\s\S]*animation:\s*none/);
    assert.match(css, /\.living-planet-ring[\s\S]*animation:\s*none/);
    assert.match(css, /\.living-planet-stars[\s\S]*animation:\s*none/);
    assert.match(css, /\.living-planet-orbit[\s\S]*animation:\s*none/);
    assert.match(css, /\.living-planet-moon[\s\S]*animation:\s*none/);
    assert.match(css, /\.living-planet-debris[\s\S]*animation:\s*none/);
  });
});
