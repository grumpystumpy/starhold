import {
  allianceBonusesForPlayer,
  allianceRecruitingDirectory,
  classBonuses,
  classCatalog,
  economySnapshot,
  empirePoints,
  friendsSnapshot,
  galaxyViewFor,
  highscoresBoard,
  isNewbieBonusActive,
  levelBonuses,
  listAllianceChat,
  listAllianceIntel,
  listAllianceMarkers,
  listPlayerTradeOffers,
  NEWBIE_PRODUCTION_MULT,
  playerBoosts,
  playerView,
  type UniverseState,
} from "@starhold/game";
import { listAllianceMail } from "./alliance-mail.js";
import { listCommanderMail } from "./commander-mail.js";
import { currentScope } from "./request-context.js";
import { listPendingPush } from "./push-store.js";
import { readVapidMaterial } from "./push-vapid.js";
import { readCategoryHighscores, readPublicLobby } from "./row-store.js";
import type { CompactState } from "./agent-tools.js";

export const AGENT_STATE_SECTIONS = [
  "planets",
  "research",
  "fleets",
  "galaxy",
  "highscores",
  "messages",
  "alliance",
  "market",
  "goals",
  "officers",
] as const;

export type AgentStateSection = (typeof AGENT_STATE_SECTIONS)[number];

const DETAIL_INCLUDE = {
  galaxy: true,
  messages: true,
  highscores: true,
  roster: true,
  shop: true,
  alliances: true,
} as const;

function floorRes(value: { metal: number; crystal: number; deuterium: number }) {
  return {
    m: Math.floor(value.metal),
    c: Math.floor(value.crystal),
    d: Math.floor(value.deuterium),
  };
}

function nonzero(stock: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(stock ?? {})) {
    if (n) out[id] = n;
  }
  return out;
}

export function parseStateSections(raw: unknown): AgentStateSection[] {
  if (!Array.isArray(raw)) return [];
  const wanted = new Set(AGENT_STATE_SECTIONS);
  const out: AgentStateSection[] = [];
  for (const item of raw) {
    if (typeof item === "string" && wanted.has(item as AgentStateSection)) {
      out.push(item as AgentStateSection);
    }
  }
  return out;
}

export function detailSectionsFromView(
  universe: UniverseState,
  playerId: string,
  sections: AgentStateSection[],
  opts?: { galaxy?: number; system?: number; planetId?: string },
): Record<string, unknown> {
  const now = Date.now();
  const player = universe.players[playerId];
  if (!player) throw new Error("Unknown player.");
  const home = universe.planets[player.homePlanetId];
  const galaxy = opts?.galaxy ?? home?.coords.galaxy;
  const system = opts?.system ?? home?.coords.system;
  const view = playerView(universe, playerId, now, galaxy, system, {
    include: DETAIL_INCLUDE,
  });
  const want = new Set(sections);
  const out: Record<string, unknown> = {};
  if (want.has("planets")) {
    const boosts = playerBoosts(player, now);
    const lb = levelBonuses(player.level ?? 1);
    const cls = classBonuses(player.playerClass?.classId);
    const ally = allianceBonusesForPlayer(universe, player.id);
    const mineOutput =
      lb.production *
      boosts.mineOutput *
      cls.mineOutput *
      ally.mineOutput *
      (isNewbieBonusActive(universe, player, now) ? NEWBIE_PRODUCTION_MULT : 1);
    const energyOutput = boosts.energyOutput * cls.energyOutput;
    out.planets = player.planetIds
      .map((id) => universe.planets[id])
      .filter((planet): planet is NonNullable<typeof planet> => planet != null)
      .map((planet) => {
        const owned = view.ownedPlanets.find((row) => row.id === planet.id);
        const snap = economySnapshot(
          planet,
          universe.speed,
          player.research.energyTech ?? 0,
          { mineOutput, energyOutput },
          player.research,
        );
        const production =
          planet.id === view.planet.id
            ? view.economy.productionPerHour
            : snap.productionPerHour;
        return {
          id: planet.id,
          n: planet.name,
          k: planet.kind,
          c: planet.coords,
          home: planet.id === player.homePlanetId,
          active: planet.id === player.activePlanetId,
          r: floorRes(planet.resources),
          pr: floorRes(production),
          e: {
            f: Number((owned?.energyFactor ?? 1).toFixed(3)),
            p: Math.floor(owned?.energyProduced ?? 0),
            u: Math.floor(owned?.energyUsed ?? 0),
          },
          b: nonzero(planet.buildings),
          sh: nonzero(planet.ships),
          df: nonzero(planet.defenses),
          q: {
            b: planet.buildQueue.map((item) => ({
              id: item.buildingId,
              qid: item.id,
              lv: item.targetLevel,
            })),
            s: planet.shipQueue.map((item) => ({
              id: item.shipId,
              qid: item.id,
              n: item.count,
            })),
            d: planet.defenseQueue.map((item) => ({
              id: item.defenseId,
              qid: item.id,
              n: item.count,
            })),
          },
        };
      });
  }
  if (want.has("research")) {
    out.research = {
      lv: { ...player.research },
      q: (player.researchQueue ?? []).map((item) => ({
        id: item.researchId,
        qid: item.id,
        lv: item.targetLevel,
      })),
    };
  }
  if (want.has("fleets")) {
    out.fleets = (view.fleets ?? [])
      .filter((fleet) => fleet.ownerPlayerId === playerId)
      .map((fleet) => ({
        id: fleet.id,
        m: fleet.mission,
        ph: fleet.phase,
        from: fleet.originPlanetId,
        to: `${fleet.targetCoords.galaxy}:${fleet.targetCoords.system}:${fleet.targetCoords.slot}`,
        ships: nonzero(fleet.ships),
        cargo: floorRes(fleet.cargo),
        arrivesAt: fleet.arrivesAt,
      }));
  }
  if (want.has("galaxy")) {
    const g = galaxy ?? 1;
    const s = system ?? 1;
    out.galaxy = galaxyViewFor(universe, playerId, g, s, now);
  }
  if (want.has("highscores")) {
    const board = view.highscores.length ? view.highscores : highscoresBoard(universe);
    const mine = board.find((row) => row.playerId === playerId);
    out.highscores = {
      points: mine?.points ?? empirePoints(universe, player),
      rank: mine?.rank ?? null,
      rows: board.slice(0, 20).map((row) => ({
        rank: row.rank,
        name: row.name,
        points: row.points,
      })),
    };
  }
  if (want.has("messages")) {
    out.messages = {
      events: (player.eventLog ?? []).slice(0, 20).map((row) => ({
        id: row.id,
        kind: row.kind,
        title: row.title,
        read: row.readAt != null,
      })),
      reports: (view.reports ?? []).slice(0, 8).map((row) => ({
        id: row.id,
        out: row.outcome,
        s: row.summary,
      })),
    };
  }
  if (want.has("alliance")) {
    out.alliance = view.alliance;
    out.allianceDirectory = view.allianceDirectory;
  }
  if (want.has("market")) {
    out.market = listPlayerTradeOffers(
      universe,
      playerId,
      now,
      opts?.planetId || player.activePlanetId,
    );
  }
  if (want.has("goals")) {
    out.goals = view.goals;
    out.dailyChest = view.dailyChest ?? null;
    out.bountyBoard = view.bountyBoard ?? null;
    out.onboarding = view.onboarding ?? null;
  }
  if (want.has("officers")) {
    out.officers = view.officers;
    out.officerLevels = view.officerLevels;
    out.skillsUnlocked = view.skillsUnlocked;
    out.skillLevels = view.skillLevels;
  }
  return out;
}

