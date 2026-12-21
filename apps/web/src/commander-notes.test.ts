import "./test-dom";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { PlayerView } from "@starhold/game";
import {
  COMMANDER_NOTE_MAX,
  COMMANDER_NOTES_CAP,
  COMMANDER_NOTES_KEY,
  browserCommanderNotesStorage,
  loadCommanderNote,
  loadCommanderNotes,
  saveCommanderNote,
  type NoteStorage,
} from "./commander-notes";
import { commanderDossierHtml } from "./ui/commander-dossier";
import { galaxyPanel } from "./ui/render-fleets-panels";

class MemoryStorage implements NoteStorage {
  readonly items = new Map<string, string>();
  writes = 0;
  failGet = false;
  failSet = false;
  getItem(key: string): string | null {
    if (this.failGet) throw new Error("get blocked");
    return this.items.has(key) ? this.items.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    if (this.failSet) throw new Error("set blocked");
    this.writes += 1;
    this.items.set(key, value);
  }
}

const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

afterEach(() => {
  if (storageDescriptor) {
    Object.defineProperty(globalThis, "localStorage", storageDescriptor);
  } else {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

function installStorage(storage: NoteStorage): void {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage,
  });
}

describe("commander notes storage", () => {
  it("saves a trimmed note, caps the length, and deletes an empty one", () => {
    const storage = new MemoryStorage();
    const saved = saveCommanderNote(storage, " p1 ", `  ${"a".repeat(COMMANDER_NOTE_MAX + 10)}  `);
    assert.equal(saved.length, 1);
    assert.equal(saved[0]!.playerId, "p1");
    assert.equal(saved[0]!.note.length, COMMANDER_NOTE_MAX);
    assert.equal(loadCommanderNote(storage, "p1"), "a".repeat(COMMANDER_NOTE_MAX));

    const cleared = saveCommanderNote(storage, "p1", "   ");
    assert.deepEqual(cleared, []);
    assert.equal(storage.getItem(COMMANDER_NOTES_KEY), "[]");
    assert.equal(loadCommanderNote(storage, "p1"), "");
  });

  it("keeps 200 commanders and drops the oldest when another is added", () => {
    const storage = new MemoryStorage();
    for (let i = 0; i < COMMANDER_NOTES_CAP; i += 1) {
      saveCommanderNote(storage, `p${i}`, `note ${i}`);
    }
    assert.equal(loadCommanderNotes(storage).length, COMMANDER_NOTES_CAP);
    const next = saveCommanderNote(storage, "fresh", "newest");
    assert.equal(next.length, COMMANDER_NOTES_CAP);
    assert.equal(next.some((row) => row.playerId === "p0"), false);
    assert.equal(next[next.length - 1]!.playerId, "fresh");
    const edited = saveCommanderNote(storage, "p1", "kept");
    assert.equal(edited.length, COMMANDER_NOTES_CAP);
    assert.equal(edited[edited.length - 1]!.note, "kept");
    assert.equal(loadCommanderNote(storage, "   "), "");
    assert.equal(saveCommanderNote(storage, "x".repeat(81), "nope").some((row) => row.note === "nope"), false);
  });

  it("drops corrupt JSON and does not throw when storage is blocked", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      COMMANDER_NOTES_KEY,
      JSON.stringify([
        { playerId: " p1 ", note: "  hello  " },
        { playerId: "p1", note: "later" },
        { playerId: "", note: "nope" },
        { playerId: "p2", note: "   " },
        { playerId: 4, note: "nope" },
        null,
        { playerId: "p3", note: `<img src=x>` },
      ]),
    );
    const writes = storage.writes;
    const loaded = loadCommanderNotes(storage);
    assert.deepEqual(
      loaded.map((row) => row.playerId),
      ["p1", "p3"],
    );
    assert.equal(loaded[0]!.note, "later");
    assert.equal(storage.writes, writes);

    for (const raw of ["not-json", "null", "42", "{\"p1\":\"hi\"}", ""]) {
      storage.setItem(COMMANDER_NOTES_KEY, raw);
      assert.deepEqual(loadCommanderNotes(storage), []);
    }
    const many = [];
    for (let i = 0; i < COMMANDER_NOTES_CAP + 5; i += 1) {
      many.push({ playerId: `c${i}`, note: `n${i}` });
    }
    storage.setItem(COMMANDER_NOTES_KEY, JSON.stringify(many));
    const capped = loadCommanderNotes(storage);
    assert.equal(capped.length, COMMANDER_NOTES_CAP);
    assert.equal(capped[0]!.playerId, "c5");
    assert.equal(storage.getItem(COMMANDER_NOTES_KEY), JSON.stringify(many));

    storage.failGet = true;
    assert.deepEqual(loadCommanderNotes(storage), []);
    storage.failGet = false;
    storage.failSet = true;
    assert.doesNotThrow(() => saveCommanderNote(storage, "p9", "safe"));
    assert.deepEqual(loadCommanderNotes(null), []);
    assert.doesNotThrow(() => saveCommanderNote(null, "p9", "safe"));
  });
});

