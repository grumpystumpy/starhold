import { queueActiveResearch } from "./research-payer.js";
import {
  abandonColony,
  abandonOccupation,
  acceptAllianceNap,
  acceptFriend,
  acceptPlayerTradeOffer,
  activateOfficer,
  approveJoinRequest,
  batchScanSystem,
  blockCommanderByName,
  burnWreckField,
  buyAllianceResearch,
  buyShopItem,
  cancelFriendRequest,
  cancelJoinRequest,
  cancelPlayerTradeOffer,
  cancelQueueItem,
  cancelAllianceRelation,
  changePlayerClass,
  choosePlayerClass,
  claimAllReadyRewards,
  claimAllianceWeeklyChallenge,
  claimDailyBounty,
  claimDailyChest,
  claimDailyLogin,
  claimOnboardingStep,
  claimPlayerGoal,
  claimSeasonReward,
  createAlliance,
  createInvite,
  declineFriend,
  declareAllianceWar,
  deleteAllianceIntel,
  deleteAllianceMarker,
  deleteAllianceNotice,
  deleteFleetPreset,
  deletePlayerMessages,
  designateWarCapital,
  disbandAlliance,
  dismissWhatsNew,
  donateToAlliance,
  editAllianceNotice,
  inviteToAlliance,
  isAllianceClassId,
  isAllianceJoinMode,
  isAllianceResearchId,
  isAllianceRole,
  isMessageCategory,
  isPlayerClassId,
  isSeasonBoard,
  isStrikeMission,
  joinAlliance,
  kickFromAlliance,
  launchFleet,
  launchFleetLogistics,
  launchMaxExpeditions,
  leaveAlliance,
  markEventsRead,
  offerAllianceNap,
  parseAllianceCoords,
  pinAllianceNotice,
  postAllianceChat,
  postPlayerTradeOffer,
  proposeAllianceStrike,
  queueBuildingUpgrade,
  queueDefenseBuild,
  queueShipBuild,
  raiseOfficer,
  recallFleet,
  rejectJoinRequest,
  relocateColony,
  relocateMovingFortress,
  removeFriend,
  renamePlanet,
  reorderQueue,
  requestFriend,
  requestWarJoin,
  resolveMiniPlanetChoice,
  resolveWarJoin,
  saveFleetPreset,
  setActivePlanet,
  setAllianceClass,
  setAllianceJoinMode,
  setAllianceMemberTitle,
  setAllianceRecruiting,
  setAllianceRole,
  setCommanderBlocked,
  setMidgameBriefingDismissed,
  setOnboardingDismissed,
  setSeasonSkin,
  setSeasonTitle,
  setVacationMode,
  shareAllianceIntel,
  startOccupation,
  startWreckRepair,
  surrenderAllianceWar,
  swarmProduce,
  tradeStarshardsForResources,
  tradeWithResourceMerchant,
  unlockSkill,
  upsertAllianceMarker,
  type AllianceClassId,
  type AllianceJoinMode,
  type AllianceRole,
  type BuildingId,
  type Coordinates,
  type DefenseId,
  type FleetShips,
  type MiniPlanetResolveChoice,
  type LogisticsPlan,
  type LogisticsSpreadDest,
  type MissionType,
  type OfficerId,
  type PlayerClassId,
  type QueueKind,
  type ResearchId,
  type Resources,
  type ShipId,
  type StrikeMission,
  type UniverseState,
  planFleetLogistics,
} from "@starhold/game";
import { sendAllianceMail } from "./alliance-mail.js";
import {
  deleteCommanderMail,
  sendCommanderMail,
} from "./commander-mail.js";
import { currentScope } from "./request-context.js";
import {
  checkPushEndpoint,
  deletePushSubscription,
  savePushSubscription,
  validatePushEndpoint,
  validatePushKey,
} from "./push-store.js";
import { readVapidMaterial } from "./push-vapid.js";
import { parseFleetLogisticsBody } from "./fleet-logistics-body.js";

