// Do the pictures and the words on the page agree with each other and with the engine?
// Written during the hackathon (15 Nov 2026) with AI assistance (Claude).
//
// Runs inside the page (it reads what the page shows), served by the local server:
//   const m = await import('/validation/view_consistency_browser.mjs');
//   await m.run([{ site: 'shackleton-rim', t: '2026-12-10T00:00', d: 30 }]);
//
// For each scenario it sets the address, waits for the page to recompute, reads the numbers the page
// shows (the results table, the next sunset or sunrise and Earthset or Earthrise on the state cards,
// and the plain sentences under the panorama), and compares them with an independent reference: the
// engine's state sampled every minute over the mission (every 10 minutes for 120 days after it, as
// far as the page looks), with no interval
// edge refinement. Shown durations of a day or more are truncated to the hour by the page, so a shown
// "2 d 8 h" stands for anything from 2 d 8 h to 2 d 8 h 59 min.

import { loadEphemeris } from '../src/engine/ephemeris.js';
import { Horizon } from '../src/engine/horizon.js';
import { makeSite } from '../src/engine/sky.js';
import { DEFAULT_RULES, stateAt } from '../src/engine/timeline.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayOf = (t) => {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** "2 d 8 h", "5 h 07 min", "45 min", with an optional "or more": the hours it can stand for. */
function durationRange(text) {
  const t = text.trim();
  let m = /^(\d+) d (\d+) h/.exec(t);
  if (m) {
    const h = Number(m[1]) * 24 + Number(m[2]);
    return [h, h + 1];
  }
  m = /^(\d+) h (\d+) min/.exec(t);
  if (m) {
    const h = Number(m[1]) + Number(m[2]) / 60;
    return [h - 0.5 / 60, h + 0.5 / 60];
  }
  m = /^(\d+) min/.exec(t);
  if (m) {
    const h = Number(m[1]) / 60;
    return [h - 0.5 / 60, h + 0.5 / 60];
  }
  if (/^none/.test(t)) return [0, 0];
  return null;
}

/** "16 Nov 2026 23:04 UTC" -> unix seconds */
function dateTime(text) {
  const m = /(\d{1,2}) (\w{3}) (\d{4}) (\d{2}):(\d{2}) UTC/.exec(text);
  if (!m) return null;
  return Date.UTC(Number(m[3]), MONTHS.indexOf(m[2]), Number(m[1]), Number(m[4]), Number(m[5])) / 1000;
}

/** Runs of a flag over samples: [{ up, start, end }] with open ends marked. */
function runs(ts, flags) {
  const out = [];
  let start = 0;
  for (let i = 1; i <= flags.length; i++) {
    if (i === flags.length || flags[i] !== flags[start]) {
      out.push({ up: flags[start], start: ts[start], end: ts[Math.min(i, flags.length - 1)], openStart: start === 0, openEnd: i === flags.length });
      start = i;
    }
  }
  return out;
}

async function waitForPage(t0, def) {
  // The page has caught up when it shows this scenario's date and this site's latitude.
  const lat = `${Math.abs(def.lat).toFixed(4)}° ${def.lat < 0 ? 'S' : 'N'}`;
  const want = (() => {
    const d = new Date(t0 * 1000);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
  })();
  for (let i = 0; i < 200; i++) {
    const label = document.getElementById('momentLabel').textContent;
    const rows = document.querySelectorAll('#metrics tbody tr').length;
    const take = document.getElementById('skyTakeaway').textContent;
    const info = document.getElementById('siteInfo').textContent;
    if (label.includes(want) && info.includes(lat) && rows >= 7 && take) return true;
    await sleep(100);
  }
  return false;
}

function readPage() {
  const table = {};
  for (const tr of document.querySelectorAll('#metrics tbody tr')) {
    table[tr.querySelector('th').textContent.trim()] = {
      v: tr.querySelector('td.v').textContent.trim(),
      s: tr.querySelector('td.s').textContent.trim(),
    };
  }
  const take = [...document.querySelectorAll('#skyTakeaway p')].map((p) => p.textContent.trim());
  return {
    table,
    sunNext: document.querySelector('#sunCard .next').textContent.trim(),
    earthNext: document.querySelector('#earthCard .next').textContent.trim(),
    sunState: document.querySelector('#sunCard .state').textContent.trim(),
    earthState: document.querySelector('#earthCard .state').textContent.trim(),
    takeSun: take.find((x) => x.startsWith('The Sun')) || '',
    takeEarth: take.find((x) => x.startsWith('The Earth')) || '',
  };
}

