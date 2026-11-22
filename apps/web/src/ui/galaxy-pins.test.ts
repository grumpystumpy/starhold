import "../test-dom";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PlayerView } from "@starhold/game";
import { galaxyPanel } from "./render-fleets-panels";
import {
  galaxyPinNoteOpen,
  rememberGalaxyPinNote,
  resetGalaxyPinUi,
  toggleGalaxyPinNote,
  toggleGalaxyPinPopover,
} from "./galaxy-pins";

afterEach(() => {
  resetGalaxyPinUi();
});

function slot(n: number, extra: Record<string, unknown> = {}) {
  return {
    coords: { galaxy: 1, system: 3, slot: n },
    planetId: n === 3 ? null : `pl-${n}`,
    playerId: n === 3 ? null : `p${n}`,
    playerName: n === 3 ? null : `Cmdr ${n}`,
    allianceTag: null,
    empirePoints: 10,
    isOwn: n === 1,
    hasMoon: false,
    moonId: null,
    debris: null,
    artId: `art-${n}`,
    artThumbUrl: "/t.webp",
    allianceMarker: null,
    ...extra,
  };
}

function allianceView(role: "founder" | "member"): PlayerView {
  return {
    player: { id: "me", name: "Founder" },
    alliance: {
      id: "a1",
      myRole: role,
      markers: [
        {
          id: "mark-1",
          coords: { galaxy: 1, system: 3, slot: 2 },
          note: "edited",
          createdByPlayerId: "other",
          createdByName: "Other",
          createdAt: 1,
          expiresAt: 9,
        },
      ],
    },
    galaxy: {
      galaxy: 1,
      system: 3,
      slots: [
        slot(1),
        slot(2, {
          allianceMarker: {
            id: "mark-1",
            note: "edited",
            markedBy: "Other",
            intelSummary: "Spy 3h ago: 40k metal, 12 fleet ships",
          },
        }),
        slot(3, {
          allianceMarker: { intelSummary: "Spy 1m ago: quiet" },
        }),
      ],
      minis: [],
      asteroids: [],
    },
  } as unknown as PlayerView;
}

