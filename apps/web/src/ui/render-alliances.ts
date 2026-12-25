import {
  ALLIANCE_APPLICATION_NOTE_MAX,
  ALLIANCE_CLASS_BONUSES,
  ALLIANCE_CLASS_ORDER,
  ALLIANCE_MAIL_MAX_CHARS,
  ALLIANCE_RECRUITMENT_BLURB_MAX,
  ALLIANCE_RESEARCH,
  ALLIANCE_RESEARCH_ORDER,
  DEFENSES,
  SHIPS,
  allianceResearchNextCost,
  type AllianceClassId,
  type AllianceGalaxyMarker,
  type AllianceIntelStamp,
  type AllianceJoinMode,
  type AllianceListEntry,
  type AllianceNoticeView,
  type AllianceRecruitingEntry,
  type AllianceResearchView,
  type AllianceRole,
  type PlayerView,
} from "@starhold/game";
import { fmt, fmtCompact, fmtCoords, fmtCoordsLink } from "./format";
import { registerLazy } from "./lazy-slots";
import {
  ALLIANCE_TAB_LABELS,
  ALLIANCE_TABS,
  allianceMsgFromUrl,
  allianceTabFromUrl,
  type AllianceMsgView,
  type AllianceTab,
} from "./nav";
import { allianceMailRowsForView } from "./alliance-mail-panel";
import { escapeAttr, escapeHtml } from "./render-escape";

function canModerate(role: AllianceRole): boolean {
  return role === "founder" || role === "officer";
}

function stockLine(
  stock: Partial<Record<string, number>> | null,
  names: Record<string, { name: string }>,
): string {
  if (!stock) return "";
  return Object.entries(stock)
    .filter(([, count]) => (count ?? 0) > 0)
    .map(([id, count]) => `${fmt(count ?? 0)}× ${names[id]?.name ?? id}`)
    .join(", ");
}

function intelSnapshotText(stamp: AllianceIntelStamp): string {
  const snap = stamp.snapshot;
  const bits: string[] = [snap.summary];
  if (snap.resources) {
    bits.push(
      `resources ${fmt(snap.resources.metal)}/${fmt(snap.resources.crystal)}/${fmt(snap.resources.deuterium)}`,
    );
  }
  const ships = stockLine(snap.ships, SHIPS);
  if (ships) bits.push(ships);
  const defenses = stockLine(snap.defenses, DEFENSES);
  if (defenses) bits.push(defenses);
  return bits.join(" · ");
}

function researchRowsFor(view: PlayerView): AllianceResearchView[] {
  const alliance = view.alliance;
  if (!alliance) return [];
  if (alliance.researchRows && alliance.researchRows.length > 0) {
    return alliance.researchRows;
  }
  const officer = canModerate(alliance.myRole);
  return ALLIANCE_RESEARCH_ORDER.map((id) => {
    const spec = ALLIANCE_RESEARCH[id];
    const nextCost = allianceResearchNextCost(0);
    return {
      id,
      name: spec.name,
      category: spec.category,
      level: 0,
      bonusText:
        spec.mode === "fuel"
          ? `Fuel ×1`
          : `+0% ${spec.appliesTo}`,
      nextCost,
      canBuy: false,
      blockedReason: officer
        ? "Treasury cannot pay this cost."
        : "Only the Leader or an Officer can buy.",
    };
  });
}

function treasurySection(view: PlayerView, busy: boolean): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  const treasury = alliance.treasury ?? { metal: 0, crystal: 0, deuterium: 0 };
  const donations = (alliance.donations ?? []).slice(0, 10);
  const planets = view.ownedPlanets ?? [];
  const planetOptions = planets
    .map(
      (planet) =>
        `<option value="${escapeAttr(planet.id)}"${planet.isActive ? " selected" : ""}>${escapeHtml(planet.name)} · ${fmtCompact(planet.resources.metal)}m ${fmtCompact(planet.resources.crystal)}c ${fmtCompact(planet.resources.deuterium)}d</option>`,
    )
    .join("");
  const donationLines = donations.length
    ? donations
        .map(
          (row) =>
            `<li data-testid="alliance-donation-${escapeAttr(String(row.at))}-${escapeAttr(row.playerId)}">${escapeHtml(row.name)} · ${fmt(row.metal)}m ${fmt(row.crystal)}c ${fmt(row.deuterium)}d</li>`,
        )
        .join("")
    : `<li class="hint">No donations yet.</li>`;
  return `
    <section class="alliance-section" data-testid="alliance-treasury">
      <h3>Treasury</h3>
      <p class="hint" data-testid="alliance-treasury-balances">
        <span data-testid="alliance-treasury-metal">Metal ${fmt(treasury.metal)}</span>
        · <span data-testid="alliance-treasury-crystal">Crystal ${fmt(treasury.crystal)}</span>
        · <span data-testid="alliance-treasury-deuterium">Deuterium ${fmt(treasury.deuterium)}</span>
      </p>
      <form id="alliance-donate-form" class="alliance-form alliance-donate-form" data-testid="alliance-donate-form">
        <label>Planet
          <select name="alliance-donate-planet" data-testid="alliance-donate-planet" ${busy || planets.length === 0 ? "disabled" : ""}>
            ${planetOptions || `<option value="">No planet</option>`}
          </select>
        </label>
        <label>
          <span class="alliance-donate-label">Metal
            <button type="button" class="alliance-donate-max" data-testid="alliance-donate-max-metal" ${busy || planets.length === 0 ? "disabled" : ""}>Max</button>
          </span>
          <input type="number" name="alliance-donate-metal" data-testid="alliance-donate-metal" min="0" step="1" value="0" ${busy ? "disabled" : ""} />
        </label>
        <label>
          <span class="alliance-donate-label">Crystal
            <button type="button" class="alliance-donate-max" data-testid="alliance-donate-max-crystal" ${busy || planets.length === 0 ? "disabled" : ""}>Max</button>
          </span>
          <input type="number" name="alliance-donate-crystal" data-testid="alliance-donate-crystal" min="0" step="1" value="0" ${busy ? "disabled" : ""} />
        </label>
        <label>
          <span class="alliance-donate-label">Deuterium
            <button type="button" class="alliance-donate-max" data-testid="alliance-donate-max-deuterium" ${busy || planets.length === 0 ? "disabled" : ""}>Max</button>
          </span>
          <input type="number" name="alliance-donate-deuterium" data-testid="alliance-donate-deuterium" min="0" step="1" value="0" ${busy ? "disabled" : ""} />
        </label>
        <button type="submit" data-testid="alliance-donate-btn" ${busy ? "disabled" : ""}>Donate</button>
      </form>
      <p class="hint">Donations are final. There is no withdrawal.</p>
      <ul class="alliance-roster" data-testid="alliance-donations">${donationLines}</ul>
    </section>`;
}

