import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createApp } from "./app.js";

const LOCAL_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:3001",
  "http://127.0.0.1:3001",
];

const ENV_KEYS = ["ALLOWED_ORIGINS", "VERCEL_URL", "VERCEL"] as const;

function snapshotEnv(): Record<(typeof ENV_KEYS)[number], string | undefined> {
  return {
    ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
    VERCEL_URL: process.env.VERCEL_URL,
    VERCEL: process.env.VERCEL,
  };
}

function restoreEnv(saved: Record<string, string | undefined>): void {
  for (const key of ENV_KEYS) {
    const value = saved[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

describe("CORS origins", () => {
  const saved = snapshotEnv();

  afterEach(() => {
    restoreEnv(saved);
  });

  async function preflight(origin: string): Promise<Response> {
    return createApp().request("/api/health", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "GET",
      },
    });
  }

  it("allows localhost defaults and refuses the retired host", async () => {
    delete process.env.ALLOWED_ORIGINS;
    delete process.env.VERCEL_URL;
    delete process.env.VERCEL;
    for (const origin of LOCAL_ORIGINS) {
      const res = await preflight(origin);
      assert.equal(res.status, 204);
      assert.equal(res.headers.get("access-control-allow-origin"), origin, origin);
    }
    const retired = await preflight("https://starhold-two.vercel.app");
    assert.equal(retired.status, 204);
    assert.equal(retired.headers.get("access-control-allow-origin"), null);
  });

  it("does not allow every origin when the retired runtime flag is set", async () => {
    delete process.env.ALLOWED_ORIGINS;
    delete process.env.VERCEL_URL;
    process.env.VERCEL = "1";
    const res = await preflight("https://evil.example");
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), null);
  });

  it("still honors ALLOWED_ORIGINS", async () => {
    delete process.env.VERCEL_URL;
    delete process.env.VERCEL;
    process.env.ALLOWED_ORIGINS = "https://starhold.stumpysgarage.workers.dev";
    const res = await preflight("https://starhold.stumpysgarage.workers.dev");
    assert.equal(res.status, 204);
    assert.equal(
      res.headers.get("access-control-allow-origin"),
      "https://starhold.stumpysgarage.workers.dev",
    );
  });
});
