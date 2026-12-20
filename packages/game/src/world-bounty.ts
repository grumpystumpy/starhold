import { coordDistance } from "./formulas-travel.js";
import type {
  AlienBase,
  BountyBoardView,
  BountySlotState,
  BountySlotView,
  Coordinates,
  LoopReward,
  PirateBase,
  PlayerBountyBoard,
  PlayerState,
  UniverseState,
} from "./types.js";
import { grantStarshards, storageForPlanet, utcDayKey } from "./world-boosts.js";
import { addCargoToPlanet } from "./world-tick.js";

export type BountyActionResult =
  | { ok: true }
  | { ok: false; error: string };

const NEIGHBORHOOD = 8;

function fnv1a(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function nextUtcDayStart(now: number): number {
  const date = new Date(now);
  return Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + 1,
  );
}

function dayStartMs(dayKey: string): number {
  const [year, month, day] = dayKey.split("-").map(Number);
  if (!year || !month || !day) return 0;
  return Date.UTC(year, month - 1, day);
}

function threatForLevel(level: number): "low" | "medium" | "high" {
  if (level >= 50) return "high";
  if (level >= 15) return "medium";
  return "low";
}

function bountyBonus(
  kind: "pirate" | "alien",
  tier: number,
  slotIndex: number,
): LoopReward {
  const t = Math.max(1, Math.floor(tier));
  const baseShards = kind === "alien" ? 25 : 15;
  return {
    starshards: baseShards + t * 2 + slotIndex * 5,
    metal: 1_500 * t,
    crystal: 750 * t,
    deuterium: 300 * t,
  };
}

interface Candidate {
  kind: "pirate" | "alien";
  id: string;
  name: string;
  coords: Coordinates;
  tier: number;
}

function livingCandidates(universe: UniverseState, dayStart: number): Candidate[] {
  const out: Candidate[] = [];
  const keep = (destroyedAt: number | null | undefined) =>
    destroyedAt == null || destroyedAt >= dayStart;
  for (const base of Object.values(universe.pirateBases ?? {})) {
    if (!base || base.seasonalBoss || !keep(base.destroyedAt)) continue;
    out.push({
      kind: "pirate",
      id: base.id,
      name: base.name,
      coords: base.coords,
      tier: base.level ?? base.tier ?? 0,
    });
  }
  for (const base of Object.values(universe.alienBases ?? {})) {
    if (!base || !keep(base.destroyedAt)) continue;
    out.push({
      kind: "alien",
      id: base.id,
      name: base.name,
      coords: base.coords,
      tier: base.level ?? base.tier ?? 0,
    });
  }
  return out;
}

function originCoords(universe: UniverseState, player: PlayerState): Coordinates {
  const planet =
    universe.planets[player.activePlanetId] ??
    universe.planets[player.homePlanetId];
  return planet?.coords ?? { galaxy: 1, system: 1, slot: 1 };
}

/**
 * 2 or 3 targets (fewer if the neighborhood is smaller), stable for the
 * UTC day, player, and universe seed. Picked from the nearest pirate and
 * alien bases, excluding the seasonal mothership. A base destroyed earlier
 * the same UTC day stays in the pool so another commander's kill does not
 * reshuffle a board that has not been saved yet.
 */
