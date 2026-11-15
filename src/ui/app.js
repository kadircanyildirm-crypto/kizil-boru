// The page: reads the controls, runs the engine, draws the views.
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).

import { LUNAR_DAY_H } from '../engine/constants.js';
import { loadEphemeris } from '../engine/ephemeris.js';
import { Horizon } from '../engine/horizon.js';
import { makeSite } from '../engine/sky.js';
import { loadTerrain, project, terrainHorizon, unproject } from '../engine/terrain.js';
import { DEFAULT_RULES, scan, slipSweep, stateAt, summarize, untilChange } from '../engine/timeline.js';
import { bestDays, goodWindows } from '../engine/windows.js';
import { landingMargin, slipMargin, uncertaintyBudget } from '../engine/margins.js';
import { drawAround } from './aroundview.js';
import { fileStem, horizonCsv, timelineCsv, windowsCsv } from './exportcsv.js';
import { fmtDate, fmtDeg, fmtDuration, fmtLatLon, fmtPct, fromInputValue, toInputValue } from './format.js';
import { MapView } from './mapview.js';
import { drawSky } from './skyview.js';
import { drawSlip } from './slipview.js';
import { drawMiniTimeline, drawTimeline } from './timelineview.js';

const $ = (id) => document.getElementById(id);

const state = {
  eph: null,
  sites: [],
  siteId: 'shackleton-rim',
  custom: { lat: -89.5, lon: 0 },
  heightM: 2,
  t0: 0, // landing: start of the mission window, unix seconds
  t: 0, // the moment shown in the panorama
  windowDays: 14,
  rules: { ...DEFAULT_RULES },
  scenarios: [],
  horizons: new Map(),
  /** terrain read in the browser: loaded on first use */
  hasTerrain: false,
  terrainPromise: null,
  live: new Map(),
  map: null,
  /** hours the vehicle survives; null when the user gave none */
  limitH: null,
  /** 'dark': any darkness counts. 'neither': only darkness while the Earth is hidden. */
  limitMode: 'dark',
  /** "what if the horizon is this many degrees off"; 0 switches the ranges off */
  horizonErrDeg: 0.1,
};

/** Everything computed for the scenario on screen. */
let current = null;
let tlGeom = null;
let slipGeom = null;
let playTimer = null;

// ---------- scenario ----------

function siteDef() {
  if (state.siteId === 'custom') {
    return { id: 'custom', name: 'Custom point', lat: state.custom.lat, lon: state.custom.lon };
  }
  return state.sites.find((s) => s.id === state.siteId) || state.sites[0];
}

function getTerrain() {
  if (!state.terrainPromise) {
    state.terrainPromise = loadTerrain('data/terrain/').catch((err) => {
      console.warn('terrain could not be loaded', err);
      return null;
    });
  }
  return state.terrainPromise;
}

async function horizonFor(def) {
  // 1. A horizon worked out beforehand from the full maps, when the height matches.
  if (def.horizonFile) {
    if (!state.horizons.has(def.id)) {
      state.horizons.set(def.id, await (await fetch('data/horizons/' + def.horizonFile)).json());
    }
    const j = state.horizons.get(def.id);
    const key = String(state.heightM);
    if (j.masts && j.masts[key]) {
      return { horizon: new Horizon(j.masts[key], { kind: 'terrain' }), groundM: j.ground_m, heightM: state.heightM, terrain: true, live: false, info: j };
    }
  }
  // 2. Terrain read in the browser, for any point the maps reach.
  if (state.hasTerrain && def.lat < -75) {
    const key = `${def.lat.toFixed(5)},${def.lon.toFixed(5)},${state.heightM}`;
    if (!state.live.has(key)) {
      $('momentLabel').textContent = 'Reading the terrain around this point…';
      const terrain = await getTerrain();
      const [x, y] = project(def.lat, def.lon);
      if (terrain && terrain.tiles.covers(x, y, (terrain.use.near_km + 1) * 1000)) {
        try {
          const res = await terrainHorizon(terrain, def.lat, def.lon, state.heightM);
          state.live.set(key, { res, err: terrain.manifest.horizon_error_vs_full_maps_deg });
        } catch (err) {
          console.warn('terrain could not be read here', err);
          state.live.set(key, null);
        }
      } else {
        state.live.set(key, null);
      }
    }
    const hit = state.live.get(key);
    if (hit) {
      return {
        horizon: new Horizon(hit.res.horizonDeg, { kind: 'terrain' }),
        groundM: hit.res.groundM,
        heightM: state.heightM,
        terrain: true,
        live: true,
        info: { horizon_dist_km: hit.res.distKm, err: hit.err, nearPixelM: hit.res.nearPixelM },
      };
    }
  }
  // 3. Otherwise a smooth Moon.
  return { horizon: Horizon.smooth(state.heightM), groundM: def.groundM || 0, heightM: state.heightM, terrain: false, live: false, info: null };
}

function tableEnd(t) {
  for (const [a, b] of state.eph.ranges()) if (t >= a && t <= b) return b;
  return null;
}

function compute(def, hz, t0, windowDays, rules, errDeg = 0) {
  const site = makeSite(def.lat, def.lon, hz.groundM, hz.heightM);
  const end = tableEnd(t0);
  if (end === null) return null;
  const t1 = Math.min(t0 + windowDays * 86400, end);
  const stepS = windowDays <= 60 ? 600 : windowDays <= 200 ? 1800 : 3600;
  const sc = scan(state.eph, site, hz.horizon, t0, t1, stepS, rules);
  const sum = summarize(state.eph, site, hz.horizon, sc);
  const truncated = t1 < t0 + windowDays * 86400 - 3600;
  // The same mission with the horizon a little lower and a little higher.
  let range = null;
  if (errDeg > 0) {
    const lower = hz.horizon.shifted(-errDeg);
    const higher = hz.horizon.shifted(errDeg);
    range = {
      low: summarize(state.eph, site, lower, scan(state.eph, site, lower, t0, t1, stepS, rules)),
      high: summarize(state.eph, site, higher, scan(state.eph, site, higher, t0, t1, stepS, rules)),
    };
  }
  return { def, hz, site, sc, sum, range, truncated, tail: {} };
}

let recomputeRun = 0;

async function recompute() {
  const run = ++recomputeRun;
  const def = siteDef();
  const hz = await horizonFor(def);
  // A newer change may have started while the terrain was being read.
  if (run !== recomputeRun) return;
  const res = compute(def, hz, state.t0, state.windowDays, state.rules, state.horizonErrDeg);
  if (!res) {
    // Clear the old numbers so they are not read as the answer for this date.
    const msg = 'This date is outside our tables. They cover 1968 to 1972 and 2016 to 2040.';
    $('momentLabel').textContent = msg;
    for (const id of ['sunCard', 'earthCard', 'linkCard', 'marginCard']) {
      $(id).querySelectorAll('p').forEach((p, i) => (p.textContent = i === 0 ? 'No data' : ''));
    }
    $('metrics').innerHTML = '';
    $('slipNote').textContent = msg;
    $('bestDays').innerHTML = '';
    marginRun++;
    return;
  }
  current = res;
  if (state.map && def.lat < -79) {
    // Switch the map view when the point on screen would fall outside it.
    const b = state.map.bounds();
    const [x, y] = project(def.lat, def.lon);
    if (x < b.x0 || x > b.x0 + b.span || y > b.y0 || y < b.y0 - b.span) {
      state.map.view = state.map.viewFor(def.lat, def.lon);
      document.querySelectorAll('.mapZoom').forEach((o) => o.classList.toggle('on', o.dataset.view === state.map.view));
    }
  }
  if (state.t < res.sc.t0 || state.t > res.sc.t1) state.t = res.sc.t0;
  renderAll();
  writeHash();
}

// ---------- "how long until" using the stretches already found ----------

function tailChange(which) {
  if (!(which in current.tail)) {
    const u = untilChange(state.eph, current.site, current.hz.horizon, current.sc.t1, which, state.rules, 120);
    current.tail[which] = u.changeAt;
  }
  return current.tail[which];
}

/** Is the condition true at the cursor, and when does that change? */
function nextChange(which) {
  const t = state.t;
  for (const iv of current.sum.intervals[which]) {
    if (t >= iv.start && t < iv.end) return { now: true, changeAt: iv.openEnd ? tailChange(which) : iv.end };
    if (iv.start > t) return { now: false, changeAt: iv.start };
  }
  return { now: false, changeAt: tailChange(which) };
}

function inText(changeAt) {
  if (changeAt == null) return null;
  return `${fmtDuration((changeAt - state.t) / 3600)} · ${fmtDate(changeAt)}`;
}

// ---------- drawing ----------

function track(body) {
  const pts = [];
  const n = Math.round(LUNAR_DAY_H);
  for (let i = 0; i <= n; i++) {
    const tt = state.t + i * 3600;
    if (!state.eph.covers(tt)) break;
    const s = stateAt(state.eph, current.site, current.hz.horizon, tt, state.rules)[body];
    pts.push({
      t: tt,
      az: s.az,
      el: s.el,
      up: s.up,
      dayMark: i > 0 && i % 24 === 0,
      label: i > 0 && i % 168 === 0 ? shortDay(tt) : null,
    });
  }
  return pts;
}

