import {
  BUILDINGS,
  type NextGoalSuggestion,
  type OnboardingNavPage,
  type OnboardingRewardView,
  type OnboardingView,
  type PlayerView,
} from "@starhold/game";
import { fmt } from "./format";
import type { NavPage } from "./nav";
import { escapeAttr, escapeHtml } from "./render-escape";
import { hrefForPage } from "./router";

export function onboardingRewardText(reward: OnboardingRewardView): string {
  const parts: string[] = [];
  if (reward.starshards) parts.push(`${fmt(reward.starshards)} Starshards`);
  if (reward.metal) parts.push(`${fmt(reward.metal)} metal`);
  if (reward.crystal) parts.push(`${fmt(reward.crystal)} crystal`);
  if (reward.deuterium) parts.push(`${fmt(reward.deuterium)} deuterium`);
  return parts.join(" · ") || "none";
}

function navPageFor(target: OnboardingNavPage): NavPage {
  switch (target) {
    case "fleets":
      return "fleet";
    case "buildings":
    case "research":
    case "shipyard":
    case "galaxy":
      return target;
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
}

const STARTER_STEP_IDS = new Set(["metalMine1", "solarPlant1", "crystalMine1"]);

/** Overview briefing is on screen, so it is the only "do this next" line. */
export function overviewBriefingOpen(view: PlayerView): boolean {
  const briefing = view.onboarding;
  return Boolean(briefing && !briefing.dismissed && !briefing.allClaimed);
}

function visible(view: PlayerView): OnboardingView | null {
  if (!overviewBriefingOpen(view)) return null;
  return view.onboarding ?? null;
}

/** True when the next Deuterium Extractor level would use more energy than the colony produces. */
function extractorWouldDeficit(view: PlayerView): boolean {
  const use = BUILDINGS.deutSynth.energyUsePerLevel ?? 0;
  const energy = view.economy?.energy;
  if (!energy || use <= 0) return false;
  return energy.used + use > energy.produced;
}

/** Highlighted briefing step. Solar Array leads when the extractor would run short. */
function highlightedStepId(view: PlayerView, briefing: OnboardingView): string {
  const next = briefing.steps.find((step) => !step.completed);
  if (
    next?.id === "deutSynth1" &&
    extractorWouldDeficit(view) &&
    briefing.steps.some((step) => step.id === "solarPlant1")
  ) {
    return "solarPlant1";
  }
  return next?.id ?? "";
}

function navForStep(step: { id: string; targetNavPage: OnboardingNavPage }): NavPage {
  if (ONBOARDING_BUILDING_TARGET[step.id]) return "buildings";
  return navPageFor(step.targetNavPage);
}

function onboardingTargetAttr(stepId: string): string {
  const target = ONBOARDING_BUILDING_TARGET[stepId];
  return target ? ` data-onboarding-target="${escapeAttr(target)}"` : "";
}

const ONBOARDING_BUILDING_TARGET: Record<string, string> = {
  metalMine1: "metalMine",
  solarPlant1: "solarPlant",
  crystalMine1: "crystalMine",
  deutSynth1: "deutSynth",
  researchLab1: "researchLab",
  shipyardScout1: "shipyard",
  colonyFoundation: "metalMine",
};

function stepList(
  view: PlayerView,
  briefing: OnboardingView,
  busy: boolean,
  steps: OnboardingView["steps"],
): string {
  const nextId = highlightedStepId(view, briefing);
  return steps.map((step) => {
    const claim = !step.claimed && step.completed
      ? `<button type="button" data-onboarding-claim="${escapeAttr(step.id)}" data-testid="onboarding-claim-${escapeAttr(step.id)}" ${busy ? "disabled" : ""}>Claim reward</button>`
      : "";
    const status = step.claimed ? "Claimed" : step.completed ? "Ready to claim" : "Not yet";
    const doneHint = step.completed && !step.claimed
      ? `<span class="hint" data-testid="onboarding-claim-hint-${escapeAttr(step.id)}">Already done. Claim the reward.</span>`
      : "";
    const rule = STARTER_STEP_IDS.has(step.id) && step.completed
      ? ""
      : `<span class="hint">${escapeHtml(step.description)}</span>`;
    const energyHint = step.id === "deutSynth1" && !step.completed && extractorWouldDeficit(view)
      ? `<span class="hint" data-testid="onboarding-energy-hint">Energy will run short. Raise the Solar Array first.</span>`
      : "";
    return `<li class="onboarding-step${step.id === nextId ? " is-next" : ""}" data-testid="onboarding-step-${escapeAttr(step.id)}" data-completed="${step.completed ? "true" : "false"}" data-claimed="${step.claimed ? "true" : "false"}">
      <div class="onboarding-step-copy">
        <strong>${escapeHtml(step.title)}</strong>
        ${rule}
        ${doneHint}
        ${energyHint}
        <span class="hint">${escapeHtml(onboardingRewardText(step.reward))}</span>
      </div>
      <div class="onboarding-step-actions">
        <a href="${escapeAttr(hrefForPage(navForStep(step), { playerId: view.player.id, planetId: view.planet.id }))}" data-nav="${escapeAttr(navForStep(step))}" data-testid="onboarding-jump-${escapeAttr(step.id)}"${onboardingTargetAttr(step.id)}>Open</a>
        <span class="hint">${status}</span>
        ${claim}
      </div>
    </li>`;
  }).join("");
}

function progressText(briefing: OnboardingView): string {
  const ready = briefing.steps.filter((step) => step.completed && !step.claimed).length;
  const waiting = ready > 0 ? ` · ${fmt(ready)} ready to claim` : "";
  return `${fmt(briefing.completedCount)} / ${fmt(briefing.steps.length)} complete${waiting}`;
}

function nextGoalHtml(
  view: PlayerView,
  suggestion: NextGoalSuggestion | null | undefined,
): string {
  if (!suggestion) return "";
  const page = navPageFor(suggestion.targetNavPage);
  const href = hrefForPage(page, {
    playerId: view.player.id,
    planetId: view.planet.id,
  });
  return `<div class="next-goal" data-testid="next-goal" data-next-goal-id="${escapeAttr(suggestion.id)}">
    <p class="hint">Optional next step</p>
    <strong>${escapeHtml(suggestion.title)}</strong>
    <p class="hint" data-testid="next-goal-rationale">${escapeHtml(suggestion.rationale)}</p>
    <a href="${escapeAttr(href)}" data-nav="${escapeAttr(page)}" data-testid="next-goal-open"${onboardingTargetAttr(suggestion.id)}>Open</a>
  </div>`;
}

/**
 * Overview hint after the briefing is dismissed or finished.
 * Empty while the briefing itself is the lead.
 */
export function overviewNextGoalHtml(view: PlayerView): string {
  if (overviewBriefingOpen(view)) return "";
  return nextGoalHtml(view, view.onboarding?.suggestion);
}

/** Full checklist for Overview. Hidden once dismissed or fully claimed. */
export function onboardingPanelHtml(view: PlayerView, busy: boolean): string {
  const briefing = visible(view);
  if (!briefing) return "";
  return `<section class="panel onboarding-panel" data-testid="onboarding-panel">
    <h2>Commander briefing</h2>
    <p class="hint" data-testid="onboarding-progress">${progressText(briefing)}</p>
    <ul class="onboarding-steps">${stepList(view, briefing, busy, briefing.steps)}</ul>
    <button type="button" data-onboarding-dismiss="true" data-testid="onboarding-dismiss" ${busy ? "disabled" : ""}>Dismiss tutorial</button>
  </section>`;
}

/**
 * Goals page: claimable steps plus the next milestone, or a restore link
 * when the briefing was dismissed with rewards still unclaimed.
 */
function restoreHtml(busy: boolean, label: string): string {
  return `<p class="hint"><button type="button" data-onboarding-dismiss="false" data-testid="onboarding-restore" ${busy ? "disabled" : ""}>${escapeHtml(label)}</button></p>`;
}

export function onboardingGoalsHtml(view: PlayerView, busy: boolean): string {
  const briefing = view.onboarding;
  if (!briefing) return "";
  if (briefing.dismissed) {
    if (briefing.allClaimed && !briefing.suggestion) return "";
    const label = briefing.allClaimed ? "Show next step" : "Show tutorial";
    return restoreHtml(busy, label);
  }
  const suggestion = nextGoalHtml(view, briefing.suggestion);
  if (briefing.allClaimed) {
    if (!suggestion) return "";
    return `<section class="panel onboarding-panel" data-testid="next-goal-panel">
      ${suggestion}
      <button type="button" data-onboarding-dismiss="true" data-testid="onboarding-dismiss" ${busy ? "disabled" : ""}>Hide suggestion</button>
    </section>`;
  }
  const next = briefing.steps.find((step) => !step.completed);
  const shown = briefing.steps.filter(
    (step) => (step.completed && !step.claimed) || step.id === next?.id,
  );
  return `<section class="panel onboarding-panel" data-testid="onboarding-goals">
    <h2>Commander briefing</h2>
    <p class="hint" data-testid="onboarding-progress">${progressText(briefing)}</p>
    <ul class="onboarding-steps">${stepList(view, briefing, busy, shown)}</ul>
    ${suggestion}
  </section>`;
}
