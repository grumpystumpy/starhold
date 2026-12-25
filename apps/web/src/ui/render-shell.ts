import {
  DAILY_LOGIN_CRYSTAL,
  DAILY_LOGIN_DEUTERIUM,
  DAILY_LOGIN_METAL,
  PRODUCTION_MULT,
  STARSHARDS_DAILY_LOGIN,
  isVacationMode,
  levelBonuses,
  type PlayerView,
} from "@starhold/game";
import { MESSAGE_ICONS, RESOURCE_ART } from "./assets";
import { fmt, fmtBonusPct, fmtCompact, fmtCoords, fmtEta } from "./format";
import { planetDiscHtml } from "./planet-disc";
import {
  NAV_LABELS,
  NAV_PAGES,
  PHONE_BAR_PAGES,
  PHONE_MORE_PAGES,
  navShortcutFor,
  type NavPage,
  type NavShortcut,
  type NavShortcutId,
} from "./nav";
import { creditsHref, creditsNavHtml } from "./render-credits";
import { helpHref, helpNavHtml } from "./render-help";
import { accountNavHtml, securityHref } from "./render-security";
import { soundSettingsHtml } from "./sound-settings";
import { phonePushSettingsHtml, pushSettingsHtml } from "../push-alerts";
import { readSoundEnabled } from "../settings";
import { flashHtml, resBlock, resourceNameHtml } from "./render-chrome";
import { escapeAttr, escapeHtml } from "./render-escape";
import { colonyQueueClocks } from "./queue-progress";
import { planetChipNameHtml, planetOptionText, planetStatusInnerHtml } from "./planet-status";
import { hrefForPage } from "./router";
import { session } from "../session";
import { guestWhatsNewHidden } from "../guest-whats-new";
import { infoTooltip, storageFillTitle } from "./render-tooltips";
import { inboxUnreadCount } from "./render-messages";
import { overviewBriefingOpen } from "./render-onboarding";
import { quickJumpChromeHtml } from "./quick-jump";
import { colonyControlsHtml, colonyControlsVisible, colonyMoveButtonsHtml, colonyPhoneListHtml } from "./colony-list";

export function levelBonusLines(level: number): string[] {
  const b = levelBonuses(level);
  const n = Math.max(0, Math.floor(level) - 1);
  if (n === 0) {
    return [
      "Production +0.0% (none)",
      "Building time -0.0% (none)",
      "Research time -0.0% (none)",
      "Fleet flight time -0.0% (none)",
      "Ship build time -0.0% (none)",
      "Weapons +0 levels (none)",
      "Shielding +0 levels (none)",
    ];
  }

  const prodPct = (b.production - 1) * 100;
  const bTimePct = (1 - b.buildTime) * 100;
  const rTimePct = (1 - b.researchTime) * 100;
  const fTimePct = (1 - b.fleetTime) * 100;
  const sBuildPct = (1 - b.shipBuild) * 100;

  const bCap = b.buildTime <= 0.70001 ? " (cap 30%)" : "";
  const rCap = b.researchTime <= 0.70001 ? " (cap 30%)" : "";
  const fCap = b.fleetTime <= 0.75001 ? " (cap 25%)" : "";
  const sCap = b.shipBuild <= 0.65001 ? " (cap 35%)" : "";

  const wUnit = b.weaponsBonus === 1 ? "level" : "levels";
  const sUnit = b.shieldingBonus === 1 ? "level" : "levels";

  return [
    `Production +${fmtBonusPct(prodPct)}`,
    `Building time -${fmtBonusPct(bTimePct)}${bCap}`,
    `Research time -${fmtBonusPct(rTimePct)}${rCap}`,
    `Fleet flight time -${fmtBonusPct(fTimePct)}${fCap}`,
    `Ship build time -${fmtBonusPct(sBuildPct)}${sCap}`,
    `Weapons +${b.weaponsBonus} ${wUnit}`,
    `Shielding +${b.shieldingBonus} ${sUnit}`,
  ];
}

