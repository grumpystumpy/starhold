import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import { memoryUniverseForTests, resetMemoryUniverse } from "./store.js";

describe("alliance request routes", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    delete process.env.VERCEL;
    delete process.env.SESSION_SECRET;
  });

  async function join(name: string): Promise<string> {
    const app = createApp();
    const res = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { player: { id: string } };
    return body.player.id;
  }

  it("creates a request-mode alliance and approves, rejects, and cancels", async () => {
    const app = createApp();
    const bad = await app.request("/api/alliance/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: "missing",
        name: "Nope",
        tag: "NO",
        joinMode: "closed",
      }),
    });
    assert.equal(bad.status, 400);

    const leader = await join("RouteLead");
    const recruit = await join("RouteRecruit");
    const other = await join("RouteOther");
    const created = await app.request("/api/alliance/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: leader,
        name: "Route Gate",
        tag: "rg",
        joinMode: "request",
      }),
    });
    assert.equal(created.status, 200);
    const createdBody = (await created.json()) as {
      alliance: { id: string; joinMode: string; tag: string } | null;
    };
    assert.equal(createdBody.alliance?.joinMode, "request");
    assert.equal(createdBody.alliance?.tag, "RG");
    const allianceId = createdBody.alliance!.id;

    const requested = await app.request("/api/alliance/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: recruit, allianceId }),
    });
    assert.equal(requested.status, 200);
    const requestedBody = (await requested.json()) as {
      alliance: { id: string } | null;
      pendingAllianceRequest?: { allianceId: string } | null;
    };
    assert.equal(requestedBody.alliance, null);
    assert.equal(requestedBody.pendingAllianceRequest?.allianceId, allianceId);

    const duplicate = await app.request("/api/alliance/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: recruit, allianceId }),
    });
    assert.equal(duplicate.status, 200);

    const missing = await app.request("/api/alliance/request/approve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: leader }),
    });
    assert.equal(missing.status, 400);

    const approved = await app.request("/api/alliance/request/approve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: leader, targetPlayerId: recruit }),
    });
    assert.equal(approved.status, 200);
    const approvedBody = (await approved.json()) as {
      alliance: { members: Array<{ playerId: string }> } | null;
    };
    assert.ok(approvedBody.alliance?.members.some((m) => m.playerId === recruit));

    const asked = await app.request("/api/alliance/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: other, allianceId }),
    });
    assert.equal(asked.status, 200);
    const rejected = await app.request("/api/alliance/request/reject", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: leader, targetPlayerId: other }),
    });
    assert.equal(rejected.status, 200);
    const again = await app.request("/api/alliance/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: other, allianceId }),
    });
    assert.equal(again.status, 200);
    const cancelled = await app.request("/api/alliance/request/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: other }),
    });
    assert.equal(cancelled.status, 200);
    const cancelledBody = (await cancelled.json()) as {
      pendingAllianceRequest?: { allianceId: string } | null;
    };
    assert.equal(cancelledBody.pendingAllianceRequest ?? null, null);
  });

  it("offers a NAP, accepts it, declares a one-sided war, and clears relations on disband", async () => {
    const app = createApp();
    const missing = await app.request("/api/alliance/diplomacy/nap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: "missing" }),
    });
    assert.equal(missing.status, 400);

    const alpha = await join("DipAlpha");
    const beta = await join("DipBeta");
    const recruit = await join("DipRecruit");
    const createdA = await app.request("/api/alliance/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: alpha, name: "Alpha Pact", tag: "alp" }),
    });
    const createdB = await app.request("/api/alliance/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: beta, name: "Beta Pact", tag: "bet" }),
    });
    assert.equal(createdA.status, 200);
    assert.equal(createdB.status, 200);
    const alphaId = ((await createdA.json()) as { alliance: { id: string } }).alliance.id;
    const betaId = ((await createdB.json()) as { alliance: { id: string } }).alliance.id;
    assert.equal(
      (await app.request("/api/alliance/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: recruit, allianceId: betaId }),
      })).status,
      200,
    );

    const offered = await app.request("/api/alliance/diplomacy/nap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: alpha, allianceId: betaId }),
    });
    assert.equal(offered.status, 200);
    const offeredBody = (await offered.json()) as {
      alliance: { relations: Array<{ kind: string; status: string; tag: string }> };
    };
    assert.equal(offeredBody.alliance.relations[0]?.kind, "nap");
    assert.equal(offeredBody.alliance.relations[0]?.status, "pending");
    assert.equal(offeredBody.alliance.relations[0]?.tag, "BET");

    const memberOffer = await app.request("/api/alliance/diplomacy/nap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: recruit, allianceId: alphaId }),
    });
    assert.equal(memberOffer.status, 400);

    const selfAccept = await app.request("/api/alliance/diplomacy/nap/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: alpha, allianceId: betaId }),
    });
    assert.equal(selfAccept.status, 400);

    const accepted = await app.request("/api/alliance/diplomacy/nap/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: beta, allianceId: alphaId }),
    });
    assert.equal(accepted.status, 200);
    const acceptedBody = (await accepted.json()) as {
      alliance: { relations: Array<{ status: string; kind: string }> };
    };
    assert.equal(acceptedBody.alliance.relations[0]?.status, "active");
    assert.equal(acceptedBody.alliance.relations[0]?.kind, "nap");

    const blockedWar = await app.request("/api/alliance/diplomacy/war", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: alpha, allianceId: betaId }),
    });
    assert.equal(blockedWar.status, 400);

    assert.equal(
      (await app.request("/api/alliance/diplomacy/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: alpha, allianceId: betaId }),
      })).status,
      200,
    );
    const war = await app.request("/api/alliance/diplomacy/war", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: alpha, allianceId: betaId }),
    });
    assert.equal(war.status, 200);
    const targetCancel = await app.request("/api/alliance/diplomacy/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: beta, allianceId: alphaId }),
    });
    assert.equal(targetCancel.status, 400);
    const declarerCancel = await app.request("/api/alliance/diplomacy/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: alpha, allianceId: betaId }),
    });
    assert.equal(declarerCancel.status, 400);
    const warView = (await (
      await app.request(`/api/alliance?playerId=${alpha}`)
    ).json()) as { alliance: { wars?: { warId: string }[] } };
    const warId = warView.alliance.wars?.[0]?.warId ?? "";
    assert.ok(warId);
    const surrendered = await app.request("/api/alliance/war/surrender", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: alpha, warId }),
    });
    assert.equal(surrendered.status, 200);
    const afterSurrender = (await (
      await app.request(`/api/alliance?playerId=${beta}`)
    ).json()) as { alliance: { relations?: unknown[] } };
    assert.deepEqual(afterSurrender.alliance.relations ?? [], []);

    assert.equal(
      (await app.request("/api/alliance/diplomacy/nap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: alpha, allianceId: betaId }),
      })).status,
      200,
    );
    assert.equal(
      (await app.request("/api/alliance/diplomacy/nap/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: beta, allianceId: alphaId }),
      })).status,
      200,
    );
    const disbanded = await app.request("/api/alliance/disband", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: alpha }),
    });
    assert.equal(disbanded.status, 400);
    const fresh = await join("Unlocked");
    const freshAlliance = await app.request("/api/alliance/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: fresh, name: "Free Ring", tag: "free" }),
    });
    assert.equal(freshAlliance.status, 200);
    assert.equal(
      (await app.request("/api/alliance/disband", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: fresh }),
      })).status,
      200,
    );
  });

  it("lets only the Leader set recruiting and keeps it off /api/state", async () => {
    const app = createApp();
    const leader = await join("RecruitLead");
    const officer = await join("RecruitOfficer");
    const member = await join("RecruitMember");
    const created = await app.request("/api/alliance/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: leader,
        name: "Recruit Gate",
        tag: "rgat",
      }),
    });
    assert.equal(created.status, 200);
    const createdBody = (await created.json()) as { alliance: { id: string } };
    const allianceId = createdBody.alliance.id;
    assert.equal(
      (
        await app.request("/api/alliance/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ playerId: officer, allianceId }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await app.request("/api/alliance/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ playerId: member, allianceId }),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await app.request("/api/alliance/set-role", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            playerId: leader,
            targetPlayerId: officer,
            role: "officer",
          }),
        })
      ).status,
      200,
    );

    const payload = {
      recruitmentBlurb: "Come fly",
      recruiting: true,
      applicationNote: "Say hi",
    };
    const officerDenied = await app.request("/api/alliance/set-recruiting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: officer, ...payload }),
    });
    assert.equal(officerDenied.status, 400);
    const memberDenied = await app.request("/api/alliance/set-recruiting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: member, ...payload }),
    });
    assert.equal(memberDenied.status, 400);

    const saved = await app.request("/api/alliance/set-recruiting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: leader, ...payload }),
    });
    assert.equal(saved.status, 200);
    const state = await app.request(
      `/api/state?playerId=${encodeURIComponent(leader)}`,
    );
    assert.equal(state.status, 200);
    const stateBody = (await state.json()) as {
      alliance: Record<string, unknown> | null;
      allianceDirectory: Array<Record<string, unknown>>;
    };
    const row = stateBody.allianceDirectory.find((entry) => entry.id === allianceId);
    assert.ok(row);
    assert.equal("recruitmentBlurb" in row!, false);
    assert.equal("recruiting" in row!, false);
    assert.equal("applicationNote" in row!, false);
    assert.equal("recruitmentBlurb" in (stateBody.alliance ?? {}), false);
    assert.equal("applicationNote" in (stateBody.alliance ?? {}), false);

    const list = await app.request(
      `/api/alliance/list?playerId=${encodeURIComponent(leader)}`,
    );
    assert.equal(list.status, 200);
    const listed = (await list.json()) as {
      alliances: Array<{
        id: string;
        recruitmentBlurb: string;
        recruiting: boolean;
        applicationNote: string;
      }>;
    };
    const pageRow = listed.alliances.find((entry) => entry.id === allianceId);
    assert.equal(pageRow?.recruitmentBlurb, "Come fly");
    assert.equal(pageRow?.recruiting, true);
    assert.equal(pageRow?.applicationNote, "Say hi");
  });
});

