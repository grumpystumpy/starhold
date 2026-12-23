import {
  DAILY_LOGIN_CRYSTAL,
  DAILY_LOGIN_DEUTERIUM,
  DAILY_LOGIN_METAL,
  PRODUCTION_MULT,
  STARSHARDS_DAILY_LOGIN,
  type PlayerView,
} from "@starhold/game";
import { fmt, fmtCompact, fmtCoords } from "./format";
import { writeExactResource } from "./exact-resources";
import { NAV_LABELS } from "./nav";
import { session } from "../session";
import { patchFlash } from "./render-chrome-join.js";
import { escapeHtml } from "./render-escape";
import { infoTooltip, storageFillTitle } from "./render-tooltips";
import { energyBarText, levelBonusHelpTooltip } from "./render-shell";
import { applyStorageFillBar, storageFillState, storageSubHtml } from "./storage-fill";
import { inboxUnreadCount } from "./render-messages";
import { colonyQueueClocks } from "./queue-progress";
import { planetChipNameHtml, planetOptionText, planetStatusInnerHtml } from "./planet-status";
import { applyColonyListToDom } from "./colony-list";

function writeHtmlIfChanged(el: { innerHTML: string }, html: string): void {
  if (el.innerHTML === html) return;
  el.innerHTML = html;
}

/**
 * Update top bar + resource bar in place (no remount) so background polls
 * do not flicker or jump layout.
 */
