/**
 * Compact MCP tools. Actions call the same game functions as the web routes.
 */
import { createHash } from "node:crypto";
import {
  BUILDINGS,
  DEFENSE_ORDER,
  DEFENSES,
  RESEARCH_ORDER,
  SHIP_ORDER,
  SHIPS,
  allianceBonusesForPlayer,
  canAfford,
  cancelQueueItem,
  classBonuses,
  defenseCost,
  defenseUnitBuildSeconds,
  launchFleet,
  levelBonuses,
  buildingUpgradeSeconds,
  naniteFactoryLevel,
  playerBoosts,
  playerView,
  unreadEventCount,
  previewBuildingUpgrade,
  previewResearchUpgrade,
  queueBuildingUpgrade,
  queueDefenseBuild,
  queueResearch,
  queueShipBuild,
  researchUpgradeSeconds,
  scaleResourceCost,
  shipClassAllowed,
  shipCost,
  shipResearchReqMet,
  shipUnitBuildSeconds,
  yardQueueCap,
  type BuildingId,
  type Coordinates,
  type DefenseId,
  type FleetShips,
  type MissionType,
  type PlayerState,
  type QueueKind,
  type ResearchId,
  type Resources,
  type ShipId,
  type UniverseState,
} from "@starhold/game";

export const AGENT_ACT_MAX = 10;
export const AGENT_REPORT_PAGE = 8;

const STATE_INCLUDE = {
  galaxy: false,
  messages: true,
  highscores: false,
  roster: false,
  shop: false,
  alliances: false,
} as const;

function floorRes(value: Resources): { m: number; c: number; d: number } {
  return {
    m: Math.floor(value.metal),
    c: Math.floor(value.crystal),
    d: Math.floor(value.deuterium),
  };
}

function secsLeft(completesAt: number | null | undefined, now: number): number {
  if (completesAt == null) return 0;
  return Math.max(0, Math.ceil((completesAt - now) / 1000));
}

export interface CompactState {
  t: number;
  etag: string;
  p: string;
  n: string;
  pl: string;
  r: { m: number; c: number; d: number };
  s: { m: number; c: number; d: number };
  e: { f: number; p: number; u: number };
  q: {
    b: Array<{ id: string; qid: string; lv: number; sec: number }>;
    r: Array<{ id: string; qid: string; lv: number; sec: number }>;
    s: Array<{ id: string; qid: string; n: number; sec: number }>;
    d: Array<{ id: string; qid: string; n: number; sec: number }>;
  };
  f: Array<{ id: string; m: string; ph: string; eta: number; to: string }>;
  msg: number;
  th: Array<{ id: string; m: string; eta: number }>;
}

export function compactStateFromView(
  view: ReturnType<typeof playerView>,
): CompactState {
  const now = view.now;
  const planet = view.planet;
  const body = {
    t: now,
    p: view.player.id,
    n: view.player.name,
    pl: planet.id,
    r: floorRes(planet.resources),
    s: floorRes(view.economy.storage),
    e: {
      f: Number(view.economy.energy.factor.toFixed(3)),
      p: Math.floor(view.economy.energy.produced),
      u: Math.floor(view.economy.energy.used),
    },
    q: {
      b: (planet.buildQueue ?? []).map((item) => ({
        id: item.buildingId,
        qid: item.id,
        lv: item.targetLevel,
        sec: secsLeft(item.completesAt, now),
      })),
      r: (view.player.researchQueue ?? []).map((item) => ({
        id: item.researchId,
        qid: item.id,
        lv: item.targetLevel,
        sec: secsLeft(item.completesAt, now),
      })),
      s: (planet.shipQueue ?? []).map((item) => ({
        id: item.shipId,
        qid: item.id,
        n: item.count,
        sec: secsLeft(item.completesAt, now),
      })),
      d: (planet.defenseQueue ?? []).map((item) => ({
        id: item.defenseId,
        qid: item.id,
        n: item.count,
        sec: secsLeft(item.completesAt, now),
      })),
    },
    f: (view.fleets ?? [])
      .filter((fleet) => fleet.ownerPlayerId === view.player.id)
      .map((fleet) => ({
        id: fleet.id,
        m: fleet.mission,
        ph: fleet.phase,
        eta: secsLeft(fleet.arrivesAt, now),
        to: `${fleet.targetCoords.galaxy}:${fleet.targetCoords.system}:${fleet.targetCoords.slot}`,
      })),
    msg: unreadEventCount(view.player),
    th: (view.hostileInbound ?? []).map((fleet) => ({
      id: fleet.id,
      m: fleet.mission,
      eta: secsLeft(fleet.arrivesAt, now),
    })),
  };
  const etag = createHash("sha256")
    .update(JSON.stringify({ ...body, t: 0 }))
    .digest("hex")
    .slice(0, 16);
  return { ...body, etag };
}

