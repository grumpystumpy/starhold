import {
  expeditionLogbookOf,
  type AchievementView,
  type DailyChestMilestoneState,
  type DailyChestView,
  type GoalCadence,
  type GoalRewardView,
  type GoalView,
  type PlayerView,
} from "@starhold/game";
import { fmt } from "./format";
import { escapeAttr, escapeHtml } from "./render-escape";
import { onboardingGoalsHtml } from "./render-onboarding";

/** Reward line for a goal. Numbers use thousands separators. */
export function goalRewardText(reward: GoalRewardView): string {
  if (reward.starshards > 0) {
    return `${fmt(reward.starshards)} Starshards`;
  }
  const parts: string[] = [];
  if (reward.metal) parts.push(`${fmt(reward.metal)} metal`);
  if (reward.crystal) parts.push(`${fmt(reward.crystal)} crystal`);
  if (reward.deuterium) parts.push(`${fmt(reward.deuterium)} deuterium`);
  return parts.join(" · ") || "none";
}

function goalsFor(goals: GoalView[], cadence: GoalCadence): GoalView[] {
  switch (cadence) {
    case "daily":
      return goals.filter((goal) => goal.cadence === "daily");
    case "weekly":
      return goals.filter((goal) => goal.cadence === "weekly");
    default: {
      const _exhaustive: never = cadence;
      return _exhaustive;
    }
  }
}

function goalRow(goal: GoalView, busy: boolean): string {
  const pct =
    goal.target <= 0
      ? 0
      : Math.max(0, Math.min(100, Math.round((goal.progress / goal.target) * 100)));
  const reward = goalRewardText(goal.reward);
  const status = goal.claimed
    ? "Claimed"
    : goal.progress >= goal.target
      ? "Ready"
      : "In progress";
  const canClaim = !busy && !goal.claimed && goal.progress >= goal.target;
  return `<li class="goal-row" data-testid="goal-${escapeAttr(goal.id)}">
    <div class="goal-copy">
      <strong>${escapeHtml(goal.title)}</strong>
      <span class="hint">${escapeHtml(goal.detail)}</span>
      <div class="goal-meter" role="meter" aria-valuemin="0" aria-valuemax="${goal.target}" aria-valuenow="${goal.progress}" aria-label="${escapeAttr(goal.title)}">
        <span style="width:${pct}%"></span>
      </div>
      <span class="hint" data-testid="goal-progress-${escapeAttr(goal.id)}">${fmt(goal.progress)} / ${fmt(goal.target)}</span>
    </div>
    <div class="goal-actions">
      <span class="hint" data-testid="goal-reward-${escapeAttr(goal.id)}">${escapeHtml(reward)}</span>
      <span class="hint" data-testid="goal-status-${escapeAttr(goal.id)}">${status}</span>
      <button type="button" data-claim-goal="${escapeAttr(goal.id)}" data-testid="claim-goal-${escapeAttr(goal.id)}" ${canClaim ? "" : "disabled"}>Claim</button>
    </div>
  </li>`;
}

function goalSection(
  title: string,
  hint: string,
  testId: string,
  rows: GoalView[],
  busy: boolean,
  hintTestId: string,
  lead = "",
): string {
  const body =
    rows.length > 0
      ? rows.map((goal) => goalRow(goal, busy)).join("")
      : `<li class="hint">No goals in this period.</li>`;
  return `<section class="panel" data-testid="${testId}">
    <h2>${escapeHtml(title)}</h2>
    <p class="hint" data-testid="${hintTestId}">${escapeHtml(hint)}</p>
    ${lead}
    <ul class="goal-list">${body}</ul>
  </section>`;
}

function readyRewardCount(view: PlayerView): number {
  let ready = 0;
  for (const goal of view.goals ?? []) {
    if (!goal.claimed && goal.progress >= goal.target) ready += 1;
  }
  for (const step of view.onboarding?.steps ?? []) {
    if (step.completed && !step.claimed) ready += 1;
  }
  for (const milestone of view.dailyChest?.milestones ?? []) {
    if (milestone.state === "ready") ready += 1;
  }
  return ready;
}

function claimAllHtml(view: PlayerView, busy: boolean): string {
  const ready = readyRewardCount(view);
  if (ready <= 0) return "";
  const label = `Claim all (${ready} ready)`;
  return `<p class="claim-all-rewards">
    <button type="button" data-claim-all-rewards="1" data-testid="claim-all-rewards" ${busy ? "disabled" : ""}>${escapeHtml(label)}</button>
  </p>`;
}

