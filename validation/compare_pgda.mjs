// Check 5: long-term sunlight and Earth visibility at our polar sites, against the
// maps NASA Goddard publishes (PGDA product 69, Lunar Polar Illumination).
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//
// NASA's maps count the share of hourly time steps, over 18.6 years, in which any
// part of the Sun's disc (or of the Earth's disc) is above the terrain. We count
// the same thing with our own horizons, for three observer heights.
// Run after pipeline/make_horizons.py and validation/pgda_illumination_points.py:
//   node validation/compare_pgda.mjs
import { existsSync, writeFileSync } from 'node:fs';

import { Horizon } from '../src/engine/horizon.js';
import { makeSite } from '../src/engine/sky.js';
import { stateAt } from '../src/engine/timeline.js';
import { loadEphemerisFromDisk, readJson } from '../tests/helpers.mjs';

const eph = loadEphemerisFromDisk();
const pgda = readJson('validation/pgda_points.json');
const sites = readJson('data/sites.json').sites;
const index = readJson('data/horizons/index.json');

const T0 = Date.parse('2021-01-01T00:00:00Z') / 1000;
const YEARS = 18.6;
const STEPS = Math.round(YEARS * 365.25 * 24);

function shares(site, horizon) {
  let sun = 0;
  let earth = 0;
  for (let i = 0; i < STEPS; i++) {
    const s = stateAt(eph, site, horizon, T0 + i * 3600);
    if (s.sun.overHorizon > 0) sun++;
    if (s.earth.fraction > 0) earth++;
  }
  return { sun: sun / STEPS, earth: earth / STEPS };
}

const rows = [];
for (const s of sites) {
  if (!index[s.id] || !pgda.sites[s.id]) continue;
  const hz = readJson('data/horizons/' + index[s.id]);
  const nasa = pgda.sites[s.id];
  const key = nasa.sun_85S_60m ? '85S_60m' : '75S_120m';
  const row = {
    id: s.id,
    name: s.name,
    nasaMap: key,
    nasaSun: nasa['sun_' + key].pixel,
    nasaSunNeighbours: [nasa['sun_' + key].min3x3, nasa['sun_' + key].max3x3],
    nasaEarth: nasa['earth_' + key].pixel,
    nasaEarthNeighbours: [nasa['earth_' + key].min3x3, nasa['earth_' + key].max3x3],
    ours: {},
  };
  for (const mast of Object.keys(hz.masts)) {
    const site = makeSite(s.lat, s.lon, hz.ground_m, Number(mast));
    const r = shares(site, new Horizon(hz.masts[mast]));
    row.ours[mast] = { sun: Number(r.sun.toFixed(4)), earth: Number(r.earth.toFixed(4)) };
  }
  rows.push(row);
  const o = row.ours;
  console.log(
    `${s.id.padEnd(22)} Sun  NASA ${(100 * row.nasaSun).toFixed(1)}% (neighbours ${(100 * row.nasaSunNeighbours[0]).toFixed(0)}-${(100 * row.nasaSunNeighbours[1]).toFixed(0)})  ours ` +
      Object.keys(o).map((m) => `${m} m ${(100 * o[m].sun).toFixed(1)}%`).join(', '),
  );
  console.log(
    `${''.padEnd(22)} Earth NASA ${(100 * row.nasaEarth).toFixed(1)}% (neighbours ${(100 * row.nasaEarthNeighbours[0]).toFixed(0)}-${(100 * row.nasaEarthNeighbours[1]).toFixed(0)})  ours ` +
      Object.keys(o).map((m) => `${m} m ${(100 * o[m].earth).toFixed(1)}%`).join(', '),
  );
}
const out = {
  made: new Date().toISOString().slice(0, 16) + 'Z',
  definition: 'share of hourly steps with any part of the disc above the terrain',
  span: `${YEARS} years from 2021-01-01, ${STEPS} steps`,
  source: pgda.source,
  sourceUrl: pgda.sourceUrl,
  rows,
};
writeFileSync(new URL('./result_pgda.json', import.meta.url), JSON.stringify(out, null, 1));
console.log('saved validation/result_pgda.json', existsSync(new URL('./result_pgda.json', import.meta.url)));