/** A day as people say it, for instance 21 Nov. */
function shortDay(t) {
  return new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function compassWord(az) {
  return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round((((az % 360) + 360) % 360) / 45) % 8];
}

/**
 * What the panorama says, in plain words: when the Sun and the Earth go behind the hills over the
 * picture's lunar day, from the same hourly paths that are drawn.
 */
function skyTakeaway(sunTrack, earthTrack) {
  const span = `${Math.round(sunTrack.length / 24)} days`;
  const story = (pts, upWords) => {
    if (!pts.length) return '';
    const first = pts[0];
    const at = pts.findIndex((p) => p.up !== first.up);
    if (at < 0) return first.up ? upWords.always : upWords.never;
    let end = at;
    while (end < pts.length && pts[end].up === pts[at].up) end++;
    const p = pts[at];
    const length = `${fmtDuration(end - at)}${end >= pts.length ? ' or more' : ''}`;
    return first.up ? upWords.goes(compassWord(p.az), shortDay(p.t), length) : upWords.comes(compassWord(p.az), shortDay(p.t));
  };
  const sun = story(sunTrack, {
    always: `stays above the hills for the next ${span}: sunlight all along`,
    never: `stays behind the hills for the next ${span}`,
    goes: (dir, day, length) => `goes behind the hills in the ${dir} on ${day}, for ${length}`,
    comes: (dir, day) => `is behind the hills now and comes back in the ${dir} on ${day}`,
  });
  const earth = story(earthTrack, {
    always: `stays in view for the next ${span}: a direct link all along`,
    never: `stays below the hills for the next ${span}: no direct link`,
    goes: (dir, day, length) => `sets behind the hills in the ${dir} on ${day}, out of sight for ${length}`,
    comes: (dir, day) => `is below the hills now and rises in the ${dir} on ${day}`,
  });
  return `<p><span class="dot sun" aria-hidden="true"></span>The Sun ${sun}.</p><p><span class="dot earth" aria-hidden="true"></span>The Earth ${earth}.</p>`;
}

/** Compass direction of the middle of the Earth's monthly loop, so the panorama is centred on it. */
function earthMeanAzimuth(site) {
  // The Earth hovers around the point of the sky above lunar longitude 0, latitude 0.
  const d = [384400 - site.pos[0], -site.pos[1], -site.pos[2]];
  const e = d[0] * site.east[0] + d[1] * site.east[1] + d[2] * site.east[2];
  const n = d[0] * site.north[0] + d[1] * site.north[1] + d[2] * site.north[2];
  return (Math.atan2(e, n) * 180) / Math.PI;
}

/** What the next change of the Sun is: a sunset, a sunrise, or the Earth passing in front of it. */
function sunChangeWord(nc) {
  if (!nc.changeAt) return null;
  const probe = (t) => stateAt(state.eph, current.site, current.hz.horizon, t, state.rules).sun;
  if (nc.now) {
    const after = probe(nc.changeAt + 120);
    return after.overHorizon > 0 && after.eclipsed > 0.99 ? 'Eclipse (the Earth covers the Sun)' : 'Sunset';
  }
  const before = probe(nc.changeAt - 120);
  return before.overHorizon > 0 && before.eclipsed > 0.99 ? 'Sunlight returns after the eclipse' : 'Sunrise';
}

function setCard(id, stateText, detail, next) {
  const el = $(id);
  el.querySelector('.state').textContent = stateText;
  el.querySelector('.detail').textContent = detail;
  el.querySelector('.next').textContent = next;
}

function renderMoment() {
  if (!current) return;
  const { def, hz, site, sc, sum } = current;
  const st = stateAt(state.eph, site, hz.horizon, state.t, state.rules);

  // The next set or rise of each body, marked on its path if it falls within the picture's lunar day.
  const eventFor = (body) => {
    const nc = nextChange(body);
    if (!nc.changeAt || nc.changeAt - state.t > LUNAR_DAY_H * 3600) return null;
    const s = stateAt(state.eph, site, hz.horizon, nc.changeAt, state.rules)[body];
    const word = body === 'sun' ? sunChangeWord(nc) : nc.now ? 'Earthset' : 'Earthrise';
    const hhmm = new Date(nc.changeAt * 1000).toISOString().slice(11, 16);
    return { az: s.az, el: s.el, text: `${word} · ${shortDay(nc.changeAt)}, ${hhmm}` };
  };
  const sunTrack = track('sun');
  const earthTrack = track('earth');
  $('sky').geom = drawSky($('sky'), {
    horizon: hz.horizon,
    centerAz: earthMeanAzimuth(site),
    sun: st.sun,
    earth: st.earth,
    sunTrack,
    earthTrack,
    sunEvent: eventFor('sun'),
    earthEvent: eventFor('earth'),
    distKm: hz.info && hz.info.horizon_dist_km ? hz.info.horizon_dist_km : null,
    days: LUNAR_DAY_H / 24,
  });
  $('skyTakeaway').innerHTML = skyTakeaway(sunTrack, earthTrack);
  tlGeom = drawTimeline($('tl'), sc, sum, state.t);
  $('tl').geom = tlGeom;
  // Words for screen readers, the same facts the pictures show.
  const compass = (az) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round((((az % 360) + 360) % 360) / 45) % 8];
  const where = (b, name) =>
    `${name} ${b.up ? 'in view' : 'hidden'}, ${Math.abs(b.clearance).toFixed(1)} degrees ${b.clearance >= 0 ? 'above' : 'below'} the horizon towards the ${compass(b.az)}`;
  $('sky').setAttribute('aria-label', `Horizon panorama at ${fmtDate(state.t)}. ${where(st.sun, 'Sun')}. ${where(st.earth, 'Earth')}.`);
  $('tl').setAttribute(
    'aria-label',
    `Mission timeline from ${fmtDate(sc.t0)} for ${fmtDuration(sum.hours)}: sunlight ${fmtPct(sum.sunHours / sum.hours)} of the time, Earth in view ${fmtPct(sum.earthHours / sum.hours)}. Use the left and right arrow keys to move through time, with Shift for whole days.`,
  );
  $('momentLabel').textContent =
    `Showing ${fmtDate(state.t)}, ${fmtDuration((state.t - sc.t0) / 3600)} after landing.` +
    (current.truncated ? ` Our tables end on ${fmtDate(sc.t1, false)}, so this mission is cut short there.` : '');

  // For terrain sites: how far away is the ground that forms the horizon in a direction?
  const ridge = (az) => {
    const dist = hz.info && hz.info.horizon_dist_km;
    if (!dist) return '';
    const k = Math.round(((((az % 360) + 360) % 360) / 360) * dist.length) % dist.length;
    const d = dist[k];
    return ` · ridge ${d < 1 ? `${Math.round(d * 1000)} m` : `${d.toFixed(1)} km`} away`;
  };

  const sun = nextChange('sun');
  const sunIn = inText(sun.changeAt);
  setCard(
    'sunCard',
    st.sun.eclipsed >= 1 && st.sun.overHorizon > 0
      ? 'Hidden by the Earth'
      : st.sun.up
        ? st.sun.fraction > 0.999 ? 'Up' : `Up, ${fmtPct(st.sun.fraction)} of the disc`
        : 'Down',
    (st.sun.eclipsed > 0 && st.sun.overHorizon > 0 ? `Eclipse: the Earth covers ${fmtPct(st.sun.eclipsed)} · ` : '') +
      `${fmtDeg(Math.abs(st.sun.clearance), 2)} ${st.sun.clearance >= 0 ? 'above' : 'below'} the horizon · elevation ${fmtDeg(st.sun.el, 2)}${ridge(st.sun.az)}`,
    sunIn
      ? `${sunChangeWord(sun)} in ${sunIn}`
      : `Stays ${st.sun.up ? 'up' : 'down'} for months`,
  );

  const earth = nextChange('earth');
  const earthIn = inText(earth.changeAt);
  setCard(
    'earthCard',
    st.earth.up ? 'In view' : 'Hidden',
    `${fmtDeg(Math.abs(st.earth.clearance), 2)} ${st.earth.clearance >= 0 ? 'above' : 'below'} the horizon · elevation ${fmtDeg(st.earth.el, 2)}${ridge(st.earth.az)}`,
    earthIn ? `${st.earth.up ? 'Earthset' : 'Earthrise'} in ${earthIn}` : `Stays ${st.earth.up ? 'in view' : 'hidden'} for months`,
  );

  const link = $('linkCard');
  link.classList.toggle('bad', !st.sun.up && !st.earth.up);
  if (st.sun.up && st.earth.up) {
    const u = inText(nextChange('both').changeAt);
    setCard('linkCard', 'Sunlight and a direct link', 'Solar power, and the Earth can be reached directly.', u ? `Both last another ${u}` : 'Both last for months');
  } else if (st.sun.up) {
    setCard('linkCard', 'Sunlight, no direct link', 'Solar power; the Earth is hidden, so contact needs a relay.', earthIn ? `Direct link returns in ${earthIn}` : '');
  } else if (st.earth.up) {
    setCard('linkCard', 'Direct link, no sunlight', 'The Earth can be reached; the lander runs on stored energy.', sunIn ? `Sunlight returns in ${sunIn}` : '');
  } else {
    const u = inText(nextChange('neither').changeAt);
    setCard('linkCard', 'No sunlight, no direct link', 'Stored energy only, and no direct contact with the Earth.', u ? `This ends in ${u}` : 'This lasts for months');
  }
}