export function pickBountySlots(
  universe: UniverseState,
  player: PlayerState,
  dayKey: string,
): BountySlotState[] {
  const origin = originCoords(universe, player);
  const ranked = livingCandidates(universe, dayStartMs(dayKey))
    .map((row) => ({
      row,
      distance: coordDistance(origin, row.coords),
    }))
    .sort(
      (a, b) =>
        a.distance - b.distance ||
        (a.row.kind === b.row.kind ? 0 : a.row.kind === "pirate" ? -1 : 1) ||
        a.row.id.localeCompare(b.row.id),
    )
    .slice(0, NEIGHBORHOOD);
  if (ranked.length === 0) return [];
  const hash = fnv1a(
    `${universe.seed ?? universe.id}:${player.id}:${dayKey}`,
  );
  const want = Math.min(ranked.length, 2 + (hash % 2));
  const start = hash % ranked.length;
  const picked: BountySlotState[] = [];
  const used = new Set<number>();
  for (let i = 0; i < want; i++) {
    const index = (start + i) % ranked.length;
    if (used.has(index)) break;
    used.add(index);
    const row = ranked[index]!.row;
    picked.push({
      slot: picked.length,
      kind: row.kind,
      baseId: row.id,
      name: row.name,
      coords: { ...row.coords },
      tier: row.tier,
      threat: threatForLevel(row.tier),
      bonus: bountyBonus(row.kind, row.tier, picked.length),
    });
  }
  return picked;
}

function normalizeBoard(board: PlayerBountyBoard): PlayerBountyBoard {
  if (!Array.isArray(board.slots)) board.slots = [];
  if (!board.completed || typeof board.completed !== "object") board.completed = {};
  if (!board.claimed || typeof board.claimed !== "object") board.claimed = {};
  return board;
}

const transientBoards = new WeakMap<PlayerState, PlayerBountyBoard>();

/** Stamp today's board onto the player. A new UTC day replaces slots, completions, and claims. */
export function ensureBountyBoard(
  universe: UniverseState,
  player: PlayerState,
  now: number,
): PlayerBountyBoard {
  const dayKey = utcDayKey(now);
  const existing = player.bountyBoard;
  if (existing && existing.dayKey === dayKey) {
    return normalizeBoard(existing);
  }
  const board: PlayerBountyBoard = {
    dayKey,
    slots: pickBountySlots(universe, player, dayKey),
    completed: {},
    claimed: {},
  };
  player.bountyBoard = board;
  universe.players[player.id] = player;
  transientBoards.set(player, board);
  return board;
}

/**
 * Today's board for a read. Uses the saved snapshot when this UTC day was
 * already frozen by a clear or a claim. Otherwise rebuilds it and remembers
 * the result for this player object only (not serialized).
 */
function boardForRead(
  universe: UniverseState,
  player: PlayerState,
  now: number,
): PlayerBountyBoard {
  const dayKey = utcDayKey(now);
  const existing = player.bountyBoard;
  if (existing && existing.dayKey === dayKey && Array.isArray(existing.slots)) {
    return existing;
  }
  const cached = transientBoards.get(player);
  if (cached && cached.dayKey === dayKey) return cached;
  const board: PlayerBountyBoard = {
    dayKey,
    slots: pickBountySlots(universe, player, dayKey),
    completed: {},
    claimed: {},
  };
  transientBoards.set(player, board);
  return board;
}

/** ETag material so a lost target refreshes without a player write. */
export function bountyPollStamp(
  universe: UniverseState,
  player: PlayerState,
  now: number,
): string {
  const board = boardForRead(universe, player, now);
  let text = board.dayKey;
  for (const slot of board.slots) {
    const base =
      slot.kind === "pirate"
        ? universe.pirateBases?.[slot.baseId]
        : universe.alienBases?.[slot.baseId];
    const key = String(slot.slot);
    text += `|${key}:${slot.baseId}:${base?.destroyedAt ?? 0}:${board.completed?.[key] ?? 0}:${board.claimed?.[key] ?? 0}`;
  }
  return text;
}

/**
 * Mark a listed bounty cleared when this commander destroys that base.
 * Call while the base is still living if today's board has not been
 * stamped yet, then call again after the destroy — the second call keeps
 * the same board and records the slot.
 */
export function noteBountyClear(
  universe: UniverseState,
  player: PlayerState,
  baseId: string,
  kind: "pirate" | "alien",
  now: number,
): void {
  const board = ensureBountyBoard(universe, player, now);
  if (!board.completed) board.completed = {};
  for (const slot of board.slots) {
    if (slot.baseId !== baseId || slot.kind !== kind) continue;
    const key = String(slot.slot);
    if (board.completed[key] == null) board.completed[key] = now;
  }
  player.bountyBoard = board;
  universe.players[player.id] = player;
}