function chestStateLabel(state: DailyChestMilestoneState): string {
  switch (state) {
    case "locked":
      return "Locked";
    case "ready":
      return "Ready";
    case "claimed":
      return "Claimed";
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}

function dailyChestHtml(chest: DailyChestView | undefined, busy: boolean): string {
  if (!chest) return "";
  const cap = chest.cap > 0 ? chest.cap : 100;
  const pct = Math.max(0, Math.min(100, Math.round((chest.points / cap) * 100)));
  const markers = chest.milestones.map((milestone) => {
    const points = String(milestone.points);
    const canClaim = !busy && milestone.state === "ready";
    return `<li class="daily-chest-marker daily-chest-${escapeAttr(milestone.state)}" data-testid="daily-chest-${escapeAttr(points)}" data-chest-state="${escapeAttr(milestone.state)}">
      <strong>${escapeHtml(points)}</strong>
      <span class="hint" data-testid="daily-chest-reward-${escapeAttr(points)}">${escapeHtml(goalRewardText(milestone.reward))}</span>
      <span class="hint" data-testid="daily-chest-state-${escapeAttr(points)}">${chestStateLabel(milestone.state)}</span>
      <button type="button" data-claim-chest="${escapeAttr(points)}" data-testid="claim-chest-${escapeAttr(points)}" ${canClaim ? "" : "disabled"}>Claim</button>
    </li>`;
  }).join("");
  return `<div class="daily-chest" data-testid="daily-chest">
    <h3>Daily bonus chest</h3>
    <p class="hint">${escapeHtml(String(chest.pointsPerGoal))} points for each finished daily goal. Claim each chest once today.</p>
    <div data-testid="daily-chest-bar">
      <p data-testid="daily-chest-points">${fmt(chest.points)} / ${fmt(cap)} points</p>
      <div class="goal-meter daily-chest-meter" role="meter" aria-valuemin="0" aria-valuemax="${cap}" aria-valuenow="${Math.floor(chest.points)}" aria-label="Daily chest points">
        <span style="width:${pct}%"></span>
      </div>
    </div>
    <ul class="daily-chest-markers">${markers}</ul>
  </div>`;
}

function achievementRow(row: AchievementView): string {
  const pct =
    row.target <= 0
      ? 0
      : Math.max(0, Math.min(100, Math.round((row.progress / row.target) * 100)));
  const stateClass = row.unlocked ? "achievement-unlocked" : "achievement-locked";
  const status = row.unlocked ? "Unlocked" : "Locked";
  const meter = row.showProgress
    ? `<div class="goal-meter" role="meter" aria-valuemin="0" aria-valuemax="${row.target}" aria-valuenow="${row.progress}" aria-label="${escapeAttr(row.title)}">
        <span style="width:${pct}%"></span>
      </div>
      <span class="hint" data-testid="achievement-progress-${escapeAttr(row.id)}">${fmt(row.progress)} / ${fmt(row.target)}</span>`
    : "";
  const note = row.note
    ? `<span class="hint" data-testid="achievement-note-${escapeAttr(row.id)}">${escapeHtml(row.note)}</span>`
    : "";
  return `<li class="goal-row ${stateClass}" data-testid="achievement-${escapeAttr(row.id)}">
    <div class="goal-copy">
      <strong>${escapeHtml(row.title)}</strong>
      <span class="hint">${escapeHtml(row.detail)}</span>
      ${meter}
      ${note}
    </div>
    <div class="goal-actions">
      <span class="hint" data-testid="achievement-reward-${escapeAttr(row.id)}">${fmt(row.starshards)} Starshards</span>
      <span class="hint" data-testid="achievement-status-${escapeAttr(row.id)}">${status}</span>
    </div>
  </li>`;
}

function achievementsBoard(rows: AchievementView[] | undefined): string {
  const body =
    rows && rows.length > 0
      ? rows.map((row) => achievementRow(row)).join("")
      : `<li class="hint">No achievements on this view.</li>`;
  return `<section class="panel" id="achievements" data-testid="achievements-board">
    <h2>Achievements</h2>
    <p class="hint">One-time. Each Starshard reward is paid once when you reach it.</p>
    <ul class="goal-list">${body}</ul>
  </section>`;
}

const GOAL_WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

type GoalClock = { clock: string; weekday: string; dateKey: string };

function playerTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Next 00:00 UTC strictly after `now`, or the next Monday 00:00 UTC. */
export function nextGoalResetAt(cadence: GoalCadence, now: number): number {
  const date = new Date(now);
  switch (cadence) {
    case "daily":
      return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
    case "weekly": {
      const day = date.getUTCDay();
      let days = (8 - day) % 7;
      if (days === 0) days = 7;
      return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days);
    }
    default: {
      const _exhaustive: never = cadence;
      return _exhaustive;
    }
  }
}

function clockInZone(ts: number, timeZone: string): GoalClock | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "long",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "numeric",
      minute: "2-digit",
      hourCycle: "h12",
      timeZoneName: "short",
    }).formatToParts(new Date(ts));
    const value = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((part) => part.type === type)?.value ?? "";
    const hour = value("hour");
    const minute = value("minute");
    const dayPeriod = value("dayPeriod");
    const zoneName = value("timeZoneName");
    const weekday = value("weekday");
    const year = value("year");
    const month = value("month");
    const day = value("day");
    if (!hour || !minute || !zoneName || !weekday || !year || !month || !day) return null;
    const clock = dayPeriod
      ? `${hour}:${minute} ${dayPeriod} ${zoneName}`
      : `${hour}:${minute} ${zoneName}`;
    return { clock, weekday, dateKey: `${year}-${month}-${day}` };
  } catch {
    return null;
  }
}

