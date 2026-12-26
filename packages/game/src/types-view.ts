import type {
  AcsGroup,
  ActiveItemBuff,
  AsteroidField,
  BodyKind,
  BuildingId,
  BuildQueueItem,
  Coordinates,
  DefenseId,
  DefenseQueueItem,
  DefenseStock,
  FleetMission,
  FleetPreset,
  FleetShips,
  OccupationState,
  OfficerDef,
  OfficerId,
  OfficerState,
  AlienBase,
  PirateBase,
  PlayerClassState,
  AllianceClassId,
  AllianceResearchId,
  ResearchLevels,
  ResearchQueueItem,
  Resources,
  ShipId,
  ShipQueueItem,
  SkillNodeDef,
  SlotProductionMult,
} from "./types-core.js";

export interface ActiveItemBuffView {
  itemId: string;
  category: string;
  bonus: number;
  expiresAt: number;
  remainingMs: number;
}


export type CombatOutcome = "attacker_win" | "defender_win" | "draw";

/** Sparse units destroyed in a single combat round (omit zeros). */
export interface CombatRoundLosses {
  ships: Partial<FleetShips>;
  defenses?: Partial<DefenseStock>;
}

/** One simultaneous-fire round for replayable battle reports. */
export interface CombatRoundLog {
  round: number;
  attackerLosses: CombatRoundLosses;
  defenderLosses: CombatRoundLosses;
  /** Debris implied by ship losses this round (pre-skim; metal/crystal). */
  debrisThisRound: Resources;
  /** Shield pool damage absorbed per side in this round. */
  shieldsAbsorbed?: { attacker: number; defender: number };
}

export interface CombatReport {
  id: string;
  at: number;
  missionId: string;
  /** Source fleet for NPC raid reports; absent on legacy reports. */
  fleetId?: string;
  attackerPlayerId: string;
  defenderPlayerId: string;
  attackerName: string;
  defenderName: string;
  originCoords?: Coordinates;
  targetCoords: Coordinates;
  attackerBefore: FleetShips;
  attackerAfter: FleetShips;
  defenderBefore: FleetShips;
  defenderAfter: FleetShips;
  defensesBefore: DefenseStock;
  defensesAfter: DefenseStock;
  /** Combat losses before rebuild. Absent on legacy reports. */
  defensesDestroyed?: Partial<Record<DefenseId, number>>;
  defensesRebuilt?: Partial<Record<DefenseId, number>>;
  defensesPermanentlyLost?: Partial<Record<DefenseId, number>>;
  loot: Resources;
  debrisCreated: Resources;
  outcome: CombatOutcome;
  rounds: number;
  summary: string;
  moonFormed?: boolean;
  /** Voidforge Titan moon-kill success. */
  moonDestroyed?: boolean;
  moonKillChancePct?: number;
  /** Post-battle mini capture/destroy available (attacker win on colonized mini). */
  miniResolveAvailable?: boolean;
  miniPlanetId?: string;
  miniResolved?: "capture" | "destroy";
  /** Per-round losses / debris (absent on legacy reports). */
  roundLog?: CombatRoundLog[];
  /** XP granted to each side for this fight (absent on legacy reports). */
  xpAwarded?: { attacker: number; defender: number };
  /** Short opaque token for chat paste / future alliance intel. */
  shareCode?: string;
  /** Joint Strike (ACS) group id when this report is a combined attack. */
  acsGroupId?: string;
  /** All attacking player ids in an ACS resolve. */
  acsParticipantIds?: string[];
  /** Resource value of pirate ships destroyed. Set on seasonal boss strikes. */
  bossDamage?: number;
  /**
   * Planet, moon or base name at the target. Absent on older reports;
   * the client falls back to the coordinates.
   */
  targetPlanetName?: string;
  /**
   * Weapons, armor and shield levels each side fought with.
   * Absent on older reports. Never copied to public share links.
   */
  techSnapshot?: {
    attacker: { weapons: number; armour: number; shielding: number };
    defender: { weapons: number; armour: number; shielding: number };
  };
}

export interface PlayerCombatStats {
  lostValue: number;
  destroyedValue: number;
  wins: number;
  losses: number;
}

/** Fields deliberately exposed by a public battle-report share link. */
export interface PublicCombatReport {
  shareCode: string;
  at: number;
  attackerName: string;
  defenderName: string;
  originCoords?: Coordinates;
  targetCoords: Coordinates;
  attackerBefore: Partial<FleetShips>;
  attackerAfter: Partial<FleetShips>;
  defenderBefore: Partial<FleetShips>;
  defenderAfter: Partial<FleetShips>;
  defensesBefore: Partial<DefenseStock>;
  defensesAfter: Partial<DefenseStock>;
  defensesDestroyed?: Partial<Record<DefenseId, number>>;
  loot: Resources;
  debrisCreated: Resources;
  outcome: CombatOutcome;
  rounds: number;
  /** Per-round losses, debris, and shields. Absent on legacy share links. */
  roundLog?: CombatRoundLog[];
}

export interface HallOfFameEntry {
  at: number;
  attackerName: string;
  defenderName: string;
  targetCoords: Coordinates;
  outcome: CombatOutcome;
  destroyedValue: number;
  shareCode?: string;
}

export interface HallOfShameEntry {
  rank: number;
  playerId: string;
  name: string;
  lostValue: number;
}

/** One finished war on the highscore hall. Built from alliance pastWars. */
export interface GreatestWarEntry {
  rank: number;
  warId: string;
  tags: string[];
  destroyed: number;
  battles: number;
  endedAt: number;
}

export interface HighscoreCache {
  rows: HighscoreEntry[];
  hallOfFame: HallOfFameEntry[];
  hallOfShame: HallOfShameEntry[];
  /** Top finished wars. Missing on older boards — the page renders nothing. */
  hallOfWars?: GreatestWarEntry[];
}

export interface EspionageReport {
  id: string;
  at: number;
  missionId: string;
  spyPlayerId: string;
  targetPlayerId: string;
  targetName: string;
  targetCoords: Coordinates;
  detail: number;
  resources: Resources | null;
  buildings: Partial<Record<BuildingId, number>> | null;
  ships: Partial<FleetShips> | null;
  defenses: Partial<DefenseStock> | null;
  research: Partial<ResearchLevels> | null;
  summary: string;
}

export type ExpeditionKind =
  | "resources"
  | "ships"
  | "nothing"
  | "pirates"
  | "starshards"
  | "miniPlanet"
  | "blackHole"
  | "newPirateBase"
  | "newAlienBase"
  | "salvageModule";

export interface ExpeditionReport {
  id: string;
  at: number;
  missionId: string;
  playerId: string;
  targetCoords: Coordinates;
  kind: ExpeditionKind;
  cargoGained: Resources;
  shipsDelta: Partial<FleetShips>;
  /** Debris left by a pirate ambush. Absent on legacy reports. */
  debrisCreated?: Resources;
  /** Starshards granted to the player (expedition find). */
  starshardsGained?: number;
  /** Mini-planet discovery coords (finder-only). */
  miniPlanetId?: string;
  miniCoords?: Coordinates;
  newPirateBaseId?: string;
  newAlienBaseId?: string;
  newBaseCoords?: Coordinates;
  summary: string;
  /**
   * Story card for the scripted first expedition. Missing on older reports.
   */
  firstLaunch?: boolean;
  /** Outcome of the ambush or rival-fleet battle. Absent on older reports. */
  ambushOutcome?: CombatOutcome;
  /** Combat report id for that battle, so the card can link to it. */
  ambushReportId?: string;
}

export interface DebrisField {
  coords: Coordinates;
  metal: number;
  crystal: number;
}

/**
 * One wreck the Salvage Yard can rebuild. Older saves omit it.
 * `expiresAt` is the deadline to start repair. A started job ignores it.
 */
export interface WreckField {
  ships: Partial<Record<ShipId, number>>;
  createdAt: number;
  expiresAt: number;
  repair?: {
    startedAt: number;
    completesAt: number;
  };
}

