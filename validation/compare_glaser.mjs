// Check 7: the best lit ridges near the south pole, against published studies.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//
// Published values: Gläser et al., "Illumination conditions at the lunar poles:
// implications for future exploration", NASA NTRS 20170007365, Table 1, which
// also lists Mazarico et al. (2011) and Speyerer and Robinson (2013) for the same
// sites. Read from the PDF on 14 Nov 2026.
//
// Gläser's definitions, used here too, at surface level, hourly from
// 1 January 2017 to 1 January 2037:
//   average illumination  mean of the visible fraction of the solar disc
//   solar visibility      share of steps with any part of the Sun visible
//   max time in shadow    longest unbroken stretch with no part of the Sun visible
// Eclipses of the Sun by the Earth are left out, as in those studies.
//
// Run after pipeline/make_horizons_fine.py:  node validation/compare_glaser.mjs
import { existsSync, writeFileSync } from 'node:fs';

import { DEG } from '../src/engine/constants.js';
import { Horizon, discFraction } from '../src/engine/horizon.js';
import { makeSite, skyAt } from '../src/engine/sky.js';
import { loadEphemerisFromDisk, readJson } from '../tests/helpers.mjs';

const eph = loadEphemerisFromDisk();
const T0 = Date.parse('2017-01-01T00:00:00Z') / 1000;
const T1 = Date.parse('2037-01-01T00:00:00Z') / 1000;
const N = Math.round((T1 - T0) / 3600);

// Table 1, south pole. [average illumination %, solar visibility %, max time in shadow h]
const PUBLISHED = {
  'connecting-ridge-c1': {
    glaser: [76.0, 81.3, 268],
    mazarico: [89.0, 92.7, 141.12],
    speyerer: [64.2, null, 308],
  },
  'connecting-ridge-c2': {
    glaser: [75.6, 80.6, 166],
    mazarico: null,
    speyerer: null,
  },
  'shackleton-rim': {
    glaser: [81.0, 85.5, 221],
    mazarico: [86.7, 90.5, null],
    speyerer: [71.6, null, 145],
  },
};

function sunTrack(lat, lon, groundM) {
  const site = makeSite(lat, lon, groundM, 0);
  const az = new Float64Array(N);
  const el = new Float64Array(N);
  const rad = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const s = skyAt(eph, site, T0 + i * 3600).sun;
    az[i] = s.az;
    el[i] = s.el;
    rad[i] = s.radius;
  }
  return { az, el, rad };
}

function measure(track, horizon, strips = 15) {
  let sum = 0;
  let seen = 0;
  let run = 0;
  let worst = 0;
  for (let i = 0; i < N; i++) {
    const f = discFraction(track.az[i], track.el[i], track.rad[i], horizon, strips);
    sum += f;
    if (f > 0) {
      seen++;
      run = 0;
    } else {
      run++;
      if (run > worst) worst = run;
    }
  }
  return { avgIllum: (100 * sum) / N, visibility: (100 * seen) / N, maxShadowH: worst };
}