function metric(cls, k, v, s, r = '') {
  return `<tr class="${cls}"><th scope="row"><span class="dot" aria-hidden="true"></span>${k}</th><td class="v">${v}</td><td class="s">${s}</td><td class="r">${r || '–'}</td></tr>`;
}

function span(iv) {
  if (!iv || iv.hours <= 0) return 'never in this mission';
  return `${fmtDate(iv.start, false)} to ${fmtDate(iv.end, false)}${iv.openEnd ? ', still going at the end' : ''}${iv.openStart ? ', already going at landing' : ''}`;
}

function dur(iv) {
  if (!iv || iv.hours <= 0) return 'none';
  return fmtDuration(iv.hours) + (iv.openEnd || iv.openStart ? ' or more' : '');
}

function renderMetrics() {
  const { sum, range } = current;
  const tail = '';
  const pr = (f) => {
    if (!range) return '';
    const a = f(range.low);
    const b = f(range.high);
    const lo = fmtPct(Math.min(a, b));
    const hi = fmtPct(Math.max(a, b));
    return lo === hi ? `no change${tail}` : `${lo} to ${hi}${tail}`;
  };
  const hr = (key) => {
    if (!range) return '';
    const a = range.low[key] ? range.low[key].hours : 0;
    const b = range.high[key] ? range.high[key].hours : 0;
    const lo = fmtDuration(Math.min(a, b));
    const hi = fmtDuration(Math.max(a, b));
    return lo === hi ? `no change${tail}` : `${lo} to ${hi}${tail}`;
  };
  const head = `<thead><tr><th scope="col">Over the mission</th><th scope="col">Value</th><th scope="col">Detail</th><th scope="col">${range ? `If the horizon is ${state.horizonErrDeg}° off` : 'Horizon error'}</th></tr></thead>`;
  $('metrics').innerHTML = `<table class="metricTable">${head}<tbody>` + [
    metric('sun', 'Sunlight', fmtPct(sum.sunHours / sum.hours), `${fmtDuration(sum.sunHours)} of ${fmtDuration(sum.hours)}`, pr((m) => m.sunHours / m.hours)),
    metric('sun', 'Longest darkness', dur(sum.longestDark), span(sum.longestDark), hr('longestDark')),
    metric('earth', 'Earth in view', fmtPct(sum.earthHours / sum.hours), `${fmtDuration(sum.earthHours)} of ${fmtDuration(sum.hours)}`, pr((m) => m.earthHours / m.hours)),
    metric('earth', 'Longest without Earth', dur(sum.longestNoEarth), span(sum.longestNoEarth), hr('longestNoEarth')),
    metric('both', 'Sun and Earth together', fmtPct(sum.bothHours / sum.hours), `${fmtDuration(sum.bothHours)} of ${fmtDuration(sum.hours)}`, pr((m) => m.bothHours / m.hours)),
    metric('gap', 'Longest with neither', dur(sum.longestNeither), span(sum.longestNeither), hr('longestNeither')),
    sunWhileHidden(sum, range, tail),
  ].join('') + '</tbody></table>';
}

/** VIPER's planners asked: how much is the Sun up while the Earth is down? */
function sunWhileHidden(sum, range, tail) {
  const share = (m) => {
    const hidden = m.hours - m.earthHours;
    return hidden > 1e-6 ? (m.sunHours - m.bothHours) / hidden : null;
  };
  const v = share(sum);
  if (v === null) return metric('sun', 'Sun while the Earth is hidden', 'n/a', 'the Earth never sets in this mission');
  let r = '';
  if (range) {
    const a = share(range.low);
    const b = share(range.high);
    if (a !== null && b !== null) {
      const lo = fmtPct(Math.min(a, b));
      const hi = fmtPct(Math.max(a, b));
      r = lo === hi ? `no change${tail}` : `${lo} to ${hi}${tail}`;
    }
  }
  return metric('sun', 'Sun while the Earth is hidden', fmtPct(v), `share of the ${fmtDuration(sum.hours - sum.earthHours)} without a direct link`, r);
}

// ---------- files ----------

function saveText(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1000);
}

/** Link that opens NASA Moon Trek centred on a place. */
function moonTrekUrl(lat, lon) {
  const l = ((lon + 540) % 360) - 180;
  if (lat <= -60) {
    // South polar stereographic view, coordinates in metres.
    const rho = 2 * 1737400 * Math.tan((((90 + lat) / 2) * Math.PI) / 180);
    const x = rho * Math.sin((l * Math.PI) / 180);
    const y = rho * Math.cos((l * Math.PI) / 180);
    return `https://trek.nasa.gov/moon/#v=0.1&x=${x.toFixed(0)}&y=${y.toFixed(0)}&z=7&p=urn%3Aogc%3Adef%3Acrs%3AIAU2000%3A%3A30120&d=`;
  }
  return `https://trek.nasa.gov/moon/#v=0.1&x=${l.toFixed(5)}&y=${lat.toFixed(5)}&z=9&p=urn%3Aogc%3Adef%3Acrs%3AEPSG%3A%3A104903&d=`;
}

function renderSiteInfo() {
  const def = current.def;
  const src = def.sourceUrl ? ` · <a href="${def.sourceUrl}" target="_blank" rel="noopener" title="Coordinates: ${def.source}">source</a>` : '';
  const l = ((def.lon + 540) % 360) - 180;
  const tools =
    ` · <a href="${moonTrekUrl(def.lat, def.lon)}" target="_blank" rel="noopener">Moon Trek</a>` +
    ` · <a href="https://quickmap.lroc.im-ldi.com/" target="_blank" rel="noopener" title="Type ${def.lat.toFixed(4)}, ${l.toFixed(4)} into the search box">QuickMap</a>`;
  const note = def.note ? `<br>${def.note}` : '';
  $('siteInfo').innerHTML = `${fmtLatLon(def.lat, def.lon)}${src}${tools}${note}`;
  $('landingBtn').hidden = !def.landed;
  $('customBox').hidden = state.siteId !== 'custom';
  const hz = current.hz;
  const seen = `Seen from ${hz.heightM} m above the ground`;
  const scale = 'Heights are stretched.';
  if (!hz.terrain) {
    $('skyNote').textContent = `Smooth Moon here: our terrain maps cover only the south polar cap, so real hills may shift sunrise and sunset by hours. ${seen}.`;
  } else if (hz.live) {
    const maps = hz.info.nearPixelM === 20 ? '20 m map near the point' : '80 m map near the point';
    $('skyNote').textContent = `NASA LOLA terrain, read in your browser (${maps}); about ${hz.info.err.rms}° from the full maps on average. ${seen}, ground at ${Math.round(hz.groundM)} m. ${scale}`;
  } else {
    $('skyNote').textContent = `Terrain: ${hz.info.dem.join(', ')}. ${seen}, ground at ${Math.round(hz.groundM)} m. ${scale}`;
  }
}

function renderMethod() {
  const hz = current.hz;
  $('method').innerHTML = `<ul>
    <li><strong>Sun and Earth directions</strong> come from the JPL DE440 ephemeris and lunar orientation, read with NAIF SPICE and stored as tables.
      We checked 6,430 values against the <a href="https://ssd.jpl.nasa.gov/horizons/" target="_blank" rel="noopener">JPL Horizons System</a>: the largest difference is 0.0002°.</li>
    <li><strong>Durations</strong> were checked against an independent step by step SPICE calculation over 90 days: the largest difference is a quarter of an hour.</li>
    <li><strong>The page checks itself.</strong> In 40 test cases its table, cards and sentences agreed with the engine in 336 of 336 checks. In 32 cases its pictures agreed with it pixel by pixel in 130 of 130.</li>
    <li><strong>No atmosphere, no refraction.</strong> The horizon is the terrain or the edge of the lunar sphere.</li>
    <li><strong>Horizon used here:</strong> ${hz.terrain ? 'terrain maps, 720 directions: NASA LOLA near the south pole, SLDEM2015 (LOLA combined with JAXA Kaguya images) elsewhere.' : 'a smooth Moon. Terrain is included for the listed sites and for points you click near the south pole.'}</li>
    <li><strong>Why the range uses 0.1°:</strong> on the polar ridges, going from NASA's 20 m map to its 10 m map moves the horizon by 0.09° on average (95% of directions within 0.24°).</li>
    <li><strong>Eclipses are included.</strong> When the Earth passes in front of the Sun the sunlight drops, even with the Sun high in the sky.</li>
    <li><strong>Not included:</strong> lander tilt, panel pointing, temperature, relay satellites and ground station schedules.</li>
  </ul>`;
}

