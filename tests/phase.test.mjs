// The Earth's phase as drawn in the panorama. Run with:  node --test tests/*.test.mjs
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
import assert from 'node:assert/strict';
import test from 'node:test';

import { Horizon } from '../src/engine/horizon.js';
import { makeSite } from '../src/engine/sky.js';
import { stateAt } from '../src/engine/timeline.js';
import { earthPhase } from '../src/ui/skyview.js';
import { loadEphemerisFromDisk } from './helpers.mjs';

const eph = loadEphemerisFromDisk();
const site = makeSite(18.5623, 61.8103, -3650, 2); // Blue Ghost Mission 1
const flat = Horizon.smooth(2);
const lit = (iso) => {
  const s = stateAt(eph, site, flat, Date.parse(iso) / 1000);
  return earthPhase(s.sun, s.earth, 1).lit;
};

test('from the Moon the Earth is dark at full Moon and fully lit at new Moon', () => {
  // Total lunar eclipse of 14 March 2025: the Moon was full.
  assert.ok(lit('2025-03-14T06:58:00Z') < 0.01);
  // New Moon of 29 March 2025 (a partial solar eclipse on Earth).
  assert.ok(lit('2025-03-29T10:58:00Z') > 0.99);
  // About a week later the Earth is near half lit.
  const q = lit('2025-03-21T12:00:00Z');
  assert.ok(q > 0.3 && q < 0.7, String(q));
});
