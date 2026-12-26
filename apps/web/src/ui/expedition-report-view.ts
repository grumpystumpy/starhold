import {
  SHIP_ORDER,
  SHIPS,
  type Coordinates,
  type ExpeditionReport,
  type Resources,
  type ShipId,
} from "@starhold/game";

/**
 * CB-91b expedition report cards. Builds a display model from the raw stored
 * ExpeditionReport so the card shows only what the expedition found, never the
 * fleet that was sent. Every field is read defensively: older saved reports
 * miss optional fields and still produce a model.
 */

export type ExpeditionCardOutcome =
  | "resources"
  | "ships"
  | "starshards"
  | "salvageModule"
  | "ambush"
  | "rivalEncounter"
  | "blackHole"
  | "nothing"
  | "miniPlanet"
  | "newPirateBase"
  | "newAlienBase"
  | "derelict";

export type AmbushResult = "win" | "loss" | "draw";

export interface ExpeditionFoundResource {
  key: "metal" | "crystal" | "deuterium";
  label: string;
  amount: number;
}

export interface ExpeditionFoundShip {
  id: ShipId;
  name: string;
  count: number;
}

export interface ExpeditionCardModel {
  id: string;
  at: number;
  coords: Coordinates | null;
  outcome: ExpeditionCardOutcome;
  label: string;
  flavor: string;
  resources: ExpeditionFoundResource[];
  starshards: number;
  shipsFound: ExpeditionFoundShip[];
  shipValue: Resources;
  moduleNote: string | null;
  discovery: { label: string; coords: Coordinates } | null;
  discoveryNote: string | null;
  ambush: { result: AmbushResult | null; reportId: string | null; foe: "pirates" | "aliens" | "rival" } | null;
  debris: Resources | null;
  debrisCoords: Coordinates | null;
  story: string | null;
  legacyNote: string | null;
}

export const EXPEDITION_CARD_LABELS: Record<ExpeditionCardOutcome, string> = {
  resources: "Resources found",
  ships: "Hulls found",
  starshards: "Starshards found",
  salvageModule: "Salvage module",
  ambush: "Ambush",
  rivalEncounter: "Rival encounter",
  blackHole: "Black hole",
  nothing: "Nothing found",
  miniPlanet: "Mini planet charted",
  newPirateBase: "New pirate base",
  newAlienBase: "New alien base",
  derelict: "Derelict cache",
};

export const EXPEDITION_CARD_FLAVOR: Record<ExpeditionCardOutcome, string> = {
  resources: "The survey drones came home heavy with ore.",
  ships: "A drifting hull answered our beacon and fell in line.",
  starshards: "A bright shard field glittered in the dark.",
  salvageModule: "A sealed module still hummed with power.",
  ambush: "Raiders were waiting in the shadow of the rocks.",
  rivalEncounter: "Another commander's expedition crossed our path in the deep.",
  blackHole: "The dark pulled the whole formation in.",
  nothing: "Only quiet static came back.",
  miniPlanet: "A small world blinked onto the charts.",
  newPirateBase: "Fresh raider lights appeared on the edge of the sector.",
  newAlienBase: "Strange signals marked a new alien outpost.",
  derelict: "A silent derelict opened its hold for the first crew to reach it.",
};

const STORED_KINDS = new Set<string>(["pirates", "resources", "ships", "starshards", "salvageModule", "blackHole", "nothing", "miniPlanet", "newPirateBase", "newAlienBase"]);

const ALIEN_AMBUSH_FLAVOR = "Something vast stirred beyond the sensor range.";

