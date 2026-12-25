import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createUniverse, joinUniverse, levelBonuses, playerView, setOnboardingDismissed } from "@starhold/game";
import type { CombatReport } from "@starhold/game";
import { exactResourceLine, fmt, fmtExact } from "./format";

const { shellHtml, levelBonusLines, syncWhatsNewPopup, vacationBannerHtml, enrichResourceTitles } = await import("./render-shell.js");
const { patchLiveChrome } = await import("./patch-chrome.js");
const { pageHtml } = await import("./render-pages.js");
const { session } = await import("../session.js");
const { hrefForPage } = await import("./router.js");
const { resetQuickJumpForTests, setQuickJumpQuery, closeQuickJump } = await import("./quick-jump.js");

describe("newbie bonus header badge", () => {
  it("shows remaining time while active and omits the badge when forfeited or expired", () => {
    const now = 100_000_000;
    const universe = createUniverse("Header", 1);
    const { player } = joinUniverse(universe, "Fresh", now);
    const html = (at: number) => shellHtml(playerView(universe, player.id, at), { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
    assert.equal(playerView(universe, player.id, now).newbieBonusEndsAt, now + 96 * 60 * 60 * 1000);
    assert.match(html(now), /data-testid="newbie-bonus-badge"/);
    assert.match(html(now), /96h left/);
    assert.doesNotMatch(html(now + 96 * 60 * 60 * 1000), /data-testid="newbie-bonus-badge"/);
    universe.players[player.id]!.newbieForfeitedAt = now + 1;
    assert.doesNotMatch(html(now + 2), /data-testid="newbie-bonus-badge"/);
  });
});

describe("daily claim while the briefing is open", () => {
  it("moves the button under the briefing and restores the resource bar after dismiss", () => {
    const now = 100_000_000;
    const universe = createUniverse("Daily", 1);
    const { player } = joinUniverse(universe, "Fresh", now);
    const open = playerView(universe, player.id, now);
    const bar = shellHtml(open, { error: null, notice: null, busy: false }, "overview", "");
    const resources = bar.slice(bar.indexOf('data-testid="resources"'), bar.indexOf('data-testid="page-overview"'));
    assert.doesNotMatch(resources, /data-testid="claim-daily"/);
    const page = pageHtml("overview", open, false, null);
    const panelAt = page.indexOf('data-testid="onboarding-panel"');
    const claimAt = page.indexOf('data-testid="claim-daily"');
    assert.ok(panelAt >= 0 && claimAt > panelAt);
    setOnboardingDismissed(universe, player.id, true);
    const later = playerView(universe, player.id, now);
    const restored = shellHtml(later, { error: null, notice: null, busy: false }, "overview", "");
    const laterBar = restored.slice(
      restored.indexOf('data-testid="resources"'),
      restored.indexOf('data-testid="page-overview"'),
    );
    assert.match(laterBar, /data-testid="claim-daily"/);
    assert.equal(later.dailyLoginAvailable, open.dailyLoginAvailable);
    const skills = shellHtml(open, { error: null, notice: null, busy: false }, "skills", "");
    const skillsBar = skills.slice(
      skills.indexOf('data-testid="resources"'),
      skills.indexOf('data-testid="page-skills"'),
    );
    assert.match(skillsBar, /data-testid="claim-daily"/);
  });
});

describe("vacation banner", () => {
  it("shows the banner only while vacation mode is on", () => {
    const now = 100_000_000;
    const universe = createUniverse("Vacation header", 1);
    const { player } = joinUniverse(universe, "Away", now);
    const html = () =>
      shellHtml(
        playerView(universe, player.id, now),
        { error: null, notice: null, busy: false },
        "overview",
        "<div>Main</div>",
      );
    assert.equal(player.vacationMode, undefined);
    assert.equal(vacationBannerHtml(playerView(universe, player.id, now)), "");
    assert.doesNotMatch(html(), /data-testid="vacation-banner"/);
    player.vacationMode = { startedAt: now };
    assert.match(html(), /data-testid="vacation-banner"/);
    assert.match(html(), /cannot send new fleets/);
    assert.match(html(), /Attacks already on the way still arrive/);
    delete player.vacationMode;
    assert.doesNotMatch(html(), /data-testid="vacation-banner"/);
  });
});

describe("planet dropdown and coords link", () => {
  it("renders top-left colony dropdown and clickable coordinate link", () => {
    const now = 100_000_000;
    const universe = createUniverse("Header", 1);
    const { player } = joinUniverse(universe, "Commander", now);
    const view = playerView(universe, player.id, now);
    const html = shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
    assert.match(html, /data-testid="planet-dropdown-wrap"/);
    assert.match(html, /data-testid="planet-dropdown"/);
    assert.match(html, /data-testid="sound-settings"/);
    assert.match(html, /data-testid="sound-toggle"/);
    assert.match(html, />Sound off</);
    assert.match(html, /aria-pressed="false"/);
    assert.match(html, /data-testid="push-settings"/);
    assert.match(html, /data-testid="push-unsupported"/);
    assert.match(html, /class="coord-link"/);
    assert.doesNotMatch(html, /Claim daily \+15 \+res/);
    const page = pageHtml("overview", view, false, null);
    assert.match(page, /Claim daily \+15 \+res/);
    assert.match(page, /Daily login reward: \+15 Starshards, \+2k metal, \+1k crystal, \+500 deut/);
  });
});

describe("commander level help icon and bonuses", () => {
  it("renders exactly one help icon with data-testid='level-tip' covering XP and bonuses", () => {
    const now = 100_000_000;
    const universe = createUniverse("LevelTest", 1);
    const { player } = joinUniverse(universe, "Cmdr1", now);
    const view = playerView(universe, player.id, now);
    const html = shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
    const tipCount = (html.match(/data-testid="level-tip"/g) || []).length;
    assert.equal(tipCount, 1, "exactly one level-tip");
    assert.match(html, /data-testid="xp-bar"/);
    assert.match(html, /Progress .* XP to next level/);
    assert.match(html, /Production \+0\.0% \(none\)/);
  });

  it("formats level 1 bonuses as zero / none", () => {
    const l1Lines = levelBonusLines(1);
    assert.deepEqual(l1Lines, [
      "Production +0.0% (none)",
      "Building time -0.0% (none)",
      "Research time -0.0% (none)",
      "Fleet flight time -0.0% (none)",
      "Ship build time -0.0% (none)",
      "Weapons +0 levels (none)",
      "Shielding +0 levels (none)",
    ]);
  });

  it("formats level 26 bonuses matching levelBonuses", () => {
    const lb26 = levelBonuses(26);
    const l26Lines = levelBonusLines(26);
    assert.equal(lb26.production, 1.125);
    assert.equal(lb26.buildTime, 0.9);
    assert.equal(lb26.researchTime, 0.9);
    assert.equal(lb26.fleetTime, 0.925);
    assert.equal(lb26.shipBuild, 0.875);
    assert.equal(lb26.weaponsBonus, 5);
    assert.equal(lb26.shieldingBonus, 5);

    assert.deepEqual(l26Lines, [
      "Production +12.5%",
      "Building time -10.0%",
      "Research time -10.0%",
      "Fleet flight time -7.5%",
      "Ship build time -12.5%",
      "Weapons +5 levels",
      "Shielding +5 levels",
    ]);
  });

  it("shows caps/floors when reached at high levels", () => {
    const l100Lines = levelBonusLines(100);
    assert.deepEqual(l100Lines, [
      "Production +49.5%",
      "Building time -30.0% (cap 30%)",
      "Research time -30.0% (cap 30%)",
      "Fleet flight time -25.0% (cap 25%)",
      "Ship build time -35.0% (cap 35%)",
      "Weapons +19 levels",
      "Shielding +19 levels",
    ]);
  });
});

describe("messages badge", () => {
  it("counts an unrelated alert and skips a raid alert covered by the combat report", () => {
    const now = 100_000_000;
    const universe = createUniverse("Badge", 1);
    const { player, planet } = joinUniverse(universe, "Defender", now);
    const foe = joinUniverse(universe, "Raider", now + 1);
    const report = {
      id: "rpt_badge",
      at: now,
      missionId: "flt_badge",
      attackerPlayerId: foe.player.id,
      defenderPlayerId: player.id,
      attackerName: "Raider",
      defenderName: "Defender",
      targetCoords: { ...planet.coords },
      attackerBefore: {},
      attackerAfter: {},
      defenderBefore: {},
      defenderAfter: {},
      defensesBefore: {},
      defensesAfter: {},
      loot: { metal: 0, crystal: 0, deuterium: 0 },
      debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
      outcome: "draw",
      rounds: 1,
      summary: "Draw",
    } as CombatReport;
    universe.reports[report.id] = report;
    player.eventLog = [
      {
        id: "evt_dup",
        kind: "raidAlert",
        createdAt: now,
        readAt: null,
        title: "Hostile raid resolved",
        body: "Draw",
        meta: { reportId: report.id },
      },
      {
        id: "evt_keep",
        kind: "fleetReturn",
        createdAt: now + 1,
        readAt: null,
        title: "Fleet returned",
        body: "home",
      },
    ];
    const view = playerView(universe, player.id, now + 2);
    const html = shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
    assert.match(html, /data-testid="nav-messages-badge">1</);
    assert.doesNotMatch(html, /data-testid="nav-messages-badge">2</);
    assert.match(html, /data-testid="phone-nav-messages-badge">1</);
  });
});

describe("phone bottom nav", () => {
  function shell(page: "overview" | "buildings" | "fleet" = "overview") {
    const now = 100_000_000;
    const universe = createUniverse("Phone", 1, 1, { lazySeed: true });
    const { player, planet } = joinUniverse(universe, "Walker", now);
    const view = playerView(universe, player.id, now);
    const html = shellHtml(view, { error: null, notice: null, busy: false }, page, "<div>Main</div>");
    return { html, playerId: player.id, planetId: planet.id };
  }

  it("renders five bar links and a More sheet with the other pages and account tools", () => {
    session.phoneMoreOpen = false;
    session.account = null;
    session.accountMenu = null;
    session.inviteShareUrl = null;
    const { html, playerId, planetId } = shell("overview");
    const bar = html.slice(
      html.indexOf('data-testid="phone-bottom-nav"'),
      html.indexOf('data-testid="phone-more"'),
    );
    const query = { playerId, planetId };
    for (const id of ["overview", "fleet", "galaxy", "messages"] as const) {
      assert.match(bar, new RegExp(`data-nav="${id}"`));
      assert.match(bar, new RegExp(`data-testid="phone-nav-${id}"`));
      const href = hrefForPage(id, query).replaceAll("&", "&amp;");
      assert.match(bar, new RegExp(`href="${href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
    }
    assert.match(bar, /data-testid="phone-bottom-more"/);
    assert.equal((bar.match(/class="phone-nav-link/g) ?? []).length, 5);
    assert.match(html, /data-testid="phone-more"[^>]*hidden/);
    for (const id of ["goals", "buildings", "defenses", "shipyard", "research", "simulator", "shop", "highscore", "alliances", "seasons"]) {
      assert.match(html, new RegExp(`data-testid="phone-more-${id}"`));
      assert.match(html, new RegExp(`data-nav="${id}"`));
    }
    assert.match(html, /data-testid="phone-more-credits"/);
    assert.match(html, /data-account-nav="credits"/);
    assert.match(html, /data-testid="nav-help"/);
    assert.match(html, /data-testid="phone-more-help"/);
    assert.match(html, /data-account-nav="help"/);
    assert.doesNotMatch(bar, /data-testid="nav-help"/);
    assert.doesNotMatch(bar, /data-testid="phone-more-help"/);
    assert.doesNotMatch(bar, /data-account-nav="help"/);
    assert.match(html, /data-testid="phone-more-sound-toggle"/);
    assert.match(html, /data-sound-toggle/);
    assert.match(html, /data-testid="phone-push-settings"/);
    assert.match(html, /data-testid="phone-push-unsupported"/);
    assert.doesNotMatch(html, /data-testid="phone-more-security"/);
    assert.doesNotMatch(html, /data-testid="phone-more-invite"/);

    session.account = { id: "acct", email: "walk@example.com", playerId };
    session.inviteShareUrl = "https://starhold.example/?invite=ABCDEFGH";
    try {
      const signed = shell("overview").html;
      assert.match(signed, /data-testid="phone-more-security"/);
      assert.match(signed, /data-account-nav="security"/);
      assert.match(signed, /data-testid="phone-more-invite"/);
      assert.match(signed, /data-copy-invite/);
      assert.match(signed, /Copy invite link/);
      assert.match(signed, /data-testid="phone-more-invite-fallback"/);
      assert.match(signed, /data-testid="phone-more-sound"/);
    } finally {
      session.account = null;
      session.inviteShareUrl = null;
      session.phoneMoreOpen = false;
    }
  });

  it("marks the open primary page and marks More when that page lives in the sheet", () => {
    session.accountMenu = null;
    session.phoneMoreOpen = false;
    const overview = shell("overview").html;
    assert.match(overview, /class="phone-nav-link active" data-nav="overview"/);
    assert.doesNotMatch(overview, /class="phone-nav-link active" data-phone-more/);
    const buildings = shell("buildings").html;
    assert.match(buildings, /class="phone-nav-link active" data-phone-more/);
    assert.match(buildings, /class="nav-link active" data-nav="buildings"/);
    assert.doesNotMatch(buildings, /class="phone-nav-link active" data-nav="overview"/);
    const fleet = shell("fleet").html;
    assert.match(fleet, /class="phone-nav-link active" data-nav="fleet"/);
    assert.doesNotMatch(fleet, /class="phone-nav-link active" data-phone-more/);
  });
});

describe("what's new popup", () => {
  function shellFor(dismissed: boolean) {
    const now = 100_000_000;
    const universe = createUniverse("Notes", 1, 1, { lazySeed: true });
    const { player } = joinUniverse(universe, "Hold", now);
    if (dismissed) {
      universe.players[player.id]!.whatsNewDismissedReleaseId = "271";
    }
    const view = playerView(universe, player.id, now);
    const html = shellHtml(
      view,
      { error: null, notice: null, busy: false },
      "overview",
      "<div>Main</div>",
    );
    return { view, html };
  }

  it("shows release 271 once and omits the popup after that key is dismissed", () => {
    const shown = shellFor(false);
    assert.equal(shown.view.whatsNew?.releaseId, "271");
    assert.match(shown.html, /data-testid="whats-new"/);
    assert.match(shown.html, /data-release-id="271"/);
    assert.match(shown.html, /data-testid="whats-new-dismiss"/);
    assert.match(shown.html, /data-testid="welcome-card"/);
    assert.match(shown.html, /Welcome, commander/);
    assert.doesNotMatch(shown.html, /home screen/);
    assert.match(shown.html, /role="dialog"/);

    const hidden = shellFor(true);
    assert.equal(hidden.view.whatsNew, null);
    assert.doesNotMatch(hidden.html, /data-testid="whats-new"/);
    assert.doesNotMatch(hidden.html, /data-testid="welcome-card"/);
    assert.match(hidden.html, /data-testid="game-shell"/);
  });

  it("shows a welcome card for a brand-new commander and release notes after they build past the start", () => {
    const fresh = shellFor(false);
    assert.match(fresh.html, /data-testid="welcome-card"/);
    assert.match(fresh.html, /data-testid="whats-new"/);
    assert.match(fresh.html, /data-testid="whats-new-dismiss"/);
    assert.match(fresh.html, /data-whats-new-dismiss/);
    assert.match(fresh.html, /Ore Mine/);
    assert.match(fresh.html, /Research Lab/);
    assert.match(fresh.html, /Shipyard/);
    assert.doesNotMatch(fresh.html, /home screen/);

    const now = 100_000_000;
    const universe = createUniverse("NotesBuilt", 1, 1, { lazySeed: true });
    const { player, planet } = joinUniverse(universe, "Builder", now);
    planet.buildings.metalMine = 4;
    const view = playerView(universe, player.id, now);
    const html = shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
    assert.doesNotMatch(html, /data-testid="welcome-card"/);
    assert.match(html, /data-testid="whats-new"/);
    assert.match(html, /home screen/);
    assert.match(html, /review of the mission/);
    assert.match(html, /loot and debris/);
    assert.match(html, /still locked/);
    assert.match(html, /shows the reason/);
  });

  it("removes the popup from a patched shell and inserts it when notes are still unseen", () => {
    const shown = shellFor(false);
    const hidden = shellFor(true);
    const popup = fakeEl("whats-new");
    popup.attrs["data-release-id"] = "271";
    const shell = fakeEl("game-shell");
    shell.children.push(popup);
    popup.parent = shell;
    const root = fakeEl(null);
    root.children.push(shell);
    shell.parent = root;

    syncWhatsNewPopup(root as unknown as ParentNode, hidden.view, false);
    assert.equal(shell.querySelector('[data-testid="whats-new"]'), null);

    syncWhatsNewPopup(root as unknown as ParentNode, shown.view, false);
    const again = shell.querySelector('[data-testid="whats-new"]');
    assert.ok(again);
    assert.equal(again?.getAttribute("data-release-id"), "271");
  });
});

describe("quick jump shell", () => {
  it("puts a labeled combobox in the top bar, outside the morphed page", () => {
    resetQuickJumpForTests();
    try {
      const now = 100_000_000;
      const universe = createUniverse("JumpShell", 1);
      const { player } = joinUniverse(universe, "Seeker", now);
      const view = playerView(universe, player.id, now);
      const closed = shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
      assert.match(closed, /data-testid="quick-jump"/);
      assert.match(closed, /role="combobox"/);
      assert.match(closed, /aria-expanded="false"/);
      assert.match(closed, /aria-controls="quick-jump-list"/);
      assert.match(closed, /aria-autocomplete="list"/);
      assert.match(closed, /role="listbox"/);
      assert.match(closed, /for="quick-jump"/);
      assert.match(closed, /Jump to page, commander or coordinates/);
      assert.match(closed, /placeholder="Jump to page, commander or coords"/);
      assert.match(closed, /data-testid="quick-jump-toggle"/);
      assert.match(closed, /aria-label="Search"/);
      const jumpAt = closed.indexOf('data-testid="quick-jump"');
      const mainAt = closed.indexOf('id="page-main"');
      assert.ok(jumpAt > 0 && mainAt > jumpAt);

      setQuickJumpQuery("ship");
      const open = shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
      assert.match(open, /aria-expanded="true"/);
      assert.match(open, /value="ship"/);
      assert.match(open, />Shipyard</);
      assert.match(open, /data-testid="quick-jump-list">/);
      assert.ok(open.indexOf(">Shipyard<") < open.indexOf('id="page-main"'));

      closeQuickJump();
      const after = shellHtml(view, { error: null, notice: null, busy: false }, "buildings", "<div>Main</div>");
      assert.match(after, /aria-expanded="false"/);
      assert.match(after, /data-testid="quick-jump-list" hidden>/);
      assert.match(after, /value="ship"/);
    } finally {
      resetQuickJumpForTests();
    }
  });
});

function fakeEl(testid: string | null) {
  const node: {
    testid: string | null;
    attrs: Record<string, string>;
    children: ReturnType<typeof fakeEl>[];
    parent: ReturnType<typeof fakeEl> | null;
    getAttribute: (name: string) => string | null;
    querySelector: (sel: string) => ReturnType<typeof fakeEl> | null;
    remove: () => void;
    insertAdjacentHTML: (where: string, html: string) => void;
  } = {
    testid,
    attrs: {},
    children: [],
    parent: null,
    getAttribute(name: string) {
      return this.attrs[name] ?? null;
    },
    querySelector(sel: string) {
      const id = /data-testid="([^"]+)"/.exec(sel)?.[1];
      if (!id) return null;
      if (this.testid === id) return this;
      for (const child of this.children) {
        const found = child.querySelector(sel);
        if (found) return found;
      }
      return null;
    },
    remove() {
      if (!this.parent) return;
      this.parent.children = this.parent.children.filter((child) => child !== this);
    },
    insertAdjacentHTML(_where: string, html: string) {
      const child = fakeEl("whats-new");
      const release = /data-release-id="([^"]+)"/.exec(html)?.[1];
      if (release) child.attrs["data-release-id"] = release;
      child.parent = this;
      this.children.push(child);
    },
  };
  return node;
}

function energyPatchRoot(parts: {
  value: { textContent: string };
  sub: { textContent: string };
  sr: { textContent: string };
  title: string;
  attrs: Record<string, string>;
  querySelector: (sel: string) => { textContent: string } | null;
  setAttribute: (name: string, value: string) => void;
  classList: { toggle: (name: string, on?: boolean) => void };
}) {
  const shell = { dataset: { page: "overview", planetId: "", busy: "0" } };
  const flash = { innerHTML: "" };
  const root = {
    prepend() {},
    querySelector(sel: string) {
      if (sel === '[data-testid="game-shell"]') return shell;
      if (sel === '[data-testid="res-energy"]') return parts;
      if (sel === "[data-flash-slot]") return flash;
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
  return root;
}

describe("energy produced and used", () => {
  function energyBlock(html: string): string {
    const marker = html.indexOf('data-testid="res-energy"');
    const start = html.lastIndexOf("<div", marker);
    const end = html.indexOf('data-testid="res-starshards"');
    return html.slice(start, end);
  }

  function netText(produced: number, used: number): string {
    const net = Math.floor(produced) - Math.floor(used);
    if (net > 0) return `+${fmt(net)}`;
    if (net === 0) return "+0";
    return fmt(net);
  }

  it("shows the same net, produced, and used text on first render and on a live patch", () => {
    const now = 100_000_000;
    const universe = createUniverse("Energy", 1, 1, { lazySeed: true });
    const { player, planet } = joinUniverse(universe, "Watt", now);
    planet.buildings.solarPlant = 8;
    planet.buildings.metalMine = 1;
    planet.buildings.crystalMine = 0;
    planet.buildings.deutSynth = 0;
    const surplus = playerView(universe, player.id, now);
    assert.ok(surplus.economy.energy.factor >= 1);
    const html = shellHtml(surplus, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
    const block = energyBlock(html);
    const produced = fmt(surplus.economy.energy.produced);
    const used = fmt(surplus.economy.energy.used);
    const net = netText(surplus.economy.energy.produced, surplus.economy.energy.used);
    assert.match(block, new RegExp(`class="value">${net.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}<`));
    assert.match(block, new RegExp(`Produced ${produced.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · Used ${used.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    assert.match(block, new RegExp(`aria-label="Energy, net ${net.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, produced ${produced.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, used ${used.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
    assert.doesNotMatch(block, /res energy deficit/);
    assert.doesNotMatch(block, /data-testid="res-exact-energy"/);

    planet.buildings.solarPlant = 0;
    planet.buildings.metalMine = 12;
    const deficit = playerView(universe, player.id, now);
    assert.ok(deficit.economy.energy.factor < 1);
    const deficitHtml = shellHtml(deficit, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
    const deficitBlock = energyBlock(deficitHtml);
    const deficitNet = netText(deficit.economy.energy.produced, deficit.economy.energy.used);
    assert.match(deficitBlock, /class="res energy deficit"/);
    assert.match(deficitBlock, new RegExp(`class="value">${deficitNet.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}<`));
    assert.match(deficitBlock, /Energy, net /);

    const value = { textContent: "stale" };
    const sub = { textContent: "stale" };
    const sr = { textContent: "stale" };
    const attrs: Record<string, string> = {};
    let deficitOn = true;
    const energy = {
      title: "stale",
      attrs,
      value,
      sub,
      sr,
      classList: {
        toggle(name: string, on?: boolean) {
          if (name === "deficit") deficitOn = Boolean(on);
        },
      },
      setAttribute(name: string, next: string) {
        attrs[name] = next;
      },
      getAttribute(name: string) {
        return attrs[name] ?? null;
      },
      querySelector(sel: string) {
        if (sel === ".value") return value;
        if (sel === ".sub") return sub;
        if (sel === ".energy-sr") return sr;
        return null;
      },
    };
    const root = energyPatchRoot(energy);
    deficit.economy.energy = {
      ...deficit.economy.energy,
      produced: 12_345,
      used: 10_000,
      factor: 1,
    };
    assert.equal(
      patchLiveChrome(root as unknown as HTMLElement, deficit, { error: null, notice: null, busy: false }),
      true,
    );
    assert.equal(deficitOn, false);
    assert.equal(value.textContent, netText(12_345, 10_000));
    assert.equal(sub.textContent, `Produced ${fmt(12_345)} · Used ${fmt(10_000)}`);
    assert.equal(sr.textContent, `Energy, net ${netText(12_345, 10_000)}, produced ${fmt(12_345)}, used ${fmt(10_000)}`);
    assert.equal(energy.getAttribute("aria-label"), sr.textContent);
    assert.match(energy.title, /net \+/);
    assert.match(energy.title, /produced /);
    assert.match(energy.title, /used /);
  });
});

describe("exact resource amounts", () => {
  it("renders full stock, cap, and hourly figures for metal, crystal, and deuterium", () => {
    const now = 100_000_000;
    const universe = createUniverse("Exact", 1);
    const { player, planet } = joinUniverse(universe, "Exact", now);
    planet.resources.metal = 30_412;
    planet.resources.crystal = 1_800;
    planet.resources.deuterium = 250_000;
    const view = playerView(universe, player.id, now);
    const html = shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
    const enriched = enrichResourceTitles(view, html);
    for (const cls of ["metal", "crystal", "deuterium"] as const) {
      const amount = view.planet.resources[cls];
      const line = exactResourceLine(
        amount,
        view.economy.storage[cls],
        view.economy.productionPerHour[cls],
      );
      assert.notEqual(fmtExact(amount), fmt(amount));
      assert.match(line, new RegExp(`${fmtExact(amount).replace(/,/g, ",")} stock`));
      assert.doesNotMatch(line, /\d+(?:\.\d+)?[kMBT]/);
      const start = html.indexOf(`data-testid="res-${cls}"`);
      const end = html.indexOf('class="res ', start + 10);
      const block = html.slice(start, end < 0 ? undefined : end);
      assert.match(block, new RegExp(`data-testid="res-exact-${cls}"`));
      assert.match(block, /aria-expanded="false"/);
      assert.match(block, /hidden/);
      assert.ok(block.includes(line), line);
      assert.match(block, new RegExp(`class="value">${fmt(amount).replace(".", "\\.")}<`));
      assert.match(block, new RegExp(`data-testid="res-tip-${cls}"`));
    }
    assert.doesNotMatch(html, /data-testid="res-exact-energy"/);
    assert.match(enriched, /data-testid="res-metal" title="/);
    assert.match(enriched, /data-res-exact="metal"/);
  });
});

describe("nav shortcuts", () => {
  it("places labeled shortcut buttons beside Fleet, Research, and Buildings", () => {
    const now = 100_000_000;
    const universe = createUniverse("Shortcuts", 1, 1, { lazySeed: true });
    const { player, planet } = joinUniverse(universe, "Pilot", now);
    const view = playerView(universe, player.id, now);
    const html = shellHtml(view, { error: null, notice: null, busy: false }, "overview", "<div>Main</div>");
    const query = { playerId: player.id, planetId: planet.id };
    const fleetHref = `${hrefForPage("fleet", query)}#fleet-movement`.replaceAll("&", "&amp;");
    const treeHref = `${hrefForPage("research", query)}#research-tree`.replaceAll("&", "&amp;");
    const energyHref = `${hrefForPage("buildings", query)}#resource-energy-settings`.replaceAll("&", "&amp;");
    assert.match(html, /data-testid="nav-shortcut-fleet-movement"[^>]*aria-label="Fleet movement"/);
    assert.match(html, /data-testid="nav-shortcut-tech-tree"[^>]*title="Tech tree"/);
    assert.match(html, /data-testid="nav-shortcut-resource-energy"[^>]*aria-label="Resource and energy settings"/);
    assert.match(html, new RegExp(`href="${fleetHref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
    assert.match(html, new RegExp(`href="${treeHref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
    assert.match(html, new RegExp(`href="${energyHref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
    assert.match(html, /data-testid="phone-shortcut-fleet-movement"/);
    assert.match(html, /data-testid="phone-more-shortcut-tech-tree"/);
    assert.match(html, /data-testid="phone-more-shortcut-resource-energy"/);
    const bar = html.slice(
      html.indexOf('data-testid="phone-bottom-nav"'),
      html.indexOf('data-testid="phone-more"'),
    );
    assert.equal((bar.match(/class="phone-nav-link/g) ?? []).length, 5);
    assert.match(pageHtml("fleet", view, false, null), /id="fleet-movement"/);
    assert.match(pageHtml("research", view, false, null), /id="research-tree"/);
    assert.match(pageHtml("buildings", view, false, null), /id="resource-energy-settings"/);
    assert.match(pageHtml("buildings", view, false, null), /data-testid="resource-energy-metal"/);
  });
});
