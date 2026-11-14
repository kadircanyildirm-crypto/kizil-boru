// Tests of the landing window search. Run with:  node --test tests/*.test.mjs
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
import assert from 'node:assert/strict';
import test from 'node:test';

import { bestDays, goodWindows } from '../src/engine/windows.js';
import { Horizon } from '../src/engine/horizon.js';
import { makeSite } from '../src/engine/sky.js';
import { slipSweep } from '../src/engine/timeline.js';
import { loadEphemerisFromDisk } from './helpers.mjs';

test('windows group consecutive good days', () => {
  const day = 86400;
  const sw = { t: [0, 1, 2, 3, 4, 5, 6].map((d) => d * day), longestDarkH: Float32Array.from([200, 90, 80, 120, 300, 70, 75]) };
  const w = goodWindows(sw, 'longestDarkH', 100);
  assert.equal(w.length, 2);
  assert.deepEqual([w[0].start, w[0].end, w[0].days, w[0].bestT, w[0].bestH], [day, 2 * day, 2, 2 * day, 80]);
  assert.deepEqual([w[1].start, w[1].end, w[1].days, w[1].bestT], [5 * day, 6 * day, 2, 5 * day]);
});

test('best days are spread out and sorted', () => {
  const day = 86400;
  const sw = { t: Array.from({ length: 30 }, (_, d) => d * day), longestDarkH: Float32Array.from({ length: 30 }, (_, d) => Math.abs(d - 10) * 10 + (d > 20 ? -150 : 0)) };
  const b = bestDays(sw, 'longestDarkH', 3, 5);
  assert.equal(b.length, 3);
  for (let i = 1; i < b.length; i++) assert.ok(b[i].hours >= b[i - 1].hours);
  for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) assert.ok(Math.abs(b[i].t - b[j].t) >= 5 * day);
});

test('a real sweep: the windows contain only days that meet the limit', () => {
  const eph = loadEphemerisFromDisk();
  const site = makeSite(-85, 0, 0, 2);
  const flat = Horizon.smooth(2);
  const t0 = Date.parse('2026-12-01T00:00:00Z') / 1000;
  const sw = slipSweep(eph, site, flat, t0, t0 + 120 * 86400, 86400, 14 * 86400, 600);
  const w = goodWindows(sw, 'longestDarkH', 150);
  let good = 0;
  for (let k = 0; k < sw.t.length; k++) if (sw.longestDarkH[k] <= 150) good++;
  assert.equal(w.reduce((a, x) => a + x.days, 0), good);
  for (const x of w) assert.ok(x.bestH <= 150);
});