export function levelHelpTooltip(progress: { level: number; xp: number; xpToNext: number; xpTotal: number }) {
  return infoTooltip({
    title: `Commander level ${fmt(progress.level)}`,
    lines: [
      `Progress ${fmt(progress.xp)} / ${fmt(progress.xpToNext)} XP to next level.`,
      `Lifetime XP ${fmtCompact(progress.xpTotal)}.`,
      "XP comes from buildings, fleets, defenses, and research.",
      "",
      "Level bonuses:",
      ...levelBonusLines(progress.level),
    ],
    testId: "level-tip",
  });
}

const STARTER_BUILDING_IDS = new Set(["metalMine", "crystalMine", "solarPlant"]);

/**
 * Join gives Ore Mine, Crystalizer, and Solar Array at level 1.
 * A commander is still brand-new until they build past that gift.
 */
export function isBrandNewCommander(view: PlayerView): boolean {
  const onboarding = view.onboarding;
  if (!onboarding || onboarding.completedCount > 3) return false;
  for (const [id, level] of Object.entries(view.planet.buildings)) {
    const n = level ?? 0;
    if (STARTER_BUILDING_IDS.has(id)) {
      if (n > 1) return false;
    } else if (n > 0) return false;
  }
  for (const level of Object.values(view.player.research ?? {})) {
    if ((level ?? 0) > 0) return false;
  }
  for (const count of Object.values(view.planet.ships ?? {})) {
    if ((count ?? 0) > 0) return false;
  }
  for (const count of Object.values(view.planet.defenses ?? {})) {
    if ((count ?? 0) > 0) return false;
  }
  if (view.planet.buildQueue.length > 0) return false;
  if (view.planet.shipQueue.length > 0) return false;
  if (view.planet.defenseQueue.length > 0) return false;
  if (view.ownedPlanets.length > 1) return false;
  for (const body of view.ownedPlanets) {
    if ((body.researchLab ?? 0) > 0) return false;
    if ((body.jumpGateLevel ?? 0) > 0) return false;
    if ((body.sensorArrayLevel ?? 0) > 0) return false;
    if (body.buildQueueHead || body.shipQueueHead || body.defenseQueueHead) return false;
  }
  return true;
}

/** Net energy plus the produced and used amounts, shared by first paint and live patch. */
export function energyBarText(energy: {
  produced: number;
  used: number;
  factor: number;
}): {
  net: string;
  breakdown: string;
  accessible: string;
  title: string;
  deficit: boolean;
} {
  const producedN = Number.isFinite(energy.produced) ? Math.floor(energy.produced) : 0;
  const usedN = Number.isFinite(energy.used) ? Math.floor(energy.used) : 0;
  const netN = producedN - usedN;
  const net = netN > 0 ? `+${fmt(netN)}` : netN === 0 ? "+0" : fmt(netN);
  const produced = fmt(producedN);
  const used = fmt(usedN);
  const factorPct = `${(Number.isFinite(energy.factor) ? energy.factor * 100 : 0).toFixed(0)}%`;
  const accessible = `Energy, net ${net}, produced ${produced}, used ${used}`;
  return {
    net,
    breakdown: `Produced ${produced} · Used ${used}`,
    accessible,
    title: `Energy factor ${factorPct} · net ${net} · produced ${produced} · used ${used}`,
    deficit: energy.factor < 1,
  };
}

/** Daily login control. Same button in the resource bar or under an open briefing. */
export function dailyClaimButtonHtml(view: PlayerView, busy: boolean): string {
  const canClaim = Boolean(view.dailyLoginAvailable) && !busy;
  const title = `Daily login reward: +${STARSHARDS_DAILY_LOGIN} Starshards, +${fmt(DAILY_LOGIN_METAL)} metal, +${fmt(DAILY_LOGIN_CRYSTAL)} crystal, +${fmt(DAILY_LOGIN_DEUTERIUM)} deut`;
  const label = view.dailyLoginAvailable
    ? `Claim daily +${STARSHARDS_DAILY_LOGIN} +res`
    : "Daily claimed";
  return `<button type="button" class="ghost claim-daily" data-claim-daily data-testid="claim-daily" title="${escapeAttr(title)}" ${canClaim ? "" : "disabled"}>${label}</button>`;
}

