import {
  BUILDINGS,
  DEFENSE_ORDER,
  DEFENSES,
  MAP_GALAXIES,
  MAP_SLOTS,
  MAP_SYSTEMS,
  MINI_BUILDING_ORDER,
  MINI_FORTRESS_RELOCATE_ACCURACY,
  MINI_FORTRESS_RELOCATE_GALAXY_RANGE,
  MOON_BUILDING_ORDER,
  PLANET_NAME_MAX_LEN,
  SHIP_ORDER,
  SHIPS,
  WEAKEST_FIRST_DEFENSES,
  WEAKEST_FIRST_SHIPS,
  allianceClassBonuses,
  classBonuses,
  HIGHSCORE_RANK_HISTORY_DAYS,
  levelBonuses,
  shipClassAllowed,
  COLONY_RELOCATE_COOLDOWN_MS,
  COLONY_RELOCATE_DEUT,
  fortressRelocateDeutCost,
  fortressRelocateLandingWindow,
  type BuildingId,
  type CategoryHighscores,
  type DefenseId,
  type HighscoreRankPoint,
  type HighscoreCategoryId,
  type HighscoreEntry,
  type PlayerView,
  type ShipId,
  emptyCategoryHighscores,
} from "@starhold/game";

export { WEAKEST_FIRST_DEFENSES, WEAKEST_FIRST_SHIPS };
import { SHIP_ART, UI_ART } from "./assets";
import { iconFrame } from "./icon-frame";
import { fmt, fmtCompact, fmtCoords, fmtCoordsLink, fmtEta, fmtExact } from "./format";
import { livingPlanetHtml, livingPlanetState, orbitalDebrisFor, planetDiscHtml } from "./planet-disc";
import type { NavPage } from "./nav";
import { classPanelHtml } from "./render-class";
import {
  buildingRow,
  defenseRow,
  researchRow,
  shipRow,
} from "./render-chrome";
import { escapeAttr, escapeHtml } from "./render-escape";
import { horizonBiome, RESEARCH_GROUPS } from "./item-catalog";
import { empireTableHtml } from "./empire-table";
import { logisticsPanelHtml } from "./logistics-panel";
import { commanderNameButton } from "./commander-dossier";
import {
  fleetComposer,
  galaxyPanel,
  hostileInboundHtml,
  sensorContactsHtml,
  type FleetDraft,
} from "./render-fleets";
import type { AlliancePageExtras } from "./render-alliances";
import { lazyHtml } from "./lazy-slots";
import { recommendedNext, recommendedNextRepeats } from "./render-helpers";
import { goalsPageHtml } from "./render-goals";
import { midgameBriefingHtml } from "./render-midgame";
import { awayRecapHtml } from "./render-away-recap";
import { onboardingPanelHtml, overviewBriefingOpen, overviewNextGoalHtml } from "./render-onboarding";
import { dailyClaimButtonHtml } from "./render-shell";
import { messagesPageHtml } from "./render-messages";
import {
  buildQueueHtml,
  defenseQueueHtml,
  overviewQueuesHtml,
  researchQueueHtml,
  shipQueueHtml,
} from "./render-queues";
import { hrefForPage } from "./router";
import { infoTooltip } from "./render-tooltips";
import { researchTreeMapHtml } from "./render-research-tree";
import { researchPaySelectHtml } from "./research-pay";
import { loadResearchView } from "../research-view";
import { browserFavoriteStorage } from "../galaxy-favorites";

const LOADING_SIMULATOR = `<section class="panel" data-testid="combat-sim-loading" aria-busy="true"><p>Loading simulator…</p></section>`;
const LOADING_SEASONS = `<section class="panel" data-testid="seasons-loading" aria-busy="true"><p>Loading seasons…</p></section>`;
const LOADING_ALLIANCES = `<section class="panel" data-testid="alliances-loading" aria-busy="true"><p>Loading alliances…</p></section>`;
const LOADING_SHOP = `<section class="panel" data-testid="shop-loading" aria-busy="true"><p>Loading shop…</p></section>`;

const RESOURCE_BUILDINGS: BuildingId[] = [
  "metalMine",
  "crystalMine",
  "deutSynth",
  "solarPlant",
  "metalStorage",
  "crystalStorage",
  "deutTank",
];

const FACILITY_BUILDINGS_PLANET: BuildingId[] = [
  "shipyard",
  "researchLab",
  "rigFoundry",
  "mantleLoom",
  "chronoLathe",
  "salvageYard",
  "aiConclave",
];
const FACILITY_BUILDINGS_MOON: BuildingId[] = MOON_BUILDING_ORDER.filter(
  (id) => !RESOURCE_BUILDINGS.includes(id),
);
const MINI_RESOURCE_BUILDINGS: BuildingId[] = [
  "metalMine",
  "crystalMine",
  "deutSynth",
  "solarPlant",
  "metalStorage",
  "crystalStorage",
  "deutTank",
];
const MINI_FACILITY_BUILDINGS: BuildingId[] = MINI_BUILDING_ORDER.filter(
  (id) => !MINI_RESOURCE_BUILDINGS.includes(id),
);

function overviewFollowupHints(view: PlayerView): string {
  if (overviewBriefingOpen(view)) return "";
  const suggestion = view.onboarding?.suggestion ?? null;
  const text = recommendedNext(view);
  const recommended = suggestion && recommendedNextRepeats(suggestion, text)
    ? ""
    : `<p class="hint" data-testid="recommended-next">${escapeHtml(text)}</p>`;
  return `${overviewNextGoalHtml(view)}${recommended}`;
}