export interface PlanetState {
  id: string;
  ownerPlayerId: string;
  name: string;
  coords: Coordinates;
  kind?: BodyKind;
  parentPlanetId?: string | null;
  moonId?: string | null;
  fieldsCap?: number;
  /** Wall-clock ms when Fold Bridge may jump again (moon). */
  jumpReadyAt?: number;
  /**
   * Wall-clock ms when this colony may relocate again.
   * Missing on older saves means ready. Same shape as `jumpReadyAt`.
   */
  colonyRelocateReadyAt?: number;
  resources: Resources;
  lastTickAt: number;
  buildings: Record<BuildingId, number>;
  ships: Record<ShipId, number>;
  defenses: DefenseStock;
  /** Ordered multi-item building queue (Round 2). */
  buildQueue: BuildQueueItem[];
  shipQueue: ShipQueueItem[];
  defenseQueue: DefenseQueueItem[];
  /** Round 2 mini-planet flag + optional super-rare kind. */
  flags?: {
    mini?: boolean;
    miniKind?: "standard" | "ironwater" | "fortress" | "relic";
  };
  /** Player ids who know this mini's coords (discovery). */
  discoveredBy?: string[];
  /** Wall-clock ms of last mini drift step. */
  lastDriftAt?: number;
  /** Wall-clock ms until a found mini may drift again. Absent on older saves. */
  driftHoldUntil?: number;
  /** First successful colonize time — drives 8h galaxy-wide visibility. */
  colonizedAt?: number;
  /** Timestamps (ms) of recent NPC pirate raid hits on this planet within rolling window. */
  pirateHitHistory?: number[];
  /** Wall-clock ms of the last hostile fight that resolved against this planet. Absent means never. */
  lastAttackedAt?: number;
  /** Recoverable defender hulls. Absent when there is no wreck. */
  wreckField?: WreckField;
}

export type AllianceRole = "founder" | "officer" | "member";
export type AllianceJoinMode = "open" | "invite" | "request";
export type AllianceDiplomacyKind = "nap" | "war";
export type AllianceRelationStatus = "pending" | "active";

/** One diplomacy link with another alliance. Missing on older saves. */
export interface AllianceRelation {
  allianceId: string;
  kind: AllianceDiplomacyKind;
  /** Pending is a NAP offer. War is stored as active. */
  status: AllianceRelationStatus;
  /** Alliance id that offered the pact or declared the war. */
  initiatedBy: string;
  since: number;
}

export interface AllianceMember {
  playerId: string;
  role: AllianceRole;
  joinedAt: number;
  /**
   * Cosmetic display label, for example "War Captain".
   * Missing on older saves. It does not change role permissions.
   */
  title?: string;
}

/** One pinned alliance announcement. Missing on older saves. */
export interface AllianceNotice {
  id: string;
  body: string;
  authorPlayerId: string;
  createdAt: number;
  updatedAt: number;
}

/** Directory copy of a notice, with the author's current name. */
export interface AllianceNoticeView extends AllianceNotice {
  authorName: string;
}

/** One player's ask to join a request-mode alliance. Missing on older saves. */
export interface AlliancePendingRequest {
  playerId: string;
  requestedAt: number;
}

export interface AllianceChatMessage {
  id: string;
  playerId: string;
  displayName: string;
  body: string;
  createdAt: number;
}

/** One gift of resources into the alliance treasury. Withdrawals are not stored. */
export interface AllianceDonation {
  playerId: string;
  at: number;
  metal: number;
  crystal: number;
  deuterium: number;
}

export interface AllianceTreasury {
  metal: number;
  crystal: number;
  deuterium: number;
}

/** One research row on the alliance page. Levels start at 0. */
export interface AllianceResearchView {
  id: AllianceResearchId;
  name: string;
  category: "Combat" | "Fleet";
  level: number;
  /** Current bonus, for example "+2% ship weapons" or "Fuel ×0.833". */
  bonusText: string;
  nextCost: Resources;
  /** Leader or Officer, and the treasury can pay the next level. */
  canBuy: boolean;
  blockedReason: string | null;
}

/**
 * Alliance speed, cargo, and fuel already stacked with the alliance class.
 * The fleet composer applies these. Missing means 1.
 */
export interface AllianceFlightMods {
  fleetSpeed: number;
  cargoMult: number;
  fuelMult: number;
  shipArmor: number;
}

export interface WarScore {
  destroyed: number;
  lost: number;
  battles: number;
  wins: number;
}

/** One side of a scored war. The lead alliance never changes. */
export interface WarSide {
  leadAllianceId: string;
  allianceIds: string[];
  joinedAt: Record<string, number>;
  score: Record<string, WarScore>;
}

export interface AllianceWarJoinRequest {
  allianceId: string;
  side: "a" | "b";
  requestedAt: number;
}

/** Optional scored-war record. Older saves omit `universe.wars`. */
export interface AllianceWar {
  id: string;
  startedAt: number;
  endsAt: number;
  sides: { a: WarSide; b: WarSide };
  pendingJoins?: AllianceWarJoinRequest[];
  /** Combat reports that added a score. Past-war rows copy this. */
  scoredReports?: number;
  /** Times each alliance's capital was taken by the other side. */
  capitalLosses?: Record<string, number>;
}

export interface AllianceWarAftermath {
  lastWarEndedAt?: number;
  declareCooldownUntil?: number;
  immuneUntil?: number;
  defeatedUntil?: number;
  membershipLockUntil?: number;
  truceWith?: { allianceId: string; until: number }[];
}

export interface AlliancePastWar {
  warId: string;
  enemyTags: string[];
  startedAt: number;
  endedAt: number;
  sideDestroyed: number;
  enemyDestroyed: number;
  battles: number;
  result: "win" | "loss" | "tie";
  reason: "time" | "surrender";
  spoils?: Resources;
  capitalLosses: number;
}

export interface AllianceWarCapital {
  planetId: string;
  lockedName: string;
  designatedAt: number;
}

export interface AllianceWarSideView {
  leadAllianceId: string;
  leadTag: string;
  alliances: { id: string; tag: string; name: string }[];
  destroyed: number;
  battles: number;
  wins: number;
  capital: { tag: string; name: string; coords: Coordinates } | null;
  capitalLosses: number;
  standing: "Leading" | "Trailing" | "Tied";
}

export interface AllianceWarJoinView {
  allianceId: string;
  tag: string;
  name: string;
  side: "a" | "b";
  requestedAt: number;
  napWarning: string | null;
}

export interface AllianceWarCardView {
  warId: string;
  endsAt: number;
  startedAt: number;
  sideA: AllianceWarSideView;
  sideB: AllianceWarSideView;
  canSurrender: boolean;
  surrenderNote: string | null;
  canJoinA: boolean;
  canJoinB: boolean;
  joinNapWarning: string | null;
  joinBlockedReason: string | null;
  pendingJoins: AllianceWarJoinView[];
}

export interface AllianceWarAftermathView {
  declareCooldownUntil: number | null;
  immuneUntil: number | null;
  researchPenaltyUntil: number | null;
  membershipLockUntil: number | null;
  truce: { allianceId: string; tag: string; until: number }[];
}

export interface AllianceWarCapitalView {
  planetId: string | null;
  lockedName: string | null;
  coords: Coordinates | null;
  speedMult: number;
  canDesignate: boolean;
  blockedReason: string | null;
  choices: { planetId: string; name: string; coords: Coordinates }[];
}

/** Read-only copy of a spy outcome at the moment it was shared. */
export interface AllianceIntelSnapshot {
  detail: number;
  summary: string;
  resources: Resources | null;
  ships: Partial<FleetShips> | null;
  defenses: Partial<DefenseStock> | null;
}

export interface AllianceIntelStamp {
  id: string;
  sharedByPlayerId: string;
  sharedByName: string;
  spyReportId: string;
  targetCoords: Coordinates;
  targetLabel: string;
  createdAt: number;
  expiresAt: number | null;
  snapshot: AllianceIntelSnapshot;
}

export interface AllianceGalaxyMarker {
  id: string;
  coords: Coordinates;
  note: string;
  createdByPlayerId: string;
  createdByName: string;
  createdAt: number;
  expiresAt: number;
}

export type AllianceChallengeKind =
  | "pirateBases"
  | "expeditions"
  | "alienBases"
  | "debris";

/** Resources plus Starshards. Used by weekly alliance challenges and daily bounties. */
export interface LoopReward {
  starshards: number;
  metal: number;
  crystal: number;
  deuterium: number;
}

