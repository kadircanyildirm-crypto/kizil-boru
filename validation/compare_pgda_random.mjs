// Check 6: the same long-term comparison as compare_pgda.mjs, but at random points,
// so the result does not depend on the few sites we happened to choose.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//
// Step 1 (this file): pick random points within 140 km of the south pole, work out
// the terrain horizon of each the way the page does, and count the share of hourly
// steps over 18.6 years with any part of the Sun, and of the Earth, in view.
// Step 2 (compare_pgda_random.py): read NASA's map values at the same points and
// compare.
//   node validation/compare_pgda_random.mjs [number of points]
import { readFileSync, writeFileSync } from 'node:fs';

import { Horizon } from '../src/engine/horizon.js';
import { makeSite } from '../src/engine/sky.js';
import { Grid, TileSet, terrainHorizon, unproject } from '../src/engine/terrain.js';
import { stateAt } from '../src/engine/timeline.js';
import { loadEphemerisFromDisk, readJson } from '../tests/helpers.mjs';

const root = new URL('..', import.meta.url);
const N = Number(process.argv[2] || 150);
const RADIUS_M = 140000;
const T0 = Date.parse('2021-01-01T00:00:00Z') / 1000;
const STEPS = Math.round(18.6 * 365.25 * 24);

function bytes(rel) {
  const b = readFileSync(new URL(rel, root));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}

const manifest = readJson('data/terrain/manifest.json');
const grid = (g) => new Grid(new Int16Array(bytes('data/terrain/' + g.file)), g.n, g.pixel_m, g.x0, g.y0);
const terrain = {
  manifest,
  tiles: new TileSet(manifest.tiles, async (name) => new Uint16Array(bytes('data/terrain/' + manifest.tiles.folder + name))),
  mid: grid(manifest.mid),
  far: grid(manifest.far),
  use: manifest.use,
};
const eph = loadEphemerisFromDisk();

// Small seeded random generator, so the same points come out every time.
let seed = 20261114;
function rand() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function shares(site, horizon) {
  let sun = 0;
  let earth = 0;
  for (let i = 0; i < STEPS; i++) {
    const s = stateAt(eph, site, horizon, T0 + i * 3600);
    if (s.sun.overHorizon > 0) sun++;
    if (s.earth.fraction > 0) earth++;
  }
  return [sun / STEPS, earth / STEPS];
}

const points = [];
const started = Date.now();
for (let i = 0; i < N; i++) {
  const r = RADIUS_M * Math.sqrt(rand());
  const a = 2 * Math.PI * rand();
  const x = r * Math.sin(a);
  const y = r * Math.cos(a);
  const p = unproject(x, y);
  const row = { x, y, lat: p.lat, lon: p.lon, ours: {} };
  for (const mast of [0, 2]) {
    const hz = await terrainHorizon(terrain, p.lat, p.lon, mast, 360);
    row.groundM = hz.groundM;
    const [sun, earth] = shares(makeSite(p.lat, p.lon, hz.groundM, mast), new Horizon(hz.horizonDeg));
    row.ours[mast] = { sun: Number(sun.toFixed(4)), earth: Number(earth.toFixed(4)) };
  }
  points.push(row);
  // Tiles pile up in memory; drop them now and then.
  if (terrain.tiles.tiles.size > 60) terrain.tiles.tiles.clear();
}
writeFileSync(new URL('./pgda_random_ours.json', import.meta.url), JSON.stringify({
  made: new Date().toISOString().slice(0, 16) + 'Z',
  points_within_km: RADIUS_M / 1000,
  span: `18.6 years from 2021-01-01, ${STEPS} hourly steps`,
  definition: 'share of steps with any part of the disc above the terrain',
  points,
}));
console.log(`${N} points done in ${((Date.now() - started) / 1000).toFixed(0)} s`);