function renderValidation() {
  const v = state.validation;
  if (!v) return;
  const link = (text, url) => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;
  const hm = (iso) => iso.slice(11, 16);
  const minutes = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 60000);
  const signed = (x, unit) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x)}${unit}`;
  const rows = [];
  rows.push([
    `Direction of the Sun and the Earth, ${v.horizons.values.toLocaleString('en-US')} values at ${v.horizons.points} points on the Moon`,
    link('JPL Horizons System', v.horizons.sourceUrl),
    'same places and instants',
    `at most ${v.horizons.worstElevationDeg.toFixed(4)}°`,
  ]);
  for (const r of v.apollo.rows) {
    const star = Math.abs(r.differenceDeg) > 1 ? ' *' : '';
    rows.push([
      `Sun angle at touchdown, ${r.name}, ${fmtDate(Date.parse(r.landing) / 1000)}${star}`,
      `${r.publishedSunAngleDeg.toFixed(1)}° · ${link('NASA SP-4029', v.apollo.sourceUrl)}`,
      `${r.oursDeg.toFixed(2)}°`,
      `${r.differenceDeg > 0 ? '+' : '−'}${Math.abs(r.differenceDeg).toFixed(2)}°`,
    ]);
  }
  const e = v.eclipse;
  rows.push([
    'Eclipse of 14 March 2025 at the Blue Ghost landing site: first and last contact, UTC **',
    `${hm(e.published.firstContact)} to ${hm(e.published.lastContact)} · ${link('Firefly Aerospace', e.published.sourceUrl)}`,
    `${hm(e.firstContact)} to ${hm(e.lastContact)}`,
    `${signed(minutes(e.firstContact, e.published.firstContact), ' min')}, ${signed(minutes(e.lastContact, e.published.lastContact), ' min')}`,
  ]);
  rows.push([
    'Same eclipse: how long the Sun was fully hidden',
    `about ${fmtDuration(e.published.totalPhaseHours)}`,
    fmtDuration(e.totalPhaseHours),
    signed(Math.round((e.totalPhaseHours - e.published.totalPhaseHours) * 60), ' min'),
  ]);
  const d = v.daylight;
  rows.push([
    'Daylight from touchdown to sunset, Blue Ghost Mission 1 ***',
    `${d.publishedHours} h · ${link('Firefly Aerospace', d.sourceUrl)}`,
    d.terrain ? `${d.oursHours} h with terrain (${d.smoothHours} h on a smooth Moon)` : `${d.oursHours} h on a smooth Moon`,
    signed(Number((d.oursHours - d.publishedHours).toFixed(1)), ' h'),
  ]);
  rows.push([
    `Durations over ${v.durations.days} days, ${v.durations.numbers} numbers at 3 points`,
    'independent step by step SPICE run',
    'same places and dates',
    `at most ${v.durations.worstDifferenceHours} h`,
  ]);
  $('validationRows').innerHTML = rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');
  $('validationMade').textContent = `Numbers regenerated ${v.made.replace('T', ' ').replace('Z', ' UTC')}`;
  $('validationNote').innerHTML = `
    <p>* NASA's Apollo 16 summary says the launch window aimed at a Sun elevation of 11.9° and that the lander stayed in orbit six hours longer than planned. Our value is for the real touchdown time. Six hours of slip moved the Sun by almost 3°.</p>
    <p>** Firefly's page gives the times as CST. Texas was on daylight time (UTC−5) on that date, so we read 12 am as 05:00 UTC; read that way, all four published times agree with ours within a minute.</p>
    <p>*** ${d.terrain ? `With the SLDEM2015 terrain horizon the gap shrank from ${(d.smoothHours - d.publishedHours).toFixed(1)} h to ${(d.oursHours - d.publishedHours).toFixed(1)} h. Firefly does not say how it counted daylight; counting until half of the Sun is gone gives ${d.oursHalfDiscHours} h.` : 'We have no terrain for this site.'}</p>`;

  const rg = v.ridges;
  if (rg && rg.results2m && rg.results2m.length) {
    const names = { c1_2m: 'Connecting ridge C1', c2_2m: 'Connecting ridge C2', s_2m_illum: 'Shackleton rim, most light', s_2m_visib: 'Shackleton rim, longest sight of the Sun' };
    $('ridges').hidden = false;
    $('ridgesIntro').innerHTML = `${link('Gläser et al., Illumination conditions at the lunar poles', rg.sourceUrl)} list the best lit points near the poles, worked out from a 20 m LOLA map, hourly over ${rg.span.split(',')[0].replace(' to ', ' to ')}. We used the same points, the same period, the same definitions and NASA's newer 20 m map.`;
    $('ridgesRows').innerHTML = rg.results2m
      .map((r) => {
        const p = r.published;
        const o = r.ours;
        return `<tr><td>${names[r.key] || r.key} (${r.lat.toFixed(4)}°, ${r.lon.toFixed(2)}° E)</td>
          <td>${p[0].toFixed(1)}%</td><td>${o.avgIllum.toFixed(1)}%</td>
          <td>${p[1].toFixed(1)}%</td><td>${o.visibility.toFixed(1)}%</td>
          <td>${p[2]} h</td><td>${o.maxShadowH} h</td></tr>`;
      })
      .join('');
    $('ridgesNote').textContent =
      'At ground level the answer on a ridge is decided by the first few tens of metres around the observer, which no map resolves: at Connecting ridge C1 our ground level value moves from 46% to 72% depending on whether the ground within 40 m is counted. A panel two metres up is free of that, which is why the page uses 2 m by default and why the listed sites near the pole use the 20 m map.';
  }

  const lt = v.longTerm;
  if (!lt) return;
  const pct = (x) => `${(100 * x).toFixed(1)}%`;
  $('longTerm').hidden = false;
  $('longTermIntro').innerHTML = `${link('NASA Goddard PGDA, Lunar Polar Illumination', lt.sourceUrl)} gives, for every 60 m or 120 m pixel, the share of hourly steps over 18.6 years with any part of the disc above the terrain. We counted the same thing with our own horizons over ${lt.span}.`;
  $('longTermRows').innerHTML = lt.rows
    .map((r) => {
      const o = r.ours;
      return `<tr><td>${r.name}</td>
        <td>${pct(r.nasaSun)}</td><td>${pct(r.nasaSunNeighbours[0])} to ${pct(r.nasaSunNeighbours[1])}</td>
        <td>${pct(o['2'].sun)}</td><td>${pct(o['0'].sun)} and ${pct(o['10'].sun)}</td>
        <td>${pct(r.nasaEarth)}</td><td>${pct(o['2'].earth)}</td></tr>`;
    })
    .join('');
  const rr = v.longTermRandom;
  if (rr) {
    const g = rr.results.mast_0_m;
    $('longTermIntro').innerHTML += ` At ${rr.points} random points within ${rr.within_km_of_pole} km of the pole, for an observer on the ground, our sunlight share differs from NASA's map by ${g.sun_all_points.median_abs_points} points in the middle case, ${Math.round(100 * g.sun_all_points.within_5_points)}% of the points are within 5 points, and the correlation is ${g.sun_all_points.correlation}. For Earth visibility the middle difference is ${g.earth_all_points.median_abs_points} points. The table below shows our listed sites, which include the hardest cases.`;
  }
  $('longTermNote').textContent =
    'These NASA maps are for the ground and were made from coarser terrain. Away from the ridges we agree to a few points. On the ridges NASA\'s own neighbouring pixels differ by tens of points, as do our numbers for the ground and for 2 m up; the study above, at the same 20 m detail as ours, is the fairer test there.';
}

function renderScenarios() {
  const body = $('scenarios');
  $('scenarioTable').hidden = state.scenarios.length === 0;
  const tab = document.querySelector('[data-tab="compare"]');
  if (tab) tab.textContent = state.scenarios.length ? `Compare (${state.scenarios.length})` : 'Compare';
  body.innerHTML = '';
  const best = (f) => Math.min(...state.scenarios.map(f));
  const bDark = best((s) => (s.sum.longestDark ? s.sum.longestDark.hours : 0));
  const bGap = best((s) => (s.sum.longestNeither ? s.sum.longestNeither.hours : 0));
  state.scenarios.forEach((s, i) => {
    const tr = document.createElement('tr');
    const dk = s.sum.longestDark ? s.sum.longestDark.hours : 0;
    const gp = s.sum.longestNeither ? s.sum.longestNeither.hours : 0;
    const multi = state.scenarios.length > 1;
    // The limit is named only when the rows were added with different limits.
    const mixed = new Set(state.scenarios.map((x) => x.limit)).size > 1;
    const survives = s.verdict
      ? `<strong class="${s.verdict === 'Yes' ? 'yes' : 'no'}">${s.verdict}</strong><small>${s.margin}</small>${mixed ? `<small>limit ${s.limit}</small>` : ''}`
      : '<small>no limit set</small>';
    tr.innerHTML = `<td>${s.label}</td><td><canvas></canvas></td>
      <td class="survives">${survives}</td>
      <td>${fmtPct(s.sum.sunHours / s.sum.hours)}</td>
      <td class="${multi && dk === bDark ? 'best' : ''}">${dur(s.sum.longestDark)}</td>
      <td>${fmtPct(s.sum.earthHours / s.sum.hours)}</td>
      <td>${dur(s.sum.longestNoEarth)}</td>
      <td class="${multi && gp === bGap ? 'best' : ''}">${dur(s.sum.longestNeither)}</td>
      <td><button type="button" data-i="${i}">Remove</button></td>`;
    body.appendChild(tr);
    drawMiniTimeline(tr.querySelector('canvas'), s.sc);
    tr.querySelector('button').addEventListener('click', () => {
      state.scenarios.splice(i, 1);
      renderScenarios();
    });
  });
}

