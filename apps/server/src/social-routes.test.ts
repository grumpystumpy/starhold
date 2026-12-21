import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import { resetMemoryUniverse, memoryUniverseForTests } from "./store.js";

describe("social routes", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    delete process.env.VERCEL;
    delete process.env.SESSION_SECRET;
  });

  async function signupAndJoin(email: string, name: string) {
    const app = createApp();
    const signup = await app.request("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "hunter2xx" }),
    });
    assert.equal(signup.status, 200);
    const cookie = (signup.headers.get("set-cookie") ?? "").split(";")[0]!;
    const join = await app.request("/api/auth/join", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ name }),
    });
    assert.equal(join.status, 200);
    const view = (await join.json()) as { player: { id: string; name: string } };
    return { app, cookie, view };
  }

  it("runs the friend request lifecycle and keeps it off the state poll", async () => {
    const alpha = await signupAndJoin("friends-a@example.com", "Ada");
    const bravo = await signupAndJoin("friends-b@example.com", "Bea");
    const anon = await alpha.app.request("/api/friends");
    assert.equal(anon.status, 401);

    const asked = await alpha.app.request("/api/friends/request", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: alpha.cookie },
      body: JSON.stringify({ name: "Bea" }),
    });
    assert.equal(asked.status, 200);
    const askedBody = (await asked.json()) as { outgoing: Array<{ playerId: string }> };
    assert.equal(askedBody.outgoing[0]?.playerId, bravo.view.player.id);

    const declined = await bravo.app.request("/api/friends/decline", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: bravo.cookie },
      body: JSON.stringify({ playerId: alpha.view.player.id }),
    });
    assert.equal(declined.status, 200);

    assert.equal(
      (
        await alpha.app.request("/api/friends/request", {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: alpha.cookie },
          body: JSON.stringify({ name: "Bea" }),
        })
      ).status,
      200,
    );
    const accepted = await bravo.app.request("/api/friends/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: bravo.cookie },
      body: JSON.stringify({ playerId: alpha.view.player.id }),
    });
    assert.equal(accepted.status, 200);
    const friends = (await accepted.json()) as {
      friends: Array<{ name: string; allianceTag: string | null; coords: { galaxy: number } | null; activity: string }>;
    };
    assert.equal(friends.friends[0]?.name, "Ada");
    assert.equal(friends.friends[0]?.activity, "unknown");
    assert.ok(friends.friends[0]?.coords);

    const state = await alpha.app.request(
      `/api/state?playerId=${encodeURIComponent(alpha.view.player.id)}`,
      { headers: { Cookie: alpha.cookie } },
    );
    assert.equal(state.status, 200);
    const stateText = await state.text();
    assert.equal(stateText.includes("friendRequests"), false);
    assert.equal(stateText.includes('"friends"'), false);

    const removed = await alpha.app.request("/api/friends/remove", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: alpha.cookie },
      body: JSON.stringify({ playerId: bravo.view.player.id }),
    });
    assert.equal(removed.status, 200);
    assert.equal(((await removed.json()) as { friends: unknown[] }).friends.length, 0);
  });

  it("blocks mail from a dossier id and reports the rejection", async () => {
    const alpha = await signupAndJoin("block-a@example.com", "Cara");
    const bravo = await signupAndJoin("block-b@example.com", "Dax");
    const blocked = await bravo.app.request("/api/blocks", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: bravo.cookie },
      body: JSON.stringify({ name: "Cara", blocked: true }),
    });
    assert.equal(blocked.status, 200);
    const sent = await alpha.app.request("/api/mail", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: alpha.cookie },
      body: JSON.stringify({ to: "Dax", body: "hello" }),
    });
    assert.equal(sent.status, 400);
    assert.equal((await sent.json()).error, "This commander is not accepting mail.");

    const unblocked = await bravo.app.request("/api/blocks", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: bravo.cookie },
      body: JSON.stringify({ playerId: alpha.view.player.id, blocked: false }),
    });
    assert.equal(unblocked.status, 200);
    const again = await alpha.app.request("/api/mail", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: alpha.cookie },
      body: JSON.stringify({ to: "Dax", body: "hello" }),
    });
    assert.equal(again.status, 200);
  });

  it("pins notices for leaders and officers and keeps titles cosmetic", async () => {
    const leader = await signupAndJoin("notice-leader@example.com", "Leader");
    const officer = await signupAndJoin("notice-officer@example.com", "Officer");
    const member = await signupAndJoin("notice-member@example.com", "Member");
    const created = await leader.app.request("/api/alliance/create", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: leader.cookie },
      body: JSON.stringify({
        playerId: leader.view.player.id,
        name: "Notice Board",
        tag: "ntc",
        joinMode: "open",
      }),
    });
    assert.equal(created.status, 200);
    const allianceId = ((await created.json()) as { alliance: { id: string } }).alliance.id;
    for (const player of [officer, member]) {
      const joined = await player.app.request("/api/alliance/join", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: player.cookie },
        body: JSON.stringify({ playerId: player.view.player.id, allianceId }),
      });
      assert.equal(joined.status, 200);
    }
    const promoted = await leader.app.request("/api/alliance/set-role", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: leader.cookie },
      body: JSON.stringify({
        playerId: leader.view.player.id,
        targetPlayerId: officer.view.player.id,
        role: "officer",
      }),
    });
    assert.equal(promoted.status, 200);

    const denied = await member.app.request("/api/alliance/notices", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: member.cookie },
      body: JSON.stringify({ playerId: member.view.player.id, body: "nope" }),
    });
    assert.equal(denied.status, 400);

    const pinned = await officer.app.request("/api/alliance/notices", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: officer.cookie },
      body: JSON.stringify({ playerId: officer.view.player.id, body: "Hold the lane" }),
    });
    assert.equal(pinned.status, 200);
    const list = await member.app.request(
      `/api/alliance/list?playerId=${encodeURIComponent(member.view.player.id)}`,
      { headers: { Cookie: member.cookie } },
    );
    assert.equal(list.status, 200);
    const rows = ((await list.json()) as {
      alliances: Array<{ id: string; notices?: Array<{ id: string; body: string }> }>;
    }).alliances;
    const mine = rows.find((row) => row.id === allianceId);
    assert.equal(mine?.notices?.[0]?.body, "Hold the lane");
    const noticeId = mine?.notices?.[0]?.id ?? "";
    const outsider = await signupAndJoin("notice-out@example.com", "Outsider");
    const hidden = await outsider.app.request(
      `/api/alliance/list?playerId=${encodeURIComponent(outsider.view.player.id)}`,
      { headers: { Cookie: outsider.cookie } },
    );
    const hiddenRows = ((await hidden.json()) as {
      alliances: Array<{ id: string; notices?: unknown }>;
    }).alliances;
    assert.equal(hiddenRows.find((row) => row.id === allianceId)?.notices, undefined);

    const edited = await leader.app.request("/api/alliance/notices/edit", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: leader.cookie },
      body: JSON.stringify({
        playerId: leader.view.player.id,
        noticeId,
        body: "Hold the gate",
      }),
    });
    assert.equal(edited.status, 200);
    const removed = await leader.app.request("/api/alliance/notices/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: leader.cookie },
      body: JSON.stringify({ playerId: leader.view.player.id, noticeId }),
    });
    assert.equal(removed.status, 200);

    const titled = await leader.app.request("/api/alliance/title", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: leader.cookie },
      body: JSON.stringify({
        playerId: leader.view.player.id,
        targetPlayerId: member.view.player.id,
        title: "  War   Captain ",
      }),
    });
    assert.equal(titled.status, 200);
    const titledBody = (await titled.json()) as {
      alliance: { members: Array<{ playerId: string; role: string; title?: string }> };
    };
    const row = titledBody.alliance.members.find((m) => m.playerId === member.view.player.id);
    assert.equal(row?.title, "War Captain");
    assert.equal(row?.role, "member");
    const officerDenied = await officer.app.request("/api/alliance/title", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: officer.cookie },
      body: JSON.stringify({
        playerId: officer.view.player.id,
        targetPlayerId: member.view.player.id,
        title: "Diplomat",
      }),
    });
    assert.equal(officerDenied.status, 400);
    const still = memoryUniverseForTests();
    const saved = Object.values(still?.alliances ?? {}).find((alliance) => alliance.id === allianceId);
    assert.equal(saved?.members[member.view.player.id]?.role, "member");
    assert.equal(saved?.members[member.view.player.id]?.title, "War Captain");
  });
});
