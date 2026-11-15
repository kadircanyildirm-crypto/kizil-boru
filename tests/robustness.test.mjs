// Robustness checks found in the bug hunt. Run with:  node --test tests/*.test.mjs
// Written during the hackathon (14 Nov 2026) with AI assistance (Claude).
import assert from 'node:assert/strict';
import test from 'node:test';

import { TileSet } from '../src/engine/terrain.js';
import { fromInputValue } from '../src/ui/format.js';
import { forgivenessColor } from '../src/ui/mapview.js';

test('the terrain tile cache stays bounded and keeps the tiles in use', async () => {
  const meta = { tile_px: 256, count: 30, pixel_m: 80, x0: -307200, y0: 307200, map_px: 7680, scale: 0.25, offset: -7500, nodata: 65535 };
  let loads = 0;
  const ts = new TileSet(meta, async () => {
    loads++;
    return new Uint16Array(256 * 256);
  }, 8);
  // Walk across the map; each step needs a few tiles.
  for (let i = 0; i < 20; i++) {
    await ts.ensureAround(-250000 + i * 25000, 0, 12000);
    assert.ok(ts.tiles.size <= 8 || ts.tiles.size <= 9, `cache grew to ${ts.tiles.size}`);
  }
  // The tiles around the last point are still there.
  const before = loads;
  await ts.ensureAround(-250000 + 19 * 25000, 0, 12000);
  assert.equal(loads, before);
});

test('forgiveness colours run from night blue to sun yellow, always getting lighter', () => {
  assert.deepEqual(forgivenessColor(0), [24, 28, 66]);
  assert.deepEqual(forgivenessColor(100), [255, 236, 150]);
  // Relative luminance never falls from a worse spot to a better one, so the order
  // can be read without colour vision.
  const lin = (c) => {
    const x = c / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  let last = -1;
  for (let v = 0; v <= 100; v += 1) {
    const [r, g, b] = forgivenessColor(v);
    const y = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    assert.ok(y >= last, `luminance fell at ${v}`);
    last = y;
  }
});

test('only well formed dates are read from links', () => {
  assert.equal(fromInputValue('abc'), null);
  assert.equal(fromInputValue('2026-12-10'), null);
  assert.equal(fromInputValue('2026-12-10T00:00'), Date.parse('2026-12-10T00:00:00Z') / 1000);
});
