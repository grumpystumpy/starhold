import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { createApp } from "./app.js";
import { resetMemoryAccounts } from "./accounts.js";
import { resetMemoryUniverse } from "./store.js";

describe("salvage yard routes", () => {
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
    const view = (await join.json()) as {
      player: { id: string };
      planet: { id: string; wreckField?: unknown };
    };
    return { app, cookie, view };
  }

  it("requires the owning session and does not invent a wreck", async () => {
    const owner = await signupAndJoin("salvage@example.com", "Yard");
    const other = await signupAndJoin("salvage-other@example.com", "Other");
    const playerId = owner.view.player.id;
    assert.equal(owner.view.planet.wreckField, undefined);

    const state = await owner.app.request(
      `/api/state?playerId=${encodeURIComponent(playerId)}`,
    );
    assert.equal(state.status, 200);
    const body = await state.json() as { planet: { wreckField?: unknown } };
    assert.equal(body.planet.wreckField, undefined);

    const missing = await owner.app.request("/api/salvage/repair", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId, planetId: owner.view.planet.id }),
    });
    assert.equal(missing.status, 401);

    const stolen = await owner.app.request("/api/salvage/burn", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: other.cookie,
      },
      body: JSON.stringify({ playerId, planetId: owner.view.planet.id }),
    });
    assert.equal(stolen.status, 403);

    const empty = await owner.app.request("/api/salvage/repair", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: owner.cookie },
      body: JSON.stringify({ playerId, planetId: owner.view.planet.id }),
    });
    assert.equal(empty.status, 400);
    assert.match((await empty.json()).error, /No wreck/);
  });
});