function researchSection(view: PlayerView, busy: boolean): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  const officer = canModerate(alliance.myRole);
  const rows = researchRowsFor(view)
    .map((row) => {
      const cost = `${fmt(row.nextCost.metal)}m ${fmt(row.nextCost.crystal)}c ${fmt(row.nextCost.deuterium)}d`;
      const buy = officer
        ? `<button type="button" data-alliance-research-buy="${escapeAttr(row.id)}" data-testid="alliance-research-buy-${escapeAttr(row.id)}" ${busy || !row.canBuy ? "disabled" : ""}>Buy</button>`
        : "";
      const reason = row.blockedReason
        ? `<span class="hint" data-testid="alliance-research-blocked-${escapeAttr(row.id)}">${escapeHtml(row.blockedReason)}</span>`
        : "";
      return `<li class="alliance-research-row" data-testid="alliance-research-${escapeAttr(row.id)}">
        <span><strong>${escapeHtml(row.name)}</strong> · ${escapeHtml(row.category)} · level ${fmt(row.level)}</span>
        <span data-testid="alliance-research-bonus-${escapeAttr(row.id)}">${escapeHtml(row.bonusText)}</span>
        <span data-testid="alliance-research-cost-${escapeAttr(row.id)}">Next ${cost}</span>
        ${buy}${reason}
      </li>`;
    })
    .join("");
  return `
    <section class="alliance-section" data-testid="alliance-research">
      <h3>Research</h3>
      <p class="hint">Each level is instant. Cost rises. There is no max level. Ships only.</p>
      <ul class="alliance-roster">${rows}</ul>
    </section>`;
}

function chatSection(view: PlayerView, busy: boolean): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  const chat = alliance.chat ?? [];
  const lines = chat.length
    ? chat
        .map(
          (m) =>
            `<p class="alliance-chat-line" data-testid="alliance-chat-${escapeAttr(m.id)}"><strong>${escapeHtml(m.displayName)}</strong> ${escapeHtml(m.body)}</p>`,
        )
        .join("")
    : `<p class="hint" data-testid="alliance-chat-empty">No messages yet.</p>`;
  return `
    <section class="alliance-section" data-testid="alliance-chat">
      <h3>Chat</h3>
      <div class="alliance-chat-log" data-testid="alliance-chat-log">${lines}</div>
      <form id="alliance-chat-form" class="alliance-form alliance-chat-form" data-testid="alliance-chat-form">
        <label>Message
          <input type="text" name="alliance-chat-body" data-testid="alliance-chat-body" maxlength="500" required ${busy ? "disabled" : ""} />
        </label>
        <button type="submit" data-testid="alliance-chat-send" ${busy ? "disabled" : ""}>Send</button>
      </form>
    </section>`;
}

function intelSection(view: PlayerView, busy: boolean): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  const intel = alliance.intel ?? [];
  const rows = intel.length
    ? `<ul class="alliance-roster" data-testid="alliance-intel-list">
        ${intel
          .map((stamp) => {
            const canRemove =
              stamp.sharedByPlayerId === view.player.id ||
              canModerate(alliance.myRole);
            return `<li class="alliance-member" data-testid="alliance-intel-${escapeAttr(stamp.id)}">
              <span><strong>${escapeHtml(stamp.targetLabel)}</strong> @ ${fmtCoordsLink(stamp.targetCoords)} · ${escapeHtml(stamp.sharedByName)}</span>
              <details>
                <summary data-testid="alliance-intel-open-${escapeAttr(stamp.id)}">Open</summary>
                <p class="meta">${escapeHtml(intelSnapshotText(stamp))}</p>
              </details>
              ${
                canRemove
                  ? `<button type="button" data-alliance-intel-delete="${escapeAttr(stamp.id)}" data-testid="alliance-intel-delete-${escapeAttr(stamp.id)}" ${busy ? "disabled" : ""}>Remove</button>`
                  : ""
              }
            </li>`;
          })
          .join("")}
      </ul>`
    : `<p class="hint" data-testid="alliance-intel-empty">No shared intel yet. Share a spy report from Fleet.</p>`;
  return `
    <section class="alliance-section" data-testid="alliance-intel">
      <h3>Intel</h3>
      ${rows}
    </section>`;
}

function markerRemoveAllowed(
  marker: AllianceGalaxyMarker,
  playerId: string,
  role: AllianceRole,
): boolean {
  return marker.createdByPlayerId === playerId || canModerate(role);
}

function markersSection(view: PlayerView, busy: boolean): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  const markers = alliance.markers ?? [];
  const rows = markers.length
    ? `<ul class="alliance-roster" data-testid="alliance-marker-list">
        ${markers
          .map((marker) => {
            const note = marker.note ? ` · ${escapeHtml(marker.note)}` : "";
            const remove = markerRemoveAllowed(
              marker,
              view.player.id,
              alliance.myRole,
            )
              ? `<button type="button" data-alliance-marker-remove="${escapeAttr(marker.id)}" data-testid="alliance-marker-remove-${escapeAttr(marker.id)}" ${busy ? "disabled" : ""}>Remove</button>`
              : "";
            return `<li class="alliance-member" data-testid="alliance-marker-${escapeAttr(marker.id)}">
              <span>${fmtCoordsLink(marker.coords)}${note} · ${escapeHtml(marker.createdByName)}</span>
              ${remove}
            </li>`;
          })
          .join("")}
      </ul>`
    : `<p class="hint" data-testid="alliance-markers-empty">No galaxy markers.</p>`;
  return `
    <section class="alliance-section" data-testid="alliance-markers">
      <h3>Markers</h3>
      ${rows}
    </section>`;
}

function roleLabel(role: string): string {
  switch (role) {
    case "founder":
      return "Leader";
    case "officer":
      return "Officer";
    case "member":
      return "Member";
    default:
      return role;
  }
}

function allianceClassBlurb(id: AllianceClassId | null): string {
  if (!id) return "No alliance class.";
  const b = ALLIANCE_CLASS_BONUSES[id];
  const parts: string[] = [];
  const mark = (n: number, label: string) => {
    if (n !== 1) parts.push(`${label} ×${n.toFixed(2)}`);
  };
  mark(b.fleetSpeed, "fleet speed");
  mark(b.shipShield, "ship shields");
  mark(b.shipWeapon, "ship weapons");
  mark(b.shipCost, "ship cost");
  mark(b.shipTime, "ship time");
  mark(b.loot, "loot");
  mark(b.buildingCost, "building cost");
  mark(b.buildingTime, "building time");
  mark(b.empireMissionSpeed, "in-empire speed");
  mark(b.defenseStat, "defense hull/armor/shields");
  mark(b.mineOutput, "mine output");
  mark(b.expeditionAmount, "expedition amount");
  mark(b.colonyFieldMult, "colony fields");
  mark(b.recyclerSpeed, "recycler speed");
  if (b.expeditionRollShift !== 0) {
    parts.push(
      `expedition good +${fmt(b.expeditionRollShift)} / bad −${fmt(b.expeditionRollShift)}`,
    );
  }
  return parts.join(" · ");
}