export function attachStateSections(
  compact: CompactState,
  universe: UniverseState,
  playerId: string,
  sections: AgentStateSection[],
  opts?: { galaxy?: number; system?: number; planetId?: string },
): CompactState & Record<string, unknown> {
  if (!sections.length) return compact as CompactState & Record<string, unknown>;
  return { ...compact, ...detailSectionsFromView(universe, playerId, sections, opts) };
}

export async function getAgentView(
  universe: UniverseState,
  playerId: string,
  section: string,
  opts?: {
    galaxy?: number;
    system?: number;
    planetId?: string;
    since?: number;
    shareCode?: string;
  },
): Promise<Record<string, unknown>> {
  const db = currentScope()?.db;
  const now = Date.now();
  switch (section) {
    case "lobby": {
      if (!db) return { commanders: 0, top: [] };
      return { ...(await readPublicLobby(db)) };
    }
    case "universe": {
      return {
        now,
        id: universe.id,
        name: universe.name,
        speed: universe.speed,
        fleetSpeed: universe.fleetSpeed,
        players: Object.values(universe.players).map((p) => {
          const planet = universe.planets[p.homePlanetId];
          return {
            id: p.id,
            name: p.name,
            coords: planet?.coords ?? null,
            planetId: p.homePlanetId,
          };
        }),
      };
    }
    case "highscores": {
      if (!db) return { buildings: [], fleet: [], research: [], defense: [] };
      return { ...(await readCategoryHighscores(db)) };
    }
    case "market":
      return {
        ...listPlayerTradeOffers(universe, playerId, now, opts?.planetId),
      };
    case "alliance": {
      const view = playerView(universe, playerId, now, undefined, undefined, {
        include: DETAIL_INCLUDE,
      });
      return { alliance: view.alliance, directory: view.allianceDirectory };
    }
    case "allianceList":
      return { alliances: allianceRecruitingDirectory(universe, playerId) };
    case "allianceChat": {
      const result = listAllianceChat(universe, playerId, now, opts?.since);
      if (!result.ok) return { error: result.error };
      return { messages: result.messages };
    }
    case "allianceIntel": {
      const result = listAllianceIntel(universe, playerId);
      if (!result.ok) return { error: result.error };
      return { intel: result.intel };
    }
    case "allianceMarkers": {
      const result = listAllianceMarkers(universe, playerId);
      if (!result.ok) return { error: result.error };
      return { markers: result.markers };
    }
    case "allianceMail": {
      const result = await listAllianceMail(db, universe, playerId, opts?.since);
      if (!result.ok) return { error: result.error };
      return { messages: result.messages };
    }
    case "mail": {
      const result = await listCommanderMail(db, playerId, opts?.since);
      if (!result.ok) return { error: result.error };
      return { messages: result.messages };
    }
    case "friends": {
      const result = friendsSnapshot(universe, playerId);
      if (!result.ok) return { error: result.error };
      const { ok: _ok, ...payload } = result;
      return payload;
    }
    case "blocks": {
      const result = friendsSnapshot(universe, playerId);
      if (!result.ok) return { error: result.error };
      return { blocked: result.blocked };
    }
    case "classCatalog":
      return { classes: classCatalog() };
    case "me": {
      const player = universe.players[playerId];
      return {
        playerId,
        name: player?.name ?? null,
        activePlanetId: player?.activePlanetId ?? null,
      };
    }
    case "pushConfig": {
      const material = readVapidMaterial();
      if (!material) return { enabled: false, publicKey: null };
      return { enabled: true, publicKey: material.publicKey };
    }
    case "pushPending": {
      const alerts = await listPendingPush(db, playerId, now);
      return {
        alerts: alerts.map((row) => ({
          dedupeKey: row.dedupeKey,
          title: row.title,
          body: row.body,
        })),
      };
    }
    default:
      return { error: `Unknown view section ${section}` };
  }
}
