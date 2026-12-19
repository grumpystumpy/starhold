import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import type { PlayerView } from "@starhold/game";
import { messagesPageHtml } from "./render-messages";
import { installMorphTestDom, uninstallMorphTestDom, type DomNode } from "./morph-dom-test-dom";

installMorphTestDom();
const app = document.createElement("div");
app.id = "app";
document.body.append(app);
after(() => {
  uninstallMorphTestDom();
});

const NAV_IDS = [
  "galaxy-prev",
  "galaxy-next",
  "galaxy-galaxy-prev",
  "galaxy-galaxy-next",
  "galaxy-jump",
  "galaxy-jump-go",
];

function galaxyView(system: number, expeditions: boolean): PlayerView {
  return {
    hasResolvedExpedition: expeditions,
    galaxy: { galaxy: 1, system, slots: [], minis: [], asteroids: [] },
  } as unknown as PlayerView;
}

function countOf(host: ParentNode, testId: string): number {
  return host.querySelectorAll(`[data-testid="${testId}"]`).length;
}

function elementCount(nodes: Iterable<DomNode>): number {
  let count = 0;
  const walk = (node: DomNode) => {
    if (node.nodeType === 1) count += 1;
    for (const child of node.childNodes) walk(child);
  };
  for (const node of nodes) walk(node);
  return count;
}

describe("galaxy page morph", () => {
  it("keeps one focused galaxy nav button when the system shape changes", async () => {
    const { morphHtml } = await import("./morph-dom");
    const { galaxyPanel } = await import("./render-fleets-panels");
    const host = document.createElement("main");
    host.id = "page-main";
    document.body.append(host);
    host.innerHTML = galaxyPanel(galaxyView(10, true), false);
    const button = host.querySelector<HTMLElement>('[data-testid="galaxy-next"]');
    assert.ok(button, "galaxy-next rendered");
    const jump = host.querySelector<HTMLInputElement>("#galaxy-jump");
    assert.ok(jump, "galaxy-jump rendered");
    jump.value = "9:143";
    jump.dataset.userEdited = "1";
    assert.equal(jump.dataset.userEdited, "1");
    button.focus();

    let added = 0;
    let removed = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        added += elementCount(record.addedNodes as unknown as DomNode[]);
        removed += elementCount(record.removedNodes as unknown as DomNode[]);
      }
    });
    observer.observe(host, { childList: true, subtree: true });

    morphHtml(host, galaxyPanel(galaxyView(11, false), false));
    await Promise.resolve();
    assert.equal(countOf(host, "galaxy-max-expeditions"), 0);
    assert.equal(countOf(host, "galaxy-scan-system"), 1);
    assert.equal(countOf(host, "galaxy-quick-expeditions"), 1);
    assert.equal(host.querySelector("[data-galaxy-max-expeditions]"), null);
    const scan = host.querySelector('[data-testid="galaxy-scan-system"]');
    const quick = host.querySelector('[data-testid="galaxy-quick-expeditions"]');
    assert.equal(quick?.getAttribute("data-galaxy-quick-expeditions"), "");
    assert.equal(quick?.firstChild?.textContent, "Quick send expeditions");
    const pair = host.querySelector('[data-testid="galaxy-scan-pair"]');
    assert.equal(pair?.contains(scan ?? null), true);
    assert.equal(pair?.contains(quick ?? null), true);
    assert.equal(scan?.getAttribute("data-galaxy-scan-system"), "");
    assert.equal(scan?.firstChild?.textContent, "Scan system (probes)");
    const midActive = document.activeElement?.getAttribute("data-testid") ?? "";
    const midJump = host.querySelector<HTMLInputElement>("#galaxy-jump")?.value ?? "";
    console.log(
      `GALAXY_MORPH pass=shape added=${added} removed=${removed} galaxy-next=${countOf(host, "galaxy-next")} navs=${host.querySelectorAll(".galaxy-nav").length} active=${midActive} sameButton=${document.activeElement === button} jump=${midJump}`,
    );

    for (let pass = 0; pass < 3; pass++) {
      morphHtml(host, galaxyPanel(galaxyView(12 + pass, pass % 2 === 0), false));
    }
    await Promise.resolve();
    observer.disconnect();

    const active = document.activeElement?.getAttribute("data-testid") ?? "";
    const value = host.querySelector<HTMLInputElement>("#galaxy-jump")?.value ?? "";
    console.log(
      `GALAXY_MORPH pass=repeat added=${added} removed=${removed} galaxy-next=${countOf(host, "galaxy-next")} active=${active} jump=${value}`,
    );

    for (const testId of NAV_IDS) {
      assert.equal(countOf(host, testId), 1, testId);
    }
    assert.equal(document.activeElement, button);
    assert.equal(value, "9:143");
    host.remove();
  });

  it("keeps typed galaxy jump text when the input itself is focused", async () => {
    const { morphHtml } = await import("./morph-dom");
    const { galaxyPanel } = await import("./render-fleets-panels");
    const host = document.createElement("main");
    host.id = "page-main";
    document.body.append(host);
    host.innerHTML = galaxyPanel(galaxyView(4, true), false);
    const jump = host.querySelector<HTMLInputElement>("#galaxy-jump");
    assert.ok(jump);
    jump.focus();
    jump.value = "2:88";
    jump.setSelectionRange(1, 4);

    morphHtml(host, galaxyPanel(galaxyView(5, false), false));

    const again = host.querySelector<HTMLInputElement>("#galaxy-jump");
    assert.equal(countOf(host, "galaxy-next"), 1);
    assert.equal(again, jump);
    assert.equal(again?.value, "2:88");
    assert.equal(document.activeElement, jump);
    assert.equal(jump.selectionStart, 1);
    assert.equal(jump.selectionEnd, 4);
    host.remove();
  });
});

