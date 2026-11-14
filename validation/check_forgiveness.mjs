// Check 8: the forgiveness map against the page's own engine.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//
// The map is computed offline by pipeline/make_forgiveness_map.py (Python, numba).
// Here random cells of the map are recomputed with the browser engine: its own
// terrain horizon, its own Sun and Earth tables and its own slip sweep. The two
// codes share no lines, so agreement means both follow the same definitions.
//   node validation/check_forgiveness.mjs [cells per region]
import { readFileSync, writeFileSync } from 'node:fs';

import { Horizon } from '../src/engine/horizon.js';
import { makeSite } from '../src/engine/sky.js';
import { Grid, TileSet, terrainHorizon, unproject } from '../src/engine/terrain.js';
import { slipSweep } from '../src/engine/timeline.js';
import { loadEphemerisFromDisk, readJson } from '../tests/helpers.mjs';

const root = new URL('..', import.meta.url);
const CELLS = Number(process.argv[2] || 12);
const eph = loadEphemerisFromDisk();

function bytes(rel) {
  const b = readFileSync(new URL(rel, root));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}
const manifest = readJson('data/terrain/manifest.json');
const grid = (g) => new Grid(new Int16Array(bytes('data/terrain/' + g.file)), g.n, g.pixel_m, g.x0, g.y0);
const tileSet = (meta) => new TileSet(meta, async (name) => new Uint16Array(bytes('data/terrain/' + meta.folder + name)));
const terrain = {
  manifest,
  tiles: tileSet(manifest.tiles),
  tiles20: manifest.tiles20 ? tileSet(manifest.tiles20) : null,
  mid: grid(manifest.mid),
  far: grid(manifest.far),
  use: manifest.use,
};

let seed = 7;
function rand() {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
}

const t0 = Date.parse('2026-12-01T00:00:00Z') / 1000;
const rows = [];
for (const region of ['pole', 'mons-mouton']) {
  let meta;
  try {
    meta = readJson(`data/forgiveness/${region}.json`);
  } catch {
    continue;
  }
  const data = new Uint8Array(bytes(`data/forgiveness/${region}.bin`));
  const g = meta.grid;
  const nn = g.n * g.n;
  for (let i = 0; i < CELLS; i++) {
    const r = Math.floor(rand() * g.n);
    const c = Math.floor(rand() * g.n);
    const x = g.x0 + (c + 0.5) * g.step_m;
    const y = g.y0 - (r + 0.5) * g.step_m;
    const p = unproject(x, y);
    let hz;
    try {
      hz = await terrainHorizon(terrain, p.lat, p.lon, 2, 720);
    } catch {
      continue; // outside the browser's terrain
    }
    const site = makeSite(p.lat, p.lon, hz.groundM, 2);
    const horizon = new Horizon(hz.horizonDeg);
    for (const [mi, days] of [[1, 14], [2, 30]]) {
      const sw = slipSweep(eph, site, horizon, t0, t0 + 364 * 86400, 86400, days * 86400, 1800);
      const pct = (key, lim) => Math.round((100 * sw[key].filter((v) => v <= lim).length) / sw.t.length);
      const ours = [pct('longestNeitherH', 50), pct('longestDarkH', 85), pct('longestDarkH', 150)];
      const map = [0, 1, 2].map((li) => data[(mi * 3 + li) * nn + r * g.n + c]);
      rows.push({ region, r, c, lat: p.lat, lon: p.lon, days, engine: ours, map });
    }
    if (terrain.tiles.tiles.size > 40) terrain.tiles.tiles.clear();
  }
}
let worst = 0;
const diffs = [];
for (const x of rows) {
  for (let k = 0; k < 3; k++) {
    const d = Math.abs(x.engine[k] - x.map[k]);
    diffs.push(d);
    worst = Math.max(worst, d);
  }
}
diffs.sort((a, b) => a - b);
const summary = {
  made: new Date().toISOString().slice(0, 16) + 'Z',
  cells: rows.length / 2,
  comparisons: diffs.length,
  medianDifferencePoints: diffs[Math.floor(diffs.length / 2)],
  within5Points: Number((diffs.filter((d) => d <= 5).length / diffs.length).toFixed(3)),
  worstDifferencePoints: worst,
};
writeFileSync(new URL('./result_forgiveness_check.json', import.meta.url), JSON.stringify({ summary, rows }, null, 1));
for (const x of rows.slice(0, 12)) {
  console.log(`${x.region.padEnd(11)} ${x.days} d  engine ${x.engine.join('/')}%  map ${x.map.join('/')}%`);
}
console.log(summary);