function resourceBar(view: PlayerView, busy: boolean, activePage: NavPage): string {
  const { planet, economy } = view;
  const shards = view.starshards ?? 0;
  const metalTip = infoTooltip({
    title: "Metal",
    lines: [
      "Primary build and hull material.",
      "Tap the number for the exact stock, cap, and hourly income.",
    ],
    testId: "res-tip-metal",
  });
  const crystalTip = infoTooltip({
    title: "Crystal",
    lines: [
      "Used for research, electronics, and advanced hulls.",
      "Tap the number for the exact stock, cap, and hourly income.",
    ],
    testId: "res-tip-crystal",
  });
  const deutTip = infoTooltip({
    title: "Deuterium",
    lines: [
      "Fuel for fleets and some facilities.",
      "Tap the number for the exact stock, cap, and hourly income.",
    ],
    testId: "res-tip-deuterium",
  });
  const energyTip = infoTooltip({
    title: "Energy",
    lines: [
      "Powers mines. A deficit under 100% slows production.",
      "The bar shows net energy, then produced and used. Raise the Solar Array when energy runs short.",
    ],
    testId: "res-tip-energy",
  });
  const energy = energyBarText(economy.energy);
  const shardsTip = infoTooltip({
    title: "Starshards",
    lines: [
      "Premium in-game currency (no real money).",
      "Earn from expeditions, pirates, and daily login.",
      "Spend in the Shop on resources, officers, and skills.",
    ],
    testId: "res-tip-starshards",
  });
  return `
    <section class="resource-bar" aria-label="Resources" data-testid="resources">
      ${resBlock("metal", `Metal ${metalTip.html}`, planet.resources.metal, economy.productionPerHour.metal, economy.storage.metal, RESOURCE_ART.metal)}
      ${resBlock("crystal", `Crystal ${crystalTip.html}`, planet.resources.crystal, economy.productionPerHour.crystal, economy.storage.crystal, RESOURCE_ART.crystal)}
      ${resBlock("deuterium", `Deuterium ${deutTip.html}`, planet.resources.deuterium, economy.productionPerHour.deuterium, economy.storage.deuterium, RESOURCE_ART.deuterium)}
      <div class="res energy${energy.deficit ? " deficit" : ""}" data-testid="res-energy" aria-label="${escapeAttr(energy.accessible)}" title="${escapeAttr(energy.title)}">
        <span class="energy-sr">${escapeHtml(energy.accessible)}</span>
        <span class="res-head"><img class="icon" src="${RESOURCE_ART.energy}" alt="" width="28" height="28" /><span class="label" title="Energy" data-testid="res-label-energy">${resourceNameHtml("Energy", "Energy")}</span>${energyTip.html}</span>
        <span class="value">${escapeHtml(energy.net)}</span>
        <span class="sub">${escapeHtml(energy.breakdown)}</span>
      </div>
      <div class="res starshards" title="Starshards (premium in-game currency)" aria-label="Starshards" data-testid="res-starshards">
        <span class="res-head"><span class="label" title="Starshards" data-testid="res-label-starshards">${resourceNameHtml("Starshards", "Shards")}</span>${shardsTip.html}</span>
        <span class="value" data-testid="starshards-balance">${fmt(shards)}</span>
        <span class="sub">earned in-game</span>
        ${activePage === "overview" && overviewBriefingOpen(view) ? "" : dailyClaimButtonHtml(view, busy)}
      </div>
    </section>`;
}

function navQuery(view: PlayerView): { playerId: string; planetId: string } {
  return { playerId: view.player.id, planetId: view.planet.id };
}

function planetDropdown(view: PlayerView, busy: boolean): string {
  const source =
    view.ownedPlanets.length > 0
      ? view.ownedPlanets
      : [
          {
            id: view.planet.id,
            name: view.planet.name,
            coords: view.planet.coords,
            isHome: true,
            isActive: true,
            isMoon: view.planet.kind === "moon",
            isMini: Boolean(view.planet.flags?.mini),
          },
        ];
  const bodies = source;
  const options = bodies
    .map((p) => {
      const label = planetOptionText(p, view.hostileInbound ?? []);
      const selected = p.isActive || p.id === view.planet.id ? " selected" : "";
      return `<option value="${escapeAttr(p.id)}"${selected}>${escapeHtml(label)}</option>`;
    })
    .join("");
  return `${colonyControlsHtml(source.length, "phone")}<label class="nav-dropdown-wrap" data-testid="planet-dropdown-wrap"><span class="nav-dropdown-label">Colony</span><select class="nav-dropdown" data-planet-select data-testid="planet-dropdown" aria-label="Planets, moons, and mini planets" ${busy ? "disabled" : ""}>${options}</select></label>${colonyPhoneListHtml(view, busy)}`;
}

