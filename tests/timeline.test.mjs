// Tests of the duration logic. Run with:  node --test tests/*.test.mjs
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
import assert from 'node:assert/strict';
import test from 'node:test';

import { Horizon } from '../src/engine/horizon.js';
import { makeSite } from '../src/engine/sky.js';
import { DEFAULT_RULES, intervals, scan, stateAt, summarize, untilChange } from '../src/engine/timeline.js';
import { loadEphemerisFromDisk, readJson } from './helpers.mjs';

const eph = loadEphemerisFromDisk();

test('durations agree with an independent SPICE brute force', () => {
  const ref = readJson('tests/spice_timeline_reference.json');
  const flat = Horizon.smooth(0);
  for (const p of ref.points) {
    const site = makeSite(p.lat, p.lon_e, 0, 0);
    const sc = scan(eph, site, flat, ref.t0_unix, ref.t0_unix + ref.days * 86400, 600, DEFAULT_RULES);
    const m = summarize(eph, site, flat, sc);
    const pairs = [
      ['sun hours', m.sunHours, p.sun_hours],
      ['earth hours', m.earthHours, p.earth_hours],
      ['both hours', m.bothHours, p.both_hours],
      ['neither hours', m.neitherHours, p.neither_hours],
      ['longest dark', m.longestDark ? m.longestDark.hours : 0, p.longest_dark_hours],
      ['longest no Earth', m.longestNoEarth ? m.longestNoEarth.hours : 0, p.longest_no_earth_hours],
      ['longest neither', m.longestNeither ? m.longestNeither.hours : 0, p.longest_neither_hours],
    ];
    for (const [label, got, want] of pairs) {
      console.log(`${p.point.padEnd(18)} ${label.padEnd(17)} engine ${got.toFixed(2).padStart(8)} h   reference ${want.toFixed(2).padStart(8)} h`);
      // The reference counts whole 10 minute steps, so allow a few steps of difference.
      assert.ok(Math.abs(got - want) < 1.0, `${p.point} ${label}: ${got} vs ${want}`);
    }
    assert.ok(Math.abs(m.sunHours + m.intervals.dark.reduce((a, b) => a + b.hours, 0) - m.hours) < 1e-6);
  }
});

test('interval edges are real transitions', () => {
  const site = makeSite(-85, 0, 0, 0);
  const flat = Horizon.smooth(0);
  const t0 = Date.UTC(2026, 10, 14) / 1000;
  const sc = scan(eph, site, flat, t0, t0 + 60 * 86400, 600);
  const sun = intervals(eph, site, flat, sc, 'sun');
  assert.ok(sun.length >= 2);
  for (const iv of sun) {
    if (!iv.openEnd) {
      assert.equal(stateAt(eph, site, flat, iv.end - 5).sun.up, true);
      assert.equal(stateAt(eph, site, flat, iv.end + 5).sun.up, false);
    }
    if (!iv.openStart) {
      assert.equal(stateAt(eph, site, flat, iv.start - 5).sun.up, false);
      assert.equal(stateAt(eph, site, flat, iv.start + 5).sun.up, true);
    }
  }
});

test('time until the next change matches the interval list', () => {
  const site = makeSite(0.67416, 23.47314, 0, 0);
  const flat = Horizon.smooth(0);
  const t0 = Date.UTC(2026, 10, 14) / 1000;
  const sc = scan(eph, site, flat, t0, t0 + 45 * 86400, 600);
  const sun = intervals(eph, site, flat, sc, 'sun');
  const first = sun.find((iv) => !iv.openStart && !iv.openEnd);
  const mid = 0.5 * (first.start + first.end);
  const u = untilChange(eph, site, flat, mid, 'sun');
  assert.equal(u.now, true);
  assert.ok(Math.abs(u.changeAt - first.end) < 2);
  // A lunar day near the equator lasts about two weeks.
  assert.ok(first.hours > 330 && first.hours < 380, String(first.hours));
});