const RENAME_CLOSED = `
<div>
  <button type="button" data-testid="planet-rename-pencil" aria-expanded="false" aria-controls="planet-rename-form" aria-label="Rename colony"></button>
  <details class="planet-rename-details" data-testid="planet-rename-details">
    <summary class="planet-rename-summary"></summary>
    <form id="planet-rename-form" data-testid="planet-rename-form">
      <input id="planet-rename-input" data-testid="planet-rename-input" value="Home" />
    </form>
  </details>
</div>`;

describe("colony rename morph", () => {
  it("keeps an open rename box and a typed unfocused name", async () => {
    const { morphHtml } = await import("./morph-dom");
    const host = document.createElement("main");
    host.id = "page-main";
    document.body.append(host);
    host.innerHTML = RENAME_CLOSED;
    const details = host.querySelector("details");
    const input = host.querySelector<HTMLInputElement>("#planet-rename-input");
    const pencil = host.querySelector<HTMLElement>('[data-testid="planet-rename-pencil"]');
    assert.ok(details);
    assert.ok(input);
    assert.ok(pencil);
    details.setAttribute("open", "");
    input.value = "Typed Colony";
    input.dataset.userEdited = "1";
    pencil.setAttribute("aria-expanded", "true");
    pencil.focus();

    morphHtml(host, RENAME_CLOSED);

    const again = host.querySelector<HTMLInputElement>("#planet-rename-input");
    assert.equal(host.querySelector("details"), details);
    assert.equal(details.hasAttribute("open"), true);
    assert.equal(again, input);
    assert.equal(again?.value, "Typed Colony");
    assert.equal(again?.dataset.userEdited, "1");
    assert.equal(pencil.getAttribute("aria-expanded"), "true");
    assert.equal(document.activeElement, pencil);
    host.remove();
  });

  it("drops a class open flag that the fresh html does not include", async () => {
    const { morphHtml } = await import("./morph-dom");
    const host = document.createElement("div");
    document.body.append(host);
    host.innerHTML = `<div class="rename-box is-open" data-testid="class-box"><input id="rename-class-input" data-testid="rename-class-input" value="Home" /></div>`;
    const input = host.querySelector<HTMLInputElement>("#rename-class-input");
    assert.ok(input);
    input.value = "Typed Colony";
    input.dataset.userEdited = "1";

    morphHtml(
      host,
      `<div class="rename-box" data-testid="class-box"><input id="rename-class-input" data-testid="rename-class-input" value="Home" /></div>`,
    );

    assert.equal(
      host.querySelector('[data-testid="class-box"]')?.getAttribute("class"),
      "rename-box",
    );
    assert.equal(host.querySelector<HTMLInputElement>("#rename-class-input")?.value, "Typed Colony");
    host.remove();
  });
});