function shortcutIcon(id: NavShortcutId): string {
  switch (id) {
    case "fleet-movement":
      return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M2 8h9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M8.2 4.4 12.6 8 8.2 11.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    case "tech-tree":
      return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><circle cx="8" cy="3.2" r="1.5" fill="currentColor"/><circle cx="4" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M8 4.8v2.2M8 7 4.4 10.4M8 7l3.6 3.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
    case "resource-energy":
      return `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M9.2 1.6 3.4 9.2h4.1L6.6 14.4 12.6 6.6H8.4Z" fill="currentColor"/></svg>`;
    default: {
      const unexpected: never = id;
      return unexpected;
    }
  }
}

function navShortcutButton(
  shortcut: NavShortcut,
  query: { playerId: string; planetId: string },
  testPrefix: string,
): string {
  const href = `${hrefForPage(shortcut.page, query)}#${shortcut.anchor}`;
  const compact = testPrefix === "phone-shortcut" ? " phone-nav-shortcut" : "";
  return `<a href="${escapeAttr(href)}" class="nav-shortcut${compact}" data-nav="${shortcut.page}" data-nav-anchor="${escapeAttr(shortcut.anchor)}" data-testid="${testPrefix}-${shortcut.id}" aria-label="${escapeAttr(shortcut.title)}" title="${escapeAttr(shortcut.title)}">${shortcutIcon(shortcut.id)}</a>`;
}

function leftNav(view: PlayerView, active: NavPage, busy: boolean): string {
  const q = navQuery(view);
  const params = new URLSearchParams();
  params.set("playerId", q.playerId);
  params.set("planet", q.planetId);
  const gameActive = session.accountMenu ? null : active;
  return `
    <nav class="side-nav" aria-label="Game menu" data-testid="side-nav">
      <ul>
        ${NAV_PAGES.map((id) => {
          const href = hrefForPage(id, q);
          const unread = id === "messages" ? inboxUnreadCount(view) : 0;
          const badge =
            unread > 0
              ? `<span class="nav-badge" data-testid="nav-messages-badge">${fmt(unread)}</span>`
              : "";
          const shortcut = navShortcutFor(id);
          const jump = shortcut ? navShortcutButton(shortcut, q, "nav-shortcut") : "";
          const itemClass = shortcut ? ` class="nav-item-with-shortcut"` : "";
          return `<li${itemClass}><a href="${escapeAttr(href)}" class="nav-link${id === gameActive ? " active" : ""}" data-nav="${id}" data-testid="nav-${id}">${NAV_LABELS[id]}${badge}</a>${jump}</li>`;
        }).join("")}
        ${accountNavHtml(Boolean(session.account), session.accountMenu === "security", securityHref(`?${params.toString()}`))}
        ${session.account ? `<li class="nav-invite"><button type="button" class="nav-link" data-copy-invite data-testid="copy-invite" ${busy ? "disabled" : ""}>Copy invite link</button>${session.inviteShareUrl ? `<input class="invite-link-fallback" type="text" readonly value="${escapeAttr(session.inviteShareUrl)}" data-testid="invite-link-fallback" aria-label="Invite link" />` : ""}</li>` : ""}
        ${session.account
          ? `<li><button type="button" class="nav-link" data-logout data-testid="nav-logout" ${busy ? "disabled" : ""}>Log out</button></li>`
          : `<li><button type="button" class="nav-link" data-save-progress data-testid="nav-save-progress" ${busy ? "disabled" : ""}>Save your progress</button></li>`}
        ${helpNavHtml(session.accountMenu === "help", helpHref(`?${params.toString()}`))}
        ${creditsNavHtml(session.accountMenu === "credits", creditsHref(`?${params.toString()}`))}
        ${soundSettingsHtml()}
        ${pushSettingsHtml()}
      </ul>
    </nav>`;
}