function overviewPage(view: PlayerView, busy: boolean): string {
  const { planet, economy } = view;
  const pm = economy.positionMult;
  const loomBonus = economy.fields.mantleLoomBonus ?? 0;
  const tempK = economy.temperatureK ?? 0;
  const helio = economy.energy.helioBuoy ?? 0;
  const solarTemp = economy.energy.solarTempFactor ?? 1;
  const title = view.player.cosmetics?.activeTitle?.trim() ?? "";
  const skin = view.player.cosmetics?.activePlanetSkinId ?? "";
  const nameSuffix = planet.flags?.mini
    ? " · Mini"
    : planet.kind === "moon"
      ? " · Moon"
      : "";
  const readyDailyMissions = (view.goals ?? []).filter(
    (g) => g.cadence === "daily" && !g.claimed && g.progress >= g.target,
  ).length;
  const readyWeeklyMissions = (view.goals ?? []).filter(
    (g) => g.cadence === "weekly" && !g.claimed && g.progress >= g.target,
  ).length;
  const goalsHref = hrefForPage("goals", {
    playerId: view.player.id,
    planetId: view.planet.id,
  });
  const horizonArt =
    planet.kind === "moon"
      ? view.planetArt.artThumbUrl || view.planetArt.artUrl
      : view.planetArt.artUrl || view.planetArt.artThumbUrl;
  const biome = horizonBiome(tempK);
  const briefingOpen = overviewBriefingOpen(view);
  const briefingBlock = `
      ${onboardingPanelHtml(view, busy)}
      ${briefingOpen ? dailyClaimButtonHtml(view, busy) : ""}
      ${midgameBriefingHtml(view, busy)}
      <div class="overview-missions">
      <p class="hint" data-testid="overview-daily-missions-ready">
        Daily missions ready to claim: <a href="${escapeAttr(goalsHref)}" data-nav="goals" data-testid="overview-goals-link"><strong>${fmt(readyDailyMissions)}</strong></a>
      </p>
      <p class="hint" data-testid="overview-weekly-missions-ready">
        Weekly missions ready to claim: <a href="${escapeAttr(goalsHref)}" data-nav="goals" data-testid="overview-weekly-goals-link"><strong>${fmt(readyWeeklyMissions)}</strong></a>
      </p>
      </div>`;
  const briefingAfterPlanet = briefingOpen
    ? briefingBlock
    : `<details class="overview-briefing-fold" data-testid="overview-briefing-fold">
      <summary>Briefing and missions</summary>
      ${briefingBlock}
    </details>`;
  return `
    <section class="panel" data-testid="overview-panel">
      <h2>Overview</h2>
      <div class="planet-horizon" data-testid="planet-horizon" style="background-image:url('${escapeAttr(horizonArt)}')">
      <div class="planet-horizon-glass" data-testid="planet-horizon-glass">
      <div class="overview-hero">
        <div class="planet-frame" data-testid="planet-skin-frame" data-planet-skin="${escapeAttr(skin)}">
          ${livingPlanetHtml(
            planetDiscHtml({
              src:
                planet.kind === "moon"
                  ? view.planetArt.artThumbUrl
                  : view.planetArt.artUrl,
              artId: view.planetArt.artId,
              size: planet.kind === "moon" ? 96 : 168,
              className:
                planet.kind === "moon"
                  ? "planet-disc-hero planet-disc-hero-moon"
                  : "planet-disc-hero",
              testId: "overview-planet-art",
              lazy: false,
            }),
            livingPlanetState({
              buildings: planet.buildings,
              energyProduced: economy.energy.produced,
              energyUsed: economy.energy.used,
              buildQueue: planet.buildQueue?.length ?? 0,
              shipQueue: planet.shipQueue?.length ?? 0,
              defenseQueue: planet.defenseQueue?.length ?? 0,
              researchQueue: view.player.researchQueue?.length ?? 0,
              moonId: planet.moonId,
              debris: orbitalDebrisFor(view),
            }),
            planet.kind === "moon" ? 96 : 168,
          )}
        </div>
        <div>
          <p class="overview-commander" data-testid="commander-name">${escapeHtml(view.player.name)}</p>
          <p class="active-title" data-testid="active-title"${title ? "" : " hidden"}>${escapeHtml(title)}</p>
          <div class="overview-name-row">
            <p class="overview-name" data-testid="overview-planet-name">${escapeHtml(planet.name)}${nameSuffix}</p>
            ${planetRenamePencilHtml()}
          </div>
          ${planetRenameHtml(planet.name, busy)}
          ${abandonColonyHtml(view, busy)}
          ${colonyRelocateHtml(view, busy)}
          <p class="coords">${fmtCoordsLink(planet.coords)}</p>
          <p class="hint" data-testid="planet-fields">Fields ${fmt(economy.fields.used)} / ${fmt(economy.fields.cap)} · ${fmt(economy.fields.remaining)} free${loomBonus > 0 ? ` · Land Reclamation +${fmt(loomBonus)}` : ""}</p>
          <p class="hint" data-testid="planet-diameter">Diameter ${fmt(economy.fields.cap)} fields</p>
          <p class="hint" data-testid="planet-temperature">Temp ${fmt(tempK)} K · <span data-testid="planet-biome">${escapeHtml(biome)}</span> · solar ×${solarTemp.toFixed(2)}${helio > 0 ? ` · Solar Relay Satellite +${fmt(helio)}` : ""}</p>
        </div>
      </div>
      </div>
      </div>
      ${awayRecapHtml(view)}
      ${briefingAfterPlanet}
      ${empireTableHtml(view, busy)}
      <p class="hint" data-testid="position-mult" title="Position production multipliers for this slot">
        Position × metal ${pm.metal.toFixed(2)} · crystal ${pm.crystal.toFixed(2)} · deut ${pm.deuterium.toFixed(2)} · energy ${pm.energy.toFixed(2)}
        ${infoTooltip({
          title: "Position multipliers",
          lines: [
            "Each orbital slot has its own temperature.",
            "Hotter slots raise solar energy and metal. Colder slots raise deuterium. Crystal sits between them.",
            "The line above is this colony's live multiplier.",
          ],
          testId: "position-mult-tip",
        }).html}
      </p>
      <h3 class="subhead">Build queues</h3>
      ${overviewQueuesHtml(view)}
      ${overviewFollowupHints(view)}
    </section>
    ${classPanelHtml(view, busy)}`;
}

