// What happens at a site over a span of time: when is the Sun up, when is the
// Earth in view, how long are the gaps, how long until the next change.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

import { coveredFraction } from './eclipse.js';
import { discFraction } from './horizon.js';
import { skyAt } from './sky.js';

/**
 * The rules that turn angles into yes or no. They are explicit on purpose, because
 * the answer changes with the definition.
 */
export const DEFAULT_RULES = {
  /** The Sun counts as up when more than this fraction of its disc clears the horizon.
   *  0 means "any part of the disc", the definition used by NASA's polar illumination maps. */
  sunMinFraction: 0,
  /** 'centre': the Earth counts as in view when its centre clears the local horizon by
   *  at least earthMinClearanceDeg. 'anyPart': any part of the Earth's disc clears it. */
  earthMode: 'centre',
  earthMinClearanceDeg: 0,
};

/** Full description of the sky at one moment. */
export function stateAt(eph, site, horizon, tSec, rules = DEFAULT_RULES) {
  const sky = skyAt(eph, site, tSec);
  // Two things can hide the Sun: the ground, and the Earth passing in front of it.
  const sunOverHorizon = discFraction(sky.sun.az, sky.sun.el, sky.sun.radius, horizon);
  const eclipsed = coveredFraction(sky.sun.radius, sky.earth.radius, sky.sepDeg);
  const sunFraction = sunOverHorizon * (1 - eclipsed);
  const earthFraction = discFraction(sky.earth.az, sky.earth.el, sky.earth.radius, horizon);
  const sunClear = sky.sun.el - horizon.at(sky.sun.az);
  const earthClear = sky.earth.el - horizon.at(sky.earth.az);
  const sunUp = sunFraction > rules.sunMinFraction;
  const earthUp = rules.earthMode === 'anyPart' ? earthFraction > 0 : earthClear >= rules.earthMinClearanceDeg;
  return {
    t: tSec,
    sun: { ...sky.sun, fraction: sunFraction, overHorizon: sunOverHorizon, eclipsed, clearance: sunClear, up: sunUp },
    earth: { ...sky.earth, fraction: earthFraction, clearance: earthClear, up: earthUp },
  };
}

const TESTS = {
  sun: (s) => s.sun.up,
  earth: (s) => s.earth.up,
  both: (s) => s.sun.up && s.earth.up,
  neither: (s) => !s.sun.up && !s.earth.up,
  dark: (s) => !s.sun.up,
  noEarth: (s) => !s.earth.up,
};

/**
 * Sample a site from t0 to t1 (unix seconds) every stepS seconds.
 * @returns typed arrays, one value per sample
 */
export function scan(eph, site, horizon, t0, t1, stepS = 600, rules = DEFAULT_RULES) {
  const n = Math.max(2, Math.floor((t1 - t0) / stepS) + 1);
  const out = {
    t0,
    t1: t0 + (n - 1) * stepS,
    stepS,
    n,
    rules,
    sunAz: new Float32Array(n),
    sunEl: new Float32Array(n),
    sunFraction: new Float32Array(n),
    sunUp: new Uint8Array(n),
    earthAz: new Float32Array(n),
    earthEl: new Float32Array(n),
    earthClearance: new Float32Array(n),
    earthUp: new Uint8Array(n),
  };
  for (let i = 0; i < n; i++) {
    const s = stateAt(eph, site, horizon, t0 + i * stepS, rules);
    out.sunAz[i] = s.sun.az;
    out.sunEl[i] = s.sun.el;
    out.sunFraction[i] = s.sun.fraction;
    out.sunUp[i] = s.sun.up ? 1 : 0;
    out.earthAz[i] = s.earth.az;
    out.earthEl[i] = s.earth.el;
    out.earthClearance[i] = s.earth.clearance;
    out.earthUp[i] = s.earth.up ? 1 : 0;
  }
  return out;
}

function flagAt(sc, which, i) {
  const sun = sc.sunUp[i] === 1;
  const earth = sc.earthUp[i] === 1;
  switch (which) {
    case 'sun': return sun;
    case 'earth': return earth;
    case 'both': return sun && earth;
    case 'neither': return !sun && !earth;
    case 'dark': return !sun;
    case 'noEarth': return !earth;
    default: throw new Error('unknown condition ' + which);
  }
}

/** Find the moment between ta and tb where a condition flips, to about one second. */
function refine(eph, site, horizon, rules, which, ta, tb, valueAtA) {
  const test = TESTS[which];
  let a = ta;
  let b = tb;
  while (b - a > 1) {
    const m = 0.5 * (a + b);
    if (test(stateAt(eph, site, horizon, m, rules)) === valueAtA) a = m;
    else b = m;
  }
  return 0.5 * (a + b);
}

/**
 * Stretches of time during which a condition holds.
 * @param {'sun'|'earth'|'both'|'neither'|'dark'|'noEarth'} which
 * @returns {{start:number,end:number,hours:number,openStart:boolean,openEnd:boolean}[]}
 *   openStart / openEnd tell that the stretch was already going on at the start of the
 *   scan or still going on at its end, so its real length is longer than shown.
 */