export async function run(cases) {
  const eph = await loadEphemeris('/data/eph/');
  const sites = Object.fromEntries((await fetch('/data/sites.json').then((r) => r.json())).sites.map((s) => [s.id, s]));
  const index = await fetch('/data/horizons/index.json').then((r) => r.json());
  const results = [];
  for (const c of cases) {
    const t0 = Date.parse(c.t + ':00Z') / 1000;
    location.hash = `site=${c.site}&t=${encodeURIComponent(c.t)}&d=${c.d}`;
    const ready = await waitForPage(t0, sites[c.site]);
    await sleep(300);
    const shown = readPage();

    // Reference: the engine sampled every minute over the mission, every ten minutes for 120 days.
    const def = sites[c.site];
    const hz = await fetch('/data/horizons/' + index[c.site]).then((r) => r.json());
    const site = makeSite(def.lat, def.lon, hz.ground_m, 2);
    const horizon = new Horizon(hz.masts['2']);
    const tEnd = t0 + c.d * 86400;
    const ts = [];
    const sun = [];
    const earth = [];
    for (let t = t0; t <= tEnd; t += 60) {
      const st = stateAt(eph, site, horizon, t, DEFAULT_RULES);
      ts.push(t);
      sun.push(st.sun.up);
      earth.push(st.earth.up);
    }
    const share = (a) => (100 * a.filter(Boolean).length) / a.length;
    const sunRuns = runs(ts, sun);
    const earthRuns = runs(ts, earth);
    const longest = (rs, up) => rs.filter((r) => r.up === up).reduce((m, r) => Math.max(m, (r.end - r.start) / 3600), 0);
    const firstChange = (which) => {
      const flags = which === 'sun' ? sun : earth;
      for (let i = 1; i < flags.length; i++) if (flags[i] !== flags[0]) return ts[i];
      // Beyond the mission: ten minute steps for 120 more days, as far as the page looks.
      for (let t = tEnd; t <= tEnd + 120 * 86400; t += 600) {
        const st = stateAt(eph, site, horizon, t, DEFAULT_RULES)[which];
        if (st.up !== flags[0]) return t;
      }
      return null;
    };
    const firstRunAfterChange = (which) => {
      const rs = which === 'sun' ? sunRuns : earthRuns;
      return rs.length > 1 ? rs[1] : null;
    };

    const checks = [];
    const add = (name, ok, shownText, ref) => checks.push({ name, ok, shown: shownText, ref });

    // Results table against the reference.
    const pct = (s) => Number(String(s).replace('%', ''));
    const tSun = shown.table['Sunlight'];
    add('table: sunlight share', Math.abs(pct(tSun.v) - share(sun)) <= 0.6, tSun.v, share(sun).toFixed(2) + '%');
    const tEarth = shown.table['Earth in view'];
    add('table: Earth in view share', Math.abs(pct(tEarth.v) - share(earth)) <= 0.6, tEarth.v, share(earth).toFixed(2) + '%');
    for (const [row, rs, up] of [['Longest darkness', sunRuns, false], ['Longest without Earth', earthRuns, false]]) {
      const r = durationRange(shown.table[row].v);
      const ref = longest(rs, up);
      const tol = 2 / 60;
      add(`table: ${row.toLowerCase()}`, !!r && ref >= r[0] - tol && ref <= r[1] + tol, shown.table[row].v, ref.toFixed(3) + ' h');
    }

    // Next change on the state cards (exact times) against the reference.
    for (const [which, text] of [['sun', shown.sunNext], ['earth', shown.earthNext]]) {
      const ref = firstChange(which);
      const t = dateTime(text);
      if (ref === null || t === null) {
        add(`card: next ${which} change`, (ref === null) === (t === null) || /months/.test(text), text, ref === null ? 'none in the mission and 120 days after' : new Date(ref * 1000).toISOString());
      } else {
        const tol = ref - t0 > c.d * 86400 ? 11 * 60 : 2 * 60;
        add(`card: next ${which} change`, Math.abs(t - ref) <= tol, text, new Date(ref * 1000).toISOString().slice(0, 16) + 'Z');
      }
    }

    // The plain sentences under the panorama (hourly paths) against the reference.
    for (const [which, text] of [['sun', shown.takeSun], ['earth', shown.takeEarth]]) {
      const ref = firstChange(which);
      const within = ref !== null && ref - t0 <= 29.5 * 86400;
      const m = /on (\d{1,2} \w{3})/.exec(text);
      if (!within) {
        add(`panorama words: ${which} change`, /stays/.test(text), text, ref === null ? 'none' : new Date(ref * 1000).toISOString().slice(0, 16) + 'Z');
        continue;
      }
      const nearMidnight = Math.abs(((ref % 86400) + 86400) % 86400 - 43200) > 43200 - 3600;
      const okDay = !!m && (m[1] === dayOf(ref) || (nearMidnight && (m[1] === dayOf(ref - 3600) || m[1] === dayOf(ref + 3600))));
      add(`panorama words: ${which} change day`, okDay, text, dayOf(ref) + ' ' + new Date(ref * 1000).toISOString().slice(11, 16) + 'Z');
      const f = /for (\d+ d \d+ h|\d+ h \d+ min|\d+ min)( or more)?/.exec(text);
      const run = firstRunAfterChange(which);
      if (f && run && !run.openEnd) {
        const r = durationRange(f[1]);
        const ref2 = (run.end - run.start) / 3600;
        add(`panorama words: ${which} hidden for`, ref2 >= r[0] - 1.5 && ref2 <= r[1] + 1.5, f[0], ref2.toFixed(2) + ' h');
      }
    }
    results.push({ case: c, ready, checks });
  }
  const all = results.flatMap((r) => r.checks);
  return {
    scenarios: results.length,
    checks: all.length,
    passed: all.filter((x) => x.ok).length,
    failed: results.flatMap((r) => r.checks.filter((x) => !x.ok).map((x) => ({ case: `${r.case.site} ${r.case.t}`, ...x }))),
    notReady: results.filter((r) => !r.ready).map((r) => `${r.case.site} ${r.case.t}`),
  };
}
