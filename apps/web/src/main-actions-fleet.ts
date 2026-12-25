import type {
  BuiltinPresetId,
  Coordinates,
  FleetPresetIntent,
  FleetShips,
  MissionType,
  Resources,
} from "@starhold/game";
import {
  canCollectDebris,
  capSwarmToCapacity,
  getFleetPreset,
  normalizeFleetShips,
  SHIP_ORDER,
} from "@starhold/game";
import {
  deleteFleetPresetRequest,
  launchFleetMission,
  launchMaxExpeditionsRequest,
  recallFleetRequest,
  saveFleetPresetRequest,
  scanSystemRequest,
} from "./api";
import { parseFleetCoords } from "./galaxy-coords";
import {
  browserQuickShipStorage,
  loadQuickExpeditionShipTypes,
} from "./quick-expedition-ships";
import {
  clearFlash,
  root,
  schedulePaint,
  session,
  setFlash,
} from "./session";
import { captureGameEvent } from "./telemetry";
import { settleMutation } from "./recover-action";
import { dismissFleetSave } from "./ui/fleet-save-dismiss";
import {
  fleetDraftAfterPreset,
  rememberFleetDraft,
  rememberedFleetDraft,
  resetFleetComposer,
} from "./ui/render-fleets-draft";
import { navigateTo } from "./ui/router";
import { fmt, fmtEta } from "./ui/format";

export const GALAXY_SPY_PROBES = 1;

function intentMission(intent: FleetPresetIntent): MissionType {
  switch (intent) {
    case "expedition":
      return "expedition";
    case "raid":
    case "moonDestruction":
    case "miniCapture":
    case "miniDestroy":
      return "raid";
    case "custom":
      return "deploy";
    default: {
      const _exhaustive: never = intent;
      return _exhaustive;
    }
  }
}

function fleetNotice(view: NonNullable<typeof session.view>, mission: MissionType): string {
  const live = view.fleets?.[0];
  return live
    ? `Fleet ${live.mission} launched · ETA ${fmtEta(Math.ceil((live.arrivesAt - view.now) / 1000))}.`
    : `Fleet ${mission} launched.`;
}

function expeditionNotice(
  view: NonNullable<typeof session.view>,
  before: number,
  quick: boolean,
): string {
  const launched = Math.max(
    0,
    view.fleets.filter((f) => f.mission === "expedition").length - before,
  );
  if (launched <= 0) return "No new expeditions launched.";
  const noun = `expedition${launched === 1 ? "" : "s"}`;
  return quick
    ? `Sent ${fmt(launched)} ${noun}, splitting selected ships across open slots.`
    : `Sent ${fmt(launched)} ${noun} (Expedition preset).`;
}

const FIRST_LAUNCH_MS = 1_500;

/** Lift-off banner for the commander's first expedition launch. */
function celebrateFirstLaunch(
  before: NonNullable<typeof session.view>,
  after: NonNullable<typeof session.view>,
): void {
  if (before.player.firstExpeditionCompleted === true) return;
  if (before.hasResolvedExpedition === true) return;
  if (before.fleets.some((fleet) => fleet.mission === "expedition")) return;
  const added = after.fleets.some(
    (fleet) =>
      fleet.mission === "expedition" &&
      !before.fleets.some((prior) => prior.id === fleet.id),
  );
  if (!added) return;
  session.firstLaunchUntil = Date.now() + FIRST_LAUNCH_MS;
  window.setTimeout(() => {
    if (Date.now() >= session.firstLaunchUntil) schedulePaint();
  }, FIRST_LAUNCH_MS + 100);
}

function scanNotice(view: NonNullable<typeof session.view>, before: number): string {
  const launched = Math.max(
    0,
    view.fleets.filter((f) => f.mission === "espionage").length - before,
  );
  return launched > 0
    ? `Scanning ${fmt(launched)} owned planet${launched === 1 ? "" : "s"} with Spy Satellites.`
    : "No scans launched.";
}