function badgeCount(row: Element | null, testId: string): number {
  return row?.querySelectorAll(`[data-testid="${testId}"]`).length ?? -1;
}

function badgeText(row: Element | null, testId: string): string {
  return row?.querySelector(`[data-testid="${testId}"]`)?.firstChild?.textContent ?? "";
}

describe("message badge morph", () => {
  it("keeps a single matching label and a distinct pair across a second paint", async () => {
    const { morphHtml } = await import("./morph-dom");
    const view = {
      now: 1_700_000_000_000,
      player: {
        id: "p1",
        name: "Alpha",
        eventLog: [
          {
            id: "evt2",
            kind: "fleetReturn",
            createdAt: 410,
            readAt: null,
            title: "Fleet returned",
            body: "Returned",
          },
        ],
      },
      planet: { id: "pl1" },
      reports: [
        {
          id: "c1",
          at: 100,
          missionId: "m1",
          attackerPlayerId: "p1",
          defenderPlayerId: "p2",
          attackerName: "Alpha",
          defenderName: "Bravo",
          targetCoords: { galaxy: 1, system: 22, slot: 8 },
          attackerBefore: {},
          attackerAfter: {},
          defenderBefore: {},
          defenderAfter: {},
          defensesBefore: {},
          defensesAfter: {},
          loot: { metal: 0, crystal: 0, deuterium: 0 },
          debrisCreated: { metal: 0, crystal: 0, deuterium: 0 },
          outcome: "attacker_win",
          rounds: 1,
          summary: "Raid won",
        },
      ],
      spyReports: [],
      expeditionReports: [
        {
          id: "e1",
          at: 300,
          missionId: "m3",
          playerId: "p1",
          targetCoords: { galaxy: 1, system: 1, slot: 16 },
          kind: "resources",
          cargoGained: { metal: 10, crystal: 0, deuterium: 0 },
          shipsDelta: {},
          summary: "Expedition report",
        },
      ],
    } as unknown as PlayerView;
    const html = messagesPageHtml(view, { filter: "all" });
    const host = document.createElement("main");
    document.body.append(host);
    host.innerHTML = html;

    const assertBadges = () => {
      const combat = host.querySelector("#msg-combat-c1");
      assert.equal(combat?.getAttribute("data-kind"), "combat");
      assert.equal(combat?.getAttribute("data-bucket"), "combat");
      assert.equal(badgeCount(combat, "message-category"), 1);
      assert.equal(badgeCount(combat, "message-kind"), 0);
      assert.equal(badgeText(combat, "message-category"), "Combat");
      const expedition = host.querySelector("#msg-expedition-e1");
      assert.equal(expedition?.getAttribute("data-kind"), "expedition");
      assert.equal(expedition?.getAttribute("data-bucket"), "combat");
      assert.equal(badgeCount(expedition, "message-category"), 1);
      assert.equal(badgeCount(expedition, "message-kind"), 1);
      assert.equal(badgeText(expedition, "message-category"), "Combat");
      assert.equal(badgeText(expedition, "message-kind"), "Expedition");
      const fleet = host.querySelector("#msg-fleetReturn-evt2");
      assert.equal(fleet?.getAttribute("data-bucket"), "alerts");
      assert.equal(badgeCount(fleet, "message-category"), 1);
      assert.equal(badgeCount(fleet, "message-kind"), 1);
      assert.equal(badgeText(fleet, "message-category"), "Alerts");
      assert.equal(badgeText(fleet, "message-kind"), "Fleet");
    };

    morphHtml(host, html);
    assertBadges();
    morphHtml(host, messagesPageHtml(view, { filter: "all" }));
    assertBadges();
    host.remove();
  });
});
