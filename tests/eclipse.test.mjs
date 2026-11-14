// Tests of the "Earth in front of the Sun" logic. Run with:  node --test tests/*.test.mjs
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
import assert from 'node:assert/strict';
import test from 'node:test';

import { coveredFraction } from '../src/engine/eclipse.js';
import { Horizon } from '../src/engine/horizon.js';
import { makeSite } from '../src/engine/sky.js';
import { stateAt } from '../src/engine/timeline.js';
import { loadEphemerisFromDisk } from './helpers.mjs';

const eph = loadEphemerisFromDisk();

test('covered fraction of a disc', () => {
  assert.equal(coveredFraction(0.27, 0.95, 2), 0); // far apart
  assert.equal(coveredFraction(0.27, 0.95, 0.5), 1); // Sun fully behind the Earth
  assert.equal(coveredFraction(0.27, 0.95, 0), 1);
  // Edge of the big disc through the centre of the small one: close to half.
  const half = coveredFraction(0.27, 0.95, 0.95);
  assert.ok(half > 0.4 && half < 0.5, String(half));
  // Equal discs offset by one radius: the classic lens, 39.1 % of the area.
  assert.ok(Math.abs(coveredFraction(1, 1, 1) - 0.391) < 0.001);
});

test('total lunar eclipse of 14 March 2025 seen from the Blue Ghost landing site', () => {
  // From the Moon this is the Earth covering the Sun.
  const site = makeSite(18.5623, 61.8103, -3650, 2);
  const flat = Horizon.smooth(2);
  const t0 = Date.parse('2025-03-14T02:00:00Z') / 1000;
  const marks = {};
  let prev = 0;
  for (let t = t0; t < t0 + 10 * 3600; t += 10) {
    const e = stateAt(eph, site, flat, t).sun.eclipsed;
    const cls = e <= 0 ? 0 : e >= 1 ? 2 : 1;
    if (cls !== prev) {
      marks[`${prev}>${cls}`] = t;
      prev = cls;
    }
  }
  const iso = (t) => new Date(t * 1000).toISOString().slice(11, 19);
  const wholeH = (marks['1>0'] - marks['0>1']) / 3600;
  const totalH = (marks['2>1'] - marks['1>2']) / 3600;
  console.log(`partial from ${iso(marks['0>1'])}, total ${iso(marks['1>2'])} to ${iso(marks['2>1'])}, ends ${iso(marks['1>0'])} UTC`);
  console.log(`whole event ${wholeH.toFixed(2)} h, total phase ${totalH.toFixed(2)} h`);
  // The whole Moon was inside the Earth's dark shadow from about 06:26 to 07:31 UTC,
  // so every point of the near side, this one included, was in total eclipse then.
  assert.ok(marks['1>2'] < Date.parse('2025-03-14T06:26:00Z') / 1000);
  assert.ok(marks['2>1'] > Date.parse('2025-03-14T07:31:00Z') / 1000);
  assert.ok(wholeH > 4.5 && wholeH < 5.5, String(wholeH));
  // During the total phase the Sun is high in the sky but gives no light.
  const mid = stateAt(eph, site, flat, Date.parse('2025-03-14T07:00:00Z') / 1000);
  assert.ok(mid.sun.el > 20 && mid.sun.fraction === 0 && mid.sun.up === false);
});

test('no eclipse on an ordinary day', () => {
  const site = makeSite(-85, 0, 0, 2);
  const s = stateAt(eph, site, Horizon.smooth(2), Date.parse('2026-11-14T12:00:00Z') / 1000);
  assert.equal(s.sun.eclipsed, 0);
  assert.equal(s.sun.fraction, s.sun.overHorizon);
});