function slotStatus(
  universe: UniverseState,
  board: PlayerBountyBoard,
  slot: BountySlotState,
): BountySlotView["status"] {
  const key = String(slot.slot);
  if (board.completed?.[key] != null) return "cleared";
  const base: PirateBase | AlienBase | undefined =
    slot.kind === "pirate"
      ? universe.pirateBases?.[slot.baseId]
      : universe.alienBases?.[slot.baseId];
  if (!base || base.destroyedAt != null) return "lost";
  return "open";
}

export function bountyBoardView(
  universe: UniverseState,
  player: PlayerState,
  now: number,
): BountyBoardView {
  const board = boardForRead(universe, player, now);
  const slots: BountySlotView[] = (board.slots ?? []).map((slot) => {
    const key = String(slot.slot);
    const claimed = board.claimed?.[key] != null;
    const status = slotStatus(universe, board, slot);
    return {
      ...slot,
      coords: { ...slot.coords },
      bonus: { ...slot.bonus },
      status,
      claimed,
      canClaim: status === "cleared" && !claimed,
    };
  });
  return {
    dayKey: board.dayKey,
    resetsAt: nextUtcDayStart(now),
    slots,
  };
}

function fmtInt(n: number): string {
  return Math.floor(n).toLocaleString("en-US");
}

/**
 * Pay one slot's bonus once per UTC day. A repeat call does not pay again.
 * A day roll happens before the claim is judged.
 */
export function settleBountyClaim(
  universe: UniverseState,
  playerId: string,
  slotIndex: number,
  now = Date.now(),
): BountyActionResult {
  const player = universe.players[playerId];
  if (!player) return { ok: false, error: "Unknown player." };
  if (!Number.isInteger(slotIndex) || slotIndex < 0) {
    return { ok: false, error: "Unknown bounty slot." };
  }
  const board = ensureBountyBoard(universe, player, now);
  const slot = board.slots.find((row) => row.slot === slotIndex);
  if (!slot) return { ok: false, error: "Unknown bounty slot." };
  const key = String(slot.slot);
  if (board.claimed?.[key] != null) {
    return { ok: false, error: "Bounty already claimed today." };
  }
  if (board.completed?.[key] == null) {
    return { ok: false, error: "Clear that bounty base first." };
  }
  const reward = slot.bonus;
  const planet =
    universe.planets[player.activePlanetId] ??
    universe.planets[player.homePlanetId] ??
    null;
  if (!planet) return { ok: false, error: "Planet missing." };
  const caps = storageForPlanet(universe, planet, now);
  const room = {
    metal: caps.metal - planet.resources.metal,
    crystal: caps.crystal - planet.resources.crystal,
    deuterium: caps.deuterium - planet.resources.deuterium,
  };
  if (
    reward.metal > room.metal ||
    reward.crystal > room.crystal ||
    reward.deuterium > room.deuterium
  ) {
    return {
      ok: false,
      error: `Not enough storage for ${fmtInt(reward.metal)} metal, ${fmtInt(reward.crystal)} crystal, and ${fmtInt(reward.deuterium)} deuterium. Upgrade vaults, then claim.`,
    };
  }
  if (!board.claimed) board.claimed = {};
  board.claimed[key] = now;
  if (reward.starshards > 0) grantStarshards(player, reward.starshards);
  addCargoToPlanet(
    universe,
    planet,
    {
      metal: reward.metal,
      crystal: reward.crystal,
      deuterium: reward.deuterium,
    },
    now,
  );
  universe.planets[planet.id] = planet;
  player.bountyBoard = board;
  universe.players[player.id] = player;
  return { ok: true };
}
