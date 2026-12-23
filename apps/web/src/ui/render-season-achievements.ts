import type { PlayerView, SeasonAchievementTrackView } from "@starhold/game";
import { fmt, fmtCompact } from "./format";
import { escapeHtml } from "./render-escape";

const SKIN_LABEL: Record<string, string> = {
  "drift-lane-pennant": "Drift lane pennant",
  "drift-lane-banner": "Drift lane banner",
  "ember-hull-rim": "Ember hull rim",
  "ember-hull-crown": "Ember hull crown",
  "ash-nest-band": "Ash nest band",
  "ash-nest-seal": "Ash nest seal",
  "veil-scar-mark": "Veil scar mark",
  "veil-scar-halo": "Veil scar halo",
};

export function seasonSkinLabel(skinId: string): string {
  const named = SKIN_LABEL[skinId];
  if (named) return named;
  if (skinId.startsWith("season-champion-")) return "Season champion";
  if (skinId.startsWith("season-contender-")) return "Season contender";
  return skinId
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function rewardLabel(tier: SeasonAchievementTrackView["tiers"][number]): string {
  if (tier.title) return tier.title;
  if (tier.skinId) return `Skin · ${seasonSkinLabel(tier.skinId)}`;
  return "Cosmetic";
}

function trackHtml(track: SeasonAchievementTrackView): string {
  const tiers = track.tiers
    .map((tier) => {
      const state = tier.unlocked ? "Unlocked" : `${fmtCompact(track.progress)} / ${fmtCompact(tier.target)}`;
      return `<li data-testid="season-achievement-${escapeHtml(track.id)}-${tier.tier}" data-unlocked="${tier.unlocked ? "1" : "0"}">
        <span>Tier ${fmt(tier.tier)} · ${escapeHtml(rewardLabel(tier))}</span>
        <span>${escapeHtml(state)}</span>
      </li>`;
    })
    .join("");
  return `<article class="season-board" data-testid="season-achievement-${escapeHtml(track.id)}">
    <h3>${escapeHtml(track.title)}</h3>
    <p class="hint">${escapeHtml(track.detail)}</p>
    <p data-testid="season-achievement-progress-${escapeHtml(track.id)}">${fmtCompact(track.progress)} this month</p>
    <ol class="season-list">${tiers}</ol>
  </article>`;
}

/** Season tracks with cosmetic tiers. Hidden when the view omits the board. */
export function seasonAchievementsHtml(view: PlayerView): string {
  const tracks = view.seasonLeaderboard.seasonAchievements ?? [];
  if (tracks.length === 0) return "";
  return `<section class="season-achievements" data-testid="season-achievements">
    <h3 class="subhead">Season achievements</h3>
    <p class="hint">Tiers unlock titles and planet skins only. They stay on the account after the month rolls.</p>
    <div class="season-boards">${tracks.map(trackHtml).join("")}</div>
  </section>`;
}