/**
 * Shared weekly alliance goal. Missing on older saves.
 * Replaced when `weekKey` is not the open ISO week.
 */
export interface AllianceWeeklyChallenge {
  weekKey: string;
  kind: AllianceChallengeKind;
  /** Frozen when the week opens. */
  target: number;
  progress: number;
  contributions: Record<string, number>;
  /** playerId → claim time. Kept if the member leaves and rejoins. */
  claimedBy?: Record<string, number>;
  /** Member count used to freeze `target`. */
  memberCountAtOpen?: number;
}

export interface AllianceChallengeContributionView {
  playerId: string;
  name: string;
  amount: number;
  /** False when they contributed and then left. */
  member: boolean;
}

export interface AllianceChallengeView {
  weekKey: string;
  kind: AllianceChallengeKind;
  title: string;
  detail: string;
  progress: number;
  target: number;
  /** Next Monday 00:00 UTC. */
  resetsAt: number;
  contributions: AllianceChallengeContributionView[];
  myContribution: number;
  complete: boolean;
  claimed: boolean;
  canClaim: boolean;
  reward: LoopReward;
}

export type BountyThreat = "low" | "medium" | "high";

/** One daily bounty target stored on the player. */
export interface BountySlotState {
  slot: number;
  kind: "pirate" | "alien";
  baseId: string;
  name: string;
  coords: Coordinates;
  tier: number;
  threat: BountyThreat;
  bonus: LoopReward;
}

/**
 * Daily pirate/alien bounty board. Missing on older saves.
 * A new UTC `dayKey` replaces the slots.
 */
export interface PlayerBountyBoard {
  dayKey: string;
  slots: BountySlotState[];
  /** Slot index → time this commander cleared that base. */
  completed?: Record<string, number>;
  /** Slot index → time the bonus was paid. */
  claimed?: Record<string, number>;
}

export interface BountySlotView extends BountySlotState {
  status: "open" | "cleared" | "lost";
  claimed: boolean;
  canClaim: boolean;
}

export interface BountyBoardView {
  dayKey: string;
  /** Next 00:00 UTC. */
  resetsAt: number;
  slots: BountySlotView[];
}

/** Fleet deep-link when Joint Strike helpers are present in this build. */
export interface AcsPrefill {
  coords: Coordinates;
  mission: "raid" | "pirateRaid";
  note: string;
  openAcs: true;
}

export interface AllianceRecord {
  id: string;
  name: string;
  /** Short uppercase tag shown in galaxy / highscores. */
  tag: string;
  joinMode: AllianceJoinMode;
  createdAt: number;
  founderPlayerId: string;
  members: Record<string, AllianceMember>;
  /** Pending invite player ids (invite mode). */
  pendingInvites?: string[];
  /** Join requests (request mode). Missing on older saves — treat as []. */
  pendingRequests?: AlliancePendingRequest[];
  /** Ring buffer. Missing on older saves — treat as []. */
  chat?: AllianceChatMessage[];
  /** Shared spy stamps. Missing on older saves — treat as []. */
  intel?: AllianceIntelStamp[];
  /** Galaxy markers. Missing on older saves — treat as []. */
  markers?: AllianceGalaxyMarker[];
  /**
   * Alliance class (Destroyer's / Builder's / Explorer's).
   * Missing on older saves — no class, no bonus. Never required.
   */
  allianceClass?: AllianceClassId | null;
  /**
   * NAP and war links. Missing on older saves — no relations.
   * Capped at ALLIANCE_RELATION_CAP.
   */
  relations?: AllianceRelation[];
  /**
   * Short public recruitment line. Missing on older saves.
   * Not copied onto the 30s state poll.
   */
  recruitmentBlurb?: string;
  /** Public Recruiting flag. Missing on older saves — treat as false. */
  recruiting?: boolean;
  /**
   * Shown when a commander opens a request-mode apply.
   * Missing on older saves. Not copied onto the 30s state poll.
   */
  applicationNote?: string;
  /**
   * Shared metal, crystal, and deuterium. Missing means all zeros.
   * Only research spends it. Donations cannot be withdrawn.
   */
  treasury?: AllianceTreasury;
  /** Newest donations first, capped at ALLIANCE_DONATION_LOG_CAP. */
  donations?: AllianceDonation[];
  /** Research id → level. Missing means every level is 0. No max level. */
  research?: Partial<Record<AllianceResearchId, number>>;
  /** Set when a scored war ends. Missing means no cooldown, lock, truce, or penalty. */
  warAftermath?: AllianceWarAftermath;
  /** Newest finished wars first, capped at WAR_PAST_WARS_CAP. */
  pastWars?: AlliancePastWar[];
  /** Mini planet designated as this alliance's war capital. */
  warCapital?: AllianceWarCapital;
  /**
   * Set when a capital is lost during a war. Blocks a replacement until the war ends.
   * Missing means the alliance may still designate one.
   */
  warCapitalVacated?: boolean;
  /**
   * Shared weekly team challenge. Missing on older saves.
   * Stamped on the next alliance read for the open ISO week.
   */
  weeklyChallenge?: AllianceWeeklyChallenge;
  /**
   * Pinned announcements. Missing on older saves — treat as none.
   * Returned on the alliances directory for members only.
   */
  notices?: AllianceNotice[];
}

export interface AllianceMemberView {
  playerId: string;
  name: string;
  role: AllianceRole;
  joinedAt: number;
  pointsHint: number;
  /** Cosmetic label. Omitted when the member has none. */
  title?: string;
}

export interface AllianceView {
  id: string;
  name: string;
  tag: string;
  joinMode: AllianceJoinMode;
  createdAt: number;
  founderPlayerId: string;
  myRole: AllianceRole;
  members: AllianceMemberView[];
  pendingInvites: Array<{ playerId: string; name: string }>;
  /** Present for Leader and Officer. Older clients may omit it. */
  pendingRequests?: Array<{
    playerId: string;
    name: string;
    requestedAt: number;
  }>;
  memberCount: number;
  maxMembers: number;
  chat: AllianceChatMessage[];
  intel: AllianceIntelStamp[];
  markers: AllianceGalaxyMarker[];
  /** Null when the alliance has not chosen a class. */
  allianceClass: AllianceClassId | null;
  /** Current diplomacy. Empty when the alliance has none. Older clients may omit it. */
  relations?: AllianceRelationView[];
  /** Zeros when the save has no treasury. Members only; this view is members-only. */
  treasury?: AllianceTreasury;
  /** Newest first. The page shows the first 10. */
  donations?: Array<AllianceDonation & { name: string }>;
  /** One row per research, in catalog order. */
  researchRows?: AllianceResearchView[];
  /** Alliance class × research. Composer speed, cargo, and fuel use this. */
  flight?: AllianceFlightMods;
  /** Active wars, including ones this alliance can still join. */
  wars?: AllianceWarCardView[];
  /** Cooldown, immunity, research cut, truce, and membership lock. */
  warAftermath?: AllianceWarAftermathView;
  /** Designate or inspect the war capital. */
  warCapital?: AllianceWarCapitalView;
  /** Newest finished wars first. */
  pastWars?: AlliancePastWar[];
  /**
   * This ISO week's shared challenge. Filled by allianceViewFor.
   * Older responses may omit it.
   */
  weeklyChallenge?: AllianceChallengeView;
}

export interface AllianceRelationView {
  allianceId: string;
  name: string;
  tag: string;
  kind: AllianceDiplomacyKind;
  status: AllianceRelationStatus;
  initiatedBy: string;
  since: number;
  canAccept: boolean;
  canCancel: boolean;
}

export interface AllianceListEntry {
  id: string;
  name: string;
  tag: string;
  joinMode: AllianceJoinMode;
  memberCount: number;
  maxMembers: number;
}

/**
 * Alliances-page directory row. Loaded from `GET /api/alliance/list` only.
 * The state poll keeps using `AllianceListEntry` without these fields.
 */
export interface AllianceRecruitingEntry extends AllianceListEntry {
  recruitmentBlurb: string;
  recruiting: boolean;
  applicationNote: string;
  /**
   * Present only on the viewer's own alliance.
   * Other rows omit it so war plans stay inside the alliance.
   */
  notices?: AllianceNoticeView[];
}