function allianceClassSection(
  alliance: NonNullable<PlayerView["alliance"]>,
  busy: boolean,
): string {
  const current = alliance.allianceClass ?? null;
  const title = current ? ALLIANCE_CLASS_BONUSES[current].name : "No class";
  const selector =
    alliance.myRole === "founder"
      ? `<label>Alliance class
          <select data-alliance-class-select data-testid="alliance-class-select" ${busy ? "disabled" : ""}>
            <option value="" ${current == null ? "selected" : ""}>None</option>
            ${ALLIANCE_CLASS_ORDER.map((id) => {
              const def = ALLIANCE_CLASS_BONUSES[id];
              return `<option value="${escapeAttr(id)}" ${current === id ? "selected" : ""}>${escapeHtml(def.name)}</option>`;
            }).join("")}
          </select>
        </label>`
      : "";
  return `<div class="alliance-class" data-testid="alliance-class">
    <p class="hint" data-testid="alliance-class-label">Class: ${escapeHtml(title)}</p>
    <p class="hint" data-testid="alliance-class-bonuses">${escapeHtml(allianceClassBlurb(current))}</p>
    ${selector}
  </div>`;
}

/** Page-scoped directory and the open request-apply panel. Not part of `/api/state`. */
export interface AlliancePageExtras {
  directory?: AllianceRecruitingEntry[] | null;
  requestAllianceId?: string | null;
}

type DirectoryRow = AllianceListEntry & Partial<AllianceRecruitingEntry>;

function recruitingRow(row: DirectoryRow): row is AllianceRecruitingEntry {
  return typeof row.recruiting === "boolean";
}

function recruitingFlagHtml(row: AllianceRecruitingEntry): string {
  const label = row.recruiting ? "Recruiting" : "Not recruiting";
  return `<span class="meta" data-testid="alliance-recruiting-${escapeAttr(row.id)}" data-recruiting="${row.recruiting ? "1" : "0"}">${escapeHtml(label)}</span>`;
}

function recruitingBlurbHtml(row: AllianceRecruitingEntry): string {
  if (!row.recruitmentBlurb) return "";
  return `<span class="alliance-blurb" data-testid="alliance-blurb-${escapeAttr(row.id)}">${escapeHtml(row.recruitmentBlurb)}</span>`;
}

function requestConfirmHtml(row: DirectoryRow, busy: boolean): string {
  const note = row.applicationNote ?? "";
  const noteHtml = note
    ? `<p class="hint" data-testid="alliance-application-note">${escapeHtml(note)}</p>`
    : `<p class="hint" data-testid="alliance-application-note">No application note.</p>`;
  return `<div class="alliance-request-confirm" data-testid="alliance-request-confirm-${escapeAttr(row.id)}">
      ${noteHtml}
      <span class="alliance-member-actions">
        <button type="button" data-alliance-request-confirm="${escapeAttr(row.id)}" data-testid="alliance-request-send-${escapeAttr(row.id)}" ${busy ? "disabled" : ""}>Confirm request</button>
        <button type="button" data-alliance-request-dismiss data-testid="alliance-request-dismiss" ${busy ? "disabled" : ""}>Cancel</button>
      </span>
    </div>`;
}

function recruitmentSummary(
  allianceId: string,
  page: AlliancePageExtras | null | undefined,
): string {
  const row = page?.directory?.find((entry) => entry.id === allianceId);
  if (!row) return "";
  const blurb = row.recruitmentBlurb
    ? ` · <span data-testid="alliance-recruitment-blurb">${escapeHtml(row.recruitmentBlurb)}</span>`
    : "";
  return `<p class="hint" data-testid="alliance-recruitment-summary"><span data-testid="alliance-recruiting-flag">${row.recruiting ? "Recruiting" : "Not recruiting"}</span>${blurb}</p>`;
}

function recruitingForm(
  allianceId: string,
  page: AlliancePageExtras | null | undefined,
  busy: boolean,
): string {
  const loaded = Array.isArray(page?.directory);
  const row = page?.directory?.find((entry) => entry.id === allianceId);
  const blurb = row?.recruitmentBlurb ?? "";
  const note = row?.applicationNote ?? "";
  const recruiting = row?.recruiting === true;
  const disabled = busy || !loaded;
  const lock = disabled ? "disabled" : "";
  return `<form id="alliance-recruiting-form" class="alliance-form alliance-recruiting-form" data-testid="alliance-recruiting-form">
      <label>Recruitment blurb
        <input type="text" name="alliance-recruitment-blurb" data-testid="alliance-recruitment-blurb" maxlength="${ALLIANCE_RECRUITMENT_BLURB_MAX}" value="${escapeAttr(blurb)}" ${lock} />
      </label>
      <label class="alliance-recruiting-check">
        <input type="checkbox" name="alliance-recruiting" data-testid="alliance-recruiting-flag-input" ${recruiting ? "checked" : ""} ${lock} />
        Recruiting
      </label>
      <label>Application note
        <textarea name="alliance-application-note" data-testid="alliance-application-note-input" maxlength="${ALLIANCE_APPLICATION_NOTE_MAX}" ${lock}>${escapeHtml(note)}</textarea>
      </label>
      <button type="submit" data-testid="alliance-recruiting-save" ${lock}>Save recruiting</button>
    </form>`;
}

function joinModeLabel(mode: AllianceJoinMode): string {
  if (mode === "invite") return "Invite only";
  if (mode === "request") return "Request";
  return "Open";
}

function createFormHtml(busy: boolean): string {
  return `
    <form id="alliance-create-form" class="alliance-form" data-testid="alliance-create-form">
      <label>Name
        <input type="text" name="alliance-name" data-testid="alliance-name" maxlength="30" minlength="3" required placeholder="Solar Guard" ${busy ? "disabled" : ""} />
      </label>
      <label>Tag
        <input type="text" name="alliance-tag" data-testid="alliance-tag" maxlength="4" minlength="2" required placeholder="SOL" ${busy ? "disabled" : ""} />
      </label>
      <label>Join mode
        <select name="alliance-join-mode" data-testid="alliance-join-mode" ${busy ? "disabled" : ""}>
          <option value="open" selected>Open</option>
          <option value="invite">Invite only</option>
          <option value="request">Request</option>
        </select>
      </label>
      <button type="submit" data-testid="alliance-create-btn" ${busy ? "disabled" : ""}>Create alliance</button>
    </form>`;
}

