// The numbers behind the "Why is it hard near the south pole?" section of the page.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//   node validation/explainer_facts.mjs
import { readFileSync, writeFileSync } from 'node:fs';

import { Horizon } from '../src/engine/horizon.js';
import { slipMargin } from '../src/engine/margins.js';
import { makeSite, skyAt } from '../src/engine/sky.js';
import { Grid, TileSet, project, terrainHorizon, unproject } from '../src/engine/terrain.js';
import { scan, summarize } from '../src/engine/timeline.js';
import { loadEphemerisFromDisk, readJson } from '../tests/helpers.mjs';

const eph = loadEphemerisFromDisk();
const sites = Object.fromEntries(readJson('data/sites.json').sites.map((s) => [s.id, s]));
const out = {};

// 1. How high the Sun gets near the pole, over two years, hourly.
const t0 = Date.parse('2026-01-01T00:00:00Z') / 1000;
for (const [label, lat] of [['pole', -90], ['shackleton', -89.7849], ['85S', -85]]) {
  const site = makeSite(lat, label === 'shackleton' ? 203.97 : 0, 0, 0);
  let max = -90;
  for (let i = 0; i < 2 * 365 * 24; i++) max = Math.max(max, skyAt(eph, site, t0 + i * 3600).sun.el);
  out[`sunMaxElevation_${label}`] = Number(max.toFixed(2));
}

// 2. How far the Earth moves up and down in the sky of Shackleton's rim in a month.
{
  const s = sites['shackleton-rim'];
  const site = makeSite(s.lat, s.lon, 0, 2);
  let lo = 90;
  let hi = -90;
  const a = Date.parse('2026-12-01T00:00:00Z') / 1000;
  for (let i = 0; i < 28 * 24; i++) {
    const e = skyAt(eph, site, a + i * 3600).earth.el;
    lo = Math.min(lo, e);
    hi = Math.max(hi, e);
  }
  out.earthElevationRange_shackleton_Dec2026 = [Number(lo.toFixed(1)), Number(hi.toFixed(1))];
}

// 3. Margins of a 14 day mission landing on 10 December 2026, 150 h survival limit.
for (const id of ['shackleton-rim', 'im2-athena']) {
  const hz = readJson(`data/horizons/${id}.json`);
  const s = sites[id];
  const site = makeSite(s.lat, s.lon, hz.ground_m, 2);
  const horizon = new Horizon(hz.masts['2']);
  const tl = Date.parse('2026-12-10T00:00:00Z') / 1000;
  const m = slipMargin(eph, site, horizon, tl, 14 * 86400, 150, 'dark', undefined, 30, 600);
  const sum = summarize(eph, site, horizon, scan(eph, site, horizon, tl, tl + 14 * 86400, 600));
  out[`margin_${id}`] = { works: m.works, earlierDays: m.earlier, laterDays: m.later, capped: m.capped, longestDarkH: sum.longestDark ? Number(sum.longestDark.hours.toFixed(1)) : 0 };
}

// 4. An ordinary near side site for contrast: Apollo 11, one lunar day.
{
  const s = sites['apollo-11'];
  const hz = readJson('data/horizons/apollo-11.json');
  const site = makeSite(s.lat, s.lon, hz.ground_m, 2);
  const horizon = new Horizon(hz.masts['2']);
  const a = Date.parse('2026-12-01T00:00:00Z') / 1000;
  const sum = summarize(eph, site, horizon, scan(eph, site, horizon, a, a + 60 * 86400, 600));
  out.apollo11_longestDarkH = Number(sum.longestDark.hours.toFixed(0));
  out.apollo11_sunMaxElevation = Number(Math.max(...summarize(eph, site, horizon, scan(eph, site, horizon, a, a + 30 * 86400, 3600)).sunElevationMaxDeg ? [sum.sunElevationMaxDeg] : [0]).toFixed(1));
}

// 5. The same mission at spots 100 m from Shackleton's rim site (as the page's
//    landing margin does: six spots on a ring), with the browser's terrain.
{
  const bytes = (p) => {
    const b = readFileSync(new URL('../' + p, import.meta.url));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  };
  const man = readJson('data/terrain/manifest.json');
  const grid = (g) => new Grid(new Int16Array(bytes('data/terrain/' + g.file)), g.n, g.pixel_m, g.x0, g.y0);
  const tileSet = (meta) => new TileSet(meta, async (name) => new Uint16Array(bytes('data/terrain/' + meta.folder + name)));
  const terrain = { manifest: man, tiles: tileSet(man.tiles), tiles20: tileSet(man.tiles20), mid: grid(man.mid), far: grid(man.far), use: man.use };
  const s = sites['shackleton-rim'];
  const [x, y] = project(s.lat, s.lon);
  const tl = Date.parse('2026-12-10T00:00:00Z') / 1000;
  const darks = [];
  for (let i = 0; i < 6; i++) {
    const a = (2 * Math.PI * i) / 6;
    const p = unproject(x + 100 * Math.sin(a), y + 100 * Math.cos(a));
    const hz = await terrainHorizon(terrain, p.lat, p.lon, 2, 360);
    const site = makeSite(p.lat, p.lon, hz.groundM, 2);
    const horizon = new Horizon(hz.horizonDeg);
    const sum = summarize(eph, site, horizon, scan(eph, site, horizon, tl, tl + 14 * 86400, 1200));
    darks.push(Number((sum.longestDark ? sum.longestDark.hours : 0).toFixed(1)));
  }
  out.shackleton_ring100m_longestDarkH = darks;
}

out.headline = readJson('validation/result_headline_stats.json').pole.layers.find((l) => l.mission_days === 14 && l.limit === 'dark 150 h');
writeFileSync(new URL('./result_explainer_facts.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