export type HighscoreCategoryId = "buildings" | "fleet" | "research" | "defense";

/** Cached category boards. Missing rows are empty lists. */
export interface CategoryHighscores {
  buildings: HighscoreEntry[];
  fleet: HighscoreEntry[];
  research: HighscoreEntry[];
  defense: HighscoreEntry[];
}

/** Cached alliance rank row. Rebuilt with the player highscore board. */
export interface AllianceRankEntry {
  rank: number;
  allianceId: string;
  name: string;
  tag: string;
  memberCount: number;
  points: number;
  averagePoints: number;
}

/** The viewer's one outstanding join request, if any. */
export interface PendingAllianceRequestView {
  allianceId: string;
  name: string;
  tag: string;
  requestedAt: number;
}

export type EventLogKind =
  | "buildComplete"
  | "fleetReturn"
  | "raidAlert"
  | "miniNearby"
  | "warEnded"
  | "delivery";

export interface EventLogEntry {
  id: string;
  kind: EventLogKind;
  createdAt: number;
  readAt: number | null;
  title: string;
  body: string;
  href?: string;
  meta?: Record<string, string | number | boolean | null>;
}

export type SeasonBoardId = "combat" | "economy" | "pirateKills";

/** Live counters for the open UTC month. */
export interface SeasonPlayerCounters {
  seasonId: string;
  combat: number;
  economy: number;
  pirateKills: number;
  /** Resources spent toward the next economy point (below SEASON_ECONOMY_SPEND_DIV). */
  economyRemainder?: number;
  claimedBoards?: SeasonBoardId[];
  /** Finished expeditions this month. Missing on older saves. */
  expeditions?: number;
  /** Enemy hulls destroyed this month. Missing on older saves. */
  shipsDestroyed?: number;
  /** Hull value dealt to the seasonal mothership this month. Missing on older saves. */
  bossDamage?: number;
}

/** Cosmetic unlocks. No shop — earned from sealed-season placement or season achievement tiers. */
export interface SeasonCosmetics {
  titles: string[];
  activeTitle: string | null;
  planetSkinIds: string[];
  activePlanetSkinId: string | null;
}

export interface SeasonBoardRow {
  playerId: string;
  name: string;
  score: number;
}

export interface SeasonSnapshot {
  id: string;
  sealedAt: number | null;
  boards: Record<SeasonBoardId, SeasonBoardRow[]>;
}

export interface SeasonStanding extends SeasonBoardRow {
  rank: number;
}

export interface SeasonClaimOffer {
  board: SeasonBoardId;
  score: number;
  rank: number | null;
  title: string | null;
  skinId: string | null;
  claimed: boolean;
}

export interface SeasonClaimView {
  seasonId: string;
  offers: SeasonClaimOffer[];
}

export type PirateBossSeasonPhase = "active" | "cooldown" | "due";

/**
 * View-only clock for the monthly hunt. Not stored.
 * While the mothership is up, `nextSpawnAt` is the window close plus the cooldown.
 */
export interface PirateBossSeasonSchedule {
  seasonId: string;
  title: string;
  line: string;
  phase: PirateBossSeasonPhase;
  /** Living window close. Omitted when the mothership is not up. */
  activeUntil?: number;
  nextSpawnAt: number;
}

export type ComingUpKind =
  | "galaxyEvent"
  | "galaxyEventNext"
  | "bossPhase"
  | "bossSpawn"
  | "seasonEnd"
  | "weeklyReset"
  | "dailyReset";

/** One upcoming clock. `at` is the countdown target. View-only. */
export interface ComingUpItem {
  id: string;
  kind: ComingUpKind;
  at: number;
  label: string;
  detail?: string;
}

export type SeasonAchievementMetric =
  | "expeditions"
  | "shipsDestroyed"
  | "pirateBases"
  | "bossDamage";

export interface SeasonAchievementTierView {
  tier: number;
  target: number;
  unlocked: boolean;
  title: string | null;
  skinId: string | null;
}

export interface SeasonAchievementTrackView {
  id: string;
  metric: SeasonAchievementMetric;
  title: string;
  detail: string;
  progress: number;
  tiers: SeasonAchievementTierView[];
}

/** Current month boards plus sealed seasons the player can claim. */
export interface SeasonLeaderboardView {
  seasonId: string;
  scores: { combat: number; economy: number; pirateKills: number };
  /** Resources spent this month that have not yet made a full economy point. */
  economyRemainder: number;
  ranks: Record<SeasonBoardId, number | null>;
  boards: Record<SeasonBoardId, SeasonStanding[]>;
  claims: SeasonClaimView[];
  /** Active window, cooldown, and next spawn for this month's mothership. */
  bossSchedule?: PirateBossSeasonSchedule;
  /** Tiered season tracks. Cosmetic rewards only. Older responses omit it. */
  seasonAchievements?: SeasonAchievementTrackView[];
}

/** On when present. `startedAt` is the turn-on time. Absent means off. */
export interface VacationModeState {
  startedAt: number;
}

/** One other commander on this player's private revenge ledger. */
export interface RivalLedgerEntry {
  playerId: string;
  name: string;
  wins: number;
  losses: number;
  lootTaken: Resources;
  lootLost: Resources;
  lastAt: number;
  /** Target coordinates of the latest encounter. */
  lastCoords: Coordinates;
  /** They were the attacker on that latest encounter. */
  theyAttackedLast: boolean;
}

/** Public galaxy headline. Colonies are never a category. */
export type GalaxyNewsCategory = "battle" | "boss" | "moon" | "war";

/** One public headline. Newest first on `UniverseState.galaxyNews`. */
export interface GalaxyNewsEntry {
  id: string;
  at: number;
  category: GalaxyNewsCategory;
  headline: string;
}

