import "../test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { PlayerView } from "@starhold/game";
import { alliancesPageHtml } from "./render-alliances";
import { pageHtml } from "./render-pages";
import { setHighscoreTab } from "./render-pages";

function baseView(overrides: Partial<PlayerView> = {}): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: { id: "p1", name: "Alpha" } as PlayerView["player"],
    planet: { id: "pl1" } as PlayerView["planet"],
    alliance: null,
    allianceDirectory: [],
    ...overrides,
  } as PlayerView;
}

describe("alliances panel", () => {
  it("renders create form when unaffiliated", () => {
    const html = alliancesPageHtml(baseView(), false);
    assert.match(html, /data-testid="alliances-panel"/);
    assert.match(html, /data-testid="alliance-create-form"/);
    assert.match(html, /data-testid="alliance-directory-empty"/);
  });

  it("renders roster when in alliance", () => {
    const html = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_1",
          name: "Solar Guard",
          tag: "SOL",
          joinMode: "open",
          createdAt: 1,
          founderPlayerId: "p1",
          myRole: "founder",
          members: [
            {
              playerId: "p1",
              name: "Alpha",
              role: "founder",
              joinedAt: 1,
              pointsHint: 100,
            },
          ],
          pendingInvites: [],
          memberCount: 1,
          maxMembers: 16,
          chat: [
            {
              id: "chat_1",
              playerId: "p1",
              displayName: "Alpha",
              body: "Hold the lane",
              createdAt: 1,
            },
          ],
          intel: [],
          markers: [],
        },
        allianceDirectory: [
          {
            id: "ally_1",
            name: "Solar Guard",
            tag: "SOL",
            joinMode: "open",
            memberCount: 1,
            maxMembers: 16,
          },
        ],
      }),
      false,
    );
    assert.match(html, /data-testid="alliance-tag-badge"/);
    assert.match(html, /\[SOL\]/);
    assert.match(html, /data-testid="alliance-tabs"/);
    assert.match(html, /data-testid="alliance-tab-overview"/);
    assert.match(html, /data-testid="alliance-roster"/);
    assert.match(html, /data-testid="alliance-intel-empty"/);
    assert.match(html, /data-testid="alliance-markers-empty"/);
    assert.doesNotMatch(html, /data-testid="alliance-chat-form"/);
    assert.doesNotMatch(html, /data-testid="alliance-leave-btn"/);

    const settings = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_1",
          name: "Solar Guard",
          tag: "SOL",
          joinMode: "open",
          createdAt: 1,
          founderPlayerId: "p1",
          myRole: "founder",
          members: [
            {
              playerId: "p1",
              name: "Alpha",
              role: "founder",
              joinedAt: 1,
              pointsHint: 100,
            },
          ],
          pendingInvites: [],
          memberCount: 1,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
        },
      }),
      false,
      null,
      "settings",
    );
    assert.match(settings, /data-testid="alliance-leave-btn"/);
    assert.match(settings, /data-testid="alliance-disband-btn"/);

    const command = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_1",
          name: "Solar Guard",
          tag: "SOL",
          joinMode: "open",
          createdAt: 1,
          founderPlayerId: "p1",
          myRole: "founder",
          members: [],
          pendingInvites: [],
          memberCount: 1,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
        },
        allianceDirectory: [
          {
            id: "ally_1",
            name: "Solar Guard",
            tag: "SOL",
            joinMode: "open",
            memberCount: 1,
            maxMembers: 16,
          },
        ],
      }),
      false,
      null,
      "command",
    );
    assert.match(command, /data-testid="alliance-relations-empty"/);
    assert.match(command, /data-testid="alliance-diplomacy-none"/);
    assert.match(command, /data-testid="alliance-class-select"/);
    assert.match(command, /data-testid="alliance-class-label"/);
    assert.match(command, /No alliance class/);
    assert.match(command, /data-testid="alliance-past-wars"/);
    assert.doesNotMatch(command, /data-testid="alliance-war-/);
    assert.doesNotMatch(command, /data-testid="alliance-war-aftermath"/);

    const research = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_1",
          name: "Solar Guard",
          tag: "SOL",
          joinMode: "open",
          createdAt: 1,
          founderPlayerId: "p1",
          myRole: "founder",
          members: [],
          pendingInvites: [],
          memberCount: 1,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
        },
      }),
      false,
      null,
      "research",
    );
    assert.match(research, /data-testid="alliance-treasury"/);
    assert.match(research, /data-testid="alliance-donate-form"/);
    assert.match(research, /data-testid="alliance-donations"/);
    assert.match(research, /data-testid="alliance-research"/);
    for (const id of [
      "allianceWeapons",
      "allianceShields",
      "allianceArmor",
      "allianceDrives",
      "allianceCargo",
      "allianceFuel",
    ]) {
      assert.match(research, new RegExp(`data-testid="alliance-research-${id}"`));
    }
    assert.match(research, /data-testid="alliance-research-buy-allianceWeapons"/);

    const messaging = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_1",
          name: "Solar Guard",
          tag: "SOL",
          joinMode: "open",
          createdAt: 1,
          founderPlayerId: "p1",
          myRole: "founder",
          members: [],
          pendingInvites: [],
          memberCount: 1,
          maxMembers: 16,
          chat: [
            {
              id: "chat_1",
              playerId: "p1",
              displayName: "Alpha",
              body: "Hold the lane",
              createdAt: 1,
            },
          ],
          intel: [],
          markers: [],
        },
      }),
      false,
      null,
      "messaging",
      "internal",
    );
    assert.match(messaging, /data-testid="alliance-chat-form"/);
    assert.match(messaging, /Hold the lane/);
  });

  it("renders war cards, aftermath, capital, and past wars", () => {
    const html = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_1",
          name: "Solar Guard",
          tag: "SOL",
          joinMode: "open",
          createdAt: 1,
          founderPlayerId: "p1",
          myRole: "founder",
          members: [
            {
              playerId: "p1",
              name: "Alpha",
              role: "founder",
              joinedAt: 1,
              pointsHint: 100,
            },
          ],
          pendingInvites: [],
          memberCount: 1,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
          relations: [],
          wars: [
            {
              warId: "war_test",
              endsAt: Date.UTC(2026, 10, 22),
              startedAt: 1,
              canSurrender: true,
              surrenderNote: "Surrendering loses the war for your whole side.",
              canJoinA: false,
              canJoinB: false,
              joinNapWarning: null,
              joinBlockedReason: null,
              pendingJoins: [],
              sideA: {
                leadAllianceId: "ally_1",
                leadTag: "SOL",
                alliances: [{ id: "ally_1", tag: "SOL", name: "Solar Guard" }],
                destroyed: 1_200_000,
                battles: 3,
                wins: 2,
                capital: {
                  tag: "SOL",
                  name: "Locked Keep",
                  coords: { galaxy: 1, system: 2, slot: 20 },
                },
                capitalLosses: 1,
                standing: "Leading",
              },
              sideB: {
                leadAllianceId: "ally_foe",
                leadTag: "BET",
                alliances: [{ id: "ally_foe", tag: "BET", name: "Beta Pact" }],
                destroyed: 800_000,
                battles: 3,
                wins: 1,
                capital: null,
                capitalLosses: 0,
                standing: "Trailing",
              },
            },
          ],
          warAftermath: {
            declareCooldownUntil: Date.UTC(2026, 10, 23),
            immuneUntil: null,
            researchPenaltyUntil: Date.UTC(2026, 10, 29),
            membershipLockUntil: Date.UTC(2026, 10, 27),
            truce: [{ allianceId: "ally_foe", tag: "BET", until: Date.UTC(2026, 10, 27) }],
          },
          warCapital: {
            planetId: "mini_1",
            lockedName: "Locked Keep",
            coords: { galaxy: 1, system: 2, slot: 20 },
            speedMult: 1.5,
            canDesignate: false,
            blockedReason: "The war capital cannot be changed during a war.",
            choices: [],
          },
          pastWars: [
            {
              warId: "war_old",
              enemyTags: ["BET"],
              startedAt: 1,
              endedAt: 2,
              sideDestroyed: 10,
              enemyDestroyed: 4,
              battles: 3,
              result: "win",
              reason: "time",
              capitalLosses: 0,
            },
          ],
        },
      }),
      false,
      null,
      "command",
    );
    assert.match(html, /data-testid="alliance-war-war_test"/);
    assert.match(html, /Leading/);
    assert.match(html, /Trailing/);
    assert.match(html, /Locked Keep/);
    assert.match(html, /data-war-surrender="war_test"/);
    assert.match(html, /data-testid="alliance-war-aftermath"/);
    assert.match(html, /Research -25% until 2026-11-29/);
    assert.match(html, /data-testid="alliance-war-capital"/);
    assert.match(html, /speed ×1.5/);
    assert.match(html, /data-testid="alliance-past-wars"/);
    assert.match(html, /win vs \[BET\]/);
  });

  it("shows NAP and war rows, and leader controls to offer, accept, or cancel", () => {
    const relation = {
      allianceId: "ally_foe",
      name: "Foes",
      tag: "FOE",
      kind: "nap" as const,
      status: "pending" as const,
      initiatedBy: "ally_foe",
      since: 1,
      canAccept: true,
      canCancel: true,
    };
    const directory = [
      {
        id: "ally_1",
        name: "Solar Guard",
        tag: "SOL",
        joinMode: "open" as const,
        memberCount: 1,
        maxMembers: 16,
      },
      {
        id: "ally_foe",
        name: "Foes",
        tag: "FOE",
        joinMode: "open" as const,
        memberCount: 2,
        maxMembers: 16,
      },
    ];
    const founder = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_1",
          name: "Solar Guard",
          tag: "SOL",
          joinMode: "open",
          createdAt: 1,
          founderPlayerId: "p1",
          myRole: "founder",
          members: [],
          pendingInvites: [],
          memberCount: 1,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
          allianceClass: null,
          relations: [relation],
        },
        allianceDirectory: directory,
      }),
      false,
      null,
      "command",
    );
    assert.match(founder, /data-testid="alliance-relations"/);
    assert.match(founder, /\[FOE\] Foes · NAP · pending/);
    assert.match(founder, /data-testid="alliance-diplomacy-accept-ally_foe"/);
    assert.match(founder, /data-testid="alliance-diplomacy-cancel-ally_foe"/);
    assert.match(founder, /data-testid="alliance-diplomacy-form"/);
    assert.match(founder, /data-testid="alliance-diplomacy-nap"/);
    assert.match(founder, /data-testid="alliance-diplomacy-war"/);
    assert.doesNotMatch(founder, /value="ally_1"/);

    const member = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_1",
          name: "Solar Guard",
          tag: "SOL",
          joinMode: "open",
          createdAt: 1,
          founderPlayerId: "p9",
          myRole: "member",
          members: [],
          pendingInvites: [],
          memberCount: 1,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
          allianceClass: null,
          relations: [{ ...relation, canAccept: false, canCancel: false, kind: "war", status: "active" }],
        },
        allianceDirectory: directory,
      }),
      false,
      null,
      "command",
    );
    assert.match(member, /\[FOE\] Foes · War/);
    assert.doesNotMatch(member, /data-testid="alliance-diplomacy-form"/);
    assert.doesNotMatch(member, /alliance-diplomacy-accept/);
    assert.doesNotMatch(member, /alliance-diplomacy-cancel/);
  });

  it("shows alliance class bonuses and hides the selector from members", () => {
    const alliance = {
      id: "ally_1",
      name: "Solar Guard",
      tag: "SOL",
      joinMode: "open" as const,
      createdAt: 1,
      founderPlayerId: "p9",
      myRole: "member" as const,
      members: [],
      pendingInvites: [],
      memberCount: 2,
      maxMembers: 16,
      chat: [],
      intel: [],
      markers: [],
      allianceClass: "destroyer" as const,
    };
    const html = alliancesPageHtml(baseView({ alliance }), false, null, "command");
    assert.match(html, /Class: Destroyer's/);
    assert.match(html, /fleet speed ×1\.05/);
    assert.match(html, /loot ×1\.10/);
    assert.doesNotMatch(html, /data-testid="alliance-class-select"/);
  });

  it("shows Request, Leader, and approve controls", () => {
    const open = alliancesPageHtml(
      baseView({
        allianceDirectory: [
          {
            id: "ally_r",
            name: "Request Gate",
            tag: "REQ",
            joinMode: "request",
            memberCount: 1,
            maxMembers: 16,
          },
        ],
      }),
      false,
    );
    assert.match(open, /data-testid="alliance-request-ally_r"/);
    assert.match(open, /value="request"/);

    const leader = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_r",
          name: "Request Gate",
          tag: "REQ",
          joinMode: "request",
          createdAt: 1,
          founderPlayerId: "p1",
          myRole: "founder",
          members: [
            {
              playerId: "p1",
              name: "Alpha",
              role: "founder",
              joinedAt: 1,
              pointsHint: 10,
            },
            {
              playerId: "p2",
              name: "Bravo",
              role: "officer",
              joinedAt: 2,
              pointsHint: 5,
            },
          ],
          pendingInvites: [],
          pendingRequests: [
            { playerId: "p3", name: "Cara", requestedAt: 3 },
          ],
          memberCount: 2,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
          allianceClass: null,
        },
      }),
      false,
    );
    assert.match(leader, /you are Leader/);
    assert.match(leader, /data-testid="alliance-demote-p2"/);
    const applications = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_r",
          name: "Request Gate",
          tag: "REQ",
          joinMode: "request",
          createdAt: 1,
          founderPlayerId: "p1",
          myRole: "founder",
          members: [],
          pendingInvites: [],
          pendingRequests: [
            { playerId: "p3", name: "Cara", requestedAt: 3 },
          ],
          memberCount: 2,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
          allianceClass: null,
        },
      }),
      false,
      null,
      "applications",
    );
    assert.match(applications, /data-testid="alliance-approve-p3"/);
    assert.match(applications, /data-testid="alliance-reject-p3"/);
    assert.match(applications, /data-testid="alliance-tab-applications-count"/);
    assert.match(leader, /Transfer Leader/);
    assert.doesNotMatch(leader, /Transfer Founder/);
  });

  it("renders the alliance highscore tab", () => {
    const view = baseView({
      highscores: [],
      allianceHighscores: [
        {
          rank: 1,
          allianceId: "ally_r",
          name: "Request Gate",
          tag: "REQ",
          memberCount: 2,
          points: 400,
          averagePoints: 200,
        },
      ],
      roster: [],
    });
    setHighscoreTab("alliances");
    try {
      const html = pageHtml("highscore", view, false, null);
      assert.match(html, /data-testid="highscore-tab-alliances"/);
      assert.match(html, /data-testid="alliance-highscores"/);
      assert.match(html, /\[REQ\] Request Gate/);
      assert.match(html, /2 members/);
    } finally {
      setHighscoreTab("players");
    }
    const players = pageHtml("highscore", view, false, null);
    assert.match(players, /data-testid="highscores-list"/);
    assert.doesNotMatch(players, /data-testid="alliance-highscore-1"/);
  });

  it("renders escaped recruiting text and hides edit controls from other roles", () => {
    const blurb = `<img src=x onerror=alert(1)>`;
    const note = `<script>alert("x")</script>`;
    const directory = [
      {
        id: "ally_r",
        name: `Request <Gate>`,
        tag: "REQ",
        joinMode: "request" as const,
        memberCount: 2,
        maxMembers: 16,
        recruitmentBlurb: blurb,
        recruiting: true,
        applicationNote: note,
      },
    ];
    const open = alliancesPageHtml(
      baseView({
        allianceDirectory: [
          {
            id: "ally_r",
            name: "Request Gate",
            tag: "REQ",
            joinMode: "request",
            memberCount: 2,
            maxMembers: 16,
          },
        ],
      }),
      false,
      { directory, requestAllianceId: "ally_r" },
    );
    assert.match(open, /data-testid="alliance-recruiting-ally_r"/);
    assert.match(open, /data-recruiting="1"/);
    assert.match(open, /Recruiting/);
    assert.match(open, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(open, /data-testid="alliance-request-confirm-ally_r"/);
    assert.match(open, /data-testid="alliance-application-note"/);
    assert.match(open, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
    assert.match(open, /Request &lt;Gate&gt;/);
    assert.doesNotMatch(open, /<img/);
    assert.doesNotMatch(open, /<script/);
    assert.doesNotMatch(open, /data-testid="alliance-recruiting-form"/);

    const leader = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_r",
          name: "Request Gate",
          tag: "REQ",
          joinMode: "request",
          createdAt: 1,
          founderPlayerId: "p1",
          myRole: "founder",
          members: [],
          pendingInvites: [],
          memberCount: 2,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
          allianceClass: null,
        },
      }),
      false,
      { directory },
      "settings",
    );
    assert.match(leader, /data-testid="alliance-recruiting-form"/);
    assert.match(leader, /data-testid="alliance-recruiting-save"/);
    assert.match(leader, /value="&lt;img src=x onerror=alert\(1\)&gt;"/);
    const leaderOverview = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_r",
          name: "Request Gate",
          tag: "REQ",
          joinMode: "request",
          createdAt: 1,
          founderPlayerId: "p1",
          myRole: "founder",
          members: [],
          pendingInvites: [],
          memberCount: 2,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
          allianceClass: null,
        },
      }),
      false,
      { directory },
      "overview",
    );
    assert.match(leaderOverview, /data-testid="alliance-recruitment-summary"/);
    assert.match(leaderOverview, /data-testid="alliance-recruiting-flag"/);
    assert.doesNotMatch(leader, /<img/);
    assert.doesNotMatch(leader, /<script/);

    const officer = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_r",
          name: "Request Gate",
          tag: "REQ",
          joinMode: "request",
          createdAt: 1,
          founderPlayerId: "p9",
          myRole: "officer",
          members: [],
          pendingInvites: [],
          memberCount: 2,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
          allianceClass: null,
        },
      }),
      false,
      { directory },
      "overview",
    );
    assert.match(officer, /data-testid="alliance-recruitment-summary"/);
    const officerSettings = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_r",
          name: "Request Gate",
          tag: "REQ",
          joinMode: "request",
          createdAt: 1,
          founderPlayerId: "p9",
          myRole: "officer",
          members: [],
          pendingInvites: [],
          memberCount: 2,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
          allianceClass: null,
        },
      }),
      false,
      { directory },
      "settings",
    );
    assert.match(officerSettings, /data-testid="alliance-settings-readonly"/);
    assert.match(officerSettings, /data-testid="alliance-leave-btn"/);
    assert.doesNotMatch(officer, /data-testid="alliance-recruiting-form"/);
    assert.doesNotMatch(officer, /data-testid="alliance-recruiting-save"/);
    assert.doesNotMatch(officer, /data-testid="alliance-recruitment-blurb-input"/);

    const member = alliancesPageHtml(
      baseView({
        alliance: {
          id: "ally_r",
          name: "Request Gate",
          tag: "REQ",
          joinMode: "request",
          createdAt: 1,
          founderPlayerId: "p9",
          myRole: "member",
          members: [],
          pendingInvites: [],
          memberCount: 2,
          maxMembers: 16,
          chat: [],
          intel: [],
          markers: [],
          allianceClass: null,
        },
      }),
      false,
      { directory },
      "settings",
    );
    assert.doesNotMatch(member, /data-testid="alliance-recruiting-form"/);
    assert.doesNotMatch(member, /alliance-recruiting-save/);
  });
});