function planetRenamePencilHtml(): string {
  return `<button type="button" class="planet-rename-pencil" data-testid="planet-rename-pencil" aria-label="Rename colony" aria-expanded="false" aria-controls="planet-rename-form"><svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm2.92 2.83H5v-.92l9.06-9.06.92.92-9.06 9.06zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>`;
}

function planetRenameHtml(name: string, busy: boolean): string {
  const disabled = busy ? "disabled" : "";
  return `<details class="planet-rename-details" data-testid="planet-rename-details">
      <summary class="planet-rename-summary" tabindex="-1" aria-hidden="true">Rename colony</summary>
      <form class="planet-rename" id="planet-rename-form" data-testid="planet-rename-form">
        <label for="planet-rename-input">Rename colony</label>
        <div class="planet-rename-row">
          <input id="planet-rename-input" name="planetName" type="text" maxlength="${PLANET_NAME_MAX_LEN}" minlength="2" value="${escapeAttr(name)}" data-testid="planet-rename-input" ${disabled} />
          <button type="submit" data-testid="planet-rename-btn" ${disabled}>Rename</button>
        </div>
        <p class="hint">${PLANET_NAME_MAX_LEN} chars max · letters, numbers, spaces</p>
      </form>
    </details>`;
}

function colonyRelocateHtml(view: PlayerView, busy: boolean): string {
  const { planet, player, now } = view;
  if (planet.kind === "moon" || planet.flags?.mini) return "";
  if (!player.homePlanetId || planet.id === player.homePlanetId) return "";
  const readyAt = planet.colonyRelocateReadyAt ?? 0;
  const cooling = readyAt > now;
  const wait = cooling ? Math.ceil((readyAt - now) / 1000) : 0;
  const disabled = busy || cooling ? "disabled" : "";
  const deut = Math.floor(planet.resources?.deuterium ?? 0);
  const short = deut < COLONY_RELOCATE_DEUT;
  return `
    <form id="colony-relocate-form" class="inline-form colony-relocate" data-testid="colony-relocate">
      <p class="hint" data-testid="colony-relocate-cost">Move this colony and its moon to an empty slot for ${fmtExact(COLONY_RELOCATE_DEUT)} deuterium. Cooldown ${fmtExact(COLONY_RELOCATE_COOLDOWN_MS / 3_600_000)}h. Stock ${fmtExact(deut)} deuterium.</p>
      ${cooling ? `<p class="hint" data-testid="colony-relocate-cooldown">Colony relocation is on cooldown for ${fmtEta(wait)}.</p>` : ""}
      ${short && !cooling ? `<p class="hint" data-testid="colony-relocate-short">Need ${fmtExact(COLONY_RELOCATE_DEUT)} deuterium on the colony.</p>` : ""}
      <label>Galaxy <input id="colony-relocate-galaxy" name="galaxy" type="number" min="1" max="${MAP_GALAXIES}" value="${planet.coords.galaxy}" ${disabled} /></label>
      <label>System <input id="colony-relocate-system" name="system" type="number" min="1" max="${MAP_SYSTEMS}" value="${planet.coords.system}" ${disabled} /></label>
      <label>Slot <input id="colony-relocate-slot" name="slot" type="number" min="1" max="${MAP_SLOTS}" value="${planet.coords.slot}" ${disabled} /></label>
      <button type="submit" data-testid="colony-relocate-submit" ${disabled || short ? "disabled" : ""}>Relocate</button>
    </form>`;
}

function abandonColonyHtml(view: PlayerView, busy: boolean): string {
  const { planet, player } = view;
  if (planet.kind === "moon") return "";
  if (!player.homePlanetId || planet.id === player.homePlanetId) return "";
  const name = escapeHtml(planet.name);
  const disabled = busy ? "disabled" : "";
  return `
    <div class="planet-abandon" data-testid="abandon-colony">
      <button type="button" data-abandon-colony="open" data-testid="abandon-colony-open" ${disabled}>Abandon colony</button>
      <dialog class="abandon-colony-dialog" data-testid="abandon-colony-dialog" aria-labelledby="abandon-colony-title">
        <h3 id="abandon-colony-title">Abandon ${name}?</h3>
        <p data-testid="abandon-colony-warning">Buildings, docked ships, defenses, resources, and any moon are lost.</p>
        <form id="abandon-colony-form" data-testid="abandon-colony-form">
          <button type="submit" data-testid="abandon-colony-confirm" ${disabled}>Abandon ${name}</button>
          <button type="button" data-abandon-colony="cancel" data-testid="abandon-colony-cancel">Cancel</button>
        </form>
      </dialog>
    </div>`;
}

