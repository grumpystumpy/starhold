import {
  EXPEDITION_SLOT,
  isVacationMode,
  NEWBIE_PROTECTION_POINTS,
  SHIP_ORDER,
  SHIPS,
  WEAKEST_FIRST_SHIPS,
  fleetCargoCapacity,
  fuelCostOneWay,
  flightSecondsOneWay,
  isBuiltinPresetUnlockedForComposer,
  normalizeFleetShips,
  validateSwarmCarry,
  type Coordinates,
  type FleetShips,
  type MissionType,
  type PlayerView,
  type PresetComposerUnlockContext,
  type ShipId,
} from "@starhold/game";
import { SHIP_ART } from "./assets";
import { iconFrame } from "./icon-frame";
import { fmt, fmtCoords, fmtCoordsLink, fmtEta } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";
import {
  buildFleetSendReview,
  fleetReviewTimeZone,
  renderFleetSendReview,
} from "./fleet-send-review";
import {
  clampFleetSpeed,
  rememberFleetDraft,
  MISSIONS,
  type FleetDraft,
  type FleetStep,
} from "./render-fleets-draft.js";
import { blockedActionNote, infoTooltip } from "./render-tooltips";
import { napAttackWarning } from "./nap-attack";
import { parseFleetCoords } from "../galaxy-coords";

function sameSpot(
  coords: { galaxy: number; system: number; slot: number } | null | undefined,
  spot: { galaxy: number; system: number; slot: number },
): boolean {
  return Boolean(
    coords &&
      coords.galaxy === spot.galaxy &&
      coords.system === spot.system &&
      coords.slot === spot.slot,
  );
}

/** Known body at these coords, otherwise a coords:g:s:slot value. */
export function fleetTargetValueForCoords(
  view: PlayerView,
  coords: { galaxy: number; system: number; slot: number },
): string {
  const owned = (view.ownedPlanets ?? []).find((planet) => sameSpot(planet.coords, coords));
  if (owned) return `planet:${owned.id}`;
  if (sameSpot(view.planet?.coords, coords)) return `planet:${view.planet.id}`;
  const rival = (view.roster ?? []).find(
    (row) => row.id !== view.player.id && row.planetId && sameSpot(row.coords, coords),
  );
  if (rival?.planetId) return `planet:${rival.planetId}`;
  for (const slot of view.galaxy?.slots ?? []) {
    if (!sameSpot(slot.coords, coords)) continue;
    if (slot.planetId) return `planet:${slot.planetId}`;
    if (slot.moonId) return `planet:${slot.moonId}`;
  }
  for (const mini of view.galaxy?.minis ?? []) {
    if (mini.planetId && sameSpot(mini.coords, coords)) return `planet:${mini.planetId}`;
  }
  for (const rock of view.galaxy?.asteroids ?? []) {
    if (sameSpot(rock.coords, coords)) return `asteroid:${rock.id}`;
  }
  const pirate = view.galaxy?.pirateBase;
  if (pirate && sameSpot(pirate.coords, coords)) return `pirate:${pirate.id}`;
  const alien = view.galaxy?.alienBase;
  if (alien && sameSpot(alien.coords, coords)) return `alien:${alien.id}`;
  return `coords:${coords.galaxy}:${coords.system}:${coords.slot}`;
}

export function applyManualFleetCoords(
  draft: FleetDraft,
  view: PlayerView,
  raw: string,
): FleetDraft {
  const next: FleetDraft = { ...draft, targetCoordsText: raw };
  const parsed = parseFleetCoords(raw);
  if (!raw.trim() || "error" in parsed) return next;
  const value = fleetTargetValueForCoords(view, parsed);
  return {
    ...next,
    targetPlanetId: value.startsWith("planet:") ? value.slice("planet:".length) : null,
    asteroidId: value.startsWith("asteroid:") ? value.slice("asteroid:".length) : null,
    pirateBaseId: value.startsWith("pirate:") ? value.slice("pirate:".length) : null,
    alienBaseId: value.startsWith("alien:") ? value.slice("alien:".length) : null,
    targetCoords: value.startsWith("coords:")
      ? {
          galaxy: parsed.galaxy,
          system: parsed.system,
          slot: parsed.slot,
        }
      : null,
  };
}

function shownFleetCounts(
  draft: FleetDraft | null,
  orbitShipIds: ShipId[],
  haveFor: (id: ShipId) => number,
  step: FleetStep,
): Partial<FleetShips> {
  const counts: Partial<FleetShips> = {};
  const unset = orbitShipIds.every((id) => {
    const raw = draft?.counts[id];
    return raw == null || !Number.isFinite(raw);
  });
  const prefillId = step === 1 && unset ? orbitShipIds[0] : undefined;
  for (const id of orbitShipIds) {
    const have = haveFor(id);
    if (id === prefillId) {
      counts[id] = Math.min(1, Math.max(0, have));
      continue;
    }
    const raw = draft?.counts[id];
    const n = raw == null || !Number.isFinite(raw) ? 0 : Math.floor(raw);
    counts[id] = Math.min(have, Math.max(0, n));
  }
  return counts;
}