export function patchLiveChrome(
  root: HTMLElement,
  view: PlayerView,
  state: { error: string | null; notice: string | null; busy: boolean },
): boolean {
  const shell = root.querySelector<HTMLElement>('[data-testid="game-shell"]');
  if (!shell) return false;

  const { planet, economy, universe } = view;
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

  const coords = root.querySelector<HTMLElement>('[data-testid="planet-coords"]');
  if (coords) {
    const income =
      Number(PRODUCTION_MULT) > 1
        ? ` · income ×${PRODUCTION_MULT} (test)`
        : "";
    const coordLink = `<a href="/galaxy?galaxy=${planet.coords.galaxy}&amp;system=${planet.coords.system}" class="coord-link" data-galaxy-coords="${fmtCoords(planet.coords)}">${fmtCoords(planet.coords)}</a>`;
    writeHtmlIfChanged(
      coords,
      `${escapeHtml(planet.name)}${planet.kind === "moon" ? " · Moon" : ""}${planet.flags?.mini ? " · Mini" : ""} · ${coordLink} · ${escapeHtml(universe.name)} @ ${universe.speed}×${income}`,
    );
  }

  const select = root.querySelector<HTMLSelectElement>('[data-testid="planet-dropdown"]');
  if (select) {
    select.disabled = state.busy;
    const bodies =
      view.ownedPlanets.length > 0
        ? view.ownedPlanets
        : [
            {
              id: planet.id,
              name: planet.name,
              coords: planet.coords,
              isHome: true,
              isActive: true,
              isMoon: planet.kind === "moon",
              isMini: Boolean(planet.flags?.mini),
            },
          ];
    select.value = planet.id;
    const options = select.querySelectorAll("option");
    if (options.length === bodies.length) {
      const byId = new Map(bodies.map((p) => [p.id, p]));
      options.forEach((opt) => {
        const id = opt.value || opt.getAttribute("value") || "";
        const p = byId.get(id);
        if (!p) return;
        const label = planetOptionText(p, view.hostileInbound ?? []);
        if (opt.textContent !== label) opt.textContent = label;
        const selected = p.isActive || p.id === planet.id;
        if (opt.selected !== selected) opt.selected = selected;
      });
    } else {
      writeHtmlIfChanged(
        select,
        bodies
          .map((p) => {
            const label = planetOptionText(p, view.hostileInbound ?? []);
            const selected = p.isActive || p.id === planet.id ? " selected" : "";
            return `<option value="${escapeHtml(p.id)}"${selected}>${escapeHtml(label)}</option>`;
          })
          .join(""),
      );
    }
  }

  const topArt = root.querySelector<HTMLImageElement>(".topbar-brand .planet-disc");
  if (topArt) {
    const moon = planet.kind === "moon";
    if (topArt.dataset.artId !== view.planetArt.artId) {
      topArt.src = view.planetArt.artThumbUrl;
      topArt.dataset.artId = view.planetArt.artId;
    }
    topArt.width = moon ? 44 : 56;
    topArt.height = moon ? 44 : 56;
    topArt.classList.toggle("planet-disc-moon", moon);
  }

  const levelText = root.querySelector<HTMLElement>(
    '[data-testid="player-level"] .level-text',
  );
  if (levelText) {
    const label = `Lv ${fmt(progress.level)}`;
    if (levelText.textContent !== label) levelText.textContent = label;
  } else {
    const levelLabel = root.querySelector<HTMLElement>(
      '[data-testid="player-level"] .level-label',
    );
    if (levelLabel) {
      const tip = infoTooltip({
        title: `Commander level ${fmt(progress.level)}`,
        lines: [
          `Progress ${fmt(progress.xp)} / ${fmt(progress.xpToNext)} XP to next level.`,
          `Lifetime XP ${fmtCompact(progress.xpTotal)}.`,
          "XP comes from buildings, fleets, defenses, and research.",
        ],
        testId: "level-tip",
      });
      writeHtmlIfChanged(
        levelLabel,
        `<span class="level-text">Lv ${fmt(progress.level)}</span> ${tip.html}${levelBonusHelpTooltip(progress.level).html}`,
      );
    }
  }

  const bonusHelp = root.querySelector<HTMLElement>(
    '[data-testid="level-bonus-help"]',
  );
  if (bonusHelp) {
    const fresh = levelBonusHelpTooltip(progress.level);
    bonusHelp.outerHTML = fresh.html;
  }

  const levelWrap = root.querySelector<HTMLElement>('[data-testid="player-level"]');
  if (levelWrap) {
    levelWrap.title = `Lifetime XP ${fmtCompact(progress.xpTotal)}`;
  }

  const xpBar = root.querySelector<HTMLElement>('[data-testid="xp-bar"]');
  if (xpBar) {
    xpBar.setAttribute("aria-valuemax", String(progress.xpToNext));
    xpBar.setAttribute("aria-valuenow", String(progress.xp));
  }
  const xpFill = root.querySelector<HTMLElement>(".xp-fill");
  if (xpFill) xpFill.style.width = `${xpPct}%`;
  const xpText = root.querySelector<HTMLElement>(".xp-text");
  if (xpText) {
    xpText.textContent = `${fmt(progress.xp)} / ${fmt(progress.xpToNext)}`;
  }

  patchRes(
    root,
    "metal",
    planet.resources.metal,
    economy.productionPerHour.metal,
    economy.storage.metal,
  );
  patchRes(
    root,
    "crystal",
    planet.resources.crystal,
    economy.productionPerHour.crystal,
    economy.storage.crystal,
  );
  patchRes(
    root,
    "deuterium",
    planet.resources.deuterium,
    economy.productionPerHour.deuterium,
    economy.storage.deuterium,
  );

  const energy = root.querySelector<HTMLElement>('[data-testid="res-energy"]');
  if (energy) {
    const text = energyBarText(economy.energy);
    energy.classList.toggle("deficit", text.deficit);
    energy.title = text.title;
    energy.setAttribute("aria-label", text.accessible);
    const value = energy.querySelector(".value");
    if (value) value.textContent = text.net;
    const sub = energy.querySelector(".sub");
    if (sub) sub.textContent = text.breakdown;
    const sr = energy.querySelector(".energy-sr");
    if (sr) sr.textContent = text.accessible;
  }

  const shards = view.starshards ?? 0;
  const shardValue = root.querySelector<HTMLElement>(
    '[data-testid="starshards-balance"]',
  );
  if (shardValue) shardValue.textContent = fmt(shards);
  const claim = root.querySelector<HTMLButtonElement>('[data-testid="claim-daily"]');
  if (claim) {
    const canClaim = Boolean(view.dailyLoginAvailable) && !state.busy;
    claim.disabled = !canClaim;
    claim.title = `Daily login reward: +${STARSHARDS_DAILY_LOGIN} Starshards, +${fmt(DAILY_LOGIN_METAL)} metal, +${fmt(DAILY_LOGIN_CRYSTAL)} crystal, +${fmt(DAILY_LOGIN_DEUTERIUM)} deut`;
    claim.textContent = view.dailyLoginAvailable
      ? `Claim daily +${STARSHARDS_DAILY_LOGIN} +res`
      : "Daily claimed";
  }

  shell.dataset.planetId = planet.id;
  shell.dataset.page = shell.dataset.page ?? "";
  shell.dataset.busy = state.busy ? "1" : "0";

  patchFlash(root, state.error, state.notice, !session.account);
  const idle = root.querySelector<HTMLButtonElement>(
    '[data-testid="idle-pause"]',
  );
  if (idle) idle.hidden = !session.idlePaused;
  root.querySelectorAll<HTMLButtonElement>("[data-copy-invite]").forEach((button) => {
    button.disabled = state.busy;
  });
  patchMessagesBadge(root, view);
  syncPhoneMore(root);

  // Keep empire rail labels in sync without remounting chips.
  const clocks = colonyQueueClocks(view);
  for (const p of view.ownedPlanets) {
    const chip = root.querySelector<HTMLElement>(
      `[data-select-planet="${p.id.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`,
    );
    if (!chip) continue;
    const nameEl = chip.querySelector(".planet-chip-name");
    if (nameEl) writeHtmlIfChanged(nameEl, planetChipNameHtml(p));
    const statusEl = chip.querySelector<HTMLElement>("[data-planet-status]");
    if (statusEl) {
      writeHtmlIfChanged(
        statusEl,
        planetStatusInnerHtml(p, view.hostileInbound ?? [], view.now, clocks),
      );
    }
    chip.classList.toggle("active", p.isActive);
    chip.toggleAttribute("disabled", state.busy);
  }

  applyColonyListToDom(root, view);
  return true;
}