function buildingsPage(view: PlayerView, busy: boolean): string {
  const { planet, universe, now } = view;
  const buildMods = viewClassMods(view).building;
  const isMini = Boolean(planet.flags?.mini);
  const resourceIds = isMini
    ? MINI_RESOURCE_BUILDINGS
    : planet.kind === "moon"
      ? RESOURCE_BUILDINGS.filter((id) =>
          MOON_BUILDING_ORDER.includes(id),
        )
      : RESOURCE_BUILDINGS;
  const facilityIds = isMini
    ? MINI_FACILITY_BUILDINGS
    : planet.kind === "moon"
      ? FACILITY_BUILDINGS_MOON
      : FACILITY_BUILDINGS_PLANET;
  return `
    <section class="panel" data-testid="buildings-panel">
      <h2>Buildings</h2>
      ${resourceEnergySettingsHtml(view)}
      <p class="hint" data-testid="planet-fields">Fields ${fmt(view.economy.fields.used)} / ${fmt(view.economy.fields.cap)} · ${fmt(view.economy.fields.remaining)} free</p>
      ${
        isMini
          ? `<p class="hint" data-testid="mini-planet-hint">Mini planet — rich mines + specials${
              planet.flags?.miniKind && planet.flags.miniKind !== "standard"
                ? ` · ${planet.flags.miniKind}`
                : ""
            }.</p>`
          : ""
      }
      <h3 class="subhead">Extraction &amp; storage</h3>
      <div class="item-grid" data-testid="building-tile-grid">
      ${resourceIds.map((id) => buildingRow(id, planet, view.player, universe.speed, now, busy, buildMods, view.economy.energy, view.economy, view)).join("")}
      </div>
      <h3 class="subhead">${isMini ? "Structures &amp; anomaly specials" : "Structures"}</h3>
      <div class="item-grid" data-testid="facility-tile-grid">
      ${facilityIds.map((id) => buildingRow(id, planet, view.player, universe.speed, now, busy, buildMods, view.economy.energy, view.economy, view)).join("")}
      </div>
      ${
        buildQueueHtml(planet, now) ||
        (isMini
          ? `<p class="hint">Minis allow normal buildings plus Rift Siphon, Data Archive, Anomaly Lab, and Fleet Command Post (+1 fleet slot and +1 expedition slot per owned mini with a beacon).</p>`
          : planet.kind === "moon"
          ? `<p class="hint">Moons have no mines — expand crater structures on the moon.</p>`
          : `<p class="hint" data-testid="buildings-queue-hint">One construction runs at a time; another can wait in the queue.</p>`)
      }
      ${fortressRelocatePanel(view, busy)}
    </section>`;
}

function resourceEnergySettingsHtml(view: PlayerView): string {
  const economy = view.economy;
  const productionPerHour = economy?.productionPerHour;
  const storage = economy?.storage;
  const energy = economy?.energy;
  if (
    !productionPerHour ||
    !storage ||
    !energy ||
    typeof energy.produced !== "number" ||
    typeof energy.used !== "number"
  ) {
    return "";
  }
  const deficit = energy.used > energy.produced;
  return `<section id="resource-energy-settings" class="resource-energy-settings" data-testid="resource-energy-settings">
    <h3 class="subhead">Resource and energy</h3>
    <ul class="resource-energy-figures">
      <li data-testid="resource-energy-metal">Metal ${fmt(productionPerHour.metal)}/h · vault ${fmt(storage.metal)}</li>
      <li data-testid="resource-energy-crystal">Crystal ${fmt(productionPerHour.crystal)}/h · vault ${fmt(storage.crystal)}</li>
      <li data-testid="resource-energy-deuterium">Deuterium ${fmt(productionPerHour.deuterium)}/h · vault ${fmt(storage.deuterium)}</li>
      <li data-testid="resource-energy-power">Energy ${fmt(energy.produced)} produced · ${fmt(energy.used)} used${deficit ? " · deficit" : ""}</li>
    </ul>
    <p class="hint">Raise mines, vaults, and the Solar Array on this page. These figures come from the colony already loaded.</p>
  </section>`;
}

function fortressRelocatePanel(view: PlayerView, busy: boolean): string {
  const { planet } = view;
  if (planet.flags?.miniKind !== "fortress") return "";
  const aimG = planet.coords.galaxy;
  const aimS = planet.coords.system;
  const window = fortressRelocateLandingWindow(aimG, aimS);
  const cost = fortressRelocateDeutCost(planet.coords, aimG, aimS);
  const gMin = Math.max(1, planet.coords.galaxy - MINI_FORTRESS_RELOCATE_GALAXY_RANGE);
  const gMax = Math.min(
    MAP_GALAXIES,
    planet.coords.galaxy + MINI_FORTRESS_RELOCATE_GALAXY_RANGE,
  );
  return `
    <h3 class="subhead">Fortress jump</h3>
    <p class="hint" data-testid="fortress-landing-window">
      Aim a system in galaxy ${gMin}–${gMax}. Landing window for current aim:
      <strong>${window.galaxy}:${window.systemMin}–${window.galaxy}:${window.systemMax}</strong>
      (±${MINI_FORTRESS_RELOCATE_ACCURACY} systems). Free mini slot on landing. Est. cost at current aim: ${fmt(cost)} deut.
    </p>
    <form id="fortress-relocate-form" class="inline-form" data-testid="fortress-relocate-form">
      <label>Galaxy <input id="fortress-aim-galaxy" name="galaxy" type="number" min="${gMin}" max="${gMax}" value="${aimG}" ${busy ? "disabled" : ""} /></label>
      <label>System <input id="fortress-aim-system" name="system" type="number" min="1" max="${MAP_SYSTEMS}" value="${aimS}" ${busy ? "disabled" : ""} /></label>
      <button type="submit" ${busy ? "disabled" : ""}>Jump</button>
    </form>
  `;
}

