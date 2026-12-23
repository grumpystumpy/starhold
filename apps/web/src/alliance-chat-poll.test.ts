import "./test-dom";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlayerView } from "@starhold/game";

const {
  ensureAllianceMessagingIfOpen,
  refreshAllianceChatIfOpen,
  refreshAllianceMailIfOpen,
} = await import("./main-actions-session");
const { session, setPaintImpl } = await import("./session");
const { setAllianceMail } = await import("./ui/alliance-mail-panel");
const { alliancesPageHtml } = await import("./ui/render-alliances");
const { refreshAllianceDirectoryIfExternalOpen } = await import("./main-actions-alliances");

function memberView(): PlayerView {
  return {
    now: 1_700_000_000_000,
    player: { id: "p1", name: "Alpha" },
    planet: { id: "pl1" },
    alliance: {
      id: "a1",
      name: "Alpha",
      tag: "ALP",
      joinMode: "open",
      createdAt: 1,
      founderPlayerId: "p1",
      myRole: "founder",
      members: [],
      pendingInvites: [],
      memberCount: 1,
      maxMembers: 10,
      chat: [],
      intel: [],
      markers: [],
    },
  } as unknown as PlayerView;
}

describe("alliance chat and mail fetch gating", () => {
  it("polls chat only on Messaging Internal and mail only on External", async () => {
    setPaintImpl(() => {});
    session.view = memberView();
    session.activePage = "alliances";
    const calls: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ messages: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    const location = { pathname: "/alliances", search: "?allianceTab=overview" };
    Object.assign(globalThis.window, { location });
    try {
      await refreshAllianceChatIfOpen();
      await refreshAllianceMailIfOpen();
      assert.deepEqual(calls, []);

      location.search = "?allianceTab=messaging&allianceMsg=internal";
      await refreshAllianceChatIfOpen();
      await refreshAllianceMailIfOpen();
      assert.equal(calls.some((url) => url.includes("/api/alliance/chat")), true);
      assert.equal(calls.some((url) => url.includes("/api/alliance/mail")), false);

      calls.length = 0;
      location.search = "?allianceTab=messaging&allianceMsg=external";
      await refreshAllianceChatIfOpen();
      await refreshAllianceMailIfOpen();
      assert.equal(calls.some((url) => url.includes("/api/alliance/chat")), false);
      assert.equal(calls.some((url) => url.includes("/api/alliance/mail")), true);
    } finally {
      globalThis.fetch = originalFetch;
      session.view = null;
      session.activePage = "overview";
    }
  });

  it("loads existing External mail from a direct link without waiting for a poll", async () => {
    setPaintImpl(() => {});
    session.view = memberView();
    session.activePage = "alliances";
    setAllianceMail([]);
    const calls: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("/api/alliance/mail")) {
        return new Response(
          JSON.stringify({
            messages: [
              {
                id: "amail_1",
                fromAllianceId: "a2",
                fromTag: "BET",
                fromName: "Beta",
                fromPlayerId: "p2",
                fromPlayerName: "Bravo",
                toAllianceId: "a1",
                toTag: "ALP",
                toName: "Alpha",
                body: "Direct link note",
                createdAt: 10,
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/api/alliance/chat")) {
        return new Response(
          JSON.stringify({
            messages: [
              {
                id: "chat_direct",
                playerId: "p2",
                displayName: "Bravo",
                body: "Direct chat",
                createdAt: 11,
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ messages: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    const location = {
      pathname: "/alliances",
      search: "?allianceTab=overview",
    };
    Object.assign(globalThis.window, { location });
    try {
      ensureAllianceMessagingIfOpen();
      location.search = "?allianceTab=messaging&allianceMsg=external";
      ensureAllianceMessagingIfOpen();
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(calls.some((url) => url.includes("/api/alliance/mail")), true);
      assert.equal(calls.some((url) => url.includes("/api/alliance/chat")), false);
      const html = alliancesPageHtml(session.view!, false, null, "messaging", "external");
      assert.match(html, /Direct link note/);
      assert.doesNotMatch(html, /No alliance messages yet/);

      calls.length = 0;
      location.search = "?allianceTab=overview";
      ensureAllianceMessagingIfOpen();
      await new Promise((resolve) => setImmediate(resolve));
      assert.deepEqual(calls, []);

      location.search = "?allianceTab=messaging&allianceMsg=internal";
      ensureAllianceMessagingIfOpen();
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(calls.some((url) => url.includes("/api/alliance/chat")), true);
      assert.equal(calls.some((url) => url.includes("/api/alliance/mail")), false);
      assert.equal(
        session.view?.alliance?.chat?.some((message) => message.body === "Direct chat"),
        true,
      );
    } finally {
      globalThis.fetch = originalFetch;
      setAllianceMail([]);
      session.view = null;
      session.activePage = "overview";
    }
  });

  it("refetches the alliance list when External becomes active, at most once per 30s", async () => {
    setPaintImpl(() => {});
    session.view = memberView();
    session.activePage = "alliances";
    session.alliancePageDirectory = [];
    const calls: string[] = [];
    const originalFetch = globalThis.fetch;
    const originalNow = Date.now;
    let now = 1_700_000_000_000;
    Date.now = () => now;
    globalThis.fetch = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.includes("/api/alliance/list")) {
        return new Response(
          JSON.stringify({
            alliances: [
              {
                id: "a1",
                name: "Alpha",
                tag: "ALP",
                joinMode: "open",
                memberCount: 1,
                maxMembers: 10,
                recruitmentBlurb: "",
                recruiting: false,
                applicationNote: "",
              },
              {
                id: "a3",
                name: "Late Pact",
                tag: "LAT",
                joinMode: "open",
                memberCount: 1,
                maxMembers: 10,
                recruitmentBlurb: "",
                recruiting: true,
                applicationNote: "",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ messages: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    const location = {
      pathname: "/alliances",
      search: "?allianceTab=overview",
    };
    Object.assign(globalThis.window, { location });
    try {
      refreshAllianceDirectoryIfExternalOpen();
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(calls.some((url) => url.includes("/api/alliance/list")), false);

      location.search = "?allianceTab=messaging&allianceMsg=external";
      refreshAllianceDirectoryIfExternalOpen();
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(calls.filter((url) => url.includes("/api/alliance/list")).length, 1);
      assert.equal(
        session.alliancePageDirectory?.some((row) => row.tag === "LAT"),
        true,
      );
      const html = alliancesPageHtml(
        session.view!,
        false,
        { directory: session.alliancePageDirectory },
        "messaging",
        "external",
      );
      assert.match(html, /value="LAT"/);

      calls.length = 0;
      refreshAllianceDirectoryIfExternalOpen();
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(calls.some((url) => url.includes("/api/alliance/list")), false);

      location.search = "?allianceTab=messaging&allianceMsg=internal";
      refreshAllianceDirectoryIfExternalOpen();
      location.search = "?allianceTab=messaging&allianceMsg=external";
      refreshAllianceDirectoryIfExternalOpen();
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(calls.some((url) => url.includes("/api/alliance/list")), false);

      now += 30_000;
      location.search = "?allianceTab=overview";
      refreshAllianceDirectoryIfExternalOpen();
      location.search = "?allianceTab=messaging&allianceMsg=external";
      refreshAllianceDirectoryIfExternalOpen();
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(calls.filter((url) => url.includes("/api/alliance/list")).length, 1);
    } finally {
      globalThis.fetch = originalFetch;
      Date.now = originalNow;
      session.alliancePageDirectory = null;
      session.view = null;
      session.activePage = "overview";
    }
  });
});
