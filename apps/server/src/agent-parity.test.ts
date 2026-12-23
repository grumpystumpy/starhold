import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createApp } from "./app.js";
import {
  AGENT_PLAYER_ROUTES,
  AGENT_ROUTE_EXCLUSIONS,
  registeredHttpRoutes,
  routeKey,
} from "./agent-parity.js";

describe("agent connector capability parity", () => {
  it("maps every registered player route or lists it as excluded", () => {
    const registered = registeredHttpRoutes(createApp());
    const mapped = new Set(
      [...AGENT_PLAYER_ROUTES, ...AGENT_ROUTE_EXCLUSIONS].map((row) =>
        routeKey(row.method, row.path),
      ),
    );
    const missing = registered
      .map((row) => routeKey(row.method, row.path))
      .filter((key) => !mapped.has(key));
    assert.deepEqual(missing, []);
  });

  it("does not list a manifest route that the server no longer registers", () => {
    const registered = new Set(
      registeredHttpRoutes(createApp()).map((row) => routeKey(row.method, row.path)),
    );
    const stale = [...AGENT_PLAYER_ROUTES, ...AGENT_ROUTE_EXCLUSIONS]
      .map((row) => routeKey(row.method, row.path))
      .filter((key) => !registered.has(key));
    assert.deepEqual(stale, []);
  });
});
