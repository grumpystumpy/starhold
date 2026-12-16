import assert from "node:assert/strict";
import test from "node:test";
import worker from "../../../worker/index.js";

test("worker redirect decision for www and other hosts", async () => {
  const dummyEnv = { DB: {} as any, ASSETS: { fetch: async () => new Response("ok") } };

  // 1. www.thestarhold.com -> 308 redirect to https://thestarhold.com with path and query
  {
    const req = new Request("https://www.thestarhold.com/some/path?x=1");
    const res = await worker.fetch(req, dummyEnv);
    assert.equal(res.status, 308);
    assert.equal(res.headers.get("Location"), "https://thestarhold.com/some/path?x=1");
  }

  // 2. apex thestarhold.com -> not redirected (passes through to ASSETS)
  {
    const req = new Request("https://thestarhold.com/some/path?x=1");
    const res = await worker.fetch(req, dummyEnv);
    assert.equal(res.status, 200);
  }

  // 3. workers.dev -> not redirected
  {
    const req = new Request("https://starhold.stumpysgarage.workers.dev/");
    const res = await worker.fetch(req, dummyEnv);
    assert.equal(res.status, 200);
  }

  // 4. localhost -> not redirected
  {
    const req = new Request("http://localhost:8787/");
    const res = await worker.fetch(req, dummyEnv);
    assert.equal(res.status, 200);
  }
});
