// Are the pictures drawn where the numbers say? Pixel checks of the panorama, the timeline and the map.
// Written during the hackathon (15 Nov 2026) with AI assistance (Claude).
//
// Runs inside the page, served by the local server:
//   const m = await import('/validation/picture_check_browser.mjs');
//   await m.run([{ site: 'shackleton-rim', t: '2026-12-10T00:00', d: 30 }]);
//
// The page draws from its own model; this check recomputes the model independently with the engine
// and looks at the pixels the page drew:
// - panorama: is the Sun's disc bright where the engine puts the Sun, is the Earth drawn where the
//   engine puts the Earth, and is it ground below and sky above the drawn horizon at each direction;
// - timeline: does every column of the Sun and Earth rows have the colour of the share of that column's
//   time with the Sun (or the Earth) in view, sampled by the engine;
// - forgiveness map: does the value the page reads out under the pointer equal the value stored for
//   that 250 m cell in the data file, indexed here by plain arithmetic.

import { loadEphemeris } from '../src/engine/ephemeris.js';
import { Horizon } from '../src/engine/horizon.js';
import { makeSite } from '../src/engine/sky.js';
import { DEFAULT_RULES, stateAt } from '../src/engine/timeline.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OFF = [27, 31, 41];
const SUN = [255, 211, 77];
const EARTH = [77, 163, 255];
const mix = (a, b, f) => a.map((c, k) => c + (b[k] - c) * f);

async function waitForPage(t0, def) {
  const d = new Date(t0 * 1000);
  const want = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
  const lat = `${Math.abs(def.lat).toFixed(4)}° ${def.lat < 0 ? 'S' : 'N'}`;
  for (let i = 0; i < 200; i++) {
    const label = document.getElementById('momentLabel').textContent;
    const info = document.getElementById('siteInfo').textContent;
    if (label.includes(want) && info.includes(lat) && document.getElementById('sky').geom && document.getElementById('tl').geom) return true;
    await sleep(100);
  }
  return false;
}

/** Mean colour of a small square of a canvas, around a point given in CSS pixels. */
function pixel(canvas, xCss, yCss, half = 1) {
  const dpr = canvas.width / canvas.clientWidth;
  const s = Math.max(1, Math.round(half * dpr));
  const d = canvas.getContext('2d').getImageData(Math.round(xCss * dpr) - s, Math.round(yCss * dpr) - s, 2 * s + 1, 2 * s + 1).data;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i];
    g += d[i + 1];
    b += d[i + 2];
  }
  const n = d.length / 4;
  return [r / n, g / n, b / n];
}
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const angle = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
const rgb = (p) => `rgb(${p.map((v) => Math.round(v)).join(', ')})`;

