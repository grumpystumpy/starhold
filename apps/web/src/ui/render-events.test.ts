import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { FleetMission, PlayerView } from "@starhold/game";
import {
  eventPresentation,
  eventsBannerHtml,
  fleetEventGroup,
  formatEventCountdown,
  formatGalaxyNewsStamp,
  fleetEventResolveKey,
  galaxyNewsFeedHtml,
  pirateBossEventCard,
  rivalsLedgerHtml,
  setBossBannerExpanded,
  isBossBannerExpanded,
  setResolvingFleetEvents,
  startEventsCountdown,
  stopEventsCountdown,
  watchFleetLaunches,
} from "./render-events";

function fleet(overrides: Partial<FleetMission> = {}): FleetMission {
  return {
    id: "f1",
    ownerPlayerId: "p1",
    originPlanetId: "home",
    targetPlanetId: null,
    targetPlayerId: null,
    targetCoords: { galaxy: 1, system: 4, slot: 8 },
    mission: "raid",
    ships: {},
    cargo: { metal: 0, crystal: 0, deuterium: 0 },
    departedAt: 1_700_000_000_000,
    arrivesAt: 1_700_000_060_000,
    phase: "outbound",
    reportId: null,
    ...overrides,
  };
}

function view(overrides: Partial<PlayerView> = {}): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: { id: "p1" } as PlayerView["player"],
    planet: {} as PlayerView["planet"],
    ownedPlanets: [
      {
        id: "home",
        coords: { galaxy: 1, system: 2, slot: 3 },
      },
    ] as PlayerView["ownedPlanets"],
    fleets: [],
    hostileInbound: [],
    roster: [],
    ...overrides,
  } as PlayerView;
}

afterEach(() => {
  stopEventsCountdown();
  setResolvingFleetEvents([]);
});

