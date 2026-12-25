import type { PlayerView } from "@starhold/game";
import { fmt, fmtCompact, fmtEta } from "./format";

/** Shared by the seasons page, the fleet-events strip, and galaxy event copy. */
export function formatBossCountdown(until: number, now: number): string {
  return fmtEta((until - now) / 1000);
}

/** Latest boss strike, for the seasons panel and the events card. */
export function bossDamageCallout(view: PlayerView): string {
  const report = (view.reports ?? []).find(
    (row) => typeof row.bossDamage === "number" && row.bossDamage > 0,
  );
  if (!report || report.bossDamage == null) return "";
  return `<p class="hint" data-testid="pirate-boss-report">Last strike destroyed ${fmtCompact(report.bossDamage)} in hull value.</p>`;
}