function renderSlip() {
  const { site, hz } = current;
  const end = tableEnd(state.t0);
  const start = state.eph.ranges().find(([a, b]) => state.t0 >= a && state.t0 <= b)[0];
  const mission = state.windowDays * 86400;
  const tFirst = Math.max(state.t0 - 30 * 86400, start);
  const tLast = Math.min(state.t0 + 90 * 86400, end - mission);
  if (tLast - tFirst < 5 * 86400) {
    $('slipNote').textContent = 'Too close to the end of our tables to show other landing dates.';
    return;
  }
  const stepS = state.windowDays <= 60 ? 600 : 3600;
  const sweep = (horizon) => slipSweep(state.eph, site, horizon, tFirst, tLast, 86400, mission, stepS, state.rules);
  const sw = sweep(hz.horizon);
  const err = state.horizonErrDeg;
  // Lower horizon: the kind case. Higher horizon: the harsh case.
  const kind = err > 0 ? sweep(hz.horizon.shifted(-err)) : null;
  const harsh = err > 0 ? sweep(hz.horizon.shifted(err)) : null;
  current.sweep = sw;
  const key = state.limitMode === 'neither' ? 'longestNeitherH' : 'longestDarkH';
  slipGeom = drawSlip($('slip'), sw, state.t0, state.limitH, { key, kind, harsh });
  let lo = Infinity;
  let hi = -Infinity;
  let yes = 0;
  let maybe = 0;
  for (let k = 0; k < sw.t.length; k++) {
    lo = Math.min(lo, sw[key][k]);
    hi = Math.max(hi, sw[key][k]);
    if (!state.limitH) continue;
    const worst = harsh ? harsh[key][k] : sw[key][k];
    const best = kind ? kind[key][k] : sw[key][k];
    if (worst <= state.limitH) yes++;
    else if (best <= state.limitH) maybe++;
  }
  const what = state.limitMode === 'neither' ? 'longest darkness with the Earth hidden' : 'longest darkness';
  let text = `Across these ${sw.t.length} landing days the ${what} of the mission ranges from ${fmtDuration(lo)} to ${fmtDuration(hi)}.`;
  if (state.limitH) {
    text += ` With a ${state.limitH} hour limit, ${yes} landing days work (green)`;
    text += err > 0 ? `, ${maybe} depend${maybe === 1 ? 's' : ''} on whether the horizon is ${err}° off (amber)` : '';
    text += ` and ${sw.t.length - yes - maybe} do not (red).`;
  } else {
    text += ' Enter a survival limit, or pick a real planning number, to see which landing days work.';
  }
  $('slipNote').textContent = text;
}

// ---------- landing a little off target ----------

let aroundCells = null;
let aroundGeom = null;
let aroundRun = 0;

function renderAround() {
  if (!aroundCells) return;
  const key = state.limitMode === 'neither' ? 'neitherH' : 'darkH';
  aroundGeom = drawAround($('aroundCanvas'), aroundCells, 5, state.limitH, key);
  const ok = aroundCells.filter(Boolean);
  if (!ok.length) return;
  const sun = ok.map((c) => c.sunShare);
  const dark = ok.map((c) => c.darkH);
  const radius = Number($('aroundRadius').value);
  const far = (m) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);
  // The grid reaches the chosen distance east, west, north and south; its corners lie 1.4 times as far.
  // The spots inside the circle of that distance are among the ones the margin card tests.
  const inside = aroundCells.filter((c, k) => c && ((k % 5) - 2) ** 2 + (Math.floor(k / 5) - 2) ** 2 <= 4);
  let text = `On a grid reaching ${far(radius)} each way from the target, sunlight over the mission ranges from ${fmtPct(Math.min(...sun))} to ${fmtPct(Math.max(...sun))}, and the longest darkness from ${fmtDuration(Math.min(...dark))} to ${fmtDuration(Math.max(...dark))}.`;
  if (state.limitH) {
    const good = ok.filter((c) => c[key] <= state.limitH).length;
    const goodInside = inside.filter((c) => c[key] <= state.limitH).length;
    text += ` With the ${state.limitH} hour limit, ${goodInside} of the ${inside.length} spots within ${far(radius)} keep the vehicle alive, and ${good} of all ${ok.length} on the grid, whose corners are about ${far(Math.round((radius * Math.SQRT2) / 10) * 10)} away (green bars).`;
  }
  $('aroundText').textContent = text;
}

async function checkAround() {
  if (!current) return;
  const run = ++aroundRun;
  const terrain = await getTerrain();
  if (!terrain) return;
  const radius = Number($('aroundRadius').value);
  const n = 5;
  const { def, sc } = current;
  const [cx, cy] = project(def.lat, def.lon);
  $('aroundBody').hidden = false;
  $('aroundText').textContent = 'Reading the terrain for 25 landing spots…';
  const cells = [];
  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) {
      const x = cx + ((ix - 2) * radius) / 2;
      const y = cy + ((2 - iy) * radius) / 2;
      if (!terrain.tiles.covers(x, y, (terrain.use.near_km + 1) * 1000)) {
        cells.push(null);
        continue;
      }
      const p = unproject(x, y);
      let hz;
      try {
        hz = await spotHorizon(terrain, p.lat, p.lon);
      } catch {
        cells.push(null);
        continue;
      }
      if (run !== aroundRun) return; // a newer check has started
      const site = makeSite(p.lat, p.lon, hz.groundM, state.heightM);
      const horizon = new Horizon(hz.horizonDeg);
      const s = scan(state.eph, site, horizon, sc.t0, sc.t1, Math.max(1200, sc.stepS), state.rules);
      const m = summarize(state.eph, site, horizon, s);
      cells.push({
        lat: p.lat,
        lon: p.lon,
        sunShare: m.sunHours / m.hours,
        darkH: m.longestDark ? m.longestDark.hours : 0,
        neitherH: m.longestNeither ? m.longestNeither.hours : 0,
      });
    }
    // Let the page breathe between rows.
    await new Promise((r) => setTimeout(r, 0));
  }
  aroundCells = cells;
  renderAround();
}

/** Read the forgiveness controls and redraw the map. */
function applyLayer() {
  if (!state.map) return;
  const show = $('mapLayer').value === 'forgive';
  const mission = Number($('fgMission').value);
  const limit = Number($('fgLimit').value);
  state.map.setLayer({ show, index: mission * 3 + limit, accuracy: Number($('fgAccuracy').value) });
  $('fgLegend').hidden = !show;
  const meta = state.forgiveness;
  if (meta) {
    $('fgNote').textContent = show
      ? `Colour: on how many of 365 landing days (${meta.landing_days.split(' to ')[0]} to ${meta.landing_days.split(' to ')[1].split(',')[0]}) the lander survives, at the worst spot within the chosen accuracy. 250 m grid, NASA LOLA terrain. NASA's site selection favours places robust to timing (George et al., NTRS 20250011660).`
      : '';
    if (show && mission === 0 && limit === 2) {
      $('fgNote').textContent = 'A 6 day mission lasts 144 hours, so no darkness inside it can reach 150 hours: every spot passes. Choose a longer mission or a tighter limit.';
    }
  }
  describeMapPlan();
}

// The map is made for 3 mission lengths and 3 survival limits. It shows the plan set at the top of
// the page whenever that plan is one of them, and says which plan it shows.
const FG_MISSIONS = [6, 14, 30];
const FG_LIMITS = [
  { h: 50, mode: 'neither', text: '50 h dark with the Earth hidden' },
  { h: 85, mode: 'dark', text: '85 h of darkness' },
  { h: 150, mode: 'dark', text: '150 h of darkness' },
];

function planLayer() {
  const m = FG_MISSIONS.indexOf(state.windowDays);
  const l = FG_LIMITS.findIndex((x) => x.h === state.limitH && x.mode === state.limitMode);
  return m >= 0 && l >= 0 ? { m, l } : null;
}

/** The map's plan closest to the plan at the top: nearest mission length (the longer one on a tie),
    nearest limit of the same kind (the shorter one on a tie). */
function nearestLayer() {
  if (state.limitH == null) return null;
  const m = FG_MISSIONS.reduce((a, d, i) => (Math.abs(d - state.windowDays) <= Math.abs(FG_MISSIONS[a] - state.windowDays) ? i : a), 0);
  const same = FG_LIMITS.map((x, i) => ({ ...x, i })).filter((x) => x.mode === state.limitMode);
  if (!same.length) return null;
  const l = same.reduce((a, b) => (Math.abs(b.h - state.limitH) < Math.abs(a.h - state.limitH) ? b : a)).i;
  return { m, l };
}

