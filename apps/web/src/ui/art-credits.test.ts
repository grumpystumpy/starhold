import "../test-dom";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createUniverse, joinUniverse, playerView } from "@starhold/game";
import { ART_CREDITS } from "./art-credits";
import {
  BACKGROUND_ART,
  BUILDING_ART,
  DEFENSE_ART,
  PLANET_ART,
  RESEARCH_ART,
  RESOURCE_ART,
  SHIP_ART,
  UI_ART,
  MESSAGE_ICONS,
  planetArtFor,
} from "./assets";
import { accountMenuFromPath } from "./nav";
import { creditsPageHtml } from "./render-credits-page";
import { helpPageHtml } from "./render-help";
import { renderApp, syncBackdrop } from "./render-app";
import { researchRow, shipRow } from "./render-chrome-rows";
import { dashboardHtml } from "./render-dashboard";
import { session } from "../session";

const here = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.resolve(here, "../../public");
const repoRoot = path.resolve(here, "../../../..");

function referencedPaths(): string[] {
  return [
    ...Object.values(BUILDING_ART),
    ...Object.values(SHIP_ART),
    ...Object.values(DEFENSE_ART),
    ...Object.values(RESOURCE_ART),
    ...Object.values(PLANET_ART),
    ...Object.values(RESEARCH_ART),
    ...Object.values(BACKGROUND_ART),
    ...Object.values(UI_ART),
    ...Object.values(MESSAGE_ICONS),
    planetArtFor({ isMini: true }),
    planetArtFor({ kind: "moon" }),
    planetArtFor({ variant: "chip" }),
    planetArtFor({ variant: "hero" }),
  ];
}