function manualUtcClock(ts: number): GoalClock {
  const date = new Date(ts);
  let hour = date.getUTCHours();
  const period = hour >= 12 ? "PM" : "AM";
  hour %= 12;
  if (hour === 0) hour = 12;
  const minute = String(date.getUTCMinutes()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return {
    clock: `${hour}:${minute} ${period} UTC`,
    weekday: GOAL_WEEKDAYS[date.getUTCDay()] ?? "Sunday",
    dateKey: `${date.getUTCFullYear()}-${month}-${day}`,
  };
}

function formatResetLead(ms: number): string {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${secs}s`;
}

/** Next UTC reset as a local clock. Pass `timeZone` and `now` to pin a test. */
export function formatGoalResetHint(
  cadence: GoalCadence,
  now: number,
  timeZone?: string,
  options?: { countdown?: boolean },
): string {
  const instant = nextGoalResetAt(cadence, now);
  const zone = timeZone || playerTimeZone();
  const local = clockInZone(instant, zone);
  const utc = clockInZone(instant, "UTC") ?? manualUtcClock(instant);
  const shown = local ?? utc;
  const differentDay = shown.dateKey !== utc.dateKey;
  const withWeekday = cadence === "weekly" || differentDay;
  const when = withWeekday
    ? `Resets at ${shown.clock} on ${shown.weekday}`
    : `Resets at ${shown.clock}`;
  const whose = local ? "(your time)" : "(UTC)";
  const lead = options?.countdown === true ? `, in ${formatResetLead(instant - now)}` : "";
  const sentence = `${when} ${whose}${lead}.`;
  switch (cadence) {
    case "daily":
      return `${sentence} Progress from flights that resolve while you are away counts in the open day.`;
    case "weekly":
      return `${sentence} Weekly counters stay when the day rolls.`;
    default: {
      const _exhaustive: never = cadence;
      return _exhaustive;
    }
  }
}

function expeditionLogbookHtml(view: PlayerView): string {
  const book = expeditionLogbookOf(view.player);
  const modules = (view.activeItemBuffs ?? [])
    .filter(
      (buff) =>
        (buff.category === "buff_mine" || buff.category === "buff_shipyard") &&
        buff.remainingMs > 0,
    )
    .map((buff) => {
      const label =
        buff.category === "buff_mine"
          ? `+${fmt(buff.bonus)}% mine output`
          : `+${fmt(buff.bonus)}% shipyard speed`;
      const until = new Date(buff.expiresAt).toISOString().replace(/\.\d{3}Z$/, "Z");
      return `<li data-testid="logbook-active-${escapeAttr(buff.category)}">${escapeHtml(label)} until ${escapeHtml(until)}</li>`;
    })
    .join("");
  return `<section class="panel" data-testid="expedition-logbook">
    <h2>Expedition logbook</h2>
    <ul class="goal-list">
      <li data-testid="logbook-total">Expeditions ${fmt(book.total)}</li>
      <li data-testid="logbook-resources">Resources found ${fmt(book.resourcesFound)}</li>
      <li data-testid="logbook-ships">Ships found ${fmt(book.shipsFound)}</li>
      <li data-testid="logbook-modules">Modules found ${fmt(book.modulesFound)}</li>
      <li data-testid="logbook-ambushes">Ambushes ${fmt(book.ambushes)}</li>
      <li data-testid="logbook-black-holes">Black holes ${fmt(book.blackHoles)}</li>
      <li data-testid="logbook-best-haul">Best haul ${fmt(book.bestHaul)}</li>
      ${modules}
    </ul>
  </section>`;
}

export function goalsPageHtml(view: PlayerView, busy: boolean, timeZone?: string): string {
  const goals = view.goals ?? [];
  const now = typeof view.now === "number" && Number.isFinite(view.now) ? view.now : Date.now();
  return `<div data-testid="goals-panel">
    ${claimAllHtml(view, busy)}
    ${onboardingGoalsHtml(view, busy)}
    ${expeditionLogbookHtml(view)}
    <p class="hint"><a href="#achievements" data-testid="goals-achievements-link">Achievements</a></p>
    ${goalSection(
      "Today",
      formatGoalResetHint("daily", now, timeZone),
      "goals-daily",
      goalsFor(goals, "daily"),
      busy,
      "goals-daily-reset",
      dailyChestHtml(view.dailyChest, busy),
    )}
    ${goalSection(
      "This week",
      formatGoalResetHint("weekly", now, timeZone),
      "goals-weekly",
      goalsFor(goals, "weekly"),
      busy,
      "goals-weekly-reset",
    )}
    ${achievementsBoard(view.achievements)}
  </div>`;
}