function directoryHtml(
  view: PlayerView,
  busy: boolean,
  page?: AlliancePageExtras | null,
): string {
  const rows: DirectoryRow[] = page?.directory ?? view.allianceDirectory ?? [];
  if (rows.length === 0) {
    return `<div class="empty-hangar" data-testid="alliance-directory-empty"><img src="/assets/ui/empty-alliances.webp" alt="" width="128" height="96" /><p class="hint">No alliances yet — create the first.</p><p><a href="#alliance-create-form" data-testid="alliance-empty-create">Create alliance</a></p></div>`;
  }
  return `
    <ul class="alliance-directory" data-testid="alliance-directory">
      ${rows
        .map((a) => {
          const pendingId = view.pendingAllianceRequest?.allianceId;
          const canJoin =
            !view.alliance &&
            !pendingId &&
            a.joinMode === "open" &&
            a.memberCount < a.maxMembers;
          const canRequest =
            !view.alliance &&
            !pendingId &&
            a.joinMode === "request" &&
            a.memberCount < a.maxMembers;
          const sentHere = !view.alliance && pendingId === a.id;
          const requestOpen = page?.requestAllianceId === a.id;
          const action = canJoin
            ? `<button type="button" data-alliance-join="${escapeAttr(a.id)}" data-testid="alliance-join-${escapeAttr(a.id)}" ${busy ? "disabled" : ""}>Join</button>`
            : canRequest
              ? requestOpen
                ? requestConfirmHtml(a, busy)
                : `<button type="button" data-alliance-request="${escapeAttr(a.id)}" data-testid="alliance-request-${escapeAttr(a.id)}" ${busy ? "disabled" : ""}>Request</button>`
              : sentHere
                ? `<span data-testid="alliance-request-sent-${escapeAttr(a.id)}">Request sent</span> <button type="button" data-alliance-request-cancel data-testid="alliance-request-cancel" ${busy ? "disabled" : ""}>Cancel</button>`
                : "";
          const recruiting = recruitingRow(a)
            ? `${recruitingFlagHtml(a)}${recruitingBlurbHtml(a)}`
            : "";
          return `<li class="alliance-dir-row" data-testid="alliance-dir-${escapeAttr(a.id)}">
            <span><strong>[${escapeHtml(a.tag)}]</strong> ${escapeHtml(a.name)}</span>
            <span class="meta">${fmt(a.memberCount)}/${fmt(a.maxMembers)} · ${escapeHtml(joinModeLabel(a.joinMode))}</span>
            ${recruiting}
            ${action}
          </li>`;
        })
        .join("")}
    </ul>`;
}

function rosterHtml(view: PlayerView, busy: boolean): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  const canKick =
    alliance.myRole === "founder" || alliance.myRole === "officer";
  const canPromote = alliance.myRole === "founder";
  return `
    <ul class="alliance-roster" data-testid="alliance-roster">
      ${alliance.members
        .map((m) => {
          const isSelf = m.playerId === view.player.id;
          const actions: string[] = [];
          if (canKick && !isSelf && m.role !== "founder") {
            if (alliance.myRole === "founder" || m.role === "member") {
              actions.push(
                `<button type="button" data-alliance-kick="${escapeAttr(m.playerId)}" data-testid="alliance-kick-${escapeAttr(m.playerId)}" ${busy ? "disabled" : ""}>Kick</button>`,
              );
            }
          }
          if (canPromote && !isSelf && m.role === "member") {
            actions.push(
              `<button type="button" data-alliance-promote="${escapeAttr(m.playerId)}" data-testid="alliance-promote-${escapeAttr(m.playerId)}" ${busy ? "disabled" : ""}>Make Officer</button>`,
            );
          }
          if (canPromote && !isSelf && m.role === "officer") {
            actions.push(
              `<button type="button" data-alliance-demote="${escapeAttr(m.playerId)}" data-testid="alliance-demote-${escapeAttr(m.playerId)}" ${busy ? "disabled" : ""}>Demote</button>`,
            );
          }
          if (canPromote && !isSelf) {
            actions.push(
              `<button type="button" data-alliance-transfer="${escapeAttr(m.playerId)}" data-testid="alliance-transfer-${escapeAttr(m.playerId)}" ${busy ? "disabled" : ""}>Transfer Leader</button>`,
            );
          }
          const title = m.title
            ? ` <span class="meta" data-testid="alliance-title-${escapeAttr(m.playerId)}">${escapeHtml(m.title)}</span>`
            : "";
          const titleEditor =
            canPromote
              ? `<label class="meta">Title <input type="text" maxlength="24" data-alliance-title-for="${escapeAttr(m.playerId)}" data-testid="alliance-title-input-${escapeAttr(m.playerId)}" value="${escapeAttr(m.title ?? "")}" ${busy ? "disabled" : ""} /></label>
                 <button type="button" data-alliance-title-save="${escapeAttr(m.playerId)}" data-testid="alliance-title-save-${escapeAttr(m.playerId)}" ${busy ? "disabled" : ""}>Set title</button>`
              : "";
          return `<li class="alliance-member" data-testid="alliance-member-${escapeAttr(m.playerId)}">
            <span><strong>${escapeHtml(m.name)}</strong>${title}${isSelf ? " (you)" : ""} · ${escapeHtml(roleLabel(m.role))}</span>
            <span class="meta">${fmtCompact(m.pointsHint)} pts</span>
            ${titleEditor || actions.length ? `<span class="alliance-member-actions">${titleEditor}${actions.join(" ")}</span>` : ""}
          </li>`;
        })
        .join("")}
    </ul>`;
}

function requestsHtml(view: PlayerView, busy: boolean): string {
  const alliance = view.alliance;
  if (!alliance || !canModerate(alliance.myRole)) return "";
  const pending = alliance.pendingRequests ?? [];
  if (pending.length === 0) {
    return alliance.joinMode === "request"
      ? `<p class="hint" data-testid="alliance-requests-empty">No pending requests.</p>`
      : "";
  }
  return `
    <ul class="alliance-roster" data-testid="alliance-requests">
      ${pending
        .map(
          (request) => `<li class="alliance-member" data-testid="alliance-request-row-${escapeAttr(request.playerId)}">
            <span>${escapeHtml(request.name)}</span>
            <span class="alliance-member-actions">
              <button type="button" data-alliance-request-approve="${escapeAttr(request.playerId)}" data-testid="alliance-approve-${escapeAttr(request.playerId)}" ${busy ? "disabled" : ""}>Approve</button>
              <button type="button" data-alliance-request-reject="${escapeAttr(request.playerId)}" data-testid="alliance-reject-${escapeAttr(request.playerId)}" ${busy ? "disabled" : ""}>Reject</button>
            </span>
          </li>`,
        )
        .join("")}
    </ul>`;
}