function donateAllianceView(planets: PlayerView["ownedPlanets"]): PlayerView {
  return baseView({
    alliance: {
      id: "ally_1",
      name: "Solar Guard",
      tag: "SOL",
      joinMode: "open",
      createdAt: 1,
      founderPlayerId: "p1",
      myRole: "founder",
      members: [],
      pendingInvites: [],
      memberCount: 1,
      maxMembers: 16,
      chat: [],
      intel: [],
      markers: [],
    },
    ownedPlanets: planets,
  });
}

describe("B7-144 alliance donate Max buttons", () => {
  const home = {
    id: "home",
    name: "Home",
    isActive: true,
    resources: { metal: 12, crystal: 0, deuterium: 3 },
  } as PlayerView["ownedPlanets"][number];

  it("B7-144 renders a type=button Max beside each resource, disabled when busy or planetless", () => {
    const open = alliancesPageHtml(donateAllianceView([home]), false, null, "research");
    for (const resource of ["metal", "crystal", "deuterium"]) {
      assert.match(
        open,
        new RegExp(
          `${resource[0]!.toUpperCase()}${resource.slice(1)}\\s*<button type="button" class="alliance-donate-max" data-testid="alliance-donate-max-${resource}"`,
        ),
      );
      const tag =
        open.match(
          new RegExp(
            `<button type="button" class="alliance-donate-max" data-testid="alliance-donate-max-${resource}"[^>]*>`,
          ),
        )?.[0] ?? "";
      assert.equal(tag.includes("disabled"), false, resource);
    }
    assert.match(open, /data-testid="alliance-donate-metal"/);

    const busy = alliancesPageHtml(donateAllianceView([home]), true, null, "research");
    assert.match(busy, /data-testid="alliance-donate-max-metal" disabled/);
    const empty = alliancesPageHtml(donateAllianceView([]), false, null, "research");
    assert.match(empty, /data-testid="alliance-donate-max-deuterium" disabled/);
  });

  it("B7-144 keeps a 44px Max target and full width at phone size", () => {
    const css = readFileSync(
      fileURLToPath(new URL("./styles-panels.css", import.meta.url)),
      "utf8",
    );
    assert.match(css, /\.alliance-donate-max\s*\{[^}]*min-height:\s*44px/);
    const phone = css.slice(css.indexOf("@media (max-width: 420px)"));
    assert.match(phone, /\.alliance-donate-max\s*\{[^}]*width:\s*100%/);
  });

  it("B7-144 fills Max from the selected planet at press time", async () => {
    const handlerSource = readFileSync(
      fileURLToPath(new URL("../main-handlers-click.ts", import.meta.url)),
      "utf8",
    );
    assert.match(
      handlerSource,
      /data-testid\^='alliance-donate-max-'[\s\S]*pressAllianceDonateMax\(resource\)/,
    );
    const { session, root } = await import("../session");
    const { pressAllianceDonateMax } = await import("../main-handlers-click");
    const inputs: Record<string, { value: string; disabled: boolean }> = {
      "alliance-donate-metal": { value: "0", disabled: false },
      "alliance-donate-crystal": { value: "0", disabled: false },
      "alliance-donate-deuterium": { value: "0", disabled: false },
    };
    const select = { value: "home", disabled: false };
    const form = {
      querySelector(sel: string) {
        if (sel.includes("alliance-donate-planet")) return select;
        const name = /name="([^"]+)"/.exec(sel)?.[1];
        return name ? (inputs[name] ?? null) : null;
      },
    };
    const host = root as unknown as {
      querySelector: (sel: string) => unknown;
    };
    const previous = host.querySelector;
    host.querySelector = (sel: string) =>
      sel === "#alliance-donate-form" ? form : previous(sel);
    session.busy = false;
    session.view = {
      ownedPlanets: [
        { id: "home", resources: { metal: 10.9, crystal: 4, deuterium: 1 } },
        { id: "colony", resources: { metal: 80.2, crystal: 1, deuterium: 2 } },
      ],
    } as PlayerView;
    pressAllianceDonateMax("metal");
    assert.equal(inputs["alliance-donate-metal"]!.value, "10");
    select.value = "colony";
    pressAllianceDonateMax("metal");
    assert.equal(inputs["alliance-donate-metal"]!.value, "80");
    const colony = session.view.ownedPlanets[1]!;
    colony.resources.metal = 15.7;
    pressAllianceDonateMax("metal");
    assert.equal(inputs["alliance-donate-metal"]!.value, "15");
    colony.resources.deuterium = -3.2;
    pressAllianceDonateMax("deuterium");
    assert.equal(inputs["alliance-donate-deuterium"]!.value, "0");
    session.busy = true;
    pressAllianceDonateMax("crystal");
    assert.equal(inputs["alliance-donate-crystal"]!.value, "0");
    host.querySelector = previous;
    session.view = null;
    session.busy = false;
  });
});