export interface AgentActItem {
  a?: string;
  id?: string;
  n?: number;
  planet?: string;
  planetId?: string;
  kind?: string;
  itemId?: string;
  mission?: string;
  ships?: Partial<FleetShips>;
  cargo?: Partial<Resources>;
  targetPlanetId?: string;
  targetCoords?: Coordinates;
  originPlanetId?: string;
  name?: string;
  body?: string;
  to?: string;
  enabled?: boolean;
  hours?: number;
  orderedIds?: string[];
  galaxy?: number;
  system?: number;
  slot?: number;
  goalId?: string;
  stepId?: string;
  officerId?: string;
  skillId?: string;
  direction?: string;
  give?: string;
  get?: string;
  amount?: number;
  offerId?: string;
  offerResource?: string;
  offerAmount?: number;
  requestResource?: string;
  requestAmount?: number;
  tag?: string;
  joinMode?: string;
  allianceId?: string;
  targetPlayerId?: string;
  role?: string;
  recruiting?: boolean;
  recruitmentBlurb?: string;
  applicationNote?: string;
  allianceClass?: string | null;
  metal?: number;
  crystal?: number;
  deuterium?: number;
  researchId?: string;
  noticeId?: string;
  title?: string | null;
  spyReportId?: string;
  note?: string;
  warId?: string;
  side?: string;
  classId?: string;
  fleetId?: string;
  board?: string;
  seasonId?: string;
  skinId?: string | null;
  choice?: string;
  ids?: string[];
  category?: string;
  asteroidId?: string;
  pirateBaseId?: string;
  alienBaseId?: string;
  openAcs?: boolean;
  acsGroupId?: string;
  probesPerTarget?: number;
  shipTypes?: string[];
  presetId?: string;
  delete?: boolean;
  blocked?: boolean;
  endpoint?: string;
  keys?: { p256dh?: string; auth?: string };
  shareCode?: string;
  mode?: string;
  preview?: boolean;
  planKey?: string;
  sourcePlanetId?: string;
  sourcePlanetIds?: string[];
  destPlanetId?: string;
  destinations?: LogisticsSpreadDest[];
  splitEvenly?: boolean;
}

export interface AgentActResult {
  i: number;
  ok: boolean;
  err?: string;
  plan?: LogisticsPlan;
  preview?: boolean;
  launched?: number;
  stale?: boolean;
}

type ActionOutcome =
  | { ok: true; plan?: LogisticsPlan; preview?: boolean; launched?: number }
  | { ok: false; error: string; plan?: LogisticsPlan; stale?: boolean };

function asCount(value: unknown): number {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1) return value;
  return 1;
}

function planetOf(item: AgentActItem): string | undefined {
  return item.planetId ?? item.planet;
}

function fail(error: string): ActionOutcome {
  return { ok: false, error };
}

function fromGame(result: { ok: boolean; error?: string }): ActionOutcome {
  return result.ok ? { ok: true } : { ok: false, error: result.error ?? "Action failed." };
}

