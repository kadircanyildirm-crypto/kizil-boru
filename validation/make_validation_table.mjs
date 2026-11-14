// Builds data/validation.json: our numbers next to published ones.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//
// Nothing in the table is typed in by hand except the published values, and each
// of those carries the address it was read from. Run:
//   node validation/make_validation_table.mjs
import { existsSync, writeFileSync } from 'node:fs';

import { DEG } from '../src/engine/constants.js';
import { Horizon } from '../src/engine/horizon.js';
import { makeSite, skyAt } from '../src/engine/sky.js';
import { DEFAULT_RULES, scan, stateAt, summarize } from '../src/engine/timeline.js';
import { loadEphemerisFromDisk, readJson } from '../tests/helpers.mjs';

const eph = loadEphemerisFromDisk();
const sites = Object.fromEntries(readJson('data/sites.json').sites.map((s) => [s.id, s]));
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 19) + 'Z';

// 1. Directions against the JPL Horizons System.
function horizonsCheck() {
  const ref = readJson('tests/horizons_reference.json');
  let worstEl = 0;
  let worstAz = 0;
  let n = 0;
  for (const p of ref.points) {
    const site = makeSite(p.lat, p.lon_e, 0, 0);
    for (const [t, az, el] of p.rows) {
      const got = skyAt(eph, site, t)[p.body];
      let dAz = Math.abs(got.az - az);
      if (dAz > 180) dAz = 360 - dAz;
      worstEl = Math.max(worstEl, Math.abs(got.el - el));
      worstAz = Math.max(worstAz, dAz * Math.cos(el * DEG));
      n++;
    }
  }
  return {
    values: n,
    points: ref.points.length / 2,
    worstElevationDeg: Number(worstEl.toFixed(6)),
    worstAzimuthDeg: Number(worstAz.toFixed(6)),
    source: 'JPL Horizons System, observer on the lunar surface, airless apparent azimuth and elevation',
    sourceUrl: 'https://ssd.jpl.nasa.gov/horizons/',
  };
}

// 2. Sun angle at the six Apollo landings.
// Published values: NASA SP-4029, Apollo by the Numbers, table "LM Lunar Landing",
// rows "GMT Date", "GMT Time" and "Sun Angle (deg)". Read on 14 Nov 2026.
const APOLLO = [
  ['apollo-11', 'Apollo 11', '1969-07-20T20:17:39Z', 10.8],
  ['apollo-12', 'Apollo 12', '1969-11-19T06:54:36Z', 5.1],
  ['apollo-14', 'Apollo 14', '1971-02-05T09:18:13Z', 10.3],
  ['apollo-15', 'Apollo 15', '1971-07-30T22:16:29Z', 12.2],
  ['apollo-16', 'Apollo 16', '1972-04-21T02:23:35Z', 11.9],
  ['apollo-17', 'Apollo 17', '1972-12-11T19:54:58Z', 13.0],
];

function apolloCheck() {
  return {
    source: 'NASA SP-4029, Apollo by the Numbers, LM Lunar Landing',
    sourceUrl: 'https://www.nasa.gov/wp-content/uploads/static/history/SP-4029/Apollo_18-27_LM_Lunar_Landing.htm',
    coordinates: 'NASA NSSDCA, Lunar Module positions',
    rows: APOLLO.map(([id, name, time, published]) => {
      const s = sites[id];
      const sky = skyAt(eph, makeSite(s.lat, s.lon, 0, 0), Date.parse(time) / 1000);
      return {
        id,
        name,
        landing: time,
        publishedSunAngleDeg: published,
        oursDeg: Number(sky.sun.el.toFixed(2)),
        differenceDeg: Number((sky.sun.el - published).toFixed(2)),
      };
    }),
  };
}

// 3. The eclipse of 14 March 2025 at the Blue Ghost landing site.
function eclipseCheck() {
  const s = sites['blue-ghost-1'];
  const site = makeSite(s.lat, s.lon, s.groundM || 0, 2);
  const flat = Horizon.smooth(2);
  const t0 = Date.parse('2025-03-14T02:00:00Z') / 1000;
  const marks = {};
  let prev = 0;
  for (let t = t0; t < t0 + 10 * 3600; t += 5) {
    const e = stateAt(eph, site, flat, t).sun.eclipsed;
    const cls = e <= 0 ? 0 : e >= 1 ? 2 : 1;
    if (cls !== prev) {
      marks[`${prev}>${cls}`] = t;
      prev = cls;
    }
  }
  return {
    site: s.name,
    firstContact: iso(marks['0>1']),
    totalStart: iso(marks['1>2']),
    totalEnd: iso(marks['2>1']),
    lastContact: iso(marks['1>0']),
    wholeEventHours: Number(((marks['1>0'] - marks['0>1']) / 3600).toFixed(2)),
    totalPhaseHours: Number(((marks['2>1'] - marks['1>2']) / 3600).toFixed(2)),
    // Firefly Aerospace, Blue Ghost Mission 1 live updates, read on 14 Nov 2026:
    // "The eclipse will last nearly 5 hours starting at 12 am CST through 4:52 am CST at
    //  Firefly's landing site in Mare Crisium and will include approximately 2 hours and
    //  16 minutes of totality, starting at 1:18 am CST."
    // Texas was on daylight time (UTC-5) on that date, and NASA's times for the eclipse
    // only fit that reading, so 12 am is 05:00 UTC.
    published: {
      firstContact: '2025-03-14T05:00:00Z',
      totalStart: '2025-03-14T06:18:00Z',
      lastContact: '2025-03-14T09:52:00Z',
      wholeEventHours: 4.87,
      totalPhaseHours: 2.27,
      source: 'Firefly Aerospace, Blue Ghost Mission 1 live updates',
      sourceUrl: 'https://fireflyspace.com/news/blue-ghost-mission-1-live-updates/',
    },
  };
}