function slotRow(n: number, extra: Record<string, unknown> = {}) {
  return {
    coords: { galaxy: 1, system: 5, slot: n },
    planetId: null,
    playerId: null,
    playerName: null,
    allianceTag: null,
    empirePoints: 0,
    isOwn: false,
    hasMoon: false,
    moonId: null,
    debris: null,
    artId: `art-${n}`,
    artThumbUrl: "/t.webp",
    allianceMarker: null,
    ...extra,
  };
}

describe("commander note rendering", () => {
  it("escapes the dossier field and shows a galaxy mark only when a note is saved", () => {
    const storage = new MemoryStorage();
    const nasty = `<img src=x onerror=alert(1)>"`;
    saveCommanderNote(storage, "p2", nasty);
    saveCommanderNote(storage, "p-scout", "mini watch");
    installStorage(storage);

    const view = {
      player: { id: "p-viewer" },
      highscores: [
        {
          playerId: "p2",
          name: "Rival",
          rank: 2,
          points: 10,
          coords: { galaxy: 1, system: 5, slot: 2 },
          planetCount: 1,
          planetName: "World",
          homePlanetId: "other",
          level: 1,
          xpTotal: 0,
        },
        {
          playerId: "p-scout",
          name: "Scout",
          rank: 3,
          points: 4,
          coords: { galaxy: 1, system: 5, slot: 21 },
          planetCount: 1,
          planetName: "Outpost",
          homePlanetId: "mini-1",
          level: 1,
          xpTotal: 0,
        },
      ],
      hallOfFame: [],
    } as unknown as PlayerView;
    const dossier = commanderDossierHtml(view, "p2");
    assert.match(dossier, /data-testid="commander-note"/);
    assert.match(dossier, /maxlength="140"/);
    assert.match(dossier, /data-commander-note="p2"/);
    assert.match(dossier, /Private note/);
    assert.match(dossier, /&lt;img src=x onerror=alert\(1\)&gt;&quot;/);
    assert.doesNotMatch(dossier, /<img/);

    const galaxy = {
      ...view,
      alliance: null,
      galaxy: {
        galaxy: 1,
        system: 5,
        slots: [
          slotRow(1, {
            planetId: "own",
            playerId: "p1",
            playerName: "Alpha",
            isOwn: true,
          }),
          slotRow(2, {
            planetId: "other",
            playerId: "p2",
            playerName: "Rival",
          }),
        ],
        minis: [
          {
            planetId: "mini-1",
            name: "Outpost",
            coords: { galaxy: 1, system: 5, slot: 21 },
            artId: "mini",
            artThumbUrl: "/m.webp",
            playerName: "Scout",
            isOwn: false,
            debris: null,
          },
        ],
        asteroids: [],
      },
    } as unknown as PlayerView;
    const html = galaxyPanel(galaxy, false);
    assert.doesNotMatch(html, /data-testid="galaxy-commander-note-1"/);
    assert.match(html, /data-testid="galaxy-commander-note-2"/);
    assert.match(html, /title="&lt;img src=x onerror=alert\(1\)&gt;&quot;"/);
    const mark = html.slice(html.indexOf('data-testid="galaxy-commander-note-2"'), html.indexOf('data-testid="galaxy-commander-note-2"') + 500);
    assert.match(mark, /&lt;img src=x onerror=alert\(1\)/);
    assert.doesNotMatch(mark, /<img/);
    assert.match(html, /data-testid="galaxy-mini-note-mini-1"/);
    storage.setItem("starhold-galaxy-view", "map");
    const mapHtml = galaxyPanel(galaxy, false);
    assert.match(mapHtml, /aria-label="Slot 2, Rival, private note"/);
    assert.match(mapHtml, /title="&lt;img src=x onerror=alert\(1\)&gt;&quot;"/);
    assert.match(html, /mini watch/);
    const plain = galaxyPanel(
      {
        ...galaxy,
        highscores: [],
      } as unknown as PlayerView,
      false,
    );
    saveCommanderNote(storage, "p2", "   ");
    saveCommanderNote(storage, "p-scout", "");
    const cleared = galaxyPanel(galaxy, false);
    assert.doesNotMatch(cleared, /data-testid="galaxy-commander-note-2"/);
    assert.doesNotMatch(plain, /data-testid="galaxy-mini-note-mini-1"/);
  });

  it("saves from the dossier change and blur listeners", () => {
    const source = readFileSync(
      fileURLToPath(new URL("./main-handlers-click.ts", import.meta.url)),
      "utf8",
    );
    assert.match(source, /data-commander-note[\s\S]{0,220}saveCommanderNote/);
    assert.match(source, /addEventListener\(\s*"blur"[\s\S]{0,320}saveCommanderNote[\s\S]{0,80}schedulePaint/);
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("blocked");
      },
    });
    assert.equal(browserCommanderNotesStorage(), null);
  });
});
