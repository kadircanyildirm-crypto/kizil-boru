// Tests of the file export. Run with:  node --test tests/*.test.mjs
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
import assert from 'node:assert/strict';
import test from 'node:test';

import { Horizon } from '../src/engine/horizon.js';
import { makeSite } from '../src/engine/sky.js';
import { DEFAULT_RULES, scan, summarize } from '../src/engine/timeline.js';
import { fileStem, horizonCsv, timelineCsv, windowsCsv } from '../src/ui/exportcsv.js';
import { loadEphemerisFromDisk } from './helpers.mjs';

const eph = loadEphemerisFromDisk();
const def = { name: 'Test point, south', lat: -85, lon: 0 };
const horizon = Horizon.smooth(2);
const hz = { horizon, groundM: 0, heightM: 2, terrain: false, info: null };
const site = makeSite(def.lat, def.lon, 0, 2);
const t0 = Date.parse('2026-11-14T12:00:00Z') / 1000;
const sc = scan(eph, site, horizon, t0, t0 + 30 * 86400, 600, DEFAULT_RULES);
const sum = summarize(eph, site, horizon, sc);

function table(text) {
  const rows = text.trim().split('\n').filter((l) => !l.startsWith('#'));
  const head = rows[0].split(',');
  return { head, rows: rows.slice(1).map((r) => r.split(',')) };
}

test('timeline file has one row per sample and agrees with the scan', () => {
  const { head, rows } = table(timelineCsv(sc, def, hz, DEFAULT_RULES));
  assert.equal(rows.length, sc.n);
  assert.equal(head.length, 9);
  for (const r of rows) assert.equal(r.length, 9);
  const k = 1234;
  assert.equal(Number(rows[k][2]).toFixed(3), sc.sunEl[k].toFixed(3));
  assert.equal(Number(rows[k][4]), sc.sunUp[k]);
  assert.equal(rows[0][0], '2026-11-14T12:00:00Z');
});

test('windows file adds up to the mission numbers', () => {
  const { rows } = table(windowsCsv(sc, sum, def, hz, DEFAULT_RULES));
  const hours = (kind) => rows.filter((r) => r[0] === kind).reduce((a, r) => a + Number(r[3]), 0);
  assert.ok(Math.abs(hours('sunlight') - sum.sunHours) < 0.01);
  assert.ok(Math.abs(hours('sunlight') + hours('darkness') - sum.hours) < 0.01);
  assert.ok(Math.abs(hours('earth_in_view') + hours('earth_hidden') - sum.hours) < 0.01);
});

test('horizon file has one row per direction', () => {
  const { head, rows } = table(horizonCsv(def, hz));
  assert.deepEqual(head, ['azimuth_deg', 'horizon_elevation_deg']);
  assert.equal(rows.length, horizon.n);
});

test('names with commas are quoted and file names are plain', () => {
  const text = timelineCsv(sc, def, hz, DEFAULT_RULES);
  assert.ok(text.includes('# site,"Test point, south"'));
  assert.equal(fileStem(def, sc), 'test-point-south_2026-11-14_30d');
});