function researchViewToggleHtml(mode: "list" | "tree"): string {
  return `<div class="research-view-toggle" data-testid="research-view-toggle" role="group" aria-label="Research view">
      <button type="button" data-research-view="list" data-testid="research-view-list" aria-pressed="${mode === "list" ? "true" : "false"}">List</button>
      <button type="button" data-research-view="tree" data-testid="research-view-tree" aria-pressed="${mode === "tree" ? "true" : "false"}">Tree</button>
    </div>`;
}

function researchPage(view: PlayerView, busy: boolean): string {
  const { player, now } = view;
  const mode = loadResearchView(browserFavoriteStorage());
  const listHtml = RESEARCH_GROUPS.map(
    (group) => `
      <section class="research-group" data-testid="research-group-${group.id}">
        <h3 class="subhead">${escapeHtml(group.label)}</h3>
        <div class="item-grid" data-testid="research-tile-grid-${group.id}">
          ${group.ids.map((id) => researchRow(id, view, busy)).join("")}
        </div>
      </section>`,
  ).join("");
  return `
    <section class="panel" data-testid="research-panel"${mode === "list" ? ' id="research-tree"' : ""}>
      <h2>Research</h2>
      ${researchPaySelectHtml(view)}
      ${researchViewToggleHtml(mode)}
      ${mode === "tree" ? researchTreeMapHtml(view, busy) : listHtml}
      ${
        researchQueueHtml(player, now) ||
        ((view.planet.buildings.researchLab ?? 0) < 1 &&
        view.ownedPlanets.every((p) => (p.researchLab ?? 0) < 1)
          ? `<p class="hint">Build a Research Lab first. One empire-wide project at a time.</p>`
          : `<p class="hint">One empire-wide project at a time.</p>`)
      }
    </section>`;
}

function timedBuffMult(view: PlayerView, category: string): number {
  let mult = 1;
  for (const buff of view.activeItemBuffs ?? []) {
    if (buff.category !== category || buff.remainingMs <= 0) continue;
    const bonus = Number.isFinite(buff.bonus) ? buff.bonus : 0;
    mult *= 1 + bonus / 100;
  }
  return mult > 0 ? mult : 1;
}

function viewClassMods(view: PlayerView) {
  const lb = levelBonuses(view.player.level ?? 1);
  const cls = classBonuses(view.player.playerClass?.classId);
  const ally = allianceClassBonuses(view.alliance?.allianceClass ?? null);
  return {
    building: {
      costMult: ally.buildingCost,
      timeMult: cls.buildingBuildTime * ally.buildingTime,
      fieldMods: {
        homePlanetId: view.player.homePlanetId,
        colonyFields: cls.colonyFields,
        colonyFieldMult: ally.colonyFieldMult,
      },
    },
    shipCostMult: ally.shipCost,
    shipTimeMult:
      (lb.shipBuild * cls.shipBuildTime * ally.shipTime) /
      timedBuffMult(view, "buff_shipyard"),
    defenseTimeMult: lb.shipBuild * cls.defenseBuildTime,
  };
}

function shipyardClassHint(view: PlayerView): string {
  if ((view.player.playerClass?.classId ?? null) != null) return "";
  const href = hrefForPage("overview", {
    playerId: view.player.id,
    planetId: view.planet.id,
  });
  return `<a class="coord-link" href="${escapeAttr(href)}" data-testid="shipyard-need-class" data-nav="overview" style="display:inline-flex;align-items:center;min-height:44px">Choose a class on Overview to unlock class-exclusive hulls.</a>`;
}

export function shipyardPage(view: PlayerView, busy: boolean): string {
  const { planet, now } = view;
  const classId = view.player.playerClass?.classId ?? null;
  const buildable = WEAKEST_FIRST_SHIPS.filter((id) =>
    shipClassAllowed(id, classId),
  );
  const hangarEmpty = SHIP_ORDER.every((id) => (planet.ships[id] ?? 0) <= 0);
  const mods = viewClassMods(view);
  return `
    <section class="panel" data-testid="hull-bay-panel">
      <h2>Shipyard</h2>
      ${shipyardClassHint(view)}
      <div class="item-grid" data-testid="ship-tile-grid">
      ${buildable.map((id) => shipRow(id, planet, busy, mods.shipCostMult, mods.shipTimeMult, view.universe.speed, view.player.research, { productionPerHour: view.economy?.productionPerHour, storage: view.economy?.storage, now }, view)).join("")}
      </div>
      ${
        shipQueueHtml(planet, now) ||
        `<p class="hint">Raise the Shipyard facility to unlock hulls.</p>`
      }
    </section>
    <section class="panel" data-testid="hangar-panel">
      <h2>Hangar</h2>
      ${
        hangarEmpty
          ? `<div class="empty-hangar" data-testid="hangar-empty"><img src="${UI_ART.emptyHangar}" alt="Empty hangar" width="128" height="96" /><p class="hint">No hulls docked — build above.</p></div>`
          : `<ul class="roster" data-testid="hangar">
        ${WEAKEST_FIRST_SHIPS.map((id) => {
          const def = SHIPS[id];
          const count = planet.ships[id] ?? 0;
          const tip = infoTooltip({
            title: def.name,
            lines: [
              def.description,
              `In hangar ${fmt(count)} · cargo ${fmt(def.cargo)} · atk ${fmt(def.attack)} · Shield ${fmt(def.shield)} · Armor ${fmt(def.armor)} · Hull ${fmt(def.hull)}`,
            ],
            testId: `hangar-tip-${id}`,
          });
          return `<li data-testid="hangar-${id}"><span class="row-with-thumb">${iconFrame("ship", `<img class="thumb" src="${SHIP_ART[id]}" alt="${escapeAttr(def.name)}" width="36" height="36" />`, "xs")}${escapeHtml(def.name)} ${tip.html}</span><span data-testid="hangar-count-${id}">${fmt(count)}</span></li>`;
        }).join("")}
      </ul>`
      }
    </section>`;
}