describe("galaxy alliance pins", () => {
  it("pins an empty row, edits a marked row, and shows intel on the pin", () => {
    const html = galaxyPanel(allianceView("founder"), false);
    assert.match(html, /data-testid="galaxy-pin-toggle-1"[^>]*>Pin<\/button>/);
    assert.match(html, /data-testid="galaxy-pin-toggle-2"[^>]*>Edit pin<\/button>/);
    assert.match(html, /data-testid="galaxy-pin-remove-2"/);
    assert.match(html, /data-alliance-marker-remove="mark-1"/);
    assert.doesNotMatch(html, /data-testid="galaxy-pin-toggle-2"[^>]*>Pin<\/button>/);
    assert.match(html, /data-testid="galaxy-marker-2"/);
    assert.match(html, /class="galaxy-marker-pin"[^>]*>◆<\/button>/);
    assert.match(html, /data-testid="galaxy-intel-3"/);
    assert.doesNotMatch(html, /data-testid="galaxy-marker-3"/);
    assert.match(html, /class="[^"]*galaxy-slot-marked[^"]*"[^>]*data-testid="galaxy-slot-2"/);
    assert.doesNotMatch(
      html,
      /galaxy-slot-marked[^"]*"[^>]*data-testid="galaxy-slot-3"/,
    );
    assert.doesNotMatch(html, /galaxy-slot-label[^>]*>[^<]*galaxy-marker/);
    assert.doesNotMatch(html, /data-testid="galaxy-pin-popover-/);

    toggleGalaxyPinPopover(2);
    const openPin = galaxyPanel(allianceView("founder"), false);
    assert.match(openPin, /data-testid="galaxy-pin-popover-2"/);
    assert.match(openPin, /data-testid="galaxy-pin-intel-2">Spy 3h ago: 40k metal, 12 fleet ships</);
    assert.match(openPin, /edited — marked by Other/);
    assert.match(openPin, /aria-expanded="true"/);

    resetGalaxyPinUi();
    toggleGalaxyPinPopover(3);
    const openDot = galaxyPanel(allianceView("founder"), false);
    assert.match(openDot, /data-testid="galaxy-pin-popover-3"/);
    assert.match(openDot, /data-testid="galaxy-pin-intel-3">Spy 1m ago: quiet</);
    assert.doesNotMatch(openDot, /data-testid="galaxy-pin-popover-2"/);

    resetGalaxyPinUi();
    toggleGalaxyPinNote(1, "");
    const editing = galaxyPanel(allianceView("founder"), false);
    assert.match(editing, /data-testid="galaxy-pin-note-1"/);
    assert.match(editing, /maxlength="80"/);
    assert.match(editing, /data-testid="galaxy-pin-save-1"[^>]*>Save pin<\/button>/);
    assert.match(editing, /data-testid="galaxy-pin-toggle-1"[^>]*>Cancel<\/button>/);
  });

  it("hides remove for a member who did not create the pin, and hides every control from outsiders", () => {
    const member = galaxyPanel(allianceView("member"), false);
    assert.match(member, /data-testid="galaxy-pin-toggle-2"[^>]*>Edit pin<\/button>/);
    assert.doesNotMatch(member, /data-testid="galaxy-pin-remove-2"/);

    const outsider = {
      player: { id: "out" },
      galaxy: allianceView("founder").galaxy,
    } as unknown as PlayerView;
    const html = galaxyPanel(outsider, false);
    assert.doesNotMatch(html, /data-testid="galaxy-pin-toggle-/);
    assert.doesNotMatch(html, /data-testid="galaxy-marker-/);
    assert.doesNotMatch(html, /data-testid="galaxy-intel-/);
    assert.doesNotMatch(html, /data-testid="galaxy-pin-popover-/);
    assert.doesNotMatch(html, /galaxy-slot-marked/);
  });

  it("saves a galaxy-row pin through the existing marker action", async () => {
    const handlerSource = readFileSync(
      fileURLToPath(new URL("../main-handlers-click.ts", import.meta.url)),
      "utf8",
    );
    assert.match(handlerSource, /data-galaxy-pin-save[\s\S]{0,180}submitGalaxyPin/);
    assert.match(handlerSource, /data-alliance-marker-remove[\s\S]{0,180}doDeleteAllianceMarker/);
    const noteBlock = handlerSource.match(
      /data-galaxy-pin-note[\s\S]{0,220}?return;/,
    );
    assert.ok(noteBlock);
    assert.match(noteBlock[0], /rememberGalaxyPinNote/);
    assert.doesNotMatch(noteBlock[0], /schedulePaint/);

    const { session, setPaintImpl } = await import("../session");
    const { submitGalaxyPin } = await import("../main-handlers-click");
    setPaintImpl(() => {});
    session.busy = false;
    session.error = null;
    session.notice = null;
    const view = {
      now: 1_700_000_000_000,
      player: { id: "me", name: "Founder", research: {}, researchQueue: [] },
      planet: {
        id: "pl1",
        name: "Home",
        coords: { galaxy: 1, system: 3, slot: 1 },
        buildings: {},
        buildQueue: [],
        shipQueue: [],
        defenseQueue: [],
        ships: {},
        defenses: {},
      },
      galaxy: { galaxy: 1, system: 3, slots: [] },
      fleets: [],
    };
    session.view = view as unknown as PlayerView;
    rememberGalaxyPinNote(4, "siege");
    let posted = "";
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      posted = `${(init?.method ?? "GET").toUpperCase()} ${String(input)} ${typeof init?.body === "string" ? init.body : ""}`;
      return new Response(JSON.stringify(view), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    try {
      await submitGalaxyPin(4);
      assert.match(posted, /^POST \/api\/alliance\/markers /);
      assert.match(posted, /"galaxy":1/);
      assert.match(posted, /"system":3/);
      assert.match(posted, /"slot":4/);
      assert.match(posted, /"note":"siege"/);
      assert.equal(galaxyPinNoteOpen(), null);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