export function intervals(eph, site, horizon, sc, which) {
  const res = [];
  let cur = null;
  let prev = flagAt(sc, which, 0);
  if (prev) cur = { start: sc.t0, openStart: true };
  for (let i = 1; i < sc.n; i++) {
    const now = flagAt(sc, which, i);
    if (now !== prev) {
      const tFlip = refine(eph, site, horizon, sc.rules, which, sc.t0 + (i - 1) * sc.stepS, sc.t0 + i * sc.stepS, prev);
      if (now) cur = { start: tFlip, openStart: false };
      else {
        res.push({ ...cur, end: tFlip, openEnd: false, hours: (tFlip - cur.start) / 3600 });
        cur = null;
      }
      prev = now;
    }
  }
  if (cur) res.push({ ...cur, end: sc.t1, openEnd: true, hours: (sc.t1 - cur.start) / 3600 });
  return res;
}

function longest(list) {
  let best = null;
  for (const iv of list) if (!best || iv.hours > best.hours) best = iv;
  return best;
}

function total(list) {
  let h = 0;
  for (const iv of list) h += iv.hours;
  return h;
}

/**
 * The numbers a planner asks for, over the scanned span.
 * Every "longest" entry keeps its start, end and open flags.
 */
export function summarize(eph, site, horizon, sc) {
  const sun = intervals(eph, site, horizon, sc, 'sun');
  const dark = intervals(eph, site, horizon, sc, 'dark');
  const earth = intervals(eph, site, horizon, sc, 'earth');
  const noEarth = intervals(eph, site, horizon, sc, 'noEarth');
  const both = intervals(eph, site, horizon, sc, 'both');
  const neither = intervals(eph, site, horizon, sc, 'neither');
  const hours = (sc.t1 - sc.t0) / 3600;
  let fracSum = 0;
  let elMax = -90;
  for (let i = 0; i < sc.n; i++) {
    fracSum += sc.sunFraction[i];
    if (sc.sunEl[i] > elMax) elMax = sc.sunEl[i];
  }
  return {
    hours,
    sunHours: total(sun),
    earthHours: total(earth),
    bothHours: total(both),
    neitherHours: total(neither),
    /** time average of the visible fraction of the solar disc, 0 to 1 */
    meanSunFraction: fracSum / sc.n,
    sunElevationMaxDeg: elMax,
    longestSun: longest(sun),
    longestDark: longest(dark),
    longestEarth: longest(earth),
    longestNoEarth: longest(noEarth),
    longestNeither: longest(neither),
    intervals: { sun, dark, earth, noEarth, both, neither },
  };
}

/**
 * How long until a condition changes, starting from tSec.
 * @returns {{now:boolean, changeAt:number|null, hours:number|null}}
 *   changeAt is null when nothing changes within maxDays.
 */
export function untilChange(eph, site, horizon, tSec, which, rules = DEFAULT_RULES, maxDays = 60, stepS = 600) {
  const test = TESTS[which];
  const now = test(stateAt(eph, site, horizon, tSec, rules));
  const tEnd = tSec + maxDays * 86400;
  for (let t = tSec + stepS; t <= tEnd; t += stepS) {
    if (!eph.covers(t)) break;
    if (test(stateAt(eph, site, horizon, t, rules)) !== now) {
      const changeAt = refine(eph, site, horizon, rules, which, t - stepS, t, now);
      return { now, changeAt, hours: (changeAt - tSec) / 3600 };
    }
  }
  return { now, changeAt: null, hours: null };
}

/**
 * What if the landing date slips? One long scan, then the same mission length is
 * laid over it for every candidate landing date.
 * Durations here are counted in whole scan steps, so they are good to about one step.
 * @param {number} tFirst   earliest landing time, unix seconds
 * @param {number} tLast    latest landing time
 * @param {number} everyS   spacing of the candidate landing times, seconds
 * @param {number} missionS mission length, seconds
 * @param {number} stepS    scan step, seconds
 */
export function slipSweep(eph, site, horizon, tFirst, tLast, everyS, missionS, stepS = 600, rules = DEFAULT_RULES) {
  const sc = scan(eph, site, horizon, tFirst, tLast + missionS, stepS, rules);
  const per = Math.round(missionS / stepS);
  const count = Math.floor((tLast - tFirst) / everyS) + 1;
  const out = {
    t: new Float64Array(count),
    sunShare: new Float32Array(count),
    earthShare: new Float32Array(count),
    longestDarkH: new Float32Array(count),
    longestNoEarthH: new Float32Array(count),
    longestNeitherH: new Float32Array(count),
    stepS,
    missionS,
  };
  const h = stepS / 3600;
  for (let k = 0; k < count; k++) {
    const a = Math.round((k * everyS) / stepS);
    const b = Math.min(sc.n, a + per + 1);
    let sun = 0;
    let earth = 0;
    let runD = 0;
    let runE = 0;
    let runN = 0;
    let bestD = 0;
    let bestE = 0;
    let bestN = 0;
    for (let i = a; i < b; i++) {
      const s = sc.sunUp[i];
      const e = sc.earthUp[i];
      sun += s;
      earth += e;
      runD = s ? 0 : runD + 1;
      runE = e ? 0 : runE + 1;
      runN = s || e ? 0 : runN + 1;
      if (runD > bestD) bestD = runD;
      if (runE > bestE) bestE = runE;
      if (runN > bestN) bestN = runN;
    }
    out.t[k] = tFirst + k * everyS;
    out.sunShare[k] = sun / (b - a);
    out.earthShare[k] = earth / (b - a);
    out.longestDarkH[k] = bestD * h;
    out.longestNoEarthH[k] = bestE * h;
    out.longestNeitherH[k] = bestN * h;
  }
  return out;
}
