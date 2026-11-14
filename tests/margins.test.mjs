// Tests of the margins. Run with:  node --test tests/*.test.mjs
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
import assert from 'node:assert/strict';
import test from 'node:test';

import { Horizon } from '../src/engine/horizon.js';
import { landingMargin, slipMargin, uncertaintyBudget } from '../src/engine/margins.js';
import { makeSite } from '../src/engine/sky.js';
import { scan, summarize } from '../src/engine/timeline.js';
import { loadEphemerisFromDisk } from './helpers.mjs';

const eph = loadEphemerisFromDisk();
const flat = Horizon.smooth(2);
const site = makeSite(-85, 0, 0, 2);
const t0 = Date.parse('2026-12-10T00:00:00Z') / 1000;
const mission = 14 * 86400;

test('slip margin counts the working days on both sides', () => {
  const m = slipMargin(eph, site, flat, t0, mission, 150, 'dark');
  const v = m.sweep.longestDarkH;
  const k0 = m.maxDays;
  if (m.works) {
    for (let d = -m.earlier; d <= m.later; d++) assert.ok(v[k0 + d] <= 150, `day ${d}`);
    if (k0 - m.earlier - 1 >= 0) assert.ok(v[k0 - m.earlier - 1] > 150);
    if (k0 + m.later + 1 < v.length) assert.ok(v[k0 + m.later + 1] > 150);
  } else {
    assert.ok(v[k0] > 150);
    if (m.nearestDay !== null) assert.ok(v[k0 + m.nearestDay] <= 150);
  }
});

test('an impossible limit gives no margin, a generous one gives the full span', () => {
  const none = slipMargin(eph, site, flat, t0, mission, 0.1, 'dark');
  assert.equal(none.works, false);
  const all = slipMargin(eph, site, flat, t0, mission, 10000, 'dark', undefined, 10);
  assert.equal(all.works, true);
  assert.equal(all.earlier, 10);
  assert.equal(all.later, 10);
  assert.equal(all.capped, true);
});

test('landing margin on a smooth Moon: every spot behaves the same', async () => {
  const def = { lat: -85, lon: 0 };
  const R = 1737400;
  const project = (lat, lon) => {
    const rho = 2 * R * Math.tan(((90 + lat) / 2) * (Math.PI / 180));
    return [rho * Math.sin((lon * Math.PI) / 180), rho * Math.cos((lon * Math.PI) / 180)];
  };
  const unproject = (x, y) => ({ lat: -90 + (2 * Math.atan(Math.hypot(x, y) / (2 * R)) * 180) / Math.PI, lon: (Math.atan2(x, y) * 180) / Math.PI });
  const horizonAt = async () => ({ groundM: 0, heightM: 2, horizonDeg: flat.elev.length === 4 ? Array(360).fill(flat.elev[0]) : flat.elev });
  const sum = summarize(eph, site, flat, scan(eph, site, flat, t0, t0 + mission, 1200));
  const here = sum.longestDark ? sum.longestDark.hours : 0;
  const generous = await landingMargin(eph, def, t0, mission, here + 5, 'dark', undefined, horizonAt, project, unproject);
  assert.equal(generous.marginM, 1000);
  assert.equal(generous.firstFailM, null);
  const strict = await landingMargin(eph, def, t0, mission, here - 5, 'dark', undefined, horizonAt, project, unproject);
  assert.equal(strict.marginM, 0);
  assert.equal(strict.firstFailM, 100);
});

test('the budget names the largest part', () => {
  const m = slipMargin(eph, site, flat, t0, mission, 150, 'dark');
  const sum = summarize(eph, site, flat, scan(eph, site, flat, t0, t0 + mission, 600));
  const b = uncertaintyBudget(m, 7, [{ radiusM: 250, worstH: (sum.longestDark ? sum.longestDark.hours : 0) + 1000 }], 250, null, sum, 'dark');
  assert.equal(b.largest, 'landing');
  assert.equal(b.parts.length, 2);
});

test('the budget uses the rings that were tested and stays quiet when nothing moves', () => {
  const m = slipMargin(eph, site, flat, t0, mission, 150, 'dark');
  const sum = summarize(eph, site, flat, scan(eph, site, flat, t0, t0 + mission, 600));
  const here = sum.longestDark ? sum.longestDark.hours : 0;
  // Only the 100 m ring was tested because it already failed.
  const b = uncertaintyBudget(m, 7, [{ radiusM: 100, worstH: here + 200 }], 250, null, sum, 'dark');
  const landing = b.parts.find((p) => p.name === 'landing');
  assert.ok(landing && landing.label.includes('100 m') && Math.abs(landing.hours - 200) < 1e-9);
  const quiet = uncertaintyBudget({ sweep: { longestDarkH: Float32Array.from([here, here, here]) } }, 1, [{ radiusM: 250, worstH: here }], 250, null, sum, 'dark');
  assert.equal(quiet.largest, null);
});