function relationLabel(kind: "nap" | "war", status: "pending" | "active"): string {
  switch (kind) {
    case "nap":
      return status === "pending" ? "NAP · pending" : "NAP";
    case "war":
      return "War";
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

function relationsHtml(view: PlayerView, busy: boolean): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  const rows = alliance.relations ?? [];
  const list =
    rows.length === 0
      ? `<p class="hint" data-testid="alliance-relations-empty">No relations.</p>`
      : `<ul class="alliance-roster" data-testid="alliance-relations">
      ${rows
        .map((row) => {
          const accept = row.canAccept
            ? `<button type="button" data-diplomacy-accept="${escapeAttr(row.allianceId)}" data-testid="alliance-diplomacy-accept-${escapeAttr(row.allianceId)}" ${busy ? "disabled" : ""}>Accept</button>`
            : "";
          const cancel = row.canCancel
            ? `<button type="button" data-diplomacy-cancel="${escapeAttr(row.allianceId)}" data-testid="alliance-diplomacy-cancel-${escapeAttr(row.allianceId)}" ${busy ? "disabled" : ""}>Cancel</button>`
            : "";
          return `<li data-testid="alliance-relation-${escapeAttr(row.allianceId)}">
            <span>[${escapeHtml(row.tag)}] ${escapeHtml(row.name)} · ${escapeHtml(relationLabel(row.kind, row.status))}</span>
            ${accept || cancel ? `<span class="alliance-member-actions">${accept}${cancel}</span>` : ""}
          </li>`;
        })
        .join("")}
    </ul>`;
  const others = (view.allianceDirectory ?? []).filter((entry) => entry.id !== alliance.id);
  const form =
    alliance.myRole !== "founder"
      ? ""
      : others.length === 0
        ? `<p class="hint" data-testid="alliance-diplomacy-none">No other alliance to contact.</p>`
        : `<div class="alliance-form" data-testid="alliance-diplomacy-form">
      <label>Alliance
        <select data-testid="alliance-diplomacy-target" ${busy ? "disabled" : ""}>
          ${others
            .map(
              (entry) =>
                `<option value="${escapeAttr(entry.id)}">[${escapeHtml(entry.tag)}] ${escapeHtml(entry.name)}</option>`,
            )
            .join("")}
        </select>
      </label>
      <button type="button" data-diplomacy-offer="nap" data-testid="alliance-diplomacy-nap" ${busy ? "disabled" : ""}>Offer NAP</button>
      <button type="button" data-diplomacy-offer="war" data-testid="alliance-diplomacy-war" ${busy ? "disabled" : ""}>Declare war</button>
      <p class="hint" data-testid="alliance-diplomacy-hint">A pact starts when the other leader accepts. War starts immediately. Neither one blocks an attack.</p>
    </div>`;
  return `<h3>Relations</h3>${list}${form}`;
}

function warCardsHtml(view: PlayerView, busy: boolean): string {
  const cards = view.alliance?.wars ?? [];
  if (!cards.length) return "";
  return cards
    .map((war) => {
      const side = (row: (typeof cards)[number]["sideA"]) =>
        `<div class="alliance-war-side">
          <strong>${escapeHtml(row.standing)}</strong>
          ${row.alliances.map((item) => `<span>[${escapeHtml(item.tag)}] ${escapeHtml(item.name)}</span>`).join(" ")}
          <span>${fmtCompact(row.destroyed)} destroyed · ${fmt(row.battles)} battles</span>
          <span>${
            row.capital
              ? `Capital [${escapeHtml(row.capital.tag)}] ${escapeHtml(row.capital.name)} ${fmtCoords(row.capital.coords)} · losses ${fmt(row.capitalLosses)}`
              : "No capital"
          }</span>
        </div>`;
      const joins = war.pendingJoins
        .map(
          (row) =>
            `<p>${escapeHtml(row.name)} [${escapeHtml(row.tag)}] wants side ${escapeHtml(row.side)}${row.napWarning ? ` · ${escapeHtml(row.napWarning)}` : ""}
              <button type="button" data-war-join-accept="${escapeAttr(war.warId)}" data-war-join-alliance="${escapeAttr(row.allianceId)}" ${busy ? "disabled" : ""}>Accept</button>
              <button type="button" data-war-join-reject="${escapeAttr(war.warId)}" data-war-join-alliance="${escapeAttr(row.allianceId)}" ${busy ? "disabled" : ""}>Reject</button>
            </p>`,
        )
        .join("");
      return `<article class="alliance-war-card" data-testid="alliance-war-${escapeAttr(war.warId)}">
        <h3>War</h3>
        <p class="hint">Ends ${escapeHtml(new Date(war.endsAt).toISOString().slice(0, 10))}</p>
        ${side(war.sideA)}
        ${side(war.sideB)}
        ${joins}
        ${
          war.canSurrender
            ? `<button type="button" data-war-surrender="${escapeAttr(war.warId)}" data-war-surrender-note="${escapeAttr(war.surrenderNote ?? "")}" ${busy ? "disabled" : ""}>Surrender</button>`
            : ""
        }
        ${
          war.joinNapWarning
            ? `<p class="hint">${escapeHtml(war.joinNapWarning)}</p>`
            : ""
        }
        ${
          war.canJoinA
            ? `<button type="button" data-war-join="a" data-war-id="${escapeAttr(war.warId)}" ${busy ? "disabled" : ""}>Join A</button>`
            : ""
        }
        ${
          war.canJoinB
            ? `<button type="button" data-war-join="b" data-war-id="${escapeAttr(war.warId)}" ${busy ? "disabled" : ""}>Join B</button>`
            : ""
        }
        ${
          war.joinBlockedReason
            ? `<p class="hint">${escapeHtml(war.joinBlockedReason)}</p>`
            : ""
        }
      </article>`;
    })
    .join("");
}

function warAftermathHtml(view: PlayerView): string {
  const row = view.alliance?.warAftermath;
  if (!row) return "";
  const active = Boolean(
    row.declareCooldownUntil ||
      row.immuneUntil ||
      row.researchPenaltyUntil ||
      row.membershipLockUntil ||
      row.truce.length,
  );
  if (!active) return "";
  const date = (ms: number | null) =>
    ms == null ? "" : escapeHtml(new Date(ms).toISOString().slice(0, 10));
  const truce =
    row.truce.length === 0
      ? ""
      : row.truce
          .map((item) => `[${escapeHtml(item.tag)}] until ${date(item.until)}`)
          .join(", ");
  return `<section class="alliance-section alliance-war-aftermath" data-testid="alliance-war-aftermath">
    <h3>After the war</h3>
    <p class="hint">${row.declareCooldownUntil ? `Declare cooldown until ${date(row.declareCooldownUntil)}. ` : ""}${row.immuneUntil ? `Immune until ${date(row.immuneUntil)}. ` : ""}${row.researchPenaltyUntil ? `Research -25% until ${date(row.researchPenaltyUntil)}. ` : ""}${row.membershipLockUntil ? `Membership locked until ${date(row.membershipLockUntil)}. ` : ""}${truce ? `Truce ${truce}.` : "No active truce."}</p>
  </section>`;
}

function warCapitalHtml(view: PlayerView, busy: boolean): string {
  const capital = view.alliance?.warCapital;
  if (!capital) return "";
  const choices = capital.choices
    .map(
      (choice) =>
        `<option value="${escapeAttr(choice.planetId)}">${escapeHtml(choice.name)} ${fmtCoords(choice.coords)}</option>`,
    )
    .join("");
  return `<section class="alliance-section alliance-war-capital" data-testid="alliance-war-capital">
    <h3>War capital</h3>
    <p class="hint">${
      capital.lockedName
        ? `${escapeHtml(capital.lockedName)}${capital.coords ? ` ${fmtCoords(capital.coords)}` : ""} · speed ×${capital.speedMult}`
        : "No war capital"
    }</p>
    ${
      capital.canDesignate
        ? `<form id="alliance-war-capital-form" class="alliance-form">
            <select name="alliance-war-capital-planet" data-testid="alliance-war-capital-planet" ${busy ? "disabled" : ""}>
              <option value="">Choose a mini planet</option>
              ${choices}
            </select>
            <button type="submit" data-testid="alliance-war-capital-set" ${busy ? "disabled" : ""}>Set capital</button>
          </form>`
        : capital.blockedReason
          ? `<p class="hint">${escapeHtml(capital.blockedReason)}</p>`
          : ""
    }
  </section>`;
}

function pastWarsHtml(view: PlayerView): string {
  const rows = view.alliance?.pastWars ?? [];
  const items = rows.length
    ? `<ul>${rows
        .map(
          (row) =>
            `<li>${escapeHtml(row.result)} vs ${row.enemyTags.map((tag) => `[${escapeHtml(tag)}]`).join(" ")} · ${fmtCompact(row.sideDestroyed)} vs ${fmtCompact(row.enemyDestroyed)} · ${escapeHtml(row.reason)}</li>`,
        )
        .join("")}</ul>`
    : `<p class="hint">No finished wars.</p>`;
  return `<section class="alliance-section" data-testid="alliance-past-wars"><h3>Past wars</h3>${items}</section>`;
}

function challengeRewardText(reward: {
  starshards: number;
  metal: number;
  crystal: number;
  deuterium: number;
}): string {
  const parts: string[] = [];
  if (reward.starshards > 0) parts.push(`${fmt(reward.starshards)} Starshards`);
  if (reward.metal > 0) parts.push(`${fmt(reward.metal)} metal`);
  if (reward.crystal > 0) parts.push(`${fmt(reward.crystal)} crystal`);
  if (reward.deuterium > 0) parts.push(`${fmt(reward.deuterium)} deuterium`);
  return parts.join(" · ") || "none";
}

function noticesHtml(
  view: PlayerView,
  busy: boolean,
  page?: AlliancePageExtras | null,
): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  const loaded = page?.directory != null;
  const row = (page?.directory ?? []).find((entry) => entry.id === alliance.id);
  const notices: AllianceNoticeView[] = row?.notices ?? [];
  const canEdit = canModerate(alliance.myRole);
  const items = !loaded
    ? `<p class="hint" data-testid="alliance-notices-loading">Loading notices…</p>`
    : notices.length
    ? `<ul class="alliance-roster" data-testid="alliance-notices">${notices
        .map((notice) => {
          const editor = canEdit
            ? `<label class="meta">Edit
                <textarea maxlength="280" data-alliance-notice-input="${escapeAttr(notice.id)}" data-testid="alliance-notice-input-${escapeAttr(notice.id)}" ${busy ? "disabled" : ""}>${escapeHtml(notice.body)}</textarea>
              </label>
              <span class="alliance-member-actions">
                <button type="button" data-alliance-notice-save="${escapeAttr(notice.id)}" data-testid="alliance-notice-save-${escapeAttr(notice.id)}" ${busy ? "disabled" : ""}>Save</button>
                <button type="button" class="ghost" data-alliance-notice-delete="${escapeAttr(notice.id)}" data-testid="alliance-notice-delete-${escapeAttr(notice.id)}" ${busy ? "disabled" : ""}>Delete</button>
              </span>`
            : `<p data-testid="alliance-notice-body-${escapeAttr(notice.id)}">${escapeHtml(notice.body)}</p>`;
          return `<li class="alliance-member" data-testid="alliance-notice-${escapeAttr(notice.id)}">
            <span class="meta">${escapeHtml(notice.authorName)}</span>
            ${editor}
          </li>`;
        })
        .join("")}</ul>`
    : `<p class="hint" data-testid="alliance-notices-empty">No notices pinned.</p>`;
  const form = canEdit
    ? `<form class="alliance-form" data-testid="alliance-notice-form">
        <label>New notice
          <textarea maxlength="280" data-alliance-notice-draft data-testid="alliance-notice-draft" ${busy ? "disabled" : ""}></textarea>
        </label>
        <button type="button" data-alliance-notice-pin data-testid="alliance-notice-pin" ${busy ? "disabled" : ""}>Pin notice</button>
      </form>`
    : "";
  return `<section class="alliance-section" data-testid="alliance-notice-board">
    <h3>Notice board</h3>
    ${items}
    ${form}
  </section>`;
}

