import type { CombatReport, CombatResolution, CombatRoundLog, FleetShips, DefenseStock } from "@starhold/game";
import { SHIP_ORDER, SHIPS, DEFENSE_ORDER, DEFENSES } from "@starhold/game";
import { escapeHtml } from "./render-escape";

export interface ReplayTimeline {
  rounds: CombatRoundLog[];
  hasDetailedRounds: boolean;
  startShips: { attacker: FleetShips; defender: FleetShips; defenses: DefenseStock };
  endShips: { attacker: FleetShips; defender: FleetShips; defenses: DefenseStock };
}

/** Build a timeline from a report or sim result. Legacy reports without roundLog become a 1-step summary. */
export function buildReplayTimeline(
  source: CombatReport | CombatResolution,
): ReplayTimeline {
  const isReport = "attackerBefore" in source;
  const roundLog = source.roundLog ?? [];
  const hasDetailed = roundLog.length > 0;

  if (isReport) {
    const report = source as CombatReport;
    return {
      rounds: hasDetailed ? roundLog : [],
      hasDetailedRounds: hasDetailed,
      startShips: {
        attacker: report.attackerBefore,
        defender: report.defenderBefore,
        defenses: report.defensesBefore,
      },
      endShips: {
        attacker: report.attackerAfter,
        defender: report.defenderAfter,
        defenses: report.defensesAfter,
      },
    };
  }
  // Sim result: synthesize minimal timeline if needed
  const res = source as CombatResolution;
  return {
    rounds: hasDetailed ? roundLog : [],
    hasDetailedRounds: hasDetailed,
    startShips: {
      attacker: {} as FleetShips, // caller should pass better data if available
      defender: {} as FleetShips,
      defenses: {} as DefenseStock,
    },
    endShips: {
      attacker: res.attackerAfter,
      defender: res.defenderAfter,
      defenses: res.defensesAfter,
    },
  };
}

function shipIcon(id: string, side: "atk" | "def", idx: number, alive: boolean): string {
  const color = side === "atk" ? "#4da6ff" : "#ff6b6b";
  const opacity = alive ? 1 : 0.25;
  const y = 40 + (idx % 8) * 28;
  const x = side === "atk" ? 40 + Math.floor(idx / 8) * 36 : 720 - 40 - Math.floor(idx / 8) * 36;
  return `<rect x="${x}" y="${y}" width="28" height="16" rx="2" fill="${color}" opacity="${opacity}" data-ship="${id}" />`;
}

export function battleReplaySvgHtml(timeline: ReplayTimeline, currentRound: number, reducedMotion: boolean): string {
  const rounds = timeline.hasDetailedRounds ? timeline.rounds : [];
  const totalRounds = Math.max(1, rounds.length || 1);
  const step = Math.min(currentRound, totalRounds);

  // Simple layout: group by type, show count badges
  const atkUnits: string[] = [];
  const defUnits: string[] = [];
  let i = 0;
  for (const id of SHIP_ORDER) {
    const n = timeline.startShips.attacker[id] ?? 0;
    if (n > 0) {
      atkUnits.push(`<g data-unit="${id}" data-count="${n}">${shipIcon(id, "atk", i, true)}<text x="54" y="${52 + (i % 8) * 28}" fill="#fff" font-size="10">${n}</text></g>`);
      i++;
    }
  }
  i = 0;
  for (const id of SHIP_ORDER) {
    const n = timeline.startShips.defender[id] ?? 0;
    if (n > 0) {
      defUnits.push(`<g data-unit="${id}">${shipIcon(id, "def", i, true)}<text x="680" y="${52 + (i % 8) * 28}" fill="#fff" font-size="10">${n}</text></g>`);
      i++;
    }
  }
  for (const id of DEFENSE_ORDER) {
    const n = timeline.startShips.defenses[id] ?? 0;
    if (n > 0) {
      defUnits.push(`<g data-unit="${id}">${shipIcon(id, "def", i, true)}<text x="680" y="${52 + (i % 8) * 28}" fill="#ffd166" font-size="10">${n}</text></g>`);
      i++;
    }
  }

  const beam = reducedMotion
    ? ""
    : `<line x1="120" y1="120" x2="640" y2="120" stroke="#7dffb3" stroke-width="3" opacity="0.8" class="volley" />`;

  return `
<svg class="battle-replay-svg" viewBox="0 0 800 280" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Battle replay round ${step}">
  <rect width="800" height="280" fill="#0b1220" />
  <text x="40" y="24" fill="#4da6ff" font-size="14">Attacker</text>
  <text x="680" y="24" fill="#ff6b6b" font-size="14">Defender</text>
  ${atkUnits.join("")}
  ${defUnits.join("")}
  ${beam}
  <text x="400" y="260" text-anchor="middle" fill="#c9d1d9" font-size="12">Round ${step} / ${totalRounds}</text>
</svg>`;
}

export function battleReplayModalHtml(
  timeline: ReplayTimeline,
  currentRound: number,
  playing: boolean,
  speed: 1 | 2,
  reducedMotion: boolean,
  outcomeLabel: string,
): string {
  const svg = battleReplaySvgHtml(timeline, currentRound, reducedMotion);
  const playLabel = playing ? "Pause" : "Play";
  return `
<div class="battle-replay-modal" data-testid="battle-replay-modal" role="dialog" aria-modal="true">
  <div class="battle-replay-inner">
    <header>
      <h3>Battle Replay</h3>
      <button type="button" class="battle-replay-close" data-testid="battle-replay-close" aria-label="Close">×</button>
    </header>
    ${svg}
    <div class="battle-replay-controls" data-testid="battle-replay-controls">
      <button type="button" data-action="play" data-testid="replay-play">${playLabel}</button>
      <button type="button" data-action="step" data-testid="replay-step">Step Round</button>
      <button type="button" data-action="speed" data-testid="replay-speed">${speed}x</button>
      <button type="button" data-action="skip" data-testid="replay-skip">Skip to Summary</button>
    </div>
    <footer class="battle-replay-banner" data-testid="battle-replay-banner">${escapeHtml(outcomeLabel)}</footer>
  </div>
</div>`;
}
