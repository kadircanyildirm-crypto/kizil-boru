// Margins: how much can go wrong before the mission fails?
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
//
// Two margins and one budget, for a site, a landing time, a mission length and a
// survival limit:
//   slip margin     how many whole days earlier or later the landing can move
//   landing margin  how far from the target the landing can end up
//   budget          how much the longest gap moves because of the date, the
//                   landing spot and the terrain map, so the biggest one shows

import { Horizon } from './horizon.js';
import { makeSite } from './sky.js';
import { DEFAULT_RULES, scan, slipSweep, summarize } from './timeline.js';

const KEY = { dark: 'longestDarkH', neither: 'longestNeitherH' };

function longest(sum, mode) {
  const iv = mode === 'neither' ? sum.longestNeither : sum.longestDark;
  return iv ? iv.hours : 0;
}

/**
 * @returns {{works:boolean, earlier:number, later:number, capped:boolean,
 *            nearestDay:number|null, sweep:object, maxDays:number}}
 *   earlier and later count whole days on which the mission still works;
 *   nearestDay is the closest working day (negative is earlier) when the
 *   planned day itself does not work.
 */
export function slipMargin(eph, site, horizon, t0, missionS, limitH, mode = 'dark', rules = DEFAULT_RULES, maxDays = 30, stepS = 600) {
  const sw = slipSweep(eph, site, horizon, t0 - maxDays * 86400, t0 + maxDays * 86400, 86400, missionS, stepS, rules);
  const v = sw[KEY[mode]];
  const k0 = Math.round((t0 - sw.t[0]) / 86400);
  const ok = (k) => k >= 0 && k < v.length && v[k] <= limitH;
  if (!ok(k0)) {
    let nearest = null;
    for (let d = 1; d <= maxDays && nearest === null; d++) {
      if (ok(k0 + d)) nearest = d;
      else if (ok(k0 - d)) nearest = -d;
    }
    return { works: false, earlier: 0, later: 0, capped: false, nearestDay: nearest, sweep: sw, maxDays };
  }
  let earlier = 0;
  while (ok(k0 - earlier - 1)) earlier++;
  let later = 0;
  while (ok(k0 + later + 1)) later++;
  return { works: true, earlier, later, capped: k0 - earlier === 0 || k0 + later === v.length - 1, nearestDay: 0, sweep: sw, maxDays };
}

/**
 * Landing spots to test for one distance, in south polar stereographic metres: 16 spots.
 * Twelve are the points of a 5 by 5 grid of spacing radius / 2 that lie within the radius (at half
 * the radius, at 0.71 of it and at the radius itself); it is the grid the page draws under Off
 * target, so the margin and that picture are about the same spots. Four more lie on the circle
 * itself, 60 degrees either side of north and south, so the circle is sampled every 60 degrees
 * or closer (the six spots the overview's 100 m fact was measured with are among them).
 */
export function spotsWithin(x, y, radiusM) {
  const pts = [];
  const s = radiusM / 2;
  for (let j = -2; j <= 2; j++) {
    for (let i = -2; i <= 2; i++) {
      if ((i === 0 && j === 0) || i * i + j * j > 4) continue;
      pts.push([x + i * s, y + j * s]);
    }
  }
  for (const deg of [60, 120, 240, 300]) {
    const a = (deg * Math.PI) / 180;
    pts.push([x + radiusM * Math.sin(a), y + radiusM * Math.cos(a)]);
  }
  return pts;
}

/**
 * Landing margin: the largest radius such that every tested landing spot within it
 * still meets the limit. Spots are tested distance by distance (see spotsWithin); a spot
 * shared by two distances is computed once.
 * @param {object} terrain   browser terrain (engine/terrain.js loadTerrain)
 * @param {function} horizonAt  async (lat, lon) => {groundM, horizonDeg}
 * @param {function} unproject  (x, y) => {lat, lon}
 * @param {function} project    (lat, lon) => [x, y]
 * @returns {Promise<{marginM:number, firstFailM:number|null, tested:number,
 *                    values:{radiusM:number, worstH:number}[]}>}
 */
