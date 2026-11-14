// Tests of the sky engine. Run with:  node --test tests/*.test.mjs
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
import assert from 'node:assert/strict';
import test from 'node:test';

import { DEG } from '../src/engine/constants.js';
import { Horizon, discFraction, sphereDipDeg } from '../src/engine/horizon.js';
import { makeSite, skyAt, subPoints } from '../src/engine/sky.js';
import { loadEphemerisFromDisk, readJson } from './helpers.mjs';

const eph = loadEphemerisFromDisk();

test('engine agrees with JPL Horizons for the Sun and the Earth', () => {
  const ref = readJson('tests/horizons_reference.json');
  let worstEl = 0;
  let worstAz = 0;
  let n = 0;
  for (const p of ref.points) {
    const site = makeSite(p.lat, p.lon_e, 0, 0);
    for (const [t, az, el] of p.rows) {
      const got = skyAt(eph, site, t)[p.body];
      const dEl = Math.abs(got.el - el);
      let dAz = Math.abs(got.az - az);
      if (dAz > 180) dAz = 360 - dAz;
      dAz *= Math.cos(el * DEG); // azimuth is ill defined near the zenith
      worstEl = Math.max(worstEl, dEl);
      worstAz = Math.max(worstAz, dAz);
      n++;
    }
  }
  console.log(`compared ${n} values: worst elevation error ${worstEl.toFixed(6)} deg, worst azimuth error ${worstAz.toFixed(6)} deg`);
  assert.ok(n > 5000);
  assert.ok(worstEl < 0.001, `elevation error ${worstEl}`);
  assert.ok(worstAz < 0.001, `azimuth error ${worstAz}`);
});

test('sub-Earth point stays near the centre of the near side', () => {
  for (let t = 1.7e9; t < 1.8e9; t += 86400 * 3.3) {
    const s = subPoints(eph, t).earth;
    assert.ok(Math.abs(s.lat) < 7.0 && Math.abs(s.lon) < 8.5, JSON.stringify(s));
  }
});

test('smooth sphere horizon dip', () => {
  assert.equal(sphereDipDeg(0), 0);
  // sqrt(2h/R) for h = 2 m is 0.0869 degrees
  assert.ok(Math.abs(sphereDipDeg(2) - 0.0869) < 0.0002);
});

test('disc fraction against a flat horizon', () => {
  const flat = new Horizon([0, 0, 0, 0]);
  assert.equal(discFraction(10, 1, 0.266, flat), 1);
  assert.equal(discFraction(10, -1, 0.266, flat), 0);
  assert.ok(Math.abs(discFraction(10, 0, 0.266, flat) - 0.5) < 1e-9);
  // A quarter of the radius above the horizon: exact area fraction of a circle segment.
  const d = 0.25;
  const exact = 1 - (Math.acos(d) - d * Math.sqrt(1 - d * d)) / Math.PI;
  assert.ok(Math.abs(discFraction(10, d * 0.266, 0.266, flat, 201) - exact) < 2e-3);
});

test('disc fraction sees a mountain edge', () => {
  // Horizon is 2 degrees high east of azimuth 90 and flat elsewhere.
  const prof = Array.from({ length: 720 }, (_, i) => (i * 0.5 >= 90 && i * 0.5 < 180 ? 2 : 0));
  const hz = new Horizon(prof);
  assert.equal(discFraction(45, 1, 0.266, hz), 1);
  assert.equal(discFraction(135, 1, 0.266, hz), 0);
  // Between the samples at 89.5 and 90.0 the profile ramps from 0 to 2 degrees.
  const half = discFraction(89.75, 1, 0.266, hz);
  assert.ok(half > 0.3 && half < 0.7, String(half));
});