export function getAgentState(
  universe: UniverseState,
  playerId: string,
  since?: string,
): CompactState | { unchanged: true; t: number; etag: string } {
  const view = playerView(universe, playerId, Date.now(), undefined, undefined, {
    include: STATE_INCLUDE,
  });
  const compact = compactStateFromView(view);
  if (since && since === compact.etag) {
    return { unchanged: true, t: compact.t, etag: compact.etag };
  }
  return compact;
}

function optionRow(
  id: string,
  cost: Resources,
  sec: number,
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  return { id, c: floorRes(cost), sec: Math.max(0, Math.ceil(sec)), ...extra };
}

export function getAgentOptions(
  universe: UniverseState,
  playerId: string,
  opts?: { planetId?: string; all?: boolean },
): Record<string, unknown> {
  const now = Date.now();
  const view = playerView(universe, playerId, now, undefined, undefined, {
    include: STATE_INCLUDE,
  });
  const player = universe.players[playerId] as PlayerState;
  const wanted = opts?.planetId || player.activePlanetId || player.homePlanetId;
  const planet =
    (player.planetIds.includes(wanted) ? universe.planets[wanted] : undefined) ??
    view.planet;
  const affordableOnly = opts?.all !== true;
  const ally = allianceBonusesForPlayer(universe, player.id);
  const lb = levelBonuses(player.level ?? 1);
  const cls = classBonuses(player.playerClass?.classId);
  const buildings: Record<string, unknown>[] = [];
  for (const id of Object.keys(BUILDINGS) as BuildingId[]) {
    const preview = previewBuildingUpgrade(planet, player, id, now, {
      costMult: ally.buildingCost,
      fieldMods: {
        homePlanetId: player.homePlanetId,
        colonyFields: cls.colonyFields,
        colonyFieldMult: ally.colonyFieldMult,
      },
    });
    if (!preview.ok && affordableOnly) continue;
    if (!preview.ok && preview.error === "Unknown building.") continue;
    const naniteLevel =
      id === "chronoLathe" ? 0 : naniteFactoryLevel(planet);
    const rigLevel =
      id === "chronoLathe" || id === "rigFoundry"
        ? 0
        : (planet.buildings.rigFoundry ?? 0);
    const seconds =
      (buildingUpgradeSeconds(id, preview.current, naniteLevel, rigLevel) *
        lb.buildTime *
        cls.buildingBuildTime *
        ally.buildingTime) /
      universe.speed;
    buildings.push(
      optionRow(id, preview.cost, seconds, {
        lv: preview.current + 1,
        ok: preview.ok,
        ...(preview.ok ? {} : { err: preview.error }),
      }),
    );
  }
  let lab = 0;
  for (const id of player.planetIds) {
    lab = Math.max(lab, universe.planets[id]?.buildings.researchLab ?? 0);
  }
  const localLab = planet.buildings.researchLab ?? 0;
  const linkedLab = localLab;
  const research: Record<string, unknown>[] = [];
  for (const id of RESEARCH_ORDER) {
    const preview = previewResearchUpgrade(player, planet, id, lab, now, localLab);
    if (!preview.ok && affordableOnly) continue;
    const seconds =
      researchUpgradeSeconds(id, preview.current, linkedLab) / universe.speed;
    research.push(
      optionRow(id, preview.cost, seconds, {
        lv: preview.current + 1,
        ok: preview.ok,
        ...(preview.ok ? {} : { err: preview.error }),
      }),
    );
  }
  const yard = planet.buildings.shipyard ?? 0;
  const nanite = naniteFactoryLevel(planet);
  const rig = planet.buildings.rigFoundry ?? 0;
  const ships: Record<string, unknown>[] = [];
  const yardCap = yardQueueCap(player, now);
  for (const id of SHIP_ORDER) {
    const def = SHIPS[id];
    const cost = scaleResourceCost(shipCost(id, 1), ally.shipCost);
    const req = shipResearchReqMet(id, player.research);
    const classOk = shipClassAllowed(id, player.playerClass?.classId ?? null);
    const yardOk = yard >= def.shipyardLevel;
    const queueOk = planet.shipQueue.length < yardCap;
    const afford = canAfford(planet.resources, cost);
    const ok = yardOk && classOk && req.ok && queueOk && afford;
    if (!ok && affordableOnly) continue;
    const unit =
      (shipUnitBuildSeconds(id, yard, nanite, rig, planet.buildings.anomalyForge ?? 0) *
        lb.shipBuild *
        cls.shipBuildTime *
        ally.shipTime) /
      universe.speed /
      Math.max(1, playerBoosts(player, now).shipyardSpeed);
    ships.push(
      optionRow(id, cost, unit, {
        ok,
        ...(ok
          ? {}
          : {
              err: !yardOk
                ? `Needs Shipyard level ${def.shipyardLevel}`
                : !classOk
                  ? "Class exclusive hull."
                  : !req.ok
                    ? req.error
                    : !queueOk
                      ? "Ship queue is full."
                      : "Not enough resources.",
            }),
      }),
    );
  }
  const defenses: Record<string, unknown>[] = [];
  for (const id of DEFENSE_ORDER) {
    const def = DEFENSES[id];
    const cost = defenseCost(id, 1);
    const yardOk = yard >= def.shipyardLevel;
    const queueOk = planet.defenseQueue.length < yardCap;
    const afford = canAfford(planet.resources, cost);
    const ok = yardOk && queueOk && afford;
    if (!ok && affordableOnly) continue;
    const unit =
      (defenseUnitBuildSeconds(id, yard, nanite, rig) *
        lb.shipBuild *
        cls.defenseBuildTime) /
      universe.speed;
    defenses.push(
      optionRow(id, cost, unit, {
        ok,
        ...(ok
          ? {}
          : {
              err: !yardOk
                ? `Needs Shipyard level ${def.shipyardLevel}`
                : !queueOk
                  ? "Defense queue is full."
                  : "Not enough resources.",
            }),
      }),
    );
  }
  return {
    pl: planet.id,
    r: floorRes(planet.resources),
    b: buildings,
    research,
    ships,
    defenses,
  };
}