function phoneBarLink(
  id: (typeof PHONE_BAR_PAGES)[number],
  active: NavPage,
  query: { playerId: string; planetId: string },
  unread: number,
): string {
  const href = hrefForPage(id, query);
  const on = !session.accountMenu && id === active;
  const badge =
    id === "messages" && unread > 0
      ? `<span class="nav-badge" data-testid="phone-nav-messages-badge">${fmt(unread)}</span>`
      : "";
  return `<a href="${escapeAttr(href)}" class="phone-nav-link${on ? " active" : ""}" data-nav="${id}" data-testid="phone-nav-${id}">${NAV_LABELS[id]}${badge}</a>`;
}

function phoneBarCell(
  id: (typeof PHONE_BAR_PAGES)[number],
  active: NavPage,
  query: { playerId: string; planetId: string },
  unread: number,
): string {
  const link = phoneBarLink(id, active, query, unread);
  const shortcut = navShortcutFor(id);
  if (!shortcut) return link;
  return `<span class="phone-nav-slot">${link}${navShortcutButton(shortcut, query, "phone-shortcut")}</span>`;
}

function phoneSoundRow(): string {
  const on = readSoundEnabled();
  const pressed = on ? "true" : "false";
  const label = on ? "Sound on" : "Sound off";
  const aria = on ? "Settings, sound on" : "Settings, sound off";
  return `<li class="nav-settings" data-testid="phone-more-sound"><span class="nav-settings-kicker">Settings</span><button type="button" class="nav-link" data-sound-toggle data-testid="phone-more-sound-toggle" aria-pressed="${pressed}" aria-label="${aria}">${label}</button></li>`;
}

function phoneBottomNav(view: PlayerView, active: NavPage, busy: boolean): string {
  const q = navQuery(view);
  const params = new URLSearchParams();
  params.set("playerId", q.playerId);
  params.set("planet", q.planetId);
  const query = `?${params.toString()}`;
  const unread = inboxUnreadCount(view);
  const moreOn =
    session.accountMenu != null ||
    (PHONE_MORE_PAGES as readonly string[]).includes(active);
  const open = session.phoneMoreOpen;
  const security = session.account
    ? `<li><a href="${escapeAttr(securityHref(query))}" class="nav-link${session.accountMenu === "security" ? " active" : ""}" data-account-nav="security" data-testid="phone-more-security">Security</a></li>`
    : "";
  const invite = session.account
    ? `<li class="nav-invite"><button type="button" class="nav-link" data-copy-invite data-testid="phone-more-invite" ${busy ? "disabled" : ""}>Copy invite link</button>${session.inviteShareUrl ? `<input class="invite-link-fallback" type="text" readonly value="${escapeAttr(session.inviteShareUrl)}" data-testid="phone-more-invite-fallback" aria-label="Invite link" />` : ""}</li>`
    : "";
  const help = helpNavHtml(session.accountMenu === "help", helpHref(query), "phone-more-help");
  const credits = `<li><a href="${escapeAttr(creditsHref(query))}" class="nav-link${session.accountMenu === "credits" ? " active" : ""}" data-account-nav="credits" data-testid="phone-more-credits">Credits</a></li>`;
  const accountGate = session.account
    ? `<li><button type="button" class="nav-link" data-logout data-testid="phone-more-logout" ${busy ? "disabled" : ""}>Log out</button></li>`
    : `<li><button type="button" class="nav-link" data-save-progress data-testid="phone-more-save-progress" ${busy ? "disabled" : ""}>Save your progress</button></li>`;
  return `
    <nav class="phone-bottom-nav" aria-label="Phone menu" data-testid="phone-bottom-nav">
      ${PHONE_BAR_PAGES.map((id) => phoneBarCell(id, active, q, unread)).join("")}
      <button type="button" class="phone-nav-link${moreOn ? " active" : ""}" data-phone-more data-testid="phone-bottom-more" aria-expanded="${open ? "true" : "false"}" aria-controls="phone-more-sheet">More</button>
    </nav>
    <div class="phone-more" data-testid="phone-more" ${open ? "" : "hidden"}>
      <button type="button" class="phone-more-backdrop" data-phone-more-close data-testid="phone-more-backdrop" aria-label="Close menu"></button>
      <div class="phone-more-sheet" id="phone-more-sheet" role="dialog" aria-modal="true" aria-label="More" data-testid="phone-more-sheet">
        <ul>
          ${PHONE_MORE_PAGES.map((id) => {
            const href = hrefForPage(id, q);
            const on = !session.accountMenu && id === active;
            const shortcut = navShortcutFor(id);
            const jump = shortcut ? navShortcutButton(shortcut, q, "phone-more-shortcut") : "";
            const itemClass = shortcut ? ` class="nav-item-with-shortcut"` : "";
            return `<li${itemClass}><a href="${escapeAttr(href)}" class="nav-link${on ? " active" : ""}" data-nav="${id}" data-testid="phone-more-${id}">${NAV_LABELS[id]}</a>${jump}</li>`;
          }).join("")}
          ${security}
          ${invite}
          ${accountGate}
          ${help}
          ${credits}
          ${phoneSoundRow()}
          ${phonePushSettingsHtml()}
        </ul>
      </div>
    </div>`;
}