/** Apply the phone More sheet from session so a patch paint cannot leave it stale. */
export function syncPhoneMore(root: ParentNode): void {
  const sheet = root.querySelector<HTMLElement>('[data-testid="phone-more"]');
  if (sheet) sheet.toggleAttribute("hidden", !session.phoneMoreOpen);
  const button = root.querySelector<HTMLElement>('[data-testid="phone-bottom-more"]');
  if (button) {
    button.setAttribute("aria-expanded", session.phoneMoreOpen ? "true" : "false");
  }
}

function paintUnreadBadge(
  link: HTMLElement,
  unread: number,
  badgeTestId: string,
): void {
  const existing = link.querySelector<HTMLElement>(
    `[data-testid="${badgeTestId}"]`,
  );
  if (unread > 0) {
    if (existing) {
      existing.textContent = fmt(unread);
    } else {
      const badge = document.createElement("span");
      badge.className = "nav-badge";
      badge.dataset.testid = badgeTestId;
      badge.textContent = fmt(unread);
      link.append(badge);
    }
  } else if (existing) {
    existing.remove();
  }
}

export function patchMessagesBadge(root: HTMLElement, view: PlayerView): void {
  const unread = inboxUnreadCount(view);
  const link = root.querySelector<HTMLElement>('[data-testid="nav-messages"]');
  if (link) paintUnreadBadge(link, unread, "nav-messages-badge");
  const phone = root.querySelector<HTMLElement>(
    '[data-testid="phone-nav-messages"]',
  );
  if (phone) paintUnreadBadge(phone, unread, "phone-nav-messages-badge");

  const option = root.querySelector<HTMLOptionElement>(
    '[data-testid="nav-dropdown"] option[value="messages"]',
  );
  if (option) {
    option.textContent =
      unread > 0
        ? `${NAV_LABELS.messages} (${fmt(unread)})`
        : NAV_LABELS.messages;
  }
}

function patchRes(
  root: HTMLElement,
  cls: string,
  amount: number,
  perHour: number,
  cap: number,
): void {
  const el = root.querySelector<HTMLElement>(`[data-testid="res-${cls}"]`);
  if (!el) return;
  el.title = storageFillTitle(amount, cap, perHour);
  const value = el.querySelector(".value");
  if (value) value.textContent = fmt(amount);
  const state = storageFillState(amount, cap, perHour);
  el.classList.toggle("is-full", state.isFull);
  el.classList.toggle("is-near-full", state.isNearFull && !state.isFull);
  const sub = el.querySelector(".sub");
  if (sub) sub.innerHTML = storageSubHtml(cls, perHour, cap, state);
  applyStorageFillBar(el, cls, amount, cap);
  writeExactResource(root, cls, amount, cap, perHour);
}

/** Whether the live shell can be patched instead of fully remounted. */
export function canPatchShell(
  root: HTMLElement,
  view: PlayerView,
  activePage: string,
): boolean {
  const shell = root.querySelector<HTMLElement>('[data-testid="game-shell"]');
  if (!shell) return false;
  if (shell.dataset.page !== activePage) return false;
  if (shell.dataset.planetId !== view.planet.id) return false;
  const wantInviteBox = Boolean(session.inviteShareUrl);
  const hasInviteBox = Boolean(
    root.querySelector("[data-testid='invite-link-fallback']"),
  );
  if (wantInviteBox !== hasInviteBox) return false;
  const wantCopy = Boolean(session.account);
  const hasCopy = Boolean(root.querySelector("[data-testid='copy-invite']"));
  if (wantCopy !== hasCopy) return false;
  return true;
}
