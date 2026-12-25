import { RESEARCH } from "./catalog.js";
import {
  astrolabeResearchTimeMult,
  classBonuses,
  levelBonuses,
  researchUpgradeSeconds,
  spend,
} from "./formulas.js";
import type { PlayerState, ResearchId, UniverseState } from "./types.js";
import {
  activePlanet,
  bestLabLevel,
  linkedResearchLabLevel,
  linkedAiConclaveLevel,
} from "./world-bootstrap.js";
import { advanceUniverse } from "./world-arrival.js";
import type { ActionResult } from "./world-queues.js";
import { resolveActionPlanet } from "./world-queues.js";
import { playerBoosts } from "./world-boosts.js";
import { previewResearchUpgrade } from "./queue-block.js";
import {
  ensureQueueFrontStarted,
  newQueueItemId,
} from "./world-queue-normalize.js";
import { empireRelicResearchTimeFactor } from "./world-mini.js";

export function chargedResearchSeconds(
  universe: UniverseState,
  player: PlayerState,
  researchId: ResearchId,
  current: number,
  linkedLab: number,
  linkedConclave: number,
  now: number,
): number {
  const researchSpeed = playerBoosts(player, now).researchSpeed;
  const lb = levelBonuses(player.level ?? 1);
  const cls = classBonuses(player.playerClass?.classId);
  const astrolabe = astrolabeResearchTimeMult(universe, player.id);
  const relic = empireRelicResearchTimeFactor(universe, player.id);
  // Stack: base → lab → conclave → level → officers/skills → class → Astrolabe → Relic.
  return Math.max(
    1,
    Math.ceil(
      (researchUpgradeSeconds(researchId, current, linkedLab, linkedConclave) *
        lb.researchTime *
        cls.researchTime *
        astrolabe *
        relic) /
        universe.speed /
        Math.max(0.01, researchSpeed),
    ),
  );
}

export function queueResearch(
  universe: UniverseState,
  playerId: string,
  researchId: ResearchId,
  now = Date.now(),
  planetId?: string,
): ActionResult {
  const player = universe.players[playerId];
  if (!player) return { ok: false, error: "Unknown player." };
  const def = RESEARCH[researchId];
  if (!def) return { ok: false, error: "Unknown research." };
  if (planetId && !resolveActionPlanet(universe, player, planetId)) {
    return { ok: false, error: "You do not own that planet." };
  }

  advanceUniverse(universe, now);
  const lab = bestLabLevel(universe, player);
  const planet = planetId
    ? resolveActionPlanet(universe, player, planetId)
    : activePlanet(universe, player);
  if (!planet) {
    return { ok: false, error: planetId ? "You do not own that planet." : "Planet missing." };
  }
  const localLab = planet.buildings.researchLab ?? 0;
  const localConclave = planet.buildings.aiConclave ?? 0;
  const linkedLab = linkedResearchLabLevel(universe, player, planet);
  const linkedConclave = linkedAiConclaveLevel(universe, player, planet);

  const preview = previewResearchUpgrade(
    player,
    planet,
    researchId,
    lab,
    now,
    localLab,
    localConclave,
  );
  if (!preview.ok) return { ok: false, error: preview.error };
  const { current, cost } = preview;

  const seconds = chargedResearchSeconds(
    universe,
    player,
    researchId,
    current,
    linkedLab,
    linkedConclave,
    now,
  );

  planet.resources = spend(planet.resources, cost);
  const startNow = player.researchQueue.length === 0;
  player.researchQueue.push({
    id: newQueueItemId(now),
    kind: "research",
    researchId,
    targetLevel: current + 1,
    enqueuedAt: now,
    workSeconds: seconds,
    startedAt: startNow ? now : null,
    completesAt: startNow ? now + seconds * 1000 : now + seconds * 1000,
    paidCost: { ...cost },
    paidFromPlanetId: planet.id,
  });
  ensureQueueFrontStarted(player.researchQueue, now);
  universe.planets[planet.id] = planet;
  universe.players[player.id] = player;
  return { ok: true, planet };
}