function challengeSection(view: PlayerView, busy: boolean): string {
  const challenge = view.alliance?.weeklyChallenge;
  if (!challenge) return "";
  const pct =
    challenge.target <= 0
      ? 0
      : Math.max(
          0,
          Math.min(100, Math.round((challenge.progress / challenge.target) * 100)),
        );
  const shown = challenge.contributions.slice(0, 12);
  const extra = challenge.contributions.length - shown.length;
  const rows =
    shown.length > 0
      ? shown
          .map((row) => {
            const left = row.member ? "" : " · left";
            return `<li data-testid="alliance-challenge-contribution-${escapeAttr(row.playerId)}">${escapeHtml(row.name)}${left} · ${fmt(row.amount)}</li>`;
          })
          .join("")
      : `<li class="hint">No contributions yet.</li>`;
  const more =
    extra > 0
      ? `<p class="hint" data-testid="alliance-challenge-more">and ${fmt(extra)} more</p>`
      : "";
  const claimLabel = challenge.claimed ? "Claimed" : "Claim";
  return `<section class="alliance-section alliance-challenge" data-testid="alliance-challenge">
    <h3 data-testid="alliance-challenge-title">${escapeHtml(challenge.title)}</h3>
    <p class="hint">${escapeHtml(challenge.detail)}</p>
    <p class="hint" data-testid="alliance-challenge-reset" data-local-until="${challenge.resetsAt}">Resets at the next Monday 00:00 UTC</p>
    <div class="goal-meter" role="progressbar" aria-valuemin="0" aria-valuemax="${challenge.target}" aria-valuenow="${Math.min(challenge.progress, challenge.target)}" aria-label="${escapeAttr(challenge.title)}" data-testid="alliance-challenge-bar">
      <span style="width:${pct}%"></span>
    </div>
    <p class="hint" data-testid="alliance-challenge-progress">${fmt(challenge.progress)} / ${fmt(challenge.target)}</p>
    <p class="hint" data-testid="alliance-challenge-reward">${escapeHtml(challengeRewardText(challenge.reward))}</p>
    <ul class="alliance-roster" data-testid="alliance-challenge-contributions">${rows}</ul>
    ${more}
    <button type="button" class="tap-44" data-claim-alliance-challenge data-testid="alliance-challenge-claim" ${!busy && challenge.canClaim ? "" : "disabled"}>${claimLabel}</button>
  </section>`;
}

