import type {
  AcsPrefill,
  AllianceJoinMode,
  AllianceRole,
  AllianceClassId,
  Coordinates,
  PlayerView,
} from "@starhold/game";
import {
  acceptAllianceNapRequest,
  approveAllianceRequest,
  cancelAllianceRelationRequest,
  cancelAllianceRequest,
  createAllianceRequest,
  declareAllianceWarRequest,
  offerAllianceNapRequest,
  deleteAllianceIntelRequest,
  deleteAllianceMarkerRequest,
  disbandAllianceRequest,
  inviteAllianceRequest,
  joinAllianceRequest,
  kickAllianceRequest,
  leaveAllianceRequest,
  fetchAllianceRecruitingDirectory,
  postAllianceChatRequest,
  postAllianceMail,
  proposeAllianceStrikeRequest,
  rejectAllianceRequest,
  setAllianceJoinModeRequest,
  setAllianceRecruitingRequest,
  setAllianceClassRequest,
  setAllianceRoleRequest,
  pinAllianceNoticeRequest,
  editAllianceNoticeRequest,
  deleteAllianceNoticeRequest,
  setAllianceMemberTitleRequest,
  donateAllianceRequest,
  buyAllianceResearchRequest,
  joinAllianceWarRequest,
  resolveAllianceWarJoinRequest,
  surrenderAllianceWarRequest,
  setWarCapitalRequest,
  shareAllianceIntelRequest,
  upsertAllianceMarkerRequest,
} from "./api";
import { clearFlash, root, schedulePaint, session, setFlash } from "./session";
import { fmtCoords } from "./ui/format";
import { allianceMailFetchOpen } from "./ui/nav";
import { navigateTo } from "./ui/router";
import { settleMutation } from "./recover-action";
import { reloadAllianceMail } from "./main-actions-session";

/** Fill Joint Strike controls when that fleet UI is on the page. */
export function wireJointStrikeForm(prefill: AcsPrefill): boolean {
  const open = root.querySelector<HTMLInputElement>("#fleet-open-acs");
  const target = root.querySelector<HTMLSelectElement>("#fleet-target");
  if (!open || !target) return false;
  const mission = root.querySelector<HTMLSelectElement | HTMLInputElement>(
    '[name="fleet-mission"]',
  );
  if (mission) mission.value = prefill.mission;
  open.checked = true;
  const key = `${prefill.coords.galaxy}:${prefill.coords.system}:${prefill.coords.slot}`;
  const value = `coords:${key}`;
  let match = [...target.options].find(
    (option) => option.value === value || option.value.includes(key) || option.text.includes(key),
  );
  if (!match) {
    match = document.createElement("option");
    match.value = value;
    match.text = `Joint Strike ${key}`;
    target.append(match);
  }
  target.value = match.value;
  return true;
}

let allianceListGeneration = 0;
let allianceListLoadedFor: string | null = null;
let allianceListFlight: number | null = null;
let alliancePageArmed = false;

/** Load recruiting fields once per Alliances-page visit. Not part of the 30s poll. */
export function ensureAllianceRecruitingDirectory(): void {
  const playerId = session.view?.player.id;
  if (session.activePage !== "alliances" || !playerId) {
    if (alliancePageArmed) {
      alliancePageArmed = false;
      allianceListGeneration += 1;
      allianceListLoadedFor = null;
    }
    if (session.allianceRequestId) session.allianceRequestId = null;
    return;
  }
  alliancePageArmed = true;
  if (allianceListLoadedFor === `${allianceListGeneration}:${playerId}`) return;
  if (allianceListFlight === allianceListGeneration) return;
  const generation = allianceListGeneration;
  allianceListFlight = generation;
  void fetchAllianceRecruitingDirectory(playerId)
    .then((directory) => {
      if (generation !== allianceListGeneration) return;
      if (session.activePage !== "alliances") return;
      if (session.view?.player.id !== playerId) return;
      session.alliancePageDirectory = directory;
      allianceListLoadedFor = `${generation}:${playerId}`;
      schedulePaint();
    })
    .catch(() => {
      if (generation !== allianceListGeneration) return;
      allianceListLoadedFor = `${generation}:${playerId}`;
    })
    .finally(() => {
      if (allianceListFlight === generation) allianceListFlight = null;
    });
}

