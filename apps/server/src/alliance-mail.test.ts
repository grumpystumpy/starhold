import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  ALLIANCE_MAIL_MAX_CHARS,
  ALLIANCE_MAIL_RATE_PER_MIN,
  createAlliance,
  createUniverse,
  joinUniverse,
} from "@starhold/game";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import {
  listAllianceMail,
  resetAllianceMailForTests,
  sendAllianceMail,
  type AllianceMailMessage,
} from "./alliance-mail.js";
import type { D1Like, D1Stmt } from "./d1-store.js";
import { resetMemoryUniverse } from "./store.js";

describe("alliance mail", () => {
  beforeEach(() => {
    resetMemoryAccounts();
    resetMemoryUniverse();
    resetAllianceMailForTests();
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

  async function createAllianceViaApi(
    app: ReturnType<typeof createApp>,
    cookie: string,
    playerId: string,
    name: string,
    tag: string,
  ) {
    const created = await app.request("/api/alliance/create", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ playerId, name, tag, joinMode: "open" }),
    });
    assert.equal(created.status, 200);
  }

  it("lets a leader send, lets the target alliance read, and keeps mail off the poll", async () => {
    const from = await signupAndJoin("amail-from@example.com", "LeadA");
    const to = await signupAndJoin("amail-to@example.com", "LeadB");
    await createAllianceViaApi(from.app, from.cookie, from.view.player.id, "Alpha Pact", "ALP");
    await createAllianceViaApi(to.app, to.cookie, to.view.player.id, "Beta Pact", "BET");

    const missing = await from.app.request("/api/alliance/mail");
    assert.equal(missing.status, 401);

    const sent = await from.app.request("/api/alliance/mail", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: from.cookie },
      body: JSON.stringify({ to: "BET", body: "Hello <b>there</b>" }),
    });
    assert.equal(sent.status, 200);
    const message = ((await sent.json()) as { message: AllianceMailMessage }).message;
    assert.equal(message.body, "Hello <b>there</b>");
    assert.equal(message.toTag, "BET");

    const listed = await to.app.request("/api/alliance/mail", {
      headers: { Cookie: to.cookie },
    });
    assert.equal(listed.status, 200);
    const messages = ((await listed.json()) as { messages: AllianceMailMessage[] }).messages;
    assert.equal(messages.length, 1);
    assert.equal(messages[0]?.body, "Hello <b>there</b>");

    const senderCopy = await from.app.request("/api/alliance/mail", {
      headers: { Cookie: from.cookie },
    });
    assert.equal(((await senderCopy.json()) as { messages: unknown[] }).messages.length, 1);

    const state = await to.app.request(`/api/state?playerId=${to.view.player.id}`, {
      headers: { Cookie: to.cookie },
    });
    assert.equal(state.status, 200);
    const stateText = await state.text();
    assert.equal(stateText.includes("Hello <b>there</b>"), false);
    assert.equal(stateText.includes("save_alliance_mail"), false);
  });

  it("rejects members sending, outsiders reading, long bodies, and self mail", async () => {
    const leadA = await signupAndJoin("amail-a@example.com", "BossA");
    const memberA = await signupAndJoin("amail-m@example.com", "CrewA");
    const leadB = await signupAndJoin("amail-b@example.com", "BossB");
    const outsider = await signupAndJoin("amail-o@example.com", "Lone");
    await createAllianceViaApi(leadA.app, leadA.cookie, leadA.view.player.id, "Alpha Pact", "ALP");
    await createAllianceViaApi(leadB.app, leadB.cookie, leadB.view.player.id, "Beta Pact", "BET");

    const joined = await memberA.app.request("/api/alliance/join", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: memberA.cookie },
      body: JSON.stringify({ playerId: memberA.view.player.id, tag: "ALP" }),
    });
    assert.equal(joined.status, 200);

    const memberSend = await memberA.app.request("/api/alliance/mail", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: memberA.cookie },
      body: JSON.stringify({ to: "BET", body: "nope" }),
    });
    assert.equal(memberSend.status, 403);

    const memberRead = await memberA.app.request("/api/alliance/mail", {
      headers: { Cookie: memberA.cookie },
    });
    assert.equal(memberRead.status, 200);

    const outsiderRead = await outsider.app.request("/api/alliance/mail", {
      headers: { Cookie: outsider.cookie },
    });
    assert.equal(outsiderRead.status, 403);

    const long = await leadA.app.request("/api/alliance/mail", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: leadA.cookie },
      body: JSON.stringify({ to: "BET", body: "x".repeat(ALLIANCE_MAIL_MAX_CHARS + 1) }),
    });
    assert.equal(long.status, 400);

    const self = await leadA.app.request("/api/alliance/mail", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: leadA.cookie },
      body: JSON.stringify({ to: "ALP", body: "hi" }),
    });
    assert.equal(self.status, 400);

    const cross = await leadB.app.request("/api/alliance/mail", {
      headers: { Cookie: leadB.cookie },
    });
    const crossMessages = ((await cross.json()) as { messages: AllianceMailMessage[] }).messages;
    assert.equal(crossMessages.some((row) => row.body === "nope"), false);
  });

  it("rate-limits the sender and writes D1 without touching the universe", async () => {
    const universe = createUniverse("Alliance Mail", 8, 8);
    const alpha = joinUniverse(universe, "AlphaLead");
    const beta = joinUniverse(universe, "BetaLead");
    assert.equal(createAlliance(universe, alpha.player.id, "Alpha Pact", "ALP").ok, true);
    assert.equal(createAlliance(universe, beta.player.id, "Beta Pact", "BET").ok, true);

    const burstNow = 90_000_000;
    for (let i = 0; i < ALLIANCE_MAIL_RATE_PER_MIN; i += 1) {
      const allowed = await sendAllianceMail(
        null,
        universe,
        alpha.player.id,
        "BET",
        `burst ${i}`,
        burstNow,
      );
      assert.equal(allowed.ok, true);
    }
    const burst = await sendAllianceMail(
      null,
      universe,
      alpha.player.id,
      "BET",
      "too fast",
      burstNow,
    );
    assert.equal(burst.ok, false);
    if (!burst.ok) {
      assert.match(burst.error, new RegExp(String(ALLIANCE_MAIL_RATE_PER_MIN)));
    }

    const rows: Array<{ id: string; to: string; from: string; doc: string; created: number }> = [];
    const db: D1Like = {
      prepare(sql: string): D1Stmt {
        const state = { sql, values: [] as unknown[] };
        const stmt: D1Stmt = {
          bind(...values: unknown[]) {
            state.values = values;
            return stmt;
          },
          async all<T>() {
            if (state.sql.includes("SELECT id, from_alliance_id")) {
              const allianceId = String(state.values[0]);
              const since = Number(state.values[2]);
              return {
                results: rows
                  .filter(
                    (row) =>
                      (row.to === allianceId || row.from === allianceId) && row.created > since,
                  )
                  .map((row) => ({
                    id: row.id,
                    from_alliance_id: row.from,
                    to_alliance_id: row.to,
                    from_player_id: alpha.player.id,
                    created_at: row.created,
                    doc: row.doc,
                  })) as T[],
              };
            }
            if (state.sql.includes("SELECT id FROM")) {
              const to = String(state.values[0]);
              return {
                results: rows.filter((row) => row.to === to).map((row) => ({ id: row.id })) as T[],
              };
            }
            return { results: [] as T[] };
          },
          async run() {
            if (state.sql.includes("INSERT INTO save_alliance_mail")) {
              rows.push({
                id: String(state.values[0]),
                to: String(state.values[1]),
                from: String(state.values[2]),
                doc: String(state.values[5]),
                created: Number(state.values[4]),
              });
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          },
        };
        return stmt;
      },
      async batch() {
        return [];
      },
    };
    resetAllianceMailForTests();
    const sent = await sendAllianceMail(db, universe, alpha.player.id, "BET", "stored", 10_000);
    assert.equal(sent.ok, true);
    assert.equal(rows.length, 1);
    assert.match(rows[0]?.doc ?? "", /stored/);
    assert.equal(JSON.stringify(universe).includes("stored"), false);
    const listed = await listAllianceMail(db, universe, beta.player.id);
    assert.equal(listed.ok && listed.messages[0]?.body, "stored");
  });
});