export interface PlayerState {
  id: string;
  name: string;
  homePlanetId: string;
  planetIds: string[];
  activePlanetId: string;
  research: ResearchLevels;
  /** Ordered multi-item empire research queue (Round 2). */
  researchQueue: ResearchQueueItem[];
  createdAt: number;
  /** First launch of a PvP attack; permanently forfeits newbie protection. */
  newbieForfeitedAt?: number;
  /**
   * Vacation mode. Missing means off. Older saves omit it.
   * `startedAt` is when the commander turned it on.
   */
  vacationMode?: VacationModeState;
  /** Last launch time when this player attacked a pirate or alien base. */
  attackedPiratesAt?: number;
  /** Player level — starts at 1, no max (Round 2). */
  level?: number;
  /** XP into the current level (0 .. xpToNext-1). */
  xp?: number;
  /** Lifetime XP earned. */
  xpTotal?: number;
  /** Premium currency — Starshards (earned in-game only). */
  starshards?: number;
  /** Active officers. */
  officers?: OfficerState[];
  /**
   * Permanent officer training, 1–10. Survives the hire expiring.
   * Missing on old saves — a live hire migrates to level 1.
   */
  officerLevels?: Partial<Record<OfficerId, number>>;
  /** Number of completed hires for renewal pricing; missing on old saves means 0. */
  officerRenewals?: Partial<Record<OfficerId, number>>;
  /** Unlocked skill node ids. Kept in sync with skillLevels ≥ 1. */
  skillsUnlocked?: string[];
  /**
   * Permanent skill training, 1–10. Missing on old saves — each
   * skillsUnlocked id migrates to level 1.
   */
  skillLevels?: Record<string, number>;
  /**
   * Combat reports hidden from this commander's inbox. The report stays
   * for the other participant until they delete it too.
   */
  hiddenReportIds?: string[];
  /** UTC day key `YYYY-MM-DD` of last daily Starshard claim. */
  lastDailyLoginUtc?: string;
  /** Once-only top-3 highscore Starshard grant. */
  highscoreStarshardsClaimed?: boolean;
  /** Linked email account (set after password claim / authenticated join). */
  accountId?: string | null;
  /** Saved fleet compositions (built-ins + custom), per player in this universe. */
  fleetPresets?: FleetPreset[];
  /** Round 3 player class (Miner / Explorer / Fleeter / Expansionist). */
  playerClass?: PlayerClassState;
  /** Mini planet ids this player has discovered (coords known). */
  discoveredMiniIds?: string[];
  /** Alliance membership — tag resolved at read time. */
  allianceId?: string | null;
  /**
   * Alliance this player has asked to join. One pending request per player.
   * Missing on older saves.
   */
  pendingAllianceId?: string | null;
  /**
   * Pirate raid fairness (CHANGE #18): successful pirate NPC raids on this
   * player for a UTC day. Lazy daily reset by `dayKey`. Aliens exempt.
   */
  pirateRaidFairness?: {
    dayKey: string;
    successfulRaids: number;
  };
  /** Lifetime combat counters; missing on old saves means zero. */
  combatStats?: PlayerCombatStats;
  /**
   * One-time achievements. Missing on older saves.
   * `unlocked` is the id and the time it was paid. Counters cover events
   * the save did not already store (enemy hulls, expeditions, pirate bases).
   */
  achievements?: PlayerAchievementsState;
  /**
   * Daily / weekly goal counters for the current UTC periods.
   * Lives on the player inside the universe document (no extra KV keys).
   */
  goals?: PlayerGoalState;
  /**
   * ISO week (`YYYY-Www`) of the alliance challenge this commander already
   * claimed. Missing on older saves. Blocks a second claim in another
   * alliance during the same week, including after leave and rejoin.
   */
  allianceChallengeClaimedWeek?: string;
  /**
   * Daily bounty targets near the active planet. Missing on older saves.
   * Regenerated when `dayKey` is not today's UTC day.
   */
  bountyBoard?: PlayerBountyBoard;
  /**
   * One-time commander tutorial. Missing on older saves.
   * Steps are evaluated live; this object only stores claims and dismiss.
   */
  onboarding?: PlayerOnboardingState;
  /**
   * Set when this commander's first expedition resolves to the scripted
   * derelict. Missing on older saves. A read does not create it.
   * A commander who already has an expedition on record skips the script.
   */
  firstExpeditionCompleted?: boolean;
  /**
   * Compact expedition totals. Missing on older saves.
   * Written only when an expedition resolves. A read does not create it.
   */
  expeditionLogbook?: ExpeditionLogbook;
  /**
   * Mid-game milestone guide hidden. Missing on older saves.
   * A read does not create this field.
   */
  midgameBriefingDismissed?: boolean;
  /**
   * Release id of the last "what's new" popup this commander dismissed.
   * Missing on older saves. A newer catalog id shows the popup again.
   */
  whatsNewDismissedReleaseId?: string;
  /**
   * Last authenticated `/api/state` read, in ms.
   * Missing on older saves. Written at most once per hour.
   * Galaxy inactivity reads this; a missing value is not inactive.
   */
  lastActiveAt?: number;
  /** Synthetic empire alerts. Missing on old saves — migrate to []. */
  eventLog?: EventLogEntry[];
  /**
   * Private head-to-head PvP ledger. Newest first, capped at `RIVALS_CAP`.
   * Missing on older saves. A read does not invent it.
   */
  rivals?: RivalLedgerEntry[];
  /** Open monthly season counters. Missing on older saves until the next read. */
  season?: SeasonPlayerCounters;
  /** Owned titles and planet skins. */
  cosmetics?: SeasonCosmetics;
  /**
   * Personal copy of each sealed season, including claim flags.
   * The live `season` object is zeroed when the month rolls.
   */
  seasonArchive?: Record<string, SeasonPlayerCounters>;
  /** Active item 24h buffs or slot licenses. Missing on older saves. */
  itemBuffs?: ActiveItemBuff[];
  /**
   * UTC day (`YYYY-MM-DD`) of market accepts. Older saves omit it.
   * `tradeAcceptValue` is the metal-equivalent received after the fee.
   */
  tradeAcceptDay?: string;
  tradeAcceptValue?: number;
  /**
   * Accepted friends. Missing on older saves.
   * Loaded by `GET /api/friends` only. Stripped from the 30s poll.
   */
  friends?: FriendLink[];
  /** Incoming friend requests. Missing on older saves. */
  friendRequestsIn?: FriendRequest[];
  /** Outgoing friend requests. Missing on older saves. */
  friendRequestsOut?: FriendRequest[];
  /**
   * Player ids whose mail this commander refuses.
   * Missing on older saves. Enforced in `POST /api/mail`.
   * Stripped from the 30s poll.
   */
  blockedCommanders?: string[];
}

/** One accepted friend. `since` is when the request was accepted. */
export interface FriendLink {
  playerId: string;
  since: number;
}

/** One pending friend request. */
export interface FriendRequest {
  playerId: string;
  at: number;
}

/** UTC period keys + per-goal counters. Rolled lazily on read. */
export interface PlayerGoalState {
  /** UTC day key `YYYY-MM-DD`. */
  dailyKey: string;
  /**
   * ISO week key `YYYY-Www` (UTC, Monday start).
   * Older saves omit it. The next read stamps the open week.
   */
  weeklyKey?: string;
  progress: Record<string, number>;
  claimed: string[];
  /**
   * Daily chest milestone points claimed for `dailyKey`.
   * Missing on older saves means none claimed. Cleared when the day rolls.
   */
  dailyChestClaimed?: number[];
}

/** One paid achievement. `at` is the universe clock used when it unlocked. */
export interface PlayerAchievementUnlock {
  id: string;
  at: number;
}

/**
 * Optional player field. Absent means the commander has not been checked yet.
 * Counters start at 0 when missing and are not backfilled from old reports.
 */
export interface PlayerAchievementsState {
  unlocked: PlayerAchievementUnlock[];
  shipsDestroyed?: number;
  expeditions?: number;
  pirateBasesDestroyed?: number;
}

export type GoalCadence = "daily" | "weekly";

export interface GoalRewardView {
  starshards: number;
  metal: number;
  crystal: number;
  deuterium: number;
}

export interface GoalView {
  id: string;
  cadence: GoalCadence;
  title: string;
  detail: string;
  progress: number;
  target: number;
  claimed: boolean;
  reward: GoalRewardView;
}

export type DailyChestMilestoneState = "locked" | "ready" | "claimed";

/** One daily-chest marker. Derived on read. Not stored except `claimed`. */
export interface DailyChestMilestoneView {
  points: number;
  state: DailyChestMilestoneState;
  reward: GoalRewardView;
}

/**
 * Daily bonus chest for the open UTC day.
 * Points are 20 per finished daily goal. Filled by `playerView`.
 */
export interface DailyChestView {
  points: number;
  pointsPerGoal: number;
  cap: number;
  milestones: DailyChestMilestoneView[];
}

/** One row on the achievements board. Locked rows stay visible. */
export interface AchievementView {
  id: string;
  title: string;
  detail: string;
  progress: number;
  target: number;
  unlocked: boolean;
  unlockedAt?: number;
  starshards: number;
  /** False when a live meter would be misleading (commander rank). */
  showProgress: boolean;
  note?: string;
}

/**
 * One-time commander tutorial. Missing on older saves.
 * `recon` is set when an expedition or spy scan resolves so the
 * recon step still counts after reports are pruned.
 */
export interface PlayerOnboardingState {
  claimed?: string[];
  dismissed?: boolean;
  recon?: boolean;
}

export type OnboardingNavPage =
  | "buildings"
  | "research"
  | "shipyard"
  | "fleets"
  | "galaxy";

export interface OnboardingRewardView {
  starshards: number;
  metal: number;
  crystal: number;
  deuterium: number;
}

/** Unseen release notes for the what's-new popup. Not a page. */
export interface WhatsNewView {
  /** Newest release id included in this popup. */
  releaseId: string;
  title: string;
  items: string[];
}

export interface OnboardingStepView {
  id: string;
  title: string;
  description: string;
  targetNavPage: OnboardingNavPage;
  completed: boolean;
  claimed: boolean;
  reward: OnboardingRewardView;
}

/**
 * One optional next step derived from current buildings, research, and
 * catalog prerequisites. Not stored on the save and pays no reward.
 */
export interface NextGoalSuggestion {
  /** Catalog id, `research:<researchId>` or `building:<buildingId>`. */
  id: string;
  /** Catalog display name of the step to take. */
  title: string;
  /** Why this step is next, using catalog names and levels only. */
  rationale: string;
  targetNavPage: OnboardingNavPage;
}

