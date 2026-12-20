import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { MESSAGE_RETENTION_MS, RETENTION_BATCH } from "@starhold/game";
import type { D1Like, D1RunResult, D1Stmt } from "./d1-store.js";
import { pruneRetainedMessages } from "./row-store.js";

function sqliteD1(): D1Like {
  const db = new DatabaseSync(":memory:");
  return {
    prepare(sql: string): D1Stmt {
      const bound: { values: unknown[] } = { values: [] };
      let stmt: ReturnType<DatabaseSync["prepare"]> | null = null;
      const compiled = () => {
        if (!stmt) stmt = db.prepare(sql);
        return stmt;
      };
      const api: D1Stmt = {
        bind(...values: unknown[]) {
          bound.values = values;
          return api;
        },
        async first<T>() {
          return (compiled().get(...(bound.values as never[])) as T | undefined) ?? null;
        },
        async all<T>() {
          return { results: compiled().all(...(bound.values as never[])) as T[] };
        },
        async run(): Promise<D1RunResult> {
          const result = compiled().run(...(bound.values as never[]));
          return { meta: { changes: Number(result.changes ?? 0) } };
        },
      };
      return api;
    },
    async batch(statements) {
      const results: D1RunResult[] = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    },
  };
}

describe("message retention", () => {
  it("deletes reports older than 14 days a batch at a time and keeps fresh mail", async () => {
    const db = sqliteD1();
    const now = 1_800_000_000_000;
    const old = now - MESSAGE_RETENTION_MS - 1_000;
    await pruneRetainedMessages(db, now);
    const insert = db.prepare(
      "INSERT INTO save_messages (id, owner_id, defender_id, kind, version, doc) VALUES (?, ?, ?, ?, ?, ?)",
    );
    for (let i = 0; i < RETENTION_BATCH + 3; i++) {
      await insert.bind(
        `old-${i}`,
        "p1",
        "",
        "report",
        1,
        JSON.stringify({ id: `old-${i}`, at: old }),
      ).run();
    }
    await insert.bind(
      "fresh",
      "p1",
      "",
      "report",
      1,
      JSON.stringify({ id: "fresh", at: now }),
    ).run();
    const removed = await pruneRetainedMessages(db, now);
    assert.equal(removed, RETENTION_BATCH);
    const left = await db.prepare("SELECT id FROM save_messages ORDER BY id").all<{ id: string }>();
    const ids = (left.results ?? []).map((row) => row.id);
    assert.equal(ids.includes("fresh"), true);
    assert.equal(ids.length, 4);
    const rest = await pruneRetainedMessages(db, now);
    assert.equal(rest, 3);
    const finalRows = await db
      .prepare("SELECT id FROM save_messages")
      .all<{ id: string }>();
    assert.deepEqual((finalRows.results ?? []).map((row) => row.id), ["fresh"]);
  });
});
