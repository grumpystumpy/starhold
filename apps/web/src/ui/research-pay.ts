import type { PlayerView, Resources } from "@starhold/game";

export interface ResearchPayer {
  id: string;
  name: string;
  isOpen: boolean;
  resources: Resources;
  localLab: number;
  linkedLab: number;
  localConclave: number;
  linkedConclave: number;
}

function networkLinkedLab(view: PlayerView): number {
  const networkLevel = view.player.research?.researchNetwork ?? 0;
  const localLab = view.planet.buildings.researchLab ?? 0;
  const labs = view.ownedPlanets
    .filter((owned) => !owned.isMoon)
    .map((owned) => owned.researchLab ?? 0);
  if (!view.ownedPlanets.some((owned) => owned.id === view.planet.id)) {
    labs.push(localLab);
  }
  return labs
    .sort((a, b) => b - a)
    .slice(0, networkLevel + 1)
    .reduce((total, level) => total + level, 0);
}

function networkLinkedConclave(view: PlayerView): number {
  const networkLevel = view.player.research?.researchNetwork ?? 0;
  const localConclave = view.planet.buildings.aiConclave ?? 0;
  const levels = view.ownedPlanets
    .filter((owned) => !owned.isMoon)
    .map((owned) => owned.aiConclave ?? 0);
  if (!view.ownedPlanets.some((owned) => owned.id === view.planet.id)) {
    levels.push(localConclave);
  }
  return levels
    .sort((a, b) => b - a)
    .slice(0, networkLevel + 1)
    .reduce((total, level) => total + level, 0);
}

export function researchPayer(view: PlayerView): ResearchPayer {
  const id = view.planet.id;
  const network = view.player.research?.researchNetwork ?? 0;
  const localLab = view.planet.buildings.researchLab ?? 0;
  const localConclave = view.planet.buildings.aiConclave ?? 0;
  return {
    id,
    name: view.planet.name || "open world",
    isOpen: true,
    resources: view.planet.resources,
    localLab,
    linkedLab: network < 1 ? localLab : networkLinkedLab(view),
    localConclave,
    linkedConclave: network < 1 ? localConclave : networkLinkedConclave(view),
  };
}