function planetSwitcher(
  view: PlayerView,
  busy: boolean,
): string {
  const bodies = view.ownedPlanets;
  if (bodies.length === 0) return "";
  const clocks = colonyQueueClocks(view);
  return `
    <aside class="planet-rail" aria-label="Planets and moons" data-testid="planet-switch">
      <h2 class="rail-title">Empire</h2>
      ${colonyControlsHtml(view.ownedPlanets.length, "rail")}
      <ul class="planet-list">
        ${bodies
          .map((p) => {
            const label = planetChipNameHtml(p);
            const disc = planetDiscHtml({
              src: p.artThumbUrl,
              artId: p.artId,
              size: p.isMoon ? 28 : 36,
              className: p.isMoon ? "planet-disc-moon" : undefined,
            });
            const status = planetStatusInnerHtml(p, view.hostileInbound ?? [], view.now, clocks);
            return `<li>
              <button type="button" data-select-planet="${escapeAttr(p.id)}" data-testid="select-planet-${p.id}" class="planet-chip${p.isActive ? " active" : ""}" ${busy ? "disabled" : ""} title="${escapeAttr(fmtCoords(p.coords))}">
                ${disc}
                <span class="planet-chip-text">
                  <span class="planet-chip-name">${label}</span>
                  <span class="planet-chip-line">
                    <span class="planet-chip-coords">${fmtCoords(p.coords)}</span>
                    <span class="planet-chip-status" data-planet-status="${escapeAttr(p.id)}">${status}</span>
                  </span>
                </span>
              </button>
              ${colonyControlsVisible(view.ownedPlanets.length) ? colonyMoveButtonsHtml(p.id, "rail") : ""}
            </li>`;
          })
          .join("")}
      </ul>
    </aside>`;
}

/** Visible while vacation mode is on. Empty when the field is absent or off. */
export function vacationBannerHtml(view: PlayerView): string {
  if (!isVacationMode(view.player)) return "";
  return `<p class="vacation-banner" role="status" data-testid="vacation-banner">Vacation mode is on. Your fleets already out finish and return home. You cannot send new fleets. Attacks already on the way still arrive. New attacks cannot be sent.</p>`;
}

/** Keep the banner in step with the view when the shell is patched in place. */
export function syncVacationBanner(root: ParentNode, view: PlayerView): void {
  const shell = root.querySelector<HTMLElement>('[data-testid="game-shell"]');
  if (!shell) return;
  const next = vacationBannerHtml(view);
  const existing = shell.querySelector<HTMLElement>('[data-testid="vacation-banner"]');
  if (!next) {
    existing?.remove();
    return;
  }
  if (!existing) {
    const header = shell.querySelector("header");
    if (header) header.insertAdjacentHTML("afterend", next);
    else shell.insertAdjacentHTML("afterbegin", next);
    return;
  }
  if (existing.outerHTML !== next) existing.outerHTML = next;
}

function whatsNewDismissButton(busy: boolean): string {
  return `<button type="button" data-whats-new-dismiss data-testid="whats-new-dismiss" ${busy ? "disabled" : ""}>Got it</button>`;
}