describe("events banner", () => {
  it("hides the boss card when no seasonal boss is tracked", () => {
    assert.equal(pirateBossEventCard(view()), "");
    assert.equal(eventsBannerHtml(view(), 1_700_000_000_000), "");
  });

  it("shows a compact boss card with the latest strike", () => {
    const html = eventsBannerHtml(
      view({
        now: 1_700_000_000_000,
        pirateBoss: {
          id: "boss-9",
          coords: { galaxy: 3, system: 8, slot: 2 },
          shipsLeft: 10,
          hpPct: 40,
          activeUntil: 1_700_000_000_000 + 90_000,
          myDamage: 800,
          myRank: 1,
          totalDamage: 800,
          myTier: "top1",
          flavorTitle: "November Veil Hunt",
          projectedSpawnAt: 1_700_000_000_000 + 8 * 86_400_000,
          top: [{ playerId: "p1", name: "Hunter", damage: 800 }],
        },
        reports: [{ id: "hit", bossDamage: 800 } as PlayerView["reports"][number]],
        fleets: [fleet()],
      }),
      1_700_000_000_000,
    );
    assert.match(html, /data-testid="pirate-boss-event-card"/);
    assert.match(html, /Active · ends in 1m 30s/);
    assert.match(html, /3:8:2/);
    assert.match(html, /40% hull/);
    assert.match(html, /data-testid="pirate-boss-event-me"/);
    assert.match(html, /You 800 · #1/);
    assert.match(html, /data-testid="pirate-boss-report"/);
    assert.match(html, /November Veil Hunt/);
    assert.match(html, /data-testid="pirate-boss-event-next"/);
    assert.match(html, /Next spawn 8d 0h/);
    assert.match(html, /data-testid="events-banner"/);
  });

  it("formats a compact, non-negative countdown", () => {
    assert.equal(formatEventCountdown(1_700_000_061_000, 1_700_000_000_000), "1m 01s");
    assert.equal(formatEventCountdown(1_700_000_000_000, 1_700_000_001_000), "0s");
  });

  it("shows Resolving while an overdue fleet waits on its arrival refresh", () => {
    const arrivesAt = 1_700_000_000_000;
    setResolvingFleetEvents([fleetEventResolveKey("back", arrivesAt, false)]);
    try {
      const html = eventsBannerHtml(
        view({
          fleets: [fleet({ id: "back", phase: "returning", arrivesAt })],
        }),
        arrivesAt + 1_000,
      );
      assert.match(html, /Resolving…/);
      assert.match(html, /data-event-resolving="1"/);
      assert.match(html, /data-testid="events-dropdown"/);
    } finally {
      setResolvingFleetEvents([]);
    }
  });

  it("assigns outgoing, returning, and hostile incoming presentation", () => {
    assert.equal(eventPresentation(fleet(), false).className, "event-outgoing");
    assert.equal(
      eventPresentation(fleet({ phase: "returning" }), false).className,
      "event-returning",
    );
    assert.equal(eventPresentation(fleet(), true).className, "event-hostile");
    assert.equal(eventPresentation(fleet(), true).label, "Hostile incoming");
    const pirate = fleet({
      id: "pirate-raid",
      ownerPlayerId: "npc_pirates",
      originPirateBaseId: "pir:1:2:3",
      targetPlayerId: "p1",
      phase: "outbound",
      mission: "raid",
    });
    assert.equal(eventPresentation(pirate, true).label, "Hostile incoming");
    const html = eventsBannerHtml(
      view({
        hostileInbound: [pirate],
      }),
      1_700_000_000_000,
    );
    assert.match(html, /Hostile incoming/);
    assert.match(html, /event-hostile/);
    assert.doesNotMatch(html, /data-testid="recall-fleet"/);
  });

  it("groups outbound, returning, and hostile with a progress line and local arrival clock", () => {
    assert.equal(fleetEventGroup(fleet(), false), "outbound");
    assert.equal(fleetEventGroup(fleet({ phase: "returning" }), false), "returning");
    assert.equal(fleetEventGroup(fleet(), true), "hostile");
    assert.equal(eventPresentation(fleet(), false).label, "Outbound");
    const now = 1_700_000_030_000;
    const html = eventsBannerHtml(
      view({
        fleets: [
          fleet({ id: "out", arrivesAt: now + 60_000 }),
          fleet({
            id: "exp",
            mission: "expedition",
            phase: "outbound",
            arrivesAt: now + 120_000,
          }),
          fleet({ id: "back", phase: "returning", arrivesAt: now + 30_000 }),
        ],
        hostileInbound: [
          fleet({ id: "hit", ownerPlayerId: "p2", arrivesAt: now + 90_000 }),
        ],
      }),
      now,
    );
    assert.match(html, /data-testid="events-group-counts"/);
    assert.match(html, /data-testid="events-group-outbound"/);
    assert.match(html, /data-testid="events-group-returning"/);
    assert.match(html, /data-testid="events-group-hostile"/);
    assert.match(html, /Outbound 2/);
    assert.match(html, /Returning 1/);
    assert.match(html, /Hostile 1/);
    assert.match(html, /data-testid="events-group-outbound-list"/);
    assert.match(html, /data-testid="events-group-hostile-list"/);
    assert.match(html, /event-trail-outbound/);
    assert.match(html, /event-trail-returning/);
    assert.match(html, /event-trail-expedition/);
    assert.match(html, /event-trail-hostile/);
    assert.match(html, /data-testid="event-arrival-clock"/);
    assert.match(html, /datetime="/);
    assert.match(html, /role="progressbar"/);
    assert.match(html, /aria-valuemin="0"/);
    assert.match(html, /aria-valuemax="100"/);
    assert.match(html, /data-event-departed-at="/);
    const css = readFileSync(fileURLToPath(new URL("./styles-panels.css", import.meta.url)), "utf8");
    assert.match(css, /\.event-trail-outbound[\s\S]*?#7ec8e3/);
    assert.match(css, /\.event-trail-returning[\s\S]*?#5cb88a/);
    assert.match(css, /\.event-trail-expedition[\s\S]*?#e0a45a/);
    assert.match(css, /\.event-trail-hostile[\s\S]*?#e15d5d/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.event-progress-fill[\s\S]*?transition:\s*none/);
  });

  it("renders own fleet route, arrival countdown, and a blank jump target", () => {
    const html = eventsBannerHtml(
      view({
        fleets: [
          fleet(),
          fleet({ id: "returning", phase: "returning" }),
          fleet({ id: "jump", mission: "jump", targetCoords: { galaxy: 1, system: 9, slot: 0 } }),
        ],
      }),
      1_700_000_000_000,
    );

    assert.match(html, /data-testid="events-banner"/);
    assert.match(html, /data-testid="events-dropdown"/);
    assert.match(html, /data-testid="events-dropdown-summary"/);
    assert.match(html, /data-testid="event-soonest"/);
    assert.match(html, /data-testid="events-dropdown-list"/);
    assert.match(html, /coord-link/);
    assert.match(html, /1:2:3/);
    assert.match(html, /1:4:8/);
    assert.match(html, /event-outgoing/);
    assert.match(html, /event-returning/);
    assert.match(html, /Raid/);
    assert.match(html, /data-event-countdown/);
    assert.match(html, /Jump/);
    assert.doesNotMatch(html, /1:9:0/);
    const recalls = html.match(/data-testid="recall-fleet"/g) ?? [];
    assert.equal(recalls.length, 2);
    assert.match(html, /data-recall-fleet="f1"/);
    assert.match(html, /data-recall-fleet="jump"/);
    assert.doesNotMatch(html, /data-recall-fleet="returning"/);
  });

  it("shows Resolving at 0s when the arrival refresh is already armed", () => {
    const arrivesAt = 1_700_000_001_000;
    const countdown = { textContent: "", dataset: {} as Record<string, string> };
    const fleetRow = {
      dataset: { eventId: "f1", eventArrivesAt: String(arrivesAt) },
      querySelector: () => countdown,
    };
    let tick: (() => void) | undefined;
    const originalWindow = globalThis.window;
    const originalDocument = globalThis.document;
    const originalNow = Date.now;
    setResolvingFleetEvents([fleetEventResolveKey("f1", arrivesAt, false)]);
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        setInterval: (callback: () => void) => {
          tick = callback;
          return 9;
        },
        clearInterval: () => {},
      },
    });
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { querySelectorAll: () => [fleetRow] },
    });
    Date.now = () => arrivesAt - 1_000;
    try {
      const early = eventsBannerHtml(
        view({ fleets: [fleet({ id: "f1", arrivesAt })] }),
        arrivesAt - 1_000,
      );
      assert.doesNotMatch(early, /Resolving…/);
      stopEventsCountdown();
      startEventsCountdown(view({ fleets: [fleet({ id: "f1", arrivesAt })] }), () => {});
      assert.ok(tick);
      tick();
      assert.notEqual(countdown.textContent, "Resolving…");
      Date.now = () => arrivesAt;
      tick();
      assert.equal(countdown.textContent, "Resolving…");
      assert.equal(countdown.dataset.eventResolving, "1");
    } finally {
      stopEventsCountdown();
      setResolvingFleetEvents([]);
      Date.now = originalNow;
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: originalWindow,
      });
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: originalDocument,
      });
    }
  });

  it("refetches once when a fleet arrives, despite repeated timer ticks", () => {
    const countdown = { textContent: "" };
    const fleetRow = {
      dataset: { eventId: "f1", eventArrivesAt: "1700000001000" },
      querySelector: () => countdown,
    };
    let tick: (() => void) | undefined;
    let refreshes = 0;
    const originalWindow = globalThis.window;
    const originalDocument = globalThis.document;
    const originalNow = Date.now;

    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        setInterval: (callback: () => void) => {
          tick = callback;
          return 7;
        },
        clearInterval: () => {},
      },
    });
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { querySelectorAll: () => [fleetRow] },
    });
    Date.now = () => 1_700_000_000_000;

    try {
      startEventsCountdown(view({ fleets: [fleet()] }), () => {
        refreshes += 1;
      });
      assert.ok(tick);
      tick();
      Date.now = () => 1_700_000_001_000;
      tick();
      tick();
      assert.equal(countdown.textContent, "0s");
      assert.equal(refreshes, 1);
    } finally {
      Date.now = originalNow;
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: originalWindow,
      });
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: originalDocument,
      });
    }
  });

  it("refetches only once when a new owned fleet is observed", () => {
    const initial = view();
    const refresh = { calls: 0 };
    const notify = () => {
      refresh.calls += 1;
    };

    watchFleetLaunches(initial, notify);
    const launched = view({ fleets: [fleet()] });
    watchFleetLaunches(launched, notify);
    watchFleetLaunches(launched, notify);

    assert.equal(refresh.calls, 1);
  });
});