export function defensesPage(view: PlayerView, busy: boolean): string {
  const { planet, now } = view;
  const mods = viewClassMods(view);
  return `
    <section class="panel" data-testid="defenses-panel">
      <h2>Defenses</h2>
      <div class="item-grid" data-testid="defense-tile-grid">
      ${WEAKEST_FIRST_DEFENSES.map((id) => defenseRow(id, planet, busy, mods.defenseTimeMult, view.universe.speed, { productionPerHour: view.economy?.productionPerHour, storage: view.economy?.storage, now }, view)).join("")}
      </div>
      ${
        defenseQueueHtml(planet, now) ||
        `<p class="hint">Static guns fight with your hangar on raids.</p>`
      }
    </section>`;
}

function fleetPage(
  view: PlayerView,
  busy: boolean,
  fleetDraft: FleetDraft | null,
): string {
  const mailHref = hrefForPage("messages", {
    playerId: view.player.id,
    planetId: view.planet.id,
  });
  const mailCount =
    (view.reports?.length ?? 0) +
    (view.spyReports?.length ?? 0) +
    (view.expeditionReports?.length ?? 0) +
    (view.player.eventLog?.length ?? 0);
  return `
    <section class="panel" id="fleet-movement" data-testid="fleets-panel">
      <h2>Fleet movement</h2>
      ${fleetComposer(view, busy, fleetDraft)}
      ${hostileInboundHtml(view.hostileInbound ?? [], view.roster, view.now)}
      ${sensorContactsHtml(view.sensorContacts ?? [], view.roster, view.now)}
      <p class="hint" data-testid="fleet-messages-link">Reports and alerts (${fmt(mailCount)}) live in <a href="${escapeAttr(mailHref)}" data-nav="messages" data-testid="fleet-open-messages">Messages</a>.</p>
    </section>
    ${logisticsPanelHtml(view, busy)}`;
}

export type HighscoreTab =
  | "players"
  | "alliances"
  | "buildings"
  | "fleet"
  | "research"
  | "defense";

const HIGHSCORE_TABS: ReadonlyArray<{ id: HighscoreTab; label: string }> = [
  { id: "players", label: "Commanders" },
  { id: "alliances", label: "Alliances" },
  { id: "buildings", label: "Buildings" },
  { id: "fleet", label: "Fleet" },
  { id: "research", label: "Research" },
  { id: "defense", label: "Defense" },
];

let highscoreTab: HighscoreTab = "players";
let categoryBoardState: CategoryHighscores = emptyCategoryHighscores();

export function setHighscoreTab(tab: HighscoreTab): void {
  highscoreTab = tab;
}

const SPARK_W = 56;
const SPARK_H = 16;

