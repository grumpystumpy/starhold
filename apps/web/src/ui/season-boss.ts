import type { PlayerView } from "@starhold/game";
import { fmt, fmtCompact, fmtEta } from "./format";

/** Shared by the seasons page, the fleet-events strip, and galaxy event copy. */
export function formatBossCountdown(until: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days > 0) return `${fmt(days)}d ${fmt(hours)}h`;
  if (hours > 0) return `${fmt(hours)}h ${fmt(minutes)}m`;
  return fmtEta(seconds);
}

/** Latest boss strike, for the seasons panel and the events card. */
export function bossDamageCallout(view: PlayerView): string {
  const report = (view.reports ?? []).find(
    (row) => typeof row.bossDamage === "number" && row.bossDamage > 0,
  );
  if (!report || report.bossDamage == null) return "";
  return `<p class="hint" data-testid="pirate-boss-report">Last strike destroyed ${fmtCompact(report.bossDamage)} in hull value.</p>`;
}