function resolvedAllianceTab(tab?: AllianceTab): AllianceTab {
  if (tab) return tab;
  if (typeof window === "undefined" || !window.location) {
    return allianceTabFromUrl("/alliances", "");
  }
  return allianceTabFromUrl(window.location.pathname, window.location.search);
}

function resolvedAllianceMsg(view?: AllianceMsgView): AllianceMsgView {
  if (view) return view;
  if (typeof window === "undefined" || !window.location) {
    return allianceMsgFromUrl("");
  }
  return allianceMsgFromUrl(window.location.search);
}

function inviteBlock(
  alliance: NonNullable<PlayerView["alliance"]>,
  busy: boolean,
): string {
  if (!canModerate(alliance.myRole) || alliance.joinMode !== "invite") return "";
  return `<form id="alliance-invite-form" class="alliance-form" data-testid="alliance-invite-form">
      <label>Invite player id
        <input type="text" name="alliance-invite-id" data-testid="alliance-invite-id" required ${busy ? "disabled" : ""} />
      </label>
      <button type="submit" data-testid="alliance-invite-btn" ${busy ? "disabled" : ""}>Invite</button>
    </form>
    ${
      alliance.pendingInvites.length
        ? `<p class="hint" data-testid="alliance-pending">Pending: ${alliance.pendingInvites
            .map((p) => escapeHtml(p.name))
            .join(", ")}</p>`
        : ""
    }`;
}

function applicationsPanel(view: PlayerView, busy: boolean): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  const requests = requestsHtml(view, busy);
  const invites = inviteBlock(alliance, busy);
  const empty =
    !requests && !invites
      ? `<p class="hint" data-testid="alliance-applications-empty">No applications or invites to review.</p>`
      : "";
  return `${requests}${invites}${empty}`;
}

function otherAllianceId(
  row: { fromAllianceId: string; toAllianceId: string },
  mine: string,
): string {
  return row.fromAllianceId === mine ? row.toAllianceId : row.fromAllianceId;
}

function otherAllianceLabel(
  row: {
    fromAllianceId: string;
    fromTag: string;
    fromName: string;
    toTag: string;
    toName: string;
  },
  mine: string,
): string {
  if (row.fromAllianceId === mine) return `[${row.toTag}] ${row.toName}`;
  return `[${row.fromTag}] ${row.fromName}`;
}

function externalMailPanel(
  view: PlayerView,
  busy: boolean,
  page?: AlliancePageExtras | null,
): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  const rows = [...allianceMailRowsForView()].sort(
    (a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id),
  );
  const threads = new Map<string, typeof rows>();
  for (const row of rows) {
    const other = otherAllianceId(row, alliance.id);
    const list = threads.get(other) ?? [];
    list.push(row);
    threads.set(other, list);
  }
  const threadHtml =
    threads.size === 0
      ? `<p class="hint" data-testid="alliance-mail-empty">No alliance messages yet.</p>`
      : [...threads.entries()]
          .map(([otherId, messages]) => {
            const head = messages[0]!;
            const lines = messages
              .map(
                (message) =>
                  `<p class="alliance-chat-line" data-testid="alliance-mail-${escapeAttr(message.id)}"><strong>${escapeHtml(message.fromPlayerName)}</strong> [${escapeHtml(message.fromTag)}] ${escapeHtml(message.body)}</p>`,
              )
              .join("");
            return `<article class="alliance-mail-thread" data-testid="alliance-mail-thread-${escapeAttr(otherId)}">
              <h4>${escapeHtml(otherAllianceLabel(head, alliance.id))}</h4>
              ${lines}
            </article>`;
          })
          .join("");
  const others = (page?.directory ?? view.allianceDirectory ?? []).filter(
    (entry) => entry.id !== alliance.id,
  );
  const compose = canModerate(alliance.myRole)
    ? others.length === 0
      ? `<p class="hint" data-testid="alliance-mail-none">No other alliance to message.</p>`
      : `<form id="alliance-mail-form" class="alliance-form" data-testid="alliance-mail-form">
          <label>Alliance
            <select name="alliance-mail-to" data-testid="alliance-mail-to" ${busy ? "disabled" : ""}>
              ${others
                .map(
                  (entry) =>
                    `<option value="${escapeAttr(entry.tag)}">[${escapeHtml(entry.tag)}] ${escapeHtml(entry.name)}</option>`,
                )
                .join("")}
            </select>
          </label>
          <label>Message
            <textarea name="alliance-mail-body" data-testid="alliance-mail-body" maxlength="${ALLIANCE_MAIL_MAX_CHARS}" required ${busy ? "disabled" : ""}></textarea>
          </label>
          <button type="submit" data-testid="alliance-mail-send" ${busy ? "disabled" : ""}>Send</button>
        </form>`
    : `<p class="hint" data-testid="alliance-mail-readonly">Members can read alliance messages. Only the Leader or an Officer can send.</p>`;
  return `<section class="alliance-section" data-testid="alliance-mail">
    <h3>External</h3>
    ${compose}
    ${threadHtml}
  </section>`;
}

