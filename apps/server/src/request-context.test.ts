import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { currentScope, runWithScope } from "./request-context.js";
import { scheduleBackground } from "./push-deliver.js";

describe("B7-87 request background", () => {
  it("B7-87 keeps push work on the request until the worker waits", async () => {
    let ran = false;
    await runWithScope({ kv: null, cpuMs: 0 }, async () => {
      scheduleBackground(Promise.resolve().then(() => {
        ran = true;
      }));
      const pending = currentScope()?.background ?? [];
      assert.equal(pending.length, 1);
      await Promise.all(pending);
    });
    assert.equal(ran, true);
    scheduleBackground(Promise.resolve());
  });
});