function syncMapToPlan(force = false) {
  if (!state.map || !state.forgiveness) return;
  const p = planLayer() || nearestLayer();
  const changed = !!p && ($('fgMission').value !== String(p.m) || $('fgLimit').value !== String(p.l));
  if (changed) {
    $('fgMission').value = String(p.m);
    $('fgLimit').value = String(p.l);
  }
  if (changed || force) applyLayer();
  else describeMapPlan();
}

function describeMapPlan() {
  if (!state.forgiveness) return;
  if ($('mapLayer').value !== 'forgive') {
    $('mapIntro').textContent = 'Terrain only. Blue dots are listed sites.';
    return;
  }
  const m = Number($('fgMission').value);
  const l = Number($('fgLimit').value);
  const p = planLayer();
  const what = `${FG_MISSIONS[m]} days, ${FG_LIMITS[l].text}`;
  $('mapIntro').textContent =
    p && p.m === m && p.l === l
      ? `Brighter: more of a year's landing days survived. Your plan: ${what}.`
      : `Brighter: more of a year's landing days survived. Nearest plan to yours: ${what}.`;
  $('mapIntro').title = $('mapIntro').textContent;
}

function drawMap() {
  if (!state.map || !current) return;
  state.map.draw({
    sites: state.sites.filter((x) => x.lat < -79),
    selected: { lat: current.def.lat, lon: current.def.lon },
  });
}

// ---------- margins: how much can go wrong before the mission fails ----------

let marginRun = 0;

/** Give the page a turn to draw and to take clicks. A message, not a timer: timers slow down in hidden tabs. */
const breathe = () =>
  new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(0);
  });

/** Horizons of landing spots already worked out: they depend on the place and the height, not on the date. */
const spotHorizons = new Map();

/** The horizon of one landing spot, from the terrain; remembered, with a pause before it is worked out. */
async function spotHorizon(terrain, lat, lon) {
  const key = `${lat.toFixed(6)},${lon.toFixed(6)},${state.heightM}`;
  if (spotHorizons.has(key)) return spotHorizons.get(key);
  await breathe();
  const h = await terrainHorizon(terrain, lat, lon, state.heightM, 360);
  const hz = { groundM: h.groundM, horizonDeg: h.horizonDeg, heightM: state.heightM };
  if (spotHorizons.size > 600) spotHorizons.clear();
  spotHorizons.set(key, hz);
  return hz;
}

function dayWord(n) {
  return `${n} day${n === 1 ? '' : 's'}`;
}

async function renderMargins() {
  syncMapToPlan();
  const card = $('marginCard');
  const run = ++marginRun;
  // The card's heading is the answer to the page's question: yes or no, said in words, not only in colour.
  let verdict = 'Does the lander survive?';
  const set = (state_, detail, next, budget) => {
    card.querySelector('h2').textContent = verdict;
    card.querySelector('.state').textContent = state_;
    card.querySelector('.detail').textContent = detail;
    card.querySelector('.next').textContent = next;
    card.querySelector('.budget').textContent = budget;
  };
  if (!current) return;
  if (!state.limitH) {
    card.classList.remove('works', 'fails');
    set('Set a survival limit', 'The margins say how much can go wrong before a vehicle that survives that long fails.', '', '');
    return;
  }
  const { def, hz, site, sum } = current;
  const mode = state.limitMode;
  const mission = state.windowDays * 86400;
  const what = mode === 'neither' ? `${state.limitH} h dark with the Earth hidden` : `${state.limitH} h of darkness`;
  const stepS = state.windowDays <= 60 ? 600 : 3600;
  const span = state.eph.ranges().find(([a, b]) => state.t0 >= a && state.t0 <= b);
  const room = span ? Math.min(30, Math.floor((state.t0 - span[0]) / 86400) - 1, Math.floor((span[1] - state.t0 - mission) / 86400) - 1) : -1;
  if (room < 1) {
    card.classList.remove('works', 'fails');
    set('Not available', 'This date is too close to the edge of our tables to move the landing around it.', '', '');
    return;
  }
  let slip;
  try {
    slip = slipMargin(state.eph, site, hz.horizon, state.t0, mission, state.limitH, mode, state.rules, room, stepS);
  } catch (err) {
    console.warn('margins could not be computed', err);
    card.classList.remove('works', 'fails');
    set('Not available', 'The margins could not be computed for this scenario.', '', '');
    return;
  }
  let headline;
  let slipText;
  card.classList.toggle('fails', !slip.works);
  card.classList.toggle('works', slip.works);
  verdict = slip.works ? 'Yes, it survives. The landing can slip' : 'No, it does not survive this landing';
  if (slip.works) {
    const more = slip.capped ? ' or more' : '';
    headline = `${dayWord(slip.earlier)} early, ${dayWord(slip.later)} late${more}`;
    slipText = `A ${state.windowDays} day mission that survives ${what} still works landing up to ${dayWord(slip.earlier)} earlier or ${dayWord(slip.later)} later${more}.`;
  } else {
    headline = slip.nearestDay
      ? `Nearest date that works: ${dayWord(Math.abs(slip.nearestDay))} ${slip.nearestDay > 0 ? 'later' : 'earlier'}`
      : `No date within ${dayWord(room)} works`;
    slipText = slip.nearestDay
      ? `A ${state.windowDays} day mission that survives ${what} does not work on this date. The nearest landing day that works is ${dayWord(Math.abs(slip.nearestDay))} ${slip.nearestDay > 0 ? 'later' : 'earlier'}.`
      : `A ${state.windowDays} day mission that survives ${what} does not work on any landing day within ${dayWord(room)} of this one.`;
  }
  const budgetText = (landingValues) => {
    const b = uncertaintyBudget(slip, 7, landingValues, 250, current.range, sum, mode);
    // In words: what each risk does to the longest darkness, biggest first; risks that do nothing last.
    const q = mode === 'neither' ? 'the longest darkness with the Earth hidden' : 'the longest darkness';
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
    const how = (p) => (p.name === 'map' ? 'from errors in the terrain map' : `if it lands ${p.label.replace(/^landing /, '')}`);
    const cause = (p) => (p.name === 'map' ? 'errors in the terrain map' : p.label);
    const moved = b.parts.filter((p) => p.hours >= 0.5 / 60).sort((x, y) => y.hours - x.hours);
    const still = b.parts.filter((p) => p.hours < 0.5 / 60);
    if (!b.largest) return `No single risk changes ${q} by more than half an hour here.`;
    const name = { date: 'the landing date', landing: 'where exactly it lands', map: 'the terrain map' }[b.largest];
    const movedText = `${cap(q)} changes by up to ${list(moved.map((p) => `${fmtDuration(p.hours)} ${how(p)}`))}.`;
    const stillText = still.length
      ? ` ${cap(list(still.map(cause)))} ${still.length > 1 || still[0].name === 'map' ? 'do' : 'does'} not change it.`
      : '';
    return `Biggest risk here: ${name}. ${movedText}${stillText}`;
  };
  const canLanding = state.hasTerrain && hz.terrain && def.lat < -80.5;
  set(headline, slipText, canLanding ? 'Checking landing error…' : 'Landing error: needs terrain around the point, available near the south pole.', budgetText(null));
  if (!canLanding) return;
  const terrain = await getTerrain();
  if (!terrain || run !== marginRun) return;
  // The landing spots are worked out one at a time with a pause before each half, so the page keeps
  // drawing and taking clicks; as one unbroken task the check froze the page for seconds.
  const horizonAt = async (lat, lon) => {
    try {
      return await spotHorizon(terrain, lat, lon);
    } catch {
      return null;
    }
  };
  let lm;
  try {
    lm = await landingMargin(state.eph, def, state.t0, mission, state.limitH, mode, state.rules, horizonAt, project, unproject, {
      shouldStop: () => run !== marginRun,
      pause: breathe,
    });
  } catch (err) {
    console.warn('landing margin could not be computed', err);
    if (run === marginRun) set(headline, slipText, 'Landing error: could not be computed here.', budgetText(null));
    return;
  }
  if (!lm || run !== marginRun) return;
  let landText;
  const dist = (mm) => (mm >= 1000 ? `${mm / 1000} km` : `${mm} m`);
  if (lm.firstFailM === null && lm.marginM > 0) landText = `Landing error: all ${lm.tested} spots we tested, up to ${dist(lm.marginM)} from the target, still work.`;
  else if (lm.marginM > 0) landText = `Landing error: every spot we tested up to ${dist(lm.marginM)} away works; within ${dist(lm.firstFailM)} at least one does not.`;
  else landText = `Landing error: at least one spot within ${dist(lm.firstFailM)} of the target does not work.`;
  set(headline, slipText, landText, budgetText(lm.values));
}

// ---------- the best landing days in the next 12 months ----------