export function fleetComposer(
  view: PlayerView,
  busy: boolean,
  draft: FleetDraft | null,
): string {
  const hasMothership = (draft?.counts.swarmMothership ?? 0) >= 1;
  const draftMission = draft?.mission ?? "deploy";
  const mission = draftMission === "occupy" && !hasMothership
    ? "deploy"
    : draftMission;
  const rivals = view.roster.filter((r) => r.id !== view.player.id);
  const attackableRivals = rivals.filter(
    (r) => r.pointsHint >= NEWBIE_PROTECTION_POINTS,
  );
  const canAttack = (playerId: string): boolean => {
    const row = view.roster.find((r) => r.id === playerId);
    return row != null && row.pointsHint >= NEWBIE_PROTECTION_POINTS;
  };
  const ownOther = view.ownedPlanets.filter((p) => p.id !== view.planet.id);
  const emptySlots = view.galaxy.slots.filter((s) => !s.planetId);
  const debrisSlots = view.galaxy.slots.filter((s) => s.debris);

  const options: string[] = [];
  if (mission === "transport") {
    for (const p of ownOther) {
      options.push(
        `<option value="planet:${escapeAttr(p.id)}">${escapeHtml(p.name)}${p.isMoon ? " · Moon" : ""} · ${fmtCoords(p.coords)}</option>`,
      );
    }
  } else if (mission === "jump") {
    const originGate = view.planet.kind === "moon"
      ? (view.planet.buildings.jumpGate ?? 0)
      : 0;
    for (const p of ownOther) {
      if (!p.isMoon || (p.jumpGateLevel ?? 0) < 1 || originGate < 1) continue;
      options.push(
        `<option value="planet:${escapeAttr(p.id)}">Jump → ${escapeHtml(p.name)} · ${fmtCoords(p.coords)}</option>`,
      );
    }
  } else if (mission === "deploy") {
    for (const p of ownOther) {
      options.push(
        `<option value="planet:${escapeAttr(p.id)}">Park @ ${escapeHtml(p.name)}${p.isMoon ? " Moon" : ""} · ${fmtCoords(p.coords)}</option>`,
      );
    }
    for (const r of attackableRivals) {
      options.push(
        `<option value="planet:${escapeAttr(r.planetId)}" data-target-role="attack">Attack ${escapeHtml(r.name)} · ${fmtCoords(r.coords)}</option>`,
      );
    }
    for (const s of view.galaxy.slots) {
      if (
        s.moonId &&
        s.playerId &&
        s.playerId !== view.player.id &&
        canAttack(s.playerId)
      ) {
        options.push(
          `<option value="planet:${escapeAttr(s.moonId)}" data-target-role="attack">Attack moon @ ${fmtCoords(s.coords)}</option>`,
        );
      }
    }
  } else if (mission === "colonize") {
    for (const s of emptySlots) {
      options.push(
        `<option value="coords:${s.coords.galaxy}:${s.coords.system}:${s.coords.slot}">Empty ${fmtCoords(s.coords)}</option>`,
      );
    }
  } else if (mission === "harvest") {
    for (const s of debrisSlots) {
      options.push(
        `<option value="coords:${s.coords.galaxy}:${s.coords.system}:${s.coords.slot}">Debris ${fmtCoords(s.coords)} (${fmt(s.debris!.metal)}/${fmt(s.debris!.crystal)})</option>`,
      );
    }
  } else if (mission === "harvestAsteroid") {
    for (const a of view.galaxy.asteroids ?? []) {
      options.push(
        `<option value="asteroid:${escapeAttr(a.id)}">Asteroid ${escapeHtml(a.id)} (${fmt(a.metal)}/${fmt(a.crystal)}/${fmt(a.deuterium)} · ${fmt(a.richness)} left)</option>`,
      );
    }
  } else if (mission === "expedition") {
    const systems = new Set<number>([
      view.galaxy.system,
      view.planet.coords.system,
    ]);
    for (const system of [...systems].sort((a, b) => a - b)) {
      const c = {
        galaxy: view.galaxy.galaxy,
        system,
        slot: EXPEDITION_SLOT,
      };
      options.push(
        `<option value="coords:${c.galaxy}:${c.system}:${c.slot}">Deep space ${fmtCoords(c)}</option>`,
      );
    }
  } else if (mission === "pirateRaid") {
    const pirate = view.galaxy.pirateBase;
    if (pirate) {
      options.push(
        `<option value="pirate:${escapeAttr(pirate.id)}">${escapeHtml(pirate.name)} · Lv ${fmt(pirate.level ?? pirate.tier)} · ${pirate.threatHint} · ${fmtCoords(pirate.coords)}</option>`,
      );
    }
  } else if (mission === "alienRaid") {
    const alien = view.galaxy.alienBase;
    if (alien) {
      options.push(
        `<option value="alien:${escapeAttr(alien.id)}">${escapeHtml(alien.name)} · Aliens · Lv ${fmt(alien.level ?? alien.tier)} · ${alien.threatHint} · ${fmtCoords(alien.coords)}</option>`,
      );
    }
  } else if (mission === "occupy") {
    for (const m of view.galaxy.minis ?? []) {
      if (!m.isOwn) {
        options.push(
          `<option value="planet:${escapeAttr(m.planetId)}">Occupy ${escapeHtml(m.name)} · ${fmtCoords(m.coords)}</option>`,
        );
      }
    }
  } else if (mission === "espionage") {
    for (const r of rivals) {
      options.push(
        `<option value="planet:${escapeAttr(r.planetId)}" data-target-role="spy">Spy ${escapeHtml(r.name)} · ${fmtCoords(r.coords)}</option>`,
      );
    }
    for (const s of view.galaxy.slots) {
      if (s.moonId && s.playerId && s.playerId !== view.player.id) {
        options.push(
          `<option value="planet:${escapeAttr(s.moonId)}" data-target-role="spy" data-has-moon="1">Spy moon @ ${fmtCoords(s.coords)}</option>`,
        );
      }
    }
  } else if (mission === "raid") {
    for (const r of attackableRivals) {
      options.push(
        `<option value="planet:${escapeAttr(r.planetId)}" data-target-role="attack">Attack ${escapeHtml(r.name)} · ${fmtCoords(r.coords)}</option>`,
      );
    }
    for (const s of view.galaxy.slots) {
      if (
        s.moonId &&
        s.playerId &&
        s.playerId !== view.player.id &&
        canAttack(s.playerId)
      ) {
        options.push(
          `<option value="planet:${escapeAttr(s.moonId)}" data-target-role="attack" data-has-moon="1">Attack moon @ ${fmtCoords(s.coords)}</option>`,
        );
      }
    }
  } else {
    const _exhaustive: never = mission;
    void _exhaustive;
  }

  if (
    draft?.targetCoords &&
    (mission === "raid" || mission === "pirateRaid")
  ) {
    const c = draft.targetCoords;
    const value = `coords:${c.galaxy}:${c.system}:${c.slot}`;
    if (!options.some((o) => o.includes(`value="${value}"`))) {
      options.push(
        `<option value="${value}">Joint Strike ${fmtCoords(c)}</option>`,
      );
    }
  }

  let selected =
    draft?.alienBaseId != null
      ? `alien:${draft.alienBaseId}`
      : draft?.pirateBaseId != null
        ? `pirate:${draft.pirateBaseId}`
        : draft?.asteroidId != null
          ? `asteroid:${draft.asteroidId}`
          : draft?.targetPlanetId != null
            ? `planet:${draft.targetPlanetId}`
            : draft?.targetCoords
              ? `coords:${draft.targetCoords.galaxy}:${draft.targetCoords.system}:${draft.targetCoords.slot}`
              : options[0]?.match(/value="([^"]+)"/)?.[1] ?? "";

  const typedRaw = draft?.targetCoordsText ?? "";
  const parsedTyped = typedRaw.trim() ? parseFleetCoords(typedRaw) : null;
  const coordsError = parsedTyped && "error" in parsedTyped ? parsedTyped.error : "";
  if (parsedTyped && !("error" in parsedTyped)) {
    const value = fleetTargetValueForCoords(view, parsedTyped);
    if (!options.some((o) => o.includes(`value="${value}"`))) {
      const label = value.startsWith("coords:")
        ? `Coords ${fmtCoords(parsedTyped)}`
        : value;
      options.push(
        `<option value="${escapeAttr(value)}">${escapeHtml(label)}</option>`,
      );
    }
    selected = value;
  }

  if (selected && !options.some((o) => o.includes(`value="${selected}"`))) {
    selected = options[0]?.match(/value="([^"]+)"/)?.[1] ?? "";
  }
  const selectedPlanetId = selected.startsWith("planet:")
    ? selected.slice("planet:".length)
    : null;
  const selectedCoords = selected.startsWith("coords:")
    ? selected.slice("coords:".length).split(":").map(Number)
    : null;
  const targetIsRealPlayer =
    mission === "raid" &&
    (view.roster.some(
      (r) =>
        r.id !== view.player.id &&
        (selectedPlanetId != null
          ? r.planetId === selectedPlanetId
          : selectedCoords != null &&
            r.coords.galaxy === selectedCoords[0] &&
            r.coords.system === selectedCoords[1] &&
            r.coords.slot === selectedCoords[2]),
    ) ||
      view.galaxy.slots.some(
        (s) =>
          s.playerId != null &&
          s.playerId !== view.player.id &&
          (selectedPlanetId != null
            ? s.planetId === selectedPlanetId || s.moonId === selectedPlanetId
            : selectedCoords != null &&
              s.coords.galaxy === selectedCoords[0] &&
              s.coords.system === selectedCoords[1] &&
              s.coords.slot === selectedCoords[2]),
      ));
  const currentPlayer = view.roster.find((r) => r.id === view.player.id);
  const showNewbieProtectionWarning =
    targetIsRealPlayer &&
    currentPlayer != null &&
    currentPlayer.pointsHint < NEWBIE_PROTECTION_POINTS &&
    view.player.newbieForfeitedAt == null;
  const optionHtml = options
    .map((html) => markSelectedOption(html, selected))
    .join("");

  const orbitShipIds = WEAKEST_FIRST_SHIPS.filter(
    (id) => (view.planet.ships[id] ?? 0) > 0 && !SHIPS[id].stationary,
  );
  const composerStep: FleetStep = draft?.step === 2 ? 2 : 1;
  const shownCounts = shownFleetCounts(
    draft,
    orbitShipIds,
    (id) => view.planet.ships[id] ?? 0,
    composerStep,
  );
  const shipInputs = orbitShipIds.length
    ? orbitShipIds
        .map((id) => {
          const have = view.planet.ships[id] ?? 0;
          const value = shownCounts[id] ?? 0;
          const def = SHIPS[id];
          const tip = infoTooltip({
            title: def.name,
            lines: [
              def.description,
              `Cargo ${fmt(def.cargo)} · atk ${fmt(def.attack)} · Shield ${fmt(def.shield)} · Armor ${fmt(def.armor)} · Hull ${fmt(def.hull)} · in orbit ${fmt(have)}`,
            ],
            testId: `fleet-ship-tip-${id}`,
          });
          return `
      <label class="fleet-ship">
        ${iconFrame("ship", `<img class="thumb" src="${SHIP_ART[id]}" alt="${escapeAttr(def.name)}" width="36" height="36" />`, "sm")}
        <span>${escapeHtml(def.name)} ${tip.html} <span class="meta">(in orbit ${fmt(have)})</span></span>
        <span class="fleet-ship-count">
          <input type="number" min="0" max="${have}" value="${value}" data-fleet-count="${id}" data-testid="fleet-count-${id}" ${busy ? "disabled" : ""} />
          <button type="button" class="fleet-max" data-fleet-max="${id}" data-testid="fleet-max-${id}" ${busy ? "disabled" : ""}>Max</button>
        </span>
      </label>`;
        })
        .join("")
    : `<div class="empty-hangar" data-testid="fleet-orbit-empty"><img src="/assets/ui/empty-orbit.webp" alt="" width="128" height="96" /><p class="hint">No ships in orbit on this colony. Build at the shipyard or park a fleet here.</p><p><a href="/shipyard" data-nav="shipyard" data-testid="fleet-empty-shipyard">Go to Shipyard</a></p></div>`;

  const cargoBlock =
    mission === "transport"
      ? (() => {
          const counts: FleetDraft["counts"] = { ...shownCounts };
          const cruiseCargo = flightPreview(view, counts, coordsFromTarget(view, selected), 100, mission);
          const stock = view.planet.resources;
          const stockMetal = Math.floor(stock?.metal ?? 0);
          const stockCrystal = Math.floor(stock?.crystal ?? 0);
          const stockDeut = Math.floor(stock?.deuterium ?? 0);
          const cap = cruiseCargo.cap;
          const fuel = cruiseCargo.fuel ?? 0;
          const hint =
            stockDeut < fuel
              ? `<p class="hint" data-testid="cargo-fuel-hint">Fuel needs ${fmt(fuel)} deuterium.</p>`
              : "";
          const field = (label: string, key: "metal" | "crystal" | "deuterium", value: number) =>
            `<label class="cargo-field">${label}<span class="cargo-controls"><input type="number" min="0" value="${value}" data-cargo-${key} /><button type="button" class="cargo-max" data-cargo-max="${key}" data-testid="cargo-max-${key}" ${busy ? "disabled" : ""}>Max</button></span></label>`;
          return `<div class="cargo-load" data-testid="cargo-load" data-cargo-cap="${cap}" data-cargo-fuel="${fuel}" data-stock-metal="${stockMetal}" data-stock-crystal="${stockCrystal}" data-stock-deuterium="${stockDeut}">
          ${field("Metal", "metal", draft?.cargo.metal ?? 0)}
          ${field("Crystal", "crystal", draft?.cargo.crystal ?? 0)}
          ${field("Deut", "deuterium", draft?.cargo.deuterium ?? 0)}
          <button type="button" class="cargo-max" data-cargo-fill data-testid="cargo-fill" ${busy ? "disabled" : ""}>Fill cargo</button>
          ${hint}
        </div>`;
        })()
      : "";

  const draftShips = normalizeFleetShips(shownCounts);
  const swarmCheck = validateSwarmCarry(
    draftShips,
    view.player.research.swarmHold ?? 0,
  );
  const swarmHint = !swarmCheck.ok
    ? `<p class="hint" data-testid="fleet-need-mothership">${escapeHtml(swarmCheck.error)}</p>`
    : "";

  const expeditionCap = view.expeditionSlotCap;
  const fleetCap = view.fleetSlotCap;
  const fleetActive = view.fleets.length;
  const expeditionActive = view.fleets.filter((f) => f.mission === "expedition")
    .length;
  const protectedFromAttack =
    (mission === "raid" || mission === "deploy") &&
    options.length === 0 &&
    rivals.length > 0 &&
    attackableRivals.length === 0;
  const targetReason = protectedFromAttack
    ? `No attack targets. Commanders under ${fmt(NEWBIE_PROTECTION_POINTS)} points are protected.`
    : mission === "expedition" && expeditionActive >= expeditionCap
      ? `Expedition slots full (${fmt(expeditionActive)}/${fmt(expeditionCap)}). Research Stellar Cartography for more.`
      : options.length === 0
        ? mission === "transport"
          ? "Need a second world: research Stellar Cartography, build a Colonizer, colonize an empty galaxy slot — then transport cargo there."
          : mission === "jump"
            ? "Need another of your moons with a Moon Bridge (form moons from large debris, then build Lunar Habitat + Moon Bridge on both)."
            : mission === "deploy"
              ? "Colonize for park targets, or join a second commander for attacking another rival."
              : mission === "colonize"
                ? "Browse the galaxy for an empty slot in this system (or change system)."
                : mission === "harvest"
                  ? "No debris in this system yet — win a raid that destroys ships."
                  : mission === "harvestAsteroid"
                    ? "No asteroids in this system — browse another system."
                    : mission === "pirateRaid"
                      ? "No pirate base in this system — browse the galaxy for NPC activity."
                      : mission === "alienRaid"
                        ? "No alien base in this system — find them via expedition."
                        : "Join a second commander (another tab) for attacking another rival / spy targets."
        : null;
  const needHint = targetReason
    ? `<p class="hint" data-testid="${
        protectedFromAttack
          ? "fleet-targets-protected"
          : mission === "expedition" && expeditionActive >= expeditionCap
            ? "fleet-need-expedition-slot"
            : mission === "transport"
              ? "fleet-need-colony"
              : mission === "jump"
                ? "fleet-need-jump-moon"
                : mission === "deploy"
                  ? "fleet-need-deploy-target"
                  : mission === "raid" || mission === "espionage"
                    ? "fleet-need-rival"
                    : "fleet-need-target"
      }">${escapeHtml(targetReason)}</p>`
    : "";
  const launchBlocked =
    busy ||
    options.length === 0 ||
    (mission === "expedition" && expeditionActive >= expeditionCap) ||
    !swarmCheck.ok;

  const sampleShips = normalizeFleetShips({ scout: 1 });
  const sampleTarget = rivals[0]?.coords ?? view.planet.coords;
  const sample = flightPreview(view, sampleShips, sampleTarget, 100, mission);
  const sampleEta = sample.eta ?? 0;
  const sampleFuel = sample.fuel ?? 0;
  const vacationOn = isVacationMode(view.player);
  const vacationReason = "Vacation mode is on. New fleets cannot launch.";
  const step: FleetStep = composerStep;
  const speedPercent = clampFleetSpeed(draft?.speedPercent ?? 100);
  const selectedShips = orbitShipIds.reduce(
    (sum, id) => sum + (shownCounts[id] ?? 0),
    0,
  );
  const nextDisabled =
    busy ||
    vacationOn ||
    orbitShipIds.length === 0 ||
    selectedShips < 1 ||
    !swarmCheck.ok;
  const nextReason = busy
    ? null
    : vacationOn
      ? vacationReason
      : orbitShipIds.length === 0
      ? "No ships in orbit on this colony."
      : selectedShips < 1
        ? "Select at least one ship."
        : !swarmCheck.ok
          ? swarmCheck.error
          : null;

  const missionMeta: Record<
    MissionType,
    { label: string; detail: string; requires?: string[] }
  > = {
    deploy: {
      label: "Station / Deploy (one-way)",
      detail: "Station ships on your own colony/moon, or send a one-way strike to a foreign target.",
    },
    raid: {
      label: "Raid / attack",
      detail: "Combat mission against a rival — winners leave debris.",
    },
    espionage: {
      label: "Spy (Spy Satellite)",
      detail: "Probe a foreign world for fleet, defense, and resource intel.",
      requires: ["Spy Satellite in orbit"],
    },
    transport: {
      label: "Transport cargo (own worlds)",
      detail: "Move metal, crystal, and deuterium between your colonies.",
      requires: ["Second owned world"],
    },
    colonize: {
      label: "Colonize empty slot",
      detail: "Found a new colony on an empty galaxy slot.",
      requires: ["Colonizer in the fleet"],
    },
    harvest: {
      label: "Harvest debris",
      detail: "Collect metal/crystal from a debris field after combat.",
      requires: ["Recycler / harvester hull"],
    },
    harvestAsteroid: {
      label: "Harvest asteroid (Recovery Vessel)",
      detail: "Mine an asteroid field for resources.",
      requires: ["Recovery Vessel"],
    },
    expedition: {
      label: "Expedition (deep space)",
      detail: "Send fleets beyond the system for finds and Starshards.",
      requires: ["Free expedition slot"],
    },
    pirateRaid: {
      label: "Raid pirate base",
      detail: "Attack the system pirate base — destroy to earn rewards.",
    },
    alienRaid: {
      label: "Raid alien base",
      detail: "Strike the system alien base while it is active.",
    },
    jump: {
      label: "Moon Bridge (moon → moon)",
      detail: "Instant transfer between your moons with Moon Bridges.",
      requires: ["Moon Bridge on both moons"],
    },
    occupy: {
      label: "Occupation (Mothership)",
      detail: "Capture and occupy mini planets.",
      requires: ["Mothership in fleet"],
    },
  };
  const selectedMeta = missionMeta[mission];
  const selectedTip = infoTooltip({
    title: selectedMeta.label,
    lines: [selectedMeta.detail],
    requires: selectedMeta.requires,
    testId: `mission-tip-${mission}`,
  });
  const missionOptions = MISSIONS.filter((m) => m !== "occupy" || hasMothership).map((m) => {
    const meta = missionMeta[m];
    const cls = m === "occupy" ? ' class="mission-occupy"' : "";
    return `<option value="${m}" data-testid="mission-${m}"${cls} ${mission === m ? "selected" : ""}>${escapeHtml(meta.label)}</option>`;
  }).join("");

  const presets = view.player.fleetPresets ?? [];
  const presetUnlock: PresetComposerUnlockContext = {
    research: view.player.research ?? {},
    planets:
      view.presetUnlockPlanets && view.presetUnlockPlanets.length > 0
        ? view.presetUnlockPlanets
        : [{
            shipyard: view.planet?.buildings?.shipyard ?? 0,
            ships: view.planet?.ships ?? {},
          }],
    fleets: (view.fleets ?? []).map((fleet) => ({ ships: fleet.ships ?? {} })),
  };
  const presetOptions = presets
    .filter((preset) => isBuiltinPresetUnlockedForComposer(preset, presetUnlock))
    .map((p) => {
      const ships = SHIP_ORDER.filter((id) => (p.ships[id] ?? 0) > 0)
        .map((id) => `${fmt(p.ships[id] ?? 0)}×${SHIPS[id].name}`)
        .join(", ");
      return `<option value="${escapeAttr(p.id)}">${escapeHtml(p.name)}${ships ? ` — ${escapeHtml(ships)}` : ""}</option>`;
    })
    .join("");
  const presetOpen =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(min-width: 640px)").matches;
  const presetPanel = `
      <div class="fleet-presets" data-testid="fleet-presets">
        <label>
          Preset
          <select id="fleet-preset" data-testid="fleet-preset" ${busy ? "disabled" : ""}>
            <option value="">— select —</option>
            ${presetOptions}
          </select>
        </label>
        <button type="button" data-fleet-preset-apply data-testid="fleet-preset-apply" ${busy ? "disabled" : ""}>Load into form</button>
        <label class="fleet-preset-name">
          Save as
          <input type="text" id="fleet-preset-name" data-testid="fleet-preset-name" maxlength="48" placeholder="Custom name" ${busy ? "disabled" : ""} />
        </label>
        <button type="button" data-fleet-preset-save data-testid="fleet-preset-save" ${busy ? "disabled" : ""}>Save preset</button>
        <button type="button" data-fleet-preset-delete data-testid="fleet-preset-delete" ${busy ? "disabled" : ""}>Delete custom</button>
      </div>`;

  const held: FleetDraft = {
    targetPlanetId: draft?.targetPlanetId ?? null,
    targetCoords: draft?.targetCoords ?? null,
    asteroidId: draft?.asteroidId ?? null,
    pirateBaseId: draft?.pirateBaseId ?? null,
    alienBaseId: draft?.alienBaseId ?? null,
    mission,
    counts: { ...(draft?.counts ?? {}), ...shownCounts },
    cargo: { ...(draft?.cargo ?? {}) },
    openAcs: draft?.openAcs ?? false,
    acsGroupId: draft?.acsGroupId ?? "",
    step,
    speedPercent,
    targetCoordsText: draft?.targetCoordsText,
  };
  rememberFleetDraft(held);

  if (step === 1) {
    return `
    <form id="fleet-form" data-testid="fleet-form" class="fleet-form" data-fleet-step="1">
      <p class="fleet-step-label" data-testid="fleet-step">Step 1 of 2 · Ships</p>
      <p class="hint" data-testid="fleet-slot-counters">Fleets ${fmt(fleetActive)}/${fmt(fleetCap)} · Expeditions ${fmt(expeditionActive)}/${fmt(expeditionCap)}</p>
      <div class="fleet-ship-preset-layout">
        <div class="fleet-ships" data-testid="fleet-orbit-ships">${shipInputs}</div>
        <details class="fleet-presets-disclosure"${presetOpen ? " open" : ""}>
          <summary>Fleet presets</summary>
          ${presetPanel}
        </details>
      </div>
      <p class="hint" data-testid="fleet-orbit-hint">Ships shown are in orbit on the selected colony. Example one-way ETA ~${fmtEta(sampleEta)} · fuel ~${fmt(sampleFuel)} deut (1 Recon Drone).</p>
      ${swarmHint}
      <div class="fleet-actions">
        <button type="button" class="fleet-max" data-fleet-all data-testid="fleet-all-ships" ${busy || orbitShipIds.length === 0 ? "disabled" : ""}>All ships</button>
        <button type="submit" data-fleet-action="next" data-testid="fleet-next" ${nextDisabled ? "disabled" : ""} ${nextReason ? `aria-describedby="fleet-next-blocked"` : ""}>Next</button>
        ${blockedActionNote("fleet-next-blocked", nextReason)}
      </div>
    </form>
  `;
  }

  const destination = coordsFromTarget(view, selected);
  const kind = targetKind(mission, selected, selectedOptionLabel(optionHtml, selected));
  const sentCounts: FleetDraft["counts"] = {};
  for (const id of orbitShipIds) {
    const have = view.planet.ships[id] ?? 0;
    sentCounts[id] = Math.min(have, Math.max(0, Math.floor(held.counts[id] ?? 0)));
  }
  const cruise = flightPreview(view, sentCounts, destination, 100, mission);
  const preview = flightPreview(view, sentCounts, destination, speedPercent, mission);
  const deut = view.planet.resources?.deuterium;
  const loadedDeut =
    mission === "transport" ? Math.max(0, Math.floor(held.cargo.deuterium ?? 0)) : 0;
  const deutStock = typeof deut === "number" ? Math.floor(deut) : null;
  const fuelNeed = cruise.fuel;
  const fuelShort =
    deutStock != null && fuelNeed != null && deutStock - loadedDeut < fuelNeed;
  const slotsFull = fleetActive >= fleetCap;
  const sendReason = busy
    ? null
    : vacationOn
      ? vacationReason
      : selectedShips < 1
      ? "Select at least one ship."
      : !swarmCheck.ok
        ? swarmCheck.error
        : slotsFull
          ? `Fleet slot limit reached (Fleet OS → ${fleetCap} slots).`
          : targetReason
            ? targetReason
            : fuelShort
              ? `Not enough deuterium for fuel (need ${fuelNeed}).`
              : null;
  const sendDisabled =
    busy || vacationOn || launchBlocked || selectedShips < 1 || slotsFull || fuelShort;
  const ownTarget =
    (selectedPlanetId != null &&
      view.ownedPlanets.some((p) => p.id === selectedPlanetId)) ||
    (destination != null &&
      view.ownedPlanets.some(
        (p) =>
          p.coords.galaxy === destination.galaxy &&
          p.coords.system === destination.system &&
          p.coords.slot === destination.slot,
      ));
  const napWarning = napAttackWarning(view, {
    mission,
    planetId: selectedPlanetId,
    coords: destination,
  });
  const review = renderFleetSendReview(
    buildFleetSendReview({
      mission,
      missionLabel: selectedMeta.label,
      coords: destination,
      targetType: kind,
      targetLabel: selectedOptionLabel(optionHtml, selected),
      ownTarget,
      nowMs: view.now,
      timeZone: fleetReviewTimeZone(),
      cruiseSeconds: cruise.eta,
      cruiseFuel: cruise.fuel,
      cargo: cruise.cap,
      cargoLoaded: mission === "transport" ? transportCargoLoaded(held.cargo) : undefined,
      speedPercent,
      previewSeconds: preview.eta,
      previewFuel: preview.fuel,
      openAcs: Boolean(held.openAcs) && !held.acsGroupId,
      joiningAcs: Boolean(held.acsGroupId),
    }),
  );
  const summaryRows = WEAKEST_FIRST_SHIPS.filter((id) => {
    const have = view.planet.ships[id] ?? 0;
    const raw = held.counts[id] ?? 0;
    return Math.min(have, Math.max(0, Math.floor(raw))) > 0 && !SHIPS[id].stationary;
  })
    .map((id) => {
      const have = view.planet.ships[id] ?? 0;
      const n = Math.min(have, Math.max(0, Math.floor(held.counts[id] ?? 0)));
      return `<li>${fmt(n)}× ${escapeHtml(SHIPS[id].name)}</li>`;
    })
    .join("");
  const hiddenCounts = orbitShipIds
    .map((id) => {
      const have = view.planet.ships[id] ?? 0;
      const value = Math.min(have, Math.max(0, Math.floor(held.counts[id] ?? 0)));
      return `<input type="hidden" value="${value}" data-fleet-count="${id}" data-testid="fleet-count-${id}" />`;
    })
    .join("");
  const speedOptions = Array.from({ length: 10 }, (_, i) => (i + 1) * 10)
    .map(
      (n) =>
        `<option value="${n}"${n === speedPercent ? " selected" : ""}>${n}%</option>`,
    )
    .join("");

  return `
    <form id="fleet-form" data-testid="fleet-form" class="fleet-form" data-fleet-step="2">
      <p class="fleet-step-label" data-testid="fleet-step">Step 2 of 2 · Destination</p>
      <p class="hint" data-testid="fleet-slot-counters">Fleets ${fmt(fleetActive)}/${fmt(fleetCap)} · Expeditions ${fmt(expeditionActive)}/${fmt(expeditionCap)}</p>
      <p data-testid="fleet-coords">Coords ${destination ? fmtCoordsLink(destination) : "—"} · ${escapeHtml(kind)}</p>
      <label class="mission-pick">
        Mission ${selectedTip.html}
        <select name="fleet-mission" id="fleet-mission" data-testid="fleet-mission" ${busy ? "disabled" : ""}>
          ${missionOptions}
        </select>
      </label>
      <div class="fleet-target-row">
      <label>
        Target
        <select id="fleet-target" data-testid="fleet-target" ${launchBlocked ? "disabled" : ""}>
          ${optionHtml || `<option value="">No targets</option>`}
        </select>
      </label>
      <label>
        Coordinates
        <input id="fleet-target-coords" class="fleet-target-coords" data-testid="fleet-target-coords" type="text" inputmode="text" placeholder="g:s:p" autocomplete="off" value="${escapeAttr(typedRaw)}" ${launchBlocked ? "disabled" : ""} />
      </label>
      </div>
      <p class="hint" data-testid="fleet-target-coords-error">${escapeHtml(coordsError)}</p>
      <label class="fleet-speed">
        Speed (preview only)
        <select data-fleet-speed data-testid="fleet-speed" ${busy ? "disabled" : ""}>
          ${speedOptions}
        </select>
      </label>
      ${cargoBlock}
      <div hidden>${hiddenCounts}</div>
      <div class="fleet-summary" data-testid="fleet-ship-summary">
        <p class="hint">Ships</p>
        <ul>${summaryRows || `<li>No ships selected</li>`}</ul>
      </div>
      ${review}
      ${needHint}
      ${swarmHint}
      ${
        showNewbieProtectionWarning
          ? `<p class="hint" data-testid="fleet-newbie-protection-warning">Launching this attack ends your newbie protection.</p>`
          : ""
      }
      ${
        napWarning
          ? `<p class="hint" data-testid="fleet-nap-warning">${escapeHtml(napWarning)}</p>`
          : ""
      }
      ${acsBlock(view, mission, busy, draft)}
      <div class="fleet-actions">
        <button type="button" data-fleet-back data-testid="fleet-back" ${busy ? "disabled" : ""}>Back</button>
        <button type="submit" data-fleet-action="send" data-testid="launch-fleet" ${sendDisabled ? "disabled" : ""} ${sendReason ? `aria-describedby="fleet-send-blocked"` : ""}>Send</button>
        ${blockedActionNote("fleet-send-blocked", sendReason)}
      </div>
      ${
        view.alliance
          ? `<button type="button" data-propose-strike data-testid="propose-joint-strike" ${busy ? "disabled" : ""}>Joint Strike</button>`
          : ""
      }
    </form>
  `;
}