const r1 = (x) => Math.round(x * 10) / 10;
const results = [];
for (const id of Object.keys(PUBLISHED)) {
  const path = `validation/cache/fine_${id}.json`;
  if (!existsSync(new URL('../' + path, import.meta.url))) {
    console.log('missing', path, '- run pipeline/make_horizons_fine.py first');
    continue;
  }
  const fine = readJson(path);
  const track = sunTrack(fine.lat, fine.lon, fine.centre['0'].ground_m);
  const page = readJson(`data/horizons/${id}.json`);
  const row = { id, lat: fine.lat, lon: fine.lon, published: PUBLISHED[id], ours: {} };
  row.ours.map80_ground = measure(track, new Horizon(page.masts['0']));
  row.ours.map80_2m = measure(track, new Horizon(page.masts['2']));
  row.ours.map20_ground = measure(track, new Horizon(fine.centre['0'].horizon_deg));
  row.ours.map20_2m = measure(track, new Horizon(fine.centre['2'].horizon_deg));
  // Within 100 m: the best spot and the spread.
  let best = null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of fine.grid.points) {
    const m = measure(track, new Horizon(p.horizon_deg), 9);
    lo = Math.min(lo, m.avgIllum);
    hi = Math.max(hi, m.avgIllum);
    if (!best || m.avgIllum > best.m.avgIllum) best = { p, m };
  }
  row.ours.map20_best_within_100m = { ...best.m, dx: best.p.dx, dy: best.p.dy, offset_m: Math.round(Math.hypot(best.p.dx, best.p.dy)) };
  row.ours.map20_spread_within_100m = { avgIllumMin: lo, avgIllumMax: hi };
  // Uncertainty from NASA's 20 m error map: how far each horizon angle could move.
  const c = fine.centre['0'];
  const shift = c.horizon_dist_km.map((d, k) => {
    const s1 = c.err_horizon_m[k] ?? 0;
    const s0 = c.err_site_m ?? 0;
    return (Math.atan(Math.hypot(s0, s1) / Math.max(d * 1000, 10)) / DEG);
  });
  const up = new Horizon(c.horizon_deg.map((v, k) => v + shift[k]));
  const down = new Horizon(c.horizon_deg.map((v, k) => v - shift[k]));
  const a = measure(track, up);
  const b = measure(track, down);
  row.ours.map20_from_error_map = {
    avgIllum: [Math.min(a.avgIllum, b.avgIllum), Math.max(a.avgIllum, b.avgIllum)],
    visibility: [Math.min(a.visibility, b.visibility), Math.max(a.visibility, b.visibility)],
    maxShadowH: [Math.min(a.maxShadowH, b.maxShadowH), Math.max(a.maxShadowH, b.maxShadowH)],
    medianShiftDeg: [...shift].sort((x, y) => x - y)[360],
  };
  results.push(row);
  const g = row.published.glaser;
  const o = row.ours;
  console.log(`\n${id}  (Gläser: average illumination ${g[0]}%, solar visibility ${g[1]}%, max shadow ${g[2]} h)`);
  const show = (label, m) => console.log(`  ${label.padEnd(34)} ${r1(m.avgIllum).toFixed(1).padStart(5)}%  ${r1(m.visibility).toFixed(1).padStart(5)}%  ${String(m.maxShadowH).padStart(4)} h`);
  show('ours, 80 m map, on the ground', o.map80_ground);
  show('ours, 80 m map, 2 m up', o.map80_2m);
  show('ours, 20 m map, on the ground', o.map20_ground);
  show('ours, 20 m map, 2 m up', o.map20_2m);
  show(`ours, 20 m, best spot ${o.map20_best_within_100m.offset_m} m away`, o.map20_best_within_100m);
  console.log(`  20 m map, within 100 m: average illumination ${r1(lo)}% to ${r1(hi)}%`);
  const e = o.map20_from_error_map;
  console.log(`  20 m map, NASA error map: ${r1(e.avgIllum[0])}-${r1(e.avgIllum[1])}%, ${r1(e.visibility[0])}-${r1(e.visibility[1])}%, ${e.maxShadowH[0]}-${e.maxShadowH[1]} h, median horizon shift ${e.medianShiftDeg.toFixed(4)} deg`);
}
// Table 2: the points Gläser lists for observers two metres above the ground.
const results2m = [];
for (const key of ['c1_2m', 'c2_2m', 's_2m_illum', 's_2m_visib']) {
  const path = `validation/cache/glaser2m_${key}.json`;
  if (!existsSync(new URL('../' + path, import.meta.url))) continue;
  const f = readJson(path);
  const track = sunTrack(f.lat, f.lon, f.centre['2'].ground_m);
  const atPoint = measure(track, new Horizon(f.centre['2'].horizon_deg));
  let best = null;
  let bestVis = null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of f.grid) {
    const m = measure(track, new Horizon(p.horizon_deg), 9);
    lo = Math.min(lo, m.avgIllum);
    hi = Math.max(hi, m.avgIllum);
    if (!best || m.avgIllum > best.m.avgIllum) best = { p, m };
    if (!bestVis || m.visibility > bestVis.m.visibility) bestVis = { p, m };
  }
  const g = f.published_2m;
  results2m.push({
    key, lat: f.lat, lon: f.lon, published: g, ours: atPoint,
    bestWithin100m: { ...best.m, offset_m: Math.round(Math.hypot(best.p.dx, best.p.dy)) },
    bestVisibilityWithin100m: { ...bestVis.m, offset_m: Math.round(Math.hypot(bestVis.p.dx, bestVis.p.dy)) },
    spreadWithin100m: [lo, hi],
  });
  console.log(`
2 m up, ${key} (${f.lat}, ${f.lon})  Gläser: ${g[0]}%, ${g[1]}%, ${g[2]} h`);
  console.log(`  ours at the point                  ${r1(atPoint.avgIllum).toFixed(1).padStart(5)}%  ${r1(atPoint.visibility).toFixed(1).padStart(5)}%  ${String(atPoint.maxShadowH).padStart(4)} h`);
  console.log(`  ours, best spot ${String(Math.round(Math.hypot(best.p.dx, best.p.dy))).padStart(3)} m away          ${r1(best.m.avgIllum).toFixed(1).padStart(5)}%  ${r1(best.m.visibility).toFixed(1).padStart(5)}%  ${String(best.m.maxShadowH).padStart(4)} h`);
  console.log(`  within 100 m: average illumination ${r1(lo)}% to ${r1(hi)}%`);
}

