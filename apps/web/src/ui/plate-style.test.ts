import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  BUILDING_ART,
  DEFENSE_ART,
  PLANET_ART,
  RESEARCH_ART,
  RESOURCE_ART,
  SHIP_ART,
  UI_ART,
} from "./assets";

const here = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.resolve(here, "../../public");

/** The three plates Micah named as the family. Tolerance is derived from these files. */
const REFERENCE_PATHS = [
  "/assets/buildings/chrono-lathe.webp",
  "/assets/ships/swarm-drone.webp",
  "/assets/ships/swarm-harvester.webp",
] as const;

/**
 * Kept painted plates whose cyan, violet, or near-black paint sits outside the
 * warm-grey reference band. Listed for Micah; not restyled in this pass.
 */
const BORDERLINE_PATHS = [
  "/assets/buildings/jump-gate.webp",
  "/assets/buildings/salvage-yard.webp",
  "/assets/defenses/crown-aegis.webp",
  "/assets/defenses/halo-projector.webp",
  "/assets/defenses/ion-sheath.webp",
  "/assets/defenses/shield-dome.webp",
  "/assets/defenses/void-ward.webp",
  "/assets/ships/vein-anchor.webp",
  "/assets/ships/world-eater.webp",
] as const;

interface PlateStats {
  sat: number;
  warm: number;
  L10: number;
  L50: number;
  L90: number;
  width: number;
  height: number;
  corners: number[];
  mean: [number, number, number];
  blueShare: number;
  greenShare: number;
  redShare: number;
}

async function plateStats(assetPath: string): Promise<PlateStats> {
  const disk = path.join(publicRoot, assetPath.replace(/^\//, ""));
  const { data, info } = await sharp(disk).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  let n = 0;
  let sat = 0;
  let warm = 0;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let blue = 0;
  let green = 0;
  let red = 0;
  const lums: number[] = [];
  for (let i = 0; i < data.length; i += channels) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const a = data[i + 3] ?? 0;
    if (a <= 16) continue;
    n += 1;
    const rf = r / 255;
    const gf = g / 255;
    const bf = b / 255;
    const mx = Math.max(rf, gf, bf);
    const mn = Math.min(rf, gf, bf);
    const s = mx === 0 ? 0 : (mx - mn) / mx;
    sat += s;
    lums.push(0.2126 * rf + 0.7152 * gf + 0.0722 * bf);
    if (r > g + 8 && g >= b - 5 && r > 70 && s > 0.22) warm += 1;
    sr += r;
    sg += g;
    sb += b;
    if (b > r + 12 && b > g) blue += 1;
    if (g > r + 8 && g > b) green += 1;
    if (r > g + 12 && r > b) red += 1;
  }
  lums.sort((a, b) => a - b);
  const pct = (p: number) => lums[Math.min(lums.length - 1, Math.round(p * (lums.length - 1)))] ?? 0;
  const corner = (x: number, y: number) => data[(y * width + x) * channels + 3] ?? 0;
  return {
    sat: n ? sat / n : 0,
    warm: n ? warm / n : 0,
    L10: pct(0.1),
    L50: pct(0.5),
    L90: pct(0.9),
    width,
    height,
    corners: [corner(0, 0), corner(width - 1, 0), corner(0, height - 1), corner(width - 1, height - 1)],
    mean: n ? [sr / n, sg / n, sb / n] : [0, 0, 0],
    blueShare: n ? blue / n : 0,
    greenShare: n ? green / n : 0,
    redShare: n ? red / n : 0,
  };
}

function farBand(values: number[]): { lo: number; hi: number } {
  const min = Math.min(...values);
  const max = Math.max(...values);
  // Four times the reference spread. Floor the spread so three near-identical
  // references do not collapse the band to a single point.
  const spread = Math.max(max - min, 0.02);
  return { lo: min - 4 * spread, hi: max + 4 * spread };
}

const FAMILY_PATHS = [
  ...Object.values(BUILDING_ART),
  ...Object.values(SHIP_ART),
  ...Object.values(DEFENSE_ART),
  ...Object.values(RESEARCH_ART),
  ...Object.values(PLANET_ART),
  ...Object.values(UI_ART),
];

describe("plate style", () => {
  it("keeps every catalog art path on disk", () => {
    const maps = [
      BUILDING_ART,
      SHIP_ART,
      DEFENSE_ART,
      RESEARCH_ART,
      RESOURCE_ART,
      PLANET_ART,
      UI_ART,
    ];
    for (const map of maps) {
      for (const assetPath of Object.values(map)) {
        const disk = path.join(publicRoot, assetPath.replace(/^\//, ""));
        assert.equal(existsSync(disk), true, `missing ${assetPath}`);
      }
    }
  });

  it("keeps catalog plates inside the Nano Production reference range", async () => {
    const refs = await Promise.all(REFERENCE_PATHS.map((assetPath) => plateStats(assetPath)));
    const bands = {
      sat: farBand(refs.map((row) => row.sat)),
      warm: farBand(refs.map((row) => row.warm)),
      L10: farBand(refs.map((row) => row.L10)),
      L50: farBand(refs.map((row) => row.L50)),
      L90: farBand(refs.map((row) => row.L90)),
    };
    const outside: string[] = [];
    for (const assetPath of FAMILY_PATHS) {
      const row = await plateStats(assetPath);
      assert.deepEqual(row.corners, [0, 0, 0, 0], `${assetPath} corners are not transparent`);
      const keys = ["sat", "warm", "L10", "L50", "L90"] as const;
      const drifted = keys.some((key) => row[key] < bands[key].lo || row[key] > bands[key].hi);
      if (drifted) outside.push(assetPath);
    }
    assert.deepEqual([...outside].sort(), [...BORDERLINE_PATHS].sort());
    for (const assetPath of BORDERLINE_PATHS) {
      assert.equal(FAMILY_PATHS.includes(assetPath), true, assetPath);
    }
  });

  it("keeps resource chips readable by color at icon size", async () => {
    const metal = await plateStats(RESOURCE_ART.metal);
    const crystal = await plateStats(RESOURCE_ART.crystal);
    const deuterium = await plateStats(RESOURCE_ART.deuterium);
    const energy = await plateStats(RESOURCE_ART.energy);
    assert.ok(metal.sat < 0.28, `metal sat ${metal.sat}`);
    assert.ok(metal.greenShare < 0.2 && metal.redShare < 0.25, "metal should stay grey");
    assert.ok(crystal.blueShare > 0.5, `crystal blue share ${crystal.blueShare}`);
    assert.ok(crystal.mean[2] > crystal.mean[0] + 20, "crystal should read blue");
    assert.ok(deuterium.greenShare > 0.4, `deuterium green share ${deuterium.greenShare}`);
    assert.ok(deuterium.mean[1] > deuterium.mean[0] && deuterium.mean[1] > deuterium.mean[2]);
    assert.ok(energy.redShare > 0.2, `energy red share ${energy.redShare}`);
    assert.ok(energy.mean[0] > energy.mean[1] && energy.mean[1] > energy.mean[2], "energy should read amber");
    for (const row of [metal, crystal, deuterium, energy]) {
      assert.equal(row.width, 96);
      assert.equal(row.height, 96);
      assert.deepEqual(row.corners, [0, 0, 0, 0]);
    }
  });
});