describe("art credits", () => {
  it("points every referenced plate at a file with a credits entry", () => {
    const credits = readFileSync(path.join(repoRoot, "docs/ART_CREDITS.md"), "utf8");
    const css = readFileSync(path.join(here, "styles-base.css"), "utf8");
    const listed = new Set(ART_CREDITS.map((entry) => entry.path));
    const used = new Set(referencedPaths());
    assert.deepEqual([...used].sort(), [...listed].sort());
    for (const assetPath of used) {
      const disk = path.join(publicRoot, assetPath.replace(/^\//, ""));
      assert.equal(existsSync(disk), true, `missing ${assetPath}`);
      assert.equal(credits.includes(`\`${assetPath}\``), true, `credits md missing ${assetPath}`);
    }
    assert.equal(css.includes(BACKGROUND_ART.galaxy), true);
    assert.equal(css.includes(BACKGROUND_ART.join), true);
  });

  it("keeps every catalog plate on disk and off the old placeholder files", () => {
    const maps = [
      ["building", BUILDING_ART],
      ["ship", SHIP_ART],
      ["defense", DEFENSE_ART],
    ] as const;
    for (const [kind, map] of maps) {
      for (const [id, assetPath] of Object.entries(map)) {
        const disk = path.join(publicRoot, assetPath.replace(/^\//, ""));
        assert.equal(existsSync(disk), true, `missing ${kind} ${id} -> ${assetPath}`);
      }
    }
    const retired: Record<string, string> = {
      foundationArk: "/assets/ships/foundation-ark.svg",
      frontierBeacon: "/assets/ships/frontier-beacon.svg",
      gridStake: "/assets/ships/grid-stake.svg",
      lineDrummer: "/assets/ships/line-drummer.svg",
      veinAnchor: "/assets/ships/vein-anchor.svg",
      swarmDrone: "/assets/ships/swarm-drone.svg",
      swarmHarvester: "/assets/ships/swarm-harvester.svg",
      swarmMothership: "/assets/ships/swarm-mothership.svg",
      probe: "/assets/ships/probe.webp",
      crownAegis: "/assets/defenses/crown-aegis.svg",
      haloProjector: "/assets/defenses/halo-projector.svg",
      ionSheath: "/assets/defenses/ion-sheath.svg",
      voidWard: "/assets/defenses/void-ward.svg",
      mantleLoom: "/assets/buildings/mantle-loom.svg",
      rigFoundry: "/assets/buildings/rig-foundry.svg",
    };
    for (const [id, oldPath] of Object.entries(retired)) {
      const current =
        id in SHIP_ART
          ? SHIP_ART[id as keyof typeof SHIP_ART]
          : id in DEFENSE_ART
            ? DEFENSE_ART[id as keyof typeof DEFENSE_ART]
            : BUILDING_ART[id as keyof typeof BUILDING_ART];
      assert.notEqual(current, oldPath, `${id} still points at ${oldPath}`);
    }
  });

  it("sets the space backdrop on signed-in pages and join when signed out", () => {
    const doc = document as Document & {
      body: { dataset: Record<string, string> };
    };
    const previousBody = doc.body;
    const source = readFileSync(path.join(here, "render-app.ts"), "utf8");
    doc.body = { dataset: {} };
    try {
      syncBackdrop(false, "overview");
      assert.equal(doc.body.dataset.starholdBg, "join");
      for (const page of ["overview", "buildings", "shipyard", "defenses", "research", "galaxy"] as const) {
        syncBackdrop(true, page);
        assert.equal(doc.body.dataset.starholdBg, "space", page);
      }
      assert.match(source, /syncBackdrop\(false, state\.activePage\)/);
      assert.match(source, /syncBackdrop\(true, state\.activePage\)/);
    } finally {
      doc.body = previousBody;
    }
  });

  it("credits original plates and does not credit retired packs as in use", () => {
    const html = creditsPageHtml();
    assert.match(html, /data-testid="credits-panel"/);
    assert.match(html, /data-testid="credits-retired-packs"/);
    assert.match(html, /are not in use/);
    assert.doesNotMatch(html, /Icons made by Lorc\. Available on https:\/\/game-icons\.net/);
    assert.doesNotMatch(html, /Icons made by Delapouite\. Available on https:\/\/game-icons\.net/);
    assert.doesNotMatch(html, /https:\/\/creativecommons\.org\/licenses\/by\/3\.0\//);
    assert.doesNotMatch(html, /CC BY 3\.0/);
    assert.match(html, /Original Starhold art/);
    assert.match(html, /width="48"/);
    assert.match(html, /alt="Power Discipline"/);
    assert.match(html, /NASA does not endorse Starhold/);
    const groups = new Set(ART_CREDITS.map((entry) => entry.group));
    assert.deepEqual([...groups].sort(), ["nasa", "original"]);
    for (const entry of ART_CREDITS) {
      if (entry.group === "nasa") {
        assert.equal(entry.author, "NASA");
        assert.match(entry.attribution, /NASA does not endorse Starhold/);
        continue;
      }
      assert.equal(entry.group, "original");
      assert.equal(entry.author, "Starhold");
      assert.equal(entry.attribution, "Original Starhold art.");
      assert.doesNotMatch(entry.license, /CC BY/);
      assert.doesNotMatch(entry.sourceUrl, /game-icons\.net|kenney\.nl|opengameart\.org/);
    }
  });

  it("routes Credits beside Security and shows research and ship plates", () => {
    assert.equal(accountMenuFromPath("/credits"), "credits");
    assert.equal(accountMenuFromPath("/security"), "security");
    assert.equal(accountMenuFromPath("/help"), "help");
    const universe = createUniverse("Art UI", 8);
    const joined = joinUniverse(universe, "Painter", 170_000_000);
    const view = playerView(universe, joined.player.id, 170_000_000);
    const research = researchRow("energyTech", view, false);
    assert.match(research, /src="\/assets\/research\/power-discipline\.webp"/);
    assert.match(research, /alt="Power Discipline"/);
    assert.match(research, /width="48" height="48"/);
    const ship = shipRow("scout", view.planet, false);
    assert.match(ship, /src="\/assets\/ships\/scout\.webp"/);
    assert.match(ship, /alt="Recon Drone"/);
    const previous = session.accountMenu;
    session.accountMenu = "credits";
    try {
      const page = dashboardHtml(
        view,
        { error: null, notice: null, busy: false },
        null,
        "overview",
      );
      assert.match(page, /data-testid="credits-panel"/);
      assert.match(page, /data-testid="nav-credits"/);
      assert.match(page, /class="nav-link active"/);
    } finally {
      session.accountMenu = previous;
    }
  });

  it("shows the quick guide from the menu and for a signed-out /help visit", () => {
    assert.equal(accountMenuFromPath("/help"), "help");
    const guide = helpPageHtml();
    assert.match(guide, /data-testid="help-panel"/);
    assert.match(guide, /<h3>Resources &amp; Energy<\/h3>/);
    assert.match(guide, /<h3>Buildings &amp; Research<\/h3>/);
    assert.match(guide, /<h3>Ships &amp; Fleets<\/h3>/);
    assert.match(guide, /<h3>Saving your progress<\/h3>/);
    assert.match(guide, /this browser/);
    assert.match(guide, /data-testid="help-back"/);
    assert.match(guide, /data-help-back/);

    const universe = createUniverse("Help UI", 8);
    const joined = joinUniverse(universe, "Guide", 170_000_000);
    const view = playerView(universe, joined.player.id, 170_000_000);
    const previous = session.accountMenu;
    session.accountMenu = "help";
    session.account = null;
    try {
      const page = dashboardHtml(
        view,
        { error: null, notice: null, busy: false },
        null,
        "overview",
      );
      assert.match(page, /data-testid="help-panel"/);
      assert.match(page, /data-testid="nav-help"/);
      // B7-240: Help is in the desktop side nav, not a phone More sheet.
      assert.doesNotMatch(page, /data-testid="phone-more-help"/);
      const helpLink = page.slice(
        page.indexOf('data-testid="nav-help"') - 120,
        page.indexOf('data-testid="nav-help"'),
      );
      assert.match(helpLink, /nav-link active/);
      const sideNav = page.slice(
        page.indexOf('data-testid="side-nav"'),
        page.indexOf('class="shell-main"'),
      );
      assert.match(sideNav, /data-account-nav="help"/);
    } finally {
      session.accountMenu = previous;
    }

    session.accountMenu = "help";
    session.view = null;
    session.account = null;
    const doc = document as Document & {
      body: { dataset: Record<string, string> };
      getElementById: (id: string) => HTMLElement | null;
    };
    const previousBody = doc.body;
    const previousGet = doc.getElementById;
    doc.body = { dataset: {} };
    doc.getElementById = () => null;
    const host = { innerHTML: "" };
    try {
      renderApp(
        host as unknown as HTMLElement,
        {
          view: null,
          error: null,
          notice: null,
          busy: false,
          joinDraft: "",
          activePage: "overview",
          onEventsRefresh() {},
        },
        {} as never,
      );
      assert.match(host.innerHTML, /data-testid="help-standalone"/);
      assert.match(host.innerHTML, /data-testid="help-panel"/);
      assert.match(host.innerHTML, /Saving your progress/);
    } finally {
      session.accountMenu = null;
      session.view = null;
      doc.body = previousBody;
      doc.getElementById = previousGet;
    }
  });
});