export async function run(cases, { mapPoints = 60 } = {}) {
  const eph = await loadEphemeris('/data/eph/');
  const sites = Object.fromEntries((await fetch('/data/sites.json').then((r) => r.json())).sites.map((s) => [s.id, s]));
  const index = await fetch('/data/horizons/index.json').then((r) => r.json());
  const results = [];
  for (const c of cases) {
    const def = sites[c.site];
    const t0 = Date.parse(c.t + ':00Z') / 1000;
    location.hash = `site=${c.site}&t=${encodeURIComponent(c.t)}&d=${c.d}`;
    const ready = await waitForPage(t0, def);
    await sleep(400);
    const hz = await fetch('/data/horizons/' + index[c.site]).then((r) => r.json());
    const site = makeSite(def.lat, def.lon, hz.ground_m, 2);
    const horizon = new Horizon(hz.masts['2']);
    const at = (t) => stateAt(eph, site, horizon, t, DEFAULT_RULES);
    const checks = [];
    const add = (name, ok, shown, expected) => checks.push({ name, ok, shown, expected });

    // ---- panorama ----
    const sky = document.getElementById('sky');
    const g = sky.geom;
    const st = at(t0);
    const inside = (y) => y > g.top + 8 && y < g.bottom - 8;
    const sx = g.X(st.sun.az);
    const sy = g.Y(st.sun.el);
    if (st.sun.up && st.sun.fraction > 0.5 && inside(sy)) {
      const p = pixel(sky, sx, sy, 1);
      add('panorama: the Sun disc is bright where the engine puts the Sun', p[0] > 200 && p[1] > 170, rgb(p), 'bright yellow white');
    }
    const ex = g.X(st.earth.az);
    const ey = g.Y(st.earth.el);
    if (inside(ey)) {
      // The Earth is a disc when up and a ring when hidden, drawn at its true size (4.5 to 40 px).
      const ppd = g.Y(0) - g.Y(1);
      const reach = Math.ceil(Math.max(4.5, Math.min(40, st.earth.radius * ppd))) + 4;
      let found = false;
      for (let dx = -reach; dx <= reach && !found; dx += 1) {
        for (let dy = -reach; dy <= reach && !found; dy += 1) {
          const p = pixel(sky, ex + dx, ey + dy, 0);
          if (p[2] > p[0] + 30 && p[2] > 120) found = true;
        }
      }
      add('panorama: the Earth is drawn where the engine puts the Earth', found, found ? 'blue found' : 'no blue', 'blue within its drawn size');
    }
    let good = 0;
    let tested = 0;
    for (let az = 0; az < 360; az += 5) {
      if (angle(az, st.sun.az) < 25 || angle(az, st.earth.az) < 12) continue;
      const x = g.X(az);
      if (x < g.left + 6 || x > g.right - 6) continue;
      const yh = g.Y(horizon.at(az));
      if (!inside(yh - 7) || !inside(yh + 7)) continue;
      // The page strokes a light rim along the horizon; the brightest pixel near the engine's
      // horizon height must be within 2 px of it. (Ground can be darker than sky towards the Sun,
      // where the hills show their shadowed side, so light against dark is not a test.)
      // One pixel column spans 360 / width degrees of direction; on steep ground with heights stretched
      // tens of times the horizon moves several pixels within it. The line must lie within the heights
      // the horizon takes across that column, plus a pixel and a half for the stroke.
      const dAz = 360 / (g.right - g.left);
      const hs = [-1, -0.5, 0, 0.5, 1].map((f) => horizon.at(az + f * dAz));
      const yLo = g.Y(Math.max(...hs)) - 1.5;
      const yHi = g.Y(Math.min(...hs)) + 1.5;
      tested += 1;
      let best = -1;
      let bestY = yh;
      for (let y = Math.floor(yLo) - 6; y <= Math.ceil(yHi) + 6; y += 1) {
        const c = pixel(sky, x, y, 0);
        // The Sun's yellow path and the Earth's blue path can cross the horizon; the rim is a light,
        // nearly neutral line, so the paths are not taken for it.
        if ((c[2] < 110 && c[0] > 150) || c[2] > c[0] + 40) continue;
        const l = lum(c);
        if (l > best) {
          best = l;
          bestY = y;
        }
      }
      if (bestY >= yLo && bestY <= yHi) good += 1;
    }
    add('panorama: the drawn horizon line sits at the horizon height from the engine, direction by direction', tested >= 20 && good / tested >= 0.9, `${good} of ${tested} directions`, '90% or more within the column');

    // ---- timeline ----
    const tl = document.getElementById('tl');
    const tg = tl.geom;
    const rowY = (r) => 22 + r * 33 + 12;
    const span = tg.t1 - tg.t0;
    let sunGood = 0;
    let sunTested = 0;
    let earthGood = 0;
    let earthTested = 0;
    let worst = 0;
    for (let k = 1; k < 140; k++) {
      const px = Math.floor((k / 140) * tg.w);
      const ta = tg.t0 + (px / tg.w) * span;
      const tb = tg.t0 + ((px + 1) / tg.w) * span;
      // Leave out columns on a day line (drawn at UTC midnight) or the cursor.
      const dayPos = ((ta % 86400) + 86400) % 86400;
      const pxPerS = tg.w / span;
      if (dayPos * pxPerS < 3 || (86400 - dayPos) * pxPerS < 3 || px < 4) continue;
      let sunF = 0;
      let earthF = 0;
      const n = 6;
      for (let j = 0; j < n; j++) {
        const s = at(ta + ((j + 0.5) / n) * (tb - ta));
        sunF += s.sun.fraction;
        earthF += s.earth.up ? 1 : 0;
      }
      sunF /= n;
      earthF /= n;
      const x = tg.padL + px + 0.5;
      const ps = pixel(tl, x, rowY(0), 0);
      const pe = pixel(tl, x, rowY(1), 0);
      const es = mix(OFF, SUN, sunF);
      const ee = mix(OFF, EARTH, earthF);
      const ds = Math.max(...ps.map((v, i) => Math.abs(v - es[i])));
      const de = Math.max(...pe.map((v, i) => Math.abs(v - ee[i])));
      sunTested += 1;
      earthTested += 1;
      if (ds <= 40) sunGood += 1;
      if (de <= 40) earthGood += 1;
      worst = Math.max(worst, ds, de);
    }
    add('timeline: each column of the Sun row has the colour of the Sun in view', sunGood / sunTested >= 0.97, `${sunGood} of ${sunTested} columns`, '97% or more');
    add('timeline: each column of the Earth row has the colour of the Earth in view', earthGood / earthTested >= 0.97, `${earthGood} of ${earthTested} columns`, '97% or more');
    results.push({ case: c, ready, checks, worstTimelineChannel: Math.round(worst) });
  }

  // ---- forgiveness map: the value read out under the pointer against the data file ----
  const map = document.getElementById('map');
  const mv = map.mapView;
  const mapChecks = [];
  if (mv && mv.layer.show) {
    const meta = await fetch('/data/forgiveness/pole.json').then((r) => r.json());
    const raw = new Uint8Array(await fetch('/data/forgiveness/pole.bin').then((r) => r.arrayBuffer()));
    const n = meta.grid.n;
    const step = meta.grid.step_m;
    const layer = mv.layer.index;
    const rect = map.getBoundingClientRect();
    const b = mv.bounds();
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    let agree = 0;
    let tried = 0;
    const misses = [];
    for (let k = 0; k < mapPoints * 3 && tried < mapPoints; k++) {
      const col = Math.floor(rnd() * n);
      const row = Math.floor(rnd() * n);
      const x = meta.grid.x0 + (col + 0.5) * step;
      const y = meta.grid.y0 - (row + 0.5) * step;
      const cx = rect.left + ((x - b.x0) / b.span) * rect.width;
      const cy = rect.top + ((b.y0 - y) / b.span) * rect.height;
      if (cx < rect.left + 2 || cx > rect.right - 2 || cy < rect.top + 2 || cy > rect.bottom - 2) continue;
      map.dispatchEvent(new PointerEvent('pointermove', { clientX: cx, clientY: cy, bubbles: true }));
      const text = document.getElementById('mapHover').textContent;
      const m = /survives on (\d+)% of the landing days/.exec(text);
      const v = raw[layer * n * n + row * n + col];
      const expected = v === 255 ? null : v;
      const shown = m ? Number(m[1]) : null;
      tried += 1;
      if (shown === expected) agree += 1;
      else misses.push({ col, row, shown, expected });
    }
    mapChecks.push({ name: 'forgiveness map: value read out under the pointer equals the data file, cell by cell', ok: tried > 0 && agree === tried, shown: `${agree} of ${tried} cells`, expected: 'all', misses: misses.slice(0, 5) });
  } else {
    mapChecks.push({ name: 'forgiveness map: shown', ok: false, shown: 'map or colours not shown', expected: 'shown' });
  }

  const all = [...results.flatMap((r) => r.checks), ...mapChecks];
  return {
    scenarios: results.length,
    checks: all.length,
    passed: all.filter((x) => x.ok).length,
    failed: [...results.flatMap((r) => r.checks.filter((x) => !x.ok).map((x) => ({ case: `${r.case.site} ${r.case.t}`, ...x }))), ...mapChecks.filter((x) => !x.ok)],
    map: mapChecks,
    worstTimelineChannel: Math.max(...results.map((r) => r.worstTimelineChannel)),
    notReady: results.filter((r) => !r.ready).map((r) => `${r.case.site} ${r.case.t}`),
    details: results.map((r) => ({ case: `${r.case.site} ${r.case.t}`, checks: r.checks.map((x) => ({ name: x.name, ok: x.ok, shown: x.shown })) })),
  };
}
