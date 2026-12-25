# Starhold UI assets

Original painted plates plus the NASA join photograph. **Not** scraped or copied from OGame, Gameforge, or other proprietary games. Full credits are in `docs/ART_CREDITS.md` and the in-game Credits page.

## License / source

| Field | Value |
|-------|--------|
| Catalog plates | Original Starhold art. Same license as the repo. |
| Signed-in space backdrop | Original Starhold SVG starfield. |
| Join backdrop | NASA Apollo 11 photograph AS11-44-6552. Acknowledge NASA. No NASA logo. |
| Style | Painted three-quarter steel miniatures. See the style spec in `docs/ART_CREDITS.md`. |
| Formats | WebP plates, one SVG starfield |

Kenney, Wenrexa, and game-icons.net files are not in use.

## Layout

| Folder | Contents |
|--------|----------|
| `buildings/` | Mines, stores, yard, lab, lunar and sensor plates, plus the later Starhold buildings. |
| `ships/` | Every hull, including the early ladder, late hulls, and swarm ships. |
| `planets/` | Roster plates for the join screen and `PLANET_ART`. Galaxy slots still use `/planet-art/`. |
| `defenses/` | Turrets and the shield plates. |
| `research/` | Painted device plates for every research row. |
| `backgrounds/` | Original Starhold space SVG for signed-in pages, and the NASA join backdrop. Full-bleed only. |
| `resources/` | Metal, crystal, deuterium, and energy chips. |
| `ui/` | Empty hangar, messages, alliances, and orbit plates |

Filenames are kebab-case and mapped in `apps/web/src/ui/assets.ts`.