function rankSparkline(playerId: string, history: HighscoreRankPoint[] | undefined): string {
  if (!Array.isArray(history) || history.length === 0) return "";
  const points: HighscoreRankPoint[] = [];
  for (const point of history) {
    if (!point || typeof point.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(point.day)) continue;
    if (!Number.isInteger(point.rank) || point.rank < 1) continue;
    points.push({ day: point.day, rank: point.rank });
  }
  const shown = points.slice(-HIGHSCORE_RANK_HISTORY_DAYS);
  if (!shown.length) return "";
  const ranks = shown.map((point) => point.rank);
  const min = Math.min(...ranks);
  const max = Math.max(...ranks);
  const span = max - min;
  const coords = shown.map((point, index) => {
    const x = shown.length === 1
      ? SPARK_W / 2
      : (index / (shown.length - 1)) * (SPARK_W - 2) + 1;
    const y = span === 0 ? SPARK_H / 2 : ((point.rank - min) / span) * (SPARK_H - 4) + 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const label = `Rank over ${shown.length} UTC days, oldest first: ${shown
    .map((point) => `${point.day} rank ${point.rank}`)
    .join(", ")}`;
  const mark = shown.length === 1
    ? `<circle cx="${SPARK_W / 2}" cy="${SPARK_H / 2}" r="2" fill="currentColor" />`
    : `<polyline points="${coords.join(" ")}" />`;
  return `<svg class="hs-spark" data-testid="highscore-sparkline" data-player-id="${escapeAttr(playerId)}" data-days="${escapeAttr(shown.map((point) => point.day).join(","))}" viewBox="0 0 ${SPARK_W} ${SPARK_H}" width="${SPARK_W}" height="${SPARK_H}" role="img" aria-label="${escapeAttr(label)}">${mark}</svg>`;
}

export function isHighscoreTab(value: string | null): value is HighscoreTab {
  return HIGHSCORE_TABS.some((tab) => tab.id === value);
}

export function setCategoryBoards(next: CategoryHighscores): void {
  categoryBoardState = next;
}

export function resetCategoryBoards(): void {
  categoryBoardState = emptyCategoryHighscores();
}

export function categoryBoardsEmpty(): boolean {
  return (
    categoryBoardState.buildings.length === 0 &&
    categoryBoardState.fleet.length === 0 &&
    categoryBoardState.research.length === 0 &&
    categoryBoardState.defense.length === 0
  );
}

function categoryHint(id: HighscoreCategoryId): string {
  switch (id) {
    case "buildings":
      return "Ranked by building upgrade cost across each commander's planets. Rebuilt with the highscore cache, not on each page load.";
    case "fleet":
      return "Ranked by docked ships plus fleets in flight. Rebuilt with the highscore cache, not on each page load.";
    case "research":
      return "Ranked by research, counted once per commander. Rebuilt with the highscore cache, not on each page load.";
    case "defense":
      return "Ranked by defense stock across each commander's planets. Rebuilt with the highscore cache, not on each page load.";
    default: {
      const exhaustive: never = id;
      return exhaustive;
    }
  }
}

function categoryLine(id: HighscoreCategoryId, row: HighscoreEntry, selfId: string): string {
  return `<li data-testid="highscore-${id}-${row.rank}" data-player-id="${escapeAttr(row.playerId)}" data-home-planet="${escapeAttr(row.homePlanetId)}"><span class="row-with-thumb"><span class="hs-rank">#${fmt(row.rank)}</span>${planetDiscHtml({ src: row.artThumbUrl, artId: row.artId, size: 32 })}${row.allianceTag ? `[${escapeHtml(row.allianceTag)}] ` : ""}${escapeHtml(row.name)}${row.playerId === selfId ? " (you)" : ""}</span><span>Home ${escapeHtml(row.planetName || "world")} · ${fmtCoordsLink(row.coords)} · <span class="compact-exact" title="${fmtExact(row.points)}" tabindex="0">${fmtCompact(row.points)}</span> pts</span></li>`;
}

function highscoreList(view: PlayerView): string {
  const tab = highscoreTab;
  switch (tab) {
    case "players": {
      const playerRows = (view.highscores ?? [])
        .map(
          (h) =>
            `<li data-testid="highscore-${h.rank}" data-player-id="${escapeAttr(h.playerId)}" data-home-planet="${escapeAttr(h.homePlanetId)}"><span class="row-with-thumb"><span class="hs-rank">#${fmt(h.rank)}</span>${planetDiscHtml({ src: h.artThumbUrl, artId: h.artId, size: 32 })}${h.allianceTag ? `[${escapeHtml(h.allianceTag)}] ` : ""}${commanderNameButton(h.playerId, h.name, `open-commander-${h.playerId}`)}${h.playerId === view.player.id ? " (you)" : ""}</span>${rankSparkline(h.playerId, h.rankHistory)}<span class="hs-meta">Home ${escapeHtml(h.planetName || "world")} · ${fmtCoordsLink(h.coords)} · <span class="compact-exact" title="${fmtExact(h.points)}" tabindex="0">${fmtCompact(h.points)}</span> pts · Lv ${fmt(h.level ?? 1)} · <span class="compact-exact" title="${fmtExact(h.xpTotal ?? 0)}" tabindex="0">${fmtCompact(h.xpTotal ?? 0)}</span> XP</span></li>`,
        )
        .join("");
      return `<p class="hint">One row per commander — their home planet only. Points still count the whole empire.</p>
      <ol class="highscores" data-testid="highscores-list">
        ${playerRows}
      </ol>`;
    }
    case "alliances": {
      const allianceRows = (view.allianceHighscores ?? [])
        .map(
          (row) =>
            `<li data-testid="alliance-highscore-${row.rank}"><span class="hs-rank">#${fmt(row.rank)}</span> [${escapeHtml(row.tag)}] ${escapeHtml(row.name)} · ${fmt(row.memberCount)} members · ${fmtCompact(row.points)} pts · avg ${fmtCompact(row.averagePoints)}</li>`,
        )
        .join("");
      return `<p class="hint">Ranked by total member points. Rebuilt with the highscore cache, not on each page load.</p>
      <ol class="highscores" data-testid="alliance-highscores">
        ${allianceRows || `<li data-testid="alliance-highscores-empty">No alliances ranked yet.</li>`}
      </ol>`;
    }
    case "buildings":
    case "fleet":
    case "research":
    case "defense": {
      const rows = categoryBoardState[tab] ?? [];
      const body = rows.length
        ? rows.map((row) => categoryLine(tab, row, view.player.id)).join("")
        : `<li data-testid="highscore-category-empty">No commanders ranked yet.</li>`;
      return `<p class="hint" data-testid="highscore-category-hint">${categoryHint(tab)}</p>
      <ol class="highscores" data-testid="highscore-category-${tab}">
        ${body}
      </ol>`;
    }
    default: {
      const exhaustive: never = tab;
      return exhaustive;
    }
  }
}

function highscorePage(view: PlayerView): string {
  const tabs = HIGHSCORE_TABS.map(
    (tab) =>
      `<button type="button" data-highscore-tab="${tab.id}" data-testid="highscore-tab-${tab.id}" aria-pressed="${highscoreTab === tab.id ? "true" : "false"}">${tab.label}</button>`,
  ).join("");
  return `
    <section class="panel" data-testid="highscores">
      <h2>Highscores</h2>
      <div class="alliance-member-actions" data-testid="highscore-tabs">
        ${tabs}
      </div>
      ${highscoreList(view)}
    </section>
    <section class="panel" data-testid="hall-of-fame">
      <h2>Hall of Fame</h2>
      <p class="hint">Biggest battles by the value of ships and defenses destroyed.</p>
      ${(view.hallOfFame ?? []).length
        ? `<ol class="highscores">
            ${(view.hallOfFame ?? []).map((fight, index) => {
              const share = fight.shareCode
                ? ` · <a href="/?report=${escapeAttr(encodeURIComponent(fight.shareCode))}">Battle report</a>`
                : "";
              return `<li data-testid="hall-of-fame-${index + 1}"><span>${escapeHtml(fight.attackerName)} vs ${escapeHtml(fight.defenderName)} · ${escapeHtml(fight.outcome.replaceAll("_", " "))}</span><span>${fmtCompact(fight.destroyedValue)} value · ${escapeHtml(new Date(fight.at).toLocaleDateString())} · ${fmtCoordsLink(fight.targetCoords)}${share}</span></li>`;
            }).join("")}
          </ol>`
        : `<p class="hint">No recorded battles yet.</p>`}
    </section>
    ${(view.hallOfWars ?? []).length
      ? `<section class="panel" data-testid="hall-of-wars">
      <h2>Greatest wars</h2>
      <ol class="highscores">
        ${(view.hallOfWars ?? [])
          .map(
            (war) =>
              `<li data-testid="hall-of-wars-${war.rank}"><span>#${fmt(war.rank)} ${war.tags.map((tag) => `[${escapeHtml(tag)}]`).join(" ")}</span><span>${fmtCompact(war.destroyed)} destroyed · ${fmt(war.battles)} battles</span></li>`,
          )
          .join("")}
      </ol>
    </section>`
      : ""}
    <section class="panel" data-testid="hall-of-shame">
      <h2>Hall of Shame</h2>
      <p class="hint">Commanders ranked by the lifetime value of ships lost in combat.</p>
      ${(view.hallOfShame ?? []).length
        ? `<ol class="highscores">
            ${(view.hallOfShame ?? []).map((commander) =>
              `<li data-testid="hall-of-shame-${commander.rank}" data-player-id="${escapeAttr(commander.playerId)}"><span>#${fmt(commander.rank)} ${escapeHtml(commander.name)}</span><span>${fmtCompact(commander.lostValue)} ship value lost</span></li>`,
            ).join("")}
          </ol>`
        : `<p class="hint">No combat losses recorded yet.</p>`}
    </section>
    <section class="panel">
      <h2>Universe roster</h2>
      <p class="hint">Home planets only.</p>
      <ul class="roster" data-testid="roster">
        ${view.roster
          .map(
            (r) =>
              `<li data-home-planet="${escapeAttr(r.planetId)}"><span class="row-with-thumb">${planetDiscHtml({ src: r.artThumbUrl, artId: r.artId, size: 32 })}${r.allianceTag ? `[${escapeHtml(r.allianceTag)}] ` : ""}${escapeHtml(r.name)}${r.id === view.player.id ? " (you)" : ""}</span><span>Home ${escapeHtml(r.planetName || "world")} · ${fmtCoordsLink(r.coords)} · ${fmtCompact(r.pointsHint)} pts</span></li>`,
          )
          .join("")}
      </ul>
    </section>`;
}

export function pageHtml(
  page: NavPage,
  view: PlayerView,
  busy: boolean,
  fleetDraft: FleetDraft | null,
  alliancePage?: AlliancePageExtras | null,
): string {
  switch (page) {
    case "overview":
      return overviewPage(view, busy);
    case "goals":
      return goalsPageHtml(view, busy);
    case "buildings":
      return buildingsPage(view, busy);
    case "research":
      return researchPage(view, busy);
    case "shipyard":
      return shipyardPage(view, busy);
    case "defenses":
      return defensesPage(view, busy);
    case "fleet":
      return fleetPage(view, busy, fleetDraft);
    case "simulator":
      return lazyHtml(
        "simulator",
        () => import("./render-combat-sim"),
        (mod) => mod.combatSimHtml(view),
        LOADING_SIMULATOR,
      );
    case "galaxy":
      return galaxyPanel(view, busy);
    case "shop":
      return lazyHtml(
        "shop",
        () => import("./render-shop"),
        (mod) => mod.shopPageHtml(view, busy),
        LOADING_SHOP,
      );
    case "highscore":
      return highscorePage(view);
    case "alliances":
      return lazyHtml(
        "alliances",
        () => import("./render-alliances"),
        (mod) => mod.alliancesPageHtml(view, busy, alliancePage),
        LOADING_ALLIANCES,
      );
    case "seasons":
      return lazyHtml(
        "seasons",
        () => import("./render-seasons"),
        (mod) => mod.seasonsPage(view, busy),
        LOADING_SEASONS,
      );
    case "messages":
      return messagesPageHtml(view, { busy });
    default: {
      const _exhaustive: never = page;
      return _exhaustive;
    }
  }
}
