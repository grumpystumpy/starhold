import { ART_CREDITS, type ArtCredit } from "./art-credits";
import { registerLazy } from "./lazy-slots";
import { escapeAttr, escapeHtml } from "./render-escape";

const GROUP_ORDER = ["original", "nasa"] as const;

const GROUP_TITLE: Record<(typeof GROUP_ORDER)[number], string> = {
  original: "Original Starhold plates",
  nasa: "Join backdrop",
};

function thumb(entry: ArtCredit): string {
  const wide = entry.group === "kenney-sky" || entry.group === "nasa";
  const width = entry.group === "kenney-sky" ? 320 : entry.group === "nasa" ? 240 : 48;
  const height = entry.group === "kenney-sky" ? 80 : entry.group === "nasa" ? 240 : 48;
  const loading = wide ? "eager" : "lazy";
  return `<img class="${wide ? "credits-wide" : "thumb"}" src="${escapeAttr(entry.path)}" alt="${escapeAttr(entry.alt)}" width="${width}" height="${height}" loading="${loading}" decoding="async" />`;
}

function entryHtml(entry: ArtCredit): string {
  return `<li class="credits-entry">
    ${thumb(entry)}
    <div>
      <p><strong>${escapeHtml(entry.alt)}</strong> <code>${escapeHtml(entry.path)}</code></p>
      <p>${escapeHtml(entry.attribution)}</p>
      <p>Author ${escapeHtml(entry.author)} · license ${escapeHtml(entry.license)} · <a href="${escapeAttr(entry.sourceUrl)}">${escapeHtml(entry.sourceUrl)}</a></p>
      <p>Source file ${escapeHtml(entry.sourceFile)}. Modified: ${escapeHtml(entry.modified)}</p>
    </div>
  </li>`;
}

/** In-game credits. NASA's required acknowledgement stays literal. */
export function creditsPageHtml(): string {
  const sections = GROUP_ORDER.map((group) => {
    const rows = ART_CREDITS.filter((entry) => entry.group === group);
    if (rows.length === 0) return "";
    return `<h3>${GROUP_TITLE[group]}</h3><ul class="credits-list">${rows.map(entryHtml).join("")}</ul>`;
  }).join("");
  return `
    <section class="panel" data-testid="credits-panel">
      <h2>Credits</h2>
      <p><a href="/" data-credits-back data-testid="credits-back">Back</a></p>
      <p>Pictures in Starhold are stored with the game. Catalog plates, resource chips, planet roster art, and empty-state pictures are original Starhold art in one painted steel family.</p>
      <h3>Retired packs, not in use</h3>
      <p data-testid="credits-retired-packs">Kenney ship and planet plates, Wenrexa building and turret sprites, and game-icons.net research glyphs are not in use. They were replaced by original Starhold plates. No Kenney logo is used.</p>
      <h3>NASA</h3>
      <p>Space photograph courtesy NASA (https://images.nasa.gov/) — Apollo 11 image AS11-44-6552, used under the NASA Media Usage Guidelines (https://www.nasa.gov/nasa-brand-center/images-and-media/). NASA does not endorse Starhold. No NASA logo is used.</p>
      <h3>Left unchanged</h3>
      <p>The signed-in space backdrop, the NASA join photograph, officer portraits, app icons, and the galaxy slot discs stay as they were. Cyan and violet lamps on Moon Bridge, the shield domes, and Graviton Barrier were kept.</p>
      ${sections}
    </section>`;
}

registerLazy("credits", { creditsPageHtml });