function messagingPanel(
  view: PlayerView,
  busy: boolean,
  msgView: AllianceMsgView,
  page?: AlliancePageExtras | null,
): string {
  const inner = (["internal", "external"] as const)
    .map((id) => {
      const selected = id === msgView;
      const label = id === "internal" ? "Internal" : "External";
      return `<button type="button" role="tab" aria-selected="${selected}" aria-controls="alliance-msg-panel" tabindex="${selected ? "0" : "-1"}" class="alliance-tab${selected ? " is-active" : ""}" data-alliance-msg="${id}" data-testid="alliance-msg-${id}">${label}</button>`;
    })
    .join("");
  const body =
    msgView === "external" ? externalMailPanel(view, busy, page) : chatSection(view, busy);
  return `<div class="alliance-tabs alliance-msg-tabs" data-testid="alliance-msg-tabs" role="tablist" aria-label="Alliance messaging">
      ${inner}
    </div>
    <div id="alliance-msg-panel" data-testid="alliance-msg-panel-${msgView}" role="tabpanel">
      ${body}
    </div>`;
}

function settingsPanel(
  view: PlayerView,
  busy: boolean,
  page?: AlliancePageExtras | null,
): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  const founder = alliance.myRole === "founder";
  const mode = founder
    ? `<div class="alliance-founder-controls" data-testid="alliance-founder-controls">
        <label>Join mode
          <select data-alliance-join-mode-select data-testid="alliance-join-mode-select" ${busy ? "disabled" : ""}>
            <option value="open" ${alliance.joinMode === "open" ? "selected" : ""}>Open</option>
            <option value="invite" ${alliance.joinMode === "invite" ? "selected" : ""}>Invite only</option>
            <option value="request" ${alliance.joinMode === "request" ? "selected" : ""}>Request</option>
          </select>
        </label>
        <button type="button" data-alliance-disband data-testid="alliance-disband-btn" ${busy ? "disabled" : ""}>Disband</button>
      </div>
      ${recruitingForm(alliance.id, page, busy)}`
    : `<p class="hint" data-testid="alliance-settings-readonly">Join mode: ${escapeHtml(joinModeLabel(alliance.joinMode))}. Only the Leader can change settings.</p>`;
  return `${mode}
    <div class="alliance-leave-row">
      <button type="button" data-alliance-leave data-testid="alliance-leave-btn" ${busy ? "disabled" : ""}>Leave alliance</button>
    </div>`;
}

function overviewPanel(
  view: PlayerView,
  busy: boolean,
  page?: AlliancePageExtras | null,
): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  return `${noticesHtml(view, busy, page)}
    ${recruitmentSummary(alliance.id, page)}
    ${rosterHtml(view, busy)}
    ${intelSection(view, busy)}
    ${markersSection(view, busy)}
    <h3>Directory</h3>
    ${directoryHtml(view, busy, page)}`;
}

function commandPanel(view: PlayerView, busy: boolean): string {
  const alliance = view.alliance;
  if (!alliance) return "";
  return `${allianceClassSection(alliance, busy)}
    ${warCapitalHtml(view, busy)}
    ${relationsHtml(view, busy)}
    ${warCardsHtml(view, busy)}
    ${warAftermathHtml(view)}
    ${pastWarsHtml(view)}
    ${challengeSection(view, busy)}`;
}

function alliancePanelHtml(
  view: PlayerView,
  busy: boolean,
  tab: AllianceTab,
  msgView: AllianceMsgView,
  page?: AlliancePageExtras | null,
): string {
  switch (tab) {
    case "overview":
      return overviewPanel(view, busy, page);
    case "applications":
      return applicationsPanel(view, busy);
    case "research":
      return `${researchSection(view, busy)}${treasurySection(view, busy)}`;
    case "command":
      return commandPanel(view, busy);
    case "messaging":
      return messagingPanel(view, busy, msgView, page);
    case "settings":
      return settingsPanel(view, busy, page);
    default: {
      const neverTab: never = tab;
      return neverTab;
    }
  }
}

function allianceTabsHtml(
  alliance: NonNullable<PlayerView["alliance"]>,
  tab: AllianceTab,
): string {
  const pending = canModerate(alliance.myRole) ? (alliance.pendingRequests ?? []).length : 0;
  return ALLIANCE_TABS.map((id) => {
    const selected = id === tab;
    const badge =
      id === "applications" && pending > 0
        ? ` <span class="alliance-tab-badge" data-testid="alliance-tab-applications-count">${fmt(pending)}</span>`
        : "";
    return `<button type="button" role="tab" id="alliance-tab-${id}" aria-selected="${selected}" aria-controls="alliance-panel-${id}" tabindex="${selected ? "0" : "-1"}" class="alliance-tab${selected ? " is-active" : ""}" data-alliance-tab="${id}" data-testid="alliance-tab-${id}">${escapeHtml(ALLIANCE_TAB_LABELS[id])}${badge}</button>`;
  }).join("");
}

export function alliancesPageHtml(
  view: PlayerView,
  busy: boolean,
  page?: AlliancePageExtras | null,
  tab?: AllianceTab,
  msgView?: AllianceMsgView,
): string {
  const alliance = view.alliance;
  if (!alliance) {
    return `
      <section class="panel" data-testid="alliances-panel">
        <h2>Alliances</h2>
        <p class="hint" data-testid="alliances-summary">Form a tag for galaxy and highscores.</p>
        <h3>Create</h3>
        ${createFormHtml(busy)}
        <h3>Directory</h3>
        ${directoryHtml(view, busy, page)}
      </section>`;
  }

  const activeTab = resolvedAllianceTab(tab);
  const activeMsg = resolvedAllianceMsg(msgView);
  return `
    <section class="panel" data-testid="alliances-panel">
      <h2>Alliances</h2>
      <p class="hint" data-testid="alliances-summary">
        <strong data-testid="alliance-tag-badge">[${escapeHtml(alliance.tag)}]</strong>
        ${escapeHtml(alliance.name)} · ${escapeHtml(joinModeLabel(alliance.joinMode))} ·
        ${fmt(alliance.memberCount)}/${fmt(alliance.maxMembers)} · you are ${escapeHtml(roleLabel(alliance.myRole))}
      </p>
      <div class="alliance-tabs" data-testid="alliance-tabs" role="tablist" aria-label="Alliance">
        ${allianceTabsHtml(alliance, activeTab)}
      </div>
      <div id="alliance-panel-${activeTab}" data-testid="alliance-panel-${activeTab}" role="tabpanel" aria-labelledby="alliance-tab-${activeTab}">
        ${alliancePanelHtml(view, busy, activeTab, activeMsg, page)}
      </div>
    </section>`;
}

registerLazy("alliances", { alliancesPageHtml });