export async function doLaunchFleet(opts: {
  mission: MissionType;
  ships: Partial<FleetShips>;
  targetPlanetId?: string;
  targetCoords?: Coordinates;
  asteroidId?: string;
  pirateBaseId?: string;
  alienBaseId?: string;
  cargo?: Partial<Resources>;
  openAcs?: boolean;
  acsGroupId?: string;
}): Promise<void> {
  if (!session.view) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  session.busy = true;
  clearFlash();
  schedulePaint();
  captureGameEvent("fleet_send", { mission: opts.mission });
  const beforeView = session.view;
  try {
    session.view = await launchFleetMission(session.view.player.id, opts);
    if (opts.mission === "expedition") celebrateFirstLaunch(beforeView, session.view);
    setFlash("notice", fleetNotice(session.view, opts.mission));
    resetFleetComposer();
  } catch (err) {
    const before = new Set((session.view?.fleets ?? []).map((fleet) => fleet.id));
    await settleMutation({
      err,
      failureFallback: "Launch failed.",
      applied: (view) => view.fleets.some((fleet) => !before.has(fleet.id)),
      successNotice: (view) => fleetNotice(view, opts.mission),
    });
    if (!session.error) resetFleetComposer();
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doRecallFleet(fleetId: string): Promise<void> {
  if (!session.view || session.busy) return;
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    session.view = await recallFleetRequest(session.view.player.id, fleetId);
    setFlash("notice", "Fleet recalled.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Recall failed.",
      applied: (view) => {
        const fleet = view.fleets.find((row) => row.id === fleetId);
        return !fleet || fleet.phase === "returning";
      },
      successNotice: () => "Fleet recalled.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doGalaxySpy(coords: Coordinates): Promise<void> {
  if (!session.view) return;
  if ((session.view.planet.ships.probe ?? 0) < GALAXY_SPY_PROBES) {
    setFlash("error", "No Spy Satellites in orbit.");
    schedulePaint();
    return;
  }
  await doLaunchFleet({
    mission: "espionage",
    ships: { probe: GALAXY_SPY_PROBES },
    targetCoords: coords,
  });
}

/** One-tap rival Spy or Attack. Prefills the fleet composer and does not launch. */
export function doRivalFleetAction(
  raw: string | null,
  mission: "raid" | "espionage",
): void {
  if (!raw) return;
  const parsed = parseFleetCoords(raw);
  if ("error" in parsed) return;
  switch (mission) {
    case "raid":
      doGalaxyFleetPreset(parsed, "raid");
      return;
    case "espionage":
      doSpyAgain(parsed);
      return;
    default: {
      const unexpected: never = mission;
      throw new Error(unexpected);
    }
  }
}

/** Prefill a spy launch. The commander still presses Send. Never launches. */
export function doSpyAgain(coords: Coordinates): void {
  if (!session.view) return;
  const have = Math.max(0, Math.floor(session.view.planet.ships.probe ?? 0));
  if (have < 1) {
    setFlash("error", "No Spy Satellites in orbit.");
    schedulePaint();
    return;
  }
  const n = Math.min(GALAXY_SPY_PROBES, have);
  const next = fleetDraftAfterPreset(null, "espionage", { probe: n });
  session.pendingGalaxyFleetDraft = { ...next, targetCoords: coords };
  navigateTo("fleet");
}

/** Prefill a transport to a friend's home. The commander still presses Send. */
export function doFriendTransport(raw: string | null): void {
  if (!raw || !session.view) return;
  const parsed = parseFleetCoords(raw);
  if ("error" in parsed) return;
  const next = fleetDraftAfterPreset(null, "transport", {});
  session.pendingGalaxyFleetDraft = { ...next, targetCoords: parsed };
  navigateTo("fleet");
}

export function doDismissFleetSave(attackId: string): void {
  dismissFleetSave(attackId);
  schedulePaint();
}

export function doGalaxyFleetAction(
  coords: Coordinates,
  mission: "colonize" | "raid" | "pirateRaid" | "alienRaid",
  baseId?: string,
): void {
  const next = fleetDraftAfterPreset(null, mission, {});
  session.pendingGalaxyFleetDraft = {
    ...next,
    targetCoords: coords,
    ...(mission === "pirateRaid" && baseId ? { pirateBaseId: baseId } : {}),
    ...(mission === "alienRaid" && baseId ? { alienBaseId: baseId } : {}),
  };
  navigateTo("fleet");
}

function harvestHullCounts(ships: Partial<FleetShips>): Partial<FleetShips> {
  const recyclers = ships.recycler ?? 0;
  if (recyclers >= 1) return { recycler: recyclers };
  const motherships = ships.swarmMothership ?? 0;
  if (motherships >= 1) return { swarmMothership: motherships };
  return {};
}

/**
 * Prefill a harvest review from the home planet hangar.
 * Does not launch. Confirm still uses the harvest send path.
 */
export function doGalaxyHarvest(coords: Coordinates): void {
  if (!session.view) return;
  const view = session.view;
  const homeId = view.player.homePlanetId;
  if (homeId && view.planet.id !== homeId) {
    setFlash(
      "error",
      "Harvest sends from the home planet. Switch to it first.",
    );
    schedulePaint();
    return;
  }
  const hangar = normalizeFleetShips(view.planet.ships ?? {});
  const counts = harvestHullCounts(hangar);
  if (!canCollectDebris(normalizeFleetShips(counts))) {
    setFlash(
      "error",
      "Harvest requires a Recovery Vessel or Mothership on the home planet.",
    );
    schedulePaint();
    return;
  }
  const next = fleetDraftAfterPreset(null, "harvest", counts);
  session.pendingGalaxyFleetDraft = { ...next, targetCoords: coords };
  navigateTo("fleet");
}

export function doGalaxyFleetPreset(
  coords: Coordinates,
  presetId: BuiltinPresetId,
): void {
  if (!session.view) return;
  const player = session.view.player;
  const preset =
    player.fleetPresets?.find((p) => p.id === presetId) ??
    getFleetPreset(player as any, presetId);
  if (!preset) return;

  const orbit = session.view.planet.ships;
  const clamped: Partial<FleetShips> = {};
  for (const id of SHIP_ORDER) {
    const want = Math.max(0, Math.floor(preset.ships[id] ?? 0));
    const have = Math.max(0, Math.floor(orbit[id] ?? 0));
    const n = Math.min(want, have);
    if (n > 0) clamped[id] = n;
  }

  let mission: MissionType;
  if (presetId === "miniPlanetCapture" && (clamped.swarmMothership ?? 0) > 0) {
    mission = "occupy";
  } else {
    mission = intentMission(preset.intent);
  }

  const next = fleetDraftAfterPreset(null, mission, clamped);
  session.pendingGalaxyFleetDraft = { ...next, targetCoords: coords };
  navigateTo("fleet");
}


export function doApplyFleetPreset(): void {
  if (!session.view) return;
  const form = root.querySelector<HTMLFormElement>("#fleet-form");
  const select = root.querySelector<HTMLSelectElement>("#fleet-preset");
  if (!form || !select?.value) {
    setFlash("error", "Pick a fleet preset to load.");
    schedulePaint();
    return;
  }
  const preset = session.view.player.fleetPresets?.find(
    (p) => p.id === select.value,
  );
  if (!preset) {
    setFlash("error", "Unknown preset.");
    schedulePaint();
    return;
  }

  const mission = intentMission(preset.intent);
  const selectEl = form.querySelector<HTMLSelectElement | HTMLInputElement>(
    '[name="fleet-mission"]',
  );
  if (selectEl) selectEl.value = mission;

  const rawCounts: Partial<FleetShips> = {};
  for (const id of SHIP_ORDER) {
    const input = form.querySelector<HTMLInputElement>(
      `[data-fleet-count="${id}"]`,
    );
    if (!input) continue;
    const have = Math.max(0, Math.floor(Number(input.max) || 0));
    const want = Math.max(0, Math.floor(preset.ships[id] ?? 0));
    rawCounts[id] = Math.min(have, want);
  }

  const swarmHoldLevel = session.view.player.research.swarmHold ?? 0;
  const capped = capSwarmToCapacity(rawCounts, swarmHoldLevel);

  for (const id of SHIP_ORDER) {
    const input = form.querySelector<HTMLInputElement>(
      `[data-fleet-count="${id}"]`,
    );
    if (!input) continue;
    input.value = String(capped[id] ?? 0);
  }

  const nameInput = root.querySelector<HTMLInputElement>("#fleet-preset-name");
  if (nameInput && !preset.builtIn) nameInput.value = preset.name;

  const counts: Partial<FleetShips> = {};
  for (const id of SHIP_ORDER) {
    const input = form.querySelector<HTMLInputElement>(
      `[data-fleet-count="${id}"]`,
    );
    if (!input) continue;
    counts[id] = Math.max(0, Math.floor(Number(input.value) || 0));
  }
  const next = fleetDraftAfterPreset(rememberedFleetDraft(), mission, counts);
  rememberFleetDraft(next);
  form.setAttribute("data-fleet-step", String(next.step));

  setFlash("notice", `Loaded preset “${preset.name}”.`);
  schedulePaint();
}

export async function doSaveFleetPreset(): Promise<void> {
  if (!session.view) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  const select = root.querySelector<HTMLSelectElement>("#fleet-preset");
  const nameInput = root.querySelector<HTMLInputElement>("#fleet-preset-name");
  const form = root.querySelector<HTMLFormElement>("#fleet-form");
  if (!form) return;

  const ships: Partial<FleetShips> = {};
  for (const id of SHIP_ORDER) {
    const input = form.querySelector<HTMLInputElement>(
      `[data-fleet-count="${id}"]`,
    );
    const n = Math.max(0, Math.floor(Number(input?.value) || 0));
    if (n > 0) ships[id] = n;
  }

  const selectedId = select?.value || undefined;
  const selected = selectedId
    ? session.view.player.fleetPresets?.find((p) => p.id === selectedId)
    : undefined;
  const name =
    nameInput?.value.trim() ||
    selected?.name ||
    (selected?.builtIn ? selected.name : "");

  if (!name) {
    setFlash("error", "Enter a name to save a custom preset (or select a built-in to update its ships).");
    schedulePaint();
    return;
  }

  session.busy = true;
  clearFlash();
  schedulePaint();
  const beforePresets = session.view.player.fleetPresets ?? [];
  const beforePreset = selectedId
    ? beforePresets.find((p) => p.id === selectedId)
    : undefined;
  try {
    session.view = await saveFleetPresetRequest(session.view.player.id, {
      id: selected?.builtIn || selected ? selectedId : undefined,
      name,
      ships,
    });
    setFlash("notice", `Saved preset “${name}”.`);
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not save preset.",
      applied: (view) => {
        const afterPresets = view.player.fleetPresets ?? [];
        if (!selectedId) {
          return afterPresets.some(
            (preset) =>
              !beforePresets.some((before) => before.id === preset.id) &&
              preset.name === name &&
              JSON.stringify(preset.ships) === JSON.stringify(ships),
          );
        }
        const after = afterPresets.find((p) => p.id === selectedId);
        return JSON.stringify(after) !== JSON.stringify(beforePreset);
      },
      successNotice: () => `Saved preset “${name}”.`,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doDeleteFleetPreset(): Promise<void> {
  if (!session.view) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  const select = root.querySelector<HTMLSelectElement>("#fleet-preset");
  const id = select?.value;
  if (!id) {
    setFlash("error", "Select a custom preset to delete.");
    schedulePaint();
    return;
  }
  const preset = session.view.player.fleetPresets?.find((p) => p.id === id);
  if (!preset || preset.builtIn) {
    setFlash("error", "Only custom presets can be deleted.");
    schedulePaint();
    return;
  }

  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    session.view = await deleteFleetPresetRequest(session.view.player.id, id);
    setFlash("notice", `Deleted preset “${preset.name}”.`);
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not delete preset.",
      applied: (view) =>
        !view.player.fleetPresets?.some((item) => item.id === id),
      successNotice: () => `Deleted preset “${preset.name}”.`,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doLaunchMaxExpeditions(): Promise<void> {
  if (!session.view) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  session.busy = true;
  clearFlash();
  schedulePaint();
  const beforeView = session.view;
  try {
    const before = session.view.fleets.filter((f) => f.mission === "expedition")
      .length;
    session.view = await launchMaxExpeditionsRequest(session.view.player.id, {
      galaxy: session.view.galaxy.galaxy,
      system: session.view.galaxy.system,
      originPlanetId: session.view.planet.id,
    });
    celebrateFirstLaunch(beforeView, session.view);
    setFlash("notice", expeditionNotice(session.view, before, false));
  } catch (err) {
    const before = session.view?.fleets.filter((f) => f.mission === "expedition").length ?? 0;
    await settleMutation({
      err,
      failureFallback: "Max expeditions failed.",
      applied: (view) =>
        view.fleets.filter((f) => f.mission === "expedition").length > before,
      successNotice: (view) => expeditionNotice(view, before, false),
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doLaunchQuickExpeditions(): Promise<void> {
  if (!session.view) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  const shipTypes = loadQuickExpeditionShipTypes(browserQuickShipStorage());
  if (shipTypes.length === 0) {
    setFlash(
      "error",
      "Select at least one ship type for quick-send expeditions.",
    );
    schedulePaint();
    return;
  }
  session.busy = true;
  clearFlash();
  schedulePaint();
  const beforeView = session.view;
  try {
    const before = session.view.fleets.filter((f) => f.mission === "expedition")
      .length;
    session.view = await launchMaxExpeditionsRequest(session.view.player.id, {
      galaxy: session.view.galaxy.galaxy,
      system: session.view.galaxy.system,
      originPlanetId: session.view.planet.id,
      shipTypes,
    });
    celebrateFirstLaunch(beforeView, session.view);
    setFlash("notice", expeditionNotice(session.view, before, true));
  } catch (err) {
    const before = session.view?.fleets.filter((f) => f.mission === "expedition").length ?? 0;
    await settleMutation({
      err,
      failureFallback: "Quick send expeditions failed.",
      applied: (view) =>
        view.fleets.filter((f) => f.mission === "expedition").length > before,
      successNotice: (view) => expeditionNotice(view, before, true),
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doScanSystem(): Promise<void> {
  if (!session.view) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    const before = session.view.fleets.filter((f) => f.mission === "espionage")
      .length;
    session.view = await scanSystemRequest(session.view.player.id, {
      galaxy: session.view.galaxy.galaxy,
      system: session.view.galaxy.system,
      originPlanetId: session.view.planet.id,
    });
    setFlash("notice", scanNotice(session.view, before));
  } catch (err) {
    const before = session.view?.fleets.filter((f) => f.mission === "espionage").length ?? 0;
    await settleMutation({
      err,
      failureFallback: "Scan failed.",
      applied: (view) =>
        view.fleets.filter((f) => f.mission === "espionage").length > before,
      successNotice: (view) => scanNotice(view, before),
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}