export interface AgentActItem {
  a?: string;
  id?: string;
  n?: number;
  planetId?: string;
  kind?: string;
  itemId?: string;
  mission?: string;
  ships?: Partial<FleetShips>;
  cargo?: Partial<Resources>;
  targetPlanetId?: string;
  targetCoords?: Coordinates;
  originPlanetId?: string;
}

export interface AgentActResult {
  i: number;
  ok: boolean;
  err?: string;
}

function asCount(value: unknown): number {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1) return value;
  return 1;
}

export function runAgentActions(
  universe: UniverseState,
  playerId: string,
  actions: AgentActItem[],
): AgentActResult[] {
  const now = Date.now();
  const out: AgentActResult[] = [];
  for (let i = 0; i < actions.length; i++) {
    const item = actions[i] ?? {};
    const kind = item.a ?? "";
    let result: { ok: true } | { ok: false; error: string };
    switch (kind) {
      case "build": {
        if (!item.id) {
          result = { ok: false, error: "building id required." };
          break;
        }
        result = queueBuildingUpgrade(
          universe,
          playerId,
          item.id as BuildingId,
          now,
          item.planetId,
        );
        break;
      }
      case "research": {
        if (!item.id) {
          result = { ok: false, error: "research id required." };
          break;
        }
        result = queueResearch(
          universe,
          playerId,
          item.id as ResearchId,
          now,
          item.planetId,
        );
        break;
      }
      case "ship": {
        if (!item.id) {
          result = { ok: false, error: "ship id required." };
          break;
        }
        result = queueShipBuild(
          universe,
          playerId,
          item.id as ShipId,
          asCount(item.n),
          now,
          item.planetId,
        );
        break;
      }
      case "defense": {
        if (!item.id) {
          result = { ok: false, error: "defense id required." };
          break;
        }
        result = queueDefenseBuild(
          universe,
          playerId,
          item.id as DefenseId,
          asCount(item.n),
          now,
          item.planetId,
        );
        break;
      }
      case "fleet": {
        if (!item.mission) {
          result = { ok: false, error: "mission required." };
          break;
        }
        result = launchFleet(universe, {
          playerId,
          mission: item.mission as MissionType,
          ships: item.ships ?? {},
          targetPlanetId: item.targetPlanetId,
          targetCoords: item.targetCoords,
          cargo: item.cargo,
          originPlanetId: item.originPlanetId ?? item.planetId,
        });
        break;
      }
      case "cancel": {
        if (!item.kind || !item.itemId) {
          result = { ok: false, error: "kind and itemId required." };
          break;
        }
        result = cancelQueueItem(universe, playerId, {
          kind: item.kind as QueueKind,
          itemId: item.itemId,
          planetId: item.planetId,
        });
        break;
      }
      default:
        result = { ok: false, error: "Unknown action." };
    }
    out.push(result.ok ? { i, ok: true } : { i, ok: false, err: result.error });
  }
  return out;
}

