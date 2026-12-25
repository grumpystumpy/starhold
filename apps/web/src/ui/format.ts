import { formatDuration, type Resources } from "@starhold/game";

/** Full number with thousands separators. No compact k/M/B rounding. */
export function fmtExact(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const abs = Math.floor(Math.abs(n));
  const grouped = String(abs).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${grouped}`;
}

/** Exact stock, cap, and hourly income for the resource-bar popover. */
export function exactResourceLine(
  amount: number,
  cap: number,
  perHour: number,
): string {
  const hourly =
    perHour < 0 ? `${fmtExact(perHour)}/h` : `+${fmtExact(perHour)}/h`;
  return `${fmtExact(amount)} stock · cap ${fmtExact(cap)} · ${hourly}`;
}

/** Shared display formatter — universal floored compact number formatting. */
export function fmt(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const abs = Math.floor(Math.abs(n));
  if (abs < 1000) return `${sign}${abs}`;

  const tiers: Array<[number, string]> = [
    [1_000_000_000_000, "T"],
    [1_000_000_000, "B"],
    [1_000_000, "M"],
    [1_000, "k"],
  ];
  for (const [base, suffix] of tiers) {
    if (abs >= base) {
      const tenths = Math.floor(abs / (base / 10));
      const whole = Math.floor(tenths / 10);
      const frac = tenths % 10;
      return frac === 0
        ? `${sign}${whole}${suffix}`
        : `${sign}${whole}.${frac}${suffix}`;
    }
  }
  return `${sign}${abs}`;
}

/** Compact figure with the exact grouped value on hover, focus, and tap title. */
export function compactExactHtml(n: number): string {
  return `<span class="compact-exact" title="${fmtExact(n)}" tabindex="0">${fmt(n)}</span>`;
}

/** Compact point totals rounded to one decimal place with half-up rounding. */
export function fmtCompact(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const abs = Math.floor(Math.abs(n));
  if (abs < 1000) return `${sign}${abs}`;

  const tiers: Array<[number, string]> = [
    [1_000_000_000_000, "T"],
    [1_000_000_000, "B"],
    [1_000_000, "M"],
    [1_000, "K"],
  ];
  let tierIndex = tiers.findIndex(([base]) => abs >= base);
  let [base, suffix] = tiers[tierIndex]!;
  let tenths = Math.floor(abs / (base / 10) + 0.5);
  if (tenths >= 10_000 && tierIndex > 0) {
    [base, suffix] = tiers[--tierIndex]!;
    tenths = Math.floor(abs / (base / 10) + 0.5);
  }
  const whole = Math.floor(tenths / 10);
  const frac = tenths % 10;
  return frac === 0
    ? `${sign}${whole}${suffix}`
    : `${sign}${whole}.${frac}${suffix}`;
}

export function fmtCost(cost: Resources): string {
  const parts: string[] = [];
  if (cost.metal) parts.push(`${fmt(cost.metal)} metal`);
  if (cost.crystal) parts.push(`${fmt(cost.crystal)} crystal`);
  if (cost.deuterium) parts.push(`${fmt(cost.deuterium)} deut`);
  return parts.join(" · ") || "free";
}

export function fmtCoords(c: { galaxy: number; system: number; slot: number }): string {
  return `${c.galaxy}:${c.system}:${c.slot}`;
}

export function fmtCoordsLink(c: {
  galaxy: number;
  system: number;
  slot: number;
}): string {
  const text = fmtCoords(c);
  return `<a href="/galaxy?galaxy=${c.galaxy}&amp;system=${c.system}" class="coord-link" data-galaxy-coords="${text}" data-testid="coord-link-${c.galaxy}-${c.system}-${c.slot}">${text}</a>`;
}

export function remainingSeconds(completesAt: number, now: number): number {
  return Math.max(0, Math.ceil((completesAt - now) / 1000));
}

/**
 * Shared duration formatter: only the units a duration needs, e.g.
 * "2d, 4h, 32m, 20s" or "10s". Zero units are dropped. Fractional seconds
 * round up, matching remainingSeconds, so a countdown never shows 0s while
 * time remains. 0, negative, and non-finite values show "0s".
 */
export function fmtEta(seconds: number): string {
  return formatDuration(seconds);
}

/** Skill / id labels: underscores → spaces for display. */
export function fmtLabel(raw: string): string {
  return raw.replace(/_/g, " ");
}

/** Format percentage for bonus descriptions (e.g. 2.5% or 2.0%). */
export function fmtBonusPct(pct: number): string {
  const rounded = Math.round(pct * 10) / 10;
  return `${rounded.toFixed(1)}%`;
}