describe("alliance treasury and research routes", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    delete process.env.VERCEL;
    delete process.env.SESSION_SECRET;
  });

  async function join(name: string): Promise<string> {
    const app = createApp();
    const res = await app.request("/api/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { player: { id: string }; planet: { id: string } };
    return body.player.id;
  }

  it("donates for a member and rejects a non-member and a short planet", async () => {
    const app = createApp();
    const leader = await join("VaultLead");
    const outsider = await join("VaultOut");
    const created = await app.request("/api/alliance/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: leader, name: "Vault Route", tag: "vlt" }),
    });
    assert.equal(created.status, 200);
    const createdBody = (await created.json()) as {
      planet: { id: string; resources: { metal: number } };
      alliance: { treasury: { metal: number } };
    };
    const universe = memoryUniverseForTests();
    assert.ok(universe);
    for (const alliance of Object.values(universe.alliances ?? {})) {
      for (const member of Object.values(alliance.members)) {
        member.joinedAt = Date.now() - 86_400_000 - 5_000;
      }
    }
    const planetId = createdBody.planet.id;
    const metal = createdBody.planet.resources.metal;
    const outsiderView = await (
      await app.request(`/api/alliance?playerId=${encodeURIComponent(outsider)}`)
    ).json() as { planet: { id: string } };

    const denied = await app.request("/api/alliance/donate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: outsider,
        planetId: outsiderView.planet.id,
        metal: 10,
        crystal: 0,
        deuterium: 0,
      }),
    });
    assert.equal(denied.status, 400);

    const short = await app.request("/api/alliance/donate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: leader,
        planetId,
        metal: Math.floor(metal) + 100,
        crystal: 0,
        deuterium: 0,
      }),
    });
    assert.equal(short.status, 400);
    const shortBody = (await short.json()) as { error?: string };
    assert.match(shortBody.error ?? "", /Not enough/);
    const afterShort = (await (
      await app.request(`/api/alliance?playerId=${encodeURIComponent(leader)}`)
    ).json()) as { alliance: { treasury: { metal: number } } };
    assert.equal(afterShort.alliance.treasury.metal, 0);

    const paid = await app.request("/api/alliance/donate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerId: leader,
        planetId,
        metal: 10,
        crystal: 0,
        deuterium: 0,
      }),
    });
    assert.equal(paid.status, 200);
    const paidBody = (await paid.json()) as {
      alliance: {
        treasury: { metal: number };
        donations: Array<{ metal: number }>;
      };
      planet: { resources: { metal: number } };
    };
    assert.equal(paidBody.alliance.treasury.metal, 10);
    assert.equal(paidBody.alliance.donations[0]?.metal, 10);
    assert.ok(paidBody.planet.resources.metal < metal + 1);
  });

  it("rejects member research buys and a treasury that cannot pay", async () => {
    const app = createApp();
    const leader = await join("LabLead");
    const member = await join("LabMem");
    const created = await app.request("/api/alliance/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: leader, name: "Lab Route", tag: "lbr" }),
    });
    const allianceId = ((await created.json()) as { alliance: { id: string } }).alliance.id;
    assert.equal(
      (await app.request("/api/alliance/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: member, allianceId }),
      })).status,
      200,
    );
    const memberBuy = await app.request("/api/alliance/research/buy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: member, researchId: "allianceWeapons" }),
    });
    assert.equal(memberBuy.status, 400);
    const unknown = await app.request("/api/alliance/research/buy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: leader, researchId: "notAResearch" }),
    });
    assert.equal(unknown.status, 400);
    const broke = await app.request("/api/alliance/research/buy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId: leader, researchId: "allianceWeapons" }),
    });
    assert.equal(broke.status, 400);
    const view = (await (
      await app.request(`/api/alliance?playerId=${encodeURIComponent(leader)}`)
    ).json()) as {
      alliance: { researchRows: Array<{ id: string; level: number; canBuy: boolean }> };
    };
    const weapons = view.alliance.researchRows.find((row) => row.id === "allianceWeapons");
    assert.equal(weapons?.level, 0);
    assert.equal(weapons?.canBuy, false);
  });
});