function findBestDays() {
  if (!current) return;
  const { site, hz, def } = current;
  const mission = state.windowDays * 86400;
  const tFirst = Math.floor(state.t0 / 86400) * 86400;
  const end = tableEnd(state.t0);
  const tLast = Math.min(tFirst + 364 * 86400, end - mission);
  const box = $('bestDays');
  if (tLast <= tFirst) {
    box.innerHTML = '<p>Our tables end too soon after this date to look a year ahead.</p>';
    return;
  }
  const stepS = state.windowDays <= 60 ? 600 : 3600;
  const sw = slipSweep(state.eph, site, hz.horizon, tFirst, tLast, 86400, mission, stepS, state.rules);
  const key = state.limitMode === 'neither' ? 'longestNeitherH' : 'longestDarkH';
  const what = state.limitMode === 'neither' ? 'darkness while the Earth is hidden' : 'darkness';
  const pick = (t) => `<button type="button" data-t="${t}">Land then</button>`;
  const head = `${def.name}, ${state.windowDays} day mission, landing days from ${fmtDate(tFirst, false)} to ${fmtDate(tLast, false)}.`;
  if (state.limitH) {
    const w = goodWindows(sw, key, state.limitH);
    const good = w.reduce((a, x) => a + x.days, 0);
    if (!w.length) {
      const b = bestDays(sw, key, 3);
      box.innerHTML = `<p>${head} No landing day keeps the longest ${what} within ${state.limitH} hours. The closest days:</p><ul>${b
        .map((x) => `<li>${fmtDate(x.t, false)}: ${fmtDuration(x.hours)}${pick(x.t)}</li>`)
        .join('')}</ul>`;
    } else {
      box.innerHTML = `<p>${head} ${good} of ${sw.t.length} landing days keep the longest ${what} within ${state.limitH} hours, in ${w.length} window${w.length > 1 ? 's' : ''}:</p><ul>${w
        .slice(0, 12)
        .map((x) => `<li>${fmtDate(x.start, false)}${x.days > 1 ? ` to ${fmtDate(x.end, false)}` : ''} (${x.days} day${x.days > 1 ? 's' : ''}); best on ${fmtDate(x.bestT, false)} with ${fmtDuration(x.bestH)}${pick(x.bestT)}</li>`)
        .join('')}</ul>${w.length > 12 ? `<p>and ${w.length - 12} more.</p>` : ''}`;
    }
  } else {
    const b = bestDays(sw, key, 5);
    box.innerHTML = `<p>${head} The landing days with the shortest longest ${what}, at least five days apart. Set a survival limit above to see whole windows.</p><ul>${b
      .map((x) => `<li>${fmtDate(x.t, false)}: ${fmtDuration(x.hours)}${pick(x.t)}</li>`)
      .join('')}</ul>`;
  }
  box.querySelectorAll('button[data-t]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const t = Number(btn.dataset.t);
      state.t0 = t;
      state.t = t;
      recompute();
    }),
  );
}

function renderAll() {
  $('date').value = toInputValue(state.t0);
  $('bestDays').innerHTML = '';
  renderMargins();
  drawMap();
  // The surroundings check belongs to one scenario; a new scenario clears it.
  // The browser can read terrain only inside the south polar cap.
  $('around').hidden = !(state.hasTerrain && current.hz.terrain && current.def.lat < -80.5);
  $('aroundBody').hidden = true;
  aroundCells = null;
  aroundRun++;
  renderSiteInfo();
  renderMetrics();
  renderMethod();
  renderMoment();
  renderSlip();
}

// ---------- address bar: a scenario can be shared as a link ----------

function writeHash() {
  const p = new URLSearchParams();
  p.set('site', state.siteId);
  if (state.siteId === 'custom') {
    p.set('lat', String(state.custom.lat));
    p.set('lon', String(state.custom.lon));
  }
  p.set('t', toInputValue(state.t0));
  p.set('d', String(state.windowDays));
  history.replaceState(null, '', '#' + p.toString());
}

function readHash() {
  // A shared link can be edited by hand, so every value is checked before use.
  const p = new URLSearchParams(location.hash.slice(1));
  if (p.get('site')) state.siteId = p.get('site');
  const lat = Number(p.get('lat'));
  const lon = Number(p.get('lon'));
  if (p.get('lat') !== null && isFinite(lat) && Math.abs(lat) <= 90) state.custom.lat = lat;
  if (p.get('lon') !== null && isFinite(lon)) state.custom.lon = lon;
  const t = p.get('t') ? fromInputValue(p.get('t')) : null;
  if (t && isFinite(t)) state.t0 = t;
  const d = Number(p.get('d'));
  const allowed = [...document.querySelectorAll('#window option')].map((o) => Number(o.value));
  if (allowed.includes(d)) state.windowDays = d;
}

// ---------- controls ----------

function stopPlay() {
  if (playTimer) cancelAnimationFrame(playTimer);
  playTimer = null;
  $('playBtn').textContent = 'Play';
  $('playBtn').classList.remove('playing');
}