export function getAgentReports(
  universe: UniverseState,
  playerId: string,
  opts?: { kind?: string; page?: number },
): Record<string, unknown> {
  const view = playerView(universe, playerId, Date.now(), undefined, undefined, {
    include: STATE_INCLUDE,
  });
  const page = Math.max(0, Math.floor(opts?.page ?? 0));
  const kind = opts?.kind ?? "battle";
  const slice = <T,>(rows: T[]): T[] =>
    rows.slice(page * AGENT_REPORT_PAGE, page * AGENT_REPORT_PAGE + AGENT_REPORT_PAGE);
  if (kind === "spy") {
    const rows = [...(view.spyReports ?? [])].sort((a, b) => b.at - a.at);
    return {
      kind,
      page,
      n: rows.length,
      rows: slice(rows).map((row) => ({
        id: row.id,
        at: row.at,
        to: `${row.targetCoords.galaxy}:${row.targetCoords.system}:${row.targetCoords.slot}`,
        d: row.detail,
        s: row.summary,
      })),
    };
  }
  if (kind === "expedition") {
    const rows = [...(view.expeditionReports ?? [])].sort((a, b) => b.at - a.at);
    return {
      kind,
      page,
      n: rows.length,
      rows: slice(rows).map((row) => ({
        id: row.id,
        at: row.at,
        k: row.kind,
        s: row.summary,
      })),
    };
  }
  const rows = [...(view.reports ?? [])].sort((a, b) => b.at - a.at);
  return {
    kind: "battle",
    page,
    n: rows.length,
    rows: slice(rows).map((row) => ({
      id: row.id,
      at: row.at,
      out: row.outcome,
      loot: floorRes(row.loot),
      s: row.summary,
    })),
  };
}
