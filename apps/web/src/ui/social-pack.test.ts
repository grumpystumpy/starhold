import "../test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlayerView } from "@starhold/game";
import { commanderDossierHtml } from "./commander-dossier";
import { alliancesPageHtml } from "./render-alliances";
import { messagesPageHtml, setCommanderMail, setMessagesTab } from "./render-messages";
import { applyFriendsSnapshot, resetSocialClientForTests } from "./social-client";

function baseView(overrides: Partial<PlayerView> = {}): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: { id: "p1", name: "Alpha" } as PlayerView["player"],
    planet: { id: "pl1", coords: { galaxy: 1, system: 2, slot: 3 } } as PlayerView["planet"],
    alliance: null,
    allianceDirectory: [],
    highscores: [],
    ...overrides,
  } as PlayerView;
}

describe("social pack UI", () => {
  it("renders the friends tab with mail, spy, and transport", () => {
    resetSocialClientForTests();
    setMessagesTab("friends");
    const loading = messagesPageHtml(baseView());
    assert.match(loading, /data-testid="messages-tab-friends"/);
    assert.match(loading, /data-testid="friends-loading"/);

    applyFriendsSnapshot({
      friends: [
        {
          playerId: "p2",
          name: "Bea <tag>",
          allianceTag: "SOL",
          coords: { galaxy: 1, system: 4, slot: 8 },
          lastActiveAt: null,
          activity: "inactive",
        },
      ],
      incoming: [{ playerId: "p3", name: "Cara", at: 1 }],
      outgoing: [],
      blocked: [],
    });
    const html = messagesPageHtml(baseView());
    assert.match(html, /data-testid="friend-row-p2"/);
    assert.match(html, /Bea &lt;tag&gt;/);
    assert.match(html, /\[SOL\]/);
    assert.match(html, /1:4:8/);
    assert.match(html, /data-testid="friend-activity-p2"/);
    assert.match(html, /Inactive \(i\)/);
    assert.match(html, /data-testid="friend-mail-p2"/);
    assert.match(html, /data-friend-spy="1:4:8"/);
    assert.match(html, /data-testid="friend-transport-p2"/);
    assert.match(html, /data-testid="friend-accept-p3"/);
    assert.doesNotMatch(html, /<tag>/);
    setMessagesTab("inbox");
    resetSocialClientForTests();
  });

  it("offers block on a mail row and friend actions on a dossier", () => {
    resetSocialClientForTests();
    setMessagesTab("mail");
    setCommanderMail([
      {
        id: "m1",
        fromPlayerId: "p9",
        fromName: "Dax",
        body: "hello",
        createdAt: 1,
      },
    ]);
    const mail = messagesPageHtml(baseView());
    assert.match(mail, /data-testid="commander-mail-block-m1"/);
    assert.match(mail, /data-block-commander="p9"/);
    assert.match(mail, />Block</);

    const dossier = commanderDossierHtml(
      baseView({
        player: { id: "p1", name: "Alpha" } as PlayerView["player"],
        highscores: [
          {
            rank: 2,
            playerId: "p9",
            name: "Dax",
            points: 10,
            level: 1,
            planetCount: 1,
            coords: { galaxy: 1, system: 1, slot: 1 },
            planetName: "Home",
          },
        ],
      }),
      "p9",
    );
    assert.match(dossier, /data-testid="commander-dossier-friends"/);
    assert.match(dossier, /data-testid="commander-dossier-add-friend"/);
    assert.match(dossier, /data-testid="commander-dossier-block"/);
    assert.match(dossier, /Block mail/);
    setMessagesTab("inbox");
    resetSocialClientForTests();
  });

  it("pins notices at the top and shows a cosmetic title beside the name", () => {
    const view = baseView({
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
            playerId: "p2",
            name: "Bea",
            role: "member",
            joinedAt: 1,
            pointsHint: 10,
            title: "War Captain",
          },
        ],
        pendingInvites: [],
        memberCount: 1,
        maxMembers: 16,
        chat: [],
        intel: [],
        markers: [],
        allianceClass: null,
      },
    });
    const html = alliancesPageHtml(view, false, {
      directory: [
        {
          id: "ally_1",
          name: "Solar Guard",
          tag: "SOL",
          joinMode: "open",
          memberCount: 1,
          maxMembers: 16,
          recruitmentBlurb: "",
          recruiting: false,
          applicationNote: "",
          notices: [
            {
              id: "n1",
              body: "Hold the <lane>",
              authorPlayerId: "p1",
              authorName: "Alpha",
              createdAt: 1,
              updatedAt: 1,
            },
          ],
        },
      ],
    });
    const boardAt = html.indexOf('data-testid="alliance-notice-board"');
    const rosterAt = html.indexOf('data-testid="alliance-roster"');
    assert.ok(boardAt >= 0 && rosterAt > boardAt);
    assert.doesNotMatch(html, /data-testid="alliance-chat"/);
    assert.match(html, /data-testid="alliance-notice-n1"/);
    assert.match(html, /Hold the &lt;lane&gt;/);
    assert.match(html, /data-testid="alliance-notice-pin"/);
    assert.match(html, /data-testid="alliance-title-p2"/);
    assert.match(html, /War Captain/);
    assert.match(html, /data-testid="alliance-title-save-p2"/);
    assert.match(html, /Member/);
    assert.doesNotMatch(html, /<lane>/);
  });
});