function bind() {
  $('site').addEventListener('change', (e) => {
    state.siteId = e.target.value;
    recompute();
  });
  for (const id of ['lat', 'lon']) {
    $(id).addEventListener('change', () => {
      const lat = Number($('lat').value);
      const lon = Number($('lon').value);
      if (isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90) {
        state.custom = { lat, lon };
        recompute();
      } else {
        $('siteInfo').textContent = 'Latitude must be between -90 and 90 degrees, south negative. The point on screen has not changed.';
      }
    });
  }
  $('height').addEventListener('change', (e) => {
    const h = Number(e.target.value);
    if (isFinite(h) && h >= 0) {
      state.heightM = h;
      recompute();
    }
  });
  $('date').addEventListener('change', (e) => {
    const t = fromInputValue(e.target.value);
    if (t) {
      state.t0 = t;
      state.t = t;
      recompute();
    }
  });
  $('window').addEventListener('change', (e) => {
    state.windowDays = Number(e.target.value);
    recompute();
  });
  $('earthMask').addEventListener('change', (e) => {
    state.rules = { ...state.rules, earthMinClearanceDeg: Number(e.target.value) };
    recompute();
  });
  $('sunRule').addEventListener('change', (e) => {
    state.rules = { ...state.rules, sunMinFraction: Number(e.target.value) };
    recompute();
  });
  document.querySelectorAll('.slip').forEach((b) =>
    b.addEventListener('click', () => {
      const dt = Number(b.dataset.hours) * 3600;
      state.t0 += dt;
      state.t += dt;
      recompute();
    }),
  );
  $('nowBtn').addEventListener('click', () => {
    state.t0 = Math.floor(Date.now() / 60000) * 60;
    state.t = state.t0;
    recompute();
  });
  $('landingBtn').addEventListener('click', () => {
    const def = siteDef();
    if (!def.landed) return;
    state.t0 = Date.parse(def.landed) / 1000;
    state.t = state.t0;
    recompute();
  });
  // A row of the Compare table: the scenario with the answer the margin card gives for it.
  const addScenario = () => {
    if (!current) return false;
    const card = $('marginCard');
    const verdict = card.classList.contains('works') ? 'Yes' : card.classList.contains('fails') ? 'No' : '';
    const label = `${current.def.name}${state.siteId === 'custom' ? ' ' + fmtLatLon(current.def.lat, current.def.lon) : ''} · ${fmtDate(state.t0)} · ${state.windowDays} d`;
    const limit = state.limitH ? `${state.limitH} h ${state.limitMode === 'neither' ? 'dark, Earth hidden' : 'of darkness'}` : '';
    state.scenarios.push({ label, sum: current.sum, sc: current.sc, verdict, margin: verdict ? card.querySelector('.state').textContent : '', limit });
    renderScenarios();
    return true;
  };
  $('addScenario').addEventListener('click', addScenario);
  $('compareBtn').addEventListener('click', () => {
    if (!addScenario()) return;
    const b = $('compareBtn');
    b.textContent = `Added, ${state.scenarios.length} in Compare`;
    clearTimeout(b.timer);
    b.timer = setTimeout(() => {
      b.textContent = 'Add to compare';
    }, 2200);
  });

  const readLimit = () => {
    const raw = $('limit').value;
    const v = Number(raw);
    state.limitH = raw !== '' && isFinite(v) && v > 0 ? v : null;
    state.limitMode = $('limitMode').value;
    document.querySelectorAll('.preset').forEach((b) =>
      b.classList.toggle('on', b.dataset.hours !== '' && Number(b.dataset.hours) === state.limitH && b.dataset.mode === state.limitMode),
    );
    if (current) {
      renderSlip();
      renderMargins();
    }
    renderAround();
  };
  $('limit').addEventListener('input', readLimit);
  $('limitMode').addEventListener('change', readLimit);
  document.querySelectorAll('.preset').forEach((b) =>
    b.addEventListener('click', () => {
      $('limit').value = b.dataset.hours;
      $('limitMode').value = b.dataset.mode;
      readLimit();
    }),
  );
  $('horizonErr').addEventListener('change', (e) => {
    state.horizonErrDeg = Number(e.target.value);
    recompute();
  });
  $('slip').addEventListener('click', (e) => {
    if (!slipGeom) return;
    const x = e.clientX - $('slip').getBoundingClientRect().left;
    const f = Math.min(1, Math.max(0, (x - slipGeom.padL) / slipGeom.w));
    const t = slipGeom.tA + Math.round((f * (slipGeom.tB - slipGeom.tA)) / 86400) * 86400;
    state.t0 = t;
    state.t = t;
    recompute();
  });

  // The site picker.
  const mapHint = 'Click the map to land anywhere; move over it to read coordinates.';
  $('mapHover').textContent = mapHint;
  $('map').addEventListener('pointermove', (e) => {
    if (!state.map) return;
    const p = state.map.pick(e.clientX, e.clientY);
    let text = `${fmtLatLon(p.lat, p.lon)}.`;
    if (state.map.layer.show) {
      const v = state.map.valueAt(p.x, p.y);
      if (v !== null) text += ` A lander here survives on ${v}% of the landing days.`;
    }
    $('mapHover').textContent = `${text} Click to land here.`;
  });
  $('map').addEventListener('pointerleave', () => {
    $('mapHover').textContent = mapHint;
  });
  $('map').addEventListener('click', (e) => {
    if (!state.map) return;
    const p = state.map.pick(e.clientX, e.clientY);
    state.siteId = 'custom';
    state.custom = { lat: Number(p.lat.toFixed(5)), lon: Number(p.lon.toFixed(5)) };
    $('site').value = 'custom';
    $('lat').value = state.custom.lat;
    $('lon').value = state.custom.lon;
    recompute();
  });
  $('aroundBtn').addEventListener('click', checkAround);
  $('bestBtn').addEventListener('click', findBestDays);
  const exporter = (id, make, suffix) =>
    $(id).addEventListener('click', (e) => {
      e.preventDefault();
      if (!current) return;
      saveText(`${fileStem(current.def, current.sc)}_${suffix}.csv`, make());
    });
  exporter('exportTimeline', () => timelineCsv(current.sc, current.def, current.hz, state.rules), 'timeline');
  exporter('exportWindows', () => windowsCsv(current.sc, current.sum, current.def, current.hz, state.rules), 'windows');
  exporter('exportHorizon', () => horizonCsv(current.def, current.hz), 'horizon');
  $('aroundCanvas').addEventListener('click', (e) => {
    if (!aroundCells || !aroundGeom) return;
    const r = $('aroundCanvas').getBoundingClientRect();
    const ix = Math.floor((e.clientX - r.left) / aroundGeom.size);
    const iy = Math.floor((e.clientY - r.top) / aroundGeom.size);
    const c = aroundCells[iy * aroundGeom.n + ix];
    if (!c) return;
    state.siteId = 'custom';
    state.custom = { lat: Number(c.lat.toFixed(5)), lon: Number(c.lon.toFixed(5)) };
    $('site').value = 'custom';
    $('lat').value = state.custom.lat;
    $('lon').value = state.custom.lon;
    recompute();
  });
  for (const id of ['mapLayer', 'fgMission', 'fgLimit', 'fgAccuracy']) $(id).addEventListener('change', applyLayer);
  document.querySelectorAll('.mapZoom').forEach((b) =>
    b.addEventListener('click', () => {
      if (!state.map) return;
      state.map.setView(b.dataset.view);
      document.querySelectorAll('.mapZoom').forEach((o) => o.classList.toggle('on', o === b));
    }),
  );

  // Scrub the timeline.
  const tl = $('tl');
  const seek = (e) => {
    if (!tlGeom) return;
    const x = e.clientX - tl.getBoundingClientRect().left;
    const f = Math.min(1, Math.max(0, (x - tlGeom.padL) / tlGeom.w));
    state.t = tlGeom.t0 + f * (tlGeom.t1 - tlGeom.t0);
    renderMoment();
  };
  tl.addEventListener('pointerdown', (e) => {
    stopPlay();
    tl.setPointerCapture(e.pointerId);
    seek(e);
  });
  tl.addEventListener('pointermove', (e) => {
    if (e.buttons) seek(e);
  });
  tl.addEventListener('keydown', (e) => {
    if (!current) return;
    const step = e.shiftKey ? 86400 : 3600;
    let t = state.t;
    if (e.key === 'ArrowRight') t += step;
    else if (e.key === 'ArrowLeft') t -= step;
    else if (e.key === 'Home') t = current.sc.t0;
    else if (e.key === 'End') t = current.sc.t1;
    else return;
    e.preventDefault();
    stopPlay();
    state.t = Math.min(current.sc.t1, Math.max(current.sc.t0, t));
    renderMoment();
  });

  $('playBtn').addEventListener('click', () => {
    if (playTimer) return stopPlay();
    $('playBtn').textContent = 'Pause';
    $('playBtn').classList.add('playing');
    let last = performance.now();
    const speed = (current.sc.t1 - current.sc.t0) / 40; // the whole mission in 40 seconds
    if (state.t >= current.sc.t1 - 1) state.t = current.sc.t0;
    const tick = (now) => {
      state.t += ((now - last) / 1000) * speed;
      last = now;
      if (state.t >= current.sc.t1) {
        state.t = current.sc.t1;
        renderMoment();
        return stopPlay();
      }
      renderMoment();
      playTimer = requestAnimationFrame(tick);
    };
    playTimer = requestAnimationFrame(tick);
  });

  // A link pasted into the address bar of an open page changes only the part
  // after '#'; read it again so the page shows what the link says.
  window.addEventListener('hashchange', () => {
    readHash();
    state.t = state.t0;
    $('site').value = state.siteId;
    if (state.siteId !== 'custom' && !state.sites.some((x) => x.id === state.siteId)) {
      state.siteId = state.sites[0].id;
      $('site').value = state.siteId;
    }
    $('lat').value = state.custom.lat;
    $('lon').value = state.custom.lon;
    $('window').value = String(state.windowDays);
    recompute();
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!current) return;
      renderMoment();
      renderSlip();
    }, 120);
  });
}

function fillSites() {
  const sel = $('site');
  const groups = new Map();
  for (const s of state.sites) {
    if (!groups.has(s.group)) groups.set(s.group, []);
    groups.get(s.group).push(s);
  }
  for (const [name, list] of groups) {
    const og = document.createElement('optgroup');
    og.label = name;
    for (const s of list) og.appendChild(new Option(s.name, s.id));
    sel.appendChild(og);
  }
  sel.appendChild(new Option('Custom coordinates', 'custom'));
}

async function main() {
  const [eph, sites] = await Promise.all([loadEphemeris('data/eph/'), fetch('data/sites.json').then((r) => r.json())]);
  state.eph = eph;
  state.sites = sites.sites;
  state.validation = await fetch('data/validation.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  // The site picker needs only the terrain manifest and two pictures; the grids load on first use.
  const tm = await fetch('data/terrain/manifest.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (tm) {
    state.hasTerrain = true;
    state.map = new MapView($('map'), tm, 'data/terrain/');
    // For checks of what the map shows where (validation/picture_check_browser.mjs).
    $('map').mapView = state.map;
    state.map.ready.then(drawMap).catch((err) => console.warn(err));
    $('pickerPanel').hidden = false;
    // The forgiveness map, where it has been computed.
    for (const region of ['pole', 'mons-mouton']) {
      Promise.all([
        fetch(`data/forgiveness/${region}.json`).then((r) => (r.ok ? r.json() : null)),
        fetch(`data/forgiveness/${region}.bin`).then((r) => (r.ok ? r.arrayBuffer() : null)),
      ])
        .then(([meta, buf]) => {
          if (!meta || !buf) return;
          state.map.addRegion(meta, new Uint8Array(buf));
          state.forgiveness = meta;
          $('fgControls').hidden = false;
          $('fgLegend').hidden = false;
          $('fgNote').hidden = false;
          syncMapToPlan(true);
        })
        .catch((err) => console.warn('no forgiveness map for ' + region, err));
    }
  }
  // Terrain horizons exist for some sites; the index tells which.
  try {
    const index = await fetch('data/horizons/index.json').then((r) => (r.ok ? r.json() : {}));
    for (const s of state.sites) if (index[s.id]) s.horizonFile = index[s.id];
  } catch (err) {
    console.warn('no terrain horizons found', err);
  }
  state.t0 = Math.floor(Date.now() / 60000) * 60;
  readHash();
  state.t = state.t0;
  fillSites();
  if (state.siteId !== 'custom' && !state.sites.some((s) => s.id === state.siteId)) state.siteId = state.sites[0].id;
  $('site').value = state.siteId;
  $('lat').value = state.custom.lat;
  $('lon').value = state.custom.lon;
  $('window').value = String(state.windowDays);
  bind();
  $('limit').value = '150';
  $('limitMode').value = 'dark';
  state.limitH = 150;
  state.limitMode = 'dark';
  document.querySelectorAll('.preset').forEach((b) => b.classList.toggle('on', b.dataset.hours === '150'));
  renderValidation();
  await recompute();
}

main().catch((err) => {
  console.error(err);
  $('momentLabel').textContent = 'Could not start: ' + err.message;
});