/** Page that clears the next missing prerequisite. */
export type NextUnlockPage = "buildings" | "research" | "shipyard";

export interface NextUnlockPrerequisite {
  /** Catalog name and required level, for example `Shipyard level 2`. */
  label: string;
  met: boolean;
  have: number;
  need: number;
}

/**
 * Next curated unlock. Computed on read. Not stored and pays nothing.
 */
export interface NextUnlock {
  /** `ship:<shipId>` or `research:<researchId>`. */
  id: string;
  name: string;
  /** Catalog description. One short benefit line. */
  flavor: string;
  /** Floor of met prerequisite levels over required levels, 0–99 while open. */
  progressPercent: number;
  prerequisites: NextUnlockPrerequisite[];
  targetNavPage: NextUnlockPage;
}

/** View-only story for the scripted first expedition. Not a save field. */
export interface FirstExpeditionCard {
  reportId: string;
  summary: string;
  cargo: Resources;
  ships: { name: string; count: number }[];
}

export interface OnboardingView {
  steps: OnboardingStepView[];
  dismissed: boolean;
  allClaimed: boolean;
  completedCount: number;
  /**
   * Closest catalog gate. Omitted by older view fixtures.
   * `null` when every gated level-1 step is already met.
   */
  suggestion?: NextGoalSuggestion | null;
}

export type TradeResource = "metal" | "crystal" | "deuterium";

/** Escrowed player-to-player resource offer. Not a Starshard swap. */
/** Personal expedition totals. Every field is a non-negative whole number. */
export interface ExpeditionLogbook {
  total: number;
  resourcesFound: number;
  shipsFound: number;
  modulesFound: number;
  ambushes: number;
  blackHoles: number;
  bestHaul: number;
}

export interface PlayerTradeOffer {
  id: string;
  posterPlayerId: string;
  planetId: string;
  offerResource: TradeResource;
  offerAmount: number;
  requestResource: TradeResource;
  requestAmount: number;
  createdAt: number;
  expiresAt: number;
  /**
   * Supply pledge ("need request, offering offer") when `"pledge"`.
   * Missing on older offers, which are ordinary market offers.
   */
  kind?: "offer" | "pledge";
}

export interface UniverseSeedCursor {
  /** Next system ordinal in `[0, MAP_GALAXIES * MAP_SYSTEMS]`. */
  at: number;
  /** Pirate placement rank rows. Dropped once pirates are placed. */
  ranks?: { g: number; s: number; k: number }[];
  /** True after `ranks` has been sorted once. */
  sorted?: boolean;
  /** Next index in the sorted rank list. */
  rankAt?: number;
  /** Rank-key version the rows were sorted with (CI-02). Missing = old key. */
  rankVersion?: number;
  pirates: number;
  done?: boolean;
  /**
   * Systems seeded because a player opened them before the background
   * cursor arrived. The cursor skips these so they are not created twice.
   */
  visited?: Record<string, 1>;
}

/** Short code that places a new home near the inviter. Not a player id. */
export interface InviteRecord {
  code: string;
  playerId: string;
  createdAt: number;
  expiresAt: number;
}

/**
 * Cumulative counters for expedition resource tiers 6–10.
 * Older saves omit the object. Each missing counter reads as 0.
 * Total universe points are not stored here.
 */
export interface UniverseMilestones {
  shipsDestroyed: number;
  battlesFought: number;
  expeditionsCompleted: number;
  enemyMiniPlanetsDestroyed: number;
}

export interface UniverseState {
  id: string;
  name: string;
  speed: number;
  fleetSpeed: number;
  createdAt: number;
  schemaVersion?: number;
  seed?: string;
  players: Record<string, PlayerState>;
  planets: Record<string, PlanetState>;
  fleets: Record<string, FleetMission>;
  reports: Record<string, CombatReport>;
  spyReports: Record<string, EspionageReport>;
  expeditionReports: Record<string, ExpeditionReport>;
  debris: Record<string, DebrisField>;
  asteroids?: Record<string, AsteroidField>;
  pirateBases?: Record<string, PirateBase>;
  /** Alien bases — empty until expedition find. */
  alienBases?: Record<string, AlienBase>;
  /**
   * Counts for the pirate roster stored on the world doc.
   * Lets a page load skip walking every base. Older saves omit it.
   * Not a gameplay field.
   */
  npcRoster?: {
    living: number;
    perGalaxy: number[];
    destroyed: number;
    boss: boolean;
  };
  /** UTC-day key for alien find RNG window. */
  alienDailyFindDay?: string;
  alienDailyFindSeed?: number;
  alienFoundCountToday?: number;
  /** Lazy AI catch-up cursor (Hobby bounded batch). */
  lastAiSimAt?: number;
  aiCatchUpCursor?: string | null;
  /** Raid-only cursor for alternating Workers NPC AI slices. */
  aiRaidCatchUpCursor?: string | null;
  /**
   * Last player id loaded by a full NPC cron page.
   * Absent on older saves and after a short page, which starts again at the first id.
   */
  npcPlayerPageCursor?: string;
  /**
   * How many pirate and alien base bodies live in `save_npc_bases`.
   * `0` means a read can skip that table. Absent on a world document that
   * still carries the bodies inline.
   */
  npcBaseCount?: number;
  /**
   * Next galaxy (1..MAP_GALAXIES) for the 10-minute NPC base page.
   * Absent means galaxy 1. A short visit wraps back to 1.
   */
  npcBaseGalaxyCursor?: number;
  /**
   * Workers bootstrap. Absent on Vercel universes that were seeded in one
   * shot. `done` means minis, asteroids, and the pirate roster match a
   * full seed.
   */
  seedCursor?: UniverseSeedCursor;
  /** Active Mothership occupations keyed by planetId. */

  occupations?: Record<string, OccupationState>;
  /** Mini planet ids (thread K fills discovery). */
  miniPlanetIds?: string[];
  /** Alliances keyed by id (lazy; no tick). */
  alliances?: Record<string, AllianceRecord>;
  /**
   * Scored wars keyed by id. Missing on older saves.
   * An active war relation with no record is adopted on the next alliance write.
   */
  wars?: Record<string, AllianceWar>;
  /** Active ACS / Joint Strike groups (lazy resolve on tick). */
  acsGroups?: Record<string, AcsGroup>;
  /** Sealed monthly snapshots. Absent until the first month roll. */
  seasons?: Record<string, SeasonSnapshot>;
  /** Active seasonal pirate boss id; optional for older universe saves. */
  pirateBossBaseId?: string;
  /** Wall-clock end of the active seasonal boss window. */
  pirateBossActiveUntil?: number;
  /** Earliest wall-clock time at which the next boss may spawn. */
  pirateBossNextSpawnAt?: number;
  /**
   * Friend-home codes. Absent on older saves. Not copied into the 30s
   * player view. Pruned only when a code is minted.
   */
  invites?: Record<string, InviteRecord>;
  /**
   * The one active 24h galaxy event. Absent on older saves and between events.
   * Not the seasonal pirate mothership.
   */
  galaxyEvent?: GalaxyEventState;
  /**
   * Public galaxy headlines, newest first, capped at `GALAXY_NEWS_CAP`.
   * Missing on older saves. Colony founding is never written here.
   */
  galaxyNews?: GalaxyNewsEntry[];
  /**
   * Set on a player-scoped request. NPC raids and growth run on the
   * maintenance pass instead of the page-load tick. Not persisted.
   */
  skipNpcRaids?: boolean;
  /**
   * Full maintenance load. `advanceFleets` disbands over-cap pirate raids
   * before arrivals, then clears this. Not persisted.
   */
  capOverduePirateRaids?: boolean;
  /**
   * Thin outbound pirate-raid rows for the NPC cron, which does not load
   * fleet documents. Not persisted. Absent when `fleets` is already loaded.
   */
  pirateRaidCapRows?: Array<{
    id: string;
    ownerPlayerId: string;
    phase: string;
    mission?: string;
    arrivesAt: number;
    originPlanetId?: string | null;
    originPirateBaseId?: string | null;
    targetPlanetId?: string | null;
  }>;
  /**
   * The row-save NPC job does not have every empty slot in memory, so it
   * must not place new bases. Not persisted.
   */
  skipPirateTopUp?: boolean;
  /**
   * Open player resource offers. Older saves omit the map and still load.
   * Never copied onto the 30s player view.
   */
  playerTradeOffers?: Record<string, PlayerTradeOffer>;
  /**
   * Expedition milestone counters. Older saves omit this and still load.
   * `ensureUniverseShape` does not invent it. Universe points stay live.
   */
  milestones?: UniverseMilestones;
}

