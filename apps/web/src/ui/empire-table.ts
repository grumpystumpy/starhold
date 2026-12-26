import type { PlayerView } from "@starhold/game";
import { BUILDINGS, DEFENSE_ORDER, DEFENSES, SHIPS } from "@starhold/game";
import { compactExactHtml, fmt, fmtCoords, fmtEta, remainingSeconds } from "./format";
import { colonyQueueClocks, queueProgressHtml, researchQueueClock, type QueueClock } from "./queue-progress";
import { escapeAttr, escapeHtml } from "./render-escape";
import { idleMarkerHtml } from "./idle-marker";
import { infoTooltip } from "./render-tooltips";
import { hrefForPage } from "./router";
import {
  colonyControlsVisible,
  colonyMoveButtonsHtml,
  visibleColonies,
} from "./colony-list";

type Body = PlayerView["ownedPlanets"][number];

let expandedColonyId: string | null = null;

export function empireExpandedColonyId(): string | null {
  return expandedColonyId;
}

export function setEmpireExpandedColonyId(id: string | null): void {
  expandedColonyId = id;
}

export function toggleEmpireColonyDetail(id: string): void {
  expandedColonyId = expandedColonyId === id ? null : id;
}

function etaSpan(
  completesAt: number | undefined,
  now: number,
  clock: QueueClock | null,
): string {
  if (typeof completesAt !== "number") return "";
  const eta = `<span data-eta-until="${completesAt}">${escapeHtml(fmtEta(remainingSeconds(completesAt, now)))}</span>`;
  if (!clock) return eta;
  return `${eta}${queueProgressHtml(now, { ...clock, completesAt })}`;
}

function fillPct(amount: number, cap: number): number {
  if (cap <= 0) return 0;
  return Math.min(100, Math.round((amount / cap) * 100));
}

function storageCell(amount: number, cap: number): string {
  const pct = fillPct(amount, cap);
  const full = pct >= 100 ? " full" : "";
  return `<span class="emp-storage${full}" title="${fmt(amount)} / ${fmt(cap)}">${pct}%${pct >= 100 ? " full" : ""}</span>`;
}

function defenseBreakdownHtml(body: Body): string {
  const stock = body.defenseStock;
  if (!stock) return `<p class="hint">No defense breakdown on this view.</p>`;
  const rows = DEFENSE_ORDER.filter((id) => (stock[id] ?? 0) > 0).map((id) => {
    const name = DEFENSES[id]?.name ?? id;
    return `<li>${escapeHtml(name)} × ${fmt(stock[id] ?? 0)}</li>`;
  });
  if (rows.length < 1) return `<p class="hint">No defenses on this colony.</p>`;
  return `<ul class="empire-defense-list">${rows.join("")}</ul>`;
}

function colonyDetailHtml(body: Body): string {
  const open = expandedColonyId === body.id;
  const defenses = body.defenseTotal != null ? fmt(body.defenseTotal) : "—";
  const strength = body.defenseStrength != null ? fmt(body.defenseStrength) : "—";
  const cargo = body.cargoShips != null ? fmt(body.cargoShips) : "—";
  return `<details class="empire-colony-detail" data-empire-detail="${escapeAttr(body.id)}" data-testid="empire-detail-${escapeAttr(body.id)}"${open ? " open" : ""}>
    <summary data-empire-detail-toggle="${escapeAttr(body.id)}" data-testid="empire-detail-toggle-${escapeAttr(body.id)}">Defenses ${defenses} · strength ${strength} · cargo ${cargo}</summary>
    ${defenseBreakdownHtml(body)}
  </details>`;
}