/** One-time release notes, or a welcome card for a commander still on the starter gift. */
export function whatsNewHtml(
  view: PlayerView,
  busy: boolean,
): string {
  const notes = view.whatsNew;
  if (!notes || notes.items.length === 0) return "";
  if (!session.account && guestWhatsNewHidden(view.player.id, notes.releaseId)) return "";
  if (isBrandNewCommander(view)) {
    return `<div class="whats-new-backdrop" data-testid="whats-new" data-card="welcome" data-release-id="${escapeAttr(notes.releaseId)}">
    <section class="whats-new-dialog panel welcome-card" role="dialog" aria-modal="true" aria-labelledby="whats-new-title" data-testid="welcome-card">
      <h2 id="whats-new-title">Welcome, commander</h2>
      <ol class="welcome-steps">
        <li>Raise the Ore Mine and the Solar Array so metal and energy keep up.</li>
        <li>Build a Research Lab, then start a technology.</li>
        <li>Raise the Shipyard, build a ship, and send a fleet.</li>
      </ol>
      ${whatsNewDismissButton(busy)}
    </section>
  </div>`;
  }
  const items = notes.items
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join("");
  return `<div class="whats-new-backdrop" data-testid="whats-new" data-card="notes" data-release-id="${escapeAttr(notes.releaseId)}">
    <section class="whats-new-dialog panel" role="dialog" aria-modal="true" aria-labelledby="whats-new-title">
      <h2 id="whats-new-title">${escapeHtml(notes.title)}</h2>
      <ul class="whats-new-list">${items}</ul>
      ${whatsNewDismissButton(busy)}
    </section>
  </div>`;
}

/** Keep the popup in step with the view when the shell is patched in place. */
export function syncWhatsNewPopup(
  root: ParentNode,
  view: PlayerView,
  busy: boolean,
): void {
  const shell = root.querySelector<HTMLElement>('[data-testid="game-shell"]');
  if (!shell) return;
  const next = whatsNewHtml(view, busy);
  const existing = shell.querySelector<HTMLElement>('[data-testid="whats-new"]');
  if (!next) {
    existing?.remove();
    return;
  }
  if (!existing) {
    shell.insertAdjacentHTML("beforeend", next);
    return;
  }
  const button = existing.querySelector<HTMLButtonElement>(
    '[data-testid="whats-new-dismiss"]',
  );
  const nextCard = next.includes('data-testid="welcome-card"') ? "welcome" : "notes";
  const cardChanged =
    existing.getAttribute("data-card") != null &&
    existing.getAttribute("data-card") !== nextCard;
  if (existing.getAttribute("data-release-id") !== view.whatsNew?.releaseId || cardChanged) {
    if ("outerHTML" in existing) existing.outerHTML = next;
    return;
  }
  if (button) button.disabled = busy;
}

