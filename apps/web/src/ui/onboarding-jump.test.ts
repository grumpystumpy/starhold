import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createUniverse, joinUniverse, playerView } from "@starhold/game";
import { onboardingPanelHtml } from "./render-onboarding";

describe("onboarding jump targets", () => {
  it("maps onboarding steps to building targets", () => {
    const universe = createUniverse("Onboard", 1);
    const { player } = joinUniverse(universe, "Cmdr", 1_000);
    const view = playerView(universe, player.id, 1_000);
    const html = onboardingPanelHtml(view, false);
    assert.match(html, /data-onboarding-target="metalMine"/);
    assert.match(html, /data-onboarding-target="solarPlant"/);
    assert.match(html, /data-onboarding-target="crystalMine"/);
    assert.match(html, /data-onboarding-target="deutSynth"/);
    assert.match(html, /data-onboarding-target="researchLab"/);
    assert.match(html, /data-onboarding-target="shipyard"/);
    assert.match(html, /data-testid="onboarding-jump-firstReconOrExpedition"/);
    assert.doesNotMatch(html, /data-onboarding-target="firstRecon/);
  });

  it("briefing Open links carry the target", () => {
    const universe = createUniverse("Onboard", 1);
    const { player } = joinUniverse(universe, "Cmdr", 1_000);
    const view = playerView(universe, player.id, 1_000);
    const html = onboardingPanelHtml(view, false);
    assert.match(html, /data-testid="onboarding-jump-deutSynth1"[^>]*data-onboarding-target="deutSynth"/);
    assert.match(html, /data-nav="buildings"[^>]*data-testid="onboarding-jump-metalMine1"/);
  });
});