type Raw = Partial<ExpeditionReport> & Record<string, unknown>;

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function coordsOf(value: unknown): Coordinates | null {
  const c = value as Partial<Coordinates> | null | undefined;
  if (!c || typeof c !== "object") return null;
  if (![c.galaxy, c.system, c.slot].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  return { galaxy: c.galaxy as number, system: c.system as number, slot: c.slot as number };
}

function resultOf(outcome: unknown): AmbushResult | null {
  if (outcome === "attacker_win") return "win";
  if (outcome === "defender_win") return "loss";
  if (outcome === "draw") return "draw";
  return null;
}

/** Older ambush reports kept the result only in the summary text. */
function resultFromSummary(summary: string): AmbushResult | null {
  const m = /ambush battle\s*[—-]\s*(attacker_win|defender_win|draw)/i.exec(summary);
  return m ? resultOf(m[1]!.toLowerCase()) : null;
}

function foundResources(cargo: unknown): ExpeditionFoundResource[] {
  const bag = (cargo ?? {}) as Partial<Resources>;
  const rows: ExpeditionFoundResource[] = [];
  const add = (key: ExpeditionFoundResource["key"], label: string) => {
    const amount = num(bag[key]);
    if (amount > 0) rows.push({ key, label, amount });
  };
  add("metal", "Metal");
  add("crystal", "Crystal");
  add("deuterium", "Deuterium");
  return rows;
}

/** Positive ship deltas are hulls that joined. Negative deltas are losses and are never listed. */
function foundShips(delta: unknown): ExpeditionFoundShip[] {
  const bag = (delta ?? {}) as Partial<Record<string, unknown>>;
  if (!bag || typeof bag !== "object") return [];
  const rows: ExpeditionFoundShip[] = [];
  for (const id of SHIP_ORDER) {
    const count = num(bag[id]);
    if (count > 0) rows.push({ id, name: SHIPS[id]?.name ?? id, count });
  }
  return rows;
}

/** Build cost of the hulls that joined, from the game ship catalog. */
export function joinedShipValue(ships: readonly ExpeditionFoundShip[]): Resources {
  const total: Resources = { metal: 0, crystal: 0, deuterium: 0 };
  for (const row of ships) {
    const cost = SHIPS[row.id]?.cost;
    if (!cost || !(row.count > 0)) continue;
    total.metal += num(cost.metal) * row.count;
    total.crystal += num(cost.crystal) * row.count;
    total.deuterium += num(cost.deuterium) * row.count;
  }
  return total;
}

function debrisOf(value: unknown): Resources | null {
  const bag = (value ?? {}) as Partial<Resources>;
  const debris = { metal: Math.max(0, num(bag.metal)), crystal: Math.max(0, num(bag.crystal)), deuterium: Math.max(0, num(bag.deuterium)) };
  return debris.metal + debris.crystal + debris.deuterium > 0 ? debris : null;
}

export function expeditionCardModel(input: ExpeditionReport | Raw | null | undefined): ExpeditionCardModel {
  const r = (input ?? {}) as Raw;
  const summary = typeof r.summary === "string" ? r.summary : "";
  const kind = typeof r.kind === "string" ? r.kind : "";
  const coords = coordsOf(r.targetCoords);
  const reportId = typeof r.ambushReportId === "string" && r.ambushReportId.trim() ? r.ambushReportId.trim() : null;
  const storedResult = resultOf(r.ambushOutcome);

  const rival = /rival expedition fleet/i.test(summary);
  const alienAmbush = /alien ambush/i.test(summary);
  const pirateAmbush = /pirate ambush/i.test(summary);
  const ambushed = rival || alienAmbush || pirateAmbush || storedResult !== null || reportId !== null || kind === "pirates";

  let outcome: ExpeditionCardOutcome;
  if (r.firstLaunch === true) outcome = "derelict";
  else if (rival) outcome = "rivalEncounter";
  else if (ambushed) outcome = "ambush";
  else if (STORED_KINDS.has(kind)) outcome = kind as ExpeditionCardOutcome;
  else outcome = "nothing";

  const shipsFound = outcome === "blackHole" || outcome === "ambush" || outcome === "rivalEncounter" ? [] : foundShips(r.shipsDelta);
  const resources = foundResources(r.cargoGained);
  const starshards = Math.max(0, num(r.starshardsGained));

  let discovery: ExpeditionCardModel["discovery"] = null;
  let discoveryNote: string | null = null;
  if (outcome === "miniPlanet") {
    const c = coordsOf(r.miniCoords);
    if (c) discovery = { label: "Mini planet", coords: c };
    else discoveryNote = "The drift signature faded before the coordinates locked.";
  } else if (outcome === "newPirateBase" || outcome === "newAlienBase") {
    const c = coordsOf(r.newBaseCoords);
    if (c) discovery = { label: outcome === "newPirateBase" ? "Pirate base" : "Alien base", coords: c };
  }
  const alienTrace = /Alien signal traced — (.+?) settled at (\d+):(\d+):(\d+)/.exec(summary);
  if (!discovery && alienTrace) {
    discovery = {
      label: "Alien base",
      coords: { galaxy: Number(alienTrace[2]), system: Number(alienTrace[3]), slot: Number(alienTrace[4]) },
    };
  }

  let moduleNote: string | null = null;
  if (outcome === "salvageModule") {
    moduleNote = /faded/i.test(summary)
      ? "The module signature faded before it could be installed."
      : summary.replace(/^Salvage module (recovered|extended):\s*/i, (_m, verb: string) =>
          verb.toLowerCase() === "extended" ? "Extended: " : "Recovered: ",
        ) || null;
  }

  const ambush = ambushed && outcome !== "derelict"
    ? {
        result: storedResult ?? resultFromSummary(summary),
        reportId,
        foe: rival ? ("rival" as const) : alienAmbush ? ("aliens" as const) : ("pirates" as const),
      }
    : null;

  const debris = debrisOf(r.debrisCreated);
  const debrisCoords = debris && coords ? { galaxy: coords.galaxy, system: coords.system, slot: 16 } : null;

  const knownKind = STORED_KINDS.has(kind) || kind === "";
  const legacyNote = !knownKind && summary ? summary : null;

  let flavor = EXPEDITION_CARD_FLAVOR[outcome];
  if (outcome === "ambush" && alienAmbush) flavor = ALIEN_AMBUSH_FLAVOR;

  return {
    id: typeof r.id === "string" ? r.id : "",
    at: num(r.at),
    coords,
    outcome,
    label: EXPEDITION_CARD_LABELS[outcome],
    flavor,
    resources,
    starshards,
    shipsFound,
    shipValue: joinedShipValue(shipsFound),
    moduleNote,
    discovery,
    discoveryNote,
    ambush,
    debris,
    debrisCoords,
    story: outcome === "derelict" ? summary || null : null,
    legacyNote,
  };
}