// 3b. Daylight from touchdown to sunset at the Blue Ghost site: on a smooth Moon,
// and with the SLDEM2015 terrain horizon (pipeline/make_horizons_sldem.py).
function daylightCheck() {
  const s = sites['blue-ghost-1'];
  const landing = Date.parse(s.landed) / 1000;
  const sunsetWith = (horizon, groundM, rules) => {
    const site = makeSite(s.lat, s.lon, groundM, 2);
    const sc = scan(eph, site, horizon, Date.parse('2025-03-15T00:00:00Z') / 1000, Date.parse('2025-03-18T00:00:00Z') / 1000, 300, rules);
    return summarize(eph, site, horizon, sc).intervals.sun[0].end;
  };
  const smooth = sunsetWith(Horizon.smooth(2), s.groundM || 0, DEFAULT_RULES);
  const terrainFile = new URL('../data/horizons/blue-ghost-1.json', import.meta.url);
  let terrain = null;
  let terrainHalf = null;
  if (existsSync(terrainFile)) {
    const hz = readJson('data/horizons/blue-ghost-1.json');
    terrain = sunsetWith(new Horizon(hz.masts['2']), hz.ground_m, DEFAULT_RULES);
    terrainHalf = sunsetWith(new Horizon(hz.masts['2']), hz.ground_m, { ...DEFAULT_RULES, sunMinFraction: 0.5 });
  }
  const h = (t) => Number(((t - landing) / 3600).toFixed(1));
  return {
    site: s.name,
    landing: s.landed,
    sunsetSmoothMoon: iso(smooth),
    smoothHours: h(smooth),
    sunsetTerrain: terrain ? iso(terrain) : null,
    oursHours: terrain ? h(terrain) : h(smooth),
    oursHalfDiscHours: terrainHalf ? h(terrainHalf) : null,
    terrain: !!terrain,
    // Same page: "completing more than 14 days of surface operations (346 hours of daylight)"
    publishedHours: 346,
    source: 'Firefly Aerospace, Blue Ghost Mission 1 live updates',
    sourceUrl: 'https://fireflyspace.com/news/blue-ghost-mission-1-live-updates/',
  };
}

// 4. Durations against an independent SPICE brute force.
function durationCheck() {
  const ref = readJson('tests/spice_timeline_reference.json');
  const flat = Horizon.smooth(0);
  let worst = 0;
  let n = 0;
  for (const p of ref.points) {
    const site = makeSite(p.lat, p.lon_e, 0, 0);
    const m = summarize(eph, site, flat, scan(eph, site, flat, ref.t0_unix, ref.t0_unix + ref.days * 86400, 600, DEFAULT_RULES));
    const pairs = [
      [m.sunHours, p.sun_hours],
      [m.earthHours, p.earth_hours],
      [m.bothHours, p.both_hours],
      [m.neitherHours, p.neither_hours],
      [m.longestDark ? m.longestDark.hours : 0, p.longest_dark_hours],
      [m.longestNoEarth ? m.longestNoEarth.hours : 0, p.longest_no_earth_hours],
      [m.longestNeither ? m.longestNeither.hours : 0, p.longest_neither_hours],
    ];
    for (const [a, b] of pairs) {
      worst = Math.max(worst, Math.abs(a - b));
      n++;
    }
  }
  return { numbers: n, days: ref.days, worstDifferenceHours: Number(worst.toFixed(2)), referenceStepMinutes: ref.step_s / 60 };
}

// 5. Long-term sunlight and Earth visibility against NASA's polar maps.
// Made by validation/compare_pgda.mjs; included here when that has been run.
const longTerm = existsSync(new URL('./result_pgda.json', import.meta.url)) ? readJson('validation/result_pgda.json') : null;

// 6. The same comparison at random points (validation/compare_pgda_random.*).
const longTermRandom = existsSync(new URL('./result_pgda_random.json', import.meta.url)) ? readJson('validation/result_pgda_random.json') : null;

// 7. The best lit ridges against a published study (validation/compare_glaser.mjs).
const ridges = existsSync(new URL('./result_glaser.json', import.meta.url)) ? readJson('validation/result_glaser.json') : null;

const out = {
  made: new Date().toISOString().slice(0, 16) + 'Z',
  ridges,
  longTerm,
  longTermRandom,
  horizons: horizonsCheck(),
  apollo: apolloCheck(),
  eclipse: eclipseCheck(),
  daylight: daylightCheck(),
  durations: durationCheck(),
};
writeFileSync(new URL('../data/validation.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