export type GalaxyEventType = "meteor_shower" | "solar_flare";

/** Persisted galaxy event. One at a time. Older saves omit it. */
export interface GalaxyEventState {
  type: GalaxyEventType;
  galaxy: number;
  startsAt: number;
  endsAt: number;
}

/** Compact poll field. No event history. */
export interface GalaxyEventView {
  type: GalaxyEventType;
  galaxy: number;
  startsAt: number;
  endsAt: number;
  label: string;
}

export interface PirateBasePublic {
  id: string;
  coords: Coordinates;
  name: string;
  tier: number;
  level: number;
  threatHint: "low" | "medium" | "high";
}

export interface AlienBasePublic {
  id: string;
  coords: Coordinates;
  name: string;
  tier: number;
  level: number;
  threatHint: "low" | "medium" | "high";
  /** False during 4h buildup (not yet raiding). */
  active: boolean;
}

export interface PlanetArtFields {
  artId: string;
  /** Master WebP (512). Overview hero. */
  artUrl: string;
  /** 128 thumb. Galaxy rows, switcher, dense lists. */
  artThumbUrl: string;
}

export interface GalaxySlot extends PlanetArtFields {
  coords: Coordinates;
  planetId: string | null;
  playerId: string | null;
  playerName: string | null;
  allianceTag: string | null;
  /**
   * `i` after 7 days without an authenticated state read, `I` after 28.
   * Omitted when `player.lastActiveAt` is missing or more recent.
   */
  inactivity?: "i" | "I";
  /**
   * Active NAP or war between the viewer's alliance and this slot's alliance.
   * Missing when there is none. Not saved.
   */
  diplomacy?: AllianceDiplomacyKind;
  pointsHint: number;
  empirePoints?: number;
  debris: { metal: number; crystal: number } | null;
  isOwn: boolean;
  hasMoon: boolean;
  moonId: string | null;
  /** Mini body sitting on this colonizable slot. */
  isMini: boolean;
  activity: "empty" | "planet" | "pirate" | "alien" | null;
  /** Set for alliance members when this slot has a live marker and/or shared intel. View only. */
  allianceMarker?: GalaxyAllianceMarkerView | null;
}

/** Galaxy overlay. Not stored on the save. Fields are omitted when absent. */
export interface GalaxyAllianceMarkerView {
  id?: string;
  note?: string;
  markedBy?: string;
  /** Live shared intel for these coordinates, including age. */
  intelSummary?: string;
}

/** Mini planet outside slots 1–15 (deep space / expedition). */
export interface GalaxyMiniBody extends PlanetArtFields {
  planetId: string;
  name: string;
  coords: Coordinates;
  isOwn: boolean;
  playerName: string | null;
  /** Same marks as `GalaxySlot.inactivity`. Omitted when unknown or recent. */
  inactivity?: "i" | "I";
  /** Active NAP or war with the viewer's alliance. Missing when there is none. */
  diplomacy?: AllianceDiplomacyKind;
  debris: { metal: number; crystal: number } | null;
}

export interface GalaxyView {
  galaxy: number;
  system: number;
  slots: GalaxySlot[];
  /** Discovered minis in this system whose slot is outside 1–15. */
  minis: GalaxyMiniBody[];
  deepSpace: { coords: Coordinates };
  asteroids: AsteroidField[];
  pirateBase: PirateBasePublic | null;
  alienBase: AlienBasePublic | null;
}

export type PirateBossTierId = "top1" | "top10" | "participant";

/** Seasonal boss snapshot for the seasons panel, events card, and galaxy banner. */
export interface PirateBossView {
  id: string;
  coords: Coordinates;
  shipsLeft: number;
  hpPct: number;
  activeUntil?: number;
  nextSpawnAt?: number;
  myDamage: number;
  myRank: number | null;
  /** Sum of every contribution, not just the top 10. */
  totalDamage: number;
  /** Rank 1, else share of total damage. Null when this commander is under 1%. */
  myTier: PirateBossTierId | null;
  top: { playerId: string; name: string; damage: number }[];
  /** Current month id. View only. */
  seasonId?: string;
  /** Month hunt name. View only. */
  flavorTitle?: string;
  /** Month hunt sentence. View only. Pay stays on PIRATE_BOSS_TIERS. */
  flavorLine?: string;
  /**
   * Next spawn. During an active window this is the window close plus the
   * cooldown, and it is not written to the save.
   */
  projectedSpawnAt?: number;
}

/** View-only prefill for the fleet-save reminder. Absent on the save. */
export interface FleetSaveSuggestion {
  /** Incoming hostile fleet id. Dismissal is per this attack. */
  attackId: string;
  originPlanetId: string;
  mission: "deploy" | "expedition";
  /** Docked non-stationary ships. Stationary hulls are left out. */
  ships: Partial<FleetShips>;
  /** Nearest other planet or moon. Null when the save is an expedition. */
  targetPlanetId: string | null;
  /** Deep-space coordinates for an expedition. Null on deploy. */
  targetCoords: Coordinates | null;
  arrivesAt: number;
}