export function reloadAllianceRecruitingDirectory(): void {
  allianceListLoadedFor = null;
  allianceListGeneration += 1;
  ensureAllianceRecruitingDirectory();
}

const ALLIANCE_EXTERNAL_DIRECTORY_MS = 30_000;
let externalDirectoryArmed = false;
let externalDirectoryFetchedAt = 0;

/** Refetch the alliance list when External becomes active, at most once per 30s. */
export function refreshAllianceDirectoryIfExternalOpen(): void {
  const pathname =
    typeof window === "undefined" ? "/alliances" : window.location?.pathname ?? "/alliances";
  const search = typeof window === "undefined" ? "" : window.location?.search ?? "";
  if (
    !allianceMailFetchOpen(session.activePage, search, pathname) ||
    !session.view?.player.id
  ) {
    externalDirectoryArmed = false;
    return;
  }
  if (externalDirectoryArmed) return;
  externalDirectoryArmed = true;
  const now = Date.now();
  if (
    externalDirectoryFetchedAt > 0 &&
    now - externalDirectoryFetchedAt < ALLIANCE_EXTERNAL_DIRECTORY_MS
  ) {
    return;
  }
  externalDirectoryFetchedAt = now;
  reloadAllianceRecruitingDirectory();
}

function releaseActionFocus(): void {
  const active = globalThis.document?.activeElement;
  if (typeof HTMLElement === "undefined") return;
  if (active instanceof HTMLElement) active.blur();
}

function coordsFromFleetTarget(view: PlayerView, raw: string): Coordinates | null {
  if (raw.startsWith("coords:")) {
    const [galaxy, system, slot] = raw
      .slice("coords:".length)
      .split(":")
      .map((part) => Number(part));
    if (
      Number.isInteger(galaxy) &&
      Number.isInteger(system) &&
      Number.isInteger(slot)
    ) {
      return { galaxy: galaxy!, system: system!, slot: slot! };
    }
    return null;
  }
  if (raw.startsWith("pirate:")) {
    const id = raw.slice("pirate:".length);
    return view.galaxy.pirateBase?.id === id
      ? view.galaxy.pirateBase.coords
      : null;
  }
  if (raw.startsWith("planet:")) {
    const id = raw.slice("planet:".length);
    const owned = view.ownedPlanets.find((planet) => planet.id === id);
    if (owned) return owned.coords;
    const rival = view.roster.find((row) => row.planetId === id);
    if (rival) return rival.coords;
    const slot = view.galaxy.slots.find(
      (row) => row.planetId === id || row.moonId === id,
    );
    if (slot) return slot.coords;
  }
  return null;
}