export function empireTableHtml(
  view: PlayerView,
  busy: boolean,
  opts: { always?: boolean; arrange?: boolean } = {},
): string {
  const owned = view.ownedPlanets ?? [];
  if (owned.length < 2 && !opts.always) return "";
  const arrange = Boolean(opts.arrange) && colonyControlsVisible(owned.length);
  const bodies = opts.arrange ? visibleColonies(owned, view.planet.id) : owned;
  const now = view.now;
  const clocks = colonyQueueClocks(view);
  const research = view.player.researchQueue?.[0];
  const researchClock = researchQueueClock(research);
  const researchEta = research ? etaSpan(research.completesAt, now, researchClock) : "";
  const researchLabel = research
    ? `Research ${BUILDINGS[research.researchId as keyof typeof BUILDINGS]?.name ?? research.researchId} → L${fmt(research.targetLevel)} ${researchEta}`
    : "";
  const strengthTip = infoTooltip({
    title: "Defense strength",
    lines: [
      "This score is the colony's own combat measure for its defenses.",
      "Each gun adds its attack, half its shield, and 0.3 of its armor and hull.",
      "Weapons, shielding, and armour research raise those parts by 8% per level, including commander level bonuses.",
    ],
    testId: "empire-defense-strength-tip",
  });
  const fleetHref = hrefForPage("fleet", {
    playerId: view.player.id,
    planetId: view.planet.id,
  });

  const header = `
    <thead>
      <tr>
        <th>Colony</th>
        <th>Metal</th>
        <th>Crystal</th>
        <th>Deut</th>
        <th>Storage</th>
        <th>Energy</th>
        <th>Mines</th>
        <th>Ships</th>
        <th>Defenses</th>
        <th>Strength ${strengthTip.html}</th>
        <th>Cargo</th>
        <th>Queues</th>
        <th>Lab · Scanner</th>
        <th>Energy</th>
        ${arrange ? "<th>Arrange</th>" : ""}
      </tr>
    </thead>`;

  const rows = bodies
    .map((body) => {
      const idle = idleMarkerHtml(body);
      const kind = body.isMini ? " Mini" : body.isMoon ? " Moon" : "";
      const metalFill = storageCell(body.resources.metal, body.storage?.metal ?? 0);
      const cryFill = storageCell(body.resources.crystal, body.storage?.crystal ?? 0);
      const deutFill = storageCell(body.resources.deuterium, body.storage?.deuterium ?? 0);
      const energyPct = body.energyFactor != null ? `${Math.round(body.energyFactor * 100)}%` : "—";
      const mines = body.mines
        ? `M${body.mines.metal} C${body.mines.crystal} D${body.mines.deuterium} S${body.mines.solar}`
        : "—";
      const ships = body.shipTotal != null ? fmt(body.shipTotal) : "—";
      const defenses = body.defenseTotal != null ? fmt(body.defenseTotal) : "—";
      const strength = body.defenseStrength != null ? fmt(body.defenseStrength) : "—";
      const cargo = body.cargoShips != null ? fmt(body.cargoShips) : "—";
      const queues: string[] = [];
      if (body.buildQueueHead) {
        const name = BUILDINGS[body.buildQueueHead.buildingId]?.name ?? body.buildQueueHead.buildingId;
        queues.push(`Building ${name} → L${fmt(body.buildQueueHead.targetLevel)} ${etaSpan(body.buildQueueHead.completesAt, now, clocks.get(`${body.id}:${body.buildQueueHead.completesAt}`) ?? null)}`);
      }
      if (body.shipQueueHead) {
        const name = SHIPS[body.shipQueueHead.shipId]?.name ?? body.shipQueueHead.shipId;
        queues.push(`Ships ${fmt(body.shipQueueHead.count)}× ${name} ${etaSpan(body.shipQueueHead.completesAt, now, clocks.get(`${body.id}:${body.shipQueueHead.completesAt}`) ?? null)}`);
      }
      if (body.defenseQueueHead) {
        const name = DEFENSES[body.defenseQueueHead.defenseId]?.name ?? body.defenseQueueHead.defenseId;
        queues.push(`Defense ${fmt(body.defenseQueueHead.count)}× ${name} ${etaSpan(body.defenseQueueHead.completesAt, now, clocks.get(`${body.id}:${body.defenseQueueHead.completesAt}`) ?? null)}`);
      }
      if (research && research.paidFromPlanetId === body.id) {
        queues.push(researchLabel);
      }
      const queueHtml = queues.length ? queues.join("<br>") : idle ? "" : "—";
      return `<tr>
        <td>
          <button type="button" class="empire-row-btn" data-select-planet="${escapeAttr(body.id)}" data-testid="empire-planet-row-${escapeAttr(body.id)}" aria-label="Select ${escapeAttr(body.name)}"${busy ? " disabled" : ""}>
            <strong>${escapeHtml(body.name)}${kind}</strong><br>
            <small>${fmtCoords(body.coords)}</small>
            ${idle}
          </button>
          ${colonyDetailHtml(body)}
        </td>
        <td>${compactExactHtml(body.resources.metal)}<br>${metalFill}</td>
        <td>${compactExactHtml(body.resources.crystal)}<br>${cryFill}</td>
        <td>${compactExactHtml(body.resources.deuterium)}<br>${deutFill}</td>
        <td>${metalFill} ${cryFill} ${deutFill}</td>
        <td>${energyPct}</td>
        <td>${mines}</td>
        <td>${ships}</td>
        <td data-testid="empire-defense-${escapeAttr(body.id)}">${defenses}</td>
        <td data-testid="empire-strength-${escapeAttr(body.id)}">${strength}</td>
        <td data-testid="empire-cargo-${escapeAttr(body.id)}">${cargo}</td>
        <td>${queueHtml}</td>
        <td data-testid="empire-lab-${escapeAttr(body.id)}">Lab ${fmt(body.researchLab ?? 0)}${body.aiConclave ? ` · Conclave ${fmt(body.aiConclave)}` : ""}${body.sensorArrayLevel ? ` · Scanner ${fmt(body.sensorArrayLevel)}` : ""}${body.jumpGateLevel ? ` · Bridge ${fmt(body.jumpGateLevel)}` : ""}</td>
        <td data-testid="empire-energy-${escapeAttr(body.id)}">${body.energyProduced != null || body.energyUsed != null ? `${fmt(Math.round(body.energyProduced ?? 0))} / ${fmt(Math.round(body.energyUsed ?? 0))}` : "—"}</td>
        ${arrange ? `<td>${colonyMoveButtonsHtml(body.id, "rail")}</td>` : ""}
      </tr>`;
    })
    .join("");

  const totals = bodies.reduce(
    (sum, body) => ({
      metal: sum.metal + body.resources.metal,
      crystal: sum.crystal + body.resources.crystal,
      deuterium: sum.deuterium + body.resources.deuterium,
    }),
    { metal: 0, crystal: 0, deuterium: 0 },
  );
  return `<section class="empire-overview" data-testid="empire-overview-strip" aria-label="Empire overview">
    <h3>Empire resources</h3>
    <p class="hint" data-testid="empire-body-count">${fmt(bodies.length)} ${bodies.length === 1 ? "world" : "worlds"} · ${fmt(bodies.filter((b) => !b.isMoon && !b.isMini).length)} planets · ${fmt(bodies.filter((b) => b.isMoon).length)} moons · ${fmt(bodies.filter((b) => b.isMini).length)} mini planets · ${fmt(bodies.reduce((n, b) => n + (b.shipTotal ?? 0), 0))} docked ships · ${fmt(bodies.reduce((n, b) => n + (b.defenseTotal ?? 0), 0))} defense units</p>
    <div class="empire-overview-totals" aria-label="Empire resource totals">
      <span><small>Metal</small><strong data-testid="empire-metal-total">${compactExactHtml(totals.metal)}</strong></span>
      <span><small>Crystal</small><strong data-testid="empire-crystal-total">${compactExactHtml(totals.crystal)}</strong></span>
      <span><small>Deuterium</small><strong data-testid="empire-deuterium-total">${compactExactHtml(totals.deuterium)}</strong></span>
    </div>
    ${researchLabel ? `<p class="hint">${researchLabel}</p>` : ""}
    <p class="hint"><a href="${escapeAttr(fleetHref)}" data-nav="fleet" data-testid="empire-open-logistics">Gather or spread resources</a> from the Fleet page.</p>
    <div class="empire-table-wrap">
      <table class="empire-table" data-testid="empire-table">
        ${header}
        <tbody>${rows}</tbody>
      </table>
    </div>
  </section>`;
}
/** Empire tab: the empire table for every commander, with arrange controls and fuller detail. */
export function empirePageHtml(view: PlayerView, busy: boolean): string {
  const table = empireTableHtml(view, busy, { always: true, arrange: true });
  return `<section class="panel empire-page" data-testid="empire-page">
    <h2>Empire</h2>
    ${table || `<p class="hint">No colonies to show yet.</p>`}
  </section>`;
}