export interface PlayerView {
  now: number;
  newbieBonusEndsAt?: number | null;
  universe: {
    id: string;
    name: string;
    speed: number;
    fleetSpeed: number;
  };
  player: PlayerState;
  planet: PlanetState;
  /**
   * Metal and crystal debris in orbit of the active body.
   * Omitted when the field is empty. Not a save field and not a new query.
   */
  orbitalDebris?: { metal: number; crystal: number };
  /** Derived art for the active body (not persisted). */
  planetArt: PlanetArtFields;
  ownedPlanets: Array<
    PlanetArtFields & {
      id: string;
      name: string;
      coords: Coordinates;
      isHome: boolean;
      isActive: boolean;
      isMoon: boolean;
      isMini: boolean;
      jumpGateLevel: number;
      /**
       * System Scanner level. Omitted at 0 so a quiet poll stays the same size.
       * Moon Bridge level is `jumpGateLevel` above.
       */
      sensorArrayLevel?: number;
      /** Research Lab level on this body (empire research uses the best). */
      researchLab: number;
      /**
       * AI Conclave level on this body. Omitted at 0 so a quiet poll stays
       * the same size. Research time links these the same way as labs.
       */
      aiConclave?: number;
      resources: Resources;
      buildQueueHead:
        | (Pick<BuildQueueItem, "buildingId" | "targetLevel"> & {
            completesAt?: number;
          })
        | null;
      shipQueueHead:
        | (Pick<ShipQueueItem, "shipId" | "count"> & { completesAt?: number })
        | null;
      defenseQueueHead:
        | (Pick<DefenseQueueItem, "defenseId" | "count"> & {
            completesAt?: number;
          })
        | null;
      /** Storage caps including Vaultkeeper and other boosts. Optional for older views. */
      storage?: Resources;
      /** Energy factor 0-1 for this body. */
      energyFactor?: number;
      energyProduced?: number;
      energyUsed?: number;
      /** Mine levels: metal, crystal, deuterium, solar. */
      mines?: { metal: number; crystal: number; deuterium: number; solar: number };
      /** Total docked ships. */
      shipTotal?: number;
      /** First colonize time. Omitted when the body has none (older homeworlds). */
      colonizedAt?: number;
      /** Docked defense units. Omitted at 0 so a quiet poll stays small. */
      defenseTotal?: number;
      /**
       * Colony defense strength from `defenseCombatPower` and the commander's
       * effective combat research. Omitted at 0.
       */
      defenseStrength?: number;
      /** Docked cargo hulls (`hauler`, `fastCargo`, `bulkCargo`). Omitted at 0. */
      cargoShips?: number;
      /**
       * Per-type defense counts, zeros omitted. Present only when the colony
       * has at least one defense, so the empire table can expand a breakdown
       * without a second request.
       */
      defenseStock?: Partial<Record<DefenseId, number>>;
    }
  >;
  economy: EconomySnapshot;
  roster: PublicPlayer[];
  highscores: HighscoreEntry[];
  /** Cached alliance ranks. Empty until the next highscore rebuild. */
  allianceHighscores?: AllianceRankEntry[];
  hallOfFame?: HallOfFameEntry[];
  hallOfShame?: HallOfShameEntry[];
  /** Present only on a highscore read. A missing field renders nothing. */
  hallOfWars?: GreatestWarEntry[];
  galaxy: GalaxyView;
  /**
   * This commander's scanner moons. Set only on a Galaxy page state read.
   * The 30s poll omits it. Older responses omit it too.
   */
  scannerMoons?: Array<{
    planetId: string;
    coords: Coordinates;
    /** Current System Scanner level. 0 is omitted by the server. */
    sensorArray: number;
    /** `sensorPhalanxRange(sensorArray)`. */
    range: number;
  }>;
  fleets: FleetMission[];
  /** Server-derived slot limits, including active bonuses and owned beacons. */
  fleetSlotCap: number;
  expeditionSlotCap: number;
  reports: CombatReport[];
  spyReports: EspionageReport[];
  expeditionReports: ExpeditionReport[];
  sensorContacts: FleetMission[];
  /** Hostile outbound fleets targeting this player (not Moving Fortress). */
  hostileInbound: FleetMission[];
  /**
   * One-tap fleet-save prefills for hostile raids more than a minute out.
   * Omitted when nothing qualifies. Not written to the save.
   */
  fleetSave?: FleetSaveSuggestion[];
  /** Premium currency echo. */
  starshards: number;
  /** Active (non-expired) officers. */
  officers: OfficerState[];
  /** Unlocked skills (level ≥ 1). */
  skillsUnlocked: string[];
  /** Skill id → level (1–10). Absent ids are level 0. */
  skillLevels: Record<string, number>;
  /** Officer id → permanent level (1–10). Absent ids are level 0. */
  officerLevels: Partial<Record<OfficerId, number>>;
  /** Number of hires already completed, used to quote the next hire/renewal. */
  officerRenewals: Partial<Record<OfficerId, number>>;
  /** Combined research build time multiplier (level, class, astrolabe, relic, boosts). */
  researchTimeMult?: number;
  /** Officer catalog for UI. */
  officerCatalog: OfficerDef[];
  /** Skill tree catalog for UI. */
  skillCatalog: SkillNodeDef[];
  /** True when daily login Starshards can be claimed (UTC day). */
  dailyLoginAvailable: boolean;
  /** Player level / XP progress (Round 2). */
  progress: {
    level: number;
    xp: number;
    xpToNext: number;
    xpTotal: number;
  };
  /** Occupation on the active planet, if any. */
  occupation: OccupationState | null;
  /** Current alliance view, or null when unaffiliated. */
  alliance: AllianceView | null;
  /** Set when this player has one outstanding join request. */
  pendingAllianceRequest?: PendingAllianceRequestView | null;
  /** Lightweight directory of alliances (for join UI). */
  allianceDirectory: AllianceListEntry[];
  /** Open Joint Strike (ACS) groups for the player's alliance. */
  openAcsGroups: AcsGroup[];
  /** Daily and weekly goals for the current UTC periods. */
  goals: GoalView[];
  /**
   * Daily pirate and alien bounty board. Filled by playerView.
   * Older responses may omit it.
   */
  bountyBoard?: BountyBoardView;
  /**
   * Daily bonus chest derived from finished daily goals.
   * Older responses may omit it. A page load does not add a read for it.
   */
  dailyChest?: DailyChestView;
  /**
   * One-time achievements. Filled by playerView. Older responses may omit it.
   */
  achievements?: AchievementView[];
  /** Commander tutorial. Always filled by playerView; older clients may omit it. */
  onboarding?: OnboardingView;
  /**
   * True after one expedition has resolved. Omitted by older responses,
   * which keep Send max expeditions visible.
   */
  hasResolvedExpedition?: boolean;
  /**
   * Next curated unlock. Null when every milestone is already open.
   * Computed on read. Older responses may omit it.
   */
  nextUnlock?: NextUnlock | null;
  /**
   * Story card after the scripted first expedition, until a second one
   * resolves. Omitted when there is nothing to show. Not a save field.
   */
  firstExpeditionCard?: FirstExpeditionCard;
  /**
   * What's-new popup for a release this commander has not dismissed.
   * Null when the latest release key is already dismissed. Older responses omit it.
   */
  whatsNew?: WhatsNewView | null;
  /**
   * Owned bodies for fleet-composer preset gating. Ships stay off
   * `ownedPlanets` so existing planet-list comparisons stay stable.
   */
  presetUnlockPlanets?: Array<{
    shipyard: number;
    ships: FleetShips;
  }>;
  /** Current month leaderboard plus sealed claim offers. */
  seasonLeaderboard: SeasonLeaderboardView;
  /** Set while a seasonal boss is up, or during the cooldown after it ends. */
  pirateBoss?: PirateBossView;
  /** Active galaxy event, if its 24h window covers `now`. */
  galaxyEvent?: GalaxyEventView;
  /**
   * Upcoming events and resets, soonest first. Compact timestamps only.
   * Older responses omit it.
   */
  comingUp?: ComingUpItem[];
  /**
   * This commander's rival ledger. Present on a messages read and a full
   * read. Omitted from the overview poll.
   */
  rivals?: RivalLedgerEntry[];
  /**
   * Public galaxy headlines. Present on messages, galaxy, and a full read.
   * Omitted from the overview poll. Never includes a new colony.
   */
  galaxyNews?: GalaxyNewsEntry[];
  /** Active 24h item buffs. */
  activeItemBuffs: ActiveItemBuffView[];
  /** Shop items catalog for UI. */
  shopCatalog: Record<
    string,
    {
      id: string;
      name: string;
      category: string;
      tier: string;
      bonus: number;
      starshards: number;
      description: string;
    }
  >;
  /**
   * Heavy slices left off a page-scoped poll. The client keeps its last
   * copy of each named section. Absent on a full view.
   */
  omitted?: StatePollSection[];
  /**
   * True when combat, spy, expedition, and alert rows were left off.
   * The nav badge then uses `inboxUnread`.
   */
  messagesOmitted?: boolean;
  /** Unread alerts when message lists were omitted. */
  inboxUnread?: number;
  /** True while the map seed still has systems or pirates left. */
  seedPending?: boolean;
}

/** Sections a page-scoped `/api/state` poll can leave out. */
export type StatePollSection =
  | "galaxy"
  | "messages"
  | "highscores"
  | "roster"
  | "shop"
  | "alliances";

export interface PublicPlayer extends PlanetArtFields {
  id: string;
  name: string;
  coords: Coordinates;
  pointsHint: number;
  planetId: string;
  /** Home planet display name. */
  planetName?: string;
  allianceTag?: string | null;
}

/** One UTC day's rank on the commander board. Days are `YYYY-MM-DD`, oldest first. */
export interface HighscoreRankPoint {
  day: string;
  rank: number;
}

export interface HighscoreEntry extends PlanetArtFields {
  rank: number;
  playerId: string;
  name: string;
  points: number;
  coords: Coordinates;
  planetCount: number;
  /** Home planet display name. Other colonies are not separate rows. */
  planetName: string;
  homePlanetId: string;
  /** Player level (Round 2). */
  level: number;
  /** Lifetime XP (Round 2). */
  xpTotal: number;
  allianceTag?: string | null;
  /**
   * Daily rank snapshots, oldest first, capped at `HIGHSCORE_RANK_HISTORY_DAYS`.
   * The maintenance rebuild writes this. Older boards omit it.
   */
  rankHistory?: HighscoreRankPoint[];
}

export interface EconomySnapshot {
  productionPerHour: Resources;
  temperatureK: number;
  energy: {
    produced: number;
    used: number;
    factor: number;
    helioBuoy: number;
    solarTempFactor: number;
  };
  storage: Resources;
  fields: {
    used: number;
    cap: number;
    remaining: number;
    mantleLoomBonus: number;
  };
  positionMult: SlotProductionMult;
}