export function shellHtml(
  view: PlayerView,
  state: { error: string | null; notice: string | null; busy: boolean },
  activePage: NavPage,
  mainHtml: string,
): string {
  const { planet, universe } = view;
  const heroArt = planetDiscHtml({
    src: view.planetArt.artThumbUrl,
    artId: view.planetArt.artId,
    size: planet.kind === "moon" ? 44 : 56,
    className:
      planet.kind === "moon"
        ? "planet-disc-top planet-disc-moon"
        : "planet-disc-top",
    lazy: false,
  });

  // Enrich resource blocks with storage titles via patch after — resBlock is shared.
  // Inject title attributes by wrapping amounts in the bar already.

  const progress = view.progress ?? {
    level: view.player.level ?? 1,
    xp: view.player.xp ?? 0,
    xpToNext: 100,
    xpTotal: view.player.xpTotal ?? 0,
  };
  const xpPct = Math.min(
    100,
    Math.floor((progress.xp / Math.max(1, progress.xpToNext)) * 100),
  );

  const coordLink = `<a href="/galaxy?galaxy=${planet.coords.galaxy}&amp;system=${planet.coords.system}" class="coord-link" data-galaxy-coords="${fmtCoords(planet.coords)}">${fmtCoords(planet.coords)}</a>`;
  const unreadMessages = inboxUnreadCount(view);
  const envelopeLabel =
    unreadMessages > 0 ? `Messages, ${fmt(unreadMessages)} unread` : "Messages";
  return `
    <div class="game-shell" data-testid="game-shell" data-page="${activePage}" data-account-menu="${session.accountMenu ?? ""}" data-planet-id="${escapeAttr(planet.id)}" data-busy="${state.busy ? "1" : "0"}">
      <header class="topbar shell-top">
        ${planetDropdown(view, state.busy)}
        <div class="topbar-brand">
          ${heroArt}
          <div>
            <h1 class="brand">Starhold</h1>
            <div class="coords" data-testid="planet-coords">${escapeHtml(planet.name)}${planet.flags?.mini ? " · Mini" : planet.kind === "moon" ? " · Moon" : ""} · ${coordLink} · ${escapeHtml(universe.name)} @ ${universe.speed}×${Number(PRODUCTION_MULT) > 1 ? ` · income ×${PRODUCTION_MULT} (test)` : ""}</div>
          </div>
        </div>
        ${view.newbieBonusEndsAt != null && view.newbieBonusEndsAt - view.now > 0 ? `<div class="topbar-newbie-badge" data-testid="newbie-bonus-badge">Newbie bonus: +50% prod · +100% def (${fmtEta((view.newbieBonusEndsAt - view.now) / 1000)} left)</div>` : ""}
        <div class="topbar-progress" data-testid="player-level" title="Lifetime XP ${fmtCompact(progress.xpTotal)}">
          <span class="level-label"><span class="level-text">Lv ${fmt(progress.level)}</span> ${levelHelpTooltip(progress).html}</span>
          <div class="xp-bar" data-testid="xp-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${progress.xpToNext}" aria-valuenow="${progress.xp}" aria-label="Experience">
            <div class="xp-fill" style="width:${xpPct}%"></div>
            <span class="xp-text">${fmt(progress.xp)} / ${fmt(progress.xpToNext)}</span>
          </div>
        </div>
        <div class="topbar-tools">
          ${quickJumpChromeHtml(view)}
          <a class="message-envelope" href="${hrefForPage("messages")}" data-nav="messages" data-testid="message-envelope" aria-label="${escapeAttr(envelopeLabel)}">
            <img src="${MESSAGE_ICONS.envelope}" alt="" width="28" height="28" />
            <span class="nav-badge" data-testid="message-envelope-count"${unreadMessages > 0 ? "" : " hidden"}>${fmt(unreadMessages)}</span>
          </a>
        </div>
      </header>
      ${vacationBannerHtml(view)}
      <button type="button" class="idle-pause" data-testid="idle-pause"${session.idlePaused ? "" : " hidden"}>Paused, tap to resume</button>
      ${resourceBar(view, state.busy, activePage)}
      <div data-flash-slot>${flashHtml(state.error, state.notice, !session.account)}</div>
      <div class="shell-body">
        ${leftNav(view, activePage, state.busy)}
        <main class="shell-main" data-testid="page-${activePage}" id="page-main">
          ${mainHtml}
        </main>
        ${planetSwitcher(view, state.busy)}
      </div>
      ${phoneBottomNav(view, activePage, state.busy)}
      ${whatsNewHtml(view, state.busy)}
    </div>`;
}

/** Patch res blocks with storage fill titles (amounts / cap / rate). */
export function enrichResourceTitles(view: PlayerView, html: string): string {
  const { planet, economy } = view;
  const map: Array<[string, number, number, number]> = [
    [
      "metal",
      planet.resources.metal,
      economy.storage.metal,
      economy.productionPerHour.metal,
    ],
    [
      "crystal",
      planet.resources.crystal,
      economy.storage.crystal,
      economy.productionPerHour.crystal,
    ],
    [
      "deuterium",
      planet.resources.deuterium,
      economy.storage.deuterium,
      economy.productionPerHour.deuterium,
    ],
  ];
  let out = html;
  for (const [cls, amount, cap, perHour] of map) {
    const title = storageFillTitle(amount, cap, perHour);
    out = out.replace(
      new RegExp(`class="res ${cls}(?: [^"]*)?" data-testid="res-${cls}"`),
      (match) => `${match} title="${title}"`,
    );
  }
  return out;
}