function transportCargoLoaded(cargo: FleetDraft["cargo"] | undefined): number {
  const part = (n: number | undefined): number => Math.max(0, Math.floor(n ?? 0));
  return part(cargo?.metal) + part(cargo?.crystal) + part(cargo?.deuterium);
}

function coordsFromTarget(view: PlayerView, selected: string): Coordinates | null {
  if (selected.startsWith("coords:")) {
    const [g, s, slot] = selected.slice("coords:".length).split(":").map(Number);
    if (g && s && slot) return { galaxy: g, system: s, slot };
    return null;
  }
  if (selected.startsWith("planet:")) {
    const id = selected.slice("planet:".length);
    if (view.planet?.id === id) return view.planet.coords;
    const owned = view.ownedPlanets.find((p) => p.id === id);
    if (owned) return owned.coords;
    const rival = view.roster.find((r) => r.planetId === id);
    if (rival) return rival.coords;
    for (const slot of view.galaxy?.slots ?? []) {
      if (slot.planetId === id || slot.moonId === id) return slot.coords;
    }
    const mini = (view.galaxy?.minis ?? []).find((m) => m.planetId === id);
    if (mini) return mini.coords;
    return null;
  }
  if (selected.startsWith("asteroid:")) {
    const id = selected.slice("asteroid:".length);
    const rock = (view.galaxy.asteroids ?? []).find((a) => a.id === id);
    if (rock && "coords" in rock) return rock.coords;
    return null;
  }
  if (selected.startsWith("pirate:")) return view.galaxy.pirateBase?.coords ?? null;
  if (selected.startsWith("alien:")) return view.galaxy.alienBase?.coords ?? null;
  return null;
}

