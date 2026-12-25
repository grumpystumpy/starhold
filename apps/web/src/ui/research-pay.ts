import type { PlayerView, Resources } from "@starhold/game";
import { session, schedulePaint } from "../session";
import { fmt, fmtCoords } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";

let anchorOpenId: string | null = null;

export function resetResearchPayFrom(): void {
  anchorOpenId = null;
  session.researchPayFromId = null;
}

export function syncResearchPayFrom(view: PlayerView): string {
  const openId = view.planet.id;
  if (anchorOpenId !== openId) {
    anchorOpenId = openId;
    session.researchPayFromId = openId;
  }
  const chosen = session.researchPayFromId;
  if (chosen && chosen !== openId && view.ownedPlanets.some((planet) => planet.id === chosen)) {
    return chosen;
  }
  session.researchPayFromId = openId;
  return openId;
}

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
  const id = syncResearchPayFrom(view);
  const network = view.player.research?.researchNetwork ?? 0;
  if (id === view.planet.id) {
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
  const owned = view.ownedPlanets.find((planet) => planet.id === id)!;
  const localLab = owned.researchLab ?? 0;
  const localConclave = owned.aiConclave ?? 0;
  return {
    id,
    name: owned.name,
    isOpen: false,
    resources: owned.resources,
    localLab,
    linkedLab: network < 1 ? localLab : networkLinkedLab(view),
    localConclave,
    linkedConclave: network < 1 ? localConclave : networkLinkedConclave(view),
  };
}

export function researchPaySelectHtml(view: PlayerView): string {
  const selected = syncResearchPayFrom(view);
  if (view.ownedPlanets.length <= 1) return "";
  const options = view.ownedPlanets
    .map((planet) => {
      const resources = planet.resources ?? { metal: 0, crystal: 0, deuterium: 0 };
      const label = `${planet.name} (${fmtCoords(planet.coords)}) · ${fmt(resources.metal)} / ${fmt(resources.crystal)} / ${fmt(resources.deuterium)}`;
      const selectedAttr = planet.id === selected ? " selected" : "";
      return `<option value="${escapeAttr(planet.id)}"${selectedAttr}>${escapeHtml(label)}</option>`;
    })
    .join("");
  return `<label class="research-pay">Pay from <select id="research-pay-from" data-testid="research-pay-from">${options}</select></label>`;
}

export function onResearchPayFromChange(target: EventTarget | null): void {
  if (typeof HTMLSelectElement === "undefined" || !(target instanceof HTMLSelectElement)) return;
  if (target.id !== "research-pay-from") return;
  session.researchPayFromId = target.value;
  schedulePaint();
}
