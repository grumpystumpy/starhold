import "../test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { PlayerView } from "@starhold/game";
import { alliancesPageHtml } from "./render-alliances";
import { galaxyPanel } from "./render-fleets-panels";

const css = readFileSync(
  fileURLToPath(new URL("./styles-panels.css", import.meta.url)),
  "utf8",
);
const handlers = readFileSync(
  fileURLToPath(new URL("../main-handlers-click.ts", import.meta.url)),
  "utf8",
);

function allianceView(): PlayerView {
  const resetsAt = Date.UTC(2026, 9, 19, 0, 0, 0);
  return {
    now: Date.UTC(2026, 9, 14, 15, 0, 0),
    player: { id: "p1", name: "Alpha" },
    planet: { id: "pl1" },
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
          pointsHint: 10,
        },
        {
          playerId: "p2",
          name: "Bee",
          role: "member",
          joinedAt: 2,
          pointsHint: 4,
        },
      ],
      pendingInvites: [],
      memberCount: 2,
      maxMembers: 16,
      chat: [],
      intel: [],
      markers: [],
      weeklyChallenge: {
        weekKey: "2026-W42",
        kind: "pirateBases",
        title: "Destroy 10 pirate bases together",
        detail: "Only contributors can claim.",
        progress: 10,
        target: 10,
        resetsAt,
        contributions: [
          { playerId: "p1", name: "Alpha", amount: 7, member: true },
          { playerId: "p2", name: "Bee", amount: 3, member: true },
        ],
        myContribution: 7,
        complete: true,
        claimed: false,
        canClaim: true,
        reward: { starshards: 80, metal: 12000, crystal: 6000, deuterium: 2000 },
      },
    },
    allianceDirectory: [],
  } as PlayerView;
}

function galaxyView(): PlayerView {
  return {
    now: Date.UTC(2026, 9, 14, 15, 0, 0),
    player: { id: "p1", name: "Alpha", playerClass: { classId: null } },
    planet: { id: "pl1", coords: { galaxy: 1, system: 2, slot: 4 } },
    hasResolvedExpedition: true,
    galaxy: {
      galaxy: 1,
      system: 2,
      slots: [],
      minis: [],
      asteroids: [],
      pirateBase: null,
      alienBase: null,
    },
    bountyBoard: {
      dayKey: "2026-10-14",
      resetsAt: Date.UTC(2026, 9, 15),
      slots: [
        {
          slot: 0,
          kind: "pirate",
          baseId: "pir-1",
          name: "Red Wake",
          coords: { galaxy: 1, system: 3, slot: 6 },
          tier: 4,
          threat: "low",
          bonus: { starshards: 17, metal: 1500, crystal: 750, deuterium: 300 },
          status: "open",
          claimed: false,
          canClaim: false,
        },
        {
          slot: 1,
          kind: "alien",
          baseId: "aln-1",
          name: "Glass Choir",
          coords: { galaxy: 1, system: 4, slot: 2 },
          tier: 20,
          threat: "medium",
          bonus: { starshards: 70, metal: 30000, crystal: 15000, deuterium: 6000 },
          status: "cleared",
          claimed: false,
          canClaim: true,
        },
      ],
    },
  } as unknown as PlayerView;
}

describe("alliance challenge and bounty board UI", () => {
  it("renders the weekly challenge with progress, contributions, and a claim control", () => {
    const html = alliancesPageHtml(allianceView(), false, null, "command");
    assert.match(html, /data-testid="alliance-challenge"/);
    assert.match(html, /Destroy 10 pirate bases together/);
    assert.match(html, /data-testid="alliance-challenge-bar"/);
    assert.match(html, /data-testid="alliance-challenge-progress"/);
    assert.match(html, /data-testid="alliance-challenge-reset"[^>]*data-local-until="/);
    assert.match(html, /data-testid="alliance-challenge-contribution-p1"/);
    assert.match(html, /data-testid="alliance-challenge-contribution-p2"/);
    assert.match(
      html,
      /data-testid="alliance-challenge-claim"(?! disabled)/,
    );
    assert.match(html, /data-claim-alliance-challenge/);
    const busy = alliancesPageHtml(allianceView(), true, null, "command");
    assert.match(busy, /data-testid="alliance-challenge-claim"[^>]*disabled/);
  });

  it("renders bounty targets with threat, jump, attack, and claim on the galaxy page", () => {
    const html = galaxyPanel(galaxyView(), false);
    assert.match(html, /data-testid="bounty-board"/);
    assert.match(html, /data-testid="bounty-board-link"/);
    assert.match(html, /data-testid="bounty-reset"[^>]*data-local-until="/);
    assert.match(html, /data-testid="bounty-threat-0"[\s\S]{0,80}data-threat="low"|data-threat="low"[\s\S]{0,80}data-testid="bounty-threat-0"/);
    assert.match(html, /data-testid="bounty-threat-1"[\s\S]{0,80}data-threat="medium"|data-threat="medium"[\s\S]{0,80}data-testid="bounty-threat-1"/);
    assert.match(html, /data-testid="bounty-reward-0"/);
    assert.match(html, /data-bounty-jump="1:3"/);
    assert.match(html, /data-galaxy-attack-pirates="1:3:6"/);
    assert.doesNotMatch(
      html,
      /data-galaxy-attack-aliens=/,
      "a cleared bounty does not offer another attack",
    );
    assert.match(html, /data-testid="bounty-claim-0"[^>]*disabled/);
    assert.match(html, /data-testid="bounty-claim-1"(?! disabled)/);
    assert.match(html, /id="bounty-board"/);
    const index = html.indexOf('data-testid="galaxy-slots"') === -1
      ? html.indexOf('data-testid="galaxy-orbital-map"')
      : html.indexOf('data-testid="galaxy-slots"');
    const boardAt = html.indexOf('data-testid="bounty-board"');
    assert.ok(index > 0 && boardAt > index, "bounty board stays below the system map");
  });

  it("keeps 44px tap targets and a wrapping board in the panel CSS", () => {
    assert.match(css, /\.alliance-challenge button\.tap-44/);
    assert.match(css, /min-height:\s*44px/);
    assert.match(css, /\.bounty-board[\s\S]*max-width:\s*100%/);
    assert.match(css, /\.bounty-row[\s\S]*flex-wrap:\s*wrap/);
    assert.match(css, /\.bounty-actions[\s\S]*flex-wrap:\s*wrap/);
    assert.match(handlers, /data-claim-alliance-challenge/);
    assert.match(handlers, /data-claim-bounty/);
    assert.match(handlers, /data-bounty-jump/);
    assert.match(handlers, /doClaimAllianceChallenge/);
    assert.match(handlers, /doClaimBounty/);
  });
});
