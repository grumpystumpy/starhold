import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseGalaxyCoords } from "./galaxy-coords";

describe("parseGalaxyCoords", () => {
  it("parses with colon separator", () => {
    assert.deepEqual(parseGalaxyCoords("9:143", 1), { galaxy: 9, system: 143 });
  });

  it("parses with space separator", () => {
    assert.deepEqual(parseGalaxyCoords("9 143", 1), { galaxy: 9, system: 143 });
  });

  it("parses with dot separator", () => {
    assert.deepEqual(parseGalaxyCoords("9.143", 1), { galaxy: 9, system: 143 });
  });

  it("parses with comma separator", () => {
    assert.deepEqual(parseGalaxyCoords("9,143", 1), { galaxy: 9, system: 143 });
  });

  it("parses with repeated whitespace separator", () => {
    assert.deepEqual(parseGalaxyCoords("9  143", 1), { galaxy: 9, system: 143 });
  });

  it("parses with padded and repeated separators", () => {
    assert.deepEqual(parseGalaxyCoords(" 9 :  143 ", 1), {
      galaxy: 9,
      system: 143,
    });
  });

  it("uses current galaxy when only system is provided", () => {
    assert.deepEqual(parseGalaxyCoords("143", 9), { galaxy: 9, system: 143 });
  });

  it("returns error for 0:5", () => {
    const result = parseGalaxyCoords("0:5", 1);
    assert.ok("error" in result);
    assert.equal(result.error, "Use galaxy:system, like 9:143 (galaxy 1–10, system 1–399)");
  });

  it("returns error for 11:1", () => {
    const result = parseGalaxyCoords("11:1", 1);
    assert.ok("error" in result);
    assert.equal(result.error, "Use galaxy:system, like 9:143 (galaxy 1–10, system 1–399)");
  });

  it("returns error for 9:0", () => {
    const result = parseGalaxyCoords("9:0", 1);
    assert.ok("error" in result);
    assert.equal(result.error, "Use galaxy:system, like 9:143 (galaxy 1–10, system 1–399)");
  });

  it("returns error for 9:400", () => {
    const result = parseGalaxyCoords("9:400", 1);
    assert.ok("error" in result);
    assert.equal(result.error, "Use galaxy:system, like 9:143 (galaxy 1–10, system 1–399)");
  });

  it("returns error for abc", () => {
    const result = parseGalaxyCoords("abc", 1);
    assert.ok("error" in result);
    assert.equal(result.error, "Use galaxy:system, like 9:143 (galaxy 1–10, system 1–399)");
  });

  it("returns error for 9:", () => {
    const result = parseGalaxyCoords("9:", 1);
    assert.ok("error" in result);
    assert.equal(result.error, "Use galaxy:system, like 9:143 (galaxy 1–10, system 1–399)");
  });

  it("returns error for empty string", () => {
    const result = parseGalaxyCoords("", 1);
    assert.ok("error" in result);
    assert.equal(result.error, "Use galaxy:system, like 9:143 (galaxy 1–10, system 1–399)");
  });
});

const FLEET_ERROR =
  "Use galaxy:system:position, like 1:12:8 (galaxy 1–10, system 1–399, position 1–15)";

describe("B7-141 fleet coordinate parser", () => {
  it("B7-141 parses a three-part position and rejects anything else", async () => {
    const { parseFleetCoords } = await import("./galaxy-coords.ts");
    assert.equal(typeof parseFleetCoords, "function");
    const parse = parseFleetCoords as (text: string) =>
      | { galaxy: number; system: number; slot: number }
      | { error: string };

    assert.deepEqual(parse("1:12:8"), { galaxy: 1, system: 12, slot: 8 });
    assert.deepEqual(parse("  10 : 399 : 15  "), { galaxy: 10, system: 399, slot: 15 });
    assert.deepEqual(parse("1,2,3"), { galaxy: 1, system: 2, slot: 3 });
    assert.deepEqual(parse("1.2.3"), { galaxy: 1, system: 2, slot: 3 });
    assert.deepEqual(parse("1 2 3"), { galaxy: 1, system: 2, slot: 3 });
    assert.deepEqual(parse("1: 2, 3"), { galaxy: 1, system: 2, slot: 3 });
    assert.deepEqual(parse("1"), { error: FLEET_ERROR });
    assert.deepEqual(parse("1:2"), { error: FLEET_ERROR });
    assert.deepEqual(parse(""), { error: FLEET_ERROR });
    assert.deepEqual(parse("   "), { error: FLEET_ERROR });
    assert.deepEqual(parse("nope"), { error: FLEET_ERROR });
    assert.deepEqual(parse("-1:2:3"), { error: FLEET_ERROR });
    assert.deepEqual(parse("1:-2:3"), { error: FLEET_ERROR });
    assert.deepEqual(parse("1:2:-3"), { error: FLEET_ERROR });
    assert.deepEqual(parse("0:1:1"), { error: FLEET_ERROR });
    assert.deepEqual(parse("11:1:1"), { error: FLEET_ERROR });
    assert.deepEqual(parse("1:0:1"), { error: FLEET_ERROR });
    assert.deepEqual(parse("1:400:1"), { error: FLEET_ERROR });
    assert.deepEqual(parse("1:1:0"), { error: FLEET_ERROR });
    assert.deepEqual(parse("1:1:16"), { error: FLEET_ERROR });
    assert.deepEqual(parse("2:9:17"), { error: FLEET_ERROR });
    assert.deepEqual(parse("2:9:18"), { error: FLEET_ERROR });

    for (let galaxy = 1; galaxy <= 10; galaxy += 1) {
      for (let system = 1; system <= 399; system += 1) {
        for (let slot = 1; slot <= 15; slot += 1) {
          assert.deepEqual(parse(`${galaxy}:${system}:${slot}`), { galaxy, system, slot });
        }
      }
    }
  });
});