describe("alliance sub-tabs", () => {
  function memberView(role: "founder" | "officer" | "member" = "founder"): PlayerView {
    return baseView({
      alliance: {
        id: "ally_1",
        name: "Solar Guard",
        tag: "SOL",
        joinMode: "request",
        createdAt: 1,
        founderPlayerId: "p1",
        myRole: role,
        members: [
          {
            playerId: "p1",
            name: "Alpha",
            role,
            joinedAt: 1,
            pointsHint: 100,
          },
        ],
        pendingInvites: [],
        pendingRequests: [{ playerId: "p3", name: "Cara", requestedAt: 3 }],
        memberCount: 1,
        maxMembers: 16,
        chat: [
          {
            id: "chat_1",
            playerId: "p1",
            displayName: "Alpha",
            body: "Hold <lane>",
            createdAt: 1,
          },
        ],
        intel: [],
        markers: [],
      },
      allianceDirectory: [
        {
          id: "ally_1",
          name: "Solar Guard",
          tag: "SOL",
          joinMode: "request",
          memberCount: 1,
          maxMembers: 16,
        },
        {
          id: "ally_foe",
          name: "Foes",
          tag: "FOE",
          joinMode: "open",
          memberCount: 2,
          maxMembers: 16,
        },
      ],
    });
  }

  it("puts each section on its tab and keeps non-members untabbed", () => {
    const overview = alliancesPageHtml(memberView(), false, null, "overview");
    assert.match(overview, /role="tablist"/);
    assert.match(overview, /data-testid="alliance-panel-overview"/);
    assert.match(overview, /data-testid="alliance-roster"/);
    assert.doesNotMatch(overview, /data-testid="alliance-research"/);
    assert.doesNotMatch(overview, /data-testid="alliance-chat"/);

    const applications = alliancesPageHtml(memberView(), false, null, "applications");
    assert.match(applications, /data-testid="alliance-panel-applications"/);
    assert.match(applications, /data-testid="alliance-approve-p3"/);
    assert.match(applications, /data-testid="alliance-tab-applications-count"/);
    assert.match(applications, />1</);

    const research = alliancesPageHtml(memberView(), false, null, "research");
    assert.match(research, /data-testid="alliance-panel-research"/);
    assert.match(research, /data-testid="alliance-research"/);
    assert.match(research, /data-testid="alliance-treasury"/);

    const command = alliancesPageHtml(memberView(), false, null, "command");
    assert.match(command, /Class · War · Goals/);
    assert.match(command, /data-testid="alliance-class"/);
    assert.match(command, /data-testid="alliance-past-wars"/);

    const messaging = alliancesPageHtml(memberView(), false, null, "messaging", "internal");
    assert.match(messaging, /data-testid="alliance-chat"/);
    assert.match(messaging, /Hold &lt;lane&gt;/);
    assert.doesNotMatch(messaging, /Hold <lane>/);

    const settings = alliancesPageHtml(memberView(), false, null, "settings");
    assert.match(settings, /data-testid="alliance-join-mode-select"/);
    assert.match(settings, /data-testid="alliance-leave-btn"/);

    const open = alliancesPageHtml(baseView(), false);
    assert.doesNotMatch(open, /data-testid="alliance-tabs"/);
    assert.match(open, /data-testid="alliance-create-form"/);
  });

  it("hides the pending badge from members and keeps External read-only for them", () => {
    const memberApps = alliancesPageHtml(memberView("member"), false, null, "applications");
    assert.doesNotMatch(memberApps, /alliance-tab-applications-count/);
    assert.doesNotMatch(memberApps, /alliance-approve-p3/);

    const memberMail = alliancesPageHtml(memberView("member"), false, null, "messaging", "external");
    assert.match(memberMail, /data-testid="alliance-mail-readonly"/);
    assert.doesNotMatch(memberMail, /data-testid="alliance-mail-form"/);

    const officerMail = alliancesPageHtml(memberView("officer"), false, null, "messaging", "external");
    assert.match(officerMail, /data-testid="alliance-mail-form"/);
    assert.match(officerMail, /data-testid="alliance-mail-to"/);
    assert.match(officerMail, /value="FOE"/);

    const fresher = alliancesPageHtml(
      memberView("officer"),
      false,
      {
        directory: [
          {
            id: "ally_1",
            name: "Solar Guard",
            tag: "SOL",
            joinMode: "request",
            memberCount: 1,
            maxMembers: 16,
            recruitmentBlurb: "",
            recruiting: false,
            applicationNote: "",
          },
          {
            id: "ally_new",
            name: "New Pact",
            tag: "NEW",
            joinMode: "open",
            memberCount: 1,
            maxMembers: 16,
            recruitmentBlurb: "",
            recruiting: true,
            applicationNote: "",
          },
        ],
      },
      "messaging",
      "external",
    );
    assert.match(fresher, /value="NEW"/);
    assert.doesNotMatch(fresher, /value="FOE"/);
  });
});