export async function doCreateAlliance(
  name: string,
  tag: string,
  joinMode: AllianceJoinMode,
): Promise<void> {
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
    session.view = await createAllianceRequest(session.view.player.id, {
      name,
      tag,
      joinMode,
    });
    setFlash("notice", `Alliance [${session.view.alliance?.tag ?? tag}] created.`);
    reloadAllianceRecruitingDirectory();
  } catch (err) {
    const beforeAllianceId = session.view?.alliance?.id;
    await settleMutation({
      err,
      failureFallback: "Alliance create failed.",
      applied: (view) => view.alliance != null && view.alliance.id !== beforeAllianceId,
      successNotice: (view) => `Alliance [${view.alliance?.tag ?? tag}] created.`,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doJoinAlliance(allianceId: string): Promise<void> {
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
    session.view = await joinAllianceRequest(session.view.player.id, {
      allianceId,
    });
    setFlash("notice", `Joined [${session.view.alliance?.tag ?? ""}].`);
    reloadAllianceRecruitingDirectory();
  } catch (err) {
    const beforeAllianceId = session.view?.alliance?.id;
    await settleMutation({
      err,
      failureFallback: "Alliance join failed.",
      applied: (view) =>
        view.alliance?.id === allianceId ||
        (view.alliance?.id != null && view.alliance.id !== beforeAllianceId),
      successNotice: (view) => `Joined [${view.alliance?.tag ?? ""}].`,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doRequestAllianceJoin(allianceId: string): Promise<void> {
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
    session.view = await joinAllianceRequest(session.view.player.id, {
      allianceId,
    });
    if (session.view.pendingAllianceRequest?.allianceId === allianceId) {
      setFlash("notice", "Request sent.");
    } else if (session.view.alliance?.id === allianceId) {
      setFlash("notice", `Joined [${session.view.alliance.tag}].`);
    } else {
      setFlash("notice", "Request sent.");
    }
    reloadAllianceRecruitingDirectory();
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Alliance request failed.",
      applied: (view) => view.pendingAllianceRequest?.allianceId === allianceId,
      successNotice: () => "Request sent.",
    });
  } finally {
    releaseActionFocus();
    session.busy = false;
    schedulePaint();
  }
}

export async function doCancelAllianceRequest(): Promise<void> {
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
    session.view = await cancelAllianceRequest(session.view.player.id);
    setFlash("notice", "Request cancelled.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Cancel request failed.",
      applied: (view) => view.pendingAllianceRequest == null,
      successNotice: () => "Request cancelled.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doApproveAllianceRequest(targetPlayerId: string): Promise<void> {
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
    session.view = await approveAllianceRequest(
      session.view.player.id,
      targetPlayerId,
    );
    setFlash("notice", "Request approved.");
    reloadAllianceRecruitingDirectory();
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Approve failed.",
      applied: (view) =>
        Boolean(view.alliance?.members.some((m) => m.playerId === targetPlayerId)),
      successNotice: () => "Request approved.",
    });
  } finally {
    releaseActionFocus();
    session.busy = false;
    schedulePaint();
  }
}

export async function doRejectAllianceRequest(targetPlayerId: string): Promise<void> {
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
    session.view = await rejectAllianceRequest(
      session.view.player.id,
      targetPlayerId,
    );
    setFlash("notice", "Request rejected.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Reject failed.",
      applied: (view) =>
        !view.alliance?.pendingRequests?.some((r) => r.playerId === targetPlayerId),
      successNotice: () => "Request rejected.",
    });
  } finally {
    releaseActionFocus();
    session.busy = false;
    schedulePaint();
  }
}