export async function runAgentActions(
  universe: UniverseState,
  playerId: string,
  actions: AgentActItem[],
): Promise<AgentActResult[]> {
  const now = Date.now();
  const db = currentScope()?.db;
  const out: AgentActResult[] = [];
  for (let i = 0; i < actions.length; i++) {
    const item = actions[i] ?? {};
    const kind = item.a ?? "";
    const planetId = planetOf(item);
    let result: ActionOutcome;
    switch (kind) {
      case "build": {
        if (!item.id) {
          result = fail("building id required.");
          break;
        }
        result = fromGame(
          queueBuildingUpgrade(universe, playerId, item.id as BuildingId, now, planetId),
        );
        break;
      }
      case "research": {
        if (!item.id) {
          result = fail("research id required.");
          break;
        }
        result = fromGame(
          queueActiveResearch(universe, playerId, item.id as ResearchId, now, item),
        );
        break;
      }
      case "ship": {
        if (!item.id) {
          result = fail("ship id required.");
          break;
        }
        result = fromGame(
          queueShipBuild(
            universe,
            playerId,
            item.id as ShipId,
            asCount(item.n),
            now,
            planetId,
          ),
        );
        break;
      }
      case "defense": {
        if (!item.id) {
          result = fail("defense id required.");
          break;
        }
        result = fromGame(
          queueDefenseBuild(
            universe,
            playerId,
            item.id as DefenseId,
            asCount(item.n),
            now,
            planetId,
          ),
        );
        break;
      }
      case "logistics": {
        const parsed = parseFleetLogisticsBody(item, playerId);
        if (!parsed.ok) {
          result = fail(parsed.error);
          break;
        }
        if (parsed.preview) {
          const planned = planFleetLogistics(universe, parsed.opts);
          result = planned.ok
            ? { ok: true, preview: true, plan: planned.plan }
            : fail(planned.error);
          break;
        }
        const launched = launchFleetLogistics(universe, {
          ...parsed.opts,
          planKey: parsed.planKey,
        });
        if (!launched.ok) {
          result = {
            ok: false,
            error: launched.error,
            plan: launched.plan,
            stale: launched.stale,
          };
          break;
        }
        result = { ok: true, launched: launched.launched, plan: launched.plan };
        break;
      }
      case "fleet": {
        if (!item.mission) {
          result = fail("mission required.");
          break;
        }
        result = fromGame(
          launchFleet(universe, {
            playerId,
            mission: item.mission as MissionType,
            ships: item.ships ?? {},
            targetPlanetId: item.targetPlanetId,
            targetCoords: item.targetCoords,
            cargo: item.cargo,
            originPlanetId: item.originPlanetId ?? planetId,
            asteroidId: item.asteroidId,
            pirateBaseId: item.pirateBaseId,
            alienBaseId: item.alienBaseId,
            openAcs: item.openAcs,
            acsGroupId: item.acsGroupId,
          }),
        );
        break;
      }
      case "cancel": {
        if (!item.kind || !item.itemId) {
          result = fail("kind and itemId required.");
          break;
        }
        result = fromGame(
          cancelQueueItem(universe, playerId, {
            kind: item.kind as QueueKind,
            itemId: item.itemId,
            planetId,
          }),
        );
        break;
      }
      case "selectPlanet": {
        if (!planetId) {
          result = fail("planet required.");
          break;
        }
        result = fromGame(setActivePlanet(universe, playerId, planetId, now));
        break;
      }
      case "rename": {
        if (!planetId || typeof item.name !== "string") {
          result = fail("planet and name required.");
          break;
        }
        result = fromGame(renamePlanet(universe, playerId, planetId, item.name));
        break;
      }
      case "reorder": {
        if (!item.kind || !Array.isArray(item.orderedIds)) {
          result = fail("kind and orderedIds required.");
          break;
        }
        result = fromGame(
          reorderQueue(universe, playerId, {
            kind: item.kind as QueueKind,
            orderedIds: item.orderedIds,
            planetId,
          }),
        );
        break;
      }
      case "recall": {
        if (!item.fleetId && !item.id) {
          result = fail("fleetId required.");
          break;
        }
        result = fromGame(recallFleet(universe, playerId, item.fleetId ?? item.id!, now));
        break;
      }
      case "preset": {
        if (item.delete) {
          if (!item.id) {
            result = fail("id required to delete preset.");
            break;
          }
          result = fromGame(deleteFleetPreset(universe, playerId, item.id));
          break;
        }
        if (!item.name || !item.ships) {
          result = fail("name and ships required.");
          break;
        }
        result = fromGame(
          saveFleetPreset(universe, playerId, {
            id: item.id,
            name: item.name,
            ships: item.ships,
          }),
        );
        break;
      }
      case "maxExpeditions": {
        result = fromGame(
          launchMaxExpeditions(universe, {
            playerId,
            originPlanetId: item.originPlanetId ?? planetId,
            galaxy: item.galaxy,
            system: item.system,
            ships: item.ships,
            shipTypes: item.shipTypes as ShipId[] | undefined,
            presetId: item.presetId,
          }),
        );
        break;
      }
      case "scan": {
        if (item.galaxy == null || item.system == null) {
          result = fail("galaxy and system required.");
          break;
        }
        result = fromGame(
          batchScanSystem(universe, {
            playerId,
            galaxy: item.galaxy,
            system: item.system,
            probesPerTarget: item.probesPerTarget,
            originPlanetId: item.originPlanetId ?? planetId,
          }),
        );
        break;
      }
      case "claimGoal": {
        if (!item.goalId && !item.id) {
          result = fail("goalId required.");
          break;
        }
        result = fromGame(claimPlayerGoal(universe, playerId, item.goalId ?? item.id!));
        break;
      }
      case "claimChallenge":
        result = fromGame(claimAllianceWeeklyChallenge(universe, playerId));
        break;
      case "claimBounty": {
        if (!Number.isInteger(item.slot)) {
          result = fail("slot required.");
          break;
        }
        result = fromGame(claimDailyBounty(universe, playerId, item.slot!));
        break;
      }
      case "claimOnboarding": {
        if (!item.stepId && !item.id) {
          result = fail("stepId required.");
          break;
        }
        result = fromGame(
          claimOnboardingStep(universe, playerId, item.stepId ?? item.id!, now),
        );
        break;
      }
      case "claimRewards":
        result = fromGame(claimAllReadyRewards(universe, playerId, now));
        break;
      case "claimChest": {
        const milestone = item.n ?? item.amount;
        if (typeof milestone !== "number" || !Number.isInteger(milestone)) {
          result = fail("milestone required.");
          break;
        }
        result = fromGame(claimDailyChest(universe, playerId, milestone, now));
        break;
      }
      case "claimDaily":
        result = fromGame(claimDailyLogin(universe, playerId));
        break;
      case "dismissOnboarding":
        result = fromGame(setOnboardingDismissed(universe, playerId, true));
        break;
      case "dismissMidgame":
        result = fromGame(setMidgameBriefingDismissed(universe, playerId, true));
        break;
      case "dismissWhatsNew":
        result = fromGame(dismissWhatsNew(universe, playerId));
        break;
      case "vacation": {
        if (typeof item.enabled !== "boolean") {
          result = fail("enabled required.");
          break;
        }
        result = fromGame(setVacationMode(universe, playerId, item.enabled, now));
        break;
      }
      case "activateOfficer": {
        if (!item.officerId && !item.id) {
          result = fail("officerId required.");
          break;
        }
        result = fromGame(
          activateOfficer(
            universe,
            playerId,
            (item.officerId ?? item.id) as OfficerId,
            now,
            item.hours,
          ),
        );
        break;
      }
      case "raiseOfficer": {
        if (!item.officerId && !item.id) {
          result = fail("officerId required.");
          break;
        }
        result = fromGame(
          raiseOfficer(universe, playerId, (item.officerId ?? item.id) as OfficerId),
        );
        break;
      }
      case "unlockSkill": {
        if (!item.skillId && !item.id) {
          result = fail("skillId required.");
          break;
        }
        result = fromGame(unlockSkill(universe, playerId, item.skillId ?? item.id!));
        break;
      }
      case "deleteMessages": {
        if (typeof item.category !== "string" || !isMessageCategory(item.category)) {
          result = fail("category required.");
          break;
        }
        result = fromGame(deletePlayerMessages(universe, playerId, item.category));
        break;
      }
      case "eventsRead":
        result = fromGame(markEventsRead(universe, playerId, item.ids, now));
        break;
      case "salvageRepair":
        result = fromGame(startWreckRepair(universe, playerId, now, planetId));
        break;
      case "salvageBurn":
        result = fromGame(burnWreckField(universe, playerId, now, planetId));
        break;
      case "buyItem": {
        if (!item.id) {
          result = fail("itemId required.");
          break;
        }
        result = fromGame(
          buyShopItem(universe, {
            playerId,
            itemId: item.id,
            targetPlanetId: item.targetPlanetId ?? planetId,
            now,
          }),
        );
        break;
      }
      case "shopTrade": {
        if (item.direction !== "buy" && item.direction !== "sell") {
          result = fail("direction must be buy or sell.");
          break;
        }
        result = fromGame(
          tradeStarshardsForResources(universe, playerId, planetId, item.direction),
        );
        break;
      }
      case "merchant": {
        if (!planetId || !item.give || !item.get || item.amount == null) {
          result = fail("planet, give, get, and amount required.");
          break;
        }
        result = fromGame(
          tradeWithResourceMerchant(
            universe,
            playerId,
            planetId,
            item.give,
            item.get,
            item.amount,
            now,
          ),
        );
        break;
      }
      case "marketPost": {
        result = fromGame(
          postPlayerTradeOffer(
            universe,
            playerId,
            planetId,
            item.offerResource,
            item.offerAmount,
            item.requestResource,
            item.requestAmount,
            now,
            item.kind === "pledge" ? "pledge" : "offer",
          ),
        );
        break;
      }
      case "marketCancel":
        result = fromGame(cancelPlayerTradeOffer(universe, playerId, item.offerId ?? item.id));
        break;
      case "marketAccept": {
        if (!item.offerId && !item.id) {
          result = fail("offerId required.");
          break;
        }
        result = fromGame(
          acceptPlayerTradeOffer(universe, playerId, item.offerId ?? item.id, planetId),
        );
        break;
      }
      case "allianceCreate": {
        if (!item.name || !item.tag) {
          result = fail("name and tag required.");
          break;
        }
        const joinMode = item.joinMode ?? "open";
        if (!isAllianceJoinMode(joinMode)) {
          result = fail("joinMode must be open, invite, or request.");
          break;
        }
        result = fromGame(
          createAlliance(
            universe,
            playerId,
            item.name,
            item.tag,
            joinMode as AllianceJoinMode,
          ),
        );
        break;
      }
      case "allianceJoin":
        result = fromGame(
          joinAlliance(universe, playerId, {
            allianceId: item.allianceId,
            tag: item.tag,
          }),
        );
        break;
      case "allianceApprove": {
        if (!item.targetPlayerId) {
          result = fail("targetPlayerId required.");
          break;
        }
        result = fromGame(approveJoinRequest(universe, playerId, item.targetPlayerId));
        break;
      }
      case "allianceReject": {
        if (!item.targetPlayerId) {
          result = fail("targetPlayerId required.");
          break;
        }
        result = fromGame(rejectJoinRequest(universe, playerId, item.targetPlayerId));
        break;
      }
      case "allianceCancelRequest":
        result = fromGame(cancelJoinRequest(universe, playerId));
        break;
      case "allianceLeave":
        result = fromGame(leaveAlliance(universe, playerId));
        break;
      case "allianceInvite": {
        if (!item.targetPlayerId) {
          result = fail("targetPlayerId required.");
          break;
        }
        result = fromGame(inviteToAlliance(universe, playerId, item.targetPlayerId));
        break;
      }
      case "allianceKick": {
        if (!item.targetPlayerId) {
          result = fail("targetPlayerId required.");
          break;
        }
        result = fromGame(kickFromAlliance(universe, playerId, item.targetPlayerId));
        break;
      }
      case "allianceSetRole": {
        if (!item.targetPlayerId || !item.role || !isAllianceRole(item.role)) {
          result = fail("targetPlayerId and role required.");
          break;
        }
        result = fromGame(
          setAllianceRole(universe, playerId, item.targetPlayerId, item.role as AllianceRole),
        );
        break;
      }
      case "allianceSetJoinMode": {
        if (!item.joinMode || !isAllianceJoinMode(item.joinMode)) {
          result = fail("joinMode required.");
          break;
        }
        result = fromGame(
          setAllianceJoinMode(universe, playerId, item.joinMode as AllianceJoinMode),
        );
        break;
      }
      case "allianceSetRecruiting": {
        if (
          typeof item.recruitmentBlurb !== "string" ||
          typeof item.applicationNote !== "string" ||
          typeof item.recruiting !== "boolean"
        ) {
          result = fail("recruitmentBlurb, recruiting, and applicationNote required.");
          break;
        }
        result = fromGame(
          setAllianceRecruiting(universe, playerId, {
            recruitmentBlurb: item.recruitmentBlurb,
            recruiting: item.recruiting,
            applicationNote: item.applicationNote,
          }),
        );
        break;
      }
      case "allianceSetClass": {
        const raw = item.allianceClass;
        if (raw !== null && (typeof raw !== "string" || !isAllianceClassId(raw))) {
          result = fail("allianceClass required.");
          break;
        }
        result = fromGame(
          setAllianceClass(universe, playerId, raw as AllianceClassId | null),
        );
        break;
      }
      case "allianceDonate": {
        if (!planetId) {
          result = fail("planet required.");
          break;
        }
        result = fromGame(
          donateToAlliance(universe, playerId, planetId, {
            metal: item.metal ?? 0,
            crystal: item.crystal ?? 0,
            deuterium: item.deuterium ?? 0,
          }),
        );
        break;
      }
      case "allianceResearch": {
        if (!item.researchId || !isAllianceResearchId(item.researchId)) {
          result = fail("researchId required.");
          break;
        }
        result = fromGame(buyAllianceResearch(universe, playerId, item.researchId));
        break;
      }
      case "allianceNotice": {
        if (typeof item.body !== "string") {
          result = fail("body required.");
          break;
        }
        result = fromGame(pinAllianceNotice(universe, playerId, item.body));
        break;
      }
      case "allianceNoticeEdit": {
        if (!item.noticeId || typeof item.body !== "string") {
          result = fail("noticeId and body required.");
          break;
        }
        result = fromGame(editAllianceNotice(universe, playerId, item.noticeId, item.body));
        break;
      }
      case "allianceNoticeDelete": {
        if (!item.noticeId) {
          result = fail("noticeId required.");
          break;
        }
        result = fromGame(deleteAllianceNotice(universe, playerId, item.noticeId));
        break;
      }
      case "allianceTitle": {
        if (!item.targetPlayerId || typeof item.title !== "string") {
          result = fail("targetPlayerId and title required.");
          break;
        }
        result = fromGame(
          setAllianceMemberTitle(universe, playerId, item.targetPlayerId, item.title),
        );
        break;
      }
      case "allianceChat": {
        if (typeof item.body !== "string") {
          result = fail("body required.");
          break;
        }
        result = fromGame(postAllianceChat(universe, playerId, item.body));
        break;
      }
      case "allianceIntelShare": {
        if (!item.spyReportId) {
          result = fail("spyReportId required.");
          break;
        }
        result = fromGame(shareAllianceIntel(universe, playerId, item.spyReportId));
        break;
      }
      case "allianceIntelDelete": {
        if (!item.id) {
          result = fail("id required.");
          break;
        }
        result = fromGame(deleteAllianceIntel(universe, playerId, item.id));
        break;
      }
      case "allianceMarker": {
        const coords = parseAllianceCoords(item.targetCoords ?? {});
        if (!coords) {
          result = fail("Coordinates are out of range.");
          break;
        }
        result = fromGame(upsertAllianceMarker(universe, playerId, coords, item.note ?? ""));
        break;
      }
      case "allianceMarkerDelete": {
        if (!item.id) {
          result = fail("id required.");
          break;
        }
        result = fromGame(deleteAllianceMarker(universe, playerId, item.id));
        break;
      }
      case "alliancePlanStrike": {
        const coords = parseAllianceCoords(item.targetCoords ?? {});
        if (!coords) {
          result = fail("Coordinates are out of range.");
          break;
        }
        const mission: StrikeMission =
          item.mission && isStrikeMission(item.mission) ? item.mission : "raid";
        result = fromGame(
          proposeAllianceStrike(universe, playerId, coords, item.note ?? "", mission),
        );
        break;
      }
      case "allianceMail": {
        if (typeof item.to !== "string" || typeof item.body !== "string") {
          result = fail("to and body required.");
          break;
        }
        const sent = await sendAllianceMail(db, universe, playerId, item.to, item.body);
        result = sent.ok ? { ok: true } : fail(sent.error);
        break;
      }
      case "mailSend": {
        if (typeof item.to !== "string" || typeof item.body !== "string") {
          result = fail("to and body required.");
          break;
        }
        const sent = await sendCommanderMail(db, universe, playerId, item.to, item.body);
        result = sent.ok ? { ok: true } : fail(sent.error);
        break;
      }
      case "mailDelete": {
        if (!item.id) {
          result = fail("id required.");
          break;
        }
        const deleted = await deleteCommanderMail(db, playerId, item.id);
        result = deleted.ok ? { ok: true } : fail(deleted.error);
        break;
      }
      case "friendRequest": {
        if (typeof item.name !== "string") {
          result = fail("name required.");
          break;
        }
        result = fromGame(requestFriend(universe, playerId, item.name, now));
        break;
      }
      case "friendAccept": {
        if (!item.targetPlayerId) {
          result = fail("targetPlayerId required.");
          break;
        }
        result = fromGame(acceptFriend(universe, playerId, item.targetPlayerId));
        break;
      }
      case "friendDecline": {
        if (!item.targetPlayerId) {
          result = fail("targetPlayerId required.");
          break;
        }
        result = fromGame(declineFriend(universe, playerId, item.targetPlayerId));
        break;
      }
      case "friendCancel": {
        if (!item.targetPlayerId) {
          result = fail("targetPlayerId required.");
          break;
        }
        result = fromGame(cancelFriendRequest(universe, playerId, item.targetPlayerId));
        break;
      }
      case "friendRemove": {
        if (!item.targetPlayerId) {
          result = fail("targetPlayerId required.");
          break;
        }
        result = fromGame(removeFriend(universe, playerId, item.targetPlayerId));
        break;
      }
      case "block": {
        if (typeof item.blocked !== "boolean") {
          result = fail("blocked required.");
          break;
        }
        result = fromGame(
          typeof item.name === "string"
            ? blockCommanderByName(universe, playerId, item.name, item.blocked)
            : setCommanderBlocked(universe, playerId, item.targetPlayerId ?? "", item.blocked),
        );
        break;
      }
      case "allianceNap": {
        if (!item.allianceId) {
          result = fail("allianceId required.");
          break;
        }
        result = fromGame(offerAllianceNap(universe, playerId, item.allianceId));
        break;
      }
      case "allianceNapAccept": {
        if (!item.allianceId) {
          result = fail("allianceId required.");
          break;
        }
        result = fromGame(acceptAllianceNap(universe, playerId, item.allianceId));
        break;
      }
      case "allianceWar": {
        if (!item.allianceId) {
          result = fail("allianceId required.");
          break;
        }
        result = fromGame(declareAllianceWar(universe, playerId, item.allianceId));
        break;
      }
      case "allianceWarJoin": {
        if (!item.warId || (item.side !== "a" && item.side !== "b")) {
          result = fail("warId and side required.");
          break;
        }
        result = fromGame(requestWarJoin(universe, playerId, item.warId, item.side));
        break;
      }
      case "allianceWarJoinAccept": {
        if (!item.warId || !item.allianceId) {
          result = fail("warId and allianceId required.");
          break;
        }
        result = fromGame(resolveWarJoin(universe, playerId, item.warId, item.allianceId, true));
        break;
      }
      case "allianceWarJoinReject": {
        if (!item.warId || !item.allianceId) {
          result = fail("warId and allianceId required.");
          break;
        }
        result = fromGame(resolveWarJoin(universe, playerId, item.warId, item.allianceId, false));
        break;
      }
      case "allianceWarSurrender": {
        if (!item.warId) {
          result = fail("warId required.");
          break;
        }
        result = fromGame(surrenderAllianceWar(universe, playerId, item.warId));
        break;
      }
      case "allianceWarCapital": {
        if (!planetId) {
          result = fail("planet required.");
          break;
        }
        result = fromGame(designateWarCapital(universe, playerId, planetId));
        break;
      }
      case "allianceDiplomacyCancel": {
        if (!item.allianceId) {
          result = fail("allianceId required.");
          break;
        }
        result = fromGame(cancelAllianceRelation(universe, playerId, item.allianceId));
        break;
      }
      case "allianceDisband":
        result = fromGame(disbandAlliance(universe, playerId));
        break;
      case "classChoose": {
        if (!item.classId || !isPlayerClassId(item.classId)) {
          result = fail("classId required.");
          break;
        }
        result = fromGame(choosePlayerClass(universe, playerId, item.classId as PlayerClassId));
        break;
      }
      case "classChange": {
        if (!item.classId || !isPlayerClassId(item.classId)) {
          result = fail("classId required.");
          break;
        }
        result = fromGame(changePlayerClass(universe, playerId, item.classId as PlayerClassId));
        break;
      }
      case "occupy": {
        if (!item.fleetId) {
          result = fail("fleetId required.");
          break;
        }
        result = fromGame(startOccupation(universe, playerId, item.fleetId));
        break;
      }
      case "relocate": {
        if (!planetId || item.galaxy == null || item.system == null || item.slot == null) {
          result = fail("planet, galaxy, system, and slot required.");
          break;
        }
        result = fromGame(
          relocateColony(universe, playerId, planetId, item.galaxy, item.system, item.slot, now),
        );
        break;
      }
      case "abandonColony": {
        if (!planetId) {
          result = fail("planet required.");
          break;
        }
        result = fromGame(abandonColony(universe, playerId, planetId));
        break;
      }
      case "abandonOccupation": {
        if (!planetId) {
          result = fail("planet required.");
          break;
        }
        result = fromGame(abandonOccupation(universe, playerId, planetId));
        break;
      }
      case "swarmProduce": {
        if (!item.fleetId) {
          result = fail("fleetId required.");
          break;
        }
        result = fromGame(swarmProduce(universe, playerId, item.fleetId, item.n ?? 1, now));
        break;
      }
      case "seasonClaim": {
        if (!item.board || !isSeasonBoard(item.board)) {
          result = fail("board required.");
          break;
        }
        result = fromGame(
          claimSeasonReward(universe, playerId, item.board, now, item.seasonId),
        );
        break;
      }
      case "cosmeticTitle": {
        if (item.title === undefined) {
          result = fail("title required.");
          break;
        }
        result = fromGame(setSeasonTitle(universe, playerId, item.title ?? null, now));
        break;
      }
      case "cosmeticSkin": {
        if (item.skinId === undefined) {
          result = fail("skinId required.");
          break;
        }
        result = fromGame(setSeasonSkin(universe, playerId, item.skinId ?? null, now));
        break;
      }
      case "miniResolve": {
        if (!item.fleetId) {
          result = fail("fleetId required.");
          break;
        }
        result = fromGame(
          resolveMiniPlanetChoice(
            universe,
            playerId,
            item.fleetId,
            (item.choice ?? "capture") as MiniPlanetResolveChoice,
          ),
        );
        break;
      }
      case "miniRelocate": {
        if (!planetId || item.galaxy == null || item.system == null) {
          result = fail("planet, galaxy, and system required.");
          break;
        }
        result = fromGame(
          relocateMovingFortress(
            universe,
            playerId,
            planetId,
            item.galaxy,
            item.system,
            now,
          ),
        );
        break;
      }
      case "invite": {
        const minted = createInvite(universe, playerId, now);
        result = minted.ok ? { ok: true } : fail(minted.error);
        break;
      }
      case "pushSubscribe": {
        if (!readVapidMaterial()) {
          result = fail("Push alerts are off until this universe has push keys.");
          break;
        }
        const checked = checkPushEndpoint(item.endpoint ?? "");
        const endpoint = "endpoint" in checked ? checked.endpoint : null;
        const p256dh = validatePushKey(item.keys?.p256dh);
        const auth = validatePushKey(item.keys?.auth);
        if (!endpoint || !p256dh || !auth) {
          result = fail("A https push subscription is required.");
          break;
        }
        const saved = await savePushSubscription(db, {
          endpoint,
          playerId,
          p256dh,
          auth,
          createdAt: now,
          lastSuccessAt: null,
          failureCount: 0,
        });
        result = saved.ok ? { ok: true } : fail(saved.error);
        break;
      }
      case "pushUnsubscribe": {
        const endpoint = validatePushEndpoint(item.endpoint ?? "");
        if (!endpoint) {
          result = fail("A https push subscription is required.");
          break;
        }
        const removed = await deletePushSubscription(db, playerId, endpoint);
        result = removed ? { ok: true } : fail("Subscription not found.");
        break;
      }
      default:
        result = fail("Unknown action.");
    }
    if (result.ok) {
      const row: AgentActResult = { i, ok: true };
      if (result.plan) row.plan = result.plan;
      if (result.preview) row.preview = true;
      if (result.launched != null) row.launched = result.launched;
      out.push(row);
    } else {
      const row: AgentActResult = { i, ok: false, err: result.error };
      if (result.plan) row.plan = result.plan;
      if (result.stale) row.stale = true;
      out.push(row);
    }
  }
  return out;
}

export function agentActNeedsCatalog(actions: AgentActItem[]): boolean {
  return actions.some((item) => {
    const kind = item.a ?? "";
    return (
      kind.startsWith("alliance") ||
      kind.startsWith("friend") ||
      kind.startsWith("mail") ||
      kind === "block" ||
      kind === "marketAccept" ||
      kind === "marketPost"
    );
  });
}