describe("rivals and galaxy news", () => {
  const at = Date.parse("2026-06-15T18:30:00Z");

  it("renders revenge, the tally, and spy and attack prefill links", () => {
    const html = rivalsLedgerHtml(
      view({
        rivals: [
          {
            playerId: "p2",
            name: "Bravo <script>",
            wins: 2,
            losses: 1,
            lootTaken: { metal: 1500, crystal: 20, deuterium: 0 },
            lootLost: { metal: 0, crystal: 4, deuterium: 1 },
            lastAt: at,
            lastCoords: { galaxy: 3, system: 9, slot: 2 },
            theyAttackedLast: true,
          },
        ],
      }),
    );
    assert.match(html, /data-testid="rivals-ledger"/);
    assert.match(html, /data-testid="rival-row-p2"/);
    assert.match(html, /data-testid="rival-revenge-p2"/);
    assert.match(html, /Revenge/);
    assert.match(html, /data-testid="rival-tally-p2"/);
    assert.match(html, /2 wins · 1 loss/);
    assert.match(html, /3:9:2/);
    assert.match(html, new RegExp(formatGalaxyNewsStamp(at).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(html, /data-testid="rival-spy-p2"[^>]*data-rival-mission="espionage"/);
    assert.match(html, /data-rival-coords="3:9:2"/);
    assert.match(html, /data-testid="rival-attack-p2"[^>]*data-rival-mission="raid"/);
    assert.match(html, /Bravo &lt;script&gt;/);
    assert.doesNotMatch(html, /<script>/);
    const busy = rivalsLedgerHtml(
      view({
        rivals: [
          {
            playerId: "p2",
            name: "Bravo",
            wins: 0,
            losses: 1,
            lootTaken: { metal: 0, crystal: 0, deuterium: 0 },
            lootLost: { metal: 0, crystal: 0, deuterium: 0 },
            lastAt: at,
            lastCoords: { galaxy: 3, system: 9, slot: 2 },
            theyAttackedLast: true,
          },
        ],
      }),
      true,
    );
    assert.match(busy, /data-testid="rival-spy-p2"[^>]*disabled/);
    assert.match(busy, /data-testid="rival-attack-p2"[^>]*disabled/);
  });

  it("shows galaxy news on galaxy and messages, collapsed, and hides it on overview", () => {
    const entry = {
      id: "news-1",
      at,
      category: "moon" as const,
      headline: "A moon formed from battle debris",
    };
    const battle = {
      id: "news-2",
      at: at - 60_000,
      category: "battle" as const,
      headline: "Major battle: Alpha defeated Beta",
    };
    const withNews = view({ galaxyNews: [entry, battle] });
    const overview = eventsBannerHtml(withNews, at, "overview");
    assert.doesNotMatch(overview, /data-testid="galaxy-news"/);
    const galaxy = eventsBannerHtml(withNews, at, "galaxy");
    assert.match(galaxy, /data-testid="galaxy-news"/);
    assert.match(galaxy, /data-testid="galaxy-news-badge"/);
    assert.match(galaxy, /Moon/);
    assert.match(galaxy, /Battle/);
    assert.match(galaxy, /A moon formed from battle debris/);
    assert.match(galaxy, /<details class="galaxy-news-details">/);
    assert.doesNotMatch(galaxy, /<details[^>]*\sopen/);
    assert.match(galaxy, new RegExp(formatGalaxyNewsStamp(at).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    const messages = eventsBannerHtml(withNews, at, "messages");
    assert.match(messages, /data-testid="galaxy-news"/);
    assert.equal(galaxyNewsFeedHtml(view()), "");
    const feed = galaxyNewsFeedHtml(withNews);
    assert.match(feed, /class="galaxy-news"/);
    assert.match(feed, /overflow-wrap|galaxy-news-headline/);
    assert.match(feed, /Galaxy news \(2\)/);
  });
});

describe("pirate boss banner collapse", () => {
  it("defaults to collapsed with aria-expanded false", () => {
    setBossBannerExpanded(false);
    const html = pirateBossEventCard(view({
      pirateBoss: {
        id: "boss-1",
        coords: { galaxy: 1, system: 1, slot: 1 },
        shipsLeft: 5,
        hpPct: 100,
        activeUntil: null,
        nextSpawnAt: 1_700_000_000_000 + 6 * 86_400_000,
        myDamage: 0,
        myRank: null,
        totalDamage: 0,
        myTier: null,
        flavorTitle: null,
        projectedSpawnAt: null,
        top: [],
      },
    }));
    assert.match(html, /aria-expanded="false"/);
    assert.match(html, /data-testid="pirate-boss-toggle"/);
    assert.match(html, /▾/);
    assert.match(html, /hidden/);
    assert.equal(isBossBannerExpanded(), false);
  });

  it("expands and keeps the choice across re-render", () => {
    setBossBannerExpanded(true);
    const html = pirateBossEventCard(view({
      pirateBoss: {
        id: "boss-1",
        coords: { galaxy: 1, system: 1, slot: 1 },
        shipsLeft: 5,
        hpPct: 80,
        activeUntil: 1_700_000_000_000 + 3600_000,
        nextSpawnAt: null,
        myDamage: 100,
        myRank: 2,
        totalDamage: 500,
        myTier: null,
        flavorTitle: null,
        projectedSpawnAt: null,
        top: [],
      },
    }));
    assert.match(html, /aria-expanded="true"/);
    assert.match(html, /is-expanded/);
    assert.doesNotMatch(html, /hidden/);
    assert.match(html, /80% hull/);
    assert.match(html, /data-testid="pirate-boss-event-me"/);
    // Re-render keeps it
    const again = pirateBossEventCard(view({
      pirateBoss: {
        id: "boss-1",
        coords: { galaxy: 1, system: 1, slot: 1 },
        shipsLeft: 5,
        hpPct: 80,
        activeUntil: 1_700_000_000_000 + 3600_000,
        nextSpawnAt: null,
        myDamage: 100,
        myRank: 2,
        totalDamage: 500,
        myTier: null,
        flavorTitle: null,
        projectedSpawnAt: null,
        top: [],
      },
    }));
    assert.match(again, /aria-expanded="true"/);
  });
});
