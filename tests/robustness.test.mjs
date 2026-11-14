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

test('forgiveness colours run from red through pale yellow to blue', () => {
  assert.deepEqual(forgivenessColor(0), [215, 48, 39]);
  assert.deepEqual(forgivenessColor(50), [254, 224, 144]);
  assert.deepEqual(forgivenessColor(100), [69, 117, 180]);
  // From the middle to the top the red channel only falls, so better spots
  // never look redder than worse ones.
  let lastR = 999;
  for (let v = 50; v <= 100; v += 5) {
    const [r] = forgivenessColor(v);
    assert.ok(r <= lastR);
    lastR = r;
  }
});

test('only well formed dates are read from links', () => {
  assert.equal(fromInputValue('abc'), null);
  assert.equal(fromInputValue('2026-12-10'), null);
  assert.equal(fromInputValue('2026-12-10T00:00'), Date.parse('2026-12-10T00:00:00Z') / 1000);
});