export async function landingMargin(eph, def, t0, missionS, limitH, mode, rules, horizonAt, project, unproject, opts = {}) {
  const radii = opts.radii || [100, 250, 500, 1000];
  const stepS = opts.stepS || 1200;
  const shouldStop = opts.shouldStop || (() => false);
  const [x, y] = project(def.lat, def.lon);
  let marginM = 0;
  let firstFailM = null;
  let tested = 0;
  const values = [];
  const done = new Map(); // spot, to the metre -> its longest gap
  for (const r of radii) {
    let worst = 0;
    for (const [px, py] of spotsWithin(x, y, r)) {
      if (shouldStop()) return null;
      const key = `${Math.round(px)},${Math.round(py)}`;
      if (!done.has(key)) {
        const p = unproject(px, py);
        const hz = await horizonAt(p.lat, p.lon);
        if (!hz) return { marginM, firstFailM, tested, values, incomplete: true };
        // The caller may ask for a pause here, so a page can draw between the two heavy halves of a spot.
        if (opts.pause) await opts.pause();
        const site = makeSite(p.lat, p.lon, hz.groundM, hz.heightM);
        const horizon = new Horizon(hz.horizonDeg);
        const sc = scan(eph, site, horizon, t0, t0 + missionS, stepS, rules);
        done.set(key, longest(summarize(eph, site, horizon, sc), mode));
        tested++;
      }
      worst = Math.max(worst, done.get(key));
    }
    values.push({ radiusM: r, worstH: worst });
    if (worst <= limitH) marginM = r;
    else {
      firstFailM = r;
      break;
    }
  }
  return { marginM, firstFailM, tested, values };
}

/**
 * How much the longest gap of the mission moves because of each uncertainty.
 * @param {object} slip     result of slipMargin (its sweep is reused)
 * @param {number} days     the date part: landing up to this many days early or late
 * @param {object[]|null} landingValues  values from landingMargin, or null
 * @param {number} landingRadiusM  which ring counts as "the landing error"
 * @param {{low:object, high:object}|null} mapRange  summaries with the horizon
 *        lowered and raised by the measured map difference
 * @param {object} sum      summary of the planned scenario
 */
export function uncertaintyBudget(slip, days, landingValues, landingRadiusM, mapRange, sum, mode = 'dark') {
  const v = slip.sweep[KEY[mode]];
  const k0 = Math.round((v.length - 1) / 2);
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = k0 - days; k <= k0 + days; k++) {
    if (k < 0 || k >= v.length) continue;
    lo = Math.min(lo, v[k]);
    hi = Math.max(hi, v[k]);
  }
  const here = longest(sum, mode);
  const parts = [{ name: 'date', label: `landing up to ${days} days early or late`, hours: hi - lo }];
  if (landingValues && landingValues.length) {
    // The distances stop at the first one that fails, so use every distance tested up to
    // the chosen one and say which distance that was.
    const tested = landingValues.filter((x) => x.radiusM <= landingRadiusM);
    const use = tested.length ? tested : [landingValues[0]];
    const worst = Math.max(...use.map((x) => x.worstH));
    const r = Math.max(...use.map((x) => x.radiusM));
    parts.push({ name: 'landing', label: `landing up to ${r} m off`, hours: Math.abs(worst - here) });
  }
  if (mapRange) {
    const a = longest(mapRange.low, mode);
    const b = longest(mapRange.high, mode);
    parts.push({ name: 'map', label: 'terrain map error', hours: Math.abs(a - b) });
  }
  const top = parts.reduce((m, p) => (p.hours > m.hours ? p : m), parts[0]);
  // Below half an hour nothing really moves the answer.
  return { parts, largest: top.hours < 0.5 ? null : top.name };
}