export async function doLeaveAlliance(): Promise<void> {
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
    session.view = await leaveAllianceRequest(session.view.player.id);
    setFlash("notice", "Left alliance.");
    reloadAllianceRecruitingDirectory();
  } catch (err) {
    const beforeAllianceId = session.view?.alliance?.id;
    await settleMutation({
      err,
      failureFallback: "Alliance leave failed.",
      applied: (view) => beforeAllianceId != null && view.alliance == null,
      successNotice: () => "Left alliance.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doDisbandAlliance(): Promise<void> {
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
    session.view = await disbandAllianceRequest(session.view.player.id);
    setFlash("notice", "Alliance disbanded.");
    reloadAllianceRecruitingDirectory();
  } catch (err) {
    const beforeAllianceId = session.view?.alliance?.id;
    await settleMutation({
      err,
      failureFallback: "Disband failed.",
      applied: (view) => beforeAllianceId != null && view.alliance == null,
      successNotice: () => "Alliance disbanded.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doKickAllianceMember(targetPlayerId: string): Promise<void> {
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
    session.view = await kickAllianceRequest(
      session.view.player.id,
      targetPlayerId,
    );
    setFlash("notice", "Member kicked.");
    reloadAllianceRecruitingDirectory();
  } catch (err) {
    const beforeMember = session.view?.alliance?.members.some(
      (m) => m.playerId === targetPlayerId,
    );
    await settleMutation({
      err,
      failureFallback: "Kick failed.",
      applied: (view) =>
        beforeMember === true &&
        !view.alliance?.members.some((m) => m.playerId === targetPlayerId),
      successNotice: () => "Member kicked.",
    });
  } finally {
    releaseActionFocus();
    session.busy = false;
    schedulePaint();
  }
}

export async function doPinAllianceNotice(text: string): Promise<void> {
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
    session.view = await pinAllianceNoticeRequest(session.view.player.id, text);
    reloadAllianceRecruitingDirectory();
    setFlash("notice", "Notice pinned.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not pin that notice.",
      applied: () => false,
      successNotice: () => "Notice pinned.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doEditAllianceNotice(noticeId: string, text: string): Promise<void> {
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
    session.view = await editAllianceNoticeRequest(session.view.player.id, noticeId, text);
    reloadAllianceRecruitingDirectory();
    setFlash("notice", "Notice updated.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not update that notice.",
      applied: () => false,
      successNotice: () => "Notice updated.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doDeleteAllianceNotice(noticeId: string): Promise<void> {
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
    session.view = await deleteAllianceNoticeRequest(session.view.player.id, noticeId);
    reloadAllianceRecruitingDirectory();
    setFlash("notice", "Notice deleted.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not delete that notice.",
      applied: () => false,
      successNotice: () => "Notice deleted.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doSetAllianceMemberTitle(
  targetPlayerId: string,
  title: string,
): Promise<void> {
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
    session.view = await setAllianceMemberTitleRequest(
      session.view.player.id,
      targetPlayerId,
      title,
    );
    setFlash("notice", title.trim() ? "Title updated." : "Title cleared.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not update that title.",
      applied: (view) =>
        (view.alliance?.members.find((member) => member.playerId === targetPlayerId)?.title ??
          "") === title.trim(),
      successNotice: () => "Title updated.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doSetAllianceRole(
  targetPlayerId: string,
  role: AllianceRole,
): Promise<void> {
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
    session.view = await setAllianceRoleRequest(
      session.view.player.id,
      targetPlayerId,
      role,
    );
    setFlash("notice", "Role updated.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Role change failed.",
      applied: (view) =>
        view.alliance?.members.find((m) => m.playerId === targetPlayerId)
          ?.role === role,
      successNotice: () => "Role updated.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doSetAllianceJoinMode(
  joinMode: AllianceJoinMode,
): Promise<void> {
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
    session.view = await setAllianceJoinModeRequest(
      session.view.player.id,
      joinMode,
    );
    setFlash("notice", `Join mode: ${joinMode}.`);
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Join mode change failed.",
      applied: (view) => view.alliance?.joinMode === joinMode,
      successNotice: () => `Join mode: ${joinMode}.`,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doSetAllianceRecruiting(
  recruitmentBlurb: string,
  recruiting: boolean,
  applicationNote: string,
): Promise<void> {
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
    session.view = await setAllianceRecruitingRequest(session.view.player.id, {
      recruitmentBlurb,
      recruiting,
      applicationNote,
    });
    setFlash("notice", "Recruiting updated.");
    reloadAllianceRecruitingDirectory();
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Recruiting update failed.",
      applied: () => false,
      successNotice: () => "Recruiting updated.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doDonateAlliance(
  planetId: string,
  metal: number,
  crystal: number,
  deuterium: number,
): Promise<void> {
  if (!session.view) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  const gift = {
    metal: Math.max(0, Math.floor(metal || 0)),
    crystal: Math.max(0, Math.floor(crystal || 0)),
    deuterium: Math.max(0, Math.floor(deuterium || 0)),
  };
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    session.view = await donateAllianceRequest(session.view.player.id, {
      planetId,
      ...gift,
    });
    setFlash("notice", "Donation sent to the alliance treasury.");
  } catch (err) {
    const before = session.view.alliance?.treasury;
    await settleMutation({
      err,
      failureFallback: "Donation failed.",
      applied: (view) => {
        const treasury = view.alliance?.treasury;
        if (!treasury || !before) return false;
        return (
          treasury.metal === before.metal + gift.metal &&
          treasury.crystal === before.crystal + gift.crystal &&
          treasury.deuterium === before.deuterium + gift.deuterium
        );
      },
      successNotice: () => "Donation sent to the alliance treasury.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doBuyAllianceResearch(researchId: string): Promise<void> {
  if (!session.view) return;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return;
  }
  const before =
    session.view.alliance?.researchRows?.find((row) => row.id === researchId)
      ?.level ?? 0;
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    session.view = await buyAllianceResearchRequest(
      session.view.player.id,
      researchId,
    );
    setFlash("notice", "Alliance research increased.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Alliance research failed.",
      applied: (view) =>
        (view.alliance?.researchRows?.find((row) => row.id === researchId)
          ?.level ?? 0) > before,
      successNotice: () => "Alliance research increased.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doSetAllianceClass(
  allianceClass: AllianceClassId | null,
): Promise<void> {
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
    session.view = await setAllianceClassRequest(
      session.view.player.id,
      allianceClass,
    );
    setFlash("notice", allianceClass ? `Alliance class: ${allianceClass}.` : "Alliance class cleared.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Alliance class change failed.",
      applied: (view) =>
        (view.alliance?.allianceClass ?? null) === allianceClass,
      successNotice: () =>
        allianceClass ? `Alliance class: ${allianceClass}.` : "Alliance class cleared.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doPostAllianceChat(body: string): Promise<void> {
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
    session.view = await postAllianceChatRequest(body);
    setFlash("notice", "Message posted.");
  } catch (err) {
    const beforeChatIds = new Set(
      session.view?.alliance?.chat?.map((m) => m.id) ?? [],
    );
    await settleMutation({
      err,
      failureFallback: "Chat post failed.",
      applied: (view) =>
        view.alliance?.chat?.some(
          (m) => !beforeChatIds.has(m.id) && m.body === body,
        ) ?? false,
      successNotice: () => "Message posted.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doShareAllianceIntel(spyReportId: string): Promise<void> {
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
    session.view = await shareAllianceIntelRequest(spyReportId);
    setFlash("notice", "Spy report shared with the alliance.");
  } catch (err) {
    const beforeIntelIds = new Set(
      session.view?.alliance?.intel?.map((i) => i.id) ?? [],
    );
    await settleMutation({
      err,
      failureFallback: "Intel share failed.",
      applied: (view) =>
        view.alliance?.intel?.some(
          (i) => !beforeIntelIds.has(i.id) && i.spyReportId === spyReportId,
        ) ?? false,
      successNotice: () => "Spy report shared with the alliance.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doDeleteAllianceIntel(intelId: string): Promise<void> {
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
    session.view = await deleteAllianceIntelRequest(intelId);
    setFlash("notice", "Intel removed.");
  } catch (err) {
    const beforeIntel = session.view?.alliance?.intel?.some(
      (i) => i.id === intelId,
    );
    await settleMutation({
      err,
      failureFallback: "Intel remove failed.",
      applied: (view) =>
        beforeIntel === true &&
        !view.alliance?.intel?.some((i) => i.id === intelId),
      successNotice: () => "Intel removed.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doUpsertAllianceMarker(
  coords: Coordinates,
  note: string,
): Promise<void> {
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
    session.view = await upsertAllianceMarkerRequest(coords, note);
    setFlash("notice", `Marker set on ${fmtCoords(coords)}.`);
  } catch (err) {
    const beforeMarkerId = session.view?.alliance?.markers?.find(
      (m) =>
        m.coords.galaxy === coords.galaxy &&
        m.coords.system === coords.system &&
        m.coords.slot === coords.slot,
    )?.id;
    await settleMutation({
      err,
      failureFallback: "Marker failed.",
      applied: (view) => {
        const match = view.alliance?.markers?.find(
          (m) =>
            m.coords.galaxy === coords.galaxy &&
            m.coords.system === coords.system &&
            m.coords.slot === coords.slot,
        );
        return (
          match != null &&
          (match.id !== beforeMarkerId || match.note === note)
        );
      },
      successNotice: () => `Marker set on ${fmtCoords(coords)}.`,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doDeleteAllianceMarker(markerId: string): Promise<void> {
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
    session.view = await deleteAllianceMarkerRequest(markerId);
    setFlash("notice", "Marker removed.");
  } catch (err) {
    const beforeMarker = session.view?.alliance?.markers?.some(
      (m) => m.id === markerId,
    );
    await settleMutation({
      err,
      failureFallback: "Marker remove failed.",
      applied: (view) =>
        beforeMarker === true &&
        !view.alliance?.markers?.some((m) => m.id === markerId),
      successNotice: () => "Marker removed.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doProposeJointStrike(
  coords: Coordinates,
  note?: string,
  mission?: "raid" | "pirateRaid",
): Promise<void> {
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
    const result = await proposeAllianceStrikeRequest({
      coords,
      note,
      mission,
    });
    session.view = result.view;
    const label = fmtCoords(coords);
    if (result.acsPrefill) {
      session.pendingAcsPrefill = result.acsPrefill;
      navigateTo("fleet");
      if (wireJointStrikeForm(result.acsPrefill)) {
        session.pendingAcsPrefill = null;
      }
      setFlash(
        "notice",
        `Joint Strike armed for ${label}. Launch to open it for alliance mates.`,
      );
      return;
    }
    setFlash("notice", `Joint Strike on ${label}.`);
  } catch (err) {
    const beforeAcsIds = new Set(
      (session.view?.openAcsGroups ?? []).map((g) => g.id),
    );
    const label = fmtCoords(coords);
    await settleMutation({
      err,
      failureFallback: "Joint Strike proposal failed.",
      applied: (view) =>
        view.openAcsGroups.some(
          (g) =>
            !beforeAcsIds.has(g.id) &&
            g.targetCoords.galaxy === coords.galaxy &&
            g.targetCoords.system === coords.system &&
            g.targetCoords.slot === coords.slot,
        ),
      successNotice: () => `Joint Strike on ${label}.`,
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export function fleetStrikeTarget(): {
  coords: Coordinates;
  mission: "raid" | "pirateRaid";
} | null {
  const view = session.view;
  const form = root.querySelector<HTMLFormElement>("#fleet-form");
  if (!view || !form) return null;
  const target = form.querySelector<HTMLSelectElement>("#fleet-target");
  const raw = target?.value ?? "";
  const coords = coordsFromFleetTarget(view, raw);
  if (!coords) return null;
  const selected = form.querySelector<HTMLSelectElement | HTMLInputElement>(
    '[name="fleet-mission"]',
  );
  const mission = selected?.value === "pirateRaid" ? "pirateRaid" : "raid";
  return { coords, mission };
}

function hasRelation(
  view: PlayerView,
  allianceId: string,
  kind: "nap" | "war",
  status: "pending" | "active",
): boolean {
  return (
    view.alliance?.relations?.some(
      (row) =>
        row.allianceId === allianceId && row.kind === kind && row.status === status,
    ) ?? false
  );
}

export async function doOfferAllianceNap(allianceId: string): Promise<void> {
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
    session.view = await offerAllianceNapRequest(session.view.player.id, allianceId);
    setFlash("notice", "Non-aggression pact offered.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Pact offer failed.",
      applied: (view) => hasRelation(view, allianceId, "nap", "pending"),
      successNotice: () => "Non-aggression pact offered.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doAcceptAllianceNap(allianceId: string): Promise<void> {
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
    session.view = await acceptAllianceNapRequest(session.view.player.id, allianceId);
    setFlash("notice", "Non-aggression pact accepted.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not accept the pact.",
      applied: (view) => hasRelation(view, allianceId, "nap", "active"),
      successNotice: () => "Non-aggression pact accepted.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doDeclareAllianceWar(allianceId: string): Promise<void> {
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
    session.view = await declareAllianceWarRequest(session.view.player.id, allianceId);
    setFlash("notice", "War declared.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not declare war.",
      applied: (view) => hasRelation(view, allianceId, "war", "active"),
      successNotice: () => "War declared.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doCancelAllianceRelation(allianceId: string): Promise<void> {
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
    session.view = await cancelAllianceRelationRequest(session.view.player.id, allianceId);
    setFlash("notice", "Relation cancelled.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Could not cancel that relation.",
      applied: (view) =>
        !(view.alliance?.relations ?? []).some((row) => row.allianceId === allianceId),
      successNotice: () => "Relation cancelled.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doInviteAlliance(targetPlayerId: string): Promise<void> {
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
    session.view = await inviteAllianceRequest(
      session.view.player.id,
      targetPlayerId,
    );
    setFlash("notice", "Invite sent.");
  } catch (err) {
    const beforeInvites = new Set(
      session.view?.alliance?.pendingInvites?.map((i) => i.playerId) ?? [],
    );
    await settleMutation({
      err,
      failureFallback: "Invite failed.",
      applied: (view) =>
        view.alliance?.pendingInvites?.some(
          (i) => i.playerId === targetPlayerId && !beforeInvites.has(i.playerId),
        ) ?? false,
      successNotice: () => "Invite sent.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

function armAllianceAction(): boolean {
  if (!session.view) return false;
  if (session.busy) {
    setFlash("error", "Still applying the last action — try again in a moment.");
    schedulePaint();
    return false;
  }
  session.busy = true;
  clearFlash();
  schedulePaint();
  return true;
}

export async function doSurrenderWar(warId: string): Promise<void> {
  if (!armAllianceAction() || !session.view) return;
  try {
    session.view = await surrenderAllianceWarRequest(session.view.player.id, warId);
    setFlash("notice", "War surrendered.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Surrender failed.",
      applied: (view) => !view.alliance?.wars?.some((war) => war.warId === warId),
      successNotice: () => "War surrendered.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doJoinWar(warId: string, side: string): Promise<void> {
  if (!armAllianceAction() || !session.view) return;
  try {
    session.view = await joinAllianceWarRequest(session.view.player.id, warId, side);
    setFlash("notice", "Join request sent.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Join request failed.",
      applied: () => false,
      successNotice: () => "Join request sent.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doResolveWarJoin(
  warId: string,
  allianceId: string,
  accept: boolean,
): Promise<void> {
  if (!armAllianceAction() || !session.view) return;
  try {
    session.view = await resolveAllianceWarJoinRequest(
      session.view.player.id,
      warId,
      allianceId,
      Boolean(accept),
    );
    setFlash("notice", accept ? "Ally joined the war." : "Join request rejected.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Join answer failed.",
      applied: () => false,
      successNotice: () => (accept ? "Ally joined the war." : "Join request rejected."),
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doSetWarCapital(planetId: string): Promise<void> {
  if (!armAllianceAction() || !session.view) return;
  try {
    session.view = await setWarCapitalRequest(session.view.player.id, planetId);
    setFlash("notice", "War capital set.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "War capital failed.",
      applied: (view) => view.alliance?.warCapital?.planetId === planetId,
      successNotice: () => "War capital set.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}

export async function doSendAllianceMail(to: string, body: string): Promise<void> {
  if (!session.view || session.busy) return;
  session.busy = true;
  clearFlash();
  schedulePaint();
  try {
    await postAllianceMail(to, body);
    await reloadAllianceMail();
    setFlash("notice", "Alliance message sent.");
  } catch (err) {
    await settleMutation({
      err,
      failureFallback: "Alliance message failed.",
      applied: () => false,
      successNotice: () => "Alliance message sent.",
    });
  } finally {
    session.busy = false;
    schedulePaint();
  }
}