function selectedOptionLabel(optionHtml: string, selected: string): string {
  if (!selected) return "";
  const needle = `value="${selected}"`;
  const start = optionHtml.indexOf(needle);
  if (start < 0) return "";
  const end = optionHtml.indexOf("</option>", start);
  const chunk = optionHtml.slice(start, end < 0 ? undefined : end);
  const text = chunk.slice(chunk.indexOf(">") + 1);
  return text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function targetKind(mission: MissionType, selected: string, label: string): string {
  if (mission === "harvest") return "debris";
  if (mission === "expedition") return "deep space";
  if (mission === "harvestAsteroid" || selected.startsWith("asteroid:")) return "asteroid";
  if (selected.startsWith("pirate:")) return "pirate base";
  if (selected.startsWith("alien:")) return "alien base";
  if (mission === "occupy") return "mini planet";
  if (/moon/i.test(label)) return "moon";
  if (selected.startsWith("planet:")) return "planet";
  return "coordinates";
}

function allianceFlightMods(view: PlayerView): {
  fleetSpeed: number;
  cargoMult: number;
  fuelMult: number;
} {
  return {
    fleetSpeed: view.alliance?.flight?.fleetSpeed ?? 1,
    cargoMult: view.alliance?.flight?.cargoMult ?? 1,
    fuelMult: view.alliance?.flight?.fuelMult ?? 1,
  };
}

export function flightPreview(
  view: PlayerView,
  counts: FleetDraft["counts"],
  destination: Coordinates | null,
  speedPercent: number,
  mission?: MissionType,
): { eta: number | null; fuel: number | null; cap: number } {
  const ships = normalizeFleetShips(counts);
  const mods = allianceFlightMods(view);
  const cap = fleetCargoCapacity(
    ships,
    view.player.research.cargoHoldTech ?? 0,
    mods.cargoMult,
  );
  if (!destination) return { eta: null, fuel: null, cap };
  const capital = view.alliance?.warCapital;
  const capitalMult =
    mission === "jump" || !capital?.coords || !capital.speedMult
      ? 1
      : capital.coords.galaxy === destination.galaxy &&
          capital.coords.system === destination.system &&
          capital.coords.slot === destination.slot
        ? capital.speedMult
        : 1;
  const fleetSpeed =
    (view.universe.fleetSpeed ?? view.universe.speed) * mods.fleetSpeed * capitalMult;
  const baseEta = flightSecondsOneWay(
    view.planet.coords,
    destination,
    ships,
    fleetSpeed,
    view.player.research.combustionDrive ?? 0,
    undefined,
    view.player.research.fleetSpeedTech ?? 0,
  );
  const baseFuel = fuelCostOneWay(
    view.planet.coords,
    destination,
    ships,
    mods.fuelMult,
  );
  const pct = clampFleetSpeed(speedPercent);
  return {
    eta: Math.max(1, Math.round(baseEta * (100 / pct))),
    fuel: Math.max(1, Math.ceil(baseFuel * (pct / 100))),
    cap,
  };
}

function markSelectedOption(html: string, selected: string): string {
  if (!selected) return html;
  const needle = `value="${selected}"`;
  if (!html.includes(needle)) return html;
  return html.replace(needle, `${needle} selected`);
}

function acsBlock(
  view: PlayerView,
  mission: MissionType,
  busy: boolean,
  draft: FleetDraft | null,
): string {
  if (mission !== "raid" && mission !== "pirateRaid") return "";
  if (!view.alliance) {
    return `<p class="hint" data-testid="acs-need-alliance">Joint Strike (ACS) requires an alliance.</p>`;
  }
  const open = view.openAcsGroups ?? [];
  const joinOpts = open
    .filter((g) => g.mission === mission)
    .map(
      (g) =>
        `<option value="${escapeAttr(g.id)}"${draft?.acsGroupId === g.id ? " selected" : ""}>${escapeHtml(g.id.slice(0, 12))} · ${g.fleetIds.length} fleets · closes ${fmtEta(Math.max(0, (g.joinClosesAt - view.now) / 1000))}</option>`,
    )
    .join("");
  return `
    <fieldset class="acs-pick" data-testid="acs-pick">
      <legend>Joint Strike (ACS)</legend>
      <label>
        <input type="checkbox" id="fleet-open-acs" data-testid="fleet-open-acs" ${draft?.openAcs ? "checked" : ""} ${busy ? "disabled" : ""} />
        Open Joint Strike for alliance mates
      </label>
      <label>
        Or join open ACS
        <select id="fleet-acs-join" data-testid="fleet-acs-join" ${busy ? "disabled" : ""}>
          <option value="">— solo / open new —</option>
          ${joinOpts}
        </select>
      </label>
    </fieldset>
  `;
}