// The same points with NASA's 10 m map near the observer (validation/glaser_points_10m.py).
const results10m = [];
for (const key of ['c1_2m', 'c2_2m', 's_2m_illum', 's_2m_visib']) {
  const path = `validation/cache/glaser10m_${key}.json`;
  if (!existsSync(new URL('../' + path, import.meta.url))) continue;
  const f = readJson(path);
  const track = sunTrack(f.lat, f.lon, f.centre['2'].ground_m);
  const atPoint = measure(track, new Horizon(f.centre['2'].horizon_deg));
  let best = null;
  for (const p of f.grid) {
    const m = measure(track, new Horizon(p.horizon_deg), 9);
    if (!best || m.avgIllum > best.m.avgIllum) best = { p, m };
  }
  results10m.push({ key, published: f.published_2m, ours: atPoint, bestWithin100m: { ...best.m, offset_m: Math.round(Math.hypot(best.p.dx, best.p.dy)) } });
  const g = f.published_2m;
  console.log(`10 m map, ${key.padEnd(11)} Gläser ${g[0]}% ${g[1]}% ${g[2]} h | ours at the point ${r1(atPoint.avgIllum)}% ${r1(atPoint.visibility)}% ${atPoint.maxShadowH} h | best within 100 m ${r1(best.m.avgIllum)}% ${r1(best.m.visibility)}% ${best.m.maxShadowH} h`);
}

writeFileSync(new URL('./result_glaser.json', import.meta.url), JSON.stringify({
  results2m,
  results10m,
  made: new Date().toISOString().slice(0, 16) + 'Z',
  source: 'Gläser et al., Illumination conditions at the lunar poles: implications for future exploration, Table 1',
  sourceUrl: 'https://ntrs.nasa.gov/citations/20170007365',
  span: '2017-01-01 to 2037-01-01, hourly, surface level unless stated',
  definitions: {
    avgIllum: 'mean visible fraction of the solar disc, percent',
    visibility: 'share of hours with any part of the Sun visible, percent',
    maxShadowH: 'longest unbroken run of hours with no part of the Sun visible',
  },
  results,
}, null, 1));
console.log('\nsaved validation/result_glaser.json');
